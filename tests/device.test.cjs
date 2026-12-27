const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { loadModule } = require('./helpers/module.cjs');

const source = readFileSync(join(__dirname, '../js/device.js'), 'utf8');
const { FramePacer } = loadModule(source, { globals: { Math } });

// The frames drawn over `seconds` on a screen refreshing at `hz`, and the longest wait between two of them (ms)
function run(limit, hz, { seconds = 20, jitter = 0 } = {}) {
  const pacer = new FramePacer(limit);
  let frames = 0, last = null, longest = 0;
  for (let i = 0; i < seconds * hz; i++) {
    const now = 1000 + (i * 1000) / hz + jitter * Math.sin(i * 12.9898) * Math.cos(i * 4.1);
    if (!pacer.due(now)) continue;
    if (last !== null) longest = Math.max(longest, now - last);
    last = now;
    frames++;
  }
  return { rate: frames / seconds, longest, refresh: 1000 / hz };
}

test('a fast screen is held to the limit, evenly', () => {
  for (const hz of [120, 144, 165, 240]) {
    const { rate, longest } = run(60, hz);
    assert.ok(rate > 54 && rate < 63.5, `${hz} Hz: ${rate} fps`);
    assert.ok(longest < 22.3, `${hz} Hz: a wait of ${longest} ms`);
  }
  const at120 = run(60, 120);
  assert.ok(Math.abs(at120.longest - 1000 / 60) < 0.01, 'at 120 Hz it is every other refresh, without exception');
  assert.ok(Math.abs(run(60, 90).rate - 60) < 4, 'a 90 Hz screen averages out near 60');
});

test('a screen at the limit or slower never has a frame dropped', () => {
  for (const hz of [24, 30, 48, 50, 59.94, 60, 60.3]) {
    for (const jitter of [0, 1]) {
      const { longest, refresh } = run(60, hz, { jitter });
      assert.ok(longest < refresh * 1.5, `${hz} Hz, jitter ${jitter}: a wait of ${longest} ms`);
    }
  }
});

test('the battery saver halves it, and no limit draws every refresh', () => {
  for (const hz of [60, 90, 120]) {
    const { rate, longest } = run(30, hz, { jitter: 0.5 });
    assert.ok(rate > 28 && rate < 31.5, `${hz} Hz: ${rate} fps`);
    assert.ok(longest < 46, `${hz} Hz: a wait of ${longest} ms`);
  }
  assert.ok(Math.abs(run(0, 144).rate - 144) < 0.1);
});

test('after a pause it picks up at once, with no burst to catch up', () => {
  const pacer = new FramePacer(60);
  assert.equal(pacer.due(0), true);
  assert.equal(pacer.due(5000), true);
  assert.equal(pacer.due(5008.3), false);
  assert.equal(pacer.due(5016.7), true);
});
