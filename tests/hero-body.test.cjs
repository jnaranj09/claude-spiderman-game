const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadModule } = require('./helpers/module.cjs');

const { HERO_MESH } = loadModule(readFileSync(join(__dirname, '../js/hero-mesh.js'), 'utf8'));
const bytes = Buffer.from(HERO_MESH, 'base64');
const points = bytes.readUInt32LE(0), corners = bytes.readUInt32LE(4);
const at = (v) => 8 + v * 18;
const place = (v) => bytes.subarray(at(v), at(v) + 6).toString('hex');
const index = Array.from({ length: corners }, (_, i) => bytes.readUInt16LE(8 + points * 18 + i * 2));

test('Spider-Man\'s skin is one closed surface: every edge has a triangle on both sides', () => {
  const edges = new Map();
  for (let t = 0; t < corners; t += 3) {
    const tri = [0, 1, 2].map((q) => place(index[t + q]));
    for (let q = 0; q < 3; q++) {
      const [a, b] = [tri[q], tri[(q + 1) % 3]], key = a < b ? a + b : b + a;
      edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1));
    }
  }
  assert.equal([...edges.values()].filter((n) => n !== 0).length, 0);
});

test('...and stays closed however he moves: points in the same place go with the same bones', () => {
  const seen = new Map();
  for (let v = 0; v < points; v++) {
    const bones = bytes.subarray(at(v) + 10, at(v) + 18), key = place(v);
    assert.equal(bones[4] + bones[5] + bones[6] + bones[7], 255);
    assert.ok(Math.max(...bones.subarray(0, 4)) < 52);
    if (seen.has(key)) assert.equal(bones.toString('hex'), seen.get(key));
    else seen.set(key, bones.toString('hex'));
  }
});

test('a place on his skin pulled by hand moves alike on both sides, and cannot open it', () => {
  const { pullPoints } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const position = Float32Array.from({ length: points * 3 }, (_, i) => bytes.readInt16LE(at(Math.floor(i / 3)) + (i % 3) * 2) / 16000);
  const pulled = pullPoints(position, position.slice(), [[0.2546, 1.3377, -0.0818, 0.02, -0.01, -0.03, 0.075], [0, 1.33, 0.09, 0.01, 0, 0.02, 0.09]]), seen = new Map();
  let far = 0;
  for (let v = 0; v < points; v++) {
    const now = Array.from(pulled.slice(v * 3, v * 3 + 3));
    if (!seen.has(place(v))) seen.set(place(v), now); else assert.deepEqual(now, seen.get(place(v)));
    far = Math.max(far, Math.hypot(...now.map((x, q) => x - position[v * 3 + q])));
  }
  assert.ok(far > 0.03 && far < 0.0375);
  const both = pullPoints(Float32Array.from([0.25, 1.33, -0.08, -0.25, 1.33, -0.08]), new Float32Array(6), [[0.25, 1.33, -0.08, 0.02, -0.01, -0.03, 0.075]]);
  assert.deepEqual(Array.from(both), Array.from(Float32Array.from([0.02, -0.01, -0.03, -0.02, -0.01, -0.03])));
});

test('no setting of the body editor can open his skin, and with none he is as sculpted', () => {
  const { HERO_SHAPE, HERO_SHAPE_DEFAULT, shapePoints } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const position = Float32Array.from({ length: points * 3 }, (_, i) => bytes.readInt16LE(at(Math.floor(i / 3)) + (i % 3) * 2) / 16000);
  const four = (from) => Array.from({ length: points * 4 }, (_, i) => bytes[at(Math.floor(i / 4)) + from + (i % 4)]);
  const bones = four(10), weights = four(14).map((w) => w / 255), frame = { arm: 1, leg: 0.16, root: 0.15 };
  const plain = shapePoints(position, bones, weights, HERO_SHAPE_DEFAULT, frame);
  assert.ok(plain.every((x, i) => Math.abs(x - position[i]) < 1e-5));
  for (const [share, metres] of [[1.4, 0.04], [0.7, -0.02]]) {
    const shape = Object.fromEntries(Object.entries(HERO_SHAPE).map(([k]) => [k, HERO_SHAPE_DEFAULT[k] === 1 ? share : metres]));
    const shaped = shapePoints(position, bones, weights, shape, frame), seen = new Map();
    for (let v = 0; v < points; v++) {
      const now = Array.from(shaped.slice(v * 3, v * 3 + 3));
      assert.ok(now.every(Number.isFinite));
      if (!seen.has(place(v))) seen.set(place(v), now);
      else assert.deepEqual(now, seen.get(place(v)));
    }
  }
});

test('the outside of his foot is one easy line, from his heel out to the ball of his foot and in to his toes', () => {
  const read = (v) => [0, 1, 2].map((q) => bytes.readInt16LE(at(v) + q * 2) / 16000);
  const edge = (z) => {
    let far = 0;
    for (let t = 0; t < corners; t += 3) for (let q = 0; q < 3; q++) {
      const [a, b] = [read(index[t + q]), read(index[t + (q + 1) % 3])];
      if (a[0] <= 0 || b[0] <= 0 || a[1] > 0.1 || b[1] > 0.1 || (a[2] < z) === (b[2] < z)) continue;
      far = Math.max(far, a[0] + (b[0] - a[0]) * (z - a[2]) / (b[2] - a[2]));
    }
    return far;
  };
  const line = Array.from({ length: 13 }, (_, i) => edge(0.02 + i * 0.01));
  for (let i = 1; i < line.length - 1; i++) assert.ok(line[i - 1] + line[i + 1] - 2 * line[i] < 0.0015, `it doesn't turn back out, ${(0.02 + i * 0.01).toFixed(2)} m ahead: ${line.map((x) => (x * 100).toFixed(1))}`);
  assert.ok(Math.max(...line) - line[0] < 0.009, `${line.map((x) => (x * 100).toFixed(1))}`);
});

test('the builder of his skin knows every setting of his shape that adds to it', () => {
  const { HERO_SHAPE_DEFAULT } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const build = readFileSync(join(__dirname, '../tools/build-hero-body.mjs'), 'utf8').match(/^const BUILD = \{[\s\S]*?^\};/m)[0];
  for (const key in HERO_SHAPE_DEFAULT) if (HERO_SHAPE_DEFAULT[key] === 0) assert.ok(build.includes(`${key}: `), `${key} (without it every point comes out as no number at all)`);
});

test('his sides at the belt go in or out by themselves, both alike: not his waist, his hips or his chest', () => {
  const { shapePoints, HERO_SHAPE_DEFAULT } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const moved = (x, y) => {
    const [a, b] = [0, -0.02].map((belt) => shapePoints(Float32Array.from([x, y, 0]), [0, 0, 0, 0], [1, 0, 0, 0], { ...HERO_SHAPE_DEFAULT, belt }, { arm: 1, leg: 0.16, root: 0.15 }));
    return b[0] - a[0];
  };
  assert.ok(moved(0.12, 1.045) < -0.019, 'the belt goes in by what it says');
  assert.ok(Math.abs(moved(0.12, 1.045) + moved(-0.12, 1.045)) < 1e-7, 'on both sides');
  for (const y of [1.15, 0.94, 1.3]) assert.ok(Math.abs(moved(0.12, y)) < 0.0005 + 0.003 * (y === 0.94), `and he stays as he was at ${y}`);
});

test('more muscle fills out his chest, arms and legs, each side alike, and not his joints, waist, hands, feet or head; without it he is the same', () => {
  const { HERO_SHAPE_DEFAULT, shapePoints } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const position = Float32Array.from({ length: points * 3 }, (_, i) => bytes.readInt16LE(at(Math.floor(i / 3)) + (i % 3) * 2) / 16000);
  const four = (from) => Array.from({ length: points * 4 }, (_, i) => bytes[at(Math.floor(i / 4)) + from + (i % 4)]);
  const bones = four(10), weights = four(14).map((w) => w / 255), frame = { arm: 1, leg: 0.16, root: 0.15 };
  const [none, more, most] = [0, 1, 2].map((muscle) => shapePoints(position, bones, weights, { ...HERO_SHAPE_DEFAULT, muscle }, frame));
  assert.ok(none.every((x, i) => Math.abs(x - position[i]) < 1e-5));
  // (how far each point went; and how far down an arm or a leg it is)
  const went = (to, v) => Math.hypot(...[0, 1, 2].map((q) => to[v * 3 + q] - none[v * 3 + q])), seen = new Map(), far = { arm: 0, leg: 0, trunk: 0 };
  for (let v = 0; v < points; v++) {
    const [x, y, z] = [Math.abs(position[v * 3]), position[v * 3 + 1], position[v * 3 + 2]], on = { arm: 0, leg: 0 };
    for (let q = 0; q < 4; q++) {
      const b = bones[v * 4 + q], w = weights[v * 4 + q];
      if ((b >= 3 && b <= 6) || b === 18 || b === 19 || (b >= 25 && b <= 50)) on.arm += w;
      else if ((b >= 7 && b <= 14) || b === 20 || b === 21) on.leg += w;
    }
    const arm = Math.sin(1) * (x - 0.15) - Math.cos(1) * (y - 1.43), leg = Math.sin(0.16) * (x - 0.09) - Math.cos(0.16) * (y - 0.92), d = went(more, v);
    assert.ok(d < 0.0115, `${d}`);
    if (on.arm > 0.9) { far.arm = Math.max(far.arm, d); if (arm > 0.5) assert.ok(d < 0.0005, `his wrist and hand: ${d}`); if (Math.abs(arm - 0.285) < 0.012) assert.ok(d < 0.0022, `his elbow: ${d}`); }
    else if (on.leg > 0.9) { far.leg = Math.max(far.leg, d); if (leg > 0.68) assert.ok(d < 0.0005, `his ankle and foot: ${d}`); if (Math.abs(leg - 0.42) < 0.012) assert.ok(d < 0.0025, `his knee: ${d}`); }
    else if (on.arm + on.leg < 0.1) { far.trunk = Math.max(far.trunk, d); if (y > 1.6 || (y > 0.95 && y < 1.15)) assert.ok(d < 0.0005, `his head and waist, ${y}: ${d}`); }
    const now = Array.from(most.slice(v * 3, v * 3 + 3)), half = [Math.abs(now[0]), now[1], now[2]], other = `other ${x},${y},${z}`;
    if (!seen.has(place(v))) seen.set(place(v), now); else assert.deepEqual(now, seen.get(place(v)), 'nothing opens');
    if (!seen.has(other)) seen.set(other, half); else assert.ok(half.every((h, q) => Math.abs(h - seen.get(other)[q]) < 0.0002), 'both sides are alike');
  }
  for (const k in far) assert.ok(far[k] > 0.004, `${k}: ${far[k]}`);
});

test('his lats go in or out by themselves: the sides of his back, not his waist, his chest or his arms', () => {
  const { HERO_SHAPE_DEFAULT, shapePoints } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const go = (x, y, z, bone = 1) => {
    const [a, b] = [0, -0.02].map((lats) => shapePoints(Float32Array.from([x, y, z]), [bone, 0, 0, 0], [1, 0, 0, 0], { ...HERO_SHAPE_DEFAULT, lats }, { arm: 1, leg: 0.16, root: 0.15 }));
    assert.ok(Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1e-9);
    return b[0] - a[0];
  };
  assert.ok(go(0.158, 1.27, -0.05) < -0.018 && go(0.158, 1.27, -0.05) > -0.024);
  assert.ok(Math.abs(go(-0.158, 1.27, -0.05) + go(0.158, 1.27, -0.05)) < 1e-6, 'alike on both sides');
  for (const at of [[0.11, 1.12, 0], [0.08, 1.33, 0.1], [0, 1.27, -0.1], [0.2, 1.3, -0.02, 3]]) assert.ok(Math.abs(go(...at)) < 1e-3, `${at}: ${go(...at)}`);
});

test('his shoulders go along with a reach, alike on both sides, and stay where they are for an arm that hangs', () => {
  const source = readFileSync(join(__dirname, '../js/hero-body.js'), 'utf8');
  const parts = [/^const smooth = .*$/m, /^const COLLARBONE = .*$/m, /^function collarbone\([\s\S]*?^}/m].map((r) => source.match(r)[0]);
  const collarbone = new Function(`${parts.join('\n')}\nreturn collarbone;`)();
  const go = (side, x, y, z) => collarbone(side, { x: x * side, y, z }, { set: (a, b, c) => [a * side, b, c] });
  assert.ok(go(1, 0, -1, 0).every((d) => Math.abs(d) < 1e-9));
  assert.ok(go(1, 0.1, -0.95, 0.28).every((d) => Math.abs(d) < 1e-9)); // (nor one that swings as he walks)
  assert.ok(go(1, 0, 0, 1)[2] > 0.04);
  assert.ok(go(1, -0.6, 0, 0.8)[2] > go(1, 0.6, 0, 0.8)[2]);
  assert.ok(go(1, 0, 1, 0)[1] > 0.015);
  assert.ok(go(1, 0, 0, -1)[2] < -0.01);
  for (const way of [[0, 0, 1], [-0.6, 0, 0.8], [0.3, 0.9, 0.3]]) go(1, ...way).forEach((d, i) => assert.ok(Math.abs(d - go(-1, ...way)[i]) < 1e-9));
});

test('the back of his neck is his neck\'s: a setting for his hands does not move it, and it fills out only as he looks up', () => {
  const { HERO_SHAPE_DEFAULT, shapePoints } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const position = Float32Array.from({ length: points * 3 }, (_, i) => bytes.readInt16LE(at(Math.floor(i / 3)) + (i % 3) * 2) / 16000);
  const four = (from) => Array.from({ length: points * 4 }, (_, i) => bytes[at(Math.floor(i / 4)) + from + (i % 4)]);
  const bones = four(10), weights = four(14).map((w) => w / 255);
  const shaped = shapePoints(position, bones, weights, { ...HERO_SHAPE_DEFAULT, hand: 1.4, wrist: 1.4 }, { arm: 1, leg: 0.16, root: 0.15 });
  let nape = 0;
  for (let v = 0; v < points; v++) {
    if (![0, 1, 2, 3].some((q) => bones[v * 4 + q] === 51 && weights[v * 4 + q] > 0.05)) continue;
    nape++;
    for (let q = 0; q < 3; q++) assert.ok(Math.abs(shaped[v * 3 + q] - position[v * 3 + q]) < 1e-5);
  }
  assert.ok(nape > 100);
  const source = readFileSync(join(__dirname, '../js/hero-body.js'), 'utf8');
  const fill = new Function(`const NAPE_FILL = ${source.match(/NAPE_FILL = (\[[^\]]*\])/)[1]};\n${source.match(/^function napeFill\([\s\S]*?^}/m)[0]}\nreturn napeFill;`)();
  assert.equal(fill(0.1), 0);
  for (let a = 0; a < 1.5; a += 0.01) assert.ok(fill(a + 0.01) >= fill(a) && fill(a + 0.01) - fill(a) < 0.0015 && fill(a) < 0.03);
});

test('his skin sculpted by hand stays closed and even, and comes back from its text as it was', () => {
  const { skinHalf, movePoints, packMoves, unpackMoves } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array, Uint16Array, Int8Array, atob, btoa } });
  // (his left, his right, the same place twice as at a seam, and his middle)
  const at = Float32Array.from([0.1, 1, 0, -0.1, 1, 0, 0.1, 1, 0, 0, 1.2, 0.1, -0.3, 1.4, 0]), half = skinHalf(at);
  assert.equal(half.first.length, 3);
  const moves = Float32Array.from([0.02, -0.01, 0.03, 0, 0, 0.004, 0, 0, 0]), out = movePoints(half, at.slice(), moves), p = (v) => [...out.slice(v * 3, v * 3 + 3)];
  assert.deepEqual(p(0), p(2), 'a seam stays shut');
  assert.deepEqual(p(1), [-p(0)[0], p(0)[1], p(0)[2]], 'both sides alike');
  assert.ok(p(3)[0] === 0 && p(3)[2] > 0.1);
  assert.equal(packMoves(new Float32Array(9000)), '', 'nothing moved, nothing kept');
  const many = Float32Array.from({ length: 9000 }, (_, i) => (i % 50 < 20 ? 0 : 0.12 * Math.sin(i))), back = unpackMoves(packMoves(many), 3000);
  many.forEach((v, i) => assert.ok(Math.abs(v - back[i]) < 1.1e-5, `${i}: ${v} ${back[i]}`));
  assert.ok(unpackMoves('', 3000).every((v) => v === 0));
});

test('the shoulder of a raised arm bunches up: a ball, a dip, then the biceps, both sides alike, and nothing underneath', () => {
  const { raisedShoulder } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const frame = { arm: 1, leg: 0.16, root: 0.15 }, c = Math.cos(1), s = Math.sin(1);
  // a point on his arm: how far down it, which way round (from the top), how thick it is there
  const on = (down, round, r = 0.055) => { const u = r * Math.cos(round); return [0.15 + s * down + c * u, 1.43 - c * down + s * u, -0.015 + r * Math.sin(round)]; };
  const out = (down, round) => { const by = raisedShoulder(Float32Array.from(on(down, round)), 1, frame), u = c * by[0] + s * by[1]; return u * Math.cos(round) + by[2] * Math.sin(round); };
  for (const round of [0, -0.8, 0.8]) {
    assert.ok(out(0.05, round) > 0.006, `a ball over the joint, ${round}: ${out(0.05, round)}`);
    assert.ok(out(0.05, round) > out(0.135, round) + 0.006, 'a dip under it');
    assert.ok(out(0.2, round) > out(0.13, round), 'and out again below');
  }
  assert.ok(Math.abs(out(0.05, Math.PI)) < 1e-6, 'nothing under his arm');
  assert.ok(Math.abs(out(0.31, 0)) < 1e-4, 'nothing by his elbow');
  const p = on(0.06, 0.5), left = raisedShoulder(Float32Array.from(p), 1, frame), right = raisedShoulder(Float32Array.from([-p[0], p[1], p[2]]), -1, frame);
  assert.deepEqual([...right], [-left[0], left[1], left[2]]);
  assert.ok(raisedShoulder(Float32Array.from(p), -1, frame).every((v) => v === 0), 'each arm its own');
});

test('the chest beside an arm drawn back swells forward, both sides alike, and not his back, his belly or his neck', () => {
  const { drawnChest } = loadModule(readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8'), { globals: { Float32Array } });
  const by = (x, y, z, side = 1) => [...drawnChest(Float32Array.from([x, y, z]), side)];
  assert.ok(by(0.085, 1.37, 0.1)[2] > 0.015 && by(0.085, 1.37, 0.1)[1] > 0, 'forward and up');
  assert.ok(by(0, 1.37, 0.1)[2] < 0.4 * by(0.085, 1.37, 0.1)[2], 'less over his breastbone');
  for (const p of [[0.085, 1.37, -0.08], [0.05, 1.15, 0.1], [0.03, 1.53, 0.05]]) assert.ok(by(...p).every((v) => Math.abs(v) < 1e-4), `${p}`);
  const [x, y, z] = by(0.1, 1.4, 0.08), other = by(-0.1, 1.4, 0.08, -1);
  assert.deepEqual(other, [-x, y, z]);
  for (let px = -0.3; px < 0.3; px += 0.005) assert.ok(Math.abs(by(px + 0.005, 1.37, 0.1)[2] - by(px, 1.37, 0.1)[2]) < 0.0025, 'no step anywhere across him');
});

test('the blue of his back and of his arms meet: the arm\'s own line, worked out on his trunk, is where it is on his arm', () => {
  const src = readFileSync(join(__dirname, '../js/pedestrians.js'), 'utf8'), body = readFileSync(join(__dirname, '../js/hero-body.js'), 'utf8');
  const [, root, out] = src.match(/const ARM_LINE = \{ root: ([\d.]+), out: ([\d.]+) \}/).map(Number), HANGING = +body.match(/const HANGING = ([\d.]+)/)[1];
  assert.equal(root, +src.match(/armRoot: ([\d.]+)/)[1]);
  assert.equal(out, +readFileSync(join(__dirname, '../js/hero-mesh.js'), 'utf8').match(/"arm":([\d.]+)/)[1], 'his arms as he was sculpted');
  for (const [u, down, f] of [[0.05, 0.02, -0.05], [0.04, -0.03, -0.06], [0.06, 0.08, 0.03]]) {
    // the point as sculpted, and hanging, as heroGeometry has it for an arm
    const at = (a) => [root + Math.sin(a) * down + Math.cos(a) * u, 1.43 - Math.cos(a) * down + Math.sin(a) * u];
    const [hx, hy] = at(HANGING), d = (hx - root) * Math.sin(HANGING) - (hy - 1.43) * Math.cos(HANGING), arm = Math.atan2(f, hx - root - Math.sin(HANGING) * d);
    const [x, y] = at(out), trunk = Math.atan2(f, 0.99 * ((x - root) * Math.cos(out) + (y - 1.43) * Math.sin(out)));
    assert.ok(Math.abs(arm - trunk) < 0.002 && Math.abs(d - down) < 1e-9, `${arm} ${trunk}`);
  }
});

test('his versions in the game are all there and whole, and the one he starts as is this very body and this very suit', () => {
  const src = readFileSync(join(__dirname, '../js/hero-shape.js'), 'utf8');
  const { HERO_VERSION, HERO_VERSIONS, HERO_SHAPE, HERO_POINTS, HERO_SCULPT, unpackMoves } = loadModule(src, { globals: { Float32Array, Int16Array, Uint8Array, atob } });
  const SUIT = new Function(`return ${readFileSync(join(__dirname, '../js/pedestrians.js'), 'utf8').match(/const SUIT_STYLE = (\{[\s\S]*?\n\});/)[1]}`)();
  const plain = (v) => JSON.parse(JSON.stringify(v)), fileOf = (id) => JSON.parse(readFileSync(join(__dirname, `../versions/${id}.json`), 'utf8'));
  assert.ok(HERO_VERSION);
  assert.equal(new Set(HERO_VERSIONS.map((v) => v.id)).size, HERO_VERSIONS.length);
  assert.equal(new Set(HERO_VERSIONS.map((v) => v.name.toLowerCase())).size, HERO_VERSIONS.length);
  for (const { id, name, savedAt } of HERO_VERSIONS) {
    const kept = fileOf(id);
    assert.deepEqual([kept.id, kept.name, kept.savedAt], [id, name, savedAt]);
    // (a setting made since is missing; one that isn't there any more is a mistake)
    for (const [k, all] of [['shape', HERO_SHAPE], ['suit', SUIT]]) for (const [key, v] of Object.entries(kept[k])) assert.ok(key in all && Number.isFinite(v), `${id}: ${k}.${key}`);
    if (kept.sculpt) assert.ok(unpackMoves(kept.sculpt, HERO_SCULPT.moves.length / 8).every(Number.isFinite));
  }
  const kept = fileOf(HERO_VERSION.id);
  assert.deepEqual(kept.shape, plain(HERO_SHAPE), 'run: node tools/apply-editor-save.mjs keep --write');
  assert.deepEqual(kept.points, plain(HERO_POINTS));
  assert.equal(kept.sculpt, HERO_SCULPT.moves);
  assert.deepEqual(kept.suit, SUIT);
});

test('everything there is to set on his suit can be set in the editors, and only that', () => {
  const read = (f) => readFileSync(join(__dirname, '..', f), 'utf8');
  const { SUIT_GROUPS, SUIT_UNIT } = loadModule(read('js/suit-settings.js'));
  const SUIT = new Function(`return ${read('js/pedestrians.js').match(/const SUIT_STYLE = (\{[\s\S]*?\n\});/)[1]}`)();
  const rows = SUIT_GROUPS.flatMap((g) => [...(g.rows || [])]), colours = SUIT_GROUPS.flatMap((g) => [...(g.colours || [])]);
  assert.deepEqual([...rows, ...colours].map(([key]) => key).sort(), Object.keys(SUIT).sort());
  for (const [key, , min, max, , unit] of rows) { const v = SUIT_UNIT[unit].to(SUIT[key]); assert.ok(v >= min - 1e-6 && v <= max + 1e-6, `${key} ${v}`); }
});

test('the blue of his back and of his arms goes up and down together, whichever is set', () => {
  const src = readFileSync(join(__dirname, '../js/pedestrians.js'), 'utf8');
  const { suitChange, backLineDrop } = new Function(`${src.slice(src.indexOf('const BACK_LINE ='), src.indexOf('const armsDrop ='))} return { suitChange, backLineDrop };`)();
  const suit = (id) => JSON.parse(readFileSync(join(__dirname, `../versions/${id}.json`), 'utf8')).suit;
  const skinny = suit('skinny-one'), ultimate = suit('ultimate-round-eyes');
  assert.ok(Math.abs(backLineDrop(ultimate)) < 1e-5); // (his arms' edge is where his own settings put it)
  for (const him of [skinny, ultimate]) {
    assert.ok(backLineDrop({ ...him, yoke: him.yoke - 0.02 }) > backLineDrop(him) + 0.01); // the back's top down: the arms' too
    assert.deepEqual(suitChange(him, { yoke: 1.42 }), { yoke: 1.42 });
    assert.equal(suitChange(him, { gloveStart: 0.6 }).yoke, him.yoke); // (what has nothing to do with it leaves it)
    assert.equal(suitChange(him, { capLength: him.capLength, stripeWrap: him.stripeWrap }).yoke, him.yoke);
  }
  // ...the arms' edge further round, or lower: the back's top goes down with it, as far as it takes to stay one line
  for (const [him, change] of [[skinny, { stripeWrap: skinny.stripeWrap + 0.5 }], [skinny, { stripeCenter: 0.3 }], [skinny, { capWrap: 1.2 }], [ultimate, { capLength: 0.06 }], [ultimate, { capPoint: 0.14 }]]) {
    const to = suitChange(him, change);
    assert.ok(to.yoke < him.yoke - 0.003, JSON.stringify(to));
    assert.ok(Math.abs(backLineDrop({ ...him, ...to }) - backLineDrop(him)) < 1e-6);
  }
});
