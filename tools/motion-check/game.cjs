// The game in a browser with no server: its files straight from this folder, or from any version of it in git
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '../..');
const THREE_KEPT = path.join(os.tmpdir(), 'spidey-three'); // (three.js, kept from the first time it's asked for)
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const git = (...args) => execFileSync('git', args, { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });

// Where to read a version's files from: 'now' is the folder as it is, 'v169' the commit that made it v169, or anything git knows
function versionOf(name) {
  if (name === 'now') return { name, read: (file) => { try { return fs.readFileSync(path.join(ROOT, file)); } catch { return null; } } };
  const ref = /^v\d+$/.test(name) ? git('log', '--format=%H', '-1', '--extended-regexp', `--grep=^${name}:`).toString().trim() : name;
  if (!ref) throw new Error(`no ${name} in git here (a shallow clone? git fetch --unshallow)`);
  git('rev-parse', '--verify', `${ref}^{commit}`);
  const seen = new Map();
  return { name, read: (file) => { if (!seen.has(file)) { try { seen.set(file, git('show', `${ref}:${file}`)); } catch { seen.set(file, null); } } return seen.get(file); } };
}

function three(url) {
  const file = path.join(THREE_KEPT, url.replace(/^https:\/\//, ''));
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync('curl', ['-sfL', '--retry', '3', '-o', `${file}.${process.pid}`, url]);
    fs.renameSync(`${file}.${process.pid}`, file);
  }
  return fs.readFileSync(file);
}

const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

// A page with that version behind it, at http://localhost/. `errors` gathers what goes wrong on it
async function openGame(browser, version, options = {}) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' }), page = await context.newPage(), errors = [];
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 300)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 300)); });
  await page.route('https://cdn.jsdelivr.net/**', (route) => {
    try { route.fulfill({ body: three(route.request().url().split('?')[0]), contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }); } catch { route.abort(); }
  });
  await page.route('http://localhost/**', (route) => {
    const file = decodeURIComponent(new URL(route.request().url()).pathname).slice(1) || 'index.html';
    let body;
    if (file === 'blank.html') body = `<!doctype html>${/<script type="importmap">[\s\S]*?<\/script>/.exec(version.read('index.html'))[0]}`;
    else if (file === 'player.js') body = fs.readFileSync(path.join(__dirname, 'player.js'));
    else if (file.startsWith('today/')) body = fs.readFileSync(path.join(ROOT, file.slice(6))); // (the same measure for every version)
    else body = version.read(file);
    // (the pose he's heading for isn't the module's to give away)
    if (file === 'js/spiderman.js') body = `${body}\nglobalThis.__target = _target;\n`;
    if (body === null) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ body, contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
  });
  return { page, errors, close: () => context.close() };
}

// `--name value` pairs out of a command line, and the rest of it
function options(args, usual) {
  const rest = [], got = { ...usual };
  for (let i = 0; i < args.length; i++) {
    const name = /^--(\w+)$/.exec(args[i])?.[1];
    if (!name) rest.push(args[i]);
    else if (!(name in usual)) throw new Error(`no such option: ${args[i]} (there's --${Object.keys(usual).join(', --')})`);
    else got[name] = args[++i];
  }
  return { rest, ...got };
}

const run = (main) => main().catch((error) => { console.error(error.message.slice(0, 1200)); process.exit(1); });

module.exports = { launch, openGame, options, run, versionOf };
