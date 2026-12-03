const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const numberIn = (text) => +(/GAME_VERSION = (\d+)/.exec(text) || [])[1];
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

test('the game shows its version on screen, from js/version.js', () => {
  const version = numberIn(readFileSync(join(root, 'js/version.js'), 'utf8'));
  assert.ok(Number.isInteger(version) && version > 0, 'a whole number');
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /id="game-version"/, 'a place for it on the page');
  assert.match(html, /import \{ GAME_VERSION \} from '\.\/js\/version\.js'/, 'filled in from the one number');
});

test('a change to the game takes the version up by one (node tools/stamp-version.mjs)', (t) => {
  let committed, changed;
  try {
    committed = numberIn(git('show', 'HEAD:js/version.js'));
    changed = git('status', '--porcelain').split('\n').filter(Boolean);
  } catch (error) {
    return t.skip('no git here, or no version committed yet');
  }
  const version = numberIn(readFileSync(join(root, 'js/version.js'), 'utf8'));
  if (changed.length) assert.equal(version, committed + 1, 'files have changed since the last commit: run node tools/stamp-version.mjs');
  else assert.equal(version, committed, 'nothing has changed since the last commit');
});
