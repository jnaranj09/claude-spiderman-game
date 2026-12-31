// The web line: one thin strand that opens, just before the wall, into a small slice of spider web: three straight threads whose
// ends hold on to the wall, joined by curved ones. Drawn after a picture; the numbers under it are measured off that.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, length, max, positionLocal, screenSize, modelWorldMatrix, vec4, uniform, time, mix, color, exp } from 'three/tsl';

export const LINE = {
  thick: 0.0068,   // m: its radius, close up
  least: 1.4,      // ...and never less than this many of the screen's own pixels, or it would break up into dots far away
  fan: 5.5,        // m: how far from the wall it opens, at most
  share: 0.26      // ...and as a share of the whole web, for short ones
};
// What makes it read as web and not as a wire, each on or off: `net`, two finer threads that cross on it over and over, leaving a row of narrow gaps, as in a net; `hairs`, stray
// bits of silk; `drops`, beads of glue; `shine`, a glint that runs up it
export const FX = { net: false, hairs: false, drops: false, shine: false };
const NET = { pieces: 130, reach: 24, wide: 0.06, turn: 0.8, sides: [1, -1] };
const HAIRS = { count: 44, every: 0.24, long: 0.15 };
const DROPS = { count: 34, every: 0.3, big: 3 };
// (their pieces, in the order they're laid)
const EXTRAS = [NET.pieces, NET.pieces, ...Array(HAIRS.count).fill(4), ...Array(DROPS.count).fill(4)];
const uThick = uniform(LINE.thick), uLeast = uniform(LINE.least), uShine = uniform(0);
export function setLine() { uThick.value = LINE.thick; uLeast.value = LINE.least; uShine.value = FX.shine ? 1 : 0; }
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

function build(threads) {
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
  geo.setAttribute('up', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage)); // (how far up the web, for the glint)
  geo.setIndex(index);
  return geo;
}
export function lineMaterial(seen = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({ color: 0xf0f6ff, side: THREE.DoubleSide, ...seen });
  const far = length(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.sub(cameraPosition));
  const pixel = far.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y));
  const from = attribute('up', 'float').sub(time.mul(26).mod(40)).div(1.3), glint = exp(from.mul(from).negate()).mul(uShine);
  mat.positionNode = positionLocal.add(attribute('across', 'vec3').mul(max(uThick, pixel.mul(uLeast)).mul(glint.mul(0.7).add(1))));
  mat.colorNode = mix(mix(color(0xf0f6ff), color(0xb4c4dc), uShine), color(0xffffff), glint);
  return mat;
}
export const lineGeometry = () => build([RINGS, ...EXTRAS, 1, 1, 1, ...CROSS.map(() => BEND)]);
export const fanGeometry = () => build([1, 1, 1, ...CROSS.map(() => BEND)]);

const _d = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3();
const _w = new THREE.Vector3(), _apex = new THREE.Vector3(), _q = new THREE.Vector3(), _r = new THREE.Vector3(), _s = new THREE.Vector3(), _way = new THREE.Vector3();
const COS = [1, Math.cos(Math.PI * 2 / 3), Math.cos(Math.PI * 4 / 3)], SIN = [0, Math.sin(Math.PI * 2 / 3), Math.sin(Math.PI * 4 / 3)];

function across(way) {
  _a.set(Math.abs(way.y) < 0.9 ? 0 : 1, Math.abs(way.y) < 0.9 ? 1 : 0, 0).cross(way).normalize();
  _b.crossVectors(way, _a);
}
let _up = 0; // (how far up the web what's being laid is)
function ring(geo, k, at, r = 1) {
  const pos = geo.attributes.position.array, out = geo.attributes.across.array;
  for (let side = 0; side < 3; side++) {
    const o = (k * 3 + side) * 3;
    geo.attributes.up.array[k * 3 + side] = _up;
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

// The extras along a strand `len` long: `at(d, out)`, d metres up from his hand. They're counted from the wall end, so that they stay
// on the web as it's hauled in; and only near him, where they can be seen
const _ea = new THREE.Vector3(), _eh = new THREE.Vector3(), _eside = new THREE.Vector3(), _eout = new THREE.Vector3(), _eway = new THREE.Vector3(), _ep = new THREE.Vector3();
const any = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
const fade = (d, from, to) => { const u = Math.max(0, Math.min(1, (d - from) / (to - from))); return 1 - u * u * (3 - 2 * u); };
function layExtras(geo, k, len, way, eye, at) {
  _eway.copy(way);
  _eside.crossVectors(way, eye);
  if (_eside.lengthSq() < 0.01) _eside.set(1, 0, 0).cross(way);
  _eside.normalize(); _eout.crossVectors(_eway, _eside);
  across(_eway);
  at(0, _ep); _up = 0;
  const none = (count) => { for (let i = 0; i < count; i++) ring(geo, k++, _ep, 0); };
  NET.sides.forEach((which) => {
    if (!FX.net) return none(NET.pieces + 1);
    const reach = Math.min(len, NET.reach);
    for (let i = 0; i <= NET.pieces; i++) {
      const d = reach * (i / NET.pieces) ** 1.8, wide = NET.wide * fade(d, 9, NET.reach) * Math.min(1, d / 0.5) * Math.min(1, (len - d) / 0.5);
      const e = len - d, swing = which * Math.sin((e + 0.18 * Math.sin(e * 1.3)) / NET.turn * Math.PI) * (0.78 + 0.22 * Math.sin(e * 2.1 + which));
      at(d, _ea).addScaledVector(_eside, swing * wide);
      _up = d; ring(geo, k++, _ea, 0.5);
    }
  });
  const spots = (what, on, rings, lay) => {
    const first = Math.ceil(len / what.every) - 1;
    for (let j = 0; j < what.count; j++) {
      const i = first - j, d = len - (i + 0.8 * any(i, 1)) * what.every;
      if (!on || i < 0 || d < 0.05 || d > len - 0.05) none(rings); else { _up = d; lay(i, d, fade(d, what.count * what.every * 0.55, what.count * what.every)); }
    }
  };
  spots(HAIRS, FX.hairs, 5, (i, d, size) => {
    const out = (i % 2 ? 1 : -1) * (0.5 + 0.5 * any(i, 2)), long = HAIRS.long * (0.4 + 0.6 * any(i, 3)) * size, curl = any(i, 4) - 0.3;
    for (let j = 0; j < 5; j++) { // (it leaves along the web and curls away from it)
      const u = j / 4;
      at(d, _ea).addScaledVector(_eway, long * (u - 0.6 * u * u)).addScaledVector(_eside, out * long * u * u * 0.8).addScaledVector(_eout, curl * long * u * u);
      _ea.y -= long * 0.25 * u * u;
      across(_eh.set(0, 0, 0).addScaledVector(_eway, 1 - 1.2 * u).addScaledVector(_eside, out * 1.6 * u).addScaledVector(_eout, curl * 2 * u).normalize());
      ring(geo, k++, _ea, 0.5 - 0.35 * u);
    }
  });
  across(_eway);
  spots(DROPS, FX.drops, 5, (i, d, size) => {
    const big = 1 + (DROPS.big * (0.45 + 0.55 * any(i, 3)) - 1) * size, long = 0.011 * big;
    for (let j = 0; j < 5; j++) ring(geo, k++, at(Math.max(0, Math.min(len, d + (j - 2) * long)), _ea), big * [0.2, 0.8, 1, 0.8, 0.2][j]);
  });
  return k;
}

function done(geo, k) {
  geo.setDrawRange(0, geo.index.count);
  geo.attributes.position.needsUpdate = geo.attributes.across.needsUpdate = geo.attributes.up.needsUpdate = true;
  if (k !== undefined) geo.attributes.across.array.fill(0, k * 9);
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
  for (let i = 0; i <= RINGS; i++) { _up = to1 * i / RINGS; ring(geo, i, point(i / RINGS, _p)); }
  let k = layExtras(geo, RINGS + 1, to1, _way, eye, (d, out) => point(d / to1, out));
  _up = to1;
  if (open) { point(1, _apex).add(from); k = layFan(geo, k, from, _apex, to, ends, normal); }
  done(geo, k);
}
// The strand along any curve: `at(u, out)`, u 0..1
export function layAlong(mesh, at, len, eye) {
  const geo = mesh.geometry;
  at(0, _raised); mesh.position.copy(_raised);
  for (let i = 0; i <= RINGS; i++) {
    at(Math.min(1, (i + 0.4) / RINGS), _q); at(Math.max(0, (i - 0.4) / RINGS), _t); _way.subVectors(_q, _t);
    if (_way.lengthSq() < 1e-10) _way.set(0, 1, 0);
    across(_way.normalize()); _up = -99; ring(geo, i, at(i / RINGS, _p).sub(_raised));
  }
  at(1, _q); _way.subVectors(_q, _raised); if (_way.lengthSq() < 1e-6) _way.set(0, -1, 0);
  done(geo, layExtras(geo, RINGS + 1, len, _way.normalize(), eye, (d, out) => at(d / len, out).sub(_raised)));
}
// What's left on the wall: the same fan, sunk flat
export function layLeft(mesh, at, way, normal, eye, size) {
  let H = heldAt(at);
  if (!H) { H = held[next]; next = (next + 1) % held.length; H.at.copy(at); H.size = size; H.way.copy(way); fanEnds(way, normal, eye, size, H.ends); }
  mesh.position.copy(at);
  _up = -99;
  layFan(mesh.geometry, 0, at, fallenApex(H, normal, _raised), at, H.ends, normal);
  done(mesh.geometry);
}
