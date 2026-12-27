const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = ['traffic.js', 'pedestrian-system.js']
  .map((file) => readFileSync(join(__dirname, '../js', file), 'utf8')).join('\n');
function productionFunction(name, context) {
  const match = source.match(new RegExp(`  function ${name}\\([^]*?\\n  \\}`));
  assert.ok(match, `${name} is present`);
  return vm.runInNewContext(`(${match[0].trim()})`, context);
}

for (const draw of [true, false]) {
  test(`a step of a pedestrian advances their gait by the time gone by, and poses them only to be drawn (${draw})`, () => {
    let args;
    const ped = { x: 10, z: 20, ux: 0, uz: 1, dir: 1, dodge: 0, dodgeTarget: 0, diveStart: -Infinity,
      rig: { update(...values) { args = values; } } };
    const pose = productionFunction('posePed', { pedGround: () => 0, clock: 0, PEDESTRIAN_DIVE_DURATION: 2.5 });
    pose(ped, 3 / 60, draw);
    assert.equal(args[0], 3 / 60);
    assert.equal(args[1], ped.x);
    assert.equal(args[2], ped.z);
    assert.equal(args[5], ped);
    assert.equal(args[7], draw);
    assert.equal(args[8], -1);
    assert.equal(ped.posed, draw);
  });
}

test('hidden pedestrians finish their dive without drawing or changing the escape heading', () => {
  let args;
  const ped = { x: 10, z: 20, ux: 0, uz: 1, dir: 1, dodge: 1.8, dodgeTarget: 1.8,
    diveStart: 9.5, diveHeading: Math.PI / 2, rig: { update(...values) { args = values; } } };
  const context = { pedGround: () => 0, clock: 10, PEDESTRIAN_DIVE_DURATION: 2.5 };
  const pose = productionFunction('posePed', context);
  pose(ped, 1 / 60, false);
  assert.equal(args[3], ped.diveHeading);
  assert.equal(args[7], false);
  assert.equal(args[8], 0.5);
  context.clock = 12;
  pose(ped, 1 / 60, false);
  assert.equal(args[3], 0);
  assert.equal(args[7], false);
  assert.equal(args[8], -1);
});

test('pedestrians are stepped less often the further away they are, but never while getting out of the way', () => {
  const context = { hasView: true, clock: 10, focusX: 0, focusZ: 0 };
  const framesApart = productionFunction('framesApart', context);
  const at = (x, more) => ({ x, z: 0, avoidUntil: 0, dodge: 0, dodgeTarget: 0, ...more });
  assert.deepEqual([10, 60, 200].map((x) => framesApart(at(x), true)), [1, 2, 3]);
  assert.equal(framesApart(at(10), false), 4);
  assert.equal(framesApart(at(200, { avoidUntil: 11 }), false), 1);
  assert.equal(framesApart(at(200, { dodge: 0.5 }), true), 1);
  context.hasView = false;
  assert.equal(framesApart(at(200), false), 1);
});

test('the player is found in a highway lane as soon as they get to it, however far off they were last seen', () => {
  const playerInLane = productionFunction('playerInLane', {});
  let looked = 0;
  const pts = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 400 }, { x: 200, y: 0, z: 700 }];
  const cum = [0, 400, 400 + Math.hypot(200, 300)];
  const lane = { cum, clear: -1, fromX: 0, fromZ: 0, get pts() { looked++; return pts; } };
  const player = (x, z, y = 0) => ({ x, y, z, vx: 0, vz: 10 });
  assert.equal(playerInLane(lane, player(100, 100)), null);
  assert.equal(playerInLane(lane, player(50, 100)), null);
  assert.equal(looked, 1); // 97 m clear, 50 m gone
  assert.deepEqual({ ...playerInLane(lane, player(0.5, 100)) }, { u: 100, v: 10 });
  assert.equal(playerInLane(lane, player(0.5, 100, 20)), null); // on a roof above it
  assert.deepEqual({ ...playerInLane(lane, player(0.5, 100)) }, { u: 100, v: 10 });
  for (let x = 100; x >= 0; x -= 0.5) if (x < 2) assert.ok(playerInLane(lane, player(x, 250)), `${x} m`);
    else assert.equal(playerInLane(lane, player(x, 250)), null, `${x} m`);
});

test('the near shadow cascade draws no more of a mesh than its first part, which is put back after', () => {
  const shadows = readFileSync(join(__dirname, '../js/sun-shadows.js'), 'utf8');
  const nearParts = vm.runInNewContext(`(${shadows.match(/function nearParts\([^]*?\n\}/)[0]})`);
  const cars = { visible: true, count: 40, userData: { nearShadow: 6 } };
  const far = { visible: true, count: 9, userData: { nearShadow: 0 } };
  const all = { visible: true, count: 5, userData: { nearShadow: 5 } };
  const compiling = { visible: true, count: 1, userData: {} }; // (its shaders: drawn whole)
  const empty = { visible: false, count: 0, userData: { nearShadow: 0 } };
  const meshes = [cars, far, all, compiling, empty];
  const state = () => meshes.map((m) => [m.visible, m.count]);
  const before = state();
  const restore = nearParts(meshes);
  assert.deepEqual(state(), [[true, 6], [false, 9], [true, 5], [true, 1], [false, 0]]);
  restore();
  assert.deepEqual(state(), before);
});

test('the ball the near shadow cascade covers tells what can cast into it: across the sun, and not beyond', () => {
  class Vector3 {
    constructor(x, y, z) { Object.assign(this, { x, y, z }); }
    set(x, y, z) { return Object.assign(this, { x, y, z }); }
    copy({ x, y, z }) { return this.set(x, y, z); }
    dot(b) { return this.x * b.x + this.y * b.y + this.z * b.z; }
    lengthSq() { return this.dot(this); }
    normalize() { const l = Math.sqrt(this.lengthSq()) || 1; return this.set(this.x / l, this.y / l, this.z / l); }
    crossVectors(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
    distanceToSquared(b) { return (this.x - b.x) ** 2 + (this.y - b.y) ** 2 + (this.z - b.z) ** 2; }
    distanceTo(b) { return Math.sqrt(this.distanceToSquared(b)); }
  }
  const shadows = readFileSync(join(__dirname, '../js/sun-shadows.js'), 'utf8');
  const LitBall = vm.runInNewContext(`(${shadows.match(/class LitBall \{[^]*?\n\}/)[0]})`, { THREE: { Vector3 } });
  const at = (x, y, z) => new Vector3(x, y, z);
  const ball = new LitBall().set(at(1, 1, 0), at(0, 0, 0), 50); // the sun halfway up in the east
  assert.equal(ball.shadedBy(0, 0, 0, 1), true);
  assert.equal(ball.shadedBy(300, 300, 0, 1), true); // a tower's top far off, right towards the sun
  assert.equal(ball.shadedBy(300, 0, 0, 1), false); // its foot casts short of the ball
  assert.equal(ball.shadedBy(-100, -100, 0, 1), false); // beyond it
  assert.equal(ball.shadedBy(0, 0, 60, 1), false); // beside it
  assert.equal(ball.shadedBy(0, 0, 60, 11), true); // ...but for its size
  assert.equal(ball.shadedByBounds([290, 310, 0, 310, -5, 5]), true);
  const smaller = new LitBall().set(at(1, 1, 0), at(20, 0, 0), 25);
  assert.equal(ball.holds(smaller), true);
  assert.equal(ball.holds(smaller.set(at(1, 1, 0), at(30, 0, 0), 25)), false);
  assert.equal(ball.holds(smaller.set(at(1, 2, 0), at(0, 0, 0), 25)), false); // the sun has moved
});

function sparkHarness(updates = 3) {
  const sparks = Array.from({ length: 120 }, () => ({ life: 0 }));
  const writes = [];
  const zero = { zero: true };
  const dummy = { matrix: {} };
  for (const key of ['position', 'rotation', 'scale']) dummy[key] = { set(...values) { dummy.matrix[key] = values; } };
  dummy.updateMatrix = () => {};
  let uploads = 0, range = 0;
  const attr = {
    itemSize: 16,
    clearUpdateRanges() { range = 0; },
    addUpdateRange(offset, count) { assert.equal(offset, 0); range = count; },
    set needsUpdate(value) { if (value) uploads++; }
  };
  const sparkInst = {
    instanceMatrix: attr,
    setMatrixAt(index, matrix) { writes.push({ index, matrix: JSON.parse(JSON.stringify(matrix)) }); }
  };
  const context = { MAX_SPARKS: 120, sparks, sparkInst, dummy, zero, updates };
  const flag = productionFunction('flagRange', {});
  context.flagRange = flag;
  return {
    sparks, writes, sparkInst,
    update: productionFunction('updateSparks', context),
    uploads: () => uploads,
    range: () => range
  };
}

test('idle collision sparks write and upload nothing after warm-up', () => {
  const h = sparkHarness();
  for (let frame = 0; frame < 60; frame++) h.update(1 / 60);
  assert.equal(h.writes.length, 0);
  assert.equal(h.uploads(), 0);
  assert.equal(h.sparkInst.count, 0);
  assert.equal(h.sparkInst.visible, false);
});

for (const frame of [1, 2]) {
  test(`spark shader warm-up keeps one degenerate visible instance on frame ${frame}`, () => {
    const h = sparkHarness(frame);
    h.update(1 / 60);
    assert.deepEqual(h.writes, [{ index: 0, matrix: { zero: true } }]);
    assert.equal(h.sparkInst.count, 1);
    assert.equal(h.sparkInst.visible, true);
    assert.equal(h.range(), 16);
  });
}

test('live sparks preserve motion, bounce and fade while packing only live matrices', () => {
  const h = sparkHarness();
  h.sparks[13] = { x: 2, y: 0.04, z: 3, vx: 1, vy: -2, vz: 4, life: 0.1, maxLife: 0.4 };
  h.sparks[80] = { x: 0, y: 2, z: 0, vx: 0, vy: 3, vz: 0, life: 0.2, maxLife: 0.4 };
  h.update(0.05);
  const bounced = h.sparks[13];
  assert.equal(bounced.x, 2.05);
  assert.equal(bounced.y, 0.03);
  assert.equal(bounced.z, 3.2);
  assert.equal(bounced.vx, 0.78);
  assert.equal(bounced.vz, 3.12);
  assert.ok(Math.abs(bounced.vy - 1.395) < 1e-12);
  assert.ok(Math.abs(h.sparks[80].y - 2.095) < 1e-12);
  assert.deepEqual(h.writes.map((write) => write.index), [0, 1]);
  assert.deepEqual(h.writes[0].matrix.position, [2.05, 0.03, 3.2]);
  assert.equal(h.writes[0].matrix.scale[0], 0.125);
  assert.equal(h.writes[0].matrix.scale[1], 0.125);
  assert.equal(h.sparkInst.count, 2);
  assert.equal(h.range(), 32);
  assert.equal(h.uploads(), 1);
  // An expiring particle retains the original zero-life fade on its last simulated frame, then disappears.
  h.update(0.2);
  assert.equal(h.sparkInst.count, 2);
  assert.equal(h.writes.at(-1).matrix.scale[0], 0);
  const uploads = h.uploads();
  h.update(1 / 60);
  assert.equal(h.sparkInst.count, 0);
  assert.equal(h.sparkInst.visible, false);
  assert.equal(h.uploads(), uploads);
});
