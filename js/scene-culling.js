import * as THREE from 'three/webgpu';

// js/scene-culling.js
// Draws only the part of the city that can be seen. Most of Manhattan is built as a handful of meshes spanning the whole
// island, which three.js can only draw whole: millions of vertices a frame, nearly all of them behind the camera or
// behind a building. Cutting them up into separate meshes costs the processor a draw for each piece. So this module, run
// once after the city is built (main.js), leaves each as one mesh and one draw, sorts what it's made of by square of the
// map, and packs just the squares that can be seen to the front of its buffers (updateSceneCulling, every frame). Only
// what changes there is sent to the graphics chip (Pool):
// 1. Squares outside the view, or behind the buildings (skyline.js), aren't drawn. Nor are small props beyond the
//    distance where they shrink below a pixel or two, and past LOD_DISTANCE those with a simpler shape
//    (`mesh.userData.farGeometry`) are drawn as that.
// 2. What casts the sun's shadows is apart, as something out of view can still cast into it: small props as meshes of
//    their own, packed with the squares round the camera; the big static casters (facade boxes, piers, viaducts...) as
//    position-only stand-ins cut into cells, which the shadow cascade cameras cull. Both are on layers only those
//    cameras render.
// 3. Whatever is left (bridges, the boroughs' buildings, landmarks) is hidden whole when it's far away and behind the
//    buildings.
// 4. Of the cars and people (`movers`), it tells traffic.js which can't be seen for the buildings (`hidden`), and whose
//    shadow the near cascade needs (`nearShadow`).
// 5. Of the buildings' small parts, it tells city-details.js which patches of them can be seen (`patches`).

import { LitBall } from './sun-shadows.js';
import { Skyline, solidBoxes, SKYLINE_STEP, SKYLINE_RINGS } from './skyline.js';

const SHADOW_PROXY_LAYER = 3; // seen by both shadow cascades
const NEAR_SHADOW_LAYER = 4; // seen by the near cascade only (setupSceneCulling's `nearShadows`)
// Props smaller than this (m, see instanceSize: a lamp post is ~1.1) are no more than a texel or two of a phone's far cascade
const NEAR_SHADOW_SIZE = 1.6;
// Distance at which an instance of typical size s (m) is culled: about s / d * 1100 px tall on a 1300 px viewport
const CULL_PER_METRE = 1100;
const CULL_MIN = 300;
const CULL_MAX = 2000; // beyond this the props are kept at any distance
const LOD_DISTANCE = 110; // m
const HANDHELD_LOD_DISTANCE = 60;
const PROXY_CELL = 250; // m: smaller ones are far fewer vertices, but more draws (the near cascade spans ~130 m, the far ~400)
const DISTRICT = 1000; // m: squares of those cells
const DISTRICT_ROOM = 150; // m beyond what the shadows reach: the far cascade is kept for a few frames, and drawn wider
const CELL = 64; // m: a square of the map
const BLOCK = 8; // squares along a side of the larger squares that far-away parts are checked by
const FAR = 900; // m from which they are, and from which other objects may be hidden
const TALL = 20; // m: things up to this high are checked apart from the buildings, which show over more
const SHADOW_FAR = 300; // m the shadows reach (lighting.js)
const SHADOW_ROOM = 8; // m beyond what the near cascade covers that cars and people cast into it from

const PATCH_ROOM = [6, 0.15, 3]; // m, and share of its distance, a patch may be off the view, and m behind a roof, to be nearly seen

const _identity = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _wm = new THREE.Matrix4();
const _size = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

const triangleCount = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

// Typical size of an instance: sqrt(middle x largest of its extents), so thin poles count by their length and flat
// decals by their area. The 90th percentile, so the larger instances of a mesh set its cull distance.
function instanceSize(mesh) {
  const geo = mesh.geometry;
  if (!geo.boundingBox) geo.computeBoundingBox();
  geo.boundingBox.getSize(_size);
  const e = mesh.instanceMatrix.array;
  const n = mesh.count;
  const step = Math.max(1, Math.floor(n / 1024));
  const sizes = [];
  for (let i = 0; i < n; i += step) {
    const o = i * 16;
    const d = [
      Math.hypot(e[o], e[o + 1], e[o + 2]) * _size.x,
      Math.hypot(e[o + 4], e[o + 5], e[o + 6]) * _size.y,
      Math.hypot(e[o + 8], e[o + 9], e[o + 10]) * _size.z
    ].sort((p, q) => p - q);
    sizes.push(Math.sqrt(d[1] * d[2]));
  }
  sizes.sort((p, q) => p - q);
  return sizes[Math.floor(sizes.length * 0.9)] || 0;
}

function isStaticMesh(o) {
  return o.isMesh && !o.isSkinnedMesh && o.visible && o.frustumCulled !== false && !o.morphTargetInfluences;
}

// A caster can stand in as bare positions only if its material neither moves its vertices nor cuts holes in it
function proxyableMaterial(mat) {
  return !!mat && !Array.isArray(mat) && !mat.transparent && !(mat.alphaTest > 0) && !mat.alphaMap &&
    !mat.positionNode && !mat.castShadowPositionNode && !mat.castShadowNode && !mat.alphaTestNode &&
    !mat.maskNode && !mat.maskShadowNode && !mat.depthNode && !mat.displacementMap;
}

// Bounds, as [min x, max x, min y, max y, min z, max z] one after another
const EMPTY = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
function unite(b, o, x0, x1, y0, y1, z0, z1) {
  if (x0 < b[o]) b[o] = x0;
  if (x1 > b[o + 1]) b[o + 1] = x1;
  if (y0 < b[o + 2]) b[o + 2] = y0;
  if (y1 > b[o + 3]) b[o + 3] = y1;
  if (z0 < b[o + 4]) b[o + 4] = z0;
  if (z1 > b[o + 5]) b[o + 5] = z1;
}

// Calls back with the bounds of each of a mesh's pieces (instances, or triangles)
function forPieces(mesh, each) {
  const geo = mesh.geometry;
  const p = new Float64Array(6);
  const still = mesh.matrixWorld.equals(_identity); // most are built where they stand
  if (mesh.isInstancedMesh) {
    if (!geo.boundingBox) geo.computeBoundingBox();
    const middle = geo.boundingBox.getCenter(new THREE.Vector3()), half = geo.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    for (let i = 0; i < mesh.count; i++) {
      const e = still ? mesh.instanceMatrix.array : _wm.multiplyMatrices(mesh.matrixWorld, _m.fromArray(mesh.instanceMatrix.array, i * 16)).elements;
      for (let k = 0, o = still ? i * 16 : 0; k < 3; k++, o++) {
        const c = e[o] * middle.x + e[o + 4] * middle.y + e[o + 8] * middle.z + e[o + 12];
        const h = Math.abs(e[o]) * half.x + Math.abs(e[o + 4]) * half.y + Math.abs(e[o + 8]) * half.z;
        p[k * 2] = c - h;
        p[k * 2 + 1] = c + h;
      }
      each(i, p);
    }
    return mesh.count;
  }
  const pos = geo.attributes.position;
  const idx = geo.index;
  const count = Math.floor((idx ? idx.count : pos.count) / 3);
  for (let i = 0; i < count; i++) {
    p[0] = p[2] = p[4] = Infinity;
    p[1] = p[3] = p[5] = -Infinity;
    for (let k = i * 3; k < i * 3 + 3; k++) {
      _a.fromBufferAttribute(pos, idx ? idx.array[k] : k);
      if (!still) _a.applyMatrix4(mesh.matrixWorld);
      unite(p, 0, _a.x, _a.x, _a.y, _a.y, _a.z, _a.z);
    }
    each(i, p);
  }
  return count;
}

const keyOf = (x, z) => (Math.floor(x / CELL) + 32768) * 65536 + Math.floor(z / CELL) + 32768;
// The boroughs across the rivers, only seen from afar: in the larger squares, as the first square of each
const WIDE = CELL * BLOCK;
const wideKeyOf = (x, z) => keyOf(Math.floor(x / WIDE) * WIDE, Math.floor(z / WIDE) * WIDE);

// The squares of the map that hold anything, in order, those of a larger square together: a run of squares is a run of
// pieces in every pool. `low` and `tall` are the bounds of what's in each square (see TALL)
class CityMap {
  constructor(sources) {
    const found = new Map(); // key -> { low, tall }
    for (const source of sources) {
      const keys = [];
      const square = source.wide ? wideKeyOf : keyOf;
      const bounds = new Map();
      let top = -Infinity;
      let last = -1, b = null; // (neighbours mostly follow each other)
      forPieces(source.mesh, (i, p) => {
        const key = square((p[0] + p[1]) / 2, (p[4] + p[5]) / 2);
        keys.push(key);
        if (key !== last) b = bounds.get(key);
        last = key;
        if (!b) bounds.set(key, (b = EMPTY.slice()));
        unite(b, 0, p[0], p[1], p[2], p[3], p[4], p[5]);
        if (p[3] > top) top = p[3];
      });
      source.keys = keys;
      source.tall = top > TALL;
      for (const [key, b] of bounds) {
        let c = found.get(key);
        if (!c) found.set(key, (c = { key, low: EMPTY.slice(), tall: EMPTY.slice() }));
        unite(source.tall ? c.tall : c.low, 0, ...b);
      }
    }
    const cells = [...found.values()];
    for (const c of cells) {
      c.x = Math.floor(c.key / 65536) - 32768;
      c.z = (c.key % 65536) - 32768;
      c.bx = Math.floor(c.x / BLOCK);
      c.bz = Math.floor(c.z / BLOCK);
    }
    cells.sort((p, q) => p.bx - q.bx || p.bz - q.bz || p.x - q.x || p.z - q.z);
    this.keys = new Map(cells.map((c, i) => [c.key, i]));
    this.count = cells.length;
    this.blocks = []; // { from, to }: the squares of each larger one
    cells.forEach((c, i) => {
      const last = this.blocks[this.blocks.length - 1];
      if (last && last.bx === c.bx && last.bz === c.bz) last.to = i + 1;
      else this.blocks.push({ bx: c.bx, bz: c.bz, from: i, to: i + 1 });
    });
    for (const group of ['low', 'tall']) {
      const all = (this[group] = new Float32Array(cells.flatMap((c) => c[group])));
      this[group === 'low' ? 'blockLow' : 'blockTall'] = new Float32Array(this.blocks.flatMap(({ from, to }) => {
        const b = EMPTY.slice();
        for (let i = from; i < to; i++) unite(b, 0, ...all.subarray(i * 6, i * 6 + 6));
        return b;
      }));
    }
  }
}

const MAX_SENDS = 12; // parts a buffer's changes are sent in: more, and the gaps between them are sent along
let wanted = new Uint8Array(0); // of each piece of the pool at hand: 1 if it's to be drawn, 2 if it's already in there

// One mesh of the city, its pieces sorted by square, with those to draw packed to the front of its buffers. When other
// ones are to be drawn they take the places of those that no longer are, so that just the difference has to be sent to
// the graphics chip, and not everything in the view because one square came into it
class Pool {
  // `order` lists the pieces by square and `starts` where each square's begin. `sorted` keeps what's been put in that
  // order, for the other meshes made of the same pieces
  constructor(mesh, { order, starts, sorted: done }) {
    this.mesh = mesh;
    this.starts = starts;
    this.runs = new Int32Array(64); // [first piece, one past the last]... as drawn
    this.runCount = -1;
    this.nextRuns = new Int32Array(64);
    this.nextCount = 0;
    this.count = 0;
    this.slots = new Int32Array(64); // the piece in each place
    this.holes = [];
    this.sends = []; // [first place, one past the last]... to be sent
    mesh.frustumCulled = false;
    const geo = new THREE.BufferGeometry();
    const old = mesh.geometry;
    for (const [name, a] of Object.entries(old.attributes)) geo.setAttribute(name, a);
    geo.boundingSphere = old.boundingSphere;
    geo.boundingBox = old.boundingBox;
    this.streams = []; // { attribute: as it is now, data: all of its data by square, size }
    const sorted = (name, array, size) => {
      let out = done.get(name);
      if (out) return out;
      out = new array.constructor(order.length * size);
      for (let i = 0, a = 0; i < order.length; i++) for (let k = 0, b = order[i] * size; k < size; k++) out[a++] = array[b + k];
      done.set(name, out);
      return out;
    };
    if (mesh.isInstancedMesh) {
      geo.setIndex(old.index);
      const { instanceMatrix, instanceColor } = mesh;
      // (main.js swaps the matrices' attribute for a storage one: looked up at each use)
      const matrices = sorted('matrix', instanceMatrix.array, 16);
      mesh.instanceMatrix = new THREE.InstancedBufferAttribute(matrices.slice(), 16);
      this.streams.push({ attribute: () => mesh.instanceMatrix, data: matrices, size: 16 });
      if (instanceColor) {
        const colors = sorted('color', instanceColor.array, 3);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(colors.slice(), 3);
        this.streams.push({ attribute: () => mesh.instanceColor, data: colors, size: 3 });
      }
      for (const [name, a] of Object.entries(old.attributes)) {
        if (!a.isInstancedBufferAttribute) continue;
        const data = sorted(name, a.array, a.itemSize);
        const attribute = new THREE.InstancedBufferAttribute(data.slice(), a.itemSize, a.normalized);
        geo.setAttribute(name, attribute);
        this.streams.push({ attribute: () => attribute, data, size: a.itemSize });
      }
    } else {
      const triangles = new Uint32Array(order.length * 3);
      const idx = old.index?.array;
      for (let i = 0, a = 0; i < order.length; i++) {
        for (let k = order[i] * 3, end = k + 3; k < end; k++) triangles[a++] = idx ? idx[k] : k;
      }
      const index = new THREE.BufferAttribute(triangles.slice(), 1);
      geo.setIndex(index);
      this.streams.push({ attribute: () => index, data: triangles, size: 3 });
    }
    mesh.geometry = geo;
    this._draw(1); // (the warm-up frame, which compiles its shaders)
  }

  _draw(count) {
    this.mesh.visible = count > 0;
    if (this.mesh.isInstancedMesh) this.mesh.count = count;
    else this.mesh.geometry.setDrawRange(0, count * 3);
  }

  begin() {
    this.nextCount = 0;
  }

  // The squares from `a` up to `b` are to be drawn
  add(a, b) {
    const from = this.starts[a], to = this.starts[b];
    if (from === to) return;
    let n = this.nextCount;
    if (n > 0 && this.nextRuns[n - 1] === from) {
      this.nextRuns[n - 1] = to;
      return;
    }
    if (n + 2 > this.nextRuns.length) {
      const longer = new Int32Array(this.nextRuns.length * 2);
      longer.set(this.nextRuns);
      this.nextRuns = longer;
    }
    this.nextRuns[n++] = from;
    this.nextRuns[n++] = to;
    this.nextCount = n;
  }

  // Packs them, unless they're the ones already there
  end() {
    const { nextRuns: runs, nextCount: n } = this;
    let same = n === this.runCount;
    for (let i = 0; same && i < n; i++) same = runs[i] === this.runs[i];
    if (same) return;
    this.nextRuns = this.runs;
    this.runs = runs;
    this.runCount = n;
    let count = 0;
    for (let i = 0; i < n; i += 2) count += runs[i + 1] - runs[i];
    this._draw(count);
    if (this.slots.length < count) {
      const longer = new Int32Array(Math.max(count, this.slots.length * 2));
      longer.set(this.slots);
      this.slots = longer;
    }
    this._swap(runs, n, count);
    this._send();
  }

  // Puts the pieces of the runs in the first `count` places, moving as few as can be
  _swap(runs, n, count) {
    const { slots, holes, sends } = this;
    const pieces = this.starts[this.starts.length - 1];
    if (wanted.length < pieces) wanted = new Uint8Array(pieces);
    for (let i = 0; i < n; i += 2) wanted.fill(1, runs[i], runs[i + 1]);
    // The places to fill: of those no longer wanted, and new ones at the end. Those past the end that are wanted move
    holes.length = sends.length = 0;
    const kept = Math.min(this.count, count);
    for (let s = 0; s < kept; s++) {
      if (wanted[slots[s]] === 1) wanted[slots[s]] = 2;
      else holes.push(s);
    }
    let hole = 0, end = kept;
    for (let i = 0; i < n; i += 2) {
      for (let p = runs[i]; p < runs[i + 1]; p++) if (wanted[p] === 1) this._put(hole < holes.length ? holes[hole++] : end++, p);
      wanted.fill(0, runs[i], runs[i + 1]);
    }
    this.count = count;
  }

  _put(slot, piece) {
    this.slots[slot] = piece;
    for (const { attribute, data, size } of this.streams) {
      const { array } = attribute();
      for (let k = 0, to = slot * size, from = piece * size; k < size; k++) array[to + k] = data[from + k];
    }
    const { sends } = this; // (the places come in order)
    if (sends.length && sends[sends.length - 1] === slot) sends[sends.length - 1]++;
    else sends.push(slot, slot + 1);
  }

  _send() {
    const { sends } = this;
    if (!sends.length) return;
    // Too many parts: those with the least between them are sent as one
    for (let gap = 8; sends.length > MAX_SENDS * 2; gap *= 2) {
      let n = 2;
      for (let i = 2; i < sends.length; i += 2) {
        if (sends[i] - sends[n - 1] <= gap) sends[n - 1] = sends[i + 1];
        else {
          sends[n++] = sends[i];
          sends[n++] = sends[i + 1];
        }
      }
      sends.length = n;
    }
    for (const { attribute, size } of this.streams) {
      const to = attribute();
      // Added to what hasn't been sent yet, as a mesh isn't drawn every frame (the far shadows). three.js clears them
      for (let i = 0; i < sends.length; i += 2) to.addUpdateRange(sends[i] * size, (sends[i + 1] - sends[i]) * size);
      if (to.updateRanges.length > MAX_SENDS * 3) {
        const start = Math.min(...to.updateRanges.map((range) => range.start));
        const end = Math.max(...to.updateRanges.map((range) => range.start + range.count));
        to.clearUpdateRanges();
        to.addUpdateRange(start, end - start);
      }
      to.needsUpdate = true;
    }
  }
}

// Another mesh with the same pieces as an instanced one, of a different shape
function withGeometry(mesh, shape, material) {
  const geo = new THREE.BufferGeometry();
  geo.setIndex(shape.index);
  for (const name of Object.keys(shape.attributes)) {
    if (material === mesh.material || name === 'position') geo.setAttribute(name, shape.attributes[name]);
  }
  for (const [name, a] of Object.entries(mesh.geometry.attributes)) if (a.isInstancedBufferAttribute && material === mesh.material) geo.setAttribute(name, a);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  const other = new THREE.InstancedMesh(geo, material, mesh.count);
  other.instanceMatrix = mesh.instanceMatrix; // (each gets its own when it's packed: Pool)
  if (mesh.instanceColor && material === mesh.material) other.instanceColor = mesh.instanceColor;
  other.name = mesh.name;
  other.matrixAutoUpdate = mesh.matrixAutoUpdate;
  other.position.copy(mesh.position);
  other.quaternion.copy(mesh.quaternion);
  other.scale.copy(mesh.scale);
  other.receiveShadow = mesh.receiveShadow;
  other.renderOrder = mesh.renderOrder;
  mesh.parent.add(other);
  other.updateMatrixWorld(true);
  return other;
}

const spans = (mesh) => {
  if (mesh.isInstancedMesh) {
    if (!mesh.boundingSphere) mesh.computeBoundingSphere();
    return mesh.boundingSphere.radius;
  }
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  return mesh.geometry.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis();
};

/**
 * Sets up the culling of the static city under `roots` (Object3Ds). `shadow` is the SunLightShadow whose cascade
 * cameras render the shadow stand-ins (none are made without it), for the sun at `sun.position`. With `handheld` the
 * smallest props cast no shadow in the far cascade, and turn to their simpler shapes sooner. `movers` are the lists of what
 * moves about, [{ list, radius, height }] with x, z and maybe y, and `patches` those of the buildings' small parts. Per-frame culling runs in updateSceneCulling().
 */
function setupSceneCulling(scene, roots, shadow = null, { handheld = false, sun = null, movers = [], patches = null } = {}) {
  scene.updateMatrixWorld(true);
  const proxyMaterials = new Map();
  const proxyMaterial = (side) => {
    const key = side.side + ',' + side.shadowSide;
    let m = proxyMaterials.get(key);
    if (!m) {
      m = new THREE.MeshBasicNodeMaterial({ side: side.side, color: 0x000000 });
      m.shadowSide = side.shadowSide;
      m.name = 'ShadowProxy';
      proxyMaterials.set(key, m);
    }
    return m;
  };

  // 1. The meshes spanning the island: instanced ones & merged ones
  const sources = [];
  const others = [];
  const boxes = [];
  for (const root of roots) {
    root.traverse((o) => {
      if (!isStaticMesh(o) || o.name.startsWith('Trees_')) return;
      const whole = !o.isInstancedMesh || o.count === o.instanceMatrix.count;
      const pieces = o.isInstancedMesh ? o.count : triangleCount(o.geometry);
      const simple = !Array.isArray(o.material) && o.geometry.drawRange.count === Infinity;
      if (o.userData.solidBoxes) boxes.push(...boxesOf(o));
      if (whole && simple && pieces >= (o.isInstancedMesh ? 64 : 3000) && spans(o) > 1000) sources.push({ mesh: o, wide: root.name === 'Boroughs' });
      else if (!o.isInstancedMesh || whole) others.push(o);
    });
  }
  const map = new CityMap(sources);
  const pools = [];
  const districts = new Map(); // square -> { group, bounds }: the stand-ins in it
  const casters = [];
  const poolOf = (mesh, source) => {
    if (!source.starts) {
      let last = -1, cell = 0;
      const cellOf = source.keys.map((key) => {
        if (key !== last) cell = map.keys.get(key);
        last = key;
        return cell;
      });
      source.starts = new Int32Array(map.count + 1);
      for (const c of cellOf) source.starts[c + 1]++;
      for (let i = 0; i < map.count; i++) source.starts[i + 1] += source.starts[i];
      const at = source.starts.slice();
      source.order = new Int32Array(cellOf.length);
      cellOf.forEach((c, i) => { source.order[at[c]++] = i; });
      source.sorted = new Map();
    }
    return new Pool(mesh, source);
  };
  const lodDistance = handheld ? HANDHELD_LOD_DISTANCE : LOD_DISTANCE;
  const pooled = [];
  for (const source of sources) {
    const { mesh } = source;
    let distance = Infinity;
    let far = null;
    if (mesh.isInstancedMesh) {
      const size = instanceSize(mesh);
      // unlit (glowing) props, like signal lenses & lamp bulbs, read from much further away at night
      const glow = mesh.material.isMeshBasicNodeMaterial || mesh.material.type === 'MeshBasicNodeMaterial' ? 3 : 1;
      const cullDistance = Math.max(CULL_MIN, size * CULL_PER_METRE * glow);
      if (cullDistance <= CULL_MAX) distance = cullDistance;
      const shape = mesh.userData.farGeometry;
      if (shape) far = withGeometry(mesh, shape, mesh.material);
      if (distance < Infinity && mesh.castShadow && shadow && proxyableMaterial(mesh.material)) {
        const caster = withGeometry(mesh, shape || mesh.geometry, proxyMaterial(mesh.material));
        const nearOnly = handheld && size < NEAR_SHADOW_SIZE;
        caster.name = 'ShadowProxy';
        caster.userData.shadowProxy = true;
        caster.castShadow = true;
        caster.receiveShadow = false;
        caster.layers.set(nearOnly ? NEAR_SHADOW_LAYER : SHADOW_PROXY_LAYER);
        casters.push({ mesh: caster, source, nearOnly });
        mesh.castShadow = false;
      }
    }
    pooled.push({ mesh, far, source, distance });
  }

  // 2. Shadow stand-ins for the big static casters
  const cams = [];
  if (shadow && typeof shadow.getCamera === 'function') {
    const count = typeof shadow.getViewportCount === 'function' ? shadow.getViewportCount() : 2;
    for (let i = 0; i < count; i++) {
      const cam = shadow.getCamera(i);
      if (cam && cam.layers) cams.push(cam);
    }
  }
  if (cams.length) {
    cams[0].layers.enable(NEAR_SHADOW_LAYER);
    const instancedBySig = new Map(); // geometry signature + face side -> { geometry, material, cells: Map(key -> [matrices]) }
    const triCells = new Map(); // face side -> Map(key -> number[] world positions)
    const sideKeys = new Map();
    const sideOf = (mat) => {
      const k = mat.side + ',' + mat.shadowSide;
      let s = sideKeys.get(k);
      if (!s) sideKeys.set(k, (s = { side: mat.side, shadowSide: mat.shadowSide }));
      return s;
    };
    const cellKey = (x, z) => Math.floor(x / PROXY_CELL) + ',' + Math.floor(z / PROXY_CELL);

    const bigCasters = [];
    for (const root of roots) {
      root.traverse((o) => {
        if (!o.castShadow || !isStaticMesh(o) || !proxyableMaterial(o.material)) return;
        if (o.isInstancedMesh && o.count !== o.instanceMatrix.count) return;
        const tris = triangleCount(o.geometry) * (o.isInstancedMesh ? o.count : 1);
        if (tris < 3000) return;
        let radius;
        if (o.isInstancedMesh) {
          if (!o.boundingSphere) o.computeBoundingSphere();
          radius = o.boundingSphere.radius;
        } else {
          if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
          radius = o.geometry.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis();
        }
        if (radius > 600) bigCasters.push(o);
      });
    }

    for (const o of bigCasters) {
      const side = sideOf(o.material);
      const geo = o.geometry;
      if (o.isInstancedMesh) {
        const pos = geo.attributes.position;
        if (!geo.boundingBox) geo.computeBoundingBox();
        const bb = geo.boundingBox;
        const sig = [pos.count, geo.index ? geo.index.count : -1, bb.min.toArray().map((v) => v.toFixed(3)), bb.max.toArray().map((v) => v.toFixed(3)), side.side, side.shadowSide].join('|');
        let entry = instancedBySig.get(sig);
        if (!entry) {
          const g = new THREE.BufferGeometry();
          g.setIndex(geo.index);
          g.setAttribute('position', pos);
          entry = { geometry: g, material: proxyMaterial(side), cells: new Map() };
          instancedBySig.set(sig, entry);
        }
        const e = o.instanceMatrix.array;
        for (let i = 0; i < o.count; i++) {
          _wm.multiplyMatrices(o.matrixWorld, _m.fromArray(e, i * 16));
          const key = cellKey(_wm.elements[12], _wm.elements[14]);
          let list = entry.cells.get(key);
          if (!list) entry.cells.set(key, (list = []));
          list.push(..._wm.elements);
        }
      } else {
        let bySide = triCells.get(side);
        if (!bySide) triCells.set(side, (bySide = new Map()));
        const pos = geo.attributes.position;
        const idx = geo.index;
        const start = geo.drawRange.start;
        const end = Math.min(idx ? idx.count : pos.count, start + geo.drawRange.count);
        for (let t = start; t + 2 < end; t += 3) {
          const i0 = idx ? idx.getX(t) : t;
          const i1 = idx ? idx.getX(t + 1) : t + 1;
          const i2 = idx ? idx.getX(t + 2) : t + 2;
          _a.fromBufferAttribute(pos, i0).applyMatrix4(o.matrixWorld);
          _b.fromBufferAttribute(pos, i1).applyMatrix4(o.matrixWorld);
          _c.fromBufferAttribute(pos, i2).applyMatrix4(o.matrixWorld);
          const key = cellKey((_a.x + _b.x + _c.x) / 3, (_a.z + _b.z + _c.z) / 3);
          let list = bySide.get(key);
          if (!list) bySide.set(key, (list = []));
          list.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
        }
      }
      o.castShadow = false;
    }

    const firstProxy = new Map(); // material + kind -> the stand-in that compiles their shared pipeline
    const addProxy = (mesh) => {
      mesh.name = 'ShadowProxy';
      mesh.layers.set(SHADOW_PROXY_LAYER);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.userData.shadowProxy = true;
      const kind = mesh.material.uuid + (mesh.isInstancedMesh ? ':i' : ':m');
      if (firstProxy.has(kind)) mesh.userData.sharesPipelineWith = firstProxy.get(kind);
      else firstProxy.set(kind, mesh);
      const { center, radius } = mesh.boundingSphere || mesh.geometry.boundingSphere;
      const key = Math.floor(center.x / DISTRICT) + ',' + Math.floor(center.z / DISTRICT);
      let district = districts.get(key);
      if (!district) {
        districts.set(key, (district = { group: new THREE.Group(), bounds: EMPTY.slice() }));
        district.group.name = 'ShadowDistrict';
        scene.add(district.group);
      }
      unite(district.bounds, 0, center.x - radius, center.x + radius, center.y - radius, center.y + radius, center.z - radius, center.z + radius);
      district.group.add(mesh);
    };
    for (const entry of instancedBySig.values()) {
      for (const list of entry.cells.values()) {
        const n = list.length / 16;
        const mesh = new THREE.InstancedMesh(entry.geometry, entry.material, n);
        mesh.instanceMatrix.array.set(list);
        mesh.computeBoundingSphere();
        addProxy(mesh);
      }
    }
    for (const [side, bySide] of triCells) {
      for (const list of bySide.values()) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        g.computeBoundingSphere();
        addProxy(new THREE.Mesh(g, proxyMaterial(side)));
      }
    }
    for (const cam of cams) cam.layers.enable(SHADOW_PROXY_LAYER);
  }

  // Packed last, as the stand-ins above are made from the meshes as they were
  for (const { mesh, far, source, distance } of pooled) {
    pools.push({ near: poolOf(mesh, source), far: far && poolOf(far, source), distance, tall: source.tall });
  }
  const casterPools = casters.map(({ mesh, source, nearOnly }) => ({ pool: poolOf(mesh, source), nearOnly, tall: source.tall }));

  // What the skyline is made of, by square
  const solid = solidBoxes(boxes);
  const boxesIn = Array.from({ length: map.count }, () => []);
  solid.forEach((b, i) => {
    if (b.top < 8 || Math.min(b.hx, b.hz) < 2) return;
    const cell = map.keys.get(keyOf(b.x, b.z));
    if (cell !== undefined) boxesIn[cell].push(i);
  });

  state = {
    map, pools, casters: casterPools, lodDistance, shadow, sun, boxesIn,
    skyline: new Skyline(solid),
    objects: farObjects(others),
    seenLow: new Uint8Array(map.count), seenTall: new Uint8Array(map.count),
    lowRuns: [], tallRuns: [], // [first square, one past the last, their distance]...
    distances: new Float32Array(map.count),
    rings: Array.from({ length: SKYLINE_RINGS }, () => []),
    inside: [], // the larger squares in the view
    districts: [...districts.values()],
    movers, moved: [], // those in the view, their bounds, and by ring
    movedBounds: new Float32Array(6 * movers.reduce((n, { list }) => n + list.length, 0)),
    movedRings: Array.from({ length: SKYLINE_RINGS }, () => []),
    patches, patchRings: Array.from({ length: SKYLINE_RINGS }, () => []),
    planes: new Float32Array(16)
  };
  for (const source of sources) source.keys = source.order = source.sorted = null;
}

// The boxes of a mesh of buildings, for the skyline
function boxesOf(mesh) {
  const out = [];
  const e = mesh.instanceMatrix.array;
  for (let i = 0; i < mesh.count * 16; i += 16) {
    const w = Math.hypot(e[i], e[i + 2]), h = e[i + 5], d = Math.hypot(e[i + 8], e[i + 10]);
    out.push({ x: e[i + 12], z: e[i + 14], hx: w / 2, hz: d / 2, cos: e[i] / w, sin: -e[i + 2] / w, base: e[i + 13] - h / 2, top: e[i + 13] + h / 2 });
  }
  return out;
}

// The rest of the still city: objects hidden whole
function farObjects(meshes) {
  const box = new THREE.Box3();
  return meshes.filter((o) => !o.material.positionNode && !/Tram/.test(o.name + o.parent.name)).map((mesh) => {
    if (mesh.isInstancedMesh) mesh.computeBoundingBox();
    else if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const { min, max } = box.copy(mesh.isInstancedMesh ? mesh.boundingBox : mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    return { mesh, bounds: new Float32Array([min.x, max.x, min.y, max.y, min.z, max.z]) };
  });
}

let state = null;

const _view = new THREE.Matrix4();
const _forward = new THREE.Vector3();
const _sun = new THREE.Vector3(0, 1, 0);

// What the near cascade covers of the view
const nearLit = new LitBall();
function coverNear(camera, depth) {
  const e = camera.projectionMatrix.elements;
  const spread = Math.hypot(1 / e[0], 1 / e[5]);
  const middle = Math.min(1, (1 + spread * spread) / 2) * depth;
  camera.getWorldDirection(_forward);
  _a.copy(camera.position).addScaledVector(_forward, middle);
  nearLit.set(_sun, _a, Math.hypot(depth - middle, depth * spread) + SHADOW_ROOM);
}

// The stand-ins of the big static casters for either cascade, a district at a time: those too far off to cast into the
// view, whichever way it turns, aren't even gone through
const farLit = new LitBall();
function updateDistricts(camera) {
  farLit.around(camera, _sun, state.shadow?._cascadeData?.[1]?.y || SHADOW_FAR, DISTRICT_ROOM);
  for (const { group, bounds } of state.districts) group.visible = farLit.shadedByBounds(bounds);
}

// The view's four sides, as planes facing in
function viewPlanes(camera, planes) {
  const e = _view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  for (let i = 0; i < 4; i++) {
    const row = i >> 1, sign = i & 1 ? -1 : 1;
    let length = 0;
    for (let k = 0; k < 4; k++) {
      planes[i * 4 + k] = e[k * 4 + 3] + sign * e[k * 4 + row];
      if (k < 3) length += planes[i * 4 + k] ** 2;
    }
    length = Math.sqrt(length);
    for (let k = 0; k < 4; k++) planes[i * 4 + k] /= length;
  }
}

// Whether bounds `i` of `b` are in the view (or might be: a corner case is let through)
function inView(planes, b, i, room = 0.5) {
  const o = i * 6;
  if (b[o] > b[o + 1]) return false; // nothing there
  for (let p = 0; p < 16; p += 4) {
    const x = planes[p], y = planes[p + 1], z = planes[p + 2];
    if (x * b[o + (x > 0 ? 1 : 0)] + y * b[o + (y > 0 ? 3 : 2)] + z * b[o + (z > 0 ? 5 : 4)] + planes[p + 3] < -room) return false;
  }
  return true;
}

// From a point to bounds `i` of `b`, across the map
function distanceTo(b, i, x, z) {
  const o = i * 6;
  if (b[o] > b[o + 1]) return Infinity;
  const dx = Math.max(b[o] - x, x - b[o + 1], 0), dz = Math.max(b[o + 4] - z, z - b[o + 5], 0);
  return Math.sqrt(dx * dx + dz * dz);
}

/**
 * Per frame (after the warm-up frame, which draws a piece of everything): what `camera` can see of the city
 */
function updateSceneCulling(camera) {
  const { map, skyline, planes, seenLow, seenTall, distances, rings, boxesIn, objects, lowRuns, tallRuns, moved, movedBounds, movedRings, patches, patchRings } = state;
  camera.updateMatrixWorld();
  const { x, y, z } = camera.position;
  viewPlanes(camera, planes);
  skyline.begin(x, y, z);
  seenLow.fill(0);
  seenTall.fill(0);
  const ringOf = (distance) => Math.min(SKYLINE_RINGS - 1, Math.floor(distance / SKYLINE_STEP));

  state.inside.length = 0;
  // Everything in the view, by its distance. In a ring's list: a square `i`, or a larger one or an object below zero
  const { blocks, low, tall, blockLow, blockTall } = map;
  for (let b = 0; b < blocks.length; b++) {
    if (!inView(planes, blockLow, b) && !inView(planes, blockTall, b)) continue;
    const block = blocks[b];
    const distance = block.distance = Math.min(distanceTo(blockLow, b, x, z), distanceTo(blockTall, b, x, z));
    block.low = block.tall = false;
    state.inside.push(block);
    if (distance >= FAR) {
      rings[ringOf(distance)].push(-1 - b);
      continue;
    }
    for (let i = blocks[b].from; i < blocks[b].to; i++) {
      if (!inView(planes, low, i) && !inView(planes, tall, i)) continue;
      distances[i] = Math.min(distanceTo(low, i, x, z), distanceTo(tall, i, x, z));
      rings[ringOf(distances[i])].push(i);
    }
  }
  for (let k = 0; k < objects.length; k++) {
    const { mesh, bounds } = objects[k];
    const distance = distanceTo(bounds, 0, x, z);
    mesh.visible = distance < FAR || inView(planes, bounds, 0);
    if (mesh.visible && distance >= FAR) rings[ringOf(distance)].push(-1 - blocks.length - k);
  }

  // Cars and people, with the ground their shadows fall on
  if (state.sun) _sun.copy(state.sun.position).normalize();
  coverNear(camera, state.shadow?._cascadeData?.[0]?.y || 100);
  updateDistricts(camera);
  moved.length = 0;
  for (const { list, radius, height } of state.movers) {
    const shade = -Math.min(30, height / Math.max(0.05, _sun.y));
    const sx = _sun.x * shade, sz = _sun.z * shade;
    for (const it of list) {
      it.hidden = false;
      it.nearShadow = true;
      const { x: px, z: pz } = it, py = it.y || 0;
      let out = false;
      for (let p = 0; p < 16 && !out; p += 4) out = planes[p] * px + planes[p + 1] * py + planes[p + 2] * pz + planes[p + 3] < -22;
      if (out) continue;
      const i = moved.length, o = i * 6;
      movedBounds[o] = px - radius + Math.min(0, sx);
      movedBounds[o + 1] = px + radius + Math.max(0, sx);
      movedBounds[o + 2] = py;
      movedBounds[o + 3] = py + height;
      movedBounds[o + 4] = pz - radius + Math.min(0, sz);
      movedBounds[o + 5] = pz + radius + Math.max(0, sz);
      it.nearShadow = nearLit.shadedByBounds(movedBounds, i);
      moved.push(it);
      movedRings[ringOf(distanceTo(movedBounds, i, x, z))].push(i);
    }
  }

  // The buildings' small parts
  if (patches) {
    for (const i of patches.near) {
      patches.seen[i] = 0;
      const distance = distanceTo(patches.bounds, i, x, z);
      if (inView(planes, patches.bounds, i, PATCH_ROOM[0] + PATCH_ROOM[1] * distance)) patchRings[ringOf(distance)].push(i);
    }
  }

  // Outwards from the camera: what the buildings gone by hide, and the buildings that aren't hidden themselves
  const hides = (b, i, more = 0) => {
    const o = i * 6;
    return skyline.hides(b[o], b[o + 1], b[o + 4], b[o + 5], b[o + 3] + more);
  };
  for (let r = 0; r < SKYLINE_RINGS; r++) {
    const ring = rings[r], movedRing = movedRings[r], patchRing = patchRings[r];
    if (!ring.length && !movedRing.length && !patchRing.length) continue;
    skyline.advance(r * SKYLINE_STEP);
    for (const i of movedRing) moved[i].hidden = hides(movedBounds, i);
    movedRing.length = 0;
    for (const i of patchRing) {
      const { bounds, seen } = patches;
      if (hides(bounds, i, PATCH_ROOM[2])) continue;
      seen[i] = inView(planes, bounds, i) && !hides(bounds, i) ? 2 : 1;
    }
    patchRing.length = 0;
    for (const i of ring) {
      if (i >= 0) {
        if (inView(planes, low, i) && !hides(low, i)) seenLow[i] = 1;
        if (inView(planes, tall, i) && !hides(tall, i)) {
          seenTall[i] = 1;
          for (const box of boxesIn[i]) skyline.add(box);
        }
      } else if (-1 - i < blocks.length) {
        const b = -1 - i;
        if (inView(planes, blockLow, b) && !hides(blockLow, b)) blocks[b].low = true;
        if (inView(planes, blockTall, b) && !hides(blockTall, b)) blocks[b].tall = true;
      } else {
        const { mesh, bounds } = objects[-1 - i - blocks.length];
        if (hides(bounds, 0)) mesh.visible = false;
      }
    }
    ring.length = 0;
  }

  // The squares to draw, in order, as runs of them: far fewer than there are squares
  lowRuns.length = tallRuns.length = 0;
  for (const { from, to, distance, low: isLow, tall: isTall } of state.inside) {
    if (distance >= FAR) {
      if (isLow) lowRuns.push(from, to, distance);
      if (isTall) tallRuns.push(from, to, distance);
      continue;
    }
    for (let i = from; i < to; i++) {
      if (seenLow[i]) lowRuns.push(i, i + 1, distances[i]);
      if (seenTall[i]) tallRuns.push(i, i + 1, distances[i]);
    }
  }
  for (const { near, far, distance, tall: isTall } of state.pools) {
    const runs = isTall ? tallRuns : lowRuns;
    near.begin();
    if (far) far.begin();
    for (let k = 0; k < runs.length; k += 3) {
      const d = runs[k + 2];
      if (d > distance) continue;
      if (far && d > state.lodDistance) far.add(runs[k], runs[k + 1]);
      else near.add(runs[k], runs[k + 1]);
    }
    near.end();
    if (far) far.end();
  }
  updateCasters(camera);
}

// The props whose shadows can fall into the view: those round the part of it that each cascade covers, drawn out
// towards the sun by as far as their shadows reach
function updateCasters(camera) {
  const { map, shadow, sun, casters } = state;
  if (!casters.length) return;
  const { x, y, z } = camera.position;
  camera.getWorldDirection(_forward);
  const e = camera.projectionMatrix.elements;
  const spread = Math.hypot(1 / e[0], 1 / e[5]);
  const slope = sun ? sun.position.y / Math.max(1e-3, Math.hypot(sun.position.x, sun.position.z)) : 1;
  const reach = Math.min(120, 12 / Math.max(0.05, slope)) + 8;
  for (const c of casters) c.pool.begin();
  const nearDepth = shadow._cascadeData?.[0]?.y || 100;
  // (a phone keeps its far cascade for a few frames, drawn wider than the view)
  for (const [nearOnly, depth] of [[true, nearDepth], [false, SHADOW_FAR * 1.15]]) {
    if (!casters.some((c) => c.nearOnly === nearOnly)) continue;
    const cx = x + _forward.x * depth / 2, cy = y + _forward.y * depth / 2, cz = z + _forward.z * depth / 2;
    const radius = depth * Math.hypot(0.5, spread) + reach;
    const near = (b, i) => {
      const o = i * 6;
      const dy = Math.max(b[o + 2] - cy, cy - b[o + 3], 0), d = distanceTo(b, i, cx, cz);
      return d * d + dy * dy < radius * radius;
    };
    for (let b = 0; b < map.blocks.length; b++) {
      if (!near(map.blockLow, b) && !near(map.blockTall, b)) continue;
      for (let i = map.blocks[b].from; i < map.blocks[b].to; i++) {
        const isLow = near(map.low, i), isTall = near(map.tall, i);
        if (isLow || isTall) for (const c of casters) if (c.nearOnly === nearOnly && (c.tall ? isTall : isLow)) c.pool.add(i, i + 1);
      }
    }
  }
  for (const c of casters) c.pool.end();
}

export { Pool, setupSceneCulling, updateSceneCulling, SHADOW_PROXY_LAYER, NEAR_SHADOW_LAYER };
