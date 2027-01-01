const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { loadModule } = require('./helpers/module.cjs');

const source = readFileSync(join(__dirname, '../js/cameras.js'), 'utf8');

class Vector3 {
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { return this.set(v.x, v.y, v.z); }
  add(v) { return this.set(this.x + v.x, this.y + v.y, this.z + v.z); }
  sub(v) { return this.set(this.x - v.x, this.y - v.y, this.z - v.z); }
  subVectors(a, b) { return this.copy(a).sub(b); }
  lerp(v, t) { return this.set(this.x + (v.x - this.x) * t, this.y + (v.y - this.y) * t, this.z + (v.z - this.z) * t); }
  length() { return Math.hypot(this.x, this.y, this.z); }
  normalize() { const l = this.length() || 1; return this.set(this.x / l, this.y / l, this.z / l); }
}

class PerspectiveCamera {
  constructor(fov, aspect) {
    this.fov = fov;
    this.aspect = aspect;
    this.position = new Vector3();
    this.target = new Vector3();
    this.up = new Vector3(0, 1, 0);
  }
  updateProjectionMatrix() {}
  lookAt(v) { this.target.copy(v); }
}

// Spider-Man along a 14 m wide street down +Z (his right is -X), and the swing cam on him, on a phone held upright
function downStreet(x, { street = true, ...changes } = {}) {
  const listens = { addEventListener() {} };
  const entity = {
    position: new Vector3(x, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
    state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 0, ...changes
  };
  const road = { w: 14 };
  const { CameraSystem } = loadModule(source, {
    globals: { window: { ...listens, innerWidth: 390, innerHeight: 844 }, document: { ...listens, hidden: false } },
    imports: { 'three/webgpu': { Vector3, PerspectiveCamera }, './landmarks.js': {} }
  });
  const system = new CameraSystem({ ...listens, style: {} }, {
    getActiveEntity: () => entity,
    // (the map's streets run either way along their centrelines)
    streetAlong: (px, pz, dx, dz, radius, only) => street && (!only || only === road) && Math.abs(px) < radius && Math.abs(dz) > 0.86 * Math.hypot(dx, dz)
      ? { road, x: 0, z: pz, dx: 0, dz: street === 'backwards' ? -1 : 1 } : null
  });
  system.onResize(390, 844);
  system.setCameraPreset('swing', true);
  const c = system.camera;
  c.getWorldDirection = (v) => v.subVectors(c.target, c.position).normalize();
  let clock = 0;
  const heading = (to) => -Math.atan2(to.x - c.position.x, to.z - c.position.z);
  return {
    system, entity, c,
    run(seconds, each) { for (let i = 0; i < seconds * 60; i++) { each?.(i / 60); entity.position.z += entity.velocity.z / 60; system.update(1 / 60, clock += 1 / 60); } },
    get turned() { return heading(c.target); },                     // (rad to the right of straight down the street)
    get him() { return heading(entity.position) - this.turned; },   // (rad to the right of the middle of the view)
    get away() { return Math.hypot(c.position.x - entity.position.x, c.position.z - entity.position.z); }
  };
}
const onWall = { state: 'wallrun', swingCam: 'off', cameraLock: 0.8 };

// (a wall on his right (side 1) or left: which way it faces, and him running along it)
const runsOn = (side, changes) => ({ ...onWall, wall: { nx: side, nz: 0 }, ...changes });

test('running along a wall with no street in front of it, the view goes a little way round him, out from the wall, slowly', () => {
  for (const side of [1, -1]) {
    const s = downStreet(0, runsOn(side, { street: false })), turns = [];
    s.entity.state = 'ground';
    s.run(3);
    s.entity.state = 'wallrun';
    s.run(6, () => turns.push(s.turned));
    assert.ok(s.turned * side > 0.15 && s.turned * side < 0.165, `turned towards the wall he's on (${s.turned.toFixed(3)} rad)`);
    assert.ok(s.c.position.x * side > 1.5, `out from the wall (${s.c.position.x.toFixed(1)} m)`);
    assert.ok(Math.abs(s.him) < 1e-6, 'pointing at him');
    assert.ok(Math.abs(s.system.yaw) < 1e-6, 'the stick straight up still means straight along the wall');
    assert.ok(Math.max(...turns.slice(1).map((v, i) => Math.abs(v - turns[i]) * 60)) < 0.2, 'slowly');
    s.entity.state = 'ground';
    s.run(8);
    assert.ok(Math.abs(s.turned) < 1e-3, 'and back behind him off the wall');
  }
});

test('a street round the other side of the building does not take the view into the wall', () => {
  // (he's 13.5 m to the right of the street's middle, on a wall that faces away from it)
  const s = downStreet(-13.5, runsOn(-1));
  s.run(6);
  assert.ok(s.turned < -0.15, `away from the wall (${s.turned.toFixed(3)} rad)`);
});

test('on a wall that faces the street it goes by the street, as it did', () => {
  for (const side of [1, -1]) {
    const s = downStreet(-13.5 * side, runsOn(side)), street = downStreet(-13.5 * side, onWall);
    s.run(6); street.run(6);
    assert.ok(Math.abs(s.turned - street.turned) < 1e-9);
  }
});

test('running up a wall, or in a locked view, it stays as it was', () => {
  for (const set of [(s) => { s.entity.heading = Math.PI / 2; }, (s) => s.system.setViewLocked(true)]) {
    const s = downStreet(0, runsOn(-1, { street: false })), plain = downStreet(0, { ...onWall, street: false });
    for (const one of [s, plain]) { set(one); one.run(4); }
    assert.ok(Math.abs(s.c.position.x - plain.c.position.x) < 1e-9 && Math.abs(s.turned - plain.turned) < 1e-9);
  }
});
