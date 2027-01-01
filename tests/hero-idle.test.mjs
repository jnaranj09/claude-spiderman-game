import test from 'node:test';
import assert from 'node:assert/strict';
import { BLEND, CHANNELS, FEET, IN, OUT, ROUNDS, createIdle, stepIdle, stopIdle } from '../js/hero-idle.js';

const DT = 1 / 60;
const after = (I, seconds, standing = true, each) => { for (let t = 0; t < seconds - 1e-9; t += DT) { stepIdle(I, DT, standing); each?.(I); } return I; };

test('once he stops he goes straight into the briefcase idle, and is all the way into it in a third of a second', () => {
  const I = after(createIdle(), DT);
  assert.equal(ROUNDS[I.round][0], 'briefcase');
  assert.ok(I.share > 0, 'from the first frame');
  assert.equal(after(I, IN).share, 1);
});

test('the briefcase idle is every other round, the other two take turns between, and none is over 10 s', () => {
  assert.deepEqual(ROUNDS.map(([name]) => name).filter((_, i) => i % 2 === 0), Array(ROUNDS.length / 2).fill('briefcase'));
  const between = ROUNDS.map(([name]) => name).filter((_, i) => i % 2);
  between.forEach((name, i) => assert.notEqual(name, between[(i + 1) % between.length]));
  for (const [name, from, to] of ROUNDS) assert.ok(to - from > BLEND && to - from <= 10, `${name}: ${to - from} s`);
  const played = new Set();
  after(createIdle(), ROUNDS.reduce((sum, [, from, to]) => sum + to - from, 0) + 1, true, (I) => played.add(I.round));
  assert.equal(played.size, ROUNDS.length, 'he gets through them all');
});

test('nothing jumps from one frame to the next, from one idle to the next or as it all begins again', () => {
  let was = null, most = 0;
  after(createIdle(), 120, true, (I) => {
    if (was) for (let n = 0; n < 29; n++) most = Math.max(most, Math.abs(I.now[n] - was[n]));
    was = Float64Array.from(I.now);
  });
  assert.ok(most < 0.16, `${most} rad in a frame`);
});

test('what it says he moved by himself leaves out one idle giving way to the next: a foot on the floor stays put', () => {
  let gone = 0, blended = 0, was = null;
  after(createIdle(), 60, true, (I) => {
    const blending = I.past && I.time < BLEND;
    for (const at of FEET) {
      const down = I.now[at + 2] < 1e-4 && was && was[at + 2] < 1e-4;
      if (blending && down) { gone += Math.hypot(I.moved[at], I.moved[at + 1]); blended += Math.hypot(I.now[at] - was[at], I.now[at + 1] - was[at + 1]); }
    }
    was = Float64Array.from(I.now);
  });
  assert.ok(blended > 0.3, 'the idles have his feet in different places');
  assert.ok(gone < blended * 0.35, `${gone} m of ${blended}`);
});

test('sent off he is out of it at once, and the next time he stops it starts over', () => {
  const I = after(createIdle(), 20);
  assert.notEqual(I.round, 0);
  after(I, OUT + DT, false);
  assert.equal(I.share, 0);
  stepIdle(I, DT, true);
  assert.equal(I.round, 0);
  assert.ok(I.time < 0.05);
  after(I, 20); stopIdle(I);
  assert.equal(I.share + I.round + I.time, 0);
  assert.equal(I.now.length, CHANNELS);
});
