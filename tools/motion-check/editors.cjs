// Is he in sight in every editor on a phone, however far down its settings go? Upright and on its side: scrolls each
// page from top to bottom, every group open, and says how much of his view is on screen where the least of it is
//   node tools/motion-check/editors.cjs [--version now] [--out folder for pictures, scrolled halfway down]
const { launch, openGame, options, run, versionOf } = require('./game.cjs');
const path = require('node:path');

const EDITORS = { 'pose-editor': '#stage', 'body-editor': '#stage', 'suit-editor': '#stage', 'lens-editor': '#viewStage', 'web-editor': '#stage' };
const PHONES = { upright: [390, 700], small: [360, 560], side: [844, 340], 'small-side': [667, 320] }; // (what the browser's own bars leave of them)
const LEAST = 0.98, ROOM = 0.4; // (and he leaves this much of the screen, or half its width, to the settings)

async function check(browser, name, version, out) {
  const { page, errors, close } = await openGame(browser, version, { viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true }), lines = [];
  // (the few lines the editors' own site puts round them: without its viewport a phone lays them out as wide as a desktop)
  await page.route(`http://localhost/${name}.html`, (route) => route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>body{margin:0}[hidden]{display:none!important}</style><body>${version.read(`${name}.html`)}` }));
  await page.goto(`http://localhost/${name}.html`);
  await page.waitForFunction(() => { const s = document.getElementById('status')?.textContent; return s && !/^loading/i.test(s); }, null, { timeout: 40000 }).catch(() => errors.push('never got ready'));
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
  for (const [held, [width, height]] of Object.entries(PHONES)) {
    await page.setViewportSize({ width, height });
    const seen = await page.evaluate((view) => {
      const el = document.querySelector(view), end = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      const from = () => { scrollTo(0, 0); return Math.min(end, Math.max(0, el.getBoundingClientRect().top)); }; // (the title goes by first: from there on he's to stay)
      const start = from(), got = [];
      for (let i = 0; i <= 40; i++) {
        scrollTo(0, start + ((end - start) * i) / 40);
        const b = el.getBoundingClientRect();
        got.push({ part: Math.max(0, Math.min(innerHeight, b.bottom) - Math.max(0, b.top)) / b.height, at: scrollY, w: b.width, h: b.height });
      }
      const least = got.reduce((a, b) => (b.part < a.part ? b : a));
      scrollTo(0, (start + end) / 2);
      return { ...least, end, left: Math.max(1 - least.h / innerHeight, 1 - least.w / innerWidth), wide: document.documentElement.scrollWidth - innerWidth };
    }, EDITORS[name]);
    if (out) { await page.waitForTimeout(2500); await page.screenshot({ path: path.join(out, `${name}-${held}.png`) }); }
    const ok = seen.part >= LEAST && seen.left >= ROOM && seen.wide <= 0;
    lines.push(`${ok ? 'ok ' : 'BAD'} ${name} ${held} ${width}x${height}: at least ${Math.round(seen.part * 100)}% of his view in sight (${Math.round(seen.at)} of ${Math.round(seen.end)} px down), ${Math.round(seen.w)}x${Math.round(seen.h)}${seen.wide > 0 ? `, page ${seen.wide}px too wide` : ''}`);
  }
  await close();
  return [...lines, ...errors.map((error) => `BAD ${name}: ${error}`)];
}

run(async () => {
  const { version, out } = options(process.argv.slice(2), { version: 'now', out: '' });
  const browser = await launch(), lines = (await Promise.all(Object.keys(EDITORS).map((name) => check(browser, name, versionOf(version), out)))).flat();
  await browser.close();
  console.log(lines.join('\n'));
  if (lines.some((line) => line.startsWith('BAD'))) process.exit(1);
});
