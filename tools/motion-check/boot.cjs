// The whole game as a phone opens it: what goes wrong, and a picture of it
//   node tools/motion-check/boot.cjs <out.png> [--version now] [--seconds 25]
const { launch, openGame, options, run, versionOf } = require('./game.cjs');

run(async () => {
  const { rest: [out], version, seconds } = options(process.argv.slice(2), { version: 'now', seconds: 25 });
  if (!out) throw new Error('where to? node tools/motion-check/boot.cjs <out.png>');
  const browser = await launch(), { page, errors } = await openGame(browser, versionOf(version), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.goto('http://localhost/index.html');
  await page.waitForTimeout(seconds * 1000);
  await page.screenshot({ path: out });
  const shown = await page.evaluate(() => document.getElementById('game-version')?.textContent);
  await browser.close();
  console.log(`${shown}: ${errors.length ? `${errors.length} errors\n${errors.join('\n')}` : 'no errors'}`);
  if (errors.length || !shown) process.exit(1);
});
