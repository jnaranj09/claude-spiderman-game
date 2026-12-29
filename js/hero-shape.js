// js/hero-shape.js
// Spider-Man's build: how his sculpted skin (hero-mesh.js) is stretched into shape. Shaped in body-editor.html.
//
// Every point of it is moved by a smooth function of where it is and which bones it goes with, and of nothing else: two points
// in the same place always move together, so no setting can open his skin. The suit stretches along with it.

// Shares of the size he was sculpted at (1), or metres added to it (0)
const HERO_SHAPE = {
  headWidth: 0.96, headHeight: 1, headDepth: 1,
  neckWidth: 0.94, neckDepth: 1, neckHeight: 0,
  shoulderWidth: 1, traps: -0.005, deltoids: 1, shoulderFlex: 1,
  chestWidth: 1, chestDepth: 0.9, pecs: 0.004, lats: -0.011,
  waistWidth: 0.96, waistDepth: 0.93, belt: 0, hipWidth: 0.98, hipDepth: 1, buttocks: -0.015,
  upperArm: 1, elbow: 1, forearm: 1, wrist: 1, hand: 0.9,
  thigh: 1, knee: 1, calf: 1, ankle: 1, footLength: 0.87, footWidth: 0.9
};
// Places on his skin pulled by hand (the editor's points), both sides alike:
// [x, y, z (his left side, as sculpted), moved by x, y, z, how far round it the skin comes along] (m)
const HERO_POINTS = [
  [0, 1.5499, 0.0782, 0, -0.0115, -0.0011, 0.045],
  [0.0833, 1.6402, 0.0184, -0.0038, 0.0001, -0.0001, 0.06]
];
// His skin moved by hand, place by place (the editor's sculpting tools): how far each place on his left half goes, both sides
// alike, packed by packMoves ('': nowhere)
const HERO_SCULPT = { moves: '' };
// (exactly as sculpted)
const HERO_SHAPE_DEFAULT = Object.fromEntries(Object.keys(HERO_SHAPE).map((k) => [k, ['neckHeight', 'traps', 'pecs', 'lats', 'belt', 'buttocks'].includes(k) ? 0 : 1]));

const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// A value that goes smoothly through [where, value]...
const along = (keys, x) => {
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const [[a, p], [b, q]] = [keys[i], keys[i + 1]];
  return p + (q - p) * ease(a, b, x);
};
const hump = (x, half) => Math.exp(-((x / half) ** 2));

// Where his joints are, standing (m): his shoulders' distance from his middle, and how much higher his head sits
const shapedShoulder = (shape, root) => root * shape.shoulderWidth;

// `at`: his points (x, y, z, ...) as sculpted; `bones`, `weights`: four to a point, numbered as in hero-body.js.
// `frame`: { arm, leg (rad out from hanging, sculpted), root (his shoulder joint's x) }. Gives his points in shape
function shapePoints(at, bones, weights, shape, frame) {
  const S = shape;
  return stretchPoints(at, bones, weights, {
    ...S, shoulderOut: shapedShoulder(S, frame.root) - frame.root,
    trunk: [[0.93, S.hipWidth, S.hipDepth], [1.1, S.waistWidth, S.waistDepth], [1.3, S.chestWidth, S.chestDepth], [1.43, S.shoulderWidth, 1], [1.505, S.neckWidth, S.neckDepth]],
    arm: [[0.09, S.deltoids], [0.17, S.upperArm], [0.24, S.upperArm], [0.3, S.elbow], [0.38, S.forearm], [0.45, S.forearm], [0.53, S.wrist]],
    leg: [[0.26, S.thigh], [0.42, S.knee], [0.52, S.calf], [0.63, S.calf], [0.78, S.ankle]]
  }, frame);
}

// The same, by tables: `trunk` [height, width, depth (front to back)], `arm` and `leg` [how far down it from the joint,
// width, depth (as the width, if there's none)], all shares; and the rest as in HERO_SHAPE
function stretchPoints(at, bones, weights, S, { arm, leg, root }) {
  const n = at.length / 3, out = new Float32Array(at.length);
  const SHOULDER_Y = 1.43, SHOULDER_Z = -0.015, HIP_X = 0.09, HIP_Y = 0.92, WRIST = 0.545, ANKLE = 0.84;
  const table = (rows) => [rows.map((r) => [r[0], r[1]]), rows.map((r) => [r[0], r[2] ?? r[1]])];
  const [widths, depths] = table(S.trunk), [armWide, armDeep] = table(S.arm), [legWide, legDeep] = table(S.leg);
  const turn = (a) => [Math.cos(a), Math.sin(a)], [ca, sa] = turn(arm), [cl, sl] = turn(leg);
  const { shoulderOut } = S;
  for (let v = 0; v < n; v++) {
    let onArm = 0, onLeg = 0, onHand = 0, onFoot = 0;
    for (let q = 0; q < 4; q++) {
      const b = bones[v * 4 + q], w = weights[v * 4 + q];
      if ((b >= 3 && b <= 6) || b === 18 || b === 19 || (b >= 47 && b <= 50)) onArm += w;
      else if (b >= 25 && b <= 46) { onArm += w; onHand += w; }
      else if (b === 15 || b === 16) onArm += w * 0.5;
      else if (b === 7 || b === 8 || b === 11 || b === 12 || b === 20 || b === 21) onLeg += w;
      else if (b === 9 || b === 10 || b === 13 || b === 14) { onLeg += w; onFoot += w; }
      else if (b === 22 || b === 23) onLeg += w * 0.5;
    }
    const side = at[v * 3] < 0 ? -1 : 1, x = at[v * 3] * side, y = at[v * 3 + 1], z = at[v * 3 + 2];
    // His trunk, neck and head
    const over = y + (z + 0.01) * 0.6, head = ease(1.562, 1.61, over); // (his jaw is his head's, the back of his neck level with it isn't)
    const w = along(widths, y), d = along(depths, y);
    let tx = x * (w + (S.headWidth - w) * head), tz = -0.01 + (z + 0.01) * (d + (S.headDepth - d) * head);
    let ty = y + S.neckHeight * ease(1.45, 1.56, y + (z + 0.01) * 0.3) + (y - 1.55) * (S.headHeight - 1) * head;
    ty += S.traps * hump(x - 0.075, 0.05) * hump(y - 1.49, 0.045);
    tz += S.pecs * hump(x - 0.08, 0.075) * hump(y - 1.35, 0.065) * ease(0.02, 0.08, z);
    // (his lats: the sides of his back, from under his arms down to his waist, in or out, and his ribs beside them. Not his chest)
    tx += S.lats * hump(y - 1.265, 0.06) * (x / 0.15) * ease(0.09, 0.02, z);
    // (and his sides at the belt, over his hip bones: between what the waist's width moves and what the hips' does)
    tx += S.belt * hump(y - 1.045, 0.05) * (x / 0.12);
    tz -= S.buttocks * hump(x - 0.075, 0.08) * hump(y - 0.92, 0.085) * ease(-0.02, -0.08, z);
    // An arm: out from the line down its middle
    let ax = x, ay = y, az = z;
    if (onArm > 0) {
      const u = ca * (x - root) + sa * (y - SHOULDER_Y), h = -sa * (x - root) + ca * (y - SHOULDER_Y), f = z - SHOULDER_Z;
      const wide = along(armWide, -h), deep = along(armDeep, -h), hand = Math.min(1, onHand);
      const u1 = u * (wide + (S.hand - wide) * hand), f1 = f * (deep + (S.hand - deep) * hand), h1 = h + (h + WRIST) * (S.hand - 1) * hand;
      ax = root + shoulderOut + ca * u1 - sa * h1; ay = SHOULDER_Y + sa * u1 + ca * h1; az = SHOULDER_Z + f1;
    }
    // A leg
    let lx = x, ly = y, lz = z;
    if (onLeg > 0) {
      const u = cl * (x - HIP_X) + sl * (y - HIP_Y), h = -sl * (x - HIP_X) + cl * (y - HIP_Y);
      const wide = along(legWide, -h), deep = along(legDeep, -h), foot = Math.min(1, onFoot) * ease(ANKLE - 0.05, ANKLE, -h);
      const u1 = u * (wide + (S.footWidth - wide) * foot);
      lz = z * (deep + (S.footLength - deep) * foot);
      lx = HIP_X + cl * u1 - sl * h; ly = HIP_Y + sl * u1 + cl * h;
    }
    const trunk = 1 - onArm - onLeg;
    out[v * 3] = (tx * trunk + ax * onArm + lx * onLeg) * side;
    out[v * 3 + 1] = ty * trunk + ay * onArm + ly * onLeg;
    out[v * 3 + 2] = tz * trunk + az * onArm + lz * onLeg;
  }
  return out;
}

// His skin with the pulled places pulled: `out` is moved, by where each point was sculpted (`at`)
function pullPoints(at, out, pulled) {
  for (const [px, py, pz, dx, dy, dz, reach] of pulled) {
    if (!(reach > 0)) continue;
    const middle = Math.abs(px) < 1e-4;
    for (const side of middle ? [1] : [1, -1]) {
      for (let v = 0; v < at.length; v += 3) {
        const x = at[v] - px * side, y = at[v + 1] - py, z = at[v + 2] - pz, d = (x * x + y * y + z * z) / (reach * reach);
        if (d >= 1) continue;
        const t = (1 - d) ** 2;
        if (!middle) out[v] += dx * side * t;
        out[v + 1] += dy * t; out[v + 2] += dz * t;
      }
    }
  }
  return out;
}

// The shoulder of a raised arm. The muscle over it lifts the arm by getting shorter, so it bunches up: round over the joint, a
// dip where it ends halfway down the arm, and the biceps and triceps swelling out again below. Skin that only follows bones
// does none of that (his arm was an even cone from his neck to his elbow). So this is how far each point goes out from the
// middle of its arm as the arm's raised: [how far down the arm (m), over how much of it (m), how far out (m), how much nearer
// the shoulder it is at the front and the back than on top (m)]
const RAISED = [[0.05, 0.046, 0.0105, 0.01], [0.138, 0.03, -0.004, 0.035], [0.2, 0.036, 0.004, 0.02], [-0.045, 0.024, -0.0035, 0]];
// (all round the arm but underneath, where it's soft and hangs: full to here, nothing from there on, rad from the top)
const RAISED_ROUND = [1.25, 2.3];
function raisedShoulder(at, side, frame) {
  const out = new Float32Array(at.length), c = Math.cos(frame.arm), s = Math.sin(frame.arm);
  for (let v = 0; v < at.length; v += 3) {
    const x = at[v] * side - frame.root, y = at[v + 1] - 1.43, f = at[v + 2] + 0.015, u = c * x + s * y, down = s * x - c * y, r = Math.hypot(u, f);
    if (at[v] * side <= 0 || down < -0.12 || down > 0.32 || r < 1e-4) continue;
    const round = Math.abs(Math.atan2(f, u)), t = Math.min(1, Math.max(0, (RAISED_ROUND[1] - round) / (RAISED_ROUND[1] - RAISED_ROUND[0]))), share = t * t * (3 - 2 * t);
    let far = 0;
    for (const [where, over, much, nearer] of RAISED) far += much * Math.exp(-(((down - where + nearer * Math.min(1, round / 1.6) ** 2) / over) ** 2));
    far *= share;
    const du = far * u / r;
    out[v] = side * c * du; out[v + 1] = s * du; out[v + 2] = far * f / r;
  }
  return out;
}

// The places on one half of his skin (`at`: as sculpted): for every point of it, which place it's at (`of`) and on which side
// (1 his left, -1 his right); and the first point at each (`first`). Points in the same place, and both sides, share theirs, so
// that whatever is done to a place his skin stays closed and he stays even
function skinHalf(at) {
  const n = at.length / 3, of = new Uint16Array(n), side = new Int8Array(n), first = [], seen = new Map();
  for (let v = 0; v < n; v++) {
    side[v] = at[v * 3] < 0 ? -1 : 1;
    const key = `${at[v * 3] * side[v]},${at[v * 3 + 1]},${at[v * 3 + 2]}`;
    if (!seen.has(key)) { seen.set(key, first.length); first.push(v); }
    of[v] = seen.get(key);
  }
  return { of, side, first };
}
// Moves every place of `out` by its own `moves` (x out from his middle, y, z: m)
function movePoints(half, out, moves) {
  for (let v = 0; v < half.of.length; v++) {
    const o = half.of[v] * 3;
    out[v * 3] += moves[o] * half.side[v]; out[v * 3 + 1] += moves[o + 1]; out[v * 3 + 2] += moves[o + 2];
  }
  return out;
}
// ...as text and back: 0.02 mm to a step, two bytes each (runs of nothing are told by how long they are)
const MOVE_STEP = 0.00002;
function packMoves(moves) {
  const words = [];
  for (let i = 0; i < moves.length;) {
    const v = Math.max(-32000, Math.min(32000, Math.round(moves[i] / MOVE_STEP)));
    if (v) { words.push(v); i++; continue; }
    let run = 0;
    while (i < moves.length && run < 32767 && !Math.round(moves[i] / MOVE_STEP)) { run++; i++; }
    if (i < moves.length) words.push(0, run);
  }
  return btoa(words.map((w) => String.fromCharCode(w & 255, (w >> 8) & 255)).join(''));
}
function unpackMoves(text, places) {
  const out = new Float32Array(places * 3), bytes = atob(text);
  for (let b = 0, i = 0; b + 1 < bytes.length && i < out.length; b += 2) {
    const w = ((bytes.charCodeAt(b) | (bytes.charCodeAt(b + 1) << 8)) << 16) >> 16;
    if (w) out[i++] = w * MOVE_STEP;
    else { b += 2; i += bytes.charCodeAt(b) | (bytes.charCodeAt(b + 1) << 8); }
  }
  return out;
}

export { raisedShoulder, HERO_SCULPT, movePoints, packMoves, skinHalf, unpackMoves, HERO_POINTS, pullPoints, HERO_SHAPE, HERO_SHAPE_DEFAULT, shapePoints, shapedShoulder, stretchPoints };
