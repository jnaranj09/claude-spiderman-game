const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadModule } = require('./helpers/module.cjs');

const { HERO_MESH } = loadModule(readFileSync(join(__dirname, '../js/hero-mesh.js'), 'utf8'));
const bytes = Buffer.from(HERO_MESH, 'base64');
const points = bytes.readUInt32LE(0), corners = bytes.readUInt32LE(4);
const at = (v) => 8 + v * 18;
const place = (v) => bytes.subarray(at(v), at(v) + 6).toString('hex');
const index = Array.from({ length: corners }, (_, i) => bytes.readUInt16LE(8 + points * 18 + i * 2));

test('Spider-Man\'s skin is one closed surface: every edge has a triangle on both sides', () => {
  const edges = new Map();
  for (let t = 0; t < corners; t += 3) {
    const tri = [0, 1, 2].map((q) => place(index[t + q]));
    for (let q = 0; q < 3; q++) {
      const [a, b] = [tri[q], tri[(q + 1) % 3]], key = a < b ? a + b : b + a;
      edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1));
    }
  }
  assert.equal([...edges.values()].filter((n) => n !== 0).length, 0);
});

test('...and stays closed however he moves: points in the same place go with the same bones', () => {
  const seen = new Map();
  for (let v = 0; v < points; v++) {
    const bones = bytes.subarray(at(v) + 10, at(v) + 18), key = place(v);
    assert.equal(bones[4] + bones[5] + bones[6] + bones[7], 255);
    assert.ok(Math.max(...bones.subarray(0, 4)) < 47);
    if (seen.has(key)) assert.equal(bones.toString('hex'), seen.get(key));
    else seen.set(key, bones.toString('hex'));
  }
});
