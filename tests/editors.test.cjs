const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const page = (name) => readFileSync(join(__dirname, '..', `${name}.html`), 'utf8');
// What's inside each `@media <query>` of a page, braces counted
function media(html, query) {
  const got = [];
  for (let at = html.indexOf(`@media ${query}`); at >= 0; at = html.indexOf(`@media ${query}`, at + 1)) {
    let i = html.indexOf('{', at), depth = 0;
    const from = i;
    do { if (html[i] === '{') depth++; else if (html[i] === '}') depth--; i++; } while (depth);
    got.push(html.slice(from, i));
  }
  return got.join('\n');
}
const SIDEWAYS = '(orientation: landscape) and (min-width: 560px) and (max-height: 500px)';

// (tools/motion-check/editors.cjs looks at the pages themselves, in a browser; this only sees that nobody took it out)
for (const [name, view] of [['pose-editor', '.seen'], ['suit-editor', '.stage'], ['lens-editor', '#viewStage'], ['web-editor', '.stage']]) {
  test(`${name}: on a phone, upright or on its side, he stays in sight over his settings`, () => {
    for (const query of ['(max-width: 820px)', SIDEWAYS]) {
      const css = media(page(name), query);
      const rule = css.split('\n').find((line) => line.includes(`${view} {`) && line.includes('position: sticky'));
      assert.ok(rule, `${view} is kept in place in ${query}`);
      assert.match(css, /display: contents/, 'and not held inside its own box, which would take him along');
    }
  });
}
test('body-editor: one screen that never scrolls, on its side too', () => {
  assert.match(media(page('body-editor'), SIDEWAYS), /main \{ min-height: 0; grid-template-columns/);
});
