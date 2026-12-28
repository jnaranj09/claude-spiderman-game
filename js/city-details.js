import * as THREE from 'three/webgpu';
import { SHADOW_PROXY_LAYER } from './scene-culling.js';

// js/city-details.js
// The buildings' small parts round the camera (ledges, water towers, fire escapes, awnings...), of which buildings.js puts
// the nearest few thousand in as it moves. All of those can cast a shadow into the view, but only some are seen. So
// they're there twice: as put in, for the shadow maps alone, and packed down to the patches of the city that can be seen,
// for the view. scene-culling.js tells which are (Patches); a little more is packed than that, so that turning or climbing
// a bit asks for nothing new.

const PATCH = 64; // m along a side
const BAND = 20; // m: parts of a patch this much higher are apart, as the buildings in front hide the low ones first
const SPARE = 0.4; // share of the packed patches that may be out of sight before they're packed afresh

const HIDDEN = 0, NEARLY = 1, SEEN = 2;

// Which bits of the city can be seen, by square of the map, height, and kind
class Patches {
  constructor() {
    this.ids = new Map();
    this.boxes = [];
    this.near = []; // those with anything put in, to be looked at
    this.bounds = this.seen = null;
  }

  // The patch of a piece at a point, reaching `r` across & `h` up and down
  of(kind, x, y, z, r, h) {
    const key = [kind, Math.floor(x / PATCH), Math.floor(z / PATCH), Math.floor(y / BAND)].join();
    let id = this.ids.get(key);
    if (id === undefined) {
      this.ids.set(key, (id = this.boxes.length));
      this.boxes.push([Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]);
    }
    const b = this.boxes[id];
    [x - r, x + r, y - h, y + h, z - r, z + r].forEach((v, i) => { b[i] = i & 1 ? Math.max(b[i], v) : Math.min(b[i], v); });
    return id;
  }

  finish() {
    this.bounds = new Float32Array(this.boxes.flat()); // [min x, max x, min y, max y, min z, max z]...
    this.seen = new Uint8Array(this.boxes.length);
    this.packed = new Uint8Array(this.boxes.length);
    this.ids = this.boxes = null;
  }

  // Those of `lists` are near from now on. New ones count as seen until they've been looked at
  gather(lists) {
    const { seen } = this;
    const before = new Set(this.near);
    this.near = [...new Set(lists.flat())];
    for (const id of this.near) if (!before.delete(id)) seen[id] = SEEN;
    for (const id of before) seen[id] = HIDDEN;
  }

  // Whether what's packed no longer does: settles what's to be packed instead
  changed() {
    const { near, seen, packed } = this;
    let missing = false, count = 0, spare = 0;
    for (const id of near) {
      if (packed[id]) {
        count++;
        if (seen[id] === HIDDEN) spare++;
      } else if (seen[id] === SEEN) missing = true;
    }
    if (!missing && spare <= count * SPARE) return false;
    packed.fill(0);
    for (const id of near) if (seen[id] !== HIDDEN) packed[id] = 1;
    return true;
  }
}

function flagRange(attribute, count) {
  if (count === 0) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

// One kind of small part. Its `meshes` (one, or the several each piece is made of) turn into the view's, and get a twin each
// for the shadow maps if they cast any
class Detail {
  constructor(patches, meshes) {
    this.patches = patches;
    this.meshes = meshes;
    this.capacity = meshes[0].instanceMatrix.count;
    this.patch = new Int32Array(this.capacity);
    this.count = 0;
    this.streams = []; // { data: as put in, size, view: the attribute it's packed into, cast: the twin's, if it has one }
    this.casters = [];
    for (const mesh of meshes) {
      mesh.frustumCulled = false;
      let caster = null;
      if (mesh.castShadow) {
        const geometry = new THREE.BufferGeometry();
        geometry.setIndex(mesh.geometry.index);
        for (const [name, a] of Object.entries(mesh.geometry.attributes)) {
          geometry.setAttribute(name, a.isInstancedBufferAttribute ? new THREE.InstancedBufferAttribute(a.array.slice(), a.itemSize) : a);
        }
        caster = new THREE.InstancedMesh(geometry, mesh.material, this.capacity);
        caster.name = mesh.name + 'Shadow';
        caster.castShadow = true;
        caster.frustumCulled = false;
        caster.layers.set(SHADOW_PROXY_LAYER);
        caster.userData.shadowProxy = true;
        mesh.castShadow = false;
        mesh.parent.add(caster);
        this.casters.push(caster);
      }
      // (main.js swaps the matrices' attribute for a storage one, of the same array: looked up at each use)
      const stream = (view, cast, size) => {
        const data = cast ? cast().array : new Float32Array(this.capacity * size);
        this.streams.push({ data, size, view, cast });
        return data;
      };
      mesh.userData.matrices = stream(() => mesh.instanceMatrix, caster && (() => caster.instanceMatrix), 16);
      if (mesh.instanceColor) mesh.userData.colors = stream(() => mesh.instanceColor, null, 3);
      for (const [name, a] of Object.entries(mesh.geometry.attributes)) {
        if (a.isInstancedBufferAttribute) mesh.userData[name] = stream(() => a, caster && (() => caster.geometry.attributes[name]), a.itemSize);
      }
    }
  }

  get full() {
    return this.count >= this.capacity;
  }

  begin() {
    this.count = 0;
    for (const caster of this.casters) caster.userData.nearShadow = undefined;
  }

  // A new piece: its place, for `matrices` etc.
  add(patch) {
    this.patch[this.count] = patch;
    return this.count++;
  }

  // Those put in so far are all that the near cascade needs (sun-shadows.js)
  nearEnds() {
    for (const caster of this.casters) caster.userData.nearShadow = this.count;
  }

  end() {
    for (const caster of this.casters) {
      caster.count = this.count;
      caster.visible = this.count > 0;
    }
    for (const { cast } of this.streams) if (cast) flagRange(cast(), this.count);
    this.pack();
  }

  // Those in the packed patches, for the view
  pack() {
    const { patch, count, patches: { packed }, streams } = this;
    let n = 0;
    for (let i = 0; i < count; i++) {
      if (!packed[patch[i]]) continue;
      let to = i + 1;
      while (to < count && packed[patch[to]]) to++;
      for (const { data, size, view } of streams) view().array.set(data.subarray(i * size, to * size), n * size);
      n += to - i;
      i = to;
    }
    for (const mesh of this.meshes) {
      mesh.count = n;
      mesh.visible = n > 0;
    }
    for (const { view } of streams) flagRange(view(), n);
  }
}

export { Patches, Detail, HIDDEN, NEARLY, SEEN };
