// js/hero-shape.js
// Spider-Man's build: how his sculpted skin (hero-mesh.js) is stretched into shape. Shaped in body-editor.html.
//
// Every point of it is moved by a smooth function of where it is and which bones it goes with, and of nothing else: two points
// in the same place always move together, so no setting can open his skin. The suit stretches along with it.

// His versions, to pick from in the game: each a body and the suit cut for it, saved together (versions/<id>.json;
// body-editor.html makes them, tools/apply-editor-save.mjs puts them here). `savedAt`: which save of it this is
const HERO_VERSIONS = [
  { id: 'skinny-one', name: "Skinny one", savedAt: "2027-01-02T07:13:50.000Z" },
  { id: 'ultimate-round-eyes', name: "Ultimate, round eyes", savedAt: "2026-12-30T17:20:12.883Z" }
];
// ...and the one he is until another's picked: the body below, and SUIT_STYLE (js/pedestrians.js)
const HERO_VERSION = HERO_VERSIONS.find((v) => v.id === 'skinny-one');
// Shares of the size he was sculpted at (1), or metres added to it (0). `muscle`: how much more of it than he was sculpted with
// (0: none; see TRUNK_MUSCLES)
const HERO_SHAPE = {
  headWidth: 0.975, headHeight: 1.01, headDepth: 1.02,
  neckWidth: 1.03, neckDepth: 1.075, neckHeight: 0.006,
  shoulderWidth: 1.045, traps: -0.005, deltoids: 1.04, shoulderFlex: 1,
  chestWidth: 1.06, chestDepth: 0.965, chestFlex: 1, pecs: 0.004, lats: -0.011,
  waistWidth: 1, waistDepth: 0.985, belt: 0, hipWidth: 1, hipDepth: 1.01, buttocks: -0.015,
  upperArm: 1.05, elbow: 1.07, forearm: 1.06, wrist: 1.15, hand: 0.985,
  thigh: 1.03, knee: 1.05, calf: 1.05, ankle: 1.1, footLength: 0.945, footWidth: 0.98,
  muscle: 1
};
// Places on his skin pulled by hand (the editor's points), both sides alike:
// [x, y, z (his left side, as sculpted), moved by x, y, z, how far round it the skin comes along] (m)
const HERO_POINTS = [
];
// His skin moved by hand, place by place (the editor's sculpting tools): how far each place on his left half goes, both sides
// alike, packed by packMoves ('': nowhere)
const HERO_SCULPT = { moves: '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z//AAFsBLQCcAG4BugCaAFMBUgAAADAA+ADoAI4AAAAJALEAjADb/aIAdwDz/a8AkgDQ/TIABwAF/wAABgCuAQEBHf8AAAwAKQHuAJsA+AC1AFAAAAAMACkAKQAUABUA//8AABYAnQB2ACAAAABRAPz////8/wAACQAHAAIA9v8AAAMAAwAAAAEA/f8AADkA/v////v///8AAAEA9P8aACUA9P8AAAMABAAAAAEA7v8AAHsAeQBfADkAZwA9ADQAAQAiANX/oP+bAEL+CAATAP3/AAASABAAAQDd/xIAAAACAAYAAAAFAAYAAgABAAgADgDx/wMAAQACAAAABgDRAGwAmAC1ACoAUADTAHYAoQCnAA8AQgDfAH8AqQBJARYB6gDDANoAdf7EAAcB9v7CAMgAP/7/AKYAyAAiAc0A3gDVAOn/+P/GAP//AAABAKsAp//t/68Awv/p/+EAuf/l/9wAMAFF/+IAPAFh/5gAAAACAL4A+f8iAD0AFgAV/wkA5f/I/wAAdQDz/xcAIgAGAAYA//9FAAQAyQAAAAEAAwAuAD8AAwCPAAgAAAABAB0AbwCyAFH8AgCcAHb7HAAAAAIARAAAAAIALgBs/6n/DwAAAAIADAAAAAIACAAAAAIAWAAAAAIANAAAAAIAGgAEAOr/AwAAAAIAAgBkAHH8OgCAAHT84P+J/5X/FwAAAAIAKgAAAAIAMQAAAAIAfADH/+v/BQAEAAAAAQAQAAMAFgA5AKUA9v4AAE8A9//6/wAAAQD+////AAABAPf/+v8AAAEA/v///wAAAQDi/+7//v/M/+D/AAAGANL/Nv5k/9T/6P1P/wYAyP10/8X/rv5v/wAADQDt//X/CwDE/+D/AgCN/8H/AAABAMX/3P///6v/zP/+/wP/j////5b/wf/8//D+hv/2/4/9FP/////85/75//z9OP/5/0j+Tv/+/0P/3v/E/6L+X//e/339G/+z/8b+j/8AAAMADQAw/eP+OwCM/+r/AAABANr/6f8AAAEA4f/t////0f/j////yf/e/xMAgPy1/vn/V/0D/wEABP3p/vv/iv5X//r/V/5P////h/+0//7/lP+3//3/K/+W////mP/A////lP++////s//R////r//O////uv/V////sP/P////sP/P////tP/R////v//Y////xf/c////zf/h////yv/f////0v/k////w//b////vv/X//7/q//M////vP/W////w//a////v//Y////vP/U//f/g/0t/8b/2/6E/7v/A/9S/8z/Cv+0/woAqv+m/7r/mv1J/6D//f1n/47/FP+H/8//+f6s////wv/a////xf/c//n/Zv49/33/f/+B/+3/fv9k//j/Tf8m/93/+v5a/+P/1//1/vr/sP/O//j/rf/M/+r/nf+z/7D/ff/c/+z/k/82/+b/xf9M/w0Alv+D/8j/Vf/O//v/p/9B//z/qv/Z/+L/gv+2////vf/X////u//W////sv/Q/wAAAQC0/9D///+p/8n/CwCQ/3f/9/+v/7r//f+i/8r///+1/9L/AAABAKv/yv///6r/y////8T/2////8X/3P///8r/3////8b/3f///7L/0P///6X/yP///8b/3f///8f/3f///8r/3/8AAAEA9P/5/wAAAQD6//z/AAABAOT/7////8z/4P///8f/3f8AAAEA1P/l////0v/k/wAAAwC9AKIA2f0AAAEA3v/r/wAAAQDh/+3/AAABAOD/7f8YAAcAP/8SADwAzP4AAA0AmgDZ/gAAAQC1AFP+RwDCAIj+PgACANX/KwALAMn/YwCA/9H/VQDXAEz/gwAZ/6v/egAXAEsAAgE4AboAIQETAdMAaQAWAVcAuwAwAYgASwD0APX/dACU//D/+wDWAM8AIwHWAOQAFwHFANwAAQFRAeMAFwFGAeQASQEeAe4AAAAJAOYARwGW/0oBEAHuAAAAAwAHAAwAu/8AAAMA8P4oACkAWP8EAAIAdP8AAAIAIv8AAAIAmf/3//D/TQB7AHsAs/8EAAIAAAAGAMv/AAACAP//BQAXAGEAAQCtAAwAAAACAA8AAAACABIAAQAVAPz/gP/E/3kAAAACAGIAAAACADkAAAACAEEAAAACAC8AAAACAIsAAAACAI4AAAAIACoAewDT/l4Alv8x/3MA5P++/moAXQBc/gcAAAACAB0AAAAFAAYAAAABAAEAHgAAAAIADQAAAAIABQAAAAIABwAAAAIABwAAAAIACgABAA0AAAADAGcAogDx/RIAAAACAAYAAAACAAMAAQACAAYAAQACAJgAAAACAAcAmv8ZAAUABgAGADcAAgCWAGYAAgDnAB0AAAACAEQAAAACAAoAAAACAAwAAAACAA8AAAACADQAAAACAFgAAAACABoABADq/xgAAAACACoAAAACADIAAQD//xEAAwAcAAQAAgABAAAAAwDI//j+V//v/wf/H//h/1n/FwD5/6f/WP/j/6X/r/8AAAEArf/I/w8AzP+D////p//K/xgABgBA/xIAPADN/j4AAgDV/ysACwDJ//P/AAACAN7/AAACANj/AAACAKv/AAACAHX/AAACAJH/AAACANf/AAACAAoA/f/k/y8A0//y/9j/8v/C//3/IgDZ/+T/GQDU/8T/3//C/w0AFQDI/3r/8wBh/+L+VwAi/6v+AAACAIf+AAACAIr+AQD+/8v+///u/zv/BADg/1r/XgBPAK7/sgCi/5P/hgDn//n/k//2//v/XP/w//7/yf/7/9v/qP/G/+P/QgC1/ywAHwAnAOz/CADY//L/+v/c/xAAFADt/wUA0v/w/wIAAAABAP//AgAAAAIA/v8NAPr/BAAkAOr/+P8AAAEA2f/2//r/3/8JABgA+P8LAEYA/P/u/wMA2P///wAAAgDf/wAAAgDv/wAAAQABALX/RQCd/4f/KACK/87/BwDC/9j/AQC//+7///8AAAEA7P+x//j/7P8AAAIA3v8AAAIA+f8AAAIA6v8BAPb/2v8ZAMn/0v8qAKv/5/8hAOn/uf9NAJP/0f8OALn/wP8AAAIAZP8AAAIAnv8AAAIA4f/7////zP8IANr/yP8KAAkAk/8AAAEA8/+m/wcA+f83/wMA/f+R/wAAAgAJ/wAAAgCh/wAAAgBL/wAAAgAl/7v/U/8AAAEA6v9H/zn/AAACAMn/+//K/wAAAQD3/7D/AwD+/67/AAABAOD/nv95/+3/o//W/wAAAgDW/wAAAgDl//7/AgDn//7////q/////P/q/+n/AgD3//X/3P/q/83/AQDz/+b/r//t/6j/BQDU/wAAAgDT/wAAAgDU/wAAAgDZ/93/eP/2/wAAAgDc/wAAAgDY/wAAAgDX/wAAAgD3/+7+5v/w/+L+5f/5/2H+2P/6/8D+4f/5/x7+0v///wAAAgD//wAAAgDy/wAAAgDn/wAAAgD//wAAAgDK//z/wv8HAPr/y/8AAAEAmP7e/9P/AAACAP3/AAABAOb/AAABAAIA7f8TAAEA1//7/wIA1P///wAAAQDj//v/n//3//v/AAACAPj/AAADAAEA9/8AAAEAAQD6/wAAAQABAPj/AQAAAAIAAgAAAAYAAwDy/wAAAQACAPb/AAABAAIA8/8AAAEAAgD1////AwDv/wEAAAAlBAIAAAABAP//AAB0AQEAAABVAP//AACoAP//AABKAKn/AAACANT/AAACAI7/AAACAHT/AAACAPP/8v/R//H//P+6/8T/GAC6/woAFwDm/w8A+v/V/wcAyv/h/8z+/f/t/zz/BQDe//L/rf/4////DADt/9r/8v/K/+r/CwDB/67/AgCj/7T/4P+X//X/GgDh//3//v/w/wEAAQD3/wEAIAACAP3/EQAFAAIAAAABAP//NwDZ//n/5v/9/8P/9/8LAOL//P9cAN7/vv/K/5D//P8FAOn/AAADAN3/AAACANb/AAACAPf/AAACAPH/BAD+/+P/AAACAJT/RAB4/6r/DgCQ/6H/DQCf/27/JgB5//D/AAACANz/AAACAOj/AAACAO3/8v///9z/6P+W/8L/+f+H/8n/JQB9/9n/HACo/6z/BwCB/6T/RQBp/7v/AAACAJr/AAACAGL/AAACAOr/DgCz/9D/DgDE/9b/GADg/5X/AQDq/6b/EgD6/zf/AwD8/4//AAACAAn/AAACAJ3/AAACAEn/AAACAB//u/9R/zj/AAACAK7/+f+8/2r/7P+e/9j/AAACANj/AAACAOj/+v8EAO3/+v/2/+v/4P8OAPb/5//M//H/wP8VAOn/tv+x/83/TwCF/9f/AAACANn/AAACANP/AAACAPH/WP/w//3/n//3/wEAlP/2//f/TP7W//D/+f7n////5P3M/+P/AAACAO3/AAACAAIAAAACAAIAAAACAOr/BQDQ/+//DADQ/wEA///o/wIADgDT/wEA/v/o//3/AgDw//7/AQD0//7/AgD0/wIABgD6/wEAAAABAP//AQAAAAMAAQD4//3/AgDs//3/AgDv//z/AwDv//3/AgDy//7/AgDr/wAAjwD//wAACQABAJz/9v8BAAAABAD//wEAAAAEAP7/AAACAP//AAACAP//AAACAP//AAACAP7/AAACAP7/AAABAAEA/f8AAAEAAQD7/wAAAgD5/wAAAgD2/wAAAgD1/wAAAgD2/wAAAgD2/wAAAQABAPj///8BAPn///8BAPv///8BAPz/AAACAP3/AAACAP3/AAACAP7/AAACAP7/AAACAP7/AQAAAAUAAQAAAAIAAQAAAAIAAQCs/t/////F/cn////m/c3/AQBI/+7/AQD//wAAAQABAAAAAgABAAAABQAEAAAAAgACAAAAAgACAAAAAgACAAAAAgACAAAAAgABAAAAAgABAAAAAgABAAAADQD//wAAAgD//wAACQABAAAAAgABAAAAAgABAAAAAgABAAAAAgABAAAAAgABAAAAAgABAAAAAgAFAAAABQABAAAAAgABAAAAAgABAMz/+/8BAO3+5v8AAAEAYP7Y/wAAAQAS/tH/AAABAD3+1f8BALb+4P8AAAEA1//8/wAABQABAAEAAAABAAMAAgAAAAEAAgADAAAAAgAGAAAAAgAGAAAAAgAGAAAAAgAGAAAAAgAFAAAAAgAEAAAAAgADAAAAAgACAAAAAgACAAAAAgABAAAACwABAAAAAgABAAAAAgACAAAAAgADAAAAAgAEAAAAAgAEAAAAAgAFAAAAAgAFAAAAAgAGAAAAAgAFAAAAAgADAAAAAgACAAAAAQABAAEAAAABAAIAAAAHAMT/+v8AAAEAI//r/wAAAQDu/ub/AAABAD3/7f8DAAAAAQAlAAQAAAABACAABgAAAAEAGQD2/wAAAQANAO//AQADAPz/AQD//wwAAAACAAwAAAACAAsAAAACAAsAAAACAAoAAAACAAkAAAACAAcAAAACAAYAAAACAAQAAAACAAMAAAACAAIAAAACAAEAAAAFAAEAAAACAAIAAAACAAMAAAACAAQAAAACAAUAAAACAAcAAAACAAgAAAACAAkAAAACAAoAAAACAAsAAAACAAsAAAACAAsAAAACAA8AAAABAAEA9f8BAAAAAQDz/wEABQD3/wAAAQALAAUAAAABABkABAAAAAEAHQADAAAAAQAlAAQAAAABAHoAAQAAAAEAfwAFAAAAAQB4AAcAAAABAIYACQAAAAEAcABp/wQADADB/wIAAQDb/wEA//8PAAAAAQABAA4AAAABAAIADQAAAAEAAwAMAAAAAQAEAAsAAAABAAUACgAAAAEABgAJAAAAAQAGAAgAAAABAAYABwAAAAEABAAGAAAAAQADAAQAAAABAAEAAwAAAAIAAQAAAAUAAQAAAAIAAwAAAAIABAAAAAEAAQAGAAAAAQACAAcAAAABAAQACAAAAAEABQAJAAAAAQAGAAoAAAABAAYACwAAAAEABQAMAAAAAQAEAA0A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' };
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
  [0.375, 0.028, 0.008, 0.072, 0.045, 0.004, 0.0015], // forearm, on the thumb's side
  [0.375, -0.05, -0.01, 0.072, 0.045, -0.004, 0] // ...and the little finger's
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
