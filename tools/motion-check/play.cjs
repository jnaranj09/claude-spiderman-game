// Plays the game by itself and writes down both his arms, every frame:
//   node tools/motion-check/play.cjs <out.json> [--version now] [--seeds 6] [--seconds 100]
// Then: python3 tools/motion-check/report.py <out.json> [<another.json>]
const fs = require('node:fs');
const { launch, openGame, options, run, versionOf } = require('./game.cjs');

run(async () => {
  const { rest: [out], version, seeds, seconds } = options(process.argv.slice(2), { version: 'now', seeds: 6, seconds: 100 });
  if (!out) throw new Error('where to? node tools/motion-check/play.cjs <out.json>');
  const from = versionOf(version), browser = await launch(), left = Array.from({ length: +seeds }, (_, i) => i + 1), runs = [];
  // (four at a time)
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let seed; (seed = left.shift());) {
      const { page, errors, close } = await openGame(browser, from);
      await page.goto('http://localhost/blank.html');
      const { rows, stopped } = await page.evaluate(async ([seed, seconds]) => (await import('./player.js')).play(seed, seconds), [seed, +seconds]);
      if (stopped || errors.length) console.log(`seed ${seed}:`, stopped || '', errors.join(' | '));
      runs.push({ seed, version, rows });
      await close();
    }
  }));
  await browser.close();
  runs.sort((a, b) => a.seed - b.seed);
  fs.writeFileSync(out, JSON.stringify(runs));
  const count = {};
  for (const { rows } of runs) for (const [, what] of rows) count[what] = (count[what] || 0) + 1;
  console.log(`${version}: ${runs.reduce((sum, { rows }) => sum + rows.length, 0)} frames.`, Object.entries(count).sort((a, b) => b[1] - a[1]).map(([what, n]) => `${what} ${n}`).join(', '));
});
