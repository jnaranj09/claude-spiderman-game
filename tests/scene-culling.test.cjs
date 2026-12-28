const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { loadModule } = require('./helpers/module.cjs');

class Attribute {
  constructor(array, itemSize) {
    Object.assign(this, { array, itemSize, updateRanges: [] });
  }

  addUpdateRange(start, count) {
    this.updateRanges.push({ start, count });
  }

  clearUpdateRanges() {
    this.updateRanges.length = 0;
  }
}
class Geometry {
  attributes = {};
  setAttribute(name, a) {
    this.attributes[name] = a;
  }

  setIndex(index) {
    this.index = index;
  }

  setDrawRange(start, count) {
    this.drawn = count;
  }
}
const Any = new Proxy(class {}, { get: (target, key) => (key === 'prototype' ? target.prototype : undefined) });
const THREE = new Proxy({ BufferAttribute: Attribute, InstancedBufferAttribute: Attribute, BufferGeometry: Geometry }, { get: (o, k) => o[k] || Any });
const { Pool } = loadModule(readFileSync(join(__dirname, '../js/scene-culling.js'), 'utf8'), {
  imports: { 'three/webgpu': THREE, './sun-shadows.js': { LitBall: class {} }, './skyline.js': {} },
  globals: { Float32Array, Int32Array, Uint32Array, Uint8Array, Map, Set, Math, Infinity, Object }
});

const PER_SQUARE = 5, SQUARES = 40, COUNT = PER_SQUARE * SQUARES;

// A mesh of so many instances, told by the first number of their matrices, with a graphics chip that holds what it's sent
function harness() {
  const matrices = new Float32Array(COUNT * 16);
  for (let i = 0; i < COUNT; i++) matrices[i * 16] = i + 1;
  const mesh = { isInstancedMesh: true, instanceMatrix: new Attribute(matrices, 16), geometry: new Geometry() };
  const pool = new Pool(mesh, {
    order: Int32Array.from({ length: COUNT }, (_, i) => i),
    starts: Int32Array.from({ length: SQUARES + 1 }, (_, i) => i * PER_SQUARE),
    sorted: new Map()
  });
  const chip = mesh.instanceMatrix.array.slice();
  let sent = 0;
  return {
    show(squares) {
      pool.begin();
      for (const s of squares) pool.add(s, s + 1);
      pool.end();
    },
    draw() {
      const { array, updateRanges } = mesh.instanceMatrix;
      sent = 0;
      for (const { start, count } of updateRanges) {
        chip.set(array.subarray(start, start + count), start);
        sent += count / 16;
      }
      mesh.instanceMatrix.clearUpdateRanges();
      if (!mesh.visible) return [];
      return Array.from({ length: mesh.count }, (_, i) => Math.floor((chip[i * 16] - 1) / PER_SQUARE)).sort((a, b) => a - b);
    },
    sent: () => sent
  };
}
const pieces = (squares) => squares.flatMap((s) => Array(PER_SQUARE).fill(s));

test('a square more or less in the view sends no more than its own pieces', () => {
  const h = harness();
  h.show([2, 3, 4, 10, 11, 20]);
  assert.deepEqual(h.draw(), pieces([2, 3, 4, 10, 11, 20]));
  h.show([2, 3, 4, 7, 10, 11, 20]);
  assert.deepEqual(h.draw(), pieces([2, 3, 4, 7, 10, 11, 20]));
  assert.equal(h.sent(), PER_SQUARE, 'one comes');
  h.show([2, 4, 7, 10, 11, 20]);
  assert.deepEqual(h.draw(), pieces([2, 4, 7, 10, 11, 20]));
  assert.equal(h.sent(), PER_SQUARE, 'one goes');
  h.show([2, 4, 7, 10, 11, 20]);
  h.draw();
  assert.equal(h.sent(), 0, 'nothing does');
  h.show([]);
  assert.deepEqual(h.draw(), []);
});

test('what is drawn is right after any run of views, drawn or not (as under the full map)', () => {
  const h = harness();
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 600; k++) {
    const share = random();
    const squares = Array.from({ length: SQUARES }, (_, i) => i).filter(() => random() < share);
    h.show(squares);
    if (random() < 0.3) assert.deepEqual(h.draw(), pieces(squares), `view ${k}`);
  }
});
