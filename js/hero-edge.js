// Stepping off a roof's edge into a swing: a captured move (Mixamo's "Start Swinging", which Jose picked) on his own joints.
// He throws a web up with one hand, the other takes hold of it too, he leans out till his weight has him, and goes down
// the arc chest first, legs trailing. What's here is that as it was captured, FPS frames of CHANNELS numbers a second, each in
// UNITs: [spine, neck] x 3, [shoulder x 3, elbow] x 2, [hip x 3, knee, ankle] x 2, how his hips turn (a quaternion), and where his
// hips and each ankle are (x to his left, y up from the roof, z ahead). Thrown with his right hand; the other hand's is its mirror image.
// (The file itself isn't in the repo and mustn't be: Mixamo's are free to use in a game, not to hand on)
const FPS = 30, UNIT = 1 / 4000, CHANNELS = 37;
const JOINTS = [['spine', 0, 3], ['neck', 3, 3], ['shL', 6, 3], ['elL', 9, 1], ['shR', 10, 3], ['elR', 13, 1], ['hipL', 14, 3], ['knL', 17, 1], ['ftL', 18, 1], ['hipR', 19, 3], ['knR', 22, 1], ['ftR', 23, 1]];
const TURN = 24, HIPS = 28, FEET = [31, 34];
const CLIP = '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';

const bytes = atob(CLIP), data = new Int16Array(bytes.length / 2);
for (let i = 0; i < data.length; i++) data[i] = bytes.charCodeAt(2 * i) | (bytes.charCodeAt(2 * i + 1) << 8);
const LENGTH = (data.length / CHANNELS - 1) / FPS;
// What he does in the game: without the fighting stance it begins with, and with less of the wait after the throw. From frame `FROM`,
// where one arm reaches out ahead while the other winds up by his shoulder; he throws with that and the first draws back to his hip,
// loaded; then frame `WAIT` runs over `FADE` frames into the one `SKIP` later, where he still stands the same way, and it goes on up to the web
const FROM = 5, WAIT = 15, SKIP = 6, FADE = 3;
const at = new Float64Array(CHANNELS);
// (a joint that turns every way goes from one frame to the next by the shortest turn: its three angles can be far apart for the same arm)
const qa = [0, 0, 0, 1], qb = [0, 0, 0, 1];
function quat(out, c, data) {
  const k = UNIT / 2, x = data[c] * k, y = data[c + 1] * k, z = data[c + 2] * k;
  const c1 = Math.cos(x), c2 = Math.cos(y), c3 = Math.cos(z), s1 = Math.sin(x), s2 = Math.sin(y), s3 = Math.sin(z);
  out[0] = s1 * c2 * c3 + c1 * s2 * s3; out[1] = c1 * s2 * c3 - s1 * c2 * s3; out[2] = c1 * c2 * s3 + s1 * s2 * c3; out[3] = c1 * c2 * c3 - s1 * s2 * s3;
}
function between(data, i, j, c, u) {
  quat(qa, i * CHANNELS + c, data); quat(qb, j * CHANNELS + c, data);
  const same = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3] < 0 ? -1 : 1;
  for (let k = 0; k < 4; k++) qa[k] = qa[k] * (1 - u) + qb[k] * u * same;
  const n = Math.hypot(...qa), [x, y, z, w] = qa.map((v) => v / n), m13 = Math.max(-1, Math.min(1, 2 * (x * z + y * w)));
  at[c + 1] = Math.asin(m13);
  at[c] = Math.atan2(-2 * (y * z - x * w), 1 - 2 * (x * x + y * y));
  at[c + 2] = Math.atan2(-2 * (x * y - z * w), 1 - 2 * (y * y + z * z));
}

// Frame `i` of `data`, `u` of the way to frame `j`, into `at`
function frame(data, i, j, u) {
  for (let c = 0; c < CHANNELS; c++) at[c] = (data[i * CHANNELS + c] * (1 - u) + data[j * CHANNELS + c] * u) * UNIT;
  for (const [, from, count] of JOINTS) if (count > 1) between(data, i, j, from, u);
}
const game = new Float64Array(data.length - (FROM + SKIP) * CHANNELS);
for (let n = 0; n < game.length / CHANNELS; n++) {
  const i = FROM + n, u = Math.max(0, Math.min(1, (i - WAIT) / FADE));
  frame(data, Math.min(i, data.length / CHANNELS - 1), Math.min(i + SKIP, data.length / CHANNELS - 1), u * u * (3 - 2 * u));
  for (let c = 0; c < CHANNELS; c++) game[n * CHANNELS + c] = at[c] / UNIT;
}
// The move `t` seconds in, thrown with his right hand (`side` -1) or his left (1). `out`: { joints: { spine: {x, y, z}, ... }, turn: [x, y, z, w], hips: [x, y, z], feet: [left, right] }. `whole`: as it was captured
function edgeMove(t, side, out, whole = false) {
  const from = whole ? data : game, last = from.length / CHANNELS - 1, f = Math.max(0, Math.min(last, t * FPS)), i = Math.min(last - 1, Math.floor(f));
  frame(from, i, i + 1, f - i);
  const m = side > 0 ? -1 : 1; // (mirrored: left for right, and turns about his upright and over sideways the other way)
  for (const [name, from, count] of JOINTS) {
    const s = name.slice(-1), to = m < 0 && (s === 'L' || s === 'R') ? name.slice(0, -1) + (s === 'L' ? 'R' : 'L') : name, j = out.joints[to];
    j.x = at[from]; j.y = count > 1 ? at[from + 1] * m : 0; j.z = count > 1 ? at[from + 2] * m : 0;
  }
  const n = Math.hypot(at[TURN], at[TURN + 1], at[TURN + 2], at[TURN + 3]);
  out.turn[0] = at[TURN] / n; out.turn[1] = at[TURN + 1] * m / n; out.turn[2] = at[TURN + 2] * m / n; out.turn[3] = at[TURN + 3] / n;
  const put = (to, from) => { to[0] = at[from] * m; to[1] = at[from + 1]; to[2] = at[from + 2]; };
  put(out.hips, HIPS);
  put(out.feet[m < 0 ? 1 : 0], FEET[0]); put(out.feet[m < 0 ? 0 : 1], FEET[1]);
  return out;
}
const edgeShape = () => ({ joints: Object.fromEntries(JOINTS.map(([name]) => [name, { x: 0, y: 0, z: 0 }])), turn: [0, 0, 0, 1], hips: [0, 0, 0], feet: [[0, 0, 0], [0, 0, 0]] });

export { edgeMove, edgeShape, LENGTH as EDGE_LENGTH };
