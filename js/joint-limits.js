// js/joint-limits.js
// How far each of his joints goes: what's inside is a pose a body can make, what's outside isn't. Set in joint-limits-editor.html.
//
// A knee and an elbow are hinges: they fold one way, and how far is one number. Which way they fold is up to the joint above. An
// elbow that points in at his ribs, or a knee that points back, is a shoulder or a hip turned too far about the limb's own length. So a
// shoulder and a hip have two limits each: where the limb can point (its reach, a patch on the ball round the joint), and how
// far it can be turned about itself while it points there (its turn, which isn't the same all over: an arm out to the side can have
// its forearm straight up, one held overhead can't have it forward).
//
// All in degrees and for his left side, the right its mirror image: x out to his left, y up, z ahead, as his chest is for an arm
// and his hips for a leg. A limb's `d` is the way it points, from the joint to the elbow or the knee; its `f` is square to that: the way
// the forearm folds, or the way the kneecap faces.
const RAD = Math.PI / 180;
const JOINT_LIMITS = {
  // `reach`: how far round from the middle of its reach the limb can go, for each of twelve ways, like the hours of a clock seen from
  // inside him: up first, then up and out, straight out at three, round to in and up. `turn`: how far it can be turned about its own length, [in, out],
  // with the limb pointing...
  shoulder: {
    reach: [115, 115, 105, 105, 115, 125, 105, 75, 75, 85, 90, 105],
    turn: {
      down: [-95, 55],     // from his forearm folding straight ahead: across his belly .. out to his side
      forward: [-125, 30], // from straight up: folded across him, hanging a little .. up and out
      out: [-70, 105],     // from straight ahead: hanging down .. up and back, a thrower's
      up: [-45, 75],       // from over his head: over his brow .. down behind his neck
      back: [-115, 55],    // from hanging down: a hand up behind his back .. out to his side
      across: [-120, 20]   // from straight up: hugging himself .. up and a little out
    },
    straight: 90 // (and this much further with the elbow straight, when how it's turned hardly shows)
  },
  elbow: { bend: [-5, 150], side: 10 },
  hip: {
    reach: [110, 105, 85, 90, 110, 125, 115, 90, 65, 60, 65, 80],
    turn: {
      down: [-35, 60],     // from his kneecap straight ahead: pigeon-toed .. turned out, a dancer's
      forward: [-40, 65],  // from straight up: his foot swung out .. his foot swung in under him, cross-legged
      out: [-100, 65],     // from straight up: his foot behind him, a hurdler's .. in front of him, cross-legged
      back: [-30, 55],     // from his kneecap down
      across: [-40, 45]    // from straight up
    },
    straight: 30
  },
  knee: { bend: [-5, 155], side: 8 },
  ankle: { bend: [-45, 60] },              // pulled up .. toes pointed
  spine: { bend: [-35, 75], side: 35, turn: 50 }, // arched .. bent forward; to either side; twisted either way
  neck: { bend: [-65, 50], side: 45, turn: 80 }   // looking up .. chin down
};
const LIMB_FRAMES = {
  // The middle of the reach (as far as can be from anywhere he can't get to), and the way the forearm folds (the kneecap faces)
  // there. `at`: the places the turn is set for: the way the limb points, and what its turn there is counted from
  shoulder: { middle: [0.5, -0.25, 0.83], fold: [-0.35, 0.8, 0.3], at: {
    down: [[0, -1, 0], [0, 0, 1]], forward: [[0, 0, 1], [0, 1, 0]], out: [[1, 0, 0], [0, 0, 1]],
    up: [[0, 1, 0], [-1, 0, 0]], back: [[0.1, -0.6, -0.8], [0, -1, 0]], across: [[-0.65, 0, 0.76], [0, 1, 0]]
  } },
  hip: { middle: [0.35, -0.15, 0.92], fold: [0.12, 0.95, 0.1], at: {
    down: [[0, -1, 0], [0, 0, 1]], forward: [[0, 0, 1], [0, 1, 0]], out: [[1, 0, 0], [0, 1, 0]],
    back: [[0, -0.7, -0.7], [0, 0, 1]], across: [[-0.5, -0.5, 0.7], [0, 1, 0]]
  } }
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scaled = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const plus = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const unit = (a) => scaled(a, 1 / (Math.hypot(...a) || 1));
const square = (a, to) => unit(plus(a, to, -dot(a, to))); // (what of `a` is square to `to`)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
for (const F of Object.values(LIMB_FRAMES)) {
  F.middle = unit(F.middle); F.fold = square(F.fold, F.middle);
  F.twelve = square([0, 1, 0], F.middle); F.three = cross(F.twelve, F.middle);
  if (F.three[0] < 0) F.three = scaled(F.three, -1);
}
// `v` carried along as `a` is swung straight round to `b`
function swung(v, a, b) {
  const c = dot(a, b), axis = cross(a, b), k = 1 / Math.max(1e-6, 1 + c);
  return plus(plus(scaled(v, c), cross(axis, v)), axis, dot(axis, v) * k);
}
// Where a limb points as its reach has it: how far from the middle, and which way round the clock (0..12)
function clockOf(name, d) {
  const F = LIMB_FRAMES[name], hour = Math.atan2(dot(d, F.three), dot(d, F.twelve)) / (Math.PI / 6);
  return { far: Math.acos(clamp(dot(d, F.middle), -1, 1)) / RAD, hour: (hour + 12) % 12 };
}
function towards(name, hour, far) {
  const F = LIMB_FRAMES[name], a = hour * Math.PI / 6, r = far * RAD;
  const out = plus(scaled(F.twelve, Math.cos(a)), F.three, Math.sin(a));
  return plus(scaled(F.middle, Math.cos(r)), out, Math.sin(r));
}
// How far it can go that way: a smooth curve through the twelve
function reachAt(limits, hour) {
  const R = limits.reach, i = Math.floor(hour), t = hour - i, [a, b, c, e] = [-1, 0, 1, 2].map((k) => R[(i + k + 24) % 12]);
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - e + t * (3 * (b - c) + e - a)));
}
// The way it points if it can (or is no more than `over` degrees past that), or else the way it goes as far as it does on that side
function keepReach(name, d, over = 0, L = JOINT_LIMITS) {
  const { far, hour } = clockOf(name, d), most = reachAt(L[name], hour) + over;
  return far <= most ? d : towards(name, hour, most);
}
// The way the elbow (the kneecap) usually is with the limb pointing there, and how far that can be turned, [in, out]
const usualFold = (name, d) => square(swung(LIMB_FRAMES[name].fold, LIMB_FRAMES[name].middle, d), d);
function turnAt(name, limits, d) {
  const at = LIMB_FRAMES[name].at;
  let all = 0, lo = 0, hi = 0;
  for (const k in at) {
    const apart = Math.acos(clamp(dot(d, at[k].d), -1, 1)), w = 1 / Math.max(1e-6, apart ** 3);
    all += w; lo += (at[k].zero + limits.turn[k][0]) * w; hi += (at[k].zero + limits.turn[k][1]) * w;
  }
  return [lo / all, hi / all];
}
// ...and that way turned by as much as this
function foldAt(name, d, turn) {
  const usual = usualFold(name, d), a = -turn * RAD;
  return plus(scaled(usual, Math.cos(a)), cross(d, usual), Math.sin(a));
}
// How far it is turned from its usual way: out is more, in is less
function turnOf(name, d, f) {
  const usual = usualFold(name, d);
  return -Math.atan2(dot(cross(usual, f), d), dot(usual, f)) / RAD;
}
// (counted from what's plain to see: an arm hanging, from its forearm straight ahead)
for (const [name, F] of Object.entries(LIMB_FRAMES)) for (const k in F.at) {
  const d = unit(F.at[k][0]);
  F.at[k] = { d, from: square(F.at[k][1], d) };
  F.at[k].zero = turnOf(name, d, F.at[k].from);
}
const beyond = (v, [lo, hi]) => Math.max(0, lo - v, v - hi);


// ---- How he is, against all that ---------------------------------------------------------------------------------------------------
const turned = ([x, y, z, w], [a, b, c]) => {
  const t = [2 * (y * c - z * b), 2 * (z * a - x * c), 2 * (x * b - y * a)];
  return [a + w * t[0] + y * t[2] - z * t[1], b + w * t[1] + z * t[0] - x * t[2], c + w * t[2] + x * t[1] - y * t[0]];
};
// How a limb is: `top` its shoulder's or hip's turn from his chest or hips, `low` its elbow's or knee's from there (as [x, y, z, w]),
// `side` 1 his left, -1 his right. All of it as if it were his left
function limbOf(name, top, low, side) {
  const own = (v) => [v[0] * side, v[1], v[2]], d = own(turned(top, [0, -1, 0])), f = own(turned(top, [0, 0, 1])), end = own(turned(low, [0, -1, 0]));
  return { d, f, bend: Math.atan2(name === 'shoulder' ? end[2] : -end[2], -end[1]) / RAD, side: Math.asin(clamp(end[0], -1, 1)) / RAD };
}
// How bent a hinge is before the way it's turned shows: hardly, held straight, but from a bend of twenty degrees it's plain to see
const shows = (bend) => smooth(4, 18, bend);
// Everything about a limb that's past what it can do, and by how many degrees: { reach, turn, bend, side } (0: within it)
function limbPast(name, limb, L = JOINT_LIMITS) {
  const own = L[name], hinge = L[name === 'shoulder' ? 'elbow' : 'knee'], { far, hour } = clockOf(name, limb.d);
  const turn = turnOf(name, limb.d, limb.f), range = turnAt(name, own, limb.d), middle = (range[0] + range[1]) / 2;
  const off = turn - middle - Math.round((turn - middle) / 360) * 360, half = (range[1] - range[0]) / 2;
  return {
    reach: Math.max(0, far - reachAt(own, hour)),
    turn: Math.max(0, Math.abs(off) - half - own.straight * (1 - shows(limb.bend))) * Math.sign(off),
    bend: beyond(limb.bend, hinge.bend), side: Math.max(0, Math.abs(limb.side) - hinge.side)
  };
}
// The back's or the neck's turn as the game has it: bent forward, turned to his left, tipped to his right (degrees)
function trunkOf([x, y, z, w]) {
  const m = 2 * (x * z + y * w);
  return { bend: Math.atan2(-2 * (y * z - x * w), 1 - 2 * (x * x + y * y)) / RAD, turn: Math.asin(clamp(m, -1, 1)) / RAD, side: Math.atan2(-2 * (x * y - z * w), 1 - 2 * (y * y + z * z)) / RAD };
}
function trunkPast(name, q, L = JOINT_LIMITS) {
  const t = trunkOf(q), own = L[name];
  return { bend: beyond(t.bend, own.bend), side: Math.max(0, Math.abs(t.side) - own.side), turn: Math.max(0, Math.abs(t.turn) - own.turn) };
}

// How far (degrees, signed: + out, - in) a limb is turned from the middle of what it can be, pointing along `d` with its forearm folding
// along `f` (both as if it were his left), and how far either way it can: [turn, most]
function turnFrom(name, d, f, L = JOINT_LIMITS) {
  const [lo, hi] = turnAt(name, L[name], d), turn = turnOf(name, d, f) - (lo + hi) / 2;
  return [turn - Math.round(turn / 360) * 360, (hi - lo) / 2];
}
// ...and how far past that it is, however little that shows
function turnPast(name, d, f, L = JOINT_LIMITS, spare = 0) {
  const [turn, most] = turnFrom(name, d, f, L);
  return Math.max(0, Math.abs(turn) - most + spare) * Math.sign(turn);
}

// The whole of him, from a posed rig (`pose`: eight numbers a bone, its turn first; `BONE` which is which; an arm's bones are drawn
// `abduction` away from hanging straight down): what each joint is turned from the one above it
const times = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const back = ([x, y, z, w]) => [-x, -y, -z, w];
function jointsOf(pose, BONE, abduction) {
  const q = (bone) => Array.from(pose.subarray(BONE[bone] * 8, BONE[bone] * 8 + 4)), from = (a, b) => times(back(a), b);
  const pelvis = q('PELVIS'), chest = q('CHEST'), out = { spine: from(pelvis, chest), neck: from(chest, q('HEAD')) };
  for (const S of ['L', 'R']) {
    const a = abduction / 2 * (S === 'L' ? 1 : -1), hang = [0, 0, Math.sin(a), Math.cos(a)], arm = times(q(`UPPER_ARM_${S}`), hang), thigh = q(`THIGH_${S}`), shin = q(`SHIN_${S}`);
    out[`sh${S}`] = from(chest, arm); out[`el${S}`] = from(arm, times(q(`FOREARM_${S}`), hang));
    out[`hip${S}`] = from(pelvis, thigh); out[`kn${S}`] = from(thigh, shin); out[`ft${S}`] = from(shin, q(`FOOT_${S}`));
  }
  return out;
}
// Everything about him that's past his limits by more than `least` degrees, the worst first: { joint, side ('L', 'R' or ''), what, by }
function pastOf(J, L = JOINT_LIMITS, least = 5) {
  const out = [], add = (joint, side, past, names) => { for (const k in past) if (Math.abs(past[k]) > least) out.push({ joint: names && names[k] || joint, side, what: k === 'turn' && past[k] < 0 ? 'in' : k, by: Math.abs(past[k]) }); };
  for (const S of ['L', 'R']) {
    const side = S === 'L' ? 1 : -1, foot = turned(J[`ft${S}`], [0, 0, 1]);
    add('shoulder', S, limbPast('shoulder', limbOf('shoulder', J[`sh${S}`], J[`el${S}`], side), L), { bend: 'elbow', side: 'elbow' });
    add('hip', S, limbPast('hip', limbOf('hip', J[`hip${S}`], J[`kn${S}`], side), L), { bend: 'knee', side: 'knee' });
    add('ankle', S, { bend: beyond(Math.atan2(-foot[1], foot[2]) / RAD, L.ankle.bend) });
  }
  add('spine', '', trunkPast('spine', J.spine, L)); add('neck', '', trunkPast('neck', J.neck, L));
  return out.sort((a, b) => b.by - a.by);
}
// ...in words
const WORDS = {
  shoulder: { reach: 'arm reaches', turn: 'arm twisted out', in: 'arm twisted in' }, elbow: { bend: 'elbow bends', side: 'elbow bends sideways' },
  hip: { reach: 'thigh reaches', turn: 'knee turned out', in: 'knee turned in' }, knee: { bend: 'knee bends', side: 'knee bends sideways' },
  ankle: { bend: 'ankle bends' }, spine: { bend: 'back bends', side: 'back leans over', turn: 'back twists', in: 'back twists' }, neck: { bend: 'head tips', side: 'head tilts', turn: 'head turns', in: 'head turns' }
};
function sayPast({ joint, side, what, by }) {
  const text = `${side ? side === 'L' ? 'left ' : 'right ' : ''}${WORDS[joint][what]} ${Math.round(by)}° too far`;
  return text[0].toUpperCase() + text.slice(1);
}
// Another set of them (as the editor saved it), number by number: anything there that isn't one is left as it was
function mergeLimits(into, from) {
  for (const k in into) {
    if (typeof into[k] === 'number') { if (from && Number.isFinite(from[k])) into[k] = from[k]; } else if (from && from[k]) mergeLimits(into[k], from[k]);
  }
  return into;
}

export {
  JOINT_LIMITS, LIMB_FRAMES, RAD, beyond, clamp, clockOf, cross, dot, foldAt, jointsOf, limbOf, limbPast, mergeLimits, pastOf, plus, reachAt, sayPast, scaled, shows, smooth, square,
  swung, towards, trunkOf, trunkPast, turnAt, turnOf, turnFrom, turnPast, turned, unit, usualFold, keepReach
};
