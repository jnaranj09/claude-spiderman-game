// js/hero-shape.js
// Spider-Man's build: how his sculpted skin (hero-mesh.js) is stretched into shape. Shaped in body-editor.html.
//
// Every point of it is moved by a smooth function of where it is and which bones it goes with, and of nothing else: two points
// in the same place always move together, so no setting can open his skin. The suit stretches along with it.

// His versions, to pick from in the game: each a body and the suit cut for it, saved together (versions/<id>.json;
// body-editor.html makes them, tools/apply-editor-save.mjs puts them here). `savedAt`: which save of it this is
const HERO_VERSIONS = [
  { id: 'skinny-one', name: "Skinny one", savedAt: "2026-12-31T04:49:58.000Z" },
  { id: 'ultimate-round-eyes', name: "Ultimate, round eyes", savedAt: "2026-12-30T17:20:12.883Z" }
];
// ...and the one he is until another's picked: the body below, and SUIT_STYLE (js/pedestrians.js)
const HERO_VERSION = HERO_VERSIONS.find((v) => v.id === 'skinny-one');
// Shares of the size he was sculpted at (1), or metres added to it (0). `muscle`: how much more of it than he was sculpted with
// (0: none; see TRUNK_MUSCLES)
const HERO_SHAPE = {
  headWidth: 0.96, headHeight: 1, headDepth: 1,
  neckWidth: 0.94, neckDepth: 1, neckHeight: 0,
  shoulderWidth: 1, traps: -0.005, deltoids: 1, shoulderFlex: 1,
  chestWidth: 1, chestDepth: 0.9, chestFlex: 1, pecs: 0.004, lats: -0.011,
  waistWidth: 0.96, waistDepth: 0.93, belt: 0, hipWidth: 0.98, hipDepth: 1, buttocks: -0.015,
  upperArm: 1, elbow: 1, forearm: 1, wrist: 1, hand: 0.9,
  thigh: 1, knee: 1, calf: 1, ankle: 1, footLength: 0.87, footWidth: 0.9,
  muscle: 1
};
// Places on his skin pulled by hand (the editor's points), both sides alike:
// [x, y, z (his left side, as sculpted), moved by x, y, z, how far round it the skin comes along] (m)
const HERO_POINTS = [
];
// His skin moved by hand, place by place (the editor's sculpting tools): how far each place on his left half goes, both sides
// alike, packed by packMoves ('': nowhere)
const HERO_SCULPT = { moves: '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AABPAPf/+v8AAAEA/v///wAAAQD3//r/AAABAP7///8AAAEA4v/u//7/zP/g/wAABgDS/zb+ZP/U/+j9T/8GAMj9dP/F/67+b/8AAA0A7f/1/wsAxP/g/wIAjf/B/wAAAQDF/9z///+r/8z//v8D/4////+W/8H//P/w/ob/9v+P/RT//////Of++f/8/Tj/+f9I/k7//v9D/97/xP+i/l//3v99/Rv/s//G/o//AAADAA0AMP3j/jsAjP/q/wAAAQDa/+n/AAABAOH/7f///9H/4////8n/3v8TAID8tf75/1f9A/8BAAT96f77/4r+V//6/1f+T////4f/tP/+/5T/t//9/yv/lv///5j/wP///5T/vv///7P/0f///6//zv///7r/1f///7D/z////7D/z////7T/0f///7//2P///8X/3P///83/4f///8r/3////9L/5P///8P/2////77/1//+/6v/zP///7z/1v///8P/2v///7//2P///7z/1P/3/4P9Lf/G/9v+hP+7/wP/Uv/M/wr/tP8KAKr/pv+6/5r9Sf+g//39Z/+O/xT/h//P//n+rP///8L/2v///8X/3P/5/2b+Pf99/3//gf/t/37/ZP/4/03/Jv/d//r+Wv/j/9f/9f76/7D/zv/4/63/zP/q/53/s/+w/33/3P/s/5P/Nv/m/8X/TP8NAJb/g//I/1X/zv/7/6f/Qf/8/6r/2f/i/4L/tv///73/1////7v/1v///7L/0P8AAAEAtP/Q////qf/J/wsAkP93//f/r/+6//3/ov/K////tf/S/wAAAQCr/8r///+q/8v////E/9v////F/9z////K/9/////G/93///+y/9D///+l/8j////G/93////H/93////K/9//AAABAPT/+f8AAAEA+v/8/wAAAQDk/+/////M/+D////H/93/AAABANT/5f///9L/5P8AAAMAhwFWAQz8AAABAN7/6/8AAAEA4f/t/wAAAQDg/+3/GAAHAD//EgA8AMz+AAANAAEBCv4AAAEAzP5I/HT/m//P/T4AAgDV/ysACwDJ/2MAgP/R/wsAXwCO/4MAGf+r/4IAi//e/6AD9AI9BF0C0wGmAwgCKgLXArcDMAPHBGEAfQGyAJAAGP+q/4gBwwAaAjQBtAC1ASkBpgCgAWQCzgbLB1sCegZQB7cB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' };
// (exactly as sculpted)
const HERO_SHAPE_DEFAULT = Object.fromEntries(Object.keys(HERO_SHAPE).map((k) => [k, ['neckHeight', 'traps', 'pecs', 'lats', 'belt', 'buttocks', 'muscle'].includes(k) ? 0 : 1]));

const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// A value that goes smoothly through [where, value]...
const along = (keys, x) => {
  let i = 0;
  while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const [[a, p], [b, q]] = [keys[i], keys[i + 1]];
  return p + (q - p) * ease(a, b, x);
};
const hump = (x, half) => Math.exp(-((x / half) ** 2));

// His muscles, one by one, for more or less of them (`muscle`: 1 is a bit more than he was sculpted with). A thicker arm is only a
// thicker arm: a strong one swells between its joints and is no thicker at them. So each of these fills out where it lies and comes
// to nothing before the elbow, the wrist, the knee, the ankle and the waist. All in m.
// On his trunk: [middle x, y, z, over how much of it x, y, z, how far it swells x, y, z]
const TRUNK_MUSCLES = [
  [0.085, 1.35, 0.115, 0.06, 0.05, 0.07, 0.001, 0, 0.0075], // chest
  [0.075, 1.485, -0.04, 0.045, 0.035, 0.06, 0.001, 0.0045, -0.002], // from his neck out to his shoulder
  [0.095, 1.385, -0.105, 0.055, 0.06, 0.06, 0, 0, -0.0045], // over his shoulder blade
  [0.14, 1.315, -0.045, 0.06, 0.05, 0.06, 0.0045, 0, -0.003] // lats, high up under his arm
];
// On an arm and a leg: [how far down it from the joint, middle out from him and forward, over how much of it down and across, how
// far it swells out from him and forward]
const ARM_MUSCLES = [
  [0.065, 0.042, 0, 0.05, 0.06, 0.008, 0], // deltoid
  [0.175, -0.018, 0.046, 0.05, 0.045, 0, 0.0085], // biceps
  [0.145, -0.005, -0.06, 0.06, 0.045, 0.002, -0.0075], // triceps, behind
  [0.15, 0.03, -0.02, 0.055, 0.04, 0.005, 0], // ...and beside the biceps
  [0.17, -0.065, 0.005, 0.05, 0.035, -0.004, 0], // ...and inside
  [0.37, 0.028, 0.008, 0.055, 0.045, 0.0045, 0.0015], // forearm, on the thumb's side
  [0.37, -0.05, -0.01, 0.055, 0.045, -0.0045, 0] // ...and the little finger's
];
const LEG_MUSCLES = [
  [0.2, 0.01, 0.085, 0.09, 0.05, 0, 0.0055], // thigh, in front
  [0.24, 0.06, 0.015, 0.085, 0.05, 0.0055, 0], // ...outside
  [0.345, -0.03, 0.045, 0.036, 0.035, -0.0025, 0.003], // ...and just above the knee, inside
  [0.23, 0.01, -0.078, 0.085, 0.05, 0, -0.0045], // hamstrings
  [0.52, 0.035, -0.07, 0.052, 0.042, 0.0035, -0.004], // calf, outside
  [0.54, -0.022, -0.065, 0.052, 0.042, -0.0035, -0.0035] // ...and inside
];

// How far an arm's or a leg's muscles take a point of it, `d` down it, `u` out from him and `f` forward: [out, forward]
function swollen(muscles, much, d, u, f) {
  let du = 0, df = 0;
  if (much) for (const [cd, cu, cf, down, across, mu, mf] of muscles) {
    const t = much * hump(d - cd, down) * hump(Math.hypot(u - cu, f - cf), across);
    du += mu * t; df += mf * t;
  }
  return [du, df];
}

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
    if (S.muscle) for (const [cx, cy, cz, wx, wy, wz, mx, my, mz] of TRUNK_MUSCLES) {
      const t = S.muscle * hump(x - cx, wx) * hump(y - cy, wy) * hump(z - cz, wz);
      tx += mx * t; ty += my * t; tz += mz * t;
    }
    // An arm: out from the line down its middle
    let ax = x, ay = y, az = z;
    if (onArm > 0) {
      const u = ca * (x - root) + sa * (y - SHOULDER_Y), h = -sa * (x - root) + ca * (y - SHOULDER_Y), f = z - SHOULDER_Z;
      const wide = along(armWide, -h), deep = along(armDeep, -h), hand = Math.min(1, onHand);
      const u1 = u * (wide + (S.hand - wide) * hand), f1 = f * (deep + (S.hand - deep) * hand), h1 = h + (h + WRIST) * (S.hand - 1) * hand;
      const [du, df] = swollen(ARM_MUSCLES, S.muscle, -h, u, f), u2 = u1 + du;
      ax = root + shoulderOut + ca * u2 - sa * h1; ay = SHOULDER_Y + sa * u2 + ca * h1; az = SHOULDER_Z + f1 + df;
    }
    // A leg
    let lx = x, ly = y, lz = z;
    if (onLeg > 0) {
      const u = cl * (x - HIP_X) + sl * (y - HIP_Y), h = -sl * (x - HIP_X) + cl * (y - HIP_Y);
      const wide = along(legWide, -h), deep = along(legDeep, -h), foot = Math.min(1, onFoot) * ease(ANKLE - 0.05, ANKLE, -h);
      const [du, df] = swollen(LEG_MUSCLES, S.muscle, -h, u, z), u1 = u * (wide + (S.footWidth - wide) * foot) + du;
      lz = z * (deep + (S.footLength - deep) * foot) + df;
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

// His chest with an arm drawn back. That pulls his chest muscle out towards the arm: skin that only follows bones went flat
// there, a sheet from his breastbone to his shoulder. But drawing his elbows back is also what lifts his ribs and squares his
// chest, so it swells. This is how far each point of it comes out, forward and a little up: [middle, out from his breastbone and
// up (m), over how much of it inwards, outwards, up and down (m), how far out (m)]
const DRAWN = [[0.085, 1.37, 0.07, 0.055, 0.066, 0.06, 0.024]], DRAWN_WAY = [0.12, 0.28, 0.95];
function drawnChest(at, side) {
  const out = new Float32Array(at.length);
  for (let v = 0; v < at.length; v += 3) {
    const x = at[v] * side, y = at[v + 1], front = ease(-0.02, 0.05, at[v + 2]);
    if (!front || x < -0.08 || x > 0.24 || y < 1.2 || y > 1.52) continue;
    let far = 0;
    for (const [cx, cy, inner, outer, over, under, much] of DRAWN) far += much * hump(x - cx, x < cx ? inner : outer) * hump(y - cy, y > cy ? over : under);
    far *= front;
    out[v] = side * DRAWN_WAY[0] * far; out[v + 1] = DRAWN_WAY[1] * far; out[v + 2] = DRAWN_WAY[2] * far;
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

export { HERO_VERSION, HERO_VERSIONS, raisedShoulder, drawnChest, HERO_SCULPT, movePoints, packMoves, skinHalf, unpackMoves, HERO_POINTS, pullPoints, HERO_SHAPE, HERO_SHAPE_DEFAULT, shapePoints, shapedShoulder, stretchPoints };
