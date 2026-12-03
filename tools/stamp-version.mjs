// Sets js/version.js to one more than the version last committed. Run it before committing any change, as often as
// you like: it always counts from the last commit, so it only ever goes up by one per commit.
//
//   node tools/stamp-version.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = join(root, 'js/version.js');
const numberIn = (text) => +(/GAME_VERSION = (\d+)/.exec(text) || [])[1];
const now = readFileSync(file, 'utf8');
let last;
try {
  last = numberIn(execFileSync('git', ['show', 'HEAD:js/version.js'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
} catch (error) { /* not committed yet, or no git: count from the file as it is */ }
const next = Number.isFinite(last) ? last + 1 : numberIn(now);
writeFileSync(file, now.replace(/GAME_VERSION = \d+/, `GAME_VERSION = ${next}`));
console.log(`version ${next}`);
