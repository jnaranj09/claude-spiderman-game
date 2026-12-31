// Makes Spider-Man's body and writes it to js/hero-mesh.js: node tools/build-hero-body.mjs
// (needs meshoptimizer: `npm i --no-save meshoptimizer`, or MESHOPT=<path to its index.js>)
//
// The body is an artist's (tools/hero-source: Quaternius's Superhero, CC0), one closed skin. Here he's put on our
// skeleton (his joints moved to where ours are, which every pose, step and grip is made for), given a masked head and
// boots for his face and toes, slimmed from a bodybuilder to an acrobat (BUILD), and every point of him told which of our
// bones it goes with. He's written down with his arms out and his feet apart (POSE), halfway through what his shoulders
// & hips do: hanging, his arms would be stuck to his sides, and raised, stretched thin.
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
const TRIANGLES = +(process.env.TRIANGLES || 9700);
const REST_ARM = 0.14, ELBOW = 0.3, WRIST = 0.545, HIP = [0.09, 0.92, 0], KNEE = 0.42, ANKLE = 0.84; // (down the arm; down the leg)
const SHOULDER = [BODY.armRoot, 1.43, -0.015];

// His build: how wide and deep (front to back) each part of him is, as shares of the artist's. (See stretchPoints in
// js/hero-shape.js)
const BUILD = {
  trunk: [[0.9, 0.88, 0.93], [1.0, 0.86, 0.91], [1.1, 0.87, 0.91], [1.2, 0.88, 0.91], [1.31, 0.87, 0.91], [1.43, 0.84, 0.91], [1.505, 0.84, 0.88]],
  arm: [[0.04, 0.8, 0.84], [0.16, 0.8, 0.82], [0.24, 0.82, 0.84], [0.3, 0.84, 0.86], [0.36, 0.8, 0.82], [0.45, 0.82, 0.84], [0.53, 0.9, 0.9]],
  leg: [[0.06, 0.92, 0.92], [0.22, 0.87, 0.88], [0.34, 0.87, 0.88], [0.42, 0.88, 0.9], [0.52, 0.88, 0.9], [0.65, 0.88, 0.9], [0.78, 0.94, 0.94]],
  shoulderOut: 0, neckHeight: 0.006, traps: 0, pecs: 0, lats: 0, belt: 0, buttocks: 0, muscle: 0,
  headWidth: 0.97, headHeight: 1, headDepth: 1, hand: 0.95, footWidth: 0.92, footLength: 1
};
// The back of his neck, from his skull to his shoulders. It's to be one hollow, however far back his head's tipped, with no
// second bulge in it: these were solved for together, over every pose that tips it, towards the line drawn in the head editor.
// `line`: [height, how far out the skin's moved] (m, in his build: slimming his neck had cut in under his skull too);
// `nod`: where it goes over from his neck to his head (from, over how much); `fold`: [height, share of what fills the fold
// there as he looks up] (NAPE in js/hero-body.js)
const NAPE = {
  line: [[1.470, 0.0000], [1.486, -0.0000], [1.501, 0.0008], [1.517, -0.0040], [1.532, -0.0025], [1.548, -0.0007], [1.563, 0.0013], [1.579, 0.0021], [1.594, 0.0003], [1.610, -0.0012], [1.625, 0.0005], [1.641, 0.0021], [1.656, 0.0010], [1.672, -0.0003], [1.687, 0.0012], [1.703, 0.0000]],
  nod: [1.499, 0.101],
  fold: [[1.475, 0.00], [1.491, 0.32], [1.507, 0.38], [1.523, 0.04], [1.539, 0.27], [1.555, 0.69], [1.571, 0.96], [1.587, 1.03], [1.603, 0.93], [1.619, 0.64], [1.635, 0.21], [1.651, 0.00], [1.667, 0.00]]
};
const between = (rows, x) => { let i = 0; while (i < rows.length - 2 && x > rows[i + 1][0]) i++; const [[a, p], [b, q]] = [rows[i], rows[i + 1]], t = Math.min(1, Math.max(0, (x - a) / (b - a))); return p + (q - p) * t; };

// ---- Bones, as js/pedestrians.js numbers them (PERSON_BONES and HERO_BONES) -----------------------------------------
const B = { PELVIS: 0, CHEST: 1, HEAD: 2, ARM: [3, 5], FORE: [4, 6], THIGH: [7, 11], SHIN: [8, 12], FOOT: [9, 13], TOE: [10, 14],
  SHOULDER: [15, 16], CAP: [47, 48], BELOW: [49, 50], WAIST: 17, ELBOW: [18, 19], KNEE: [20, 21], HIP: [22, 23], NECK: 24, NAPE: 51, HAND: [25, 26], FINGERS: [27, 37] };
const BONES = 52;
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


// ---- The artist's body: its points (each once), triangles, and how much of each of its bones they go with -------------
const gltf = JSON.parse(readFileSync(join(HERE, 'hero-source/Superhero_Male_FullBody.gltf'), 'utf8'));
const data = readFileSync(join(HERE, 'hero-source/Superhero_Male_FullBody.bin'));
const read = (i) => {
  const a = gltf.accessors[i], at = gltf.bufferViews[a.bufferView].byteOffset, k = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
  const [size, get] = { 5121: [1, 'readUInt8'], 5123: [2, 'readUInt16LE'], 5126: [4, 'readFloatLE'] }[a.componentType];
  return Array.from({ length: a.count }, (_, n) => Array.from({ length: k }, (_, q) => data[get](at + (n * k + q) * size)));
};
const skin = gltf.skins[0], names = skin.joints.map((n) => gltf.nodes[n].name);
const JOINT = Object.fromEntries(read(skin.inverseBindMatrices).map((m, b) => { // (its place: the inverse's, turned back)
  const t = [m[12], m[13], m[14]];
  return [names[b], [0, 1, 2].map((q) => -(m[q * 4] * t[0] + m[q * 4 + 1] * t[1] + m[q * 4 + 2] * t[2]))];
}));
const { attributes, indices } = gltf.meshes[gltf.nodes.find((n) => n.name === 'SuperHero_Male').mesh].primitives[0];
let points = [], shares = [], triangles = [];
{
  const at = read(attributes.POSITION), bone = read(attributes.JOINTS_0), weight = read(attributes.WEIGHTS_0), once = new Map();
  const id = at.map((p, i) => {
    const key = p.map((x) => x.toFixed(5)).join();
    if (!once.has(key)) {
      const s = {}, all = weight[i].reduce((a, b) => a + b, 0);
      weight[i].forEach((w, q) => { const n = names[bone[i][q]].replace(/_[lr]$/, ''); if (w) s[n] = (s[n] || 0) + w / all; });
      once.set(key, points.length); points.push(p); shares.push(s);
    }
    return once.get(key);
  });
  triangles = read(indices).map(([i]) => id[i]);
}
const sum = (s, ...list) => Object.entries(s).reduce((t, [n, w]) => (list.some((k) => n.startsWith(k)) ? t + w : t), 0);
const HANDS = ['hand', 'thumb', 'index', 'middle', 'ring', 'pinky'];
const onHand = (s) => sum(s, ...HANDS), onArm = (s) => sum(s, 'upperarm', 'lowerarm', ...HANDS), onLeg = (s) => sum(s, 'thigh', 'calf', 'foot', 'ball');
const neighbours = () => {
  const near = points.map(() => new Set());
  for (let t = 0; t < triangles.length; t += 3) for (let q = 0; q < 3; q++) { const [a, b] = [triangles[t + q], triangles[t + (q + 1) % 3]]; near[a].add(b); near[b].add(a); }
  return near.map((s) => [...s]);
};
// His thumb, held away from his palm: back beside it
{
  const c = Math.cos(0.32), s = Math.sin(0.32), root = JOINT.thumb_01_l;
  const back = ([x, y, z], t) => { const [u, v] = [x - root[0], y - root[1]]; return [x + (c * u - s * v - u) * t, y + (s * u + c * v - v) * t, z]; };
  points = points.map((p, i) => { const t = sum(shares[i], 'thumb'), side = Math.sign(p[0]); if (!t) return p; const q = back([p[0] * side, p[1], p[2]], t); return [q[0] * side, q[1], q[2]]; });
  for (const n of ['thumb_02_l', 'thumb_03_l']) JOINT[n] = back(JOINT[n], 1);
}
// ---- On our skeleton ---------------------------------------------------------------------------------------------------
const curve = (keys, x) => { // straight from [from, to] to [from, to], and on past the ends
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const [[a, p], [b, q]] = [keys[i], keys[i + 1]];
  return p + (q - p) * (x - a) / (b - a);
};
const J = JOINT, HAND_TWIST = 0.45;
const LEVEL = [[0.8, 0.757], [J.thigh_l[1], HIP[1]], [1.178, 1.125], [1.311, 1.262], [J.upperarm_l[1], 1.414], [1.53, 1.486], [1.62, 1.57]];
const WIDE = 0.93, DEEP = 0.95, AHEAD = 0.036;
const toTrunk = ([x, y, z]) => [x * WIDE, curve(LEVEL, y), (z + AHEAD) * DEEP];
// (an arm or leg: across it, away from his middle; how far down it; ahead)
const armLine = [[J.upperarm_l[0], J.upperarm_l[2]], [J.lowerarm_l[0], J.lowerarm_l[2]], [J.hand_l[0], J.hand_l[2]], [1, J.hand_l[2]]];
const toArm = ([x, y, z]) => {
  const h = curve([[J.upperarm_l[0] - 0.1, -0.052], [J.upperarm_l[0], 0.041], [J.lowerarm_l[0], ELBOW], [J.hand_l[0], WRIST], [1, WRIST + (1 - J.hand_l[0]) * 0.95]], x);
  const u = (y - J.upperarm_l[1]) * 0.95, f = (z - curve(armLine, Math.max(x, J.upperarm_l[0]))) * 0.95, a = HAND_TWIST * ease(ELBOW + 0.03, WRIST, h);
  return [Math.cos(a) * u - Math.sin(a) * f, h, Math.sin(a) * u + Math.cos(a) * f];
};
const legLine = [[J.foot_l[1], J.foot_l[2]], [J.calf_l[1], J.calf_l[2]], [J.thigh_l[1], J.thigh_l[2]]];
const toLeg = ([x, y, z], foot) => {
  const h = curve([[-0.0095, ANKLE + 0.0795], [J.foot_l[1], ANKLE], [J.calf_l[1], KNEE], [J.thigh_l[1], 0]], y);
  const f = z - curve(legLine, clamp(y, J.foot_l[1], J.thigh_l[1]));
  return [(x - J.thigh_l[0]) * WIDE, h, f * DEEP + (f * 0.9 - 0.012 - f * DEEP) * foot];
};
const out = (joint, a, [u, h, f]) => [joint[0] + Math.cos(a) * u + Math.sin(a) * h, joint[1] + Math.sin(a) * u - Math.cos(a) * h, joint[2] + f];
const place = points.map((p, i) => {
  const side = p[0] < 0 ? -1 : 1, q = [p[0] * side, p[1], p[2]], s = shares[i];
  const [arm, leg] = [onArm(s), onLeg(s)], parts = [[1 - arm - leg, toTrunk(q)]];
  if (arm) parts.push([arm, out(SHOULDER, POSE.arm, toArm(q))]);
  if (leg) parts.push([leg, out(HIP, POSE.leg, toLeg(q, ease(0.2, 0.09, q[1])))]);
  const at = [0, 1, 2].map((k) => parts.reduce((t, [w, v]) => t + w * v[k], 0));
  at[0] *= side;
  return at;
});
points = place;
// (and back: where a point is down his arm and leg)
const down = (joint, a) => ([x, y, z]) => { const [u, v] = [Math.abs(x) - joint[0], y - joint[1]]; return [Math.cos(a) * u + Math.sin(a) * v, Math.sin(a) * u - Math.cos(a) * v, z - joint[2]]; };
const inArm = down(SHOULDER, POSE.arm), inLeg = down(HIP, POSE.leg);

const boot = melt(cone([0, 0.0, 0.03], [0.004, -0.044, 0.1], 0.036, 0.034, 1), [blob([0.002, -0.05, 0.1], [0.045, 0.031, 0.05]), 0.02], [blob([0.0, -0.054, 0.142], [0.039, 0.025, 0.044]), 0.03]);
// ---- Boots: his toes evened out into one, and what's under a suit smoothed -------------------------------------------
const smoothed = (share, times) => {
  const near = neighbours();
  for (let n = 0; n < times; n++) for (const by of [0.6, -0.61]) points = points.map((p, i) => (share[i] > 0.01 ? p.map((x, q) => x + (near[i].reduce((t, j) => t + points[j][q], 0) / near[i].length - x) * by * share[i]) : p));
};
{
  const toe = (p, s) => ease(0.07, 0.115, inLeg(p)[2]) * Math.min(1, sum(s, 'foot', 'ball') * 2);
  smoothed(shares.map((s, i) => toe(points[i], s)), 60);
  points = points.map((p, i) => {
    const t = toe(p, shares[i]);
    if (!t) return p;
    let [u, h, f] = inLeg(p);
    const v = ANKLE - h, d = boot(u, v, f), e = 0.001, g = [boot(u + e, v, f) - d, boot(u, v + e, f) - d, boot(u, v, f + e) - d].map((x) => x / e), l = g[0] ** 2 + g[1] ** 2 + g[2] ** 2 || 1;
    u -= g[0] * d / l * t; h += g[1] * d / l * t; f -= g[2] * d / l * t;
    const at = out(HIP, POSE.leg, [u, h, f]);
    return [at[0] * Math.sign(p[0]), at[1], at[2]];
  });
  smoothed(shares.map((s, i) => toe(points[i], s)), 6);
  const near = neighbours(), front = points.map((p) => ease(0.09, 0.03, Math.abs(p[0])) * ease(0.82, 0.86, p[1]) * ease(1.0, 0.95, p[1]) * ease(0.0, 0.03, p[2]));
  for (let n = 0; n < 25; n++) points = points.map((p, i) => (front[i] ? p.map((x, q) => x + (near[i].reduce((t, j) => t + points[j][q], 0) / near[i].length - x) * 0.6 * front[i]) : p));
}

// The outside of his foot, one easy line from his heel to his toes: the knuckle of his little toe stood out of it, just
// behind where the boot takes over. [how far ahead of his ankle, how far out his foot's edge was there, and is to be] (m)
{
  const EDGE = [[0, 0.0409, 0.0409], [0.02, 0.0446, 0.0441], [0.03, 0.0467, 0.0455], [0.04, 0.0491, 0.0467], [0.05, 0.0534, 0.0479], [0.06, 0.0576, 0.0488], [0.07, 0.061, 0.0495], [0.08, 0.0591, 0.0500], [0.09, 0.0565, 0.0502], [0.1, 0.0523, 0.0500], [0.11, 0.0494, 0.0492], [0.12, 0.048, 0.048]];
  points = points.map((p, i) => {
    const [u, h, f] = inLeg(p), t = Math.min(1, sum(shares[i], 'foot', 'ball') * 2) * ease(0.82, 0.87, h);
    if (!t || u <= 0) return p;
    const at = out(HIP, POSE.leg, [u * (1 + (between(EDGE.map(([d, was, now]) => [d, now / was]), f) - 1) * t), h, f]);
    return [at[0] * Math.sign(p[0]), at[1], at[2]];
  });
}

// ---- His arms: fullest by the armpit and thinner all the way to the elbow, as the artist's are: no belly under them when
// they reach (his triceps drawn up behind, and in at the elbow), no dip under his shoulder on the outside, and on the
// inside the front of his shoulder swells out from the crease beside his chest and runs on into his biceps: [how far down
// the arm, how much of its length, which way round it (0: outside, PI: inside; towards the front, positive), how much of
// the way round, by how much]
for (const [h, long, turn, round, by] of [[0.12, 0.07, -2.0, 0.8, -0.016], [0.24, 0.045, -2.85, 0.9, -0.007], [0.15, 0.05, 0.1, 0.9, 0.018], [0.335, 0.045, 0, 0.8, -0.004],
  [0.04, 0.06, 2.2, 1.1, 0.046], [0.14, 0.07, 2.8, 0.8, 0.03], [0.31, 0.045, 3.0, 0.9, -0.012]]) {
  points = points.map((p, i) => {
    const a = onArm(shares[i]);
    if (a < 0.02) return p;
    const [u, down, f] = inArm(p), r = Math.hypot(u, f), d = Math.atan2(f, u) - turn;
    const t = by * a * Math.exp(-(((down - h) / long) ** 2) - (Math.atan2(Math.sin(d), Math.cos(d)) / round) ** 2) * ease(0, 0.02, r) / (r || 1);
    const at = out(SHOULDER, POSE.arm, [u * (1 + t), down, f * (1 + t)]);
    return [at[0] * (p[0] < 0 ? -1 : 1), at[1], at[2]];
  });
}

// ---- His waist: a curve from his back into his hip, where the artist's pinches in
points = points.map((p, i) => {
  const [x, y, z] = [p[0], p[1], p[2] + 0.01], r = Math.hypot(x, z), side = ease(0.35, 0.75, Math.abs(x) / (r || 1)) * ease(0.35, 0, z / (r || 1));
  const t = 0.008 * side * Math.exp(-(((y - 1.095) / 0.042) ** 2)) * (1 - onArm(shares[i])) / (r || 1);
  return [x * (1 + t), y, p[2] + z * t];
});

// ---- His masked head, for the artist's: off at the neck, and on from there in rings up to his crown -------------------
const head = melt(rings(BODY.head.filter((r) => r[0] > 1.525 && r[0] < 1.68).map((r) => (r[0] > 1.57 ? r : r[0] > 1.55 ? [r[0], r[1], r[2], 0.066, r[4]] : [r[0], Math.max(r[1], 0.056), r[2], 0.058, r[4]])), 2, 0.012, 0.035), [blob([0, 1.659, -0.0115], [0.0882, 0.0862, 0.0945]), 0.012]);
const mask = melt(head, [cone([0, 1.42, -0.03], [0, 1.585, -0.02], 0.054, 0.05, 1.1), 0.02]);
{
  const over = (p) => p[1] + 0.3 * (p[2] + 0.01) - +(process.env.NECK || 1.548); // above 0: off
  const v = points.map((p, i) => (sum(shares[i], 'Head', 'neck') || p[1] > 1.6 ? over(p) : -1)), cut = new Map(), kept = [], edge = new Map();
  const split = (a, b) => {
    const id = Math.min(a, b) * 1e6 + Math.max(a, b);
    if (!cut.has(id)) {
      const t = v[a] / (v[a] - v[b]), s = {};
      for (const n of new Set([...Object.keys(shares[a]), ...Object.keys(shares[b])])) s[n] = (shares[a][n] || 0) * (1 - t) + (shares[b][n] || 0) * t;
      cut.set(id, points.length); shares.push(s); points.push(points[a].map((x, q) => x + (points[b][q] - x) * t));
    }
    return cut.get(id);
  };
  for (let t = 0; t < triangles.length; t += 3) {
    let tri = triangles.slice(t, t + 3);
    const n = tri.filter((i) => v[i] > 0).length;
    if (n === 3) continue;
    if (!n) { kept.push(...tri); continue; }
    while ((v[tri[0]] > 0) === (v[tri[1]] > 0) || (v[tri[0]] > 0) === (v[tri[2]] > 0)) tri = [tri[1], tri[2], tri[0]];
    const [a, b, c] = tri, ab = split(a, b), ac = split(a, c);
    if (n === 1) { kept.push(ab, b, c, ab, c, ac); edge.set(ab, ac); } else { kept.push(a, ab, ac); edge.set(ac, ab); }
  }
  // (the way round the cut, as the triangles below it have it)
  const loop = [edge.keys().next().value];
  while (edge.get(loop.at(-1)) !== loop[0]) loop.push(edge.get(loop.at(-1)));
  if (loop.length !== edge.size) throw new Error(`the neck's cut is not one ring (${loop.length} of ${edge.size})`);
  const C = [0, 1.63, -0.012], RINGS = 20, turnOf = (d) => Math.atan2(d[0], d[2]);
  const from = loop.map((i) => { const d = points[i].map((x, q) => x - C[q]), r = Math.hypot(...d); return { r, tilt: Math.acos(d[1] / r), turn: turnOf(d) }; });
  // (evenly round, from where they are at the cut)
  const n = loop.length, way = Math.sign(from.reduce((t, a, i) => { const d = from[(i + 1) % n].turn - a.turn; return t + Math.atan2(Math.sin(d), Math.cos(d)); }, 0));
  let mean = 0;
  from.forEach((a, i) => { const d = a.turn - from[0].turn - way * i * 2 * Math.PI / n; mean += Math.atan2(Math.sin(d), Math.cos(d)) / n; });
  let ring = loop;
  for (let k = 1; k <= RINGS; k++) {
    const t = k / RINGS;
    if (k === RINGS) {
      const top = points.length; let y = 1.9;
      for (let m = 0; m < 60; m++) y -= mask(0, y, C[2]);
      points.push([0, y, C[2]]); shares.push({ Head: 1 });
      ring.forEach((a, i) => kept.push(a, ring[(i + 1) % n], top));
      break;
    }
    const next = from.map((a, i) => {
      const even = from[0].turn + mean + way * i * 2 * Math.PI / n, d = Math.atan2(Math.sin(even - a.turn), Math.cos(even - a.turn));
      const turn = a.turn + d * ease(0, 0.5, t), tilt = a.tilt * (1 - t), dir = [Math.sin(tilt) * Math.sin(turn), Math.cos(tilt), Math.sin(tilt) * Math.cos(turn)];
      let r = 0.25;
      for (let m = 0; m < 80; m++) r -= mask(...C.map((c, q) => c + dir[q] * r)) * 0.8;
      r += (a.r - r) * (1 - ease(0, 0.2, t));
      points.push(C.map((c, q) => c + dir[q] * r)); shares.push({ Head: 1 });
      return points.length - 1;
    });
    ring.forEach((a, i) => { const j = (i + 1) % n; kept.push(a, ring[j], next[i], ring[j], next[j], next[i]); });
    ring = next;
  }
  // (only the points still there)
  const now = new Map(); triangles = kept.map((i) => { if (!now.has(i)) now.set(i, now.size); return now.get(i); });
  const list = [...now.keys()]; points = list.map((i) => points[i]); shares = list.map((i) => shares[i]);
  // (evened out where the two meet)
  const near = neighbours(), seam = points.map((p) => Math.exp(-((over(p) / 0.02) ** 2)) * (p[1] > 1.45 ? 1 : 0));
  for (let k = 0; k < 12; k++) points = points.map((p, i) => (seam[i] > 0.02 ? p.map((x, q) => x + (near[i].reduce((t, j) => t + points[j][q], 0) / near[i].length - x) * 0.5 * seam[i]) : p));
  // (and his jaw: flat underneath, as far as a corner with his throat, and a neck that's full behind. The artist's own has
  // his face's chin, which under a mask is one slope from the lips to the chest)
  const jaw = melt(rings(BODY.head.filter((r) => r[0] > 1.525 && r[0] < 1.7).map((r) => [r[0] - (r[0] < 1.55 ? 0.004 : 0), r[1], r[0] < 1.54 ? 0.092 : r[2], Math.max(r[3], 0.05), r[4]]), 2, 0.01, 0.02), [cone([0, 1.44, -0.033], [0, 1.6, -0.022], 0.063, 0.06, 0.9), 0.014]);
  for (let k = 0; k < 24; k++) {
    // (below his jaw the front of his throat only: the rest runs on into his shoulders)
    const share = points.map(([x, y, z]) => { const low = ease(1.575, 1.5, y); return ease(1.462, 1.5, y) * ease(1.63, 1.59, y) * (1 - low * (1 - ease(-0.03, 0.02, z) * ease(0.062, 0.035, Math.abs(x)))); });
    points = points.map((p, i) => {
      if (!share[i]) return p;
      const d = jaw(...p), e = 0.0008, g = [0, 1, 2].map((q) => (jaw(...p.map((x, u) => x + (u === q ? e : 0))) - d) / e), l = Math.hypot(...g) || 1;
      return p.map((x, q) => x - g[q] / l * d * 0.5 * share[i]);
    });
    if (k < 20) points = points.map((p, i) => (share[i] ? p.map((x, q) => x + (near[i].reduce((t, j) => t + points[j][q], 0) / near[i].length - x) * 0.3 * share[i]) : p));
  }
  console.log(`his neck: a ring of ${n}`);
}
console.log(`${points.length} points, ${triangles.length / 3} triangles`);

// ---- Which bones each point goes with ---------------------------------------------------------------------------------
// From one bone over to the next by way of the one that turns halfway between them (0: all `a`, 1: all `b`)
const over = (w, share, a, half, b, t) => {
  w[a] += share * Math.max(0, 1 - 2 * t);
  w[half] += share * (1 - Math.abs(1 - 2 * t));
  w[b] += share * Math.max(0, 2 * t - 1);
};
const near = neighbours();
const evened = (list, times) => { for (let n = 0; n < times; n++) list = list.map((x, i) => 0.5 * x + 0.5 * near[i].reduce((t, j) => t + list[j], 0) / near[i].length); return list; };
const armShare = evened(shares.map(onArm), 10), legShare = evened(shares.map(onLeg), 5);
// (the front of his shoulder turns with his arm, right up to the crease beside his chest: turning half as far, an arm that
// reaches forward swings into it, and there's a notch between his shoulder and his biceps)
const armTurn = evened(armShare.map((a, i) => { const [u, , f] = inArm(points[i]); return Math.min(1, a * (1 + ease(-0.02, 0.03, f) * ease(-0.05, 0, u))); }), 10);
const DIGITS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const atBack = (z) => ease(-0.03, -0.068, z);
function bones(p, i) {
  const [x, y, z] = p, w = new Float64Array(BONES), k = x >= 0 ? 0 : 1, s = shares[i];
  // trunk: hips, the small of his back, chest, and up his neck
  const wt = new Float64Array(BONES), up = ease(1.42, 1.5, y + (z + 0.02) * 0.4), nodAt = y + (z + 0.01) * 0.6;
  const front = ease(1.522, 1.578, nodAt), nod = front + (ease(NAPE.nod[0], NAPE.nod[0] + NAPE.nod[1], nodAt) - front) * atBack(z);
  if (up > 0) {
    wt[B.CHEST] = 1 - up; wt[B.NECK] = up * (1 - nod); wt[B.HEAD] = up * nod;
    const nape = Math.min(0.45 * between(NAPE.fold, y) * atBack(z), 0.95 * wt[B.NECK]);
    wt[B.NAPE] = nape; wt[B.NECK] -= nape;
  } else over(wt, 1, B.PELVIS, B.WAIST, B.CHEST, ease(0.99, 1.37, y));
  // arm
  const wa = new Float64Array(BONES), hand = onArm(s) ? onHand(s) / onArm(s) : 0;
  const h = inArm(p)[1], rolled = clamp((h - 0.05) / 0.17, 0, 1), bent = ease(ELBOW - 0.062, ELBOW + 0.062, h);
  if (rolled < 1) over(wa, 1 - hand, B.CAP[k], B.BELOW[k], B.ARM[k], rolled); else over(wa, 1 - hand, B.ARM[k], B.ELBOW[k], B.FORE[k], bent);
  if (hand) {
    const all = onHand(s);
    wa[B.HAND[k]] += hand * sum(s, 'hand') / all;
    DIGITS.forEach((n, f) => { const root = s[n + '_01'] || 0; wa[B.FINGERS[k] + f * 2] += hand * root / all; wa[B.FINGERS[k] + f * 2 + 1] += hand * (sum(s, n) - root) / all; });
  }
  // leg
  const wl = new Float64Array(BONES), L = onLeg(s), foot = L ? sum(s, 'foot', 'ball') / L : 0;
  over(wl, 1 - foot, B.THIGH[k], B.KNEE[k], B.SHIN[k], ease(KNEE - 0.085, KNEE + 0.085, inLeg(p)[1]));
  if (foot) { wl[B.FOOT[k]] += foot * sum(s, 'foot') / (foot * L); wl[B.TOE[k]] += foot * sum(s, 'ball') / (foot * L); }
  if (foot) for (const b of [B.FOOT[k], B.TOE[k]]) wl[b] *= foot;
  // (into each limb by way of its own halfway bone)
  const [ta, tl] = [armTurn[i], legShare[i] / Math.max(1e-6, 1 - armTurn[i])];
  for (let b = 0; b < BONES; b++) w[b] = wt[b] * Math.max(0, 1 - 2 * ta) * Math.max(0, 1 - 2 * tl) + wa[b] * Math.max(0, 2 * ta - 1) + wl[b] * Math.max(0, 2 * tl - 1) * Math.min(1, 2 - 2 * ta);
  w[B.SHOULDER[k]] += 1 - Math.abs(1 - 2 * ta);
  w[B.HIP[k]] += (1 - Math.abs(1 - 2 * tl)) * Math.max(0, 1 - 2 * ta);
  const all = w.reduce((t, v) => t + v, 0);
  return w.map((v) => v / all);
}
let weights = points.map(bones);
// (evened out, his shoulders the most: they go from his chest to his arm over four bones, and each place where the one
// takes over from the other shows as a crease)
const shoulder = evened(armTurn.map((a) => (a > 0.02 && a < 0.98 ? 1 : 0)), 4);
for (let n = 0; n < 12; n++) weights = weights.map((w, i) => {
  const t = n < 2 ? Math.max(0.4, shoulder[i] * 0.6) : shoulder[i] * 0.6;
  return t < 0.01 ? w : w.map((v, b) => (1 - t) * v + t * near[i].reduce((m, j) => m + weights[j][b], 0) / near[i].length);
});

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
// (his parts, for the suit's paint: each a line where a value goes through 0, below it the part)
const lines = points.map((p, i) => {
  const a = armShare[i], l = legShare[i];
  return { arm: 0.36 - a, hand: a > 0.02 ? WRIST - 0.004 - inArm(p)[1] : 1, leg: 0.5 - l, foot: l > 0.02 ? ANKLE - 0.018 - inLeg(p)[1] : 1, head: p[1] > 1.4 ? 1.531 - p[1] - 0.28 * p[2] : 1 };
});
const top4 = weights.map((w) => { const t = [...w].map((x, b) => [x, b]).sort((a, b) => b[0] - a[0]).slice(0, 4), s = t.reduce((m, [x]) => m + x, 0); return t.map(([x, b]) => [x / s, b]); });
const moved = stretchPoints(Float32Array.from(points.flat()), top4.flatMap((t) => t.map((x) => x[1])), top4.flatMap((t) => t.map((x) => x[0])), BUILD, { ...POSE, root: SHOULDER[0] });
const built = points.map((_, i) => { const [x, y, z] = moved.subarray(i * 3, i * 3 + 3); return [x, y, z - (y > 1.46 ? between(NAPE.line, y) * atBack(z) : 0)]; }), normals = facing(built);

// ---- Thinned out ------------------------------------------------------------------------------------------------------
// (not the back of his neck: every pose bends it, and its outline shows)
const whole = Uint8Array.from(built, ([, y, z]) => (y > 1.5 && y < 1.69 && z < -0.03 ? 1 : 0));
const [kept, error] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(triangles), new Float32Array(built.flat()), 3, new Float32Array(normals.flat()), 3, [0.35, 0.35, 0.35], whole, TRIANGLES * 3, 0.01, ['LockBorder']);
console.log(`thinned to ${kept.length / 3} (error ${error})`);

// ---- Cut along the lines between his parts, so that each triangle's all of one (the suit's painted part by part) ------
const mesh = { at: [...built], n: [...normals], w: weights.map((w) => [...w]), line: [...lines], tri: [...kept] };
const mix = (a, b, t) => a.map((x, q) => x + (b[q] - x) * t);
for (const part of ['arm', 'hand', 'leg', 'foot', 'head']) {
  const cut = new Map(), done = [], val = (i) => (Math.abs(mesh.line[i][part]) < 0.0006 ? 0 : mesh.line[i][part]);
  const split = (a, b) => {
    const id = Math.min(a, b) * 1e6 + Math.max(a, b);
    if (cut.has(id)) return cut.get(id);
    const t = val(a) / (val(a) - val(b)), i = mesh.at.length, n = mix(mesh.n[a], mesh.n[b], t), l = Math.hypot(...n);
    mesh.at.push(mix(mesh.at[a], mesh.at[b], t)); mesh.n.push(n.map((x) => x / l)); mesh.w.push(mix(mesh.w[a], mesh.w[b], t));
    mesh.line.push(Object.fromEntries(Object.keys(mesh.line[a]).map((k) => [k, k === part ? 0 : mesh.line[a][k] + (mesh.line[b][k] - mesh.line[a][k]) * t])));
    cut.set(id, i);
    return i;
  };
  for (let t = 0; t < mesh.tri.length; t += 3) {
    let tri = mesh.tri.slice(t, t + 3);
    const s = tri.map((i) => Math.sign(val(i)));
    if (!(s.includes(1) && s.includes(-1))) { done.push(...tri); continue; }
    if (s.includes(0)) {
      while (Math.sign(val(tri[0])) !== 0) tri = [tri[1], tri[2], tri[0]];
      const m = split(tri[1], tri[2]);
      done.push(tri[0], tri[1], m, tri[0], m, tri[2]);
      continue;
    }
    while (Math.sign(val(tri[0])) === Math.sign(val(tri[1])) || Math.sign(val(tri[0])) === Math.sign(val(tri[2]))) tri = [tri[1], tri[2], tri[0]];
    const [m, n] = [split(tri[0], tri[1]), split(tri[0], tri[2])];
    done.push(tri[0], m, n, m, tri[1], tri[2], m, tri[2], n);
  }
  mesh.tri = done;
}
const partOf = (l) => (l.head < 0 ? PART.HEAD : l.arm < 0 ? (l.hand < 0 ? PART.HAND : PART.ARM) : l.leg < 0 ? (l.foot < 0 ? PART.SHOE : PART.LEG) : PART.BODY);
const verts = [], vertOf = new Map(), index = [];
for (let t = 0; t < mesh.tri.length; t += 3) {
  const tri = mesh.tri.slice(t, t + 3);
  if (new Set(tri).size < 3) continue;
  const mid = {};
  for (const k in mesh.line[tri[0]]) mid[k] = (mesh.line[tri[0]][k] + mesh.line[tri[1]][k] + mesh.line[tri[2]][k]) / 3;
  const part = partOf(mid);
  for (const i of tri) {
    const id = i * 8 + part;
    if (!vertOf.has(id)) { vertOf.set(id, verts.length); verts.push([i, part]); }
    index.push(vertOf.get(id));
  }
}

// ---- Written down: per point its place (1/16 mm... 16 bits a number), normal (8), part, four bones and their weights ---
const out3 = (v) => v.map((x) => +x.toFixed(5));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => v.map((x) => x / Math.hypot(...v));
const hand = (() => {
  // (from the artist's joints; their places in the hand before it's turned about his arm)
  const [c, s] = [Math.cos(HAND_TWIST), Math.sin(HAND_TWIST)];
  const at = (n) => { const [u, h, f] = toArm(J[n]); return [c * u + s * f, -h, -s * u + c * f]; };
  const rest = ([x, y, z], point = true) => {
    const [u, w] = [c * x - s * z, s * x + c * z], [cr, sr] = [Math.cos(REST_ARM), Math.sin(REST_ARM)];
    return point ? [SHOULDER[0] + cr * u - sr * y, SHOULDER[1] + sr * u + cr * y, SHOULDER[2] + w] : [cr * u - sr * y, sr * u + cr * y, w];
  };
  const share = (p) => { const w = at('hand_l'); return p.map((x, q) => w[q] + (x - w[q]) * BUILD.hand); }; // (in his build)
  return {
    wrist: out3(rest([0, -WRIST + 0.005, 0])), across: out3(rest([0, 0, 1], false)), palm: out3(rest([-1, 0, 0], false)),
    fingers: DIGITS.map((n, i) => {
      const [a, b] = [share(at(n + '_01_l')), share(at(n + '_02_l'))];
      return { root: out3(rest(a)), middle: out3(rest(b)), curl: out3(rest(unit(cross(b.map((x, q) => x - a[q]), i ? [-1, 0, 0] : [-0.15, -0.35, -0.92])), false)) };
    })
  };
})();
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
writeFileSync(join(HERE, '../js/hero-mesh.js'), `// Spider-Man's body, as tools/build-hero-body.mjs makes it from an artist's (CC0: tools/hero-source): don't edit it here.
// ${count} points: place (x, y, z: int16, ${1 / 16000} m), normal (int8), part, four bones and their weights; then the triangles
export const HERO_MESH_POSE = ${JSON.stringify(POSE)};
// (his left hand's joints, standing with his arms hanging: the wrist, then each finger's root and middle, and the way it curls about)
export const HERO_HAND = ${JSON.stringify(hand)};
export const HERO_MESH = '${Buffer.from(bytes).toString('base64')}';
`);
console.log(`${count} points, ${index.length / 3} triangles, ${bytes.length >> 10} KB`);
