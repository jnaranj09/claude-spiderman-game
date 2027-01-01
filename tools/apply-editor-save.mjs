// Puts what an editor saved into the game's own tables.
//
//   node tools/apply-editor-save.mjs moves|suit|body|web|add|version <save.json> [--write]
//   node tools/apply-editor-save.mjs drop <id> [--write]      (takes a version out of the game)
//   node tools/apply-editor-save.mjs keep --write      (keeps him as he is in the game as versions/<id>.json)
//
// <save.json> is the editor's saved document ({ moves | style | shape, savedAt }), as fetched from its artifact's
// database (moves/current, suit/current, shape/current). Without --write it only lists what would change. Only the
// numbers are rewritten: the tables' comments and layout stay as they are.
//   moves -> HERO_MOVES in js/spiderman.js (pose-editor.html)
//   suit  -> the suit of the version it was made for (suit/<id> in the suit editor's database: { id, style }), the rest of him as
//            he is in the game; without an id, SUIT_STYLE in js/pedestrians.js (suit-editor.html)
//   web   -> WEB in js/web-style.js (web/current in web-editor.html's database: { style })
//   body  -> HERO_SHAPE, HERO_POINTS and HERO_SCULPT in js/hero-shape.js (body-editor.html)
//   add   -> a body and its own suit in one, a version (versions/<id> in the body editor's database): kept as
//            versions/<id>.json and listed in HERO_VERSIONS, to be picked in the game
//   version -> the same, and he's that one until another's picked: both of those tables and HERO_VERSION too. The one he was
//            stays in the list
import fs from 'node:fs';

let [kind, file, ...flags] = process.argv.slice(2);
const write = flags.includes('--write') || file === '--write';
const raw = kind === 'keep' || kind === 'drop' ? {} : JSON.parse(fs.readFileSync(file, 'utf8'));
let doc = raw.data || raw;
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

const SHAPE = 'js/hero-shape.js';
// His versions in the game, and which he starts as
const LIST = /const HERO_VERSIONS = (\[[\s\S]*?\n\]);/, FIRST = /(const HERO_VERSION = HERO_VERSIONS\.find\(\(v\) => v\.id === ')([^']+)'/;
const readShape = () => fs.readFileSync(SHAPE, 'utf8');
const versionList = () => new Function(`return ${LIST.exec(readShape())[1]};`)(), firstId = () => FIRST.exec(readShape())[2];
function putVersions(list, first) {
  const lines = list.map((v) => `  { id: '${v.id}', name: ${JSON.stringify(v.name)}, savedAt: ${JSON.stringify(v.savedAt || '')} }`);
  if (write) fs.writeFileSync(SHAPE, readShape().replace(LIST, () => `const HERO_VERSIONS = [\n${lines.join(',\n')}\n];`).replace(FIRST, (_, a) => `${a}${first}'`));
}
function writeVersion({ id, name, savedAt, shape, points, sculpt, suit }) {
  if (!write) return;
  fs.mkdirSync('versions', { recursive: true });
  fs.writeFileSync(`versions/${id}.json`, JSON.stringify({ id, name, savedAt: savedAt || '', shape, points, sculpt, suit }, null, 1) + '\n');
  console.log(`kept as versions/${id}.json`);
}
// Him as he is in the code, as a version's file
function keepVersion() {
  const src = readShape(), v = versionList().find((x) => x.id === firstId());
  if (!/const HERO_POINTS = \[\s*\];/.test(src)) throw new Error('points pulled by hand can\'t be kept in a version: sculpt them in');
  writeVersion({ ...v, shape: tableOf(SHAPE, 'HERO_SHAPE').value, points: [], sculpt: src.match(/const HERO_SCULPT = \{ moves: '([^']*)' \};/)[1], suit: tableOf('js/pedestrians.js', 'SUIT_STYLE').value });
}
if (kind === 'suit' && doc.id) {
  const he = versionList().find((v) => v.id === doc.id);
  if (!he) throw new Error(`no version ${doc.id}`);
  const was = JSON.parse(fs.readFileSync(`versions/${he.id}.json`, 'utf8'));
  for (const k in doc.style) if (was.suit[k] !== doc.style[k]) console.log(`${k}: ${was.suit[k]} -> ${doc.style[k]}`);
  doc = { ...was, name: he.name, suit: { ...was.suit, ...doc.style }, savedAt: [was.savedAt || '', String(doc.savedAt || '')].sort().pop() };
  kind = 'add';
}
if (kind === 'add' || kind === 'version') {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(doc.id) || typeof doc.name !== 'string' || !doc.name || doc.name.length > 40 || !doc.shape || !doc.suit || typeof doc.sculpt !== 'string') throw new Error('not a version');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(doc.sculpt) || doc.sculpt.length > 40000) throw new Error('not a sculpt');
  if ((doc.points || []).length) throw new Error('a version has no points: they\'re sculpted in');
  for (const k of ['shape', 'suit']) if (!Object.values(doc[k]).every(Number.isFinite)) throw new Error(`${k}: not all numbers`);
  // (a setting there wasn't yet when it was saved: as he was made, not as the version before this one has it)
  const from = readShape(), usual = from.indexOf('const HERO_SHAPE_DEFAULT = ');
  const asMade = new Function(`${tableOf(SHAPE, 'HERO_SHAPE').text} ${from.slice(usual, from.indexOf('\n', usual))} return HERO_SHAPE_DEFAULT;`)();
  doc.shape = { ...asMade, ...doc.shape };
  if (doc.id === firstId()) kind = 'version'; // (he's that one already: the code changes with it)
  const list = versionList(), at = list.findIndex((v) => v.id === doc.id), now = { id: doc.id, name: doc.name, savedAt: String(doc.savedAt || '') };
  if (list.some((v, i) => i !== at && v.name.toLowerCase() === doc.name.toLowerCase())) throw new Error(`there's another called ${doc.name}`);
  if (at < 0 || JSON.stringify(list[at]) !== JSON.stringify(now)) { console.log(at < 0 ? 'new:' : 'again:', doc.name); n++; }
  if (at < 0) list.push(now); else list[at] = now;
  if (kind === 'version' && firstId() !== doc.id) { console.log(`${firstId()} -> ${doc.id}`); n++; }
  putVersions(list, kind === 'version' ? doc.id : firstId());
  if (kind === 'add') writeVersion({ ...now, shape: doc.shape, points: [], sculpt: doc.sculpt, suit: doc.suit });
}

if (kind === 'drop') {
  const list = versionList(), rest = list.filter((v) => v.id !== file);
  if (rest.length === list.length) throw new Error(`no version ${file}`);
  if (file === firstId()) throw new Error('he starts as that one: make him another first (version)');
  putVersions(rest, firstId());
  if (write) fs.rmSync(`versions/${file}.json`);
  n++;
} else if (kind === 'keep') {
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
  for (const group of ['gait', 'tilt', 'wallRun', 'wallPerch', 'wallZip', 'swing', 'crawl', 'surge', 'zip', 'feel', 'body']) {
    // (from when he zipped up his web by two pulls: another move's timings, as setHeroMoves has it)
    if (group === 'surge' && saved.surge && 'haulAt' in saved.surge) { console.log('surge: from before the one-pull zip, left out'); continue; }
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
} else if (kind === 'web') {
  const table = tableOf('js/web-style.js', 'WEB');
  const { withSteps } = await import('../js/web-style.js'), style = withSteps(doc.style); // (one from when there were fewer distances)
  let text = table.text;
  for (const key in style) {
    const a = style[key], b = table.value[key];
    if (b === undefined || !Number.isFinite(a)) { console.log('unknown', key); continue; }
    if (key === 'color' ? Math.round(a) === b : Math.abs(a - b) < 1e-6) continue;
    const show = (v) => (key === 'color' ? `0x${Math.round(v).toString(16).padStart(6, '0')}` : String(+v.toFixed(5)));
    console.log(`${key}: ${show(b)} -> ${show(a)}`);
    text = setNumber(text, key, show(a));
    n++;
  }
  put(table, text);
  // (which save that was, so that the editor knows it's in the game)
  if (write && doc.savedAt) fs.writeFileSync(table.path, fs.readFileSync(table.path, 'utf8').replace(/(const WEB_SAVED = ')[^']*/, `$1${new Date(doc.savedAt).toISOString()}`));
} else if (!['suit', 'body', 'version', 'add'].includes(kind)) {
  throw new Error('moves, suit, body, web, add, version, drop or keep?');
}
if (kind === 'suit' || kind === 'version') {
  const style = doc.style || doc.suit;
  const table = tableOf('js/pedestrians.js', 'SUIT_STYLE');
  let text = table.text;
  const colours = ['red', 'blue', 'ink', 'lens', 'gleamColor'];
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
