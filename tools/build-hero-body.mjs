// Sculpts Spider-Man's body and writes it to js/hero-mesh.js: node tools/build-hero-body.mjs
// (needs meshoptimizer: `npm i --no-save meshoptimizer`, or MESHOPT=<path to its index.js>)
//
// One skin, with nothing for a joint to come apart at. His muscles, bones & fingers are simple shapes in the measures of
// HERO_BODY (js/pedestrians.js: the ones shaped in the body editor), melted together into one solid; its surface is
// meshed, thinned to where he's curved, and every point of it told which bones it goes with (so gradually, all along the
// skin, that he bends in curves). He's sculpted with his arms out and his feet apart (POSE), halfway through what his
// shoulders & hips do: hanging, his arms would be stuck to his sides, and raised, stretched thin.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const { MeshoptSimplifier } = await import(process.env.MESHOPT || 'meshoptimizer');
await MeshoptSimplifier.ready;
const { stretchPoints } = await import('../js/hero-shape.js');
const source = readFileSync(join(HERE, '../js/pedestrians.js'), 'utf8');
const BODY = new Function(`return ${source.match(/const HERO_BODY = (\{[\s\S]*?\n\});/)[1]}`)();

const POSE = { arm: 1.0, leg: 0.16 }; // rad out from hanging straight down (as poseFK's shoulders & hips take them)
const CELL = +(process.env.CELL || 0.004); // m (0.007 for a quick look)
const TRIANGLES = +(process.env.TRIANGLES || 9000);
const REST_ARM = 0.14, UPPER = 0.3, ELBOW = UPPER, WRIST = 0.545, HIP = [0.09, 0.92, 0], KNEE = 0.5, ANKLE = 0.08;
const SHOULDER = [0.15, 1.43, -0.015];

// His build: how much wider and deeper (front to back) each part of him is than it's sculpted below: an athlete, not a
// bodybuilder. His shoulders taper to his waist, his hips are narrow, his limbs taper to the joints. (See stretchPoints
// in js/hero-shape.js; out at BODY.armRoot are his shoulder joints)
const BUILD = {
  trunk: [[0.9, 0.9, 0.9], [1.0, 0.86, 0.88], [1.1, 0.84, 0.87], [1.2, 0.86, 0.92], [1.31, 0.89, 0.96], [1.43, 0.94, 0.96], [1.505, 0.82, 0.88]],
  arm: [[0.06, 0.93, 0.92], [0.16, 0.87, 0.92], [0.24, 0.85, 0.9], [0.3, 0.84, 0.88], [0.36, 0.87, 0.87], [0.45, 0.83, 0.84], [0.53, 0.82, 0.84]],
  leg: [[0.06, 1.02, 0.93], [0.14, 0.98, 0.92], [0.24, 0.9, 0.9], [0.34, 0.86, 0.87], [0.42, 0.85, 0.92], [0.5, 0.93, 0.97], [0.57, 0.93, 0.97], [0.67, 0.86, 0.91], [0.78, 0.8, 0.85]],
  shoulderOut: BODY.armRoot - SHOULDER[0], neckHeight: 0.006, traps: 0, pecs: 0, buttocks: 0,
  headWidth: 0.97, headHeight: 1, headDepth: 1, hand: 0.97, footWidth: 0.95, footLength: 1
};

// ---- Bones, as js/pedestrians.js numbers them (PERSON_BONES and HERO_BONES) -----------------------------------------
const B = { PELVIS: 0, CHEST: 1, HEAD: 2, ARM: [3, 5], FORE: [4, 6], THIGH: [7, 11], SHIN: [8, 12], FOOT: [9, 13], TOE: [10, 14],
  SHOULDER: [15, 16], WAIST: 17, ELBOW: [18, 19], KNEE: [20, 21], HIP: [22, 23], NECK: 24, HAND: [25, 26], FINGERS: [27, 37] };
const BONES = 47;
const PART = { BODY: 0, LEG: 1, SHOE: 2, ARM: 3, HAND: 4, HEAD: 5 };

// ---- Shapes ----------------------------------------------------------------------------------------------------------
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
// An ellipsoid (about its middle, turned by `tilt` about the z axis and `lean` about x)
const blob = (c, r, tilt = 0, lean = 0) => {
  const [ct, st, cl, sl] = [Math.cos(tilt), Math.sin(tilt), Math.cos(lean), Math.sin(lean)];
  return (x, y, z) => {
    x -= c[0]; y -= c[1]; z -= c[2];
    const x1 = ct * x + st * y, y1 = -st * x + ct * y;
    const y2 = cl * y1 + sl * z, z2 = -sl * y1 + cl * z;
    const k0 = Math.hypot(x1 / r[0], y2 / r[1], z2 / r[2]);
    const k1 = Math.hypot(x1 / (r[0] * r[0]), y2 / (r[1] * r[1]), z2 / (r[2] * r[2]));
    return k1 < 1e-6 ? -Math.min(...r) : k0 * (k0 - 1) / k1;
  };
};
// A limb's length: a cone with rounded ends, `flat` times as deep (z) as wide
const cone = (a, b, ra, rb, flat = 1) => {
  const d = [b[0] - a[0], b[1] - a[1], (b[2] - a[2]) / flat], L = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  return (x, y, z) => {
    const p = [x - a[0], y - a[1], (z - a[2]) / flat];
    const t = clamp((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / L, 0, 1);
    return (Math.hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - ra - (rb - ra) * t) * Math.min(1, flat);
  };
};
// Rings of HERO_BODY ([height, half width, front depth, back depth, offset]), as a solid, its top and bottom rounded off
const rings = (rows, power, top, bottom) => {
  const R = [...rows].sort((a, b) => a[0] - b[0]);
  const at = (y, k) => {
    let i = 0;
    while (i < R.length - 2 && y > R[i + 1][0]) i++;
    const [p, q] = [R[i], R[i + 1]], s = clamp((y - p[0]) / (q[0] - p[0]), 0, 1), h = q[0] - p[0];
    const slope = (j) => (j <= 0 || j >= R.length - 1 ? 0 : (R[j + 1][k] - R[j - 1][k]) / (R[j + 1][0] - R[j - 1][0]));
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * p[k] + (s3 - 2 * s2 + s) * h * slope(i) + (3 * s2 - 2 * s3) * q[k] + (s3 - s2) * h * slope(i + 1);
  };
  const f = (x, y, z) => {
    const w = Math.max(at(y, 1), 0.004), c = at(y, 4), dz = z - c, d = Math.max(at(y, dz > 0 ? 2 : 3), 0.004);
    return (Math.abs(x / w) ** power + Math.abs(dz / d) ** power) ** (1 / power) - 1;
  };
  const e = 0.002, [lo, hi] = [R[0][0], R[R.length - 1][0]];
  return (x, y, z) => {
    const yc = clamp(y, lo, hi), v = f(x, yc, z);
    const g = Math.hypot(f(x + e, yc, z) - v, f(x, yc + (yc + e > hi ? -e : e), z) - v, f(x, yc, z + e) - v) / e;
    return smax(smax(Math.max(v / Math.max(g, 8), -0.05), y - hi, top), lo - y, bottom);
  };
};
// Several, melted together: [shape, how softly]...
const melt = (first, ...rest) => (x, y, z) => {
  let d = first(x, y, z);
  for (const [f, k] of rest) d = smin(d, f(x, y, z), k);
  return d;
};
const both = (f) => (x, y, z) => f(Math.abs(x), y, z);

// ---- Him, his left side (his right's its mirror image), standing with his arms hanging (as the bones' rest pose) ------
const T = 0.022;
const torso = both(melt(rings(BODY.torso.filter((r) => r[0] > 0.9 && r[0] < 1.45).map((r) => [r[0], r[1] * (0.97 - 0.07 * Math.exp(-(((r[0] - 1.12) / 0.075) ** 2)) - 0.13 * ease(1.04, 0.94, r[0])), r[2] * 0.91 * (1 - 0.3 * ease(1.33, 1.45, r[0])), r[3] * (0.93 - 0.06 * Math.exp(-(((r[0] - 1.27) / 0.06) ** 2))), r[4]]), 2.15, 0.06, 0.03),
  [cone([0, 1.42, -0.022], [0, 1.585, -0.008], 0.047, 0.043, 1.08), 0.04],                  // neck
  [cone([0.026, 1.53, -0.03], [0.148, 1.45, -0.026], 0.02, 0.026, 1.1), 0.036],             // trapezius
  [cone([0.03, 1.447, 0.0], [0.15, 1.442, -0.012], 0.034, 0.034), 0.04],                     // (between it and the collar bone)
  [cone([0.026, 1.448, 0.036], [0.15, 1.463, 0.002], 0.011, 0.012), 0.03],                   // collar bone
  [cone([0.018, 1.45, 0.034], [0.05, 1.555, -0.004], 0.013, 0.014), 0.02],                  // the cord down the side of his neck
  [blob([0.082, 1.352, 0.057], [0.084, 0.076, 0.05], 0.3, -0.3), 0.034],                   // chest
  [blob([0.128, 1.3, -0.036], [0.05, 0.115, 0.058], -0.24), 0.03],                       // lat
  [blob([0.084, 1.372, -0.076], [0.066, 0.1, 0.03], 0.2), 0.045],                        // shoulder blade
  [blob([0.036, 1.15, -0.064], [0.034, 0.19, 0.026]), 0.034],                                // either side of the spine
  [blob([0.031, 1.215, 0.09], [0.034, 0.034, 0.018]), 0.02],                              // stomach
  [blob([0.03, 1.15, 0.083], [0.033, 0.034, 0.018]), 0.02],
  [blob([0.028, 1.076, 0.075], [0.032, 0.046, 0.018]), 0.022],
  [blob([0.093, 1.075, 0.01], [0.034, 0.066, 0.06], 0.1), 0.022],                           // flank
  [blob([0, 0.965, 0.0], [0.126, 0.07, 0.086]), 0.045],                                     // hips
  [blob([0.07, 0.93, -0.05], [0.074, 0.08, 0.062], 0.12), 0.036],                        // buttock
  [blob([0, 0.905, 0.014], [0.044, 0.056, 0.056]), 0.045]));
const head = melt(rings(BODY.head.filter((r) => r[0] > 1.525 && r[0] < 1.68).map((r) => (r[0] > 1.55 ? r : [r[0], Math.max(r[1], 0.056), r[2], 0.05, r[4]])), 2, 0.012, 0.035), [blob([0, 1.659, -0.0115], [0.0882, 0.0862, 0.0945]), 0.012]);
// (out from the shoulder: x away from his side, y up the arm, z ahead)
const arm = melt(cone([0, 0, 0], [0, -0.3, -0.003], 0.05, 0.036),
  [blob([0.01, -0.045, 0.002], [0.061, 0.092, 0.066]), 0.022],                              // deltoid
  [blob([0.0, -0.165, 0.021], [0.041, 0.088, 0.038]), 0.016],                               // biceps
  [blob([0.006, -0.15, -0.024], [0.042, 0.108, 0.038]), 0.018],                             // triceps
  [cone([0, -0.29, -0.004], [0, -0.35, 0.0], 0.036, 0.036), 0.03],
  [blob([0, -0.302, -0.026], [0.02, 0.026, 0.017]), 0.018],                                 // the point of his elbow
  [cone([0, -0.33, 0.002], [0, -0.535, 0.001], 0.037, 0.0255, 1.12), 0.03],
  [blob([0.011, -0.375, 0.012], [0.037, 0.085, 0.04], 0.03), 0.02],                         // forearm
  [blob([-0.01, -0.385, -0.004], [0.035, 0.085, 0.043]), 0.02]);
const leg = melt(cone([0, 0.0, 0], [0, -0.41, 0.004], 0.07, 0.046),
  [blob([0.0, -0.18, 0.032], [0.05, 0.175, 0.05]), 0.03],                                   // thigh, front
  [blob([0.022, -0.2, 0.012], [0.05, 0.16, 0.058], 0.03), 0.026],                           // ...outside
  [blob([-0.019, -0.345, 0.026], [0.031, 0.062, 0.032]), 0.018],                            // the drop over the inside of his knee
  [blob([0.021, -0.32, 0.024], [0.029, 0.07, 0.03]), 0.02],
  [blob([-0.03, -0.085, -0.002], [0.05, 0.135, 0.062], 0.05), 0.034],                               // ...inside
  [blob([0.0, -0.215, -0.034], [0.052, 0.155, 0.046]), 0.026],                              // ...back
  [cone([0, -0.4, 0.003], [0, -0.47, 0.0], 0.046, 0.043), 0.03],
  [blob([0, -0.415, 0.038], [0.024, 0.03, 0.017]), 0.018],                                  // kneecap
  [cone([0, -0.45, 0.0], [0, -0.82, -0.002], 0.043, 0.027, 1.1), 0.03],
  [blob([-0.013, -0.556, -0.025], [0.035, 0.125, 0.04], -0.04), 0.034],                      // calf, its two heads
  [blob([0.017, -0.545, -0.023], [0.032, 0.12, 0.037], 0.04), 0.034],
  [blob([0.009, -0.57, 0.014], [0.032, 0.12, 0.031]), 0.024],                               // shin
  [cone([0, -0.67, -0.024], [0, -0.86, -0.036], 0.018, 0.013), 0.022]);                     // heel cord
// (from the ankle)
const [FL, FW] = [BODY.foot[0] / 0.7, BODY.foot[1] / 0.76];
const footShape = melt(cone([0, 0.03, -0.004], [0, -0.03, -0.004], 0.029, 0.031, 1.12),
  [blob([0, -0.044, -0.034 * FL], [0.029 * FW, 0.036, 0.034 * FL]), 0.02],                    // heel
  [cone([0, -0.018, 0.012], [0.002, -0.05, 0.09 * FL], 0.032 * FW, 0.022, 1), 0.03],             // instep
  [blob([0.001, -0.056, 0.092 * FL], [0.041 * FW, 0.023, 0.052 * FL]), 0.02],                  // ball
  [blob([-0.003, -0.061, 0.138 * FL], [0.034 * FW, 0.0185, 0.036 * FL]), 0.02],                // toes
  [blob([0.024, -0.004, -0.006], [0.013, 0.015, 0.014]), 0.012],                             // ankle bones
  [blob([-0.024, 0.0, 0.0], [0.013, 0.015, 0.014]), 0.012]);
const foot = (x, y, z) => smax(footShape(x, y + 0.004, z), -0.0795 - y, 0.012);

// His hand, open: x away from the palm (its back +), y up the arm, z to the thumb's side. Each finger: its root, then
// the ends of its three bones, and how thick it is
const HAND_TWIST = 0.45;
const FINGERS = [
  { at: [-0.012, -0.022, 0.026], bones: [[-0.02, -0.052, 0.05], [-0.022, -0.078, 0.064], [-0.023, -0.099, 0.073]], r: [0.0145, 0.0105, 0.0078] },
  { at: [0.001, -0.09, 0.0295], bones: [[0, -0.128, 0.035], [-0.002, -0.152, 0.038], [-0.004, -0.17, 0.04]], r: [0.0098, 0.0088, 0.0072] },
  { at: [0.002, -0.094, 0.0095], bones: [[0.001, -0.137, 0.0105], [-0.001, -0.164, 0.0112], [-0.003, -0.184, 0.0115]], r: [0.01, 0.009, 0.0074] },
  { at: [0.001, -0.09, -0.0105], bones: [[0, -0.13, -0.0135], [-0.002, -0.156, -0.0155], [-0.004, -0.175, -0.0168]], r: [0.0096, 0.0086, 0.007] },
  { at: [-0.001, -0.083, -0.029], bones: [[-0.002, -0.113, -0.036], [-0.004, -0.132, -0.0405], [-0.006, -0.147, -0.0438]], r: [0.0086, 0.0076, 0.0064] }
];
const palm = melt(cone([0, 0.015, 0.001], [0, -0.02, 0.001], 0.021, 0.02, 1.38),
  [blob([0, -0.055, 0.0], [0.0165, 0.052, 0.0405]), 0.014],
  [blob([-0.009, -0.036, 0.022], [0.0155, 0.032, 0.018]), 0.012],                            // the ball of his thumb
  [blob([-0.007, -0.05, -0.022], [0.013, 0.034, 0.014]), 0.012]);
const fingers = FINGERS.map(({ at, bones, r }) => melt(cone(at, bones[0], r[0], r[1]), [cone(bones[0], bones[1], r[1], (r[1] + r[2]) / 2), 0.004], [cone(bones[1], bones[2], (r[1] + r[2]) / 2, r[2]), 0.004]));

// ---- ...and in the pose he's sculpted in: where a point of the world is, to each part of him --------------------------
const turn = (a) => { const [c, s] = [Math.cos(a), Math.sin(a)]; return (x, y) => [c * x + s * y, -s * x + c * y]; };
const [armIn, legIn] = [turn(POSE.arm), turn(POSE.leg)];
const toArm = (x, y, z) => { const [u, v] = armIn(x - SHOULDER[0], y - SHOULDER[1]); return [u, v, z - SHOULDER[2]]; };
const toLeg = (x, y, z) => { const [u, v] = legIn(x - HIP[0], y - HIP[1]); return [u, v, z]; };
const [ch, sh] = [Math.cos(HAND_TWIST), Math.sin(HAND_TWIST)];
const toHand = ([u, v, z]) => [ch * u + sh * z, v + WRIST, -sh * u + ch * z];

const FAR = 1;
function parts(x0, y, z) {
  const x = Math.abs(x0);
  const A = toArm(x, y, z), L = toLeg(x, y, z);
  const out = { torso: torso(x, y, z), head: y > 1.45 ? head(x, y, z) : FAR, arm: FAR, hand: FAR, fingers: null, leg: FAR, foot: FAR };
  if (A[1] < 0.12 && A[1] > -0.8 && Math.abs(A[0]) < 0.2) {
    out.arm = arm(...A);
    if (A[1] < -0.45) {
      const H = toHand(A);
      out.hand = palm(...H);
      out.fingers = fingers.map((f) => f(...H));
    }
  }
  if (y < 1.05) {
    out.leg = leg(...L);
    if (L[1] < -0.7) out.foot = foot(L[0], L[1] + 0.84, L[2]);
  }
  return out;
}
function solid(x, y, z) {
  const p = parts(x, y, z);
  let d = smin(p.torso, p.head, 0.042);
  d = smin(d, p.arm, 0.034);
  d = smin(d, p.leg, 0.03);
  d = smin(d, p.foot, 0.02);
  if (p.fingers) {
    let h = p.hand;
    // (each to the palm, and not to each other: they'd web)
    let f = FAR;
    for (const g of p.fingers) f = Math.min(f, smin(h, g, 0.009));
    d = smin(d, Math.min(h, f), 0.016);
  }
  return d;
}
const gradient = (x, y, z, e = 0.0015) => {
  const g = [solid(x + e, y, z) - solid(x - e, y, z), solid(x, y + e, z) - solid(x, y - e, z), solid(x, y, z + e) - solid(x, y, z - e)];
  const l = Math.hypot(...g) || 1;
  return [g[0] / l, g[1] / l, g[2] / l, l / (2 * e)];
};

// ---- Its surface: one point in every cell it goes through, joined up (surface nets), a block of cells at a time -------
const LOW = [-0.86, -0.012, -0.2], SIZE = [1.72, 1.784, 0.432].map((m) => Math.ceil(m / CELL / 8) * 8 + 1), N = 8;
const key = (i, j, k) => (i * SIZE[1] + j) * SIZE[2] + k;
const corner = new Map();
const value = (i, j, k) => {
  const id = key(i, j, k);
  let v = corner.get(id);
  if (v === undefined) corner.set(id, v = solid(LOW[0] + i * CELL, LOW[1] + j * CELL, LOW[2] + k * CELL));
  return v;
};
const points = [], pointOf = new Map(), quads = [];
const near = N * CELL * 1.1;
for (let bi = 0; bi < SIZE[0] - 1; bi += N) for (let bj = 0; bj < SIZE[1] - 1; bj += N) for (let bk = 0; bk < SIZE[2] - 1; bk += N) {
  if (Math.abs(solid(LOW[0] + (bi + N / 2) * CELL, LOW[1] + (bj + N / 2) * CELL, LOW[2] + (bk + N / 2) * CELL)) > near * 1.4) continue;
  for (let i = bi; i < bi + N; i++) for (let j = bj; j < bj + N; j++) for (let k = bk; k < bk + N; k++) {
    const v = [];
    let inside = 0;
    for (let c = 0; c < 8; c++) { v[c] = value(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2)); if (v[c] < 0) inside++; }
    if (!inside || inside === 8) continue;
    const p = [0, 0, 0];
    let n = 0;
    for (let c = 0; c < 8; c++) for (const a of [0, 1, 2]) {
      const d = c | 1 << a;
      if (d === c || (v[c] < 0) === (v[d] < 0)) continue;
      const t = v[c] / (v[c] - v[d]);
      for (let q = 0; q < 3; q++) p[q] += (c >> q & 1) + (q === a ? t : 0);
      n++;
    }
    pointOf.set(key(i, j, k), points.length);
    points.push([LOW[0] + (i + p[0] / n) * CELL, LOW[1] + (j + p[1] / n) * CELL, LOW[2] + (k + p[2] / n) * CELL]);
    for (const [a, b, c] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) if ((v[0] < 0) !== (v[1 << a] < 0)) quads.push([[i, j, k], b, c, v[0] < 0]);
  }
}
const triangles = [];
for (const [at, b, c, out] of quads) {
  const cell = (db, dc) => { const q = [...at]; q[b] -= db; q[c] -= dc; return pointOf.get(key(...q)); };
  const [p, q, r, s] = [cell(0, 0), cell(1, 0), cell(1, 1), cell(0, 1)];
  if ([p, q, r, s].includes(undefined)) throw new Error('a hole in the surface');
  triangles.push(...(out ? [p, q, r, p, r, s] : [p, r, q, p, s, r]));
}
const normals = points.map((p) => {
  let g;
  for (let n = 0; n < 3; n++) {
    g = gradient(...p);
    const d = clamp(solid(...p) / Math.max(g[3], 0.4), -CELL * 0.6, CELL * 0.6);
    for (let q = 0; q < 3; q++) p[q] -= g[q] * d;
  }
  return gradient(...p, 0.003).slice(0, 3);
});
console.log(`${points.length} points, ${triangles.length / 3} triangles`);

// ---- Which bones each point goes with ---------------------------------------------------------------------------------
// From one bone over to the next by way of the one that turns halfway between them (0: all `a`, 1: all `b`)
const over = (w, share, a, half, b, t) => {
  w[a] += share * Math.max(0, 1 - 2 * t);
  w[half] += share * (1 - Math.abs(1 - 2 * t));
  w[b] += share * Math.max(0, 2 * t - 1);
};
function bones([x, y, z]) {
  const w = new Float64Array(BONES), k = x >= 0 ? 0 : 1, p = parts(x, y, z);
  const A = toArm(Math.abs(x), y, z), L = toLeg(Math.abs(x), y, z);
  // How far out of his trunk, into the limb
  const out = p.arm < FAR ? ease(-0.085, 0.065, Math.min(p.torso - p.arm, 0.2)) * ease(0.055, -0.125, A[1]) : 0;
  const down = p.leg < FAR ? ease(-0.06, 0.065, Math.min(p.torso - p.leg, 0.2)) * ease(0.06, -0.09, L[1]) : 0;
  const armShare = out, legShare = (1 - out) * down;
  // trunk: hips, the small of his back, chest, and up his neck
  const up = ease(0.99, 1.37, y), nod = ease(1.475, 1.6, y + (z + 0.01) * 0.35);
  const wt = new Float64Array(BONES);
  if (nod > 0) over(wt, 1, B.CHEST, B.NECK, B.HEAD, nod); else over(wt, 1, B.PELVIS, B.WAIST, B.CHEST, up);
  // arm
  const wa = new Float64Array(BONES);
  const d = -A[1];
  if (d > WRIST - 0.045) {
    const H = toHand(A), wrist = ease(-0.03, 0.022, d - WRIST);
    wa[B.FORE[k]] += 1 - wrist;
    let best = 0, near = Infinity;
    p.fingers?.forEach((f, i) => { if (f < near) { near = f; best = i; } });
    const { at, bones: ends } = FINGERS[best], base = B.FINGERS[k] + best * 2;
    const axis = ends[0].map((v, i) => v - at[i]), len = Math.hypot(...axis);
    const along = H.reduce((s, v, i) => s + (v - at[i]) * axis[i], 0) / len;
    const mine = ease(0.012, 0.0, near) * ease(-0.012, 0.013, along);
    const tip = ease(-0.009, 0.009, along - len);
    wa[B.HAND[k]] += wrist * (1 - mine);
    wa[base] += wrist * mine * (1 - tip);
    wa[base + 1] += wrist * mine * tip;
  } else over(wa, 1, B.ARM[k], B.ELBOW[k], B.FORE[k], ease(ELBOW - 0.062, ELBOW + 0.062, d));
  // leg
  const wl = new Float64Array(BONES);
  const e = -L[1];
  if (e > 0.72) {
    const heel = ease(0.79, 0.865, e + Math.max(0, L[2] - 0.01) * 0.6), toe = ease(0.075, 0.125, L[2]) * ease(0.8, 0.84, e);
    wl[B.SHIN[k]] += 1 - heel;
    wl[B.FOOT[k]] += heel * (1 - toe);
    wl[B.TOE[k]] += heel * toe;
  } else over(wl, 1, B.THIGH[k], B.KNEE[k], B.SHIN[k], ease(HIP[1] - KNEE - 0.085, HIP[1] - KNEE + 0.085, e));
  // (into each limb by way of its own halfway bone)
  const [ta, tl] = [armShare, legShare / Math.max(1e-6, 1 - armShare)];
  const trunk = (1 - ta) * (1 - tl);
  for (let b = 0; b < BONES; b++) w[b] = wt[b] * Math.max(0, 1 - 2 * ta) * Math.max(0, 1 - 2 * tl) + wa[b] * Math.max(0, 2 * ta - 1) + wl[b] * Math.max(0, 2 * tl - 1) * (1 - ta > 0.5 ? 1 : 2 - 2 * ta);
  w[B.SHOULDER[k]] += 1 - Math.abs(1 - 2 * ta);
  w[B.HIP[k]] += (1 - Math.abs(1 - 2 * tl)) * Math.max(0, 1 - 2 * ta);
  const sum = w.reduce((s, v) => s + v, 0);
  for (let b = 0; b < BONES; b++) w[b] /= sum;
  return w;
}
let weights = points.map(bones);
// ...evened out along the skin
const beside = points.map(() => new Set());
for (let t = 0; t < triangles.length; t += 3) for (let q = 0; q < 3; q++) { beside[triangles[t + q]].add(triangles[t + (q + 1) % 3]); beside[triangles[t + (q + 1) % 3]].add(triangles[t + q]); }
{
  const PASSES = Math.round(14 * (0.007 / CELL) ** 2);
  const all = Array.from({ length: BONES }, (_, b) => Float32Array.from(points, (_, i) => weights[i][b]));
  const from = new Uint32Array(points.length + 1), list = [];
  beside.forEach((s, i) => { list.push(...s); from[i + 1] = list.length; });
  const to = Uint32Array.from(list);
  // (less on his hands: everything's small there)
  const passes = points.map((p) => (Math.abs(p[0]) > 0.4 && toArm(Math.abs(p[0]), p[1], p[2])[1] < -0.5 ? PASSES / 6 : PASSES));
  let next = new Float32Array(points.length);
  for (let b = 0; b < BONES; b++) for (let n = 0; n < PASSES; n++) {
    const now = all[b];
    for (let i = 0; i < now.length; i++) {
      if (n > passes[i]) { next[i] = now[i]; continue; }
      let m = 0;
      for (let j = from[i]; j < from[i + 1]; j++) m += now[to[j]];
      next[i] = 0.35 * now[i] + 0.65 * m / (from[i + 1] - from[i]);
    }
    all[b] = next; next = now;
  }
  weights = points.map((_, i) => all.map((w) => w[i]));
}

// ---- ...and in his build ----------------------------------------------------------------------------------------------
const facing = (at) => {
  const n = points.map(() => [0, 0, 0]);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [at[triangles[t]], at[triangles[t + 1]], at[triangles[t + 2]]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let q = 0; q < 3; q++) for (let k = 0; k < 3; k++) n[triangles[t + q]][k] += f[k];
  }
  return n.map((v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); });
};
const top4 = weights.map((w) => { const t = w.map((x, b) => [x, b]).sort((a, b) => b[0] - a[0]).slice(0, 4), s = t.reduce((m, [x]) => m + x, 0); return t.map(([x, b]) => [x / s, b]); });
const moved = stretchPoints(Float32Array.from(points.flat()), top4.flatMap((t) => t.map((x) => x[1])), top4.flatMap((t) => t.map((x) => x[0])), BUILD, { ...POSE, root: SHOULDER[0] });
const built = points.map((_, i) => Array.from(moved.subarray(i * 3, i * 3 + 3)));
{
  const [was, now] = [facing(points), facing(built)];
  normals.forEach((n, i) => { const m = n.map((x, q) => x + now[i][q] - was[i][q]), l = Math.hypot(...m); m.forEach((x, q) => { n[q] = x / l; }); });
}

// ---- Thinned out ------------------------------------------------------------------------------------------------------
// (more is kept where there's more to see: his head and his hands)
const flat = new Float32Array(built.flat()), shading = new Float32Array(normals.flat());
const [kept, error] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(triangles), flat, 3, shading, 3, [0.35, 0.35, 0.35], null, TRIANGLES * 3, 0.01, ['LockBorder']);
console.log(`thinned to ${kept.length / 3} (error ${error})`);

// ---- Cut along the lines between his parts, so that each triangle's all of one (the suit's painted part by part) ------
// (p: where it was sculpted, which the lines are drawn by; at: where it is in his build)
const mesh = { p: [], at: [], n: [], w: [], tri: [...kept] };
points.forEach((p, i) => { mesh.p.push(p); mesh.at.push(built[i]); mesh.n.push(normals[i]); mesh.w.push(weights[i]); });
const between = {
  arm: (p) => { const q = parts(...p); return q.arm < FAR ? q.arm - q.torso : 1; },              // below 0: his arm
  hand: (p) => (Math.abs(p[0]) > 0.3 ? toArm(Math.abs(p[0]), p[1], p[2])[1] + WRIST - 0.004 : 1),
  leg: (p) => { const q = parts(...p); return q.leg < FAR && p[1] < 0.99 ? q.leg - q.torso : 1; },
  foot: (p) => (p[1] < 0.3 ? toLeg(Math.abs(p[0]), p[1], p[2])[1] + 0.84 - 0.018 : 1),
  head: (p) => { const q = parts(...p); return q.head < FAR ? q.head - q.torso : 1; }
};
for (const f of Object.values(between)) {
  const v = [], cut = new Map(), out = [];
  const val = (i) => (v[i] ??= (() => { const d = f(mesh.p[i]); return Math.abs(d) < 0.0006 ? 0 : d; })());
  const split = (a, b) => {
    const id = a < b ? a * 1e6 + b : b * 1e6 + a;
    if (cut.has(id)) return cut.get(id);
    let [lo, hi] = [0, 1];
    const at = (t) => mesh.p[a].map((x, q) => x + (mesh.p[b][q] - x) * t), s = Math.sign(val(a));
    for (let n = 0; n < 16; n++) { const m = (lo + hi) / 2; if (Math.sign(f(at(m))) === s) lo = m; else hi = m; }
    const i = mesh.p.length, n = mesh.n[a].map((x, q) => x + (mesh.n[b][q] - x) * lo), l = Math.hypot(...n);
    mesh.p.push(at(lo)); mesh.at.push(mesh.at[a].map((x, q) => x + (mesh.at[b][q] - x) * lo)); mesh.n.push(n.map((x) => x / l)); mesh.w.push(mesh.w[a].map((x, q) => x + (mesh.w[b][q] - x) * lo));
    v[i] = 0;
    cut.set(id, i);
    return i;
  };
  for (let t = 0; t < mesh.tri.length; t += 3) {
    let tri = mesh.tri.slice(t, t + 3);
    const s = tri.map((i) => Math.sign(val(i)));
    if (!(s.includes(1) && s.includes(-1))) { out.push(...tri); continue; }
    if (s.includes(0)) {
      while (Math.sign(val(tri[0])) !== 0) tri = [tri[1], tri[2], tri[0]];
      const m = split(tri[1], tri[2]);
      out.push(tri[0], tri[1], m, tri[0], m, tri[2]);
      continue;
    }
    while (Math.sign(val(tri[0])) === Math.sign(val(tri[1])) || Math.sign(val(tri[0])) === Math.sign(val(tri[2]))) tri = [tri[1], tri[2], tri[0]];
    const [m, n] = [split(tri[0], tri[1]), split(tri[0], tri[2])];
    out.push(tri[0], m, n, m, tri[1], tri[2], m, tri[2], n);
  }
  mesh.tri = out;
}
const partOf = (p) => (between.head(p) < 0 ? PART.HEAD : between.arm(p) < 0 ? (between.hand(p) < 0 ? PART.HAND : PART.ARM)
  : between.leg(p) < 0 ? (between.foot(p) < 0 ? PART.SHOE : PART.LEG) : between.hand(p) < 0 ? PART.HAND : between.foot(p) < 0 ? PART.SHOE : PART.BODY);
const verts = [], vertOf = new Map(), index = [];
for (let t = 0; t < mesh.tri.length; t += 3) {
  const tri = mesh.tri.slice(t, t + 3);
  if (new Set(tri).size < 3) continue;
  const part = partOf([0, 1, 2].map((q) => (mesh.p[tri[0]][q] + mesh.p[tri[1]][q] + mesh.p[tri[2]][q]) / 3));
  for (const i of tri) {
    const id = i * 8 + part;
    if (!vertOf.has(id)) { vertOf.set(id, verts.length); verts.push([i, part]); }
    index.push(vertOf.get(id));
  }
}

// ---- Written down: per point its place (1/16 mm... 16 bits a number), normal (8), part, four bones and their weights ---
const out3 = (v) => v.map((x) => +x.toFixed(5));
const toRest = ([x, y, z], point = true) => {
  const [u, v, w] = [ch * x - sh * z, y - (point ? WRIST : 0), sh * x + ch * z];
  const [c, s] = [Math.cos(REST_ARM), Math.sin(REST_ARM)];
  return point ? [BODY.armRoot + c * u - s * v, SHOULDER[1] + s * u + c * v, SHOULDER[2] + w] : [c * u - s * v, s * u + c * v, w];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => v.map((x) => x / Math.hypot(...v));
const hand = {
  wrist: out3(toRest([0, 0.005, 0])),
  across: out3(toRest([0, 0, 1], false)), palm: out3(toRest([-1, 0, 0], false)),
  fingers: FINGERS.map(({ at, bones: ends }, i) => {
    const way = ends[0].map((v, q) => v - at[q]);
    return { root: out3(toRest(at)), middle: out3(toRest(ends[0])), curl: out3(toRest(unit(cross(way, i ? [-1, 0, 0] : [-0.75, 0, -0.66])), false)) };
  })
};
const count = verts.length, bytes = new Uint8Array(8 + count * 18 + index.length * 2), view = new DataView(bytes.buffer);
if (count > 65535) throw new Error('too many points');
view.setUint32(0, count, true);
view.setUint32(4, index.length, true);
verts.forEach(([i, part], v) => {
  const o = 8 + v * 18;
  mesh.at[i].forEach((x, q) => view.setInt16(o + q * 2, Math.round(x * 16000), true));
  mesh.n[i].forEach((x, q) => view.setInt8(o + 6 + q, Math.round(x * 127)));
  bytes[o + 9] = part;
  const top = [...mesh.w[i]].map((w, b) => [w, b]).sort((a, b) => b[0] - a[0]).slice(0, 4), sum = top.reduce((s, [w]) => s + w, 0);
  let left = 255;
  top.forEach(([w, b], q) => { const n = q === 3 ? left : Math.min(left, Math.round(w / sum * 255)); left -= n; bytes[o + 10 + q] = b; bytes[o + 14 + q] = n; });
});
index.forEach((i, n) => view.setUint16(8 + count * 18 + n * 2, i, true));
writeFileSync(join(HERE, '../js/hero-mesh.js'), `// Spider-Man's body, as tools/build-hero-body.mjs sculpts it from HERO_BODY: don't edit it here.
// ${count} points: place (x, y, z: int16, ${1 / 16000} m), normal (int8), part, four bones and their weights; then the triangles
export const HERO_MESH_POSE = ${JSON.stringify(POSE)};
// (his left hand's joints, standing with his arms hanging: the wrist, then each finger's root and middle, and the way it curls about)
export const HERO_HAND = ${JSON.stringify(hand)};
export const HERO_MESH = '${Buffer.from(bytes).toString('base64')}';
`);
console.log(`${count} points, ${index.length / 3} triangles, ${bytes.length >> 10} KB`);
