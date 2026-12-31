// The web line: one thin strand that opens, just before the wall, into a small slice of spider web: three straight threads whose
// ends hold on to the wall, joined by curved ones. Drawn after a picture; the numbers under it are measured off that.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, length, max, positionLocal, float, screenSize, modelWorldMatrix, vec4 } from 'three/tsl';

export const LINE = {
  thick: 0.0045,   // m: its radius, close up
  least: 0.95,     // ...and never less than this many of the screen's own pixels, or it would break up into dots far away
  fan: 5.5,        // m: how far from the wall it opens, at most
  share: 0.26      // ...and as a share of the whole web, for short ones
};
// The two outer threads against the middle one, which runs straight on: how far to its side they end up, and how far short of its end
const SIDES = [{ out: 0.345, back: 0.187 }, { out: -0.15, back: 0.26 }];
// The curved ones: from the middle thread (how far along it) to the outer one (how far along that)
const CROSS = [
  [0, 0.21, 0.21], [0, 0.38, 0.42], [0, 0.58, 0.6], [0, 0.71, 0.77], [0, 0.89, 0.95],
  [1, 0.21, 0.27], [1, 0.46, 0.7], [1, 0.57, 0.84], [1, 0.71, 1]
];
const BOW = 0.24;        // how far each bellies out, away from the hand, as a share of its width
const RINGS = 72;        // pieces along the strand, for its curve and its wiggle
const BEND = 8;          // pieces in a curved thread

function build(threads, material) {
  const geo = new THREE.BufferGeometry(), index = [];
  let n = 0;
  for (const pieces of threads) {
    for (let ring = 0; ring <= pieces; ring++) for (let side = 0; side < 3; side++) {
      if (ring < pieces) { const a = n + ring * 3 + side, b = n + ring * 3 + (side + 1) % 3; index.push(a, a + 3, b, b, a + 3, b + 3); }
    }
    n += (pieces + 1) * 3;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('across', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(index);
  return geo;
}
export function lineMaterial(seen = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({ color: 0xf0f6ff, side: THREE.DoubleSide, ...seen });
  const far = length(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.sub(cameraPosition));
  const pixel = far.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y));
  mat.positionNode = positionLocal.add(attribute('across', 'vec3').mul(max(float(LINE.thick), pixel.mul(LINE.least))));
  return mat;
}
export const lineGeometry = () => build([RINGS, 1, 1, 1, ...CROSS.map(() => BEND)]);
export const fanGeometry = () => build([1, 1, 1, ...CROSS.map(() => BEND)]);

const _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3();
const _w = new THREE.Vector3(), _apex = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _s = new THREE.Vector3(), _way = new THREE.Vector3();
const COS = [1, Math.cos(Math.PI * 2 / 3), Math.cos(Math.PI * 4 / 3)], SIN = [0, Math.sin(Math.PI * 2 / 3), Math.sin(Math.PI * 4 / 3)];

function across(way) {
  _a.set(Math.abs(way.y) < 0.9 ? 0 : 1, Math.abs(way.y) < 0.9 ? 1 : 0, 0).cross(way).normalize();
  _b.crossVectors(way, _a);
}
function ring(geo, k, at, r = 1) {
  const pos = geo.attributes.position.array, out = geo.attributes.across.array;
  for (let side = 0; side < 3; side++) {
    const o = (k * 3 + side) * 3;
    pos[o] = at.x; pos[o + 1] = at.y; pos[o + 2] = at.z;
    out[o] = (_a.x * COS[side] + _b.x * SIN[side]) * r; out[o + 1] = (_a.y * COS[side] + _b.y * SIN[side]) * r; out[o + 2] = (_a.z * COS[side] + _b.z * SIN[side]) * r;
  }
}

// Where the ends of the outer threads hold on, from the middle one's end. `eye`: the way from him to the camera, so that a
// web shot straight at a wall opens across the view and isn't seen edge on
export function fanEnds(way, normal, eye, size, ends) {
  const wall = normal.lengthSq() > 0.5;
  // (on a wall, square to the web's own line along it, so it lies there as wide as it's drawn)
  if (wall) _w.crossVectors(normal, way);
  if (!wall || _w.lengthSq() < 0.1) {
    _w.crossVectors(way, eye);
    if (wall) _w.addScaledVector(normal, -_w.dot(normal));
    if (_w.lengthSq() < 0.01) { _w.set(0, 1, 0).cross(wall ? normal : way); if (_w.lengthSq() < 0.01) _w.set(1, 0, 0); }
  }
  _w.normalize();
  if (_w.y < 0) _w.negate();
  SIDES.forEach((s, i) => {
    ends[i].copy(way).multiplyScalar(-s.back);
    if (wall) ends[i].addScaledVector(normal, -ends[i].dot(normal));
    ends[i].addScaledVector(_w, s.out).multiplyScalar(size);
  });
}

// The fan, from where the strand opens (`apex`) to the wall: positions from `from`, into `geo` from ring `k` on
function layFan(geo, k, from, apex, at, ends, normal) {
  const wall = normal.lengthSq() > 0.5;
  _q.subVectors(apex, from); _t.subVectors(at, from);
  const tip = [_t, _r.addVectors(_t, ends[0]), _s.addVectors(_t, ends[1])];
  for (const end of tip) { across(_way.subVectors(end, _q).normalize()); ring(geo, k++, _q); ring(geo, k++, end); }
  for (const [side, a, b] of CROSS) {
    const A = _pa.lerpVectors(_q, tip[0], a), B = _pb.lerpVectors(_q, tip[side + 1], b), wide = A.distanceTo(B);
    _mid.addVectors(A, B).multiplyScalar(0.5);
    _belly.subVectors(_mid, _q).normalize().multiplyScalar(wide * BOW * 2).add(_mid);
    for (let i = 0; i <= BEND; i++) {
      const u = i / BEND, v = 1 - u;
      _p.set(0, 0, 0).addScaledVector(A, v * v).addScaledVector(_belly, 2 * u * v).addScaledVector(B, u * u);
      if (wall) { const deep = _p.dot(normal) - _t.dot(normal); if (deep < 0) _p.addScaledVector(normal, -deep); } // (on the wall, not in it)
      across(_way.set(0, 0, 0).addScaledVector(A, -v).addScaledVector(_belly, v - u).addScaledVector(B, u).normalize());
      ring(geo, k++, _p, 0.85);
    }
  }
  return k;
}
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _mid = new THREE.Vector3(), _belly = new THREE.Vector3();

function done(geo, k) {
  geo.setDrawRange(0, geo.index.count);
  geo.attributes.position.needsUpdate = geo.attributes.across.needsUpdate = true;
  if (k !== undefined) for (const pos = geo.attributes.position.array, o = (k * 3 - 1) * 3; k * 9 < pos.length; k++) for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) pos[(k * 3 + j) * 3 + c] = pos[o + c];
}

// Where each web that's holding has its ends, so they stay put on the wall while he swings under them, whichever strand draws it
const held = Array.from({ length: 8 }, () => ({ at: new THREE.Vector3(0, -999, 0), size: 0, way: new THREE.Vector3(), ends: [new THREE.Vector3(), new THREE.Vector3()] }));
let next = 0;
const _ends = [new THREE.Vector3(), new THREE.Vector3()], _raised = new THREE.Vector3();
export const heldAt = (at) => held.find((h) => h.at.distanceToSquared(at) < 0.01);
// (where the strand would open if it lay on the wall)
export function fallenApex(H, normal, out) {
  out.copy(H.way).addScaledVector(normal, -H.way.dot(normal));
  if (out.lengthSq() < 0.02) out.copy(H.ends[0]).negate();
  return out.normalize().multiplyScalar(-H.size * 0.9).add(H.at).addScaledVector(normal, 0.05);
}

// The strand from `from` to `to`. `open`: 0 no fan (a piece between his hands, or the loose end), 1 flying out, 2 on the wall.
// `fall`: 0..1, let go of: the fan sinks flat to the wall as the strand springs back to it
export function layLine(mesh, from, to, open, normal, eye, hang = 0, shake = 0, fall = 0) {
  const geo = mesh.geometry;
  mesh.position.copy(from);
  _d.subVectors(to, from);
  const len = Math.max(_d.length(), 1e-3);
  _d.multiplyScalar(1 / len);
  let ends = _ends, size = 0;
  _apex.copy(to);
  if (open) {
    size = Math.min(LINE.fan, len * LINE.share);
    if (open === 2) {
      let H = heldAt(to);
      if (!H) { H = held[next]; next = (next + 1) % held.length; H.at.copy(to); H.size = size; H.way.copy(_d); fanEnds(_d, normal, eye, size, H.ends); }
      ends = H.ends; size = Math.min(H.size, len * 0.45);
      if (fall > 0) { fallenApex(H, normal, _raised); _apex.addScaledVector(_d, -size).lerp(_raised, fall); size = 0; }
    } else fanEnds(_d, normal, eye, size, ends);
    _apex.addScaledVector(_d, -size);
  }
  // (its curve and its wiggle are the whole web's, and the fan hangs from where that has the strand's end)
  _q.subVectors(_apex, from);
  const to1 = Math.max(_q.length(), 1e-3), share = Math.min(1, to1 / len);
  across(_way.copy(_q).multiplyScalar(1 / to1));
  _w.copy(_b);
  const point = (along, out) => {
    out.copy(_q).multiplyScalar(along);
    const k = along * share;
    out.addScaledVector(_w, shake * Math.sin(k * Math.PI * 3));
    out.y -= hang * 4 * k * (1 - k);
    return out;
  };
  for (let i = 0; i <= RINGS; i++) ring(geo, i, point(i / RINGS, _p));
  let k = RINGS + 1;
  if (open) { point(1, _apex).add(from); k = layFan(geo, k, from, _apex, to, ends, normal); }
  done(geo, k);
}
// The strand along any curve: `at(u, out)`, u 0..1
export function layAlong(mesh, at) {
  const geo = mesh.geometry;
  at(0, _raised); mesh.position.copy(_raised);
  for (let i = 0; i <= RINGS; i++) {
    at(Math.min(1, (i + 0.4) / RINGS), _q); at(Math.max(0, (i - 0.4) / RINGS), _t); _way.subVectors(_q, _t);
    if (_way.lengthSq() < 1e-10) _way.set(0, 1, 0);
    across(_way.normalize()); ring(geo, i, at(i / RINGS, _p).sub(_raised));
  }
  done(geo, RINGS + 1);
}
// What's left on the wall: the same fan, sunk flat
export function layLeft(mesh, at, way, normal, eye, size) {
  let H = heldAt(at);
  if (!H) { H = held[next]; next = (next + 1) % held.length; H.at.copy(at); H.size = size; H.way.copy(way); fanEnds(way, normal, eye, size, H.ends); }
  mesh.position.copy(at);
  layFan(mesh.geometry, 0, at, fallenApex(H, normal, _raised), at, H.ends, normal);
  done(mesh.geometry);
}
