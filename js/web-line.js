// The web line: one thin strand that opens, just before the wall, into a cone of spider web: straight threads all the way round, joined by
// curved ones. It holds on to the wall within the small round web there, each thread where it happened to stick: no true circle.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, clamp, float, length, log, materialOpacity, max, mix, modelWorldMatrix, positionLocal, screenSize, step, uniform, varying, vec4 } from 'three/tsl';
import { CLOSER, WEB, WEB_STEPS, webSteps } from './web-style.js';

// What makes it read as web and not as a wire: two finer threads wound close against it, and tiny knots where the silk has bunched up,
// on it and on them
const LINES = { pieces: 150, sides: [1, -1] };
// (as many of them as it takes, as far as they're drawn: 80 was 4 m of them at their closest, and none on the rest of the web)
const MOST_KNOTS = 800, LOOSE = 10; // (m: there's never more of it loose than that, see js/loose-web.js)
const knots = (len = Infinity) => Math.min(MOST_KNOTS, Math.ceil(Math.min(WEB.detail, len) / WEB.knotEvery) + 1);
const KNOT_LONG = 0.0035; // (m: about as long as they're thick, close up)
// (their pieces, in the order they're laid)
const extras = (count) => [LINES.pieces, LINES.pieces, ...Array(count).fill(4)];
// The curved threads that go round the cone: how far along it, from where the strand opens to the wall. The last closes it, just off
// the wall: on it, it would be lost among the round web's own
const RING_FROM = 0.29, RING_TO = 0.9, UNEVEN = 0.13;
const ringAt = (c) => (WEB.coneRings > 1 ? RING_FROM + (RING_TO - RING_FROM) * c / (WEB.coneRings - 1) : RING_TO);
// Where its threads hold on: how much further out one than another, how far from evenly spread, how much flatter one way than the other,
// and how far its middle is from the round web's (all of that by WEB.coneUneven, the first and the last as shares of how wide it is)
const CONE = { far: 0.75, spread: 0.75, flat: 0.32, off: 0.208 };
// The small round web where it struck: threads out from the middle, no two as long, and turns of finer ones slung between them
const ROUND = { far: 0.588, turnFrom: 0.34, turnTo: 0.86, bend: 4 };
const RINGS = 72;        // pieces along the strand, for its curve and its wiggle
const BEND = 6;          // pieces in a curved thread
const FRAY = 8;          // ...and in one of those its end comes apart into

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
const mats = [], uSteps = webSteps().map((w) => uniform(w));
const uRatio = uniform(1).onRenderUpdate(({ renderer }) => renderer.getPixelRatio());
const LEAST = 1;         // of the screen's pixels: drawn any finer it breaks up into dots...
const SIDES = 1.6;       // (how wide such a three-sided line is seen, of how far its corners are from its middle)
// How wide it is, from how far off it's seen (webWidth in js/web-style.js, in the shader). What's finer than a pixel is drawn a pixel wide, and that
// much fainter: a thread half as wide, and no dots
export function lineMaterial(seen = {}) {
  const mat = new THREE.MeshBasicNodeMaterial({ color: WEB.color, transparent: true, depthWrite: false, side: THREE.FrontSide, ...seen });
  const far = max(length(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.sub(cameraPosition)), 0.01), across = attribute('across', 'vec3'), share = length(across);
  let wide = uSteps[0].mul(clamp(float(WEB_STEPS[0]).div(far), 1, CLOSER));
  for (let i = 1; i < WEB_STEPS.length; i++) wide = mix(wide, uSteps[i], clamp(log(far.div(WEB_STEPS[i - 1])).div(Math.log(WEB_STEPS[i] / WEB_STEPS[i - 1])), 0, 1));
  const pixels = wide.mul(uRatio).mul(share), drawn = max(pixels, LEAST);
  const pixel = far.mul(2).div(cameraProjectionMatrix.element(1).element(1).mul(screenSize.y));
  mat.positionNode = positionLocal.add(across.div(max(share, 1e-4)).mul(drawn.mul(pixel).div(SIDES)).mul(step(1e-3, share)));
  mat.opacityNode = varying(pixels.div(drawn)).mul(materialOpacity);
  mats.push(mat);
  return mat;
}
// WEB has been changed (web-editor.html): on every web there is, and on those that hold on to a wall by now
export function restyleWebs() {
  webSteps().forEach((w, i) => { uSteps[i].value = w; });
  for (const mat of mats) mat.color.set(WEB.color);
  for (const H of held) if (H.at.y > -900) holdOn(H);
}
const fan = () => [...Array(WEB.coneThreads).fill(1), ...Array(WEB.coneThreads * WEB.coneRings).fill(BEND)];
// (how many threads it's made for)
const made = () => `${WEB.coneThreads} ${WEB.coneRings} ${WEB.roundThreads} ${WEB.roundTurns} ${knots()}`;
const mark = (geo, how = made()) => { geo.made = how; return geo; };
export const lineGeometry = () => mark(build([RINGS, ...extras(knots()), ...fan()]));
export const fanGeometry = () => mark(build([...fan(), ...Array(WEB.roundThreads).fill(1), ...Array(WEB.roundThreads * WEB.roundTurns).fill(ROUND.bend)]));
// (what hangs loose: no cone, but an end)
const looseMade = () => `loose ${WEB.frayThreads} ${knots(LOOSE)}`;
export const looseGeometry = () => mark(build([RINGS, ...extras(knots(LOOSE)), ...Array(WEB.frayThreads).fill(FRAY)]), looseMade());
const fit = (mesh, make, how = made()) => { if (mesh.geometry.made !== how) { mesh.geometry.dispose(); mesh.geometry = make(); } return mesh.geometry; };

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
const spoke = (seed, i) => {
  const N = WEB.roundThreads, n = i % N, far = n % 2 ? 0.55 + 0.45 * any(seed, n + 40) : 0.45 * any(seed, n + 40);
  return [(i + 0.55 * WEB.roundUneven * (any(seed, n + 30) - 0.5)) / N * Math.PI * 2, WEB.roundSize * Math.max(0.1, 1 + ROUND.far * WEB.roundUneven * (far - 0.5))];
};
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
  const N = WEB.coneThreads, wide = WEB.coneWide, un = WEB.coneUneven, off = 2 * CONE.off * un * wide;
  const long = any(seed, 160) * Math.PI, offX = (any(seed, 161) - 0.5) * off, offY = (any(seed, 162) - 0.5) * off;
  while (ends.length < N) ends.push(new THREE.Vector3());
  ends.length = N;
  for (let i = 0; i < N; i++) {
    const a = (i + CONE.spread * un * (any(seed, i + 170) - 0.5)) / N * Math.PI * 2;
    const r = wide * Math.max(0.1, 1 + CONE.far * un * (any(seed, i + 180) - 0.5)) * (1 - Math.min(0.9, CONE.flat * un) * Math.sin(a - long) ** 2);
    ends[i].set(0, 0, 0).addScaledVector(_ru, (Math.cos(a) * r + offX) * size).addScaledVector(_rw, (Math.sin(a) * r + offY) * size).addScaledVector(normal, OFF);
  }
}

// The cone, from where the strand opens (`apex`) to the wall: positions from `from`, into `geo` from ring `k` on
// `torn`: he has let go, and some of its curved threads have snapped, some whole and some only half
function layFan(geo, k, from, apex, at, ends, normal, seed, torn = false) {
  const wall = normal.lengthSq() > 0.5, N = ends.length;
  _q.subVectors(apex, from); _t.subVectors(at, from);
  for (const end of ends) { _r.addVectors(_t, end); across(_way.subVectors(_r, _q).normalize()); ring(geo, k++, _q, WEB.coneThick); ring(geo, k++, _r, WEB.coneThick); }
  for (let c = 0; c < WEB.coneRings; c++) {
    const along = ringAt(c);
    const spot = (i, out) => out.lerpVectors(_q, _r.addVectors(_t, ends[i % N]), along + UNEVEN * (any(seed, i % N + c * 9 + 130) - 0.5));
    for (let i = 0; i < N; i++) {
      const luck = torn ? any(seed, i + c * 9 + 10) : 1, whole = luck < WEB.torn * 0.6 ? 0 : luck < WEB.torn * 1.3 ? 0.42 : 1;
      const A = spot(i, _pa), B = spot(i + 1, _pb), wide = A.distanceTo(B) * (0.5 + any(seed, i + c * 9 + 200));
      _mid.addVectors(A, B).multiplyScalar(0.5);
      _belly.subVectors(_mid, _q).normalize().multiplyScalar(wide * WEB.coneSag * 2).add(_mid);
      for (let j = 0; j <= BEND; j++) {
        const u = j / BEND * whole, v = 1 - u;
        _p.set(0, 0, 0).addScaledVector(A, v * v).addScaledVector(_belly, 2 * u * v).addScaledVector(B, u * u);
        if (wall) { const deep = _p.dot(normal) - _t.dot(normal) - OFF; if (deep < 0) _p.addScaledVector(normal, -deep); } // (on the wall, not in it)
        across(_way.set(0, 0, 0).addScaledVector(A, -v).addScaledVector(_belly, v - u).addScaledVector(B, u).normalize());
        ring(geo, k++, _p, whole ? WEB.ringThick : 0);
      }
    }
  }
  return k;
}
const _pa = new THREE.Vector3(), _pb = new THREE.Vector3(), _mid = new THREE.Vector3(), _belly = new THREE.Vector3();

// They go round it, as threads do that are wound on something: laid to either side of it only, they were a flat sheet, and from the edge of
// that there was nothing of them to see.
// The extras along a strand `len` long: `at(d, out)`, d metres up from his hand. They're counted from the wall end, so that they stay
// on the web, or, held by him, from where his fist has it: that's one place on it, however much shorter it springs above him
// (`grip`: how far that is from the wall end, as it was when he took hold); and only near him, where they can be seen
const _ea = new THREE.Vector3(), _eside = new THREE.Vector3(), _eway = new THREE.Vector3(), _ep = new THREE.Vector3();
// How much of them there is, d metres from him: less and less until there's nothing, evenly as it's seen from behind him, where the far half of a
// web is a small part of the picture. They went thin within the last few metres, and ended: the line alone is so much fainter than the line with
// all of them on it that it showed as a jump in how thick the web is
const BEHIND = 6, FULL = 0.15; // (m: how far back he's seen from; and the share of `detail` they're all there for)
const thinning = (d) => { const s = (m) => 1 / (m + BEHIND), end = s(WEB.detail); return Math.max(0, Math.min(1, (s(d) - end) / (s(WEB.detail * FULL) - end))); };
// `heading(d, out)`: which way it runs there, for one that bends (the loose web): what's round it turns with it
const _eup = new THREE.Vector3(), _eo = new THREE.Vector3(), _eh = new THREE.Vector3(), _eb = new THREE.Vector3();
const turned = (o, way, to) => o.addScaledVector(_eb.addVectors(way, to), -o.dot(to) / Math.max(0.05, 1 + way.dot(to)));
function layExtras(geo, k, len, way, eye, at, grip = len, count = knots(), heading = null) {
  _eway.copy(way);
  _eside.crossVectors(way, eye);
  if (_eside.lengthSq() < 0.01) _eside.set(1, 0, 0).cross(way);
  _eside.normalize(); _eup.crossVectors(_eway, _eside);
  // (`far` out from it, `angle` of the way round)
  const round = (d, far, angle) => {
    _eo.copy(_eside).multiplyScalar(Math.sin(angle) * far).addScaledVector(_eup, Math.cos(angle) * far);
    return heading ? turned(_eo, _eway, _eh) : _eo;
  };
  const turnTo = (d) => { if (heading) across(heading(d, _eh)); };
  across(_eway);
  at(0, _ep);
  const none = (count) => { for (let i = 0; i < count; i++) ring(geo, k++, _ep, 0); };
  LINES.sides.forEach((which) => {
    const reach = Math.min(len, WEB.detail);
    for (let i = 0; i <= LINES.pieces; i++) {
      const d = reach * (i / LINES.pieces) ** 1.5, wide = WEB.woundWide * Math.min(1, d / 0.3) * Math.min(1, (len - d) / 0.3);
      const e = grip - d, angle = (e + 0.18 * Math.sin(e * 1.3)) / WEB.woundTurn * Math.PI;
      turnTo(d);
      at(d, _ea).add(round(d, which * wide * (0.78 + 0.22 * Math.sin(e * 2.1 + which)), angle));
      ring(geo, k++, _ea, WEB.woundThick * thinning(d));
    }
  });
  const first = Math.ceil(grip / WEB.knotEvery) - 1;
  for (let j = 0; j < count; j++) {
    const i = first - j, d = grip - (i + 0.8 * any(i, 1)) * WEB.knotEvery;
    if (d < 0.05 || d > len - 0.05) { none(5); continue; }
    // (no two alike, a little to one side or another; about as long as they're thick)
    const big = Math.max(1, WEB.knotBig * (0.6 + 0.4 * any(i, 3))), there = thinning(d), long = KNOT_LONG * big * (0.7 + 0.8 * any(i, 5));
    turnTo(d);
    const off = round(d, any(i, 2) * 0.65 * WEB.woundWide, any(i, 7) * Math.PI * 2);
    for (let n = 0; n < 5; n++) ring(geo, k++, at(Math.max(0, Math.min(len, d + (n - 2) * long)), _ea).add(off), big * there * [0.3, 0.85, 1, 0.75, 0.25][n]);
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
const newEnds = () => Array.from({ length: WEB.coneThreads }, () => new THREE.Vector3());
const held = Array.from({ length: 8 }, () => ({ at: new THREE.Vector3(0, -999, 0), size: 0, seed: 0, len: 0, way: new THREE.Vector3(), normal: new THREE.Vector3(), ends: newEnds() }));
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
const coneSize = (len) => Math.min(WEB.coneLong, len * WEB.coneShare);
// (where the cone of a web holds on, from how it came to the wall)
function holdOn(H) { H.size = coneSize(H.len); fanEnds(H.way, H.normal, H.seed, H.normal.lengthSq() > 0.5 ? 1 : opened(H.size), H.ends); }
// The strand from `from` to `to`. `open`: 0 no fan (a piece between his hands, or the loose end), 1 flying out, 2 on the wall.
// `fall`: 0..1, let go of: the fan sinks flat to the wall as the strand springs back to it
export function layLine(mesh, from, to, open, normal, eye, hang = 0, shake = 0, fall = 0, grip = undefined) {
  const geo = fit(mesh, lineGeometry);
  mesh.position.copy(from);
  _d.subVectors(to, from);
  const len = Math.max(_d.length(), 1e-3);
  _d.multiplyScalar(1 / len);
  let ends = _ends, size = 0, seed = webs + 1, torn = false;
  _apex.copy(to);
  if (open) {
    size = coneSize(len);
    if (open === 2) {
      let H = heldAt(to);
      if (!H) { H = held[next]; next = (next + 1) % held.length; H.at.copy(to); H.seed = ++webs; H.len = len; H.way.copy(_d); H.normal.copy(normal); holdOn(H); }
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
    out.addScaledVector(_w, shake * Math.sin(k * Math.PI * WEB.wiggleWaves));
    out.y -= hang * 4 * k * (1 - k);
    return out;
  };
  for (let i = 0; i <= RINGS; i++) ring(geo, i, point(i / RINGS, _p));
  let k = layExtras(geo, RINGS + 1, to1, _way, eye, (d, out) => point(d / to1, out), grip);
  if (open) { point(1, _apex).add(from); k = layFan(geo, k, from, _apex, to, ends, normal, seed, torn); }
  done(geo, k);
}
// The strand along any curve: `at(u, out)`, u 0..1. Its far end is loose, and there it comes apart: a very small version of its end at the
// wall, that doesn't open but hangs in a few threads, thinner and thinner, no two as long, with nothing left to hold them together
export function layAlong(mesh, at, len, eye) {
  const geo = fit(mesh, looseGeometry, looseMade()), fray = Math.min(WEB.frayLong, len * 0.85), whole = 1 - fray / Math.max(len, 1e-3);
  at(0, _raised); mesh.position.copy(_raised);
  for (let i = 0; i <= RINGS; i++) {
    const u = i / RINGS * whole;
    at(Math.min(1, u + 0.4 / RINGS), _q); at(Math.max(0, u - 0.4 / RINGS), _t); _way.subVectors(_q, _t);
    if (_way.lengthSq() < 1e-10) _way.set(0, 1, 0);
    across(_way.normalize()); ring(geo, i, at(u, _p).sub(_raised), 1 - 0.35 * Math.max(0, 1 - (whole - u) * len / 0.12)); // (weaker already, just before)
  }
  at(1, _q); _way.subVectors(_q, _raised); if (_way.lengthSq() < 1e-6) _way.set(0, -1, 0);
  _way.normalize();
  const heading = (d, out) => { // (metres from his hand)
    at(Math.min(1, d / len + 0.01), out); at(Math.max(0, d / len - 0.01), _r); out.sub(_r);
    return out.lengthSq() < 1e-12 ? out.copy(_way) : out.normalize();
  };
  let k = layExtras(geo, RINGS + 1, len * whole, _way, eye, (d, out) => at(d / len, out).sub(_raised), undefined, knots(LOOSE), heading);
  _pa.copy(_eup); _pb.copy(_eside);
  for (let i = 0; i < WEB.frayThreads; i++) {
    const a = (i + 0.7 * any(i, 21)) / WEB.frayThreads * Math.PI * 2, long = i ? 0.45 + 0.5 * any(i, 22) : 1, wide = WEB.frayWide * (0.45 + 0.55 * any(i, 23)) * Math.min(1, fray / 0.2); // (a very short end opens less)
    const curl = (any(i, 24) - 0.5) * 5, spot = (u, out) => {
      const w = wide * u ** 1.4, b = a + curl * u * u; // (each its own way, and curling a little)
      const to = Math.min(1, whole + (1 - whole) * long * u);
      _eo.copy(_pa).multiplyScalar(Math.cos(b) * w).addScaledVector(_pb, Math.sin(b) * w);
      turned(_eo, _way, heading(to * len, _eh));
      return at(to, out).sub(_raised).add(_eo);
    };
    for (let j = 0; j <= FRAY; j++) {
      const u = j / FRAY;
      spot(Math.min(1, u + 0.05), _q); spot(Math.max(0, u - 0.05), _t); _mid.subVectors(_q, _t);
      if (_mid.lengthSq() < 1e-12) _mid.copy(_way);
      across(_mid.normalize());
      ring(geo, k++, spot(u, _p), WEB.frayThick * (1 - 0.45 * u));
    }
  }
  done(geo, k);
}
// The round web, flat on the wall round `H.at`: positions from there
function layRound(geo, k, H, normal, gaps) {
  const { bend, turnFrom, turnTo } = ROUND, seed = H.seed, threads = WEB.roundThreads, turns = WEB.roundTurns;
  roundWays(H.way, normal);
  across(normal);
  const spot = (x, y) => _p.set(0, 0, 0).addScaledVector(_ru, x).addScaledVector(_rw, y).addScaledVector(normal, OFF);
  for (let i = 0; i < threads; i++) {
    const [a, r] = spoke(seed, i);
    ring(geo, k++, spot(0, 0)); ring(geo, k++, spot(Math.cos(a) * r, Math.sin(a) * r), WEB.roundThick);
  }
  for (let t = 0; t < turns; t++) {
    const turn = turns > 1 ? turnFrom + (turnTo - turnFrom) * t / (turns - 1) : turnTo;
    for (let i = 0; i < threads; i++) {
      const [a, ra] = spoke(seed, i), [b, rb] = spoke(seed, i + 1), near = Math.min(ra, rb), out = i + 1 === threads ? Math.PI * 2 : 0;
      const r0 = Math.min(ra * 0.92, near * turn * (0.95 + 0.2 * any(seed, i + t * 9 + 50))), r1 = Math.min(rb * 0.92, near * turn * (0.95 + 0.2 * any(seed, (i + 1) % threads + t * 9 + 50)));
      const x0 = Math.cos(a) * r0, y0 = Math.sin(a) * r0, x1 = Math.cos(b) * r1, y1 = Math.sin(b) * r1;
      const there = any(seed, i + t * 9 + 80) >= gaps ? WEB.roundThick * 1.25 : 0;
      for (let j = 0; j <= bend; j++) { // (sagging in towards the middle)
        const u = j / bend, v = 1 - u, m = u * v * 2 * 0.36;
        ring(geo, k++, spot(x0 * v * v + x1 * u * u + (x0 + x1) * m * 1.15, y0 * v * v + y1 * u * u + (y0 + y1) * m * 1.15), there);
      }
    }
  }
  return k;
}
// What's on the wall besides the strand: the round web while that holds, and once it's `left`, the same fan as well, sunk flat, with
// some of the threads of both gone
export function layWall(mesh, at, normal, left) {
  const H = heldAt(at), geo = fit(mesh, fanGeometry), FAN_RINGS = WEB.coneThreads * (2 + WEB.coneRings * (BEND + 1));
  if (!H) return false;
  mesh.position.copy(at);
  if (left) layFan(geo, 0, at, fallenApex(H, normal, _raised), at, H.ends, normal, H.seed, true);
  else { geo.attributes.across.array.fill(0, 0, FAN_RINGS * 9); geo.attributes.position.array.fill(0, 0, FAN_RINGS * 9); }
  layRound(geo, FAN_RINGS, H, normal, left ? WEB.torn : WEB.roundGaps);
  done(geo);
  return true;
}
