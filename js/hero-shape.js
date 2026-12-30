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
];
// His skin moved by hand, place by place (the editor's sculpting tools): how far each place on his left half goes, both sides
// alike, packed by packMoves ('': nowhere)
const HERO_SCULPT = { moves: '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z////7D/z////7T/0f///7//2P///8X/3P///83/4f///8r/3////9L/5P///8P/2////77/1//+/6v/zP///7z/1v///8P/2v///7//2P///7z/1P/3/4P9Lf/G/9v+hP+7/wP/Uv/M/wr/tP8KAKr/pv+6/5r9Sf+g//39Z/+O/xT/h//P//n+rP///8L/2v///8X/3P/5/2b+Pf99/3//gf/t/37/ZP/4/03/Jv/d//r+Wv/j/9f/9f76/7D/zv/4/63/zP/q/53/s/+w/33/3P/s/5P/Nv/m/8X/TP8NAJb/g//I/1X/zv/7/6f/Qf/8/6r/2f/i/4L/tv///73/1////7v/1v///7L/0P8AAAEAtP/Q////qf/J/wsAkP93//f/r/+6//3/ov/K////tf/S/wAAAQCr/8r///+q/8v////E/9v////F/9z////K/9/////G/93///+y/9D///+l/8j////G/93////H/93////K/9//AAABAPT/+f8AAAEA+v/8/wAAAQDk/+/////M/+D////H/93/AAABANT/5f///9L/5P8AAAMA+gB9AVP/AAABAN7/6/8AAAEA4f/t/wAAAQDg/+3/FgDj//T/EAAAAAEA//8AAA0APwAv/gAAAQCoANH9pP94/8T+MwD6//z/IgAAAAIAVQCA/9H/HQBFAO3/cgAZ/6v/bwCO/9//cAJ4ApYCqwHSAbICrAHtAXECqQKHAgADfQCGAUgBfAAY/6r/EAFyAWQC3wDnAJIB1wDaAIABwgHgAQ0CyAHNAfYBRwEkAZABAAAJAEEBkgWUAjwBIwGmAQAACQDw/igAKQBY/wQAAgB0/wAAAgAi/wAAAgCZ//f/8P9VAGUAFwGz/wQAAgAAAAYAy/8AAAIA/P8BAP7/AAADAAIAAAACAAEAAAAEAP///P+A/8T/SgAAAAIALwAAAAIAFQAAAAIAEgAAAAIADwAAAAIATQAAAAIATQAAAAgABAAVAPL/DwDt//f/EwD6/+n/DwAPAOL/AAAMABEAAAACAAQAAAACAAEAAAACAAEAAAACAAEAAAAIABIAJwDS/wAADABXAAAAAwDv/xgAAAAJAAoAAAACACcAAAACAAIAAAACAAIAAAACAAMAAAACACQAAAACAD8AAAACABQAAAACAAYAAAACAA0AAAACABEAAQD//wAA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AAACAAIAAAACAAIAAAACAAIAAAACAAIAAAACAAEAAAACAAEAAAACAAEAAAANAP//AAACAP//AAAJAAEAAAACAAEAAAACAAEAAAACAAEAAAACAAEAAAACAAEAAAACAAEAAAACAAUAAAAFAAEAAAACAAEAAAACAAEAzP/7/wEA7f7m/wAAAQBg/tj/AAABABL+0f8AAAEAPf7V/wEAtv7g/wAAAQDX//z/AAAFAAEAAQAAAAEAAwACAAAAAQACAAMAAAACAAYAAAACAAYAAAACAAYAAAACAAYAAAACAAUAAAACAAQAAAACAAMAAAACAAIAAAACAAIAAAACAAEAAAALAAEAAAACAAEAAAACAAIAAAACAAMAAAACAAQAAAACAAQAAAACAAUAAAACAAUAAAACAAYAAAACAAUAAAACAAMAAAACAAIAAAABAAEAAQAAAAEAAgAAAAcAxP/6/wAAAQAj/+v/AAABAO7+5v8AAAEAPf/t/wMAAAABACUABAAAAAEAIAAGAAAAAQAZAPb/AAABAA0A7/8BAAMA/P8BAP//DAAAAAIADAAAAAIACwAAAAIACwAAAAIACgAAAAIACQAAAAIABwAAAAIABgAAAAIABAAAAAIAAwAAAAIAAgAAAAIAAQAAAAUAAQAAAAIAAgAAAAIAAwAAAAIABAAAAAIABQAAAAIABwAAAAIACAAAAAIACQAAAAIACgAAAAIACwAAAAIACwAAAAIACwAAAAIADwAAAAEAAQD1/wEAAAABAPP/AQAFAPf/AAABAAsABQAAAAEAGQAEAAAAAQAdAAMAAAABACUABAAAAAEAegABAAAAAQB/AAUAAAABAHgABwAAAAEAhgAJAAAAAQBwAGn/BAAMAMH/AgABANv/AQD//w8AAAABAAEADgAAAAEAAgANAAAAAQADAAwAAAABAAQACwAAAAEABQAKAAAAAQAGAAkAAAABAAYACAAAAAEABgAHAAAAAQAEAAYAAAABAAMABAAAAAEAAQADAAAAAgABAAAABQABAAAAAgADAAAAAgAEAAAAAQABAAYAAAABAAIABwAAAAEABAAIAAAAAQAFAAkAAAABAAYACgAAAAEABgALAAAAAQAFAAwAAAABAAQADQAAAAEAAwAOAAAAAQACAAMAAAABAAMA8v8BACoA0P8CABYACgAAAAEAYQAHAAAAAQCFAAAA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' };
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
