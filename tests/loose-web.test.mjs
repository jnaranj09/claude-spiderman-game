// The loose web that hangs from his hand (js/loose-web.js), over the few vector sums it needs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { return this.set(v.x, v.y, v.z); }
  addScaledVector(v, k) { return this.set(this.x + v.x * k, this.y + v.y * k, this.z + v.z * k); }
  add(v) { return this.addScaledVector(v, 1); }
  sub(v) { return this.addScaledVector(v, -1); }
  addVectors(a, b) { return this.copy(a).add(b); }
  subVectors(a, b) { return this.copy(a).sub(b); }
  multiplyScalar(k) { return this.set(this.x * k, this.y * k, this.z * k); }
  divideScalar(k) { return this.multiplyScalar(1 / k); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  lengthSq() { return this.dot(this); }
  length() { return Math.sqrt(this.lengthSq()); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  lerp(v, k) { return this.set(this.x + (v.x - this.x) * k, this.y + (v.y - this.y) * k, this.z + (v.z - this.z) * k); }
  lerpVectors(a, b, k) { return this.copy(a).lerp(b, k); }
}
const webStyle = new Function(readFileSync(new URL('../js/web-style.js', import.meta.url), 'utf8').replace(/^export .*$/m, 'return { WEB, WEB_DEFAULT, setWebStyle };'));
const { WEB } = webStyle();
// (the rules hold for any web; the numbers here are for this one, whatever's been set in the web editor since)
Object.assign(WEB, { weight: 24, air: 1.5, breeze: 0, soft: 0.1 });
const source = readFileSync(new URL('../js/loose-web.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export .*$/m, 'return { createLoose, clearLoose, moveLoose, looseAt };');
const { createLoose, clearLoose, moveLoose, looseAt } = new Function('THREE', 'WEB', source)({ Vector3 }, WEB);
const UP = new Vector3(0, 1, 0), at = new Vector3();
const run = (rope, seconds, hand, length, { hz = 60, body = [], floor = -Infinity, each } = {}) => {
  for (let i = 1; i <= Math.round(seconds * hz); i++) { const t = i / hz; moveLoose(rope, hand(t), UP, length(t), body, floor, 1 / hz); each?.(t); }
};
const measured = (rope) => { let sum = 0; for (let i = 1; i < rope.count; i++) sum += rope.points[i].at.distanceTo(rope.points[i - 1].at); return sum; };

test('it starts at his hand, is as long as what is loose, and hangs straight down once he is still', () => {
  const rope = createLoose(), hand = new Vector3(3, 20, 5);
  run(rope, 5, () => hand, (t) => Math.min(4, t * 6));
  assert.ok(looseAt(rope, 0, at).distanceTo(hand) < 1e-6);
  assert.ok(Math.abs(measured(rope) - 4) < 0.15, `${measured(rope).toFixed(2)} m`);
  looseAt(rope, 4, at);
  assert.ok(Math.hypot(at.x - 3, at.z - 5) < 0.1 && Math.abs(at.y - 16) < 0.2, `its end is at ${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)}`);
});

test('it trails behind him as he flies, and goes on by itself when he stops', () => {
  const rope = createLoose(), z = (t) => 25 * Math.min(t, 1.5);
  let trail = 0, ahead = -Infinity;
  run(rope, 2.2, (t) => new Vector3(0, 30, z(t)), () => 5, { each: (t) => { looseAt(rope, 5, at); if (t < 1.5) trail = z(t) - at.z; else ahead = Math.max(ahead, at.z - z(t)); } });
  assert.ok(trail > 1.5, `its end is ${trail.toFixed(1)} m behind him`);
  assert.ok(ahead > 0.5, `and swings on past him (${ahead.toFixed(1)} m)`);
});

test('it does the same at any frame rate, never stretches, blows up, or goes through the street', () => {
  const ends = [];
  for (const hz of [25, 30, 60, 120]) {
    const rope = createLoose();
    let longest = 0, lowest = Infinity;
    run(rope, 2, (t) => new Vector3(Math.sin(t * 7) * 1.5, 3 + 2 * t, 40 * t), (t) => Math.min(6, t * 10), { hz, floor: 0, each: () => {
      longest = Math.max(longest, measured(rope) / Math.max(1, rope.length));
      for (let i = 0; i < rope.count; i++) { const p = rope.points[i].at; assert.ok(Number.isFinite(p.x + p.y + p.z)); lowest = Math.min(lowest, p.y); }
    } });
    assert.ok(longest < 1.12, `${hz} fps: ${longest.toFixed(2)} times its length`);
    assert.ok(lowest >= 0, `${hz} fps: down to ${lowest.toFixed(2)} m`);
    ends.push(new Vector3().copy(looseAt(rope, 6, at)));
  }
  for (const end of ends) assert.ok(end.distanceTo(ends[2]) < 1.2, `ends ${end.distanceTo(ends[2]).toFixed(2)} m apart`);
});

test('it is drawn up through his hand as it gets shorter, and is gone when cleared', () => {
  const rope = createLoose(), hand = new Vector3(0, 20, 0);
  run(rope, 1, () => hand, () => 5);
  run(rope, 0.4, () => hand, (t) => 5 * (1 - t / 0.4));
  assert.equal(rope.count, 2);
  assert.ok(rope.length < 0.01);
  clearLoose(rope);
  assert.equal(rope.count, 0);
});

test('lighter web falls slower, more air holds it up, and a breeze stirs it: none of it gets any longer', () => {
  const was = { ...WEB }, hand = new Vector3(0, 30, 0);
  const fallen = (set) => {
    Object.assign(WEB, was, set);
    const rope = createLoose();
    run(rope, 1, () => hand, (t) => Math.min(3, t * 30));
    for (let i = 1; i < rope.count; i++) { rope.points[i].at.set(i * 0.24, 30, 0); rope.points[i].was.copy(rope.points[i].at); }
    run(rope, 0.25, () => hand, () => 3);
    looseAt(rope, 3, at);
    return { low: 30 - at.y, long: measured(rope), rope };
  };
  const now = fallen({}), light = fallen({ weight: 6 }), thick = fallen({ air: 8 }), heavy = fallen({ weight: 50, air: 0.3 });
  assert.ok(light.low < now.low * 0.5 && thick.low < now.low * 0.8 && heavy.low > now.low * 1.2, [light, thick, now, heavy].map((f) => f.low.toFixed(2)).join(' '));
  for (const f of [now, light, thick, heavy]) assert.ok(f.long < 3.3, `${f.long.toFixed(2)} m`);
  Object.assign(WEB, was, { breeze: 12, weight: 6 });
  const rope = createLoose(); let far = 0;
  run(rope, 6, () => hand, () => 3, { each: () => { looseAt(rope, 3, at); far = Math.max(far, Math.hypot(at.x, at.z)); } });
  assert.ok(far > 0.2 && measured(rope) < 3.3, `stirred ${far.toFixed(2)} m`);
  Object.assign(WEB, was);
});
