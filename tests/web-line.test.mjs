// The thin strand and its fan (js/web-line.js), over the few vector sums it needs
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
  addVectors(a, b) { const { x, y, z } = b; return this.copy(a).add({ x, y, z }); }
  subVectors(a, b) { const { x, y, z } = b; return this.copy(a).sub({ x, y, z }); }
  multiplyScalar(k) { return this.set(this.x * k, this.y * k, this.z * k); }
  negate() { return this.multiplyScalar(-1); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  crossVectors(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
  cross(v) { return this.crossVectors({ x: this.x, y: this.y, z: this.z }, v); }
  lengthSq() { return this.dot(this); }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  distanceToSquared(v) { return this.distanceTo(v) ** 2; }
  lerp(v, k) { return this.set(this.x + (v.x - this.x) * k, this.y + (v.y - this.y) * k, this.z + (v.z - this.z) * k); }
  lerpVectors(a, b, k) { const { x, y, z } = b; return this.copy(a).lerp({ x, y, z }, k); }
}
class BufferAttribute { constructor(array) { this.array = array; } setUsage() { return this; } }
class BufferGeometry {
  attributes = {};
  setAttribute(name, a) { this.attributes[name] = a; }
  setIndex(index) { this.index = { count: index.length, list: index }; }
  setDrawRange() {}
}
const source = readFileSync(new URL('../js/web-line.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
const { LINE, lineGeometry, fanGeometry, layLine, layAlong, layWall, heldAt } = new Function('THREE', `${source}\nreturn { LINE, lineGeometry, fanGeometry, layLine, layAlong, layWall, heldAt };`)({ Vector3, BufferAttribute, BufferGeometry });

const EYE = new Vector3(0, 1.2, -5), strand = () => ({ geometry: lineGeometry(), position: new Vector3() });
// every point of it, where it is in the world
const points = ({ geometry, position }) => {
  const a = geometry.attributes.position.array, all = [];
  for (let i = 0; i < a.length; i += 9) all.push(new Vector3(a[i], a[i + 1], a[i + 2]).add(position));
  return all;
};
const nearest = (all, at) => Math.min(...all.map((p) => p.distanceTo(at)));
const WALL = new Vector3(1, 0, 0), HAND = new Vector3(0, 10, 0), STUCK = new Vector3(-15, 40, 25);

test('the web runs from his hand to where it stuck, and its fan lies against the wall, never through it', () => {
  const mesh = strand();
  layLine(mesh, HAND, STUCK, 2, WALL, EYE);
  const all = points(mesh);
  assert.ok(nearest(all, HAND) < 1e-3 && nearest(all, STUCK) < 0.7);
  assert.ok(all.every((p) => p.x > STUCK.x - 1e-3), 'nothing behind the wall');
  for (const end of heldAt(STUCK).ends) assert.ok(end.x >= 0 && end.x < 0.05, 'its ends are on the wall');
});

test('it closes all the way round, and every thread of it ends on the end of one of the round web\'s', () => {
  for (const [n, at, wall] of [[0, new Vector3(-15, 40, 400), WALL], [1, new Vector3(-15, 12, 420), WALL], [2, new Vector3(3, 60, 440), new Vector3(0, -1, 0)]]) {
    const line = strand(), round = { geometry: fanGeometry(), position: new Vector3() };
    layLine(line, new Vector3(0, 10, 380), at, 2, wall, EYE);
    layWall(round, at, wall, false);
    const ends = heldAt(at).ends.map((e) => new Vector3().copy(e).add(at)), all = points(round), rims = points(line);
    for (const end of ends) assert.ok(nearest(all, end) < 1e-3 && nearest(rims, end) < 1e-3, `${n}: the two meet there`);
    // (seen from the middle of the round web, no wide gap between one and the next)
    const u = new Vector3().copy(ends[0]).sub(at).addScaledVector(wall, -new Vector3().copy(ends[0]).sub(at).dot(wall)).normalize(), w = new Vector3().crossVectors(wall, u);
    const ways = ends.map((e) => { const d = new Vector3().copy(e).sub(at); return Math.atan2(d.dot(w), d.dot(u)); }).sort((a, b) => a - b);
    ways.forEach((a, i) => assert.ok((i + 1 < ways.length ? ways[i + 1] : ways[0] + Math.PI * 2) - a < 1.5, `${n}: open on no side`));
  }
});

test('the ends of the fan stay where they stuck while he swings under them', () => {
  const at = new Vector3(-15, 41, 60), mesh = strand();
  layLine(mesh, HAND, at, 2, WALL, EYE);
  const was = heldAt(at).ends.map((e) => new Vector3().copy(e).add(at));
  layLine(mesh, new Vector3(2, 12, 90), at, 2, WALL, new Vector3(3, 0, 1));
  for (const end of was) assert.ok(nearest(points(mesh), end) < 1e-3);
});

test('straight at a wall, a hand\'s breadth long, round a lamp or straight up, it is always somewhere', () => {
  const none = new Vector3();
  for (const [to, normal] of [[new Vector3(-20, 10, 0), WALL], [new Vector3(0.05, 10, 0), WALL], [new Vector3(3, 14, 9), none], [new Vector3(0, 30, 0), new Vector3(0, -1, 0)], [HAND, WALL]]) {
    for (const [open, fall] of [[0, 0], [1, 0], [2, 0], [2, 0.5], [2, 1]]) {
      const mesh = strand();
      layLine(mesh, HAND, to, open, normal, EYE, 1, 0.1, fall);
      for (const name of ['position', 'across']) assert.ok(mesh.geometry.attributes[name].array.every(Number.isFinite), `${name} ${open} ${fall}`);
    }
  }
});

test('a piece without a fan ends at its end, whatever was drawn with it before', () => {
  const mesh = strand();
  layLine(mesh, HAND, STUCK, 2, WALL, EYE);
  layAlong(mesh, (u, out) => out.set(0, 5 - 4 * u, 0), 4, EYE);
  assert.ok(points(mesh).every((p) => p.y > 1 - 1e-6 && p.y < 5 + 1e-6 && Math.abs(p.x) < 0.04), 'and what is wound round it stays close');
  assert.ok(LINE.thick < 0.006, 'thin');
});

test('where it struck there is a small round web, and once he lets go the fan lies there with it, both with threads missing', () => {
  let round = 0, whole = 0, left = 0;
  const shown = ({ geometry }) => { const a = geometry.attributes.across.array; let n = 0; for (let i = 0; i < a.length; i += 9) if (Math.hypot(a[i], a[i + 1], a[i + 2]) > 0) n++; return n; };
  for (let i = 0; i < 8; i++) {
    const at = new Vector3(-15, 40 + i, 200), wall = { geometry: fanGeometry(), position: new Vector3() };
    layLine(strand(), HAND, at, 2, WALL, EYE);
    assert.ok(layWall(wall, at, WALL, false));
    assert.ok(points(wall).every((p) => p.distanceTo(at) < 0.7 && p.x >= at.x - 1e-6), 'small, and on the wall');
    round += shown(wall);
    layWall(wall, at, WALL, true);
    assert.ok(points(wall).every((p) => p.distanceTo(at) < LINE.fan && p.x >= at.x - 1e-3));
    left += shown(wall); whole += wall.geometry.attributes.across.array.length / 9;
  }
  assert.ok(left > round, 'the fan joins it');
  assert.ok(left < whole * 0.85 && left > whole * 0.5, `some of it is missing, not most: ${left} of ${whole}`);
  assert.equal(layWall({ geometry: fanGeometry(), position: new Vector3() }, new Vector3(0, 0, -500), WALL, true), false, 'nothing where nothing struck');
});
