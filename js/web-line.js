// The web line: one thin strand that opens, just before the wall, into a cone of spider web: straight threads all the way round, joined by
// curved ones. It holds on to the wall within the small round web there, each thread where it happened to stick: no true circle.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, length, max, positionLocal, screenSize, modelWorldMatrix, vec4, float } from 'three/tsl';

export const LINE = {
  thick: 0.0035,   // m: its radius, close up
  least: 0.75,     // ...and never less than this many of the screen's own pixels, or it would break up into dots far away
  fan: 2.8,        // m: how far from the wall it opens, at most
  share: 0.16,     // ...and as a share of the whole web, for short ones
  color: 0xd0dbec  // a little off white: pure white glares against the flat colours
};
// What makes it read as web and not as a wire: two finer threads wound close against it, and tiny knots where the silk has bunched up,
// on it and on them
const LINES = { pieces: 150, reach: 15, wide: 0.015, turn: 0.42, sides: [1, -1] };
const BUMPS = { count: 80, every: 0.15, big: 1.65 };
// (their pieces, in the order they're laid)
const EXTRAS = [LINES.pieces, LINES.pieces, ...Array(BUMPS.count).fill(4)];
// How far along its threads, from where the strand opens to the wall, the curved ones go round it. The last closes it, just off the wall: on it, it
// would be lost among the round web's own
const CROSS = [0.29, 0.5, 0.71, 0.9], UNEVEN = 0.13;
// The threads of it, and where they hold on: how far out (m), how far from evenly spread, how much flatter one way than the other, and how
// far its middle is from the round web's
const CONE = { threads: 5, least: 0.15, most: 0.33, spread: 0.75, flat: 0.32, off: 0.05 }; // (about half as wide as the round web: as wide, the two run into one)
const FINE = { straight: 0.7, curved: 0.5 }; // how thick they are, of the strand: any more, and from a street away it's a white patch
const BOW = 0.2;         // how far each bellies out, away from the hand, as a share of its width
// The small round web where it struck: threads out from the middle, no two as long, and turns of finer ones slung between them
const ROUND = { threads: 7, least: 0.36, most: 0.66, turns: [0.34, 0.62, 0.86], bend: 4 };
// How much of the webbing is missing: of the round web while it holds, and of all of it once he has let go
const GAPS = { held: 0.16, left: 0.36 };
const RINGS = 72;        // pieces along the strand, for its curve and its wiggle
const BEND = 6;          // pieces in a curved thread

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
  geo.setIndex(index);
  return geo;
}
export function lineMaterial(seen = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({ color: LINE.color, side: THREE.DoubleSide, ...seen });
  const far = length(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.sub(cameraPosition));
  const pixel = far.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y));
  mat.positionNode = positionLocal.add(attribute('across', 'vec3').mul(max(float(LINE.thick), pixel.mul(LINE.least))));
  return mat;
}
const FAN = [...Array(CONE.threads).fill(1), ...Array(CONE.threads * CROSS.length).fill(BEND)];
export const lineGeometry = () => build([RINGS, ...EXTRAS, ...FAN]);
export const fanGeometry = () => build([...FAN, ...Array(ROUND.threads).fill(1), ...Array(ROUND.threads * ROUND.turns.length).fill(ROUND.bend)]);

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

// The round web's threads, from its middle: which way each goes on the wall, and how far
const any = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
const spoke = (seed, i) => { const n = i % ROUND.threads; return [(i + 0.55 * (any(seed, n + 30) - 0.5)) / ROUND.threads * Math.PI * 2, ROUND.least + (ROUND.most - ROUND.least) * (n % 2 ? 0.55 + 0.45 * any(seed, n + 40) : 0.45 * any(seed, n + 40))]; };
const OFF = 0.04;        // m: how far off the wall it's all drawn
const _ru = new THREE.Vector3(), _rw = new THREE.Vector3();
// (its two ways across the wall: on from where the web came, and square to that. With no wall, on a lamp or a tree: square to the web)
function roundWays(way, normal) {
  const face = normal.lengthSq() > 0.5 ? normal : way;
  _ru.copy(way).addScaledVector(face, -way.dot(face));
  if (_ru.lengthSq() < 0.02) { _ru.set(0, 1, 0).addScaledVector(face, -face.y); if (_ru.lengthSq() < 0.02) _ru.set(1, 0, 0).addScaledVector(face, -face.x); }
  _ru.normalize(); _rw.crossVectors(face, _ru);
}
// Where the threads of the cone hold on, from the middle of the round web: all the way round it, but no two as far out or as far apart,
// and not at the ends of the round web's own (lined up with those it looks made by a machine)
export function fanEnds(way, normal, seed, size, ends) {
  roundWays(way, normal);
  const long = any(seed, 160) * Math.PI, offX = (any(seed, 161) - 0.5) * 2 * CONE.off, offY = (any(seed, 162) - 0.5) * 2 * CONE.off;
  for (let i = 0; i < CONE.threads; i++) {
    const a = (i + CONE.spread * (any(seed, i + 170) - 0.5)) / CONE.threads * Math.PI * 2;
    const r = (CONE.least + (CONE.most - CONE.least) * any(seed, i + 180)) * (1 - CONE.flat * Math.sin(a - long) ** 2);
    ends[i].set(0, 0, 0).addScaledVector(_ru, (Math.cos(a) * r + offX) * size).addScaledVector(_rw, (Math.sin(a) * r + offY) * size).addScaledVector(normal, OFF);
  }
}

// The cone, from where the strand opens (`apex`) to the wall: positions from `from`, into `geo` from ring `k` on
// `torn`: he has let go, and some of its curved threads have snapped, some whole and some only half
function layFan(geo, k, from, apex, at, ends, normal, seed, torn = false) {
  const wall = normal.lengthSq() > 0.5, N = ends.length;
  _q.subVectors(apex, from); _t.subVectors(at, from);
  for (const end of ends) { _r.addVectors(_t, end); across(_way.subVectors(_r, _q).normalize()); ring(geo, k++, _q, FINE.straight); ring(geo, k++, _r, FINE.straight); }
  CROSS.forEach((along, c) => {
    const spot = (i, out) => out.lerpVectors(_q, _r.addVectors(_t, ends[i % N]), along + UNEVEN * (any(seed, i % N + c * 9 + 130) - 0.5));
    for (let i = 0; i < N; i++) {
      const luck = torn ? any(seed, i + c * 9 + 10) : 1, whole = luck < GAPS.left * 0.6 ? 0 : luck < GAPS.left * 1.3 ? 0.42 : 1;
      const A = spot(i, _pa), B = spot(i + 1, _pb), wide = A.distanceTo(B) * (0.5 + any(seed, i + c * 9 + 200));
      _mid.addVectors(A, B).multiplyScalar(0.5);
      _belly.subVectors(_mid, _q).normalize().multiplyScalar(wide * BOW * 2).add(_mid);
      for (let j = 0; j <= BEND; j++) {
        const u = j / BEND * whole, v = 1 - u;
        _p.set(0, 0, 0).addScaledVector(A, v * v).addScaledVector(_belly, 2 * u * v).addScaledVector(B, u * u);
        if (wall) { const deep = _p.dot(normal) - _t.dot(normal) - OFF; if (deep < 0) _p.addScaledVector(normal, -deep); } // (on the wall, not in it)
        across(_way.set(0, 0, 0).addScaledVector(A, -v).addScaledVector(_belly, v - u).addScaledVector(B, u).normalize());
        ring(geo, k++, _p, whole ? FINE.curved : 0);
      }
    }
  });
  return k;
}
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _mid = new THREE.Vector3(), _belly = new THREE.Vector3();

// The extras along a strand `len` long: `at(d, out)`, d metres up from his hand. They're counted from the wall end, so that they stay
// on the web as it's hauled in; and only near him, where they can be seen
const _ea = new THREE.Vector3(), _eside = new THREE.Vector3(), _eway = new THREE.Vector3(), _ep = new THREE.Vector3();
const fade = (d, from, to) => { const u = Math.max(0, Math.min(1, (d - from) / (to - from))); return 1 - u * u * (3 - 2 * u); };
function layExtras(geo, k, len, way, eye, at) {
  _eway.copy(way);
  _eside.crossVectors(way, eye);
  if (_eside.lengthSq() < 0.01) _eside.set(1, 0, 0).cross(way);
  _eside.normalize();
  across(_eway);
  at(0, _ep);
  const none = (count) => { for (let i = 0; i < count; i++) ring(geo, k++, _ep, 0); };
  LINES.sides.forEach((which) => {
    const reach = Math.min(len, LINES.reach);
    for (let i = 0; i <= LINES.pieces; i++) {
      const d = reach * (i / LINES.pieces) ** 1.5, wide = LINES.wide * fade(d, 7, LINES.reach) * Math.min(1, d / 0.3) * Math.min(1, (len - d) / 0.3);
      const e = len - d, swing = which * Math.sin((e + 0.18 * Math.sin(e * 1.3)) / LINES.turn * Math.PI) * (0.78 + 0.22 * Math.sin(e * 2.1 + which));
      at(d, _ea).addScaledVector(_eside, swing * wide);
      ring(geo, k++, _ea, 0.5);
    }
  });
  const first = Math.ceil(len / BUMPS.every) - 1, last = BUMPS.count * BUMPS.every;
  for (let j = 0; j < BUMPS.count; j++) {
    const i = first - j, d = len - (i + 0.8 * any(i, 1)) * BUMPS.every;
    if (i < 0 || d < 0.05 || d > len - 0.05) { none(5); continue; }
    // (no two alike, a little to one side or the other; about as long as they're thick)
    const size = fade(d, last * 0.55, last), big = 1 + (BUMPS.big * (0.6 + 0.4 * any(i, 3)) - 1) * size, long = LINE.thick * big * (0.7 + 0.8 * any(i, 5));
    const off = (any(i, 2) - 0.5) * LINES.wide * size * 1.3;
    for (let n = 0; n < 5; n++) ring(geo, k++, at(Math.max(0, Math.min(len, d + (n - 2) * long)), _ea).addScaledVector(_eside, off), big * [0.3, 0.85, 1, 0.75, 0.25][n]);
  }
  return k;
}

function done(geo, k) {
  geo.setDrawRange(0, geo.index.count);
  geo.attributes.position.needsUpdate = geo.attributes.across.needsUpdate = true;
  if (k !== undefined) geo.attributes.across.array.fill(0, k * 9);
  if (k !== undefined) for (const pos = geo.attributes.position.array, o = (k * 3 - 1) * 3; k * 9 < pos.length; k++) for (let j = 0; j < 3; j++) for (let c = 0; c < 3; c++) pos[(k * 3 + j) * 3 + c] = pos[o + c];
}

// Where each web that's holding has its ends, so they stay put on the wall while he swings under them, whichever strand draws it
const newEnds = () => Array.from({ length: CONE.threads }, () => new THREE.Vector3());
const held = Array.from({ length: 8 }, () => ({ at: new THREE.Vector3(0, -999, 0), size: 0, seed: 0, way: new THREE.Vector3(), ends: newEnds() }));
let next = 0, webs = 0;
const _ends = newEnds(), _raised = new THREE.Vector3();
export const heldAt = (at) => held.find((h) => h.at.distanceToSquared(at) < 0.01);
// (where the strand would open if it lay on the wall: nearer its ends, as nothing pulls on it any more)
export function fallenApex(H, normal, out) {
  out.copy(H.way).addScaledVector(normal, -H.way.dot(normal));
  if (out.lengthSq() < 0.02) out.copy(H.ends[0]).negate();
  return out.normalize().multiplyScalar(-H.size * 0.62).add(H.at).addScaledVector(normal, 0.05);
}

// (how wide it is, on its way out or with no wall to lie on: a short one narrower)
const opened = (size) => Math.min(1, size / 1.2);
// The strand from `from` to `to`. `open`: 0 no fan (a piece between his hands, or the loose end), 1 flying out, 2 on the wall.
// `fall`: 0..1, let go of: the fan sinks flat to the wall as the strand springs back to it
export function layLine(mesh, from, to, open, normal, eye, hang = 0, shake = 0, fall = 0) {
  const geo = mesh.geometry;
  mesh.position.copy(from);
  _d.subVectors(to, from);
  const len = Math.max(_d.length(), 1e-3);
  _d.multiplyScalar(1 / len);
  let ends = _ends, size = 0, seed = webs + 1, torn = false;
  _apex.copy(to);
  if (open) {
    size = Math.min(LINE.fan, len * LINE.share);
    if (open === 2) {
      let H = heldAt(to);
      if (!H) { H = held[next]; next = (next + 1) % held.length; H.at.copy(to); H.seed = ++webs; H.size = size; H.way.copy(_d); fanEnds(_d, normal, H.seed, normal.lengthSq() > 0.5 ? 1 : opened(size), H.ends); }
      ends = H.ends; seed = H.seed; size = Math.min(H.size, len * 0.45);
      torn = fall > 0.2; // (they snap as it springs back)
      if (fall > 0) { fallenApex(H, normal, _raised); _apex.addScaledVector(_d, -size).lerp(_raised, fall); size = 0; }
    } else fanEnds(_d, normal, seed, opened(size), ends);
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
  let k = layExtras(geo, RINGS + 1, to1, _way, eye, (d, out) => point(d / to1, out));
  if (open) { point(1, _apex).add(from); k = layFan(geo, k, from, _apex, to, ends, normal, seed, torn); }
  done(geo, k);
}
// The strand along any curve: `at(u, out)`, u 0..1
export function layAlong(mesh, at, len, eye) {
  const geo = mesh.geometry;
  at(0, _raised); mesh.position.copy(_raised);
  for (let i = 0; i <= RINGS; i++) {
    at(Math.min(1, (i + 0.4) / RINGS), _q); at(Math.max(0, (i - 0.4) / RINGS), _t); _way.subVectors(_q, _t);
    if (_way.lengthSq() < 1e-10) _way.set(0, 1, 0);
    across(_way.normalize()); ring(geo, i, at(i / RINGS, _p).sub(_raised));
  }
  at(1, _q); _way.subVectors(_q, _raised); if (_way.lengthSq() < 1e-6) _way.set(0, -1, 0);
  done(geo, layExtras(geo, RINGS + 1, len, _way.normalize(), eye, (d, out) => at(d / len, out).sub(_raised)));
}
// The round web, flat on the wall round `H.at`: positions from there
function layRound(geo, k, H, normal, gaps) {
  const { threads, turns, bend } = ROUND, seed = H.seed;
  roundWays(H.way, normal);
  across(normal);
  const spot = (x, y) => _p.set(0, 0, 0).addScaledVector(_ru, x).addScaledVector(_rw, y).addScaledVector(normal, OFF);
  for (let i = 0; i < threads; i++) {
    const [a, r] = spoke(seed, i);
    ring(geo, k++, spot(0, 0)); ring(geo, k++, spot(Math.cos(a) * r, Math.sin(a) * r), 0.6);
  }
  turns.forEach((turn, t) => {
    for (let i = 0; i < threads; i++) {
      const [a, ra] = spoke(seed, i), [b, rb] = spoke(seed, i + 1), near = Math.min(ra, rb), out = i + 1 === threads ? Math.PI * 2 : 0;
      const r0 = Math.min(ra * 0.92, near * turn * (0.95 + 0.2 * any(seed, i + t * 9 + 50))), r1 = Math.min(rb * 0.92, near * turn * (0.95 + 0.2 * any(seed, (i + 1) % threads + t * 9 + 50)));
      const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0, x1 = Math.cos(b) * r1, y1 = Math.sin(b) * r1;
      const there = any(seed, i + t * 9 + 80) >= gaps ? 0.75 : 0;
      for (let j = 0; j <= bend; j++) { // (sagging in towards the middle)
        const u = j / bend, v = 1 - u, m = u * v * 2 * 0.36;
        ring(geo, k++, spot(x0 * v * v + x1 * u * u + (x0 + x1) * m * 1.15, y0 * v * v + y1 * u * u + (y0 + y1) * m * 1.15), there);
      }
    }
  });
  return k;
}
// What's on the wall besides the strand: the round web while that holds, and once it's `left`, the same fan as well, sunk flat, with
// some of the threads of both gone
const FAN_RINGS = CONE.threads * (2 + CROSS.length * (BEND + 1));
export function layWall(mesh, at, normal, left) {
  const H = heldAt(at), geo = mesh.geometry;
  if (!H) return false;
  mesh.position.copy(at);
  if (left) layFan(geo, 0, at, fallenApex(H, normal, _raised), at, H.ends, normal, H.seed, true);
  else { geo.attributes.across.array.fill(0, 0, FAN_RINGS * 9); geo.attributes.position.array.fill(0, 0, FAN_RINGS * 9); }
  layRound(geo, FAN_RINGS, H, normal, left ? GAPS.left : GAPS.held);
  done(geo);
  return true;
}
