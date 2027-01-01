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

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(listener);
    },
    dispatch(type, event = {}) {
      for (const listener of listeners.get(type) || []) listener(event);
    }
  };
}

function cameraHarness(entity = {
  position: new Vector3(0, 0, 100), heading: 0, speed: 0, type: 'car',
  chaseDistance: 6.9, chaseHeight: 2.12, cameraTargetOffset: new Vector3(0, 1, 0)
}) {
  const window = eventTarget();
  const document = { ...eventTarget(), hidden: false };
  const canvas = { ...eventTarget(), style: {} };
  const controls = eventTarget();
  const captured = new Set();
  canvas.setPointerCapture = (id) => captured.add(id);
  canvas.hasPointerCapture = (id) => captured.has(id);
  canvas.releasePointerCapture = (id) => {
    captured.delete(id);
    canvas.dispatch('lostpointercapture', { pointerId: id });
  };
  window.innerWidth = 1600;
  window.innerHeight = 900;
  const { CameraSystem } = loadModule(source, {
    globals: { window, document },
    imports: { 'three/webgpu': { Vector3, PerspectiveCamera }, './landmarks.js': {} }
  });
  const camera = new CameraSystem(canvas, { getActiveEntity: () => entity });
  return {
    camera, canvas, controls, window, document, captured, entity,
    pointer(target, type, id, x, y = 0, pointerType = 'touch', button = 0) {
      const event = {
        pointerId: id, clientX: x, clientY: y, pointerType, button,
        prevented: false, preventDefault() { this.prevented = true; }
      };
      // Captured pointers keep reaching the canvas after moving over the controls.
      (captured.has(id) ? canvas : target).dispatch(type, event);
      window.dispatch(type, event);
      return event;
    }
  };
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should equal ${expected}`);
}

test('UI touches neither move nor release an active canvas orbit', () => {
  const h = cameraHarness();
  assert.equal(h.canvas.style.touchAction, 'none');
  h.pointer(h.controls, 'pointerdown', 1, 20);
  h.pointer(h.canvas, 'pointerdown', 2, 100);
  assert.equal(h.captured.has(1), false);
  assert.equal(h.captured.has(2), true);

  h.pointer(h.controls, 'pointermove', 1, 300);
  close(h.camera.orbitYawOffset, 0);
  h.pointer(h.controls, 'pointerup', 1, 300);
  assert.equal(h.camera.isDragging, true);
  h.pointer(h.controls, 'pointermove', 2, 110);
  close(h.camera.orbitYawOffset, -0.065);
  h.pointer(h.controls, 'pointerup', 2, 110);
  assert.equal(h.camera.isDragging, false);
});

test('a thumb landing beside the stick never turns the view; the mouse there still does', () => {
  const h = cameraHarness();
  h.camera.isReserved = (x) => x < 200;
  h.pointer(h.canvas, 'pointerdown', 1, 150);
  h.pointer(h.canvas, 'pointermove', 1, 260);
  assert.equal(h.camera.isDragging, false);
  close(h.camera.orbitYawOffset, 0);
  // (nor does it make a pinch of the other thumb's drag)
  h.pointer(h.canvas, 'pointerdown', 2, 300);
  h.pointer(h.canvas, 'pointermove', 1, 100);
  h.pointer(h.canvas, 'pointermove', 2, 310);
  close(h.camera.orbitYawOffset, -0.065);
  close(h.camera.zoomMultiplier, 1);
  h.pointer(h.canvas, 'pointerup', 2, 310);
  h.pointer(h.canvas, 'pointerdown', 3, 150, 0, 'mouse');
  h.pointer(h.canvas, 'pointermove', 3, 160, 0, 'mouse');
  close(h.camera.orbitYawOffset, -0.13);
});

test('two canvas touches pinch without orbiting and one remaining touch resumes smoothly', () => {
  const h = cameraHarness();
  h.pointer(h.canvas, 'pointerdown', 1, 0);
  h.pointer(h.canvas, 'pointerdown', 2, 100);
  h.pointer(h.canvas, 'pointermove', 2, 200);
  close(h.camera.zoomMultiplier, 0.5);
  close(h.camera.orbitYawOffset, 0);
  close(h.camera.orbitPitchOffset, 0.09);
  h.pointer(h.canvas, 'pointermove', 1, 100);
  close(h.camera.zoomMultiplier, 1);
  h.pointer(h.canvas, 'pointerup', 2, 200);
  h.pointer(h.canvas, 'pointermove', 1, 110);
  close(h.camera.orbitYawOffset, -0.065);
  close(h.camera.zoomMultiplier, 1);
});

test('extra fingers are ignored and coincident pinch points keep zoom finite', () => {
  const h = cameraHarness();
  h.pointer(h.canvas, 'pointerdown', 1, 0);
  h.pointer(h.canvas, 'pointerdown', 2, 100);
  h.pointer(h.canvas, 'pointerdown', 3, 300);
  h.pointer(h.canvas, 'pointermove', 3, 500);
  close(h.camera.zoomMultiplier, 1);
  h.pointer(h.canvas, 'pointermove', 2, 0);
  h.pointer(h.canvas, 'pointermove', 2, 10);
  assert.equal(Number.isFinite(h.camera.zoomMultiplier), true);
  h.pointer(h.canvas, 'pointerup', 3, 500);
  assert.equal(h.camera.isDragging, true);
});

for (const interruption of ['pointercancel', 'lostpointercapture', 'blur', 'hidden']) {
  test(`${interruption} ends capture without a stuck drag or jump on the next gesture`, () => {
    const h = cameraHarness();
    h.pointer(h.canvas, 'pointerdown', 1, 0);
    h.pointer(h.canvas, 'pointermove', 1, 10);
    if (interruption === 'blur' || interruption === 'hidden') h.pointer(h.canvas, 'pointerdown', 3, 100);
    if (interruption === 'blur') h.window.dispatch('blur');
    else if (interruption === 'hidden') {
      h.document.hidden = true;
      h.document.dispatch('visibilitychange');
    } else if (interruption === 'lostpointercapture') h.canvas.releasePointerCapture(1);
    else h.pointer(h.canvas, interruption, 1, 10);
    assert.equal(h.camera.isDragging, false);
    assert.equal(h.captured.size, 0);
    h.pointer(h.canvas, 'pointermove', 1, 500);
    close(h.camera.orbitYawOffset, -0.065);
    h.pointer(h.canvas, 'pointerdown', 2, 600);
    h.pointer(h.canvas, 'pointermove', 2, 610);
    close(h.camera.orbitYawOffset, -0.13);
  });
}

test('cancelling one pinch pointer leaves the other ready for orbit', () => {
  const h = cameraHarness();
  h.pointer(h.canvas, 'pointerdown', 1, 0);
  h.pointer(h.canvas, 'pointerdown', 2, 100);
  h.pointer(h.canvas, 'pointermove', 1, 20);
  h.pointer(h.canvas, 'pointercancel', 2, 100);
  assert.equal(h.camera.isDragging, true);
  h.pointer(h.canvas, 'pointermove', 1, 30);
  close(h.camera.orbitYawOffset, -0.065);
});

test('mouse orbit and wheel zoom retain their behavior and bounds', () => {
  const h = cameraHarness();
  h.pointer(h.canvas, 'pointerdown', 1, 0, 0, 'mouse', 2);
  assert.equal(h.camera.isDragging, false);
  h.pointer(h.canvas, 'pointerdown', 1, 0, 0, 'mouse');
  h.pointer(h.canvas, 'pointermove', 1, 10, 20, 'mouse');
  close(h.camera.orbitYawOffset, -0.065);
  close(h.camera.orbitPitchOffset, 0.19);
  h.pointer(h.canvas, 'pointerup', 1, 10, 20, 'mouse');
  let prevented = false;
  h.canvas.dispatch('wheel', { deltaY: 100, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  close(h.camera.zoomMultiplier, 1.1);
  h.canvas.dispatch('wheel', { deltaY: -10000, preventDefault() {} });
  close(h.camera.zoomMultiplier, 0.45);
  h.canvas.dispatch('wheel', { deltaY: 10000, preventDefault() {} });
  close(h.camera.zoomMultiplier, 2.4);
});

for (const preset of ['chase', 'observatory', 'drone']) {
  test(`teleport after driving, orbiting and ${preset} snaps to a fresh chase view`, () => {
    const h = cameraHarness();
    h.entity.speed = 45;
    for (let i = 0; i < 180; i++) h.camera.update(1 / 60, i / 60);
    assert.ok(h.camera.smoothedSpeed > 44);
    h.pointer(h.canvas, 'pointerdown', 1, 0);
    h.pointer(h.canvas, 'pointermove', 1, 200, 80);
    h.pointer(h.canvas, 'pointerup', 1, 200, 80);
    h.canvas.dispatch('wheel', { deltaY: 1000, preventDefault() {} });
    h.camera.setCameraPreset(preset, true);
    h.camera.update(1 / 60, 4);

    h.entity.position.set(-200, 20, 5300);
    h.entity.heading = -Math.PI / 2;
    h.entity.speed = 0;
    h.camera.resetForTeleport();
    const fresh = cameraHarness(h.entity).camera;
    assert.equal(h.camera.activePresetId, 'chase');
    assert.equal(h.camera.camera.fov, fresh.camera.fov);
    // Compare arrival, follow re-anchoring, and movement after arrival, including a change in height.
    for (let i = 0; i < 3; i++) {
      if (i === 2) h.entity.position.set(-205, 23, 5304);
      h.camera.update(1 / 60, 5 + i / 60);
      fresh.update(1 / 60, 5 + i / 60);
      for (const field of ['currentPos', 'currentLookAt']) {
        for (const axis of ['x', 'y', 'z']) close(h.camera[field][axis], fresh[field][axis]);
      }
      for (const axis of ['x', 'y', 'z']) {
        close(h.camera.camera.position[axis], fresh.camera.position[axis]);
        close(h.camera.camera.target[axis], fresh.camera.target[axis]);
      }
    }
  });
}

test('teleport releases every camera pointer and ignores old gestures before accepting a new drag', () => {
  const h = cameraHarness();
  h.pointer(h.canvas, 'pointerdown', 1, 0);
  h.pointer(h.canvas, 'pointermove', 1, 20, 40);
  h.pointer(h.canvas, 'pointerdown', 2, 100);
  h.pointer(h.canvas, 'pointermove', 2, 200);
  assert.equal(h.captured.size, 2);
  h.camera.resetForTeleport();
  assert.equal(h.captured.size, 0);
  assert.equal(h.camera.isDragging, false);
  assert.equal(h.camera.userOrbitTimer, 0);
  for (const id of [1, 2]) {
    h.pointer(h.canvas, 'pointermove', id, 500, 500);
    h.pointer(h.canvas, 'pointerup', id, 500, 500);
  }
  close(h.camera.orbitYawOffset, 0);
  close(h.camera.orbitPitchOffset, 0.09);
  close(h.camera.zoomMultiplier, 1);
  h.pointer(h.canvas, 'pointerdown', 3, 600);
  h.pointer(h.canvas, 'pointermove', 3, 610);
  close(h.camera.orbitYawOffset, -0.065);
  assert.equal(h.camera.isDragging, true);
});

test('the swing cam is slow to follow Spider-Man round a change of direction, then catches up', () => {
  const lag = (preset) => {
    const h = cameraHarness({
      position: new Vector3(0, 20, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
      chaseDistance: 4.6, chaseHeight: 1.7, cameraTargetOffset: new Vector3(0, 1.3, 0)
    });
    h.camera.setCameraPreset(preset, true);
    for (let i = 0; i < 60; i++) h.camera.update(1 / 60, i / 60);
    h.entity.heading = 0.6; // a zigzag's new swing sets off the other way
    const offsets = [];
    for (let i = 0; i < 240; i++) {
      h.camera.update(1 / 60, 1 + i / 60);
      offsets.push(-h.camera.orbitYawOffset);
    }
    return { early: offsets[23], late: offsets[239] };
  };
  const swing = lag('swing'), chase = lag('chase');
  assert.ok(swing.early > 0.45, `still looking the old way at first (${swing.early.toFixed(2)} of 0.6 rad)`);
  assert.ok(swing.early > chase.early + 0.08, 'later to react than the chase cam');
  assert.ok(Math.abs(swing.late) < 0.05, `settles behind him (${swing.late.toFixed(3)})`);
});

test('whipping round a corner, the swing cam locks on close behind Spider-Man and turns with him, just lagging', () => {
  const turn = (state) => {
    const h = cameraHarness({
      position: new Vector3(0, 20, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
      chaseDistance: 4.6, chaseHeight: 1.7, cameraTargetOffset: new Vector3(0, 1.3, 0), state: 'air', cameraLock: 0
    });
    h.camera.setCameraPreset('swing', true);
    for (let i = 0; i < 60; i++) h.camera.update(1 / 60, i / 60);
    h.entity.state = state;
    h.entity.cameraLock = state === 'whip' ? 0.8 : 0;
    let worst = 0;
    // A quarter turn round the corner in 0.6 s
    for (let i = 1; i <= 36; i++) {
      h.entity.heading = (Math.PI / 2) * i / 36;
      h.camera.update(1 / 60, 1 + i / 60);
      worst = Math.max(worst, Math.abs(h.camera.orbitYawOffset));
    }
    return worst;
  };
  const whip = turn('whip'), air = turn('air');
  assert.ok(whip > 0.1 && whip < 0.5, `close behind him, a little late (${whip.toFixed(2)} rad off)`);
  assert.ok(air > 0.8, `a turn in the air still lags (${air.toFixed(2)} rad)`);
});

test('the swing cam dips behind Spider-Man through the swing and rises above him at its end, at any height', () => {
  const heightAt = (altitude, swingCam, swingRise = 0) => {
    const h = cameraHarness({
      position: new Vector3(0, altitude, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
      chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
      state: 'swing', cameraLock: 0, altitude, swingCam, swingRise
    });
    h.camera.setCameraPreset('swing', true);
    for (let i = 0; i < 300; i++) h.camera.update(1 / 60, i / 60);
    return h.camera.camera.position.y - altitude;
  };
  for (const altitude of [20, 80]) {
    const bottom = heightAt(altitude, 'swing', 0), end = heightAt(altitude, 'swing', 1);
    assert.ok(bottom < 0, `${altitude} m up, low behind him through the bottom (${bottom.toFixed(1)} m)`);
    assert.ok(end > 2.5, `${altitude} m up, above him at the end of the swing (${end.toFixed(1)} m)`);
  }
  assert.ok(Math.abs(heightAt(20, 'swing', 1) - heightAt(80, 'swing', 1)) < 0.01, 'the same at any height');
  const launch = heightAt(12, 'launch');
  assert.ok(launch < 0, `climbing off the ground, below him looking up (${launch.toFixed(1)} m)`);
  const off = heightAt(6, 'off');
  assert.ok(Math.abs(off - 4.9) < 0.5, `not swinging: the usual height (${off.toFixed(1)} m)`);
});

test('climbing up the far side of a swing, the swing cam stays above Spider-Man, not under him', () => {
  const h = cameraHarness({
    position: new Vector3(0, 40, 100), velocity: new Vector3(0, 14, 14), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
    state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 1, swingUp: new Vector3(0, 0.7, 0.7)
  });
  h.camera.setCameraPreset('swing', true);
  for (let i = 0; i < 90; i++) {
    h.entity.position.y += 14 / 60;
    h.entity.position.z += 14 / 60;
    h.entity.altitude = h.entity.position.y;
    h.camera.update(1 / 60, i / 60);
  }
  const rel = h.camera.camera.position.y - (h.entity.position.y + 1);
  assert.ok(rel > 0.5, `${rel.toFixed(1)} m above his chest`);
});

test('up at the end of the swing the swing cam looks further down, and sinks back slowly as he falls into the next', () => {
  const h = cameraHarness({
    position: new Vector3(0, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
    state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 0
  });
  h.camera.setCameraPreset('swing', true);
  const pitch = () => {
    const c = h.camera.camera;
    return Math.atan2(c.position.y - c.target.y, Math.hypot(c.position.x - c.target.x, c.position.z - c.target.z));
  };
  for (let i = 0; i < 300; i++) h.camera.update(1 / 60, i / 60);
  const lowPitch = pitch();
  h.entity.swingRise = 1;
  for (let i = 0; i < 120; i++) h.camera.update(1 / 60, 5 + i / 60);
  const top = h.camera.camera.position.y - 40, highPitch = pitch();
  assert.ok(top > 4, `up high (${top.toFixed(1)} m)`);
  assert.ok(highPitch > lowPitch + 0.3, `looking down more steeply (${highPitch.toFixed(2)} against ${lowPitch.toFixed(2)} rad)`);
  h.entity.swingRise = 0;
  for (let i = 0; i < 30; i++) h.camera.update(1 / 60, 7 + i / 60);
  const after = h.camera.camera.position.y - 40;
  assert.ok(after > top - 3, `half a second later, still on its way down (${after.toFixed(1)} m)`);
});

test('up the far side of a swing the swing cam looks up with him, towards the sky ahead', () => {
  const h = cameraHarness({
    position: new Vector3(0, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
    state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 0, swingLookUp: 1
  });
  h.camera.setCameraPreset('swing', true);
  for (let i = 0; i < 120; i++) h.camera.update(1 / 60, i / 60);
  const c = h.camera.camera;
  assert.ok(c.target.y > c.position.y + 2, `looking up (aim ${(c.target.y - c.position.y).toFixed(1)} m above the camera)`);
  assert.ok(c.position.y < 40 + 1, 'from low behind him');
});

test('a view dragged round or up or down drifts back behind him unless locked; unlocking brings it back', () => {
  const h = cameraHarness({
    position: new Vector3(0, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, cameraTargetOffset: new Vector3(0, 1.3, 0), state: 'air', cameraLock: 0
  });
  const drag = () => {
    h.camera.orbitPitchOffset = 0.5;
    h.camera.orbitYawOffset = 1.2;
    h.camera.userOrbitTimer = 4;
  };
  const settle = (seconds) => { for (let i = 0; i < 60 * seconds; i++) h.camera.update(1 / 60, i / 60); };
  drag();
  settle(10);
  assert.ok(Math.abs(h.camera.orbitPitchOffset - 0.09) < 0.02, 'unlocked: back to the usual tilt');
  assert.ok(Math.abs(h.camera.orbitYawOffset) < 0.05, 'unlocked: back behind him');

  h.camera.setViewLocked(true);
  drag();
  settle(10);
  assert.equal(h.camera.orbitPitchOffset, 0.5, 'locked: tilt stays where it was put');
  assert.ok(Math.abs(h.camera.orbitYawOffset - 1.2) < 1e-9, 'locked: stays round to the side');
  // he turns (the stick, read against the camera, sends him off the way it looks): the view keeps looking the same way
  const yaw = () => h.entity.heading + h.camera.orbitYawOffset;
  const before = yaw();
  h.entity.heading = 1.2;
  settle(10);
  assert.ok(Math.abs(yaw() - before) < 1e-9, 'still looking the same way after he turns');

  h.camera.setViewLocked(false);
  settle(10);
  assert.ok(Math.abs(h.camera.orbitPitchOffset - 0.09) < 0.02 && Math.abs(h.camera.orbitYawOffset) < 0.05, 'unlocked: all the way back');
});

test('letting go of a swing, the swing cam tips up over Spider-Man by itself, then eases back through the next swing', () => {
  const start = () => {
    const h = cameraHarness({
      position: new Vector3(0, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
      chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
      state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 0, swingOnWeb: true
    });
    h.camera.setCameraPreset('swing', true);
    h.time = 0;
    h.run = (seconds) => { for (let i = 0; i < seconds * 60; i++) h.camera.update(1 / 60, h.time += 1 / 60); };
    h.height = () => h.camera.camera.position.y - 40;
    h.back = () => 100 - h.camera.camera.position.z;
    h.pitch = () => {
      const c = h.camera.camera;
      return Math.atan2(c.position.y - c.target.y, Math.hypot(c.position.x - c.target.x, c.position.z - c.target.z));
    };
    return h;
  };
  const h = start();
  h.run(5);
  const height = h.height(), back = h.back(), pitch = h.pitch();
  // (swingRise is left at 0 all through, to tell this tip from the rise it comes on top of)
  h.entity.swingOnWeb = false;
  h.run(0.75);
  assert.ok(h.height() > height + 1.5, `higher (${(h.height() - height).toFixed(1)} m)`);
  assert.ok(h.back() < back - 0.2, `and in over him (${(back - h.back()).toFixed(1)} m)`);
  assert.ok(h.pitch() > pitch + 0.08, `looking down on him more (${(h.pitch() - pitch).toFixed(2)} rad)`);
  h.entity.swingOnWeb = true; // the next web
  h.run(0.5);
  assert.ok(h.height() > height + 1.5, `still up there as the next swing starts (${(h.height() - height).toFixed(1)} m)`);
  h.run(1.5);
  const partway = h.height() - height;
  assert.ok(partway > 0.15 && partway < 1.5, `on its way back through the swing (${partway.toFixed(1)} m)`);
  h.run(4);
  assert.ok(Math.abs(h.height() - height) < 0.05, `back where it was (${(h.height() - height).toFixed(2)} m)`);
  assert.ok(Math.abs(h.pitch() - pitch) < 0.01, 'looking as it did');

  // A view dragged up tips no further than a drag can take it; a locked view doesn't tip at all; landing ends it
  const dragged = start();
  dragged.camera.setViewLocked(true);
  dragged.run(5);
  const lockedHeight = dragged.height();
  dragged.entity.swingOnWeb = false;
  dragged.run(0.75);
  assert.ok(Math.abs(dragged.height() - lockedHeight) < 0.01, 'a locked view stays as it was put');
  const landed = start();
  landed.run(5);
  landed.entity.swingOnWeb = false;
  landed.entity.swingCam = 'off';
  landed.entity.swingOnWeb = false;
  landed.run(0.1);
  assert.equal(landed.camera.swingKickHold, 0, 'landing straight off the web: no tip');
});

test('crawling sideways, the camera looks along the wall down the street, on a phone held upright as on a wide screen', () => {
  // (a wall ahead of him, heading +z; +x is his left)
  const view = (aspect, side, room = 1) => {
    const h = cameraHarness({
      position: new Vector3(0, 40, 100), velocity: new Vector3(0, 0, 0), heading: 0, speed: 0, type: 'spider',
      chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
      state: 'wall', cameraLock: 0.5, altitude: 40, swingCam: 'off', swingUp: new Vector3(0, 1, 0),
      cameraPitch: 0, cameraSide: side, cameraFar: 1, cameraRoom: room, cameraSoft: 1
    });
    h.camera.setCameraPreset('swing', true);
    h.camera.camera.aspect = aspect;
    for (let i = 0; i < 300; i++) h.camera.update(1 / 60, i / 60);
    const c = h.camera.camera.position, t = h.camera.camera.target, way = Math.sign(side);
    // (degrees into the wall from straight along it)
    const into = (a, b) => Math.atan2(b.z - a.z, (b.x - a.x) * way) * 180 / Math.PI;
    return { half: Math.atan(Math.tan(h.camera.camera.fov * Math.PI / 360) * aspect) * 180 / Math.PI, look: into(c, t), him: into(c, { x: 0, z: 100 }), out: 100 - c.z, down: c.y - t.y };
  };
  for (const aspect of [0.46, 1.78]) for (const side of [0.8, -0.8]) {
    const v = view(aspect, side);
    assert.ok(v.look > 0 && v.look < 0.4 * v.half, `${aspect}: the street has its share of the frame (${v.look.toFixed(1)}° into the wall, of ${v.half.toFixed(1)}° either side)`);
    assert.ok(v.him > v.look && v.him - v.look < 0.7 * v.half, `and he's well inside it, on the other side (${(v.him - v.look).toFixed(1)}°)`);
    assert.ok(v.out > 1 && v.down > 0, 'off the wall, looking down a little');
  }
  assert.ok(view(0.46, 0.8, 0).look > 60, 'with no room behind him, square on to the wall');
});

test('crawling a wall, the swing cam frames Spider-Man near the middle looking up it as looking down, and stands further back', () => {
  // On the face of a building ahead of him (heading +z), `pitch` up the wall (+) or down it (-), `height` above the
  // street, the camera pulled back for the wall by `far` (0 .. 1). Returns his angle from the middle of the view
  // (degrees, + above it) and how far the camera is from him
  const frame = (pitch, height, far = 1, speed = 0) => {
    const h = cameraHarness({
      position: new Vector3(0, height, 100), velocity: new Vector3(0, Math.sign(pitch) * speed, 0), heading: 0, speed, type: 'spider',
      chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
      state: 'wall', cameraLock: 0.5, altitude: height, swingCam: 'off', swingUp: new Vector3(0, 1, 0),
      cameraPitch: pitch, cameraSide: 0, cameraFar: far
    });
    h.camera.setCameraPreset('swing', true);
    for (let i = 0; i < 240; i++) h.camera.update(1 / 60, i / 60);
    const c = h.camera.camera.position, t = h.camera.camera.target, me = { x: 0, y: height + 1, z: 100 };
    const pitchOf = (a, b) => Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) * 180 / Math.PI;
    return { off: pitchOf(c, me) - pitchOf(c, t), dist: Math.hypot(me.x - c.x, me.y - c.y, me.z - c.z), below: me.y - c.y };
  };
  const half = 58 / 2;
  for (const speed of [0, 4.2]) {
    const up = frame(0.8, 60, 1, speed), down = frame(-0.8, 60, 1, speed);
    assert.ok(up.off < 0 && up.off > -0.3 * half, `climbing (${speed} m/s): a little below the middle (${up.off.toFixed(1)}°), not down at the bottom`);
    assert.ok(down.off > 0 && down.off < 0.3 * half, `crawling down (${speed} m/s): a little above it (${down.off.toFixed(1)}°)`);
    assert.ok(Math.abs(up.off + down.off) < 1, 'the one as far below as the other is above');
    assert.ok(up.below > 5, `climbing, the camera is well below him (${up.below.toFixed(1)} m)`);
    assert.ok(up.dist > 12 && up.dist < 22 && down.dist > 12 && down.dist < 22, `well back from him either way (${up.dist.toFixed(1)} m, ${down.dist.toFixed(1)} m)`);
  }
  // Near the foot of the wall the camera can't go below the street: it looks up at him less steeply instead
  for (const height of [2, 6]) {
    const low = frame(0.8, height);
    assert.ok(low.off < 0 && low.off > -0.3 * half, `${height} m up, still in view near the middle (${low.off.toFixed(1)}°)`);
  }
  // On the wall it stands further back than it would off it
  for (const pitch of [0.8, -0.8, 0]) {
    const near = frame(pitch, 60, 0), farther = frame(pitch, 60, 1);
    assert.ok(farther.dist > near.dist * 1.05, `pitch ${pitch}: ${farther.dist.toFixed(1)} m against ${near.dist.toFixed(1)} m`);
  }
});

test('drawing a slingshot, the camera leads: it keeps its view as he turns to it, and turns only as he steps round', () => {
  const entity = {
    position: new Vector3(0, 0, 0), heading: 0, speed: 0, type: 'spider', state: 'sling', cameraLock: 1, cameraTurn: 0,
    chaseDistance: 6, chaseHeight: 2, cameraTargetOffset: new Vector3(0, 1, 0)
  };
  const { camera } = cameraHarness(entity);
  camera.update(1 / 60, 0);
  camera.orbitYawOffset = 1;
  for (let i = 0; i < 600; i++) {
    camera.update(1 / 60, 0);
    entity.heading += (camera.aimYaw - entity.heading) * 0.2;
  }
  assert.ok(Math.abs(camera.aimYaw - 1) < 1e-9, `stays put (${camera.aimYaw})`);
  assert.ok(Math.abs(entity.heading - 1) < 1e-6, 'and he faces it');
  entity.cameraTurn = 0.2;
  camera.update(1 / 60, 0);
  assert.ok(Math.abs(camera.aimYaw - 1.2) < 1e-6);
  assert.equal(entity.cameraTurn, 0, 'taken up once');
  camera.setCameraPreset('action');
  camera.update(1 / 60, 0);
  assert.equal(camera.aimYaw, null, 'a view fixed to him leads him nowhere');
});

test('behind Spider-Man the camera never lurches: a change of view starts gently, and a dead stop is ridden out', () => {
  for (const preset of ['chase', 'swing']) {
    const entity = {
      position: new Vector3(0, 40, 0), velocity: new Vector3(0, 0, 40), heading: 0, speed: 40, type: 'spider', state: 'air',
      chaseDistance: 6, chaseHeight: 2, cameraTargetOffset: new Vector3(0, 1, 0), cameraJolt: new Vector3()
    };
    const { camera } = cameraHarness(entity);
    camera.setCameraPreset(preset);
    const dt = 1 / 60, seen = [];
    const run = (seconds) => {
      for (let i = 0; i < seconds * 60; i++) {
        entity.position.z += entity.velocity.z * dt;
        camera.update(dt, 0);
        seen.push(camera.currentPos.z);
      }
    };
    const worst = () => {
      let most = 0;
      for (let i = 2; i < seen.length; i++) most = Math.max(most, Math.abs(seen[i] - 2 * seen[i - 1] + seen[i - 2]));
      return most;
    };
    run(3);
    seen.length = 0;
    run(0.2);
    entity.velocity.z = 0; entity.speed = 0; // into a wall
    run(2);
    assert.ok(worst() < 0.25, `${preset}: stopped dead from 40 m/s, the camera's own step changes by ${(worst() * 100).toFixed(0)} cm a frame`);
    seen.length = 0;
    run(0.2);
    entity.position.z += 1.2; entity.cameraJolt.z = 1.2; // hauled up over a parapet
    run(1);
    assert.ok(worst() < 0.1, `${preset}: put 1.2 m on, ${(worst() * 100).toFixed(0)} cm`);
    assert.equal(entity.cameraJolt.z, 0, 'taken up once');
  }
});

test('a hard landing knocks the view down a little, and it comes back', () => {
  const entity = {
    position: new Vector3(0, 0, 0), velocity: new Vector3(), heading: 0, speed: 0, type: 'spider', state: 'ground',
    chaseDistance: 6, chaseHeight: 2, cameraTargetOffset: new Vector3(0, 1, 0), impact: 0
  };
  const { camera } = cameraHarness(entity);
  camera.setCameraPreset('chase');
  for (let i = 0; i < 300; i++) camera.update(1 / 60, 0);
  const rest = camera.currentPos.y;
  entity.impact = 1;
  let low = rest;
  for (let i = 0; i < 90; i++) { camera.update(1 / 60, 0); low = Math.min(low, camera.currentPos.y); }
  assert.equal(entity.impact, 0);
  assert.ok(rest - low > 0.1 && rest - low < 0.6, `${(rest - low).toFixed(2)} m`);
  assert.ok(Math.abs(camera.currentPos.y - rest) < 0.01, 'and is back');
});

// Spider-Man along a 14 m wide street down +Z (his right is -X), and the swing cam on him, on a phone held upright
function downStreet(x, { street = true, ...changes } = {}) {
  const h = cameraHarness({
    position: new Vector3(x, 40, 100), velocity: new Vector3(0, 0, 20), heading: 0, speed: 20, type: 'spider',
    chaseDistance: 4.6, chaseHeight: 1.7, chaseZoom: 2.4, cameraTargetOffset: new Vector3(0, 1.3, 0),
    state: 'swing', cameraLock: 0, altitude: 40, swingCam: 'swing', swingRise: 0, ...changes
  });
  const road = { w: 14 };
  h.camera.controllerManager = {
    getActiveEntity: () => h.entity,
    streetAlong: (px, pz, dx, dz, radius, only) => street && (!only || only === road) && Math.abs(px) < radius && Math.abs(dz) > 0.86 * Math.hypot(dx, dz)
      ? { road, x: 0, z: pz, dx: 0, dz: 1 } : null
  };
  h.camera.onResize(390, 844);
  h.camera.setCameraPreset('swing', true);
  let clock = 0;
  const c = h.camera.camera;
  return {
    h, c,
    run(seconds, each) { for (let i = 0; i < seconds * 60; i++) { each?.(i / 60); h.entity.position.z += h.entity.velocity.z / 60; h.camera.update(1 / 60, clock += 1 / 60); } },
    // (which way it looks, and how far to the right of that he and the street ahead are, in shares of half the view's width)
    get turned() { return -Math.atan2(c.target.x - c.position.x, c.target.z - c.position.z); },
    get half() { return Math.atan(Math.tan(c.fov * Math.PI / 360) * c.aspect); },
    get him() { return (-Math.atan2(h.entity.position.x - c.position.x, h.entity.position.z - c.position.z) - this.turned) / this.half; }
  };
}
// (what main.js reads the stick against)
function stickYaw({ h, c }) {
  c.getWorldDirection = (v) => v.subVectors(c.target, c.position).normalize();
  return h.camera.yaw;
}

test('over either sidewalk the swing cam stays by the kerb and turns a little towards him, with him and the street ahead both in view', () => {
  for (const side of [1, -1]) {
    const s = downStreet(-9 * side);
    s.run(4);
    assert.ok(Math.abs(s.c.position.x) < 7.05 && -s.c.position.x * side > 5, `by the kerb on his side (${s.c.position.x.toFixed(1)} m from the middle)`);
    assert.ok(s.turned * side > 0.01 && s.turned * side < 0.2, `turned a little towards him (${s.turned.toFixed(3)} rad)`);
    assert.ok(s.him * side > 0.05 && s.him * side < 0.7, `he's in view (${s.him.toFixed(2)})`);
    assert.ok(Math.abs(s.turned) / s.half < 0.6, 'and so is the street ahead');
    assert.ok(Math.abs(stickYaw(s)) < 1e-6, 'the stick straight up still means straight down the street');
  }
});

test('running along a wall the swing cam stands out over the street, not along the wall behind him', () => {
  const s = downStreet(-13.5, { state: 'wallrun', swingCam: 'off', cameraLock: 0.8 }), v192 = downStreet(-13.5, { state: 'wallrun', swingCam: 'off', cameraLock: 0.8, street: false });
  s.run(4); v192.run(4);
  assert.ok(Math.abs(v192.c.position.x + 13.5) < 0.1, 'left to itself, right behind him');
  assert.ok(s.c.position.x > -10.5, `3 m or more out from the wall (${s.c.position.x.toFixed(1)})`);
  assert.ok(Math.abs(s.him) < 0.7 && Math.abs(s.turned) / s.half < 0.6, 'he and the street ahead are both in view');
});

test('swinging out over the sidewalk and back, the swing cam moves less than it did and never lurches', () => {
  const swing = (street) => {
    const s = downStreet(0, { street }), xs = [], turns = [];
    s.run(12, (t) => { s.h.entity.position.x = -9 * Math.sin(t * 1.5); if (t > 3) { xs.push(s.c.position.x); turns.push(s.turned); } });
    const fastest = (list) => Math.max(...list.slice(1).map((v, i) => Math.abs(v - list[i]) * 60));
    const jerk = (list) => fastest(list.slice(1).map((v, i) => (v - list[i]) * 60));
    return { far: Math.max(...xs.map(Math.abs)), turn: fastest(turns), jerk: jerk(xs) };
  };
  const now = swing(true), before = swing(false);
  assert.ok(before.far > 8 && now.far < 7.5, `between the kerbs (${now.far.toFixed(1)} m out, not ${before.far.toFixed(1)})`);
  assert.ok(now.turn < 0.3, `turning slowly (${now.turn.toFixed(2)} rad/s)`);
  assert.ok(now.jerk < 40, `no lurch (${now.jerk.toFixed(0)} m/s2)`);
});

test('the swing cam starts keeping to the street, and stops, as slowly as it pans', () => {
  const s = downStreet(-10, { state: 'ground', swingCam: 'off' });
  s.run(3);
  assert.ok(Math.abs(s.c.position.x + 10) < 0.1, 'on foot it is right behind him, on the sidewalk too');
  let last = s.c.position.x, fastest = 0;
  const watch = () => { fastest = Math.max(fastest, Math.abs(s.c.position.x - last) * 60); last = s.c.position.x; };
  Object.assign(s.h.entity, { state: 'swing', swingCam: 'swing' });
  s.run(0.25, watch);
  assert.ok(s.c.position.x < -9.5, 'barely set off after a quarter of a second');
  s.run(5, watch);
  assert.ok(s.c.position.x > -7.05, 'there in the end');
  Object.assign(s.h.entity, { state: 'ground', swingCam: 'off' });
  s.run(6, watch);
  assert.ok(Math.abs(s.c.position.x + 10) < 0.1, 'and back behind him');
  assert.ok(fastest < 3.5, `slowly (${fastest.toFixed(1)} m/s)`);
});

test('a locked view, one turned across the street, and the middle of the street are left as they were', () => {
  for (const [x, set] of [[-10, (h) => h.camera.setViewLocked(true)], [-10, (h) => { h.entity.heading = Math.PI / 2; }], [3, () => {}]]) {
    const on = downStreet(x), off = downStreet(x, { street: false });
    for (const s of [on, off]) { set(s.h); s.run(4); }
    for (const axis of ['x', 'y', 'z']) { close(on.c.position[axis], off.c.position[axis]); close(on.c.target[axis], off.c.target[axis]); }
  }
});
