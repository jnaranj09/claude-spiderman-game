const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { loadModule } = require('./helpers/module.cjs');

const source = readFileSync(join(__dirname, '../js/city-details.js'), 'utf8');
const { Patches, Detail, HIDDEN, NEARLY, SEEN } = loadModule(source, {
  imports: { 'three/webgpu': {}, './scene-culling.js': { SHADOW_PROXY_LAYER: 3 } },
  globals: { Float32Array, Int32Array, Uint8Array, Map, Set, Math, Infinity, Object }
});

function city(count) {
  const patches = new Patches();
  const ids = Array.from({ length: count }, (_, i) => patches.of('roof', i * 64 + 32, 10, 32, 2, 1));
  patches.finish();
  return { patches, ids };
}

test('pieces share a patch by square, height and kind, and it reaches round all of them', () => {
  const patches = new Patches();
  const a = patches.of('roof', 10, 5, 10, 2, 1);
  assert.equal(patches.of('roof', 60, 8, 20, 6, 1), a);
  assert.notEqual(patches.of('roof', 70, 5, 10, 2, 1), a, 'the next square');
  assert.notEqual(patches.of('roof', 10, 45, 10, 2, 1), a, 'higher up');
  assert.notEqual(patches.of('street', 10, 5, 10, 2, 1), a, 'another kind');
  patches.finish();
  assert.deepEqual([...patches.bounds.slice(0, 6)], [8, 66, 4, 9, 8, 26]);
});

test('patches come into play as seen, are packed afresh when one shows that is not, and else left alone', () => {
  const { patches, ids } = city(10);
  patches.gather([ids]);
  assert.equal(patches.changed(), true);
  assert.deepEqual([...patches.packed], Array(10).fill(1), 'all of them until they have been looked at');

  ids.forEach((id, i) => { patches.seen[id] = i < 4 ? SEEN : i < 6 ? NEARLY : HIDDEN; });
  assert.equal(patches.changed(), false, '4 of 10 out of sight is let be');
  patches.seen[5] = HIDDEN;
  assert.equal(patches.changed(), true, '5 of 10 is not');
  assert.deepEqual([...patches.packed], [1, 1, 1, 1, 1, 0, 0, 0, 0, 0], 'the nearly seen are packed too');

  patches.seen[4] = SEEN;
  assert.equal(patches.changed(), false, 'so one of those showing asks for nothing');
  patches.seen[7] = SEEN;
  assert.equal(patches.changed(), true);
  assert.equal(patches.packed[7], 1);

  patches.gather([ids.slice(5)]);
  assert.equal(patches.seen[0], HIDDEN, 'left behind');
  assert.equal(patches.seen[7], SEEN);
});

test('the view gets the pieces of packed patches, in order, and the shadows all of them', () => {
  const { patches, ids } = city(3);
  const matrices = { array: new Float32Array(6 * 16), itemSize: 16, clearUpdateRanges() {}, addUpdateRange(from, n) { this.range = n; } };
  const mesh = { instanceMatrix: Object.assign(matrices, { count: 6 }), castShadow: false, geometry: { attributes: {} }, userData: {} };
  const detail = new Detail(patches, [mesh]);
  const caster = { userData: {} };
  detail.casters.push(caster);
  patches.gather([ids]);
  patches.packed.set([1, 0, 1]);
  detail.begin();
  [0, 1, 1, 2, 0].forEach((patch, i) => {
    if (i === 3) detail.nearEnds();
    mesh.userData.matrices[detail.add(ids[patch]) * 16] = i + 1;
  });
  detail.end();
  assert.equal(mesh.count, 3);
  assert.deepEqual([0, 16, 32].map((i) => matrices.array[i]), [1, 4, 5]);
  assert.equal(matrices.range, 48);
  assert.equal(caster.count, 5);
  assert.equal(caster.userData.nearShadow, 3);

  patches.packed.fill(0);
  detail.pack();
  assert.equal(mesh.visible, false);
});
