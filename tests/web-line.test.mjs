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
  dispose() {}
}
const webStyle = new Function(readFileSync(new URL('../js/web-style.js', import.meta.url), 'utf8').replace(/^export .*$/m, 'return { CLOSER, WEB, WEB_DEFAULT, WEB_SAVED, WEB_STEPS, savedWeb, setWebStyle, webSteps, webWidth, withSteps };'));
const { WEB, WEB_DEFAULT, WEB_SAVED, WEB_STEPS, savedWeb, setWebStyle, webSteps, webWidth, withSteps } = webStyle();
const GAME = { ...WEB }; // (as it is in the game)
// (the rules hold for any web; the numbers here are for this one, whatever's been set in the web editor since)
for (const S of [WEB, WEB_DEFAULT]) Object.assign(S, { at5: 1.5, at10: 1.2, at15: 1, at25: 0.75, at35: 0.6, at50: 0.45, at70: 0.35, coneLong: 2.8, coneWide: 0.24, roundSize: 0.51, frayLong: 0.24, tail: 0.5, knotBig: 1.65, knotEvery: 0.15, woundTurn: 0.42, woundWide: 0.015, detail: 15 });
const source = readFileSync(new URL('../js/web-line.js', import.meta.url), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
const { restyleWebs, looseGeometry, lineGeometry, fanGeometry, layLine, layAlong, layWall, heldAt } = new Function('THREE', 'WEB', 'webSteps', 'uniform', `${source}\nreturn { restyleWebs, looseGeometry, lineGeometry, fanGeometry, layLine, layAlong, layWall, heldAt };`)({ Vector3, BufferAttribute, BufferGeometry }, WEB, webSteps, (value) => ({ value, onRenderUpdate() { return this; } }));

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

test('it closes all the way round within the round web, but not evenly, and off the ends of its threads', () => {
  for (let n = 0; n < 12; n++) {
    const wall = n % 4 === 3 ? new Vector3(0, -1, 0) : WALL, at = new Vector3(-15, 12 + n * 3, 400 + n), line = strand(), round = { geometry: fanGeometry(), position: new Vector3() };
    layLine(line, new Vector3(0, 10, 380), at, 2, wall, EYE);
    layWall(round, at, wall, false);
    const on = heldAt(at).ends.map((e) => { const d = new Vector3().copy(e); return d.addScaledVector(wall, -d.dot(wall)); }), far = on.map((d) => d.length());
    const wide = (all) => all.reduce((sum, r) => sum + r, 0) / all.length, tips = points(round).map((p) => p.distanceTo(at)).filter((r) => r > 0.36);
    assert.ok(wide(far) < wide(tips) * 0.65 && Math.max(...far) < 0.4, `${n}: well within the round web (${wide(far).toFixed(2)} of ${wide(tips).toFixed(2)})`);
    assert.ok(Math.max(...far) > Math.min(...far) * 1.2, `${n}: no true circle`);
    const u = new Vector3().copy(on[0]).normalize(), w = new Vector3().crossVectors(wall, u);
    const ways = on.map((d) => Math.atan2(d.dot(w), d.dot(u))).sort((a, b) => a - b), gaps = ways.map((a, i) => (i + 1 < ways.length ? ways[i + 1] : ways[0] + Math.PI * 2) - a);
    assert.ok(Math.max(...gaps) < Math.PI * 0.9, `${n}: open on no side (${Math.max(...gaps).toFixed(2)})`);
    assert.ok(Math.max(...gaps) > Math.min(...gaps) * 1.2, `${n}: nor evenly spread`);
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
    assert.ok(points(wall).every((p) => p.distanceTo(at) < WEB.coneLong && p.x >= at.x - 1e-3));
    left += shown(wall); whole += wall.geometry.attributes.across.array.length / 9;
  }
  assert.ok(left > round, 'the fan joins it');
  assert.ok(left < whole * 0.85 && left > whole * 0.5, `some of it is missing, not most: ${left} of ${whole}`);
  assert.equal(layWall({ geometry: fanGeometry(), position: new Vector3() }, new Vector3(0, 0, -500), WALL, true), false, 'nothing where nothing struck');
});

test('whatever is set in the web editor, a web that holds takes it on where it is', () => {
  const mesh = strand(), wall = { geometry: fanGeometry(), position: new Vector3() }, at = new Vector3(-15, 44, 700), hand = new Vector3(0, 12, 680);
  layLine(mesh, hand, at, 2, WALL, EYE);
  for (const set of [{ coneThreads: 9, coneRings: 7 }, { coneThreads: 3, coneRings: 1, roundThreads: 12, roundTurns: 1 }, { coneWide: 0.9, roundSize: 1.6, coneUneven: 1.6, roundUneven: 1.6 }, { coneUneven: 0, roundUneven: 0, coneLong: 0.3, detail: 2, knotEvery: 0.05 }]) {
    setWebStyle({ ...WEB_DEFAULT, ...set }); restyleWebs();
    layLine(mesh, hand, at, 2, WALL, EYE, 0.5, 0.1);
    assert.equal(heldAt(at).ends.length, WEB.coneThreads);
    for (const left of [false, true]) {
      assert.ok(layWall(wall, at, WALL, left));
      for (const g of [mesh, wall]) for (const name of ['position', 'across']) assert.ok(g.geometry.attributes[name].array.every(Number.isFinite));
      assert.ok(points(wall).every((p) => p.x >= at.x - 1e-3 && p.distanceTo(at) < 4));
    }
  }
  setWebStyle(WEB_DEFAULT); restyleWebs();
});

test('everything there is to set on the web can be set in its editor, and only that', () => {
  const { WEB_GROUPS, WEB_UNIT, WEB_WEIGHTS } = new Function(readFileSync(new URL('../js/web-settings.js', import.meta.url), 'utf8').replace(/^export .*$/m, 'return { WEB_GROUPS, WEB_UNIT, WEB_WEIGHTS };'))();
  const rows = WEB_GROUPS.flatMap((g) => g.rows);
  assert.deepEqual([...rows, ...WEB_GROUPS.flatMap((g) => g.colours || [])].map(([key]) => key).sort(), Object.keys(WEB_DEFAULT).sort());
  for (const [key, , min, max, , unit] of rows) { assert.ok(WEB_DEFAULT[key] >= min && WEB_DEFAULT[key] <= max, key); assert.equal(typeof WEB_UNIT[unit](WEB_DEFAULT[key]), 'string'); }
  for (const { set } of WEB_WEIGHTS) for (const key in set) { const row = rows.find((r) => r[0] === key); assert.ok(set[key] >= row[2] && set[key] <= row[3], key); }
});

test('the end below his hand comes apart into a few thin threads, no two as long, that hardly open', () => {
  const mesh = { geometry: looseGeometry(), position: new Vector3() };
  for (const len of [0.1, 0.5, 6]) {
    layAlong(mesh, (u, out) => out.set(0, 20 - u * len, 0), len, EYE);
    const g = mesh.geometry, pos = g.attributes.position.array, out = g.attributes.across.array, rings = pos.length / 9, each = 9;
    const from = rings - WEB.frayThreads * each, ends = [];
    for (let i = 0; i < WEB.frayThreads; i++) {
      const o = (from + i * each + each - 1) * 9, root = (from + i * each) * 9;
      ends.push(-pos[o + 1]);
      assert.ok(Math.hypot(pos[o], pos[o + 2]) <= WEB.frayWide + 1e-6, 'it hardly opens');
      assert.ok(Math.hypot(out[o], out[o + 1], out[o + 2]) < Math.hypot(out[root], out[root + 1], out[root + 2]), 'thinner to its tip');
    }
    assert.ok(Math.abs(Math.max(...ends) - len) < 1e-3, 'the longest is as long as the web');
    assert.equal(new Set(ends.map((e) => e.toFixed(4))).size, ends.length, 'no two as long');
  }
});

test('pulling on it, his fist keeps its place on the web: what is on it near his hand stays there as the web springs shorter', () => {
  const at = new Vector3(-15, 60, 900), way = new Vector3(0.3, -0.9, -0.4).normalize(), mesh = strand();
  // (the knots, after the line and its two wound threads: how far each that's seen is from his hand)
  const knots = (len, grip) => {
    const hand = new Vector3().copy(at).addScaledVector(way, len); layLine(mesh, hand, at, 2, WALL, EYE, 0, 0, 0, grip);
    const pos = mesh.geometry.attributes.position.array, out = mesh.geometry.attributes.across.array, got = [];
    for (let j = 0; j < Math.ceil(WEB.detail / WEB.knotEvery) + 1; j++) { const o = (73 + 302 + j * 5 + 2) * 9; if (Math.hypot(out[o], out[o + 1], out[o + 2]) > 1.05) got.push(Math.hypot(pos[o], pos[o + 1], pos[o + 2])); }
    return got.filter((d) => d < 3).sort((a, b) => a - b);
  };
  const before = knots(30, 30), after = knots(21.37, 30), slid = knots(21.37);
  assert.ok(before.length > 8);
  assert.equal(after.length, before.length);
  before.forEach((d, i) => assert.ok(Math.abs(d - after[i]) < 0.01, `${d.toFixed(3)} ${after[i].toFixed(3)}`));
  assert.ok(slid.length !== before.length || slid.some((d, i) => Math.abs(d - before[i]) > 0.02), '(and it would have, counted from the wall)');
});

test('the further off it is seen, the thinner it is drawn, whatever is set', () => {
  for (const set of [{}, { at5: 0.5, at15: 2, at35: 0.3, at70: 1.5 }, { at5: 4, at15: 0.1, at35: 3, at70: 2 }]) {
    setWebStyle({ ...WEB_DEFAULT, ...set });
    let was = Infinity;
    for (let d = 0.5; d < 300; d *= 1.05) { const w = webWidth(d); assert.ok(w > 0 && w <= was + 1e-9, `${d.toFixed(1)} m: ${w}`); was = w; }
  }
  setWebStyle({ ...WEB_DEFAULT, at35: 0.1, at50: 0.1 });
  assert.ok(Math.abs(webWidth(200) - 0.1) < 1e-9, 'set wider at 70 m than at 35: held to that');
  setWebStyle(WEB_DEFAULT);
  for (const [d, key] of [...WEB_STEPS.map((m) => [m, `at${m}`]), [200, 'at70']]) assert.ok(Math.abs(webWidth(d) - WEB[key]) < 1e-9, key);
  assert.ok(webWidth(7) > 2 * webWidth(45), 'and plainly so: beside him against where it holds on');
});

test('the knots and the wound threads are on all of the web as far as they are set to be seen, however close together', () => {
  const at = new Vector3(-15, 80, 1100), way = new Vector3(0.3, -0.9, -0.4).normalize();
  for (const set of [{}, { knotEvery: 0.05, detail: 20 }, { knotEvery: 0.3, detail: 35 }]) {
    setWebStyle({ ...WEB_DEFAULT, ...set }); restyleWebs();
    const mesh = strand(), hand = new Vector3().copy(at).addScaledVector(way, 40);
    layLine(mesh, hand, at, 2, WALL, EYE);
    const pos = mesh.geometry.attributes.position.array, out = mesh.geometry.attributes.across.array, parts = Array(Math.floor(WEB.detail * 0.85)).fill(0);
    for (let j = 0; j < Math.ceil(WEB.detail / WEB.knotEvery) + 1; j++) { const o = (73 + 302 + j * 5 + 2) * 9, d = Math.hypot(pos[o], pos[o + 1], pos[o + 2]); if (Math.hypot(out[o], out[o + 1], out[o + 2]) > 0 && d < parts.length) parts[Math.floor(d)]++; }
    assert.ok(parts.every((n) => n >= 0.5 / WEB.knotEvery), `knots in each metre: ${parts.join(' ')}`);
  }
  setWebStyle(WEB_DEFAULT); restyleWebs();
});

test('what is on the web goes all the way round it: from no side is it a flat sheet seen on its edge, tight or hanging in a bend', () => {
  const turn = (v, axis, a) => { const c = new Vector3().crossVectors(axis, v); return new Vector3().copy(v).multiplyScalar(Math.cos(a)).addScaledVector(c, Math.sin(a)); };
  const check = (mesh, middle, name) => {
    const pos = mesh.geometry.attributes.position.array, base = mesh.position, off = { wound: [], knots: [] };
    const add = (list, ring, share) => {
      const o = ring * 9, p = new Vector3(pos[o] + base.x, pos[o + 1] + base.y, pos[o + 2] + base.z), { at, way } = middle(p);
      p.sub(at).addScaledVector(way, -p.dot(way));
      // (measured across it, turned back to where it runs straight)
      const side = Math.abs(way.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
      side.addScaledVector(way, -side.dot(way)).normalize();
      list.push([p.dot(side), p.dot(new Vector3().crossVectors(way, side))]);
    };
    for (let i = 20; i < 130; i++) { add(off.wound, 73 + i); add(off.wound, 73 + 151 + i); }
    const out = mesh.geometry.attributes.across.array;
    for (let j = 0; j < 30; j++) { const r = 73 + 302 + j * 5 + 2; if (Math.hypot(out[r * 9], out[r * 9 + 1], out[r * 9 + 2]) > 0) add(off.knots, r); }
    for (const [what, list] of Object.entries(off)) {
      const wide = []; // (seen from each side: how wide they spread there)
      for (let a = 0; a < Math.PI; a += Math.PI / 12) wide.push(Math.sqrt(list.reduce((s, [x, y]) => s + (x * Math.cos(a) + y * Math.sin(a)) ** 2, 0) / list.length));
      assert.ok(Math.min(...wide) > 0.45 * Math.max(...wide), `${name}, ${what}: ${wide.map((w) => (w * 1000).toFixed(1)).join(' ')} mm`);
      assert.ok(Math.max(...wide) < WEB.woundWide, `${name}, ${what}: close to it`);
    }
  };
  const mesh = strand(), way = new Vector3(0.3, 0.9, 0.4).normalize(), to = new Vector3().copy(HAND).addScaledVector(way, 30);
  layLine(mesh, HAND, to, 0, WALL, EYE);
  check(mesh, (p) => ({ way, at: new Vector3().copy(HAND).addScaledVector(way, new Vector3().copy(p).sub(HAND).dot(way)) }), 'tight');
  // (a quarter of a circle, from straight down to level)
  const R = 5, len = R * Math.PI / 2, loose = { geometry: looseGeometry(), position: new Vector3() };
  layAlong(loose, (u, out) => out.set(R - R * Math.cos(u * Math.PI / 2), 40 - R * Math.sin(u * Math.PI / 2), 0), len, EYE);
  check(loose, (p) => { const a = Math.atan2(40 - p.y, R - p.x); return { at: new Vector3(R - R * Math.cos(a), 40 - R * Math.sin(a), 0), way: new Vector3(Math.sin(a), -Math.cos(a), 0) }; }, 'loose');
});

test('the web in the game thins out little by little: nowhere does it lose much of its width at once', () => {
  setWebStyle(GAME);
  // (going a quarter further off)
  for (let d = 5; d < 120; d *= 1.02) assert.ok(webWidth(d) - webWidth(d * 1.25) < 0.15 * webWidth(5), `${d.toFixed(0)} m: ${webWidth(d).toFixed(2)} to ${webWidth(d * 1.25).toFixed(2)}`);
  setWebStyle(WEB_DEFAULT);
});

test('a web kept with the four steps there were opens looking as it did; one that is in the game already follows the game', () => {
  const four = (at5, at15, at35, at70) => ({ at5, at15, at35, at70, weight: 9 }), over = four(1.5, 1, 0.6, 0.35), later = new Date(Date.parse(WEB_SAVED) + 1000).toISOString();
  const style = four(0.75, 0.7, 0.1, 0.35), open = savedWeb({ style, over, savedAt: later });
  const old = (d) => { const S = [5, 15, 35], W = [0.75, 0.7, 0.1]; let w = W[0]; for (let i = 1; i < 3; i++) w += (W[i] - w) * Math.max(0, Math.min(1, Math.log(d / S[i - 1]) / Math.log(S[i] / S[i - 1]))); return w; };
  setWebStyle(open);
  for (let d = 5; d < 120; d *= 1.1) assert.ok(Math.abs(webWidth(d) - old(d)) < 1e-9, `${d.toFixed(0)} m`);
  setWebStyle(WEB_DEFAULT);
  assert.deepEqual(savedWeb({ style, over, savedAt: WEB_SAVED }), WEB_DEFAULT, 'in the game already');
  assert.deepEqual(savedWeb({ style: { ...over, weight: 20 }, over, savedAt: later }), { ...WEB_DEFAULT, weight: 20 }, 'only what was changed in it');
  assert.deepEqual(savedWeb({ style: { ...WEB_DEFAULT, at25: 0.7 }, over: WEB_DEFAULT, savedAt: later }), { ...WEB_DEFAULT, at25: 0.7 }, 'one with the steps there are now');
  assert.deepEqual(withSteps(WEB_DEFAULT), WEB_DEFAULT);
});

test('what is wound on the web thins out to nothing before it ends: it never just stops, which showed as a jump in how thick the web is', () => {
  for (const detail of [20, 8, 40]) {
    setWebStyle({ ...WEB_DEFAULT, detail, knotEvery: 0.05 }); restyleWebs();
    const from = new Vector3(0, 100, 0), mesh = strand(), len = 60;
    layLine(mesh, from, new Vector3(0, 100, -len), 0, WALL, EYE);
    const pos = mesh.geometry.attributes.position.array, out = mesh.geometry.attributes.across.array, seen = [];
    for (let i = 0; i <= 150; i++) { const o = (73 + i) * 9; seen.push([-pos[o + 2], Math.hypot(out[o], out[o + 1], out[o + 2]) / WEB.woundThick]); }
    const far = seen[150][0], place = (d) => 1 / (d + 6); // (where on the picture it is, from behind him)
    assert.ok(Math.abs(far - detail) < 0.1 && seen[150][1] < 1e-6, `${detail} m: nothing left at ${far.toFixed(1)} m`);
    assert.ok(seen.every(([d, r]) => d > detail * 0.15 || r > 0.99), 'all there beside him');
    for (let i = 1; i < seen.length; i++) {
      assert.ok(seen[i][1] <= seen[i - 1][1] + 1e-6, 'less and less');
      const part = (place(seen[i - 1][0]) - place(seen[i][0])) / (place(detail * 0.15) - place(detail));
      assert.ok(seen[i - 1][1] - seen[i][1] < part * 1.5 + 0.01, `evenly as it is seen: ${seen[i][0].toFixed(1)} m`);
    }
    let last = 0;
    for (let j = 0; j < detail / 0.05; j++) { const o = (73 + 302 + j * 5 + 2) * 9, d = -pos[o + 2], r = Math.hypot(out[o], out[o + 1], out[o + 2]); if (d > detail * 0.93 && d < detail) last = Math.max(last, r); }
    assert.ok(last < 0.2, `the last knots: ${last.toFixed(2)} of the line`);
  }
  setWebStyle(WEB_DEFAULT); restyleWebs();
});
