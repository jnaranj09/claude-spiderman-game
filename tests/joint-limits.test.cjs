const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadModule } = require('./helpers/module.cjs');

const { JOINT_LIMITS, LIMB_FRAMES, clockOf, foldAt, jointsOf, keepReach, limbOf, limbPast, mergeLimits, pastOf, reachAt, sayPast, towards, turnAt, turnFrom, turnOf, turnPast } = loadModule(readFileSync(join(__dirname, '../js/joint-limits.js'), 'utf8'));

const RAD = Math.PI / 180, times = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const spin = (axis, deg) => { const s = Math.sin(deg * RAD / 2), q = [0, 0, 0, Math.cos(deg * RAD / 2)]; q['xyz'.indexOf(axis)] = s; return q; };
// (as the game's poses are written: three angles in degrees, x then y then z)
const turn = (x = 0, y = 0, z = 0) => times(times(spin('x', x), spin('y', y)), spin('z', z));
const STANDING = { spine: turn(), neck: turn(), shL: turn(3, 0, 9), elL: turn(-13), shR: turn(3, 0, -9), elR: turn(-13), hipL: turn(-2, 0, 3), knL: turn(4), ftL: turn(), hipR: turn(-2, 0, -3), knR: turn(4), ftR: turn() };
const his = (J) => pastOf({ ...STANDING, ...J });
const said = (J) => his(J).map(sayPast).join(', ') || 'natural';

test('what people do every day is inside his joint limits', () => {
  const natural = {
    'standing': {},
    'elbow bent, forearm ahead': { elL: turn(-90) }, 'a hand on his belly': { shL: turn(0, -70, 5), elL: turn(-95) }, 'reaching ahead': { shL: turn(-90) }, 'an arm straight up': { shL: turn(-175) },
    'arms out to the sides': { shL: turn(0, 0, 88), shR: turn(0, 0, -88) }, 'an arm back, running': { shR: turn(45), elR: turn(-90) },
    'a knee up': { hipL: turn(-100), knL: turn(110) }, 'sitting on his heels': { hipL: turn(-120, 0, 12), knL: turn(145), ftL: turn(-25), hipR: turn(-120, 0, -12), knR: turn(145), ftR: turn(-25) },
    'a leg back, running': { hipR: turn(20), knR: turn(95) }, 'toes pointed': { ftL: turn(50) }, 'bent forward, looking ahead': { spine: turn(50), neck: turn(-45) }
  };
  for (const [name, J] of Object.entries(natural)) assert.equal(said(J), 'natural', name);
});

test('an elbow pointing in at his body, or a knee pointing in or back, is past his limits when it\'s bent', () => {
  assert.match(said({ shL: turn(0, 100, 5), elL: turn(-90) }), /^Left arm twisted out \d+° too far$/);
  assert.match(said({ shR: turn(0, 170, -5), elR: turn(-90) }), /^Right arm twisted/);
  assert.match(said({ hipL: turn(0, -90, 3), knL: turn(90) }), /^Left knee turned in \d+° too far$/);
  assert.match(said({ hipR: turn(0, 90, -3), knR: turn(90) }), /^Right knee turned in \d+° too far$/);
  assert.match(said({ hipL: turn(0, 180, 3), knL: turn(90) }), /^Left knee turned/);
  assert.match(said({ knL: turn(-40) }), /^Left knee bends 35° too far$/, 'folded forward');
  assert.match(said({ elR: turn(30) }), /^Right elbow bends 25° too far$/, 'folded backward');
  assert.match(said({ shL: turn(120) }), /Left arm reaches \d+° too far/, 'up behind his back');
});

test('a limb held straight is let off some of the turn, as it hardly shows', () => {
  const by = (bend) => { const [w] = his({ shL: turn(0, 100, 5), elL: turn(-bend) }); return w ? w.by : 0; };
  assert.ok(by(90) > 30); assert.equal(by(5), 0);
  assert.ok(by(12) < by(90), 'less the straighter it is');
  // An arm up on a web, its elbow a little bent and in at his head, the forearm folding out: plain to see, and nobody's can
  for (const [S, k] of [['L', 1], ['R', -1]]) {
    const up = (roll) => said({ [`sh${S}`]: times(turn(0, 0, 178 * k), turn(0, roll * k)), [`el${S}`]: turn(-25) });
    assert.match(up(-90), /arm twisted/, 'folding out'); assert.equal(up(90), 'natural', 'folding in');
  }
});

test('both his sides have the same limits', () => {
  const mirror = ([x, y, z, w]) => [x, -y, -z, w];
  for (let i = 0; i < 400; i++) {
    const top = turn((i * 47) % 360 - 180, (i * 83) % 180 - 90, (i * 29) % 360 - 180), low = turn(-((i * 13) % 150)), knee = turn((i * 17) % 150);
    const a = limbPast('shoulder', limbOf('shoulder', top, low, 1)), b = limbPast('shoulder', limbOf('shoulder', mirror(top), mirror(low), -1));
    const c = limbPast('hip', limbOf('hip', top, knee, 1)), d = limbPast('hip', limbOf('hip', mirror(top), mirror(knee), -1));
    for (const k in a) { assert.ok(Math.abs(a[k] - b[k]) < 1e-6, `arm ${k}`); assert.ok(Math.abs(c[k] - d[k]) < 1e-6, `leg ${k}`); }
  }
});

test('the edge of a range is where it says: a degree inside is natural, a few past isn\'t', () => {
  for (const name of ['shoulder', 'hip']) {
    const L = JOINT_LIMITS[name];
    for (let hour = 0; hour < 12; hour += 0.5) {
      const at = clockOf(name, towards(name, hour, reachAt(L, hour)));
      assert.ok(Math.abs(at.far - reachAt(L, hour)) < 0.01);
      const d = towards(name, hour, reachAt(L, hour) - 1), [lo, hi] = turnAt(name, L, d), past = (t, bend = 90) => limbPast(name, { d, f: foldAt(name, d, t), bend, side: 0 });
      assert.ok(Math.abs(turnOf(name, d, foldAt(name, d, 33)) - 33) < 1e-6);
      assert.deepEqual([past(lo + 1).reach, past(lo + 1).turn, past(hi - 1).turn].map(Math.abs), [0, 0, 0]);
      assert.ok(Math.abs(past(lo - 5).turn + 5) < 1e-6 && Math.abs(past(hi + 5).turn - 5) < 1e-6);
    }
    for (const place in L.turn) assert.ok(L.turn[place][0] < 0 && L.turn[place][1] > 0 && LIMB_FRAMES[name].at[place], place);
  }
});

test('a limb that can point where it does is left to, and one that can\'t is stopped at the edge on that side', () => {
  const R = JOINT_LIMITS.shoulder.reach;
  for (let hour = 0; hour < 12; hour++) {
    const inside = towards('shoulder', hour, R[hour] - 1), out = keepReach('shoulder', towards('shoulder', hour, Math.min(178, R[hour] + 30)));
    assert.equal(keepReach('shoulder', inside), inside, `${hour} o'clock`);
    const at = clockOf('shoulder', out);
    assert.ok(Math.abs(at.far - R[hour]) < 0.01, `${hour} o'clock: ${at.far.toFixed(1)}, of ${R[hour]}`);
    assert.ok(Math.abs(Math.round((at.hour - hour) / 12) * 12 - (at.hour - hour)) < 0.01, `${hour} o'clock still, not ${at.hour.toFixed(2)}`);
    // (and that much further where it's let)
    if (R[hour] + 25 < 178) assert.ok(Math.abs(clockOf('shoulder', keepReach('shoulder', towards('shoulder', hour, R[hour] + 25), 20)).far - R[hour] - 20) < 0.01);
  }
  // How far it's turned, and past what it can be
  const d = towards('shoulder', 3, 20);
  for (let turned = 0; turned < 360; turned += 15) {
    const f = foldAt('shoulder', d, turned), [turn, most] = turnFrom('shoulder', d, f), past = turnPast('shoulder', d, f);
    assert.ok(Math.abs(turn) <= 180 && most > 0);
    assert.ok(Math.abs(Math.abs(past) - Math.max(0, Math.abs(turn) - most)) < 1e-9);
  }
});

test('his joints are read off the posed skeleton, his arms\' built-in slant undone', () => {
  const BONE = Object.fromEntries(['PELVIS', 'CHEST', 'HEAD', 'UPPER_ARM_L', 'FOREARM_L', 'UPPER_ARM_R', 'FOREARM_R', 'THIGH_L', 'SHIN_L', 'FOOT_L', 'TOE_L', 'THIGH_R', 'SHIN_R', 'FOOT_R', 'TOE_R'].map((k, i) => [k, i]));
  const pose = new Float32Array(15 * 8), SLANT = 0.14, put = (bone, q) => pose.set(q, BONE[bone] * 8), root = turn(20, 60, 0), chest = times(root, turn(15));
  put('PELVIS', root); put('CHEST', chest); put('HEAD', times(chest, turn(0, 30)));
  for (const [S, k] of [['L', 1], ['R', -1]]) {
    const unslant = spin('z', -k * SLANT / RAD), arm = times(chest, turn(-40, 20 * k, 30 * k)), thigh = times(root, turn(-30, 0, 5 * k)), shin = times(thigh, turn(50));
    put(`UPPER_ARM_${S}`, times(arm, unslant)); put(`FOREARM_${S}`, times(times(arm, turn(-70)), unslant)); put(`THIGH_${S}`, thigh); put(`SHIN_${S}`, shin); put(`FOOT_${S}`, times(shin, turn(-10)));
  }
  const J = jointsOf(pose, BONE, SLANT), same = (a, b, what) => assert.ok(Math.abs(Math.abs(a.reduce((s, v, i) => s + v * b[i], 0)) - 1) < 1e-6, what);
  same(J.spine, turn(15), 'back'); same(J.neck, turn(0, 30), 'neck'); same(J.shL, turn(-40, 20, 30), 'left shoulder'); same(J.shR, turn(-40, -20, -30), 'right shoulder');
  same(J.elR, turn(-70), 'elbow'); same(J.hipL, turn(-30, 0, 5), 'hip'); same(J.knR, turn(50), 'knee'); same(J.ftL, turn(-10), 'ankle');
});

test('saved limits go over his own, and anything in them that isn\'t a number is left out', () => {
  const mine = JSON.parse(JSON.stringify(JOINT_LIMITS));
  mergeLimits(mine, { shoulder: { reach: [90, null, 'x'], turn: { down: [-60, 40], sideways: [1, 2] } }, elbow: { bend: [-2] }, tail: { bend: 3 } });
  assert.deepEqual([mine.shoulder.reach.slice(0, 3), mine.shoulder.turn.down, mine.elbow.bend, mine.tail, mine.shoulder.turn.sideways], [[90, 115, 105], [-60, 40], [-2, 150], undefined, undefined]);
  assert.deepEqual(mine.hip, JSON.parse(JSON.stringify(JOINT_LIMITS.hip)));
});
