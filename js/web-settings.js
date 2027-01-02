// What there is to set on the web in web-editor.html: [which number of WEB (js/web-style.js), what it's called, from, to, step, how it's read]
const WEB_GROUPS = [
  { id: 'loose', title: 'Weight and physics', rows: [
    ['weight', 'Weight', 0, 60, 0.5, 'weight'],
    ['air', 'Air resistance', 0, 10, 0.1, 'plain'],
    ['breeze', 'Moved by the air', 0, 30, 0.5, 'plain'],
    ['soft', 'Stiffness', 0, 0.45, 0.01, 'percent']
  ], note: 'The loose web that hangs from his hand. Weight is how hard it falls: 100% falls as fast as he does, 0% floats. Light silk is little weight with a lot of air resistance; a heavy rope is the other way round.' },
  { id: 'tight', title: 'Tight web', rows: [
    ['speed', 'How fast it shoots out', 60, 600, 10, 'speed'],
    ['sag', 'Hangs in a curve', 0, 4, 0.05, 'percent'],
    ['wiggle', 'Wiggle', 0, 0.8, 0.01, 'cm'],
    ['wiggleSpeed', 'Wiggle speed', 5, 90, 1, 'beats'],
    ['wiggleFade', 'Wiggle dies out', 1.5, 20, 0.5, 'dies'],
    ['wiggleWaves', 'Bends in the wiggle', 1, 12, 1, 'count'],
    ['backTime', 'Springs back in', 0.1, 0.9, 0.05, 'seconds'],
    ['backSag', 'Hangs as it springs back', 0, 6, 0.1, 'metres']
  ], note: 'How fast it shoots out changes the game a little too: a slower web catches him later.' },
  { id: 'line', title: 'The line', colours: [['color', 'Colour']], rows: [
    ['at5', 'Thickness at 5 m', 0.2, 5, 0.01, 'pixels'],
    ['at10', '...at 10 m', 0.1, 4, 0.01, 'pixels'],
    ['at15', '...at 15 m', 0.1, 4, 0.01, 'pixels'],
    ['at25', '...at 25 m', 0.05, 3, 0.01, 'pixels'],
    ['at35', '...at 35 m', 0.05, 3, 0.01, 'pixels'],
    ['at50', '...at 50 m', 0.05, 2, 0.01, 'pixels'],
    ['at70', '...at 70 m and on', 0.05, 2, 0.01, 'pixels'],
    ['woundWide', 'Wound threads, how loose', 0, 0.06, 0.001, 'cm'],
    ['woundTurn', 'Length of a turn', 0.1, 2, 0.02, 'metres'],
    ['woundThick', 'Wound threads, thickness', 0, 1.2, 0.05, 'percent'],
    ['knotBig', 'Knots, size', 1, 5, 0.05, 'percent'],
    ['knotEvery', 'Knots, apart', 0.05, 0.6, 0.01, 'cm'],
    ['detail', 'Detail seen up to', 2, 40, 1, 'metres']
  ], note: 'Distances are from the camera: the view says how far off you are, and the steps at work there are lit up here too. 5 m is about beside him, 35 m about where a web sticks. It never gets thicker further away: a step set thicker than the one before it stays as thin as that one. A big drop from one to the next shows as he swings past it. The wound threads and knots thin out little by little up to “Detail seen up to”.' },
  { id: 'end', title: 'End at his hand', rows: [
    ['tail', 'Hangs from his hand', 0, 2.5, 0.05, 'metres'],
    ['frayLong', 'Frayed part', 0.03, 1, 0.01, 'cm'],
    ['frayWide', 'How far it opens', 0, 0.2, 0.005, 'cm'],
    ['frayThreads', 'Loose threads', 2, 10, 1, 'count'],
    ['frayThick', 'Their thickness', 0.15, 1.2, 0.05, 'percent']
  ] },
  { id: 'cone', title: 'Opening at the wall', rows: [
    ['coneWide', 'Width at the wall', 0.03, 1, 0.01, 'across'],
    ['coneUneven', 'Unevenness', 0, 1.6, 0.05, 'percent'],
    ['coneLong', 'Opens this far from it', 0.3, 8, 0.1, 'metres'],
    ['coneShare', '...on a short web', 0.03, 0.4, 0.01, 'ofWeb'],
    ['coneThreads', 'Straight threads', 3, 12, 1, 'count'],
    ['coneRings', 'Curved threads', 1, 9, 1, 'count'],
    ['coneSag', 'How curved they are', 0, 0.6, 0.01, 'percent'],
    ['coneThick', 'Straight, thickness', 0.2, 2, 0.05, 'percent'],
    ['ringThick', 'Curved, thickness', 0.1, 2, 0.05, 'percent']
  ] },
  { id: 'round', title: 'Circle on the wall', rows: [
    ['roundSize', 'Size', 0.1, 2, 0.01, 'across'],
    ['roundUneven', 'Unevenness', 0, 1.6, 0.05, 'percent'],
    ['roundThreads', 'Straight threads', 3, 14, 1, 'count'],
    ['roundTurns', 'Turns around', 1, 8, 1, 'count'],
    ['roundThick', 'Thickness', 0.1, 1.6, 0.05, 'percent'],
    ['roundGaps', 'Missing threads', 0, 0.8, 0.02, 'percent'],
    ['torn', 'Torn after he lets go', 0, 0.75, 0.02, 'percent'],
    ['stays', 'Stays on the wall', 0.5, 20, 0.5, 'seconds']
  ] }
];
const say = (n, d) => n.toFixed(d);
const WEB_UNIT = {
  plain: (v) => say(v, 1), count: (v) => `${Math.round(v)}`, percent: (v) => `${Math.round(v * 100)}%`,
  weight: (v) => `${Math.round(v / 30 * 100)}%`, speed: (v) => `${Math.round(v)} m/s`,
  metres: (v) => `${say(v, v < 1 ? 2 : 1)} m`, across: (v) => `${say(v * 2, 2)} m`, cm: (v) => `${say(v * 100, v < 0.1 ? 1 : 0)} cm`,
  pixels: (v) => `${say(v, 2)} px`, seconds: (v) => `${say(v, 2)} s`, beats: (v) => `${say(v / Math.PI / 2, 1)}/s`, dies: (v) => `${say(3 / v, 2)} s`,
  ofWeb: (v) => `${Math.round(v * 100)}%`
};
// How heavy it is, in one touch
const WEB_WEIGHTS = [
  { id: 'feather', label: 'Feather', set: { weight: 4, air: 5, breeze: 9, soft: 0.06 } },
  { id: 'silk', label: 'Silk', set: { weight: 12, air: 3, breeze: 4, soft: 0.08 } },
  { id: 'game', label: 'As in the game' }, // (whatever that is by now)
  { id: 'rope', label: 'Rope', set: { weight: 32, air: 0.8, breeze: 0, soft: 0.16 } },
  { id: 'cable', label: 'Heavy cable', set: { weight: 55, air: 0.3, breeze: 0, soft: 0.32 } }
];

export { WEB_GROUPS, WEB_UNIT, WEB_WEIGHTS };
