import assert from 'node:assert/strict';
import test from 'node:test';
import { streetAlong, streetZ } from '../js/city-config.js';

test('the street he is going along is the one that runs his way, not the nearest', () => {
  // (Madison Ave at E 30th St, right over the crossing)
  const z = streetZ(30), avenue = streetAlong(150, z, 0, 1), street = streetAlong(150, z, 1, 0);
  assert.equal(avenue.road.name, 'Madison Ave');
  assert.equal(street.road.name, 'E 30th St');
  assert.ok(Math.abs(avenue.dz) > 0.99 && Math.abs(street.dx) > 0.99, 'and it says which way that runs');
  assert.ok(Math.abs(avenue.x - 155) < 2, `on its centreline (${avenue.x.toFixed(1)})`);
  // (the other way along it is the same street)
  assert.equal(streetAlong(150, z, 0, -1).road, avenue.road);
});

test('no street where none runs his way, or only another than the one asked for', () => {
  const z = streetZ(30) + 30, avenue = streetAlong(150, z, 0, 1).road;
  assert.equal(streetAlong(150, z, 1, 1, 20), null);
  assert.equal(streetAlong(150, z, 0, 0), null);
  assert.equal(streetAlong(150, streetZ(30), 1, 0, 30, avenue), null);
});
