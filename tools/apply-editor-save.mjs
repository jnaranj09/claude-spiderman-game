// Puts what an editor saved into the game's own tables.
//
//   node tools/apply-editor-save.mjs moves|suit|body|version <save.json> [--write]
//   node tools/apply-editor-save.mjs keep --write      (keeps him as he is in the game as versions/<id>.json)
//
// <save.json> is the editor's saved document ({ moves | style | shape, savedAt }), as fetched from its artifact's
// database (moves/current, suit/current, shape/current). Without --write it only lists what would change. Only the
// numbers are rewritten: the tables' comments and layout stay as they are.
//   moves -> HERO_MOVES in js/spiderman.js (pose-editor.html)
//   suit  -> SUIT_STYLE in js/pedestrians.js (suit-editor.html)
//   body  -> HERO_SHAPE, HERO_POINTS and HERO_SCULPT in js/hero-shape.js (body-editor.html)
//   version -> a body and its own suit in one (versions/<id> in the body editor's database, or versions/<id>.json here):
//            both of those tables at once and HERO_VERSION, and kept as versions/<id>.json. The one in the game now is
//            in its own file already, so going back to it is applying that
import fs from 'node:fs';

const [kind, file, ...flags] = process.argv.slice(2);
const write = flags.includes('--write') || file === '--write';
const raw = kind === 'keep' ? {} : JSON.parse(fs.readFileSync(file, 'utf8'));
const doc = raw.data || raw;
const r4 = (v) => Math.round(v * 10000) / 10000;
const same = (a, b) => Math.abs(a - b) < 5e-5;
let n = 0;

// The text of `const NAME = { ... };` in a source file, and the object it makes
function tableOf(path, name, endMark = '\n};\n') {
  const src = fs.readFileSync(path, 'utf8');
  const start = src.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`no ${name} in ${path}`);
  const end = src.indexOf(endMark, start) + endMark.length;
  const text = src.slice(start, end);
  return { path, src, start, end, text, value: new Function(`${text}; return ${name};`)() };
}
function put(table, text) {
  if (write) fs.writeFileSync(table.path, table.src.slice(0, table.start) + text + table.src.slice(table.end));
}
// Rewrites the number after `key: ` (the first one from `from` on)
function setNumber(text, key, value, from = 0) {
  const re = new RegExp(`(\\b${key}: )-?(?:0x[0-9a-fA-F]+|[0-9.]+(?:e-?[0-9]+)?)`);
  const head = text.slice(0, from), tail = text.slice(from);
  if (!re.test(tail)) throw new Error(`no ${key}`);
  return head + tail.replace(re, `$1${value}`);
}

const SHAPE = 'js/hero-shape.js', versionLine = (id, name) => `const HERO_VERSION = { id: ${JSON.stringify(id).replace(/"/g, "'")}, name: ${JSON.stringify(name)} };`;
const versionIn = (src) => src.match(/const HERO_VERSION = (\{.*\});/);
// Him as he is in the game, as a version's file
function keepVersion() {
  const src = fs.readFileSync(SHAPE, 'utf8'), { id, name } = new Function(`return ${versionIn(src)[1]};`)(), path = `versions/${id}.json`;
  if (!/const HERO_POINTS = \[\s*\];/.test(src)) throw new Error('points pulled by hand can\'t be kept in a version: sculpt them in');
  const text = JSON.stringify({ id, name, shape: tableOf(SHAPE, 'HERO_SHAPE').value, points: [], sculpt: src.match(/const HERO_SCULPT = \{ moves: '([^']*)' \};/)[1], suit: tableOf('js/pedestrians.js', 'SUIT_STYLE').value }, null, 1) + '\n';
  fs.mkdirSync('versions', { recursive: true });
  fs.writeFileSync(path, text);
  console.log('kept as', path);
}
if (kind === 'version') {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(doc.id) || typeof doc.name !== 'string' || !doc.name || doc.name.length > 40 || !doc.shape || !doc.suit || typeof doc.sculpt !== 'string') throw new Error('not a version');
  for (const k of ['shape', 'suit']) if (!Object.values(doc[k]).every(Number.isFinite)) throw new Error(`${k}: not all numbers`);
  const src = fs.readFileSync(SHAPE, 'utf8'), was = versionIn(src), line = versionLine(doc.id, doc.name);
  if (was[0] !== line) { console.log(`${was[1]} -> ${doc.id}, ${doc.name}`); n++; if (write) fs.writeFileSync(SHAPE, src.replace(was[0], () => line)); }
}

if (kind === 'keep') {
  if (!write) throw new Error('keep needs --write');
} else if (kind === 'moves') {
  const saved = doc.moves;
  const src = fs.readFileSync('js/spiderman.js', 'utf8');
  const start = src.indexOf('const HERO_MOVES = {'), end = src.indexOf('const HERO_MOVES_DEFAULT');
  let table = src.slice(start, end);
  const game = new Function(`${table}; return HERO_MOVES;`)();
  const fmt = (a) => `[${a.map(r4).join(', ')}]`;
  for (const name in saved.poses) {
    const pose = game.poses[name];
    if (!pose) { console.log('unknown pose', name); continue; }
    const at = table.indexOf(`    ${name}: {`);
    const stop = Math.min(...[' },\n', ' }\n'].map((e) => table.indexOf(e, at)).filter((i) => i >= 0));
    let block = table.slice(at, stop);
    for (const joint in saved.poses[name]) {
      const a = saved.poses[name][joint], b = pose[joint];
      if (!b) { console.log('unknown joint', name, joint); continue; }
      if (a.every((v, i) => same(v, b[i]))) continue;
      console.log(`${name}.${joint}: ${fmt(b)} -> ${fmt(a)}   (deg ${a.map((v) => Math.round(v * 57.3)).join(', ')})`);
      const re = new RegExp(`(\\b${joint}: )\\[[^\\]]*\\]`);
      // (a lean from the hips is written into a pose only once it has one)
      if (re.test(block)) block = block.replace(re, `$1${fmt(a)}`);
      else if (joint === 'lean') block += `, lean: ${fmt(a)}`;
      else throw new Error(`no ${joint} in ${name}`);
      n++;
    }
    table = table.slice(0, at) + block + table.slice(stop);
  }
  for (const group of ['gait', 'tilt', 'wallRun', 'wallPerch', 'wallZip', 'swing', 'crawl', 'climb', 'zip', 'feel', 'body']) {
    for (const key in saved[group] || {}) {
      const a = saved[group][key], b = game[group][key];
      if (b === undefined) { console.log('unknown', group, key); continue; }
      if (same(a, b)) continue;
      console.log(`${group}.${key}: ${r4(b)} -> ${r4(a)}`);
      table = setNumber(table, key, r4(a), table.indexOf(`\n  ${group}: {`));
      n++;
    }
  }
  if (write) fs.writeFileSync('js/spiderman.js', src.slice(0, start) + table + src.slice(end));
} else if (kind !== 'suit' && kind !== 'body' && kind !== 'version') {
  throw new Error('moves, suit, body, version or keep?');
}
if (kind === 'suit' || kind === 'version') {
  const style = doc.style || doc.suit;
  const table = tableOf('js/pedestrians.js', 'SUIT_STYLE');
  let text = table.text;
  const colours = ['red', 'blue', 'ink', 'lens'];
  const hex = (v) => `0x${Math.round(v).toString(16).padStart(6, '0')}`;
  for (const key in style) {
    const a = style[key], b = table.value[key];
    if (b === undefined) { console.log('unknown', key); continue; }
    const colour = colours.includes(key);
    if (colour ? Math.round(a) === b : same(a, b)) continue;
    console.log(`${key}: ${colour ? hex(b) : r4(b)} -> ${colour ? hex(a) : r4(a)}`);
    text = setNumber(text, key, colour ? hex(a) : r4(a));
    n++;
  }
  put(table, text);
}
if (kind === 'body' || kind === 'version') {
  const table = tableOf('js/hero-shape.js', 'HERO_SHAPE');
  let text = table.text;
  for (const key in doc.shape) {
    const a = doc.shape[key], b = table.value[key];
    if (b === undefined) { console.log('unknown', key); continue; }
    if (same(a, b)) continue;
    console.log(`${key}: ${r4(b)} -> ${r4(a)}`);
    text = setNumber(text, key, r4(a));
    n++;
  }
  put(table, text);
  if (doc.points) {
    const src = fs.readFileSync('js/hero-shape.js', 'utf8'), from = src.indexOf('const HERO_POINTS = ['), to = src.indexOf('];\n', from) + 3;
    if (from < 0) throw new Error('no HERO_POINTS');
    const points = doc.points.map((p) => {
      if (!Array.isArray(p) || p.length !== 7 || !p.every(Number.isFinite)) throw new Error('not a point: ' + JSON.stringify(p));
      return `  [${p.map(r4).join(', ')}]`;
    });
    const now = `const HERO_POINTS = [\n${points.join(',\n')}${points.length ? '\n' : ''}];\n`;
    if (now !== src.slice(from, to)) { console.log(now); n++; if (write) fs.writeFileSync('js/hero-shape.js', src.slice(0, from) + now + src.slice(to)); }
  }
  if (typeof doc.sculpt === 'string') {
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(doc.sculpt) || doc.sculpt.length > 40000) throw new Error('not a sculpt');
    const src = fs.readFileSync('js/hero-shape.js', 'utf8'), was = src.match(/const HERO_SCULPT = \{ moves: '([^']*)' \};/);
    if (!was) throw new Error('no HERO_SCULPT');
    if (was[1] !== doc.sculpt) { console.log(`sculpted: ${was[1].length} -> ${doc.sculpt.length} letters`); n++; if (write) fs.writeFileSync('js/hero-shape.js', src.replace(was[0], `const HERO_SCULPT = { moves: '${doc.sculpt}' };`)); }
  }
}
if (write && (kind === 'version' || kind === 'keep')) keepVersion();
console.log(n, 'changes', doc.savedAt || '', write ? '(written)' : '');
