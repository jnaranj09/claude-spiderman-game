// The loose web below his hand, as a rope: a row of points with weight, each no further from the next than the web between them is
// long. Gravity and the air act on every point; his hand only holds the top one. So it hangs, trails behind him and whips by itself
// instead of turning with the tight part. New web comes in at the top, as he hauls it through his fist.
import * as THREE from 'three/webgpu';
import { WEB } from './web-style.js';

const PIECE = 0.24;        // m between two points
const MOST = 44;           // points: about 10 m of loose web
const STEP = 1 / 120;      // s
const ROUNDS = 14;         // how many times a step the lengths are put right

const _way = new THREE.Vector3(), _at = new THREE.Vector3(), _speed = new THREE.Vector3();

function createLoose() {
  const points = Array.from({ length: MOST }, () => ({ at: new THREE.Vector3(), was: new THREE.Vector3() }));
  // `on`, `all`, `most`, `tail`, `freed`: how much web there is and how much of it is loose, kept by whoever holds it (js/spiderman.js)
  return { points, count: 0, length: 0, top: new THREE.Vector3(), rest: 0, air: 0, on: false, all: 0, most: 0, tail: 0, freed: 0 };
}
function clearLoose(R) { R.count = 0; R.length = 0; R.rest = 0; R.on = false; R.all = R.most = R.tail = R.freed = 0; }

// `top`: where his hand has it. `up`: the way the tight web runs from there. `length`: how much is loose by now.
// `body`: [from, to, radius] of what it can't go through, and `floor` how high the street is
function moveLoose(R, top, up, length, body, floor, dt) {
  dt = Math.min(dt, 1 / 20);
  if (dt <= 0) return;
  length = Math.min(length, (MOST - 2) * PIECE);
  if (R.count === 0) {
    if (length < 0.02) return;
    R.count = 2; R.length = 0; R.top.copy(top); R.rest = 0;
    for (let i = 0; i < 2; i++) { R.points[i].at.copy(top); R.points[i].was.copy(top); }
  }
  const steps = Math.max(1, Math.round(dt / STEP)), h = dt / steps, from = _from.copy(R.top), had = R.length, drag = Math.exp(-WEB.air * h);
  _speed.subVectors(top, from).divideScalar(dt);
  // (the web itself stays where it was and he goes up past it, so it starts out without the speed he's going up it at)
  const hauled = Math.max(0, (length - had) / dt);
  _speed.addScaledVector(up, -hauled);
  for (let s = 1; s <= steps; s++) {
    const now = had + (length - had) * s / steps;
    _at.lerpVectors(from, top, s / steps);
    const P = R.points;
    // Longer or shorter at the top, where it goes through his hand
    while (now > (R.count - 1) * PIECE && R.count < MOST) {
      const last = P[R.count];
      for (let i = R.count; i > 1; i--) P[i] = P[i - 1];
      P[1] = last; last.at.copy(_at); last.was.copy(_at).addScaledVector(_speed, -h);
      R.count++;
    }
    while (R.count > 2 && now < (R.count - 2) * PIECE) { const gone = P[1]; for (let i = 1; i < R.count - 1; i++) P[i] = P[i + 1]; P[R.count - 1] = gone; R.count--; }
    R.rest = Math.max(0.005, now - (R.count - 2) * PIECE);
    for (let i = 1; i < R.count; i++) {
      const { at, was } = P[i];
      _way.subVectors(at, was).multiplyScalar(drag);
      was.copy(at); at.add(_way); at.y -= WEB.weight * h * h;
      if (WEB.breeze > 0) { // (more of it the further down, where nothing holds it: slow gusts running along it)
        const w = WEB.breeze * h * h * Math.min(1, i * PIECE / 2), e = i * PIECE;
        at.x += w * Math.sin(R.air * 1.7 + e * 1.1); at.y += w * 0.4 * Math.sin(R.air * 2.3 + e * 1.7); at.z += w * Math.sin(R.air * 1.3 - e * 0.9 + 2);
      }
    }
    P[0].at.copy(_at); P[0].was.copy(_at);
    for (let i = 1; i < R.count - 1; i++) { _way.addVectors(P[i - 1].at, P[i + 1].at).multiplyScalar(0.5).sub(P[i].at); P[i].at.addScaledVector(_way, WEB.soft); }
    for (let k = 0; k < ROUNDS; k++) {
      for (let i = 1; i < R.count; i++) {
        const a = P[i - 1].at, b = P[i].at, most = i === 1 ? R.rest : PIECE;
        _way.subVectors(b, a);
        const d = _way.length();
        if (d <= most || d < 1e-6) continue; // (it can be pulled, never pushed)
        _way.multiplyScalar((d - most) / d);
        if (i === 1) b.sub(_way); else { a.addScaledVector(_way, 0.5); b.addScaledVector(_way, -0.5); }
      }
      if (k % 5 === 4) keepOut(P, R.count, body);
    }
    for (let i = 1; i < R.count; i++) if (P[i].at.y < floor + 0.02) { P[i].at.y = floor + 0.02; P[i].was.lerp(P[i].at, 0.2); }
  }
  R.length = length; R.top.copy(top); R.air += dt;
}
const _from = new THREE.Vector3(), _axis = new THREE.Vector3(), _out = new THREE.Vector3();
function keepOut(P, count, body) {
  for (const [a, b, radius] of body) {
    _axis.subVectors(b, a);
    const len2 = Math.max(_axis.lengthSq(), 1e-6);
    for (let i = 2; i < count; i++) {
      const at = P[i].at, t = Math.max(0, Math.min(1, _out.subVectors(at, a).dot(_axis) / len2));
      _out.subVectors(at, a).addScaledVector(_axis, -t);
      const d = _out.length();
      if (d < radius && d > 1e-5) at.addScaledVector(_out, (radius - d) / d);
    }
  }
}

// Where it is, `d` metres down from his hand (a smooth curve through the points)
function looseAt(R, d, out) {
  const P = R.points, n = R.count - 1;
  let i = 0, u = 0;
  if (d < R.rest) u = d / R.rest; else { const e = (d - R.rest) / PIECE; i = Math.min(n - 1, 1 + Math.floor(e)); u = Math.min(1, e - (i - 1)); }
  const a = P[Math.max(0, i - 1)].at, b = P[i].at, c = P[Math.min(n, i + 1)].at, e = P[Math.min(n, i + 2)].at, u2 = u * u, u3 = u2 * u;
  for (const k of ['x', 'y', 'z']) out[k] = 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - e[k]) * u2 + (3 * b[k] - a[k] - 3 * c[k] + e[k]) * u3);
  return out;
}

export { createLoose, clearLoose, moveLoose, looseAt };
