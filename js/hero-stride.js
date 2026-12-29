// Spider-Man's stride on foot: where each foot is, all the way round a stride, at any pace; and what his hips do over it.
//
// It starts from the floor. A foot that's down stays where it is, so seen from him it goes back exactly as fast as he goes
// forward; everything else follows from that: how long it can stay down (his leg only reaches so far), so how much of a
// stride he's off the ground between steps, so whether he's walking (one foot always down) or running; and his knees and
// thighs from where the foot has to be (reach). His hips come down onto a leg and are pushed up off it, highest in the
// middle of a flight and lowest in the middle of a step running, and the other way round walking, vaulting over a
// straight leg. The timing's from the artist's walk, jog and sprint (Quaternius's animation library, CC0); the shape of
// the swinging leg from the numbers of his run (HERO_MOVES.gait).
//
// Lengths in metres, angles in radians; z ahead of his hips, y above the floor. A stride goes from 0 (this foot comes down)
// to 1 (it comes down again); its pitch is how far its toes point down.

const THIGH = 0.42, SHIN = 0.42;     // (his legs, see createPersonRig's bind pose)
const LEG = (THIGH + SHIN) * 0.995;
const BENT = 0.765;                  // (and as long as one gets that's swinging)
const ANKLE = 0.08;                  // the ankle over the sole, how far behind it the heel is, and the ball of the foot ahead
const HEEL = 0.07, BALL = 0.135;
const FOOT = { long: 1 };             // (his foot's length, as a share of the one those are for)
const TOUCH = 3.35;                  // where in his cycle (ent.runPhase) the left foot comes down
const TAU = Math.PI * 2;

const mix = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

// How fast his legs go round (rad/s, two steps to a turn) at `speed`: in no hurry at any pace: under two steps a second
// walking, a little over two and a half jogging, three at a full run. A fast runner doesn't get there on quicker legs but on longer strides
// (`G`, HERO_MOVES.gait: a longer walking stride takes slower steps)
function cadence(speed, G) {
  const legs = (4.1 + 3.45 * (1 - Math.exp(-speed / 3)) + 0.145 * speed) * (1 + 0.07 * smooth((speed - 2) / 1.5) * (1 - smooth((speed - 7) / 5)));
  return G ? legs * mix(Math.sqrt(0.3142 / G.walkStride), 1, smooth((speed - 2) / 5)) : legs;
}

// How much of a run his gait is at `speed` (0 a walk, 1 a run). A person walks or runs, there's nothing much between: past
// two metres a second it's a run, from his feet to his elbows
const runShare = (speed) => smooth((speed - 1.8) / 0.9);

// The stride at `speed`: how far he goes in one, how much of it a foot is down and how far he goes over it meanwhile, and
// how much of a run it is (`run`), and how near that run is to a sprint (`fast`; 0: a jog). `quick`: his legs going round that
// much quicker, on shorter strides
function strideFor(speed, G, quick = 1, run = runShare(speed)) {
  const far = Math.max(1e-4, speed * TAU / cadence(speed, G) / quick);
  const fast = smooth((speed - 7) / 4.5);
  const longest = mix(0.84, mix(0.7, mix(0.84, 0.92, smooth((speed - 5) / 10)), fast), run);
  // (walking, a foot is down for six tenths of a stride, until his leg can't reach that far)
  const full = 0.6 * far, down = full * longest / Math.pow(full ** 6 + longest ** 6, 1 / 6);
  return { speed, far, run, fast, rolls: Math.min(1, down / 0.6), down: down / far, over: down, ahead: down * mix(0.4, mix(0.3, 0.325, fast), run) };
}

// Which part of his stride this foot (0 the left, 1 the right) is in
function strideAt(phase, foot) {
  const u = (phase - TOUCH) / TAU + foot * 0.5;
  return u - Math.floor(u);
}
// (and the phase that puts the left foot, or the right, there)
function phaseAt(u, foot) {
  return TOUCH + (u - foot * 0.5) * TAU;
}

// The ankle over a foot that's down, pitched by `pitch`: it rolls over its heel with its toes up, and over the ball of the
// foot with its heel up. `z` is from where it is with the foot flat
function rolled(pitch, out) {
  const s = Math.sin(pitch), c = Math.cos(pitch), pivot = (pitch > 0 ? -BALL : HEEL) * FOOT.long;
  out.z = pivot * c + ANKLE * s - pivot;
  out.y = ANKLE * c - pivot * s;
  return out;
}

// How far its toes point down while it's down: walking he comes down on his heel and rolls over it, running nearly flat;
// then the heel comes up and he pushes off his toes
function stancePitch(S, s) {
  const down = mix(-0.36, mix(-0.16, 0.02, S.fast), S.run) * (1 - smooth(s / 0.22));
  const off = s > 0.42 ? (s - 0.42) / 0.58 : 0;
  return (down + mix(0.95, mix(0.86, 1.1, S.fast), S.run) * off * off * (2 - off)) * S.rolls;
}

// A leg straight from the angles of his run (hip forward, knee, how far the foot points on from the shin), for the shape of
// its swing: where that has the ankle under his hip
function swungLeg(G, S, a, out) {
  const stride = (0.8 + 0.2 * Math.min(1, S.speed / 13) + 0.12 * smooth((S.speed - 12) / 7)) * 0.93;
  const lift = Math.max(0, Math.cos(Math.max(-Math.PI / 2, Math.min(Math.PI / 2, (a - 0.35) * Math.PI / 3.7))));
  // Jogging, it only swings through: the thigh trails a moment, comes forward no higher than it lands and waits there, and
  // the knee folds as it passes under him and has let the foot down again before it lands (no reaching out and pulling back,
  // as running). `s`: how far through the swing
  const s = (a - OFF) / (ON - OFF), fold = Math.cos(Math.PI / 2 * Math.max(-1, Math.min(1, (s - 0.55) / 0.44))) ** 2;
  const thigh = mix(mix(-0.34, 0.58, smooth((s - 0.2) / 0.5)), (G.runReach + G.runStride * Math.sin(a)) * stride, S.fast);
  const knee = mix(0.48 + 1.02 * fold, 0.3 + G.runKnee * 0.95 * Math.pow(lift, 0.9), S.fast);
  out.z = THIGH * Math.sin(thigh) + SHIN * Math.sin(thigh - knee);
  out.y = -THIGH * Math.cos(thigh) - SHIN * Math.cos(thigh - knee);
  out.pitch = knee - thigh + mix(mix(0.28, -0.3, smooth((s - 0.2) / 0.55)), 0.5 * lift, S.fast);
  return out;
}
const OFF = Math.PI + 0.68 - TAU, ON = Math.PI - 0.17; // (his run's angles as a foot leaves the floor, and as it's down again)

// His hips over the floor (the joints of his legs), and how far he sways over the foot that's down (to his left)
function hipsAt(S, G, phase) {
  const u = strideAt(phase, 0) % 0.5, D = S.down;
  // Running: down onto the leg and up off it, then through the air, all in one unbroken curve
  let run = 0;
  if (D < 0.5) {
    // (a jog's the springiest: he sinks into each step and is pushed well up off it, a sprint skims along)
    const size = mix(0.045, 0.2, G.runBounce) * mix(1.7, 1, S.fast), air = 0.5 - D, k = size / (D / Math.PI + air / 4);
    // (he gives quicker than he's pushed up again: lowest before the middle of the step)
    const w = u / D, sunk = w + 0.12 * (1 - S.fast) * Math.sin(Math.PI * Math.min(1, w)) ** 2;
    run = u < D ? -k * D / Math.PI * Math.sin(Math.PI * sunk) : k * (u - D) * (0.5 - u) / air;
    run -= k * (air * air / 6 - 2 * D * D / Math.PI / Math.PI) / 0.5; // (about its own middle)
    run *= smooth(air / 0.05); // (and none of it while a foot's always down)
  }
  // Walking: up over the leg he stands on, lowest as he changes feet
  const walk = -mix(0.008, 0.042, G.walkBounce) * Math.cos(TAU * 2 * (u - (D - 0.5) / 2)) * smooth(S.speed / 1.4);
  return mix(0.912 - 0.024 * smooth(S.speed / 1.2), mix(0.855, 0.847, S.fast), S.run) + mix(walk, run, S.run);
}

const _roll = { z: 0, y: 0 }, _on = { z: 0, y: 0, pitch: 0 }, _off = { z: 0, y: 0, pitch: 0 }, _a = { z: 0, y: 0, pitch: 0 }, _b = { z: 0, y: 0, pitch: 0 };
// The foot at `u` of its stride: the ankle (z, y), the foot's pitch and the toes' (flat on the floor as he pushes off
// them), whether it's `down`, and then where it is with the foot flat (`flat`, z)
function footAt(S, G, u, hips, out) {
  out.down = u < S.down;
  if (out.down) {
    const s = u / S.down;
    out.pitch = stancePitch(S, s);
    rolled(out.pitch, _roll);
    out.flat = S.ahead - S.over * s;
    out.z = out.flat + _roll.z; out.y = _roll.y;
    out.toes = Math.min(0, out.pitch);
    return out;
  }
  const s = (u - S.down) / (1 - S.down);
  _off.pitch = stancePitch(S, 1); rolled(_off.pitch, _roll); _off.z = S.ahead - S.over + _roll.z; _off.y = _roll.y;
  _on.pitch = stancePitch(S, 0); rolled(_on.pitch, _roll); _on.z = S.ahead + _roll.z; _on.y = _roll.y;
  // Walking: through low under him, just clear of the floor
  const s2 = s * s, s3 = s2 * s, h = Math.min(1, S.over / 0.8);
  const wz = _off.z * (2 * s3 - 3 * s2 + 1) + _on.z * (3 * s2 - 2 * s3) - (s3 - 2 * s2 + s) * 0.3 * h - (s3 - s2) * 0.25 * h;
  const wy = mix(_off.y, _on.y, smooth(s * 1.25)) + (0.12 * G.walkKnee / 0.4189) * h * 6.75 * s * (1 - s) ** 2;
  const wp = mix(mix(_off.pitch, 0.12 * h, smooth(s / 0.6)), _on.pitch, smooth((s - 0.45) / 0.5));
  // Running: as his run swings it, from where it left the floor to where it comes down
  swungLeg(G, S, mix(OFF, ON, s), out);
  swungLeg(G, S, OFF, _a); swungLeg(G, S, ON, _b);
  const e = (1 - smooth(s / 0.55)), f = smooth((s - 0.45) / 0.55);
  // (jogging the foot goes on back a moment as it's left behind, on from how it went back over the floor)
  const rz = out.z + (_off.z - _a.z) * e + (_on.z - _b.z) * f - 0.9 * (1 - S.fast) * s * Math.max(0, 1 - s / 0.35) ** 2;
  // (jogging his foot goes low over the floor, so it's picked up a little until it comes down to land; the quicker he goes
  // the further it goes over it, so the more)
  const quicker = 0.04 * smooth((S.speed - 3.5) / 3.5);
  const ry = out.y + hips + (0.035 * smooth(s / 0.7) * smooth((1 - s) / 0.25) + quicker * smooth(s / 0.2) * smooth((1 - s) / 0.15)) * (1 - S.fast) + (_off.y - hips - _a.y) * e + (_on.y - hips - _b.y) * f;
  const rp = out.pitch + (_off.pitch - _a.pitch) * e + (_on.pitch - _b.pitch) * f;
  out.z = mix(wz, rz, S.run); out.y = mix(wy, ry, S.run); out.pitch = mix(wp, rp, S.run);
  out.toes = out.pitch - _off.pitch * (1 - smooth(s / 0.35));
  // (never swung out quite straight: the knee's still a little bent as the foot reaches for the floor)
  const y = out.y - hips, d = Math.hypot(out.z, y);
  if (d > BENT) {
    const k = mix(1, (BENT + 0.05 * Math.tanh((d - BENT) / 0.05)) / d, smooth(Math.min(s, 1 - s) / 0.12) * S.run);
    out.z *= k; out.y = hips + y * k;
  }
  out.flat = out.z;
  return out;
}

// The leg that has its ankle there: how far forward the thigh is, and how bent the knee
function reach(z, y, out) {
  const d = Math.max(0.12, Math.min(LEG, Math.hypot(z, y)));
  out.knee = Math.PI - Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN))));
  out.thigh = Math.atan2(z, -y) + Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d))));
  return out;
}

// How his arms and his chest go with it: a turn of this is a stride, a quarter of the way round when the left leg's furthest
// forward (walking or jogging that's as its foot comes down; running, well before)
function armsAt(S, phase) {
  return (strideAt(phase, 0) - mix(0.95, S.down + (1 - S.down) * 0.742, S.run * S.fast)) * TAU + Math.PI / 2;
}

export { FOOT, BALL, cadence, runShare, strideFor, strideAt, phaseAt, footAt, hipsAt, reach, rolled, armsAt };
