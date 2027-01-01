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

// Spider-Man along a street (14 m wide unless said) down +Z (his right is -X), and the swing cam on him, on a phone held upright
function downStreet(x, { street = true, width = 14, ...changes } = {}) {
  const listens = { addEventListener() {} };
  const entity = {
    position: new Vector3(x, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
    state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 0, ...changes
  };
  const road = { w: width };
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

test('by a wall it goes round less the wider the street', () => {
  const turned = [6, 9, 14, 20, 26].map((width) => { const s = downStreet(-width / 2 - 5, { ...onWall, width }); s.run(6); return s.turned; });
  const text = turned.map((v) => v.toFixed(3)).join(' ');
  assert.ok(turned[1] > 0.155 && turned[1] < 0.18, `a little on a side street (${text})`);
  assert.ok(turned[2] < turned[1] - 0.005 && turned[3] < turned[2] - 0.01, `less on an avenue, and less again on a wide one (${text})`);
  assert.ok(turned[3] > 0.12 && turned[3] < 0.145 && Math.abs(turned[4] - turned[3]) < 0.005, `but still some (${text})`);
});
