const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { loadModule } = require('./helpers/module.cjs');

const spiderSource = readFileSync(join(__dirname, '../js/spiderman.js'), 'utf8');
const controllersSource = readFileSync(join(__dirname, '../js/controllers.js'), 'utf8');

// Just enough of three.js for the swing physics (the model and the webs are not built here)
class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setScalar(s) { return this.set(s, s, s); }
  copy(v) { return this.set(v.x, v.y, v.z); }
  add(v) { return this.set(this.x + v.x, this.y + v.y, this.z + v.z); }
  addScaledVector(v, s) { return this.set(this.x + v.x * s, this.y + v.y * s, this.z + v.z * s); }
  sub(v) { return this.subVectors(this, v); }
  subVectors(a, b) { return this.set(a.x - b.x, a.y - b.y, a.z - b.z); }
  multiplyScalar(s) { return this.set(this.x * s, this.y * s, this.z * s); }
  divideScalar(s) { return this.multiplyScalar(1 / s); }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  lengthSq() { return this.dot(this); }
  lerp(v, t) { return this.set(this.x + (v.x - this.x) * t, this.y + (v.y - this.y) * t, this.z + (v.z - this.z) * t); }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  lerpVectors(a, b, t) { return this.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
  crossVectors(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
  toArray() { return [this.x, this.y, this.z]; }
}
class Rotation {
  setFromAxisAngle() { return this; }
  setFromUnitVectors() { return this; }
  setFromRotationMatrix() { return this; }
  invert() { return this; }
  multiply() { return this; }
  copy() { return this; }
  slerp() { return this; }
}
const THREE = { Vector3, Quaternion: Rotation, Matrix4: Rotation };

const ISLAND_BOUNDS = { minX: -5000, maxX: 5000, minZ: -5000, maxZ: 5000, sidewalkHeight: 0 };
// (how the loose web moves has tests of its own: tests/loose-web.test.mjs)
const LOOSE = { createLoose: () => ({ count: 0, length: 0 }), clearLoose() {}, moveLoose() {}, looseAt() {} };
const webStyle = loadModule(readFileSync(join(__dirname, '../js/web-style.js'), 'utf8'), { globals: { Math } });
const limits = loadModule(readFileSync(join(__dirname, '../js/joint-limits.js'), 'utf8'), { globals: { Math } });
const edge = loadModule(readFileSync(join(__dirname, '../js/hero-edge.js'), 'utf8'), { globals: { Math, atob } });
const stride = loadModule(readFileSync(join(__dirname, '../js/hero-stride.js'), 'utf8'), { globals: { Math } });
const idle = loadModule(readFileSync(join(__dirname, '../js/hero-idle.js'), 'utf8'), { globals: { Math, atob } });
const spider = loadModule(spiderSource, {
  globals: { Math }, // (the tests' own, so that one can settle what's left to chance)
  imports: { 'three/webgpu': THREE, './city-config.js': { ISLAND_BOUNDS, streetZ: () => 0 }, './pedestrians.js': {}, './hero-stride.js': stride, './hero-idle.js': idle, './hero-edge.js': edge, './joint-limits.js': limits, './web-line.js': {}, './web-style.js': webStyle, './loose-web.js': LOOSE, './hero-body.js': { HAND_NAMES: [], handShare: () => [], heroGeometry: () => {}, heroJoints: () => {}, heroSkeleton: () => {}, writeHeroBones: () => {} } }
});

// The real controller manager's collision code (nearColliders, resolveHorizontalCollision, ground)
function world(colliders) {
  const target = { addEventListener() {} };
  const { ThirdPersonControllerManager } = loadModule(controllersSource, {
    globals: { window: target, document: { ...target, hidden: false } },
    imports: {
      'three/webgpu': THREE,
      './city-config.js': {
        ISLAND_BOUNDS,
        CENTRAL_PARK_BOUNDS: { minX: 1e6, maxX: 1e6 + 1, minZ: 1e6, maxZ: 1e6 + 1 },
        getIslandBoundsAtZ: () => ({ westX: -5000, eastX: 5000 }),
        isTypingInField: () => false,
        blockAt: () => null,
        streetZ: () => 0
      },
      './tsl-materials.js': {},
      './actor-models.js': {},
      './pedestrians.js': {}, './hero-body.js': { HAND_NAMES: [], handShare: () => [], heroGeometry: () => {}, heroJoints: () => {}, heroSkeleton: () => {}, writeHeroBones: () => {} },
      './vehicle-lights.js': {},
      './landmarks.js': {},
      './spiderman.js': spider
    }
  });
  const controllers = Object.create(ThirdPersonControllerManager.prototype);
  controllers.colliders = colliders;
  controllers._colliderCells = null;
  controllers.activeMode = 'spider';
  controllers.keys = { forward: 0, backward: 0, left: 0, right: 0, up: false, down: false };
  return controllers;
}

function spiderEntity(x = 0, y = 0, z = 0, heading = 0) {
  return spider.createSpiderManState(x, y, z, heading);
}

// An avenue running along +Z: 30 m wide, lined by 50 m-deep blocks of towers with 20 m cross streets
function avenue(height = 60) {
  const colliders = [];
  for (let z = -100; z < 2000; z += 80) {
    colliders.push({ minX: -65, maxX: -15, minZ: z, maxZ: z + 60, minY: 0, maxY: height });
    colliders.push({ minX: 15, maxX: 65, minZ: z, maxZ: z + 60, minY: 0, maxY: height });
  }
  return colliders;
}

function insideAny(colliders, p) {
  return colliders.some((c) => p.x > c.minX + 0.05 && p.x < c.maxX - 0.05 && p.z > c.minZ + 0.05 && p.z < c.maxZ - 0.05
    && p.y + 0.5 > (c.minY ?? 0) && p.y + 0.5 < c.maxY);
}

test('web rays hit the facing side of axis-aligned and oriented buildings', () => {
  const hit = {};
  const box = { minX: 10, maxX: 20, minZ: -5, maxZ: 5, minY: 0, maxY: 40 };
  assert.equal(spider.rayBox(box, 0, 10, 0, 1, 0, 0, 100, hit), true);
  assert.equal(hit.t, 10);
  assert.deepEqual([hit.nx, hit.ny, hit.nz], [-1, 0, 0]);
  // Over the roof: misses; aimed down at it: lands on top
  assert.equal(spider.rayBox(box, 0, 50, 0, 1, 0, 0, 100, hit), false);
  assert.equal(spider.rayBox(box, 15, 60, 0, 0, -1, 0, 100, hit), true);
  assert.equal(hit.t, 20);
  assert.equal(hit.ny, 1);
  // From inside a building nothing counts
  assert.equal(spider.rayBox(box, 15, 10, 0, 1, 0, 0, 100, hit), false);
  // The same box as an oriented one turned a quarter turn: the face is found in world space
  const s = Math.SQRT1_2;
  const turned = { minX: 10, maxX: 20, minZ: -5, maxZ: 5, minY: 0, maxY: 40, obb: { cx: 15, cz: 0, hx: 5, hz: 5, cs: s, sn: s } };
  assert.equal(spider.rayBox(turned, 0, 10, 0, 1, 0, 0, 100, hit), true);
  assert.ok(Math.abs(hit.t - (15 - 5 * Math.SQRT2)) < 1e-9, 'reaches the diamond corner');
});

test('anchors land on a facade ahead and above, preferring the requested side', () => {
  const colliders = avenue();
  const controllers = world(colliders);
  for (const side of [1, -1]) {
    const out = {};
    const anchor = spider.findAnchor(controllers, 0, 10, 0, 0, 1, side, out);
    assert.ok(anchor, 'found a building to swing from');
    assert.ok(out.z > 5, 'ahead');
    assert.ok(out.y > 17 && out.y <= 60, 'above, on the building');
    assert.equal(Math.sign(out.x), side, 'on the side asked for (left is +X when facing +Z)');
    assert.ok(Math.abs(Math.abs(out.x) - 15) < 1e-6 || out.ny === 1, 'on the street facade (or a roof edge)');
    // The surface faces back into the street
    assert.ok(out.nx * -side > 0.99 || out.ny === 1);
  }
});

test('anchors prefer the facades lining the avenue over a block end facing him', () => {
  // Towers either side of the avenue, and a block straight ahead across its end
  const colliders = [
    { minX: 15, maxX: 45, minZ: 10, maxZ: 120, minY: 0, maxY: 60 },
    { minX: -45, maxX: -15, minZ: 10, maxZ: 120, minY: 0, maxY: 60 },
    { minX: -15, maxX: 15, minZ: 45, maxZ: 75, minY: 0, maxY: 60 }
  ];
  const controllers = world(colliders);
  for (const side of [1, -1]) {
    const out = {};
    const a = spider.findAnchor(controllers, 0, 21.3, 0, 0, 1, side, out, 0);
    assert.ok(a, 'found one');
    assert.ok(Math.abs(a.nz) < 0.5, `on a side facade (normal ${a.nx}, ${a.nz})`);
  }
});

test('anchors prefer the near side of the street, whichever hand is next', () => {
  const controllers = world(avenue());
  for (const [x, wantPositive] of [[-8, false], [8, true]]) {
    for (const side of [1, -1]) {
      const a = spider.findAnchor(controllers, x, 21.3, 0, 0, 1, side, {}, 0);
      assert.ok(a, 'found one');
      assert.equal(a.x > 0, wantPositive, `from x=${x} (hand ${side}) the web went to x=${a.x.toFixed(1)}`);
    }
  }
});

// A player swinging with the hand buttons: holds `hands()` from each press, lets go on the way up the far side,
// presses again a moment later. Records where each web stuck and where he went
function playHands(controllers, ent, hands, seconds = 20) {
  let holding = true, off = 0, presses = 0, last = 'none', state = null, airborne = false;
  const anchors = [], xs = [];
  const press = (on) => {
    controllers.keys.webLeft = controllers.keys.webRight = false;
    if (on) for (const k of hands(presses)) controllers.keys[k] = true;
  };
  press(true);
  for (let i = 0; i < 60 * seconds; i++) {
    const web = ent.web;
    if (holding && web.phase === 'attached' && web.passedBottom && web.rising && ent.velocity.y < 3) {
      holding = false;
      off = 0;
      presses++;
      press(false);
    } else if (!holding && (off += 1 / 60) > 0.2) {
      holding = true;
      press(true);
    }
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    if (web.phase === 'attached' && last !== 'attached') {
      anchors.push({ x: web.anchor.x, x2: web.double ? web.anchor2.x : null, at: ent.position.x });
    }
    last = web.phase;
    // (from the moment he's off: a hand button alone waits a moment on the ground before jumping, see the slingshot)
    if (ent.state !== 'ground') airborne = true;
    if (airborne && (ent.state === 'wall' || ent.state === 'wallrun' || ent.state === 'ground')) state ||= ent.state;
    xs.push(ent.position.x);
  }
  return { anchors, xs, state };
}

test('L and R: each hand webs its own side, and alternating them zigzags inside the street', () => {
  // (tall enough that he never climbs out of them)
  for (const [label, colliders, half] of [['30 m avenue', avenue(90), 15], ['20 m street', avenue(90).map((c) => ({ ...c,
    minX: c.minX > 0 ? 10 : c.minX, maxX: c.maxX < 0 ? -10 : c.maxX }))]]) {
    const controllers = world(colliders);
    controllers.cameraYaw = 0; // the camera looking down the street
    const ent = spiderEntity(0, 0, 0, 0);
    const run = playHands(controllers, ent, (n) => [n % 2 ? 'webRight' : 'webLeft']);
    const width = half ?? 10;
    assert.ok(run.anchors.length >= 4, `${label}: ${run.anchors.length} swings`);
    // Left is +X looking down +Z: every web on its own hand's side
    run.anchors.forEach((a, n) => assert.equal(a.x > 0, n % 2 === 0, `${label}: web ${n} stuck at x=${a.x.toFixed(1)}`));
    assert.equal(run.state, null, `${label}: never hit a wall or the street`);
    const min = Math.min(...run.xs.slice(60)), max = Math.max(...run.xs.slice(60));
    assert.ok(max > 2.5 && min < -1.5, `${label}: zigzags (${min.toFixed(1)} to ${max.toFixed(1)} m)`);
    assert.ok(max < width - 1.5 && min > -width + 1.5, `${label}: and stays in the street (${min.toFixed(1)} to ${max.toFixed(1)})`);
    assert.ok(ent.position.z > 250, `${label}: and gets on down it (${ent.position.z.toFixed(0)} m)`);
  }
});

test('a chosen hand picks its side of the screen, even flying diagonally across the street', () => {
  const controllers = world(avenue());
  const n = Math.hypot(0.5, 1);
  for (const side of [1, -1]) {
    // Flying left (towards +X) at 27 degrees off the avenue, the camera looking straight down it
    const a = spider.findAnchor(controllers, 6, 21.3, 0, 0.5 / n, 1 / n, side, {}, 0, true, 0, 1);
    assert.ok(a, 'found one');
    assert.equal(a.x > 0, side > 0, `hand ${side}: x=${a.x.toFixed(1)}`);
  }
});

test('both hands: a double web, one to each side, swings straight down the middle', () => {
  const controllers = world(avenue());
  controllers.cameraYaw = 0;
  // (jumped already: both hands from the ground set up a slingshot instead)
  const ent = spiderEntity(0, 0, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 12.5, 6);
  const run = playHands(controllers, ent, () => ['webLeft', 'webRight']);
  assert.ok(run.anchors.length >= 4, `${run.anchors.length} swings`);
  for (const a of run.anchors) assert.ok(a.x2 !== null && Math.sign(a.x) !== Math.sign(a.x2), 'two webs, either side');
  assert.ok(Math.max(...run.xs.map(Math.abs)) < 1.5, 'dead straight');
  assert.ok(ent.position.z > 300, `${ent.position.z.toFixed(0)} m`);
});

test('from the ground a press always jumps first: a tap there just jumps, and only a tap in the air zips', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(-6, 0, 0, 0);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.equal(ent.state, 'air', 'jumped');
  assert.equal(ent.zip.time, -1, 'no zip');
  step(controllers, ent, 0.2);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.ok(ent.zip.time >= 0, 'a tap in the air zips');
});

test('webs suit his height: steep and short low down, long and flat high up, sliding in between', () => {
  const controllers = world(avenue(150));
  const angleAt = (y) => {
    const a = spider.findAnchor(controllers, -6, y + 1.3, 0, 0, 1, 1, {}, 0);
    return Math.atan2(a.y - y - 1.3, Math.hypot(a.x + 6, a.z)) * 180 / Math.PI;
  };
  const low = angleAt(1), mid = angleAt(20), high = angleAt(45);
  assert.ok(low > mid && mid > high, `${low.toFixed(0)} > ${mid.toFixed(0)} > ${high.toFixed(0)} degrees`);
  assert.ok(low > 50 && high < 35, 'from steep to flat');
});

test('zips aim well up from low down (to climb), level from high up', () => {
  // A long wall straight ahead, far taller than him
  const controllers = world([{ minX: -40, maxX: 40, minZ: 40, maxZ: 60, minY: 0, maxY: 200 }]);
  const aim = (y) => {
    const ent = spiderEntity(0, y, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 16);
    step(controllers, ent, 3 / 60, { up: true });
    step(controllers, ent, 1 / 60, { up: false });
    assert.ok(ent.zip.time >= 0, 'zipped');
    return (ent.zip.anchor.y - ent.position.y) / (ent.zip.anchor.z - ent.position.z);
  };
  const low = aim(2), high = aim(60);
  assert.ok(low > 0.4 && Math.abs(high) < 0.2, `low ${low.toFixed(2)}, high ${high.toFixed(2)}`);
});

test('zips from a standstill get him going, but real speed takes swings', () => {
  const controllers = world([{ minX: -40, maxX: 40, minZ: 70, maxZ: 90, minY: 0, maxY: 200 }]);
  const ent = spiderEntity(0, 10, 0, 0);
  ent.state = 'air';
  for (let n = 0; n < 2; n++) {
    step(controllers, ent, 3 / 60, { up: true });
    step(controllers, ent, 1 / 60, { up: false });
    step(controllers, ent, 0.4);
  }
  const hs = Math.hypot(ent.velocity.x, ent.velocity.z);
  assert.equal(ent.zip.chain, 2, 'two zips');
  assert.ok(hs > 12 && hs < 26, `${hs.toFixed(1)} m/s after two zips from rest`);
});

test('a hand web goes to his side, not the screen\'s: the camera at his side changes nothing', () => {
  const controllers = world(avenue(90));
  // The camera off to his right, looking across the avenue (towards +X); he's swinging down it (+Z)
  controllers.cameraYaw = Math.PI / 2;
  for (const stick of [{}, { right: 1 }]) { // centred, and pushed to the screen's right: his front
    const ent = spiderEntity(0, 20, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 18);
    step(controllers, ent, 0.15, { ...stick, webLeft: true });
    assert.ok(ent.web.phase !== 'none', 'a web flew');
    assert.ok(ent.web.anchor.x > 0, `his left hand webbed his left (x=${ent.web.anchor.x.toFixed(1)})`);
    // ...and swings him out that way, across the street (in the screen's frame the pivot sat on the facade)
    assert.ok(ent.web.pivot.x > 0.5 && ent.web.pivot.x < 10, `pivot over the street (x=${ent.web.pivot.x.toFixed(1)})`);
  }
});

test('over open ground the web finds nothing to stick to', () => {
  const controllers = world([{ minX: -5, maxX: 5, minZ: 30, maxZ: 40, minY: 0, maxY: 3 }]); // a bus shelter
  assert.equal(spider.findAnchor(controllers, 0, 10, 0, 0, 1, 1, {}), null);
  const ent = spiderEntity(0, 0, 0);
  controllers.keys.up = true;
  let attached = false;
  for (let i = 0; i < 180; i++) {
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    attached ||= ent.web.phase === 'attached';
  }
  assert.equal(attached, false);
  assert.ok(ent.position.y >= 0);
});

test('he points before he shoots: the strand leaves his wrist a beat after he fires, and the swing starts no later for it', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(-6, 0, 0, 0);
  const aim = spider.HERO_MOVES.feel.webAim;
  let shots = 0;
  ent.onWebShot = () => { shots++; };
  controllers.keys.up = true;
  let i = 0;
  while (ent.web.phase !== 'shooting' && i++ < 600) spider.updateSpiderMan(controllers, ent, 1 / 60);
  assert.equal(ent.web.phase, 'shooting');
  let time = 0, caught = -1;
  while (time < aim + 0.2) {
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    time += 1 / 60;
    assert.notEqual(ent.web.phase, 'none');
    if (caught < 0 && ent.web.phase === 'attached') caught = time;
    // (the sound of the web goes with the strand, which waits for him to point)
    assert.equal(shots, ent.web.shotTime > aim ? 1 : 0, `${shots} shot(s) ${ent.web.shotTime.toFixed(2)} s after firing`);
  }
  // (the web itself takes only its time of flight, whatever the beat)
  assert.ok(caught > 0 && caught <= ent.web.distance / 260 + 2 / 60, `caught after ${caught.toFixed(2)} s`);
});

test('holding keeps him on one web, swinging to and fro, until the button is let go', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(-6, 0, 0, 0);
  controllers.keys.up = true;
  let i = 0;
  while (ent.web.phase !== 'attached' && i++ < 600) spider.updateSpiderMan(controllers, ent, 1 / 60);
  const anchor = ent.web.anchor.toArray();
  let swungBack = false, earlyTurn = false, facedBack = false;
  for (let k = 0; k < 60 * 8; k++) {
    const goingBack = ent.velocity.z < -1.5;
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    assert.equal(ent.web.phase, 'attached', 'still on the web');
    // Until he's really moving back, he keeps facing down the avenue (slowing at the top doesn't turn him)
    if (!swungBack && !goingBack) earlyTurn ||= Math.cos(ent.heading) < 0.9;
    swungBack ||= goingBack;
    facedBack ||= Math.cos(ent.heading) < -0.9;
  }
  assert.deepEqual(ent.web.anchor.toArray(), anchor, 'the same web throughout');
  assert.ok(swungBack, 'it swings back like a pendulum');
  assert.equal(earlyTurn, false, 'no turn before swinging back');
  assert.ok(facedBack, 'then he turns to face the way he swings');
  assert.ok(ent.velocity.length() < 12, 'and hanging on, the swing dies down');
  // If the web goes some other way (a wall in the way), holding on throws no other one
  const held = spiderEntity(-6, 30, 0, 0);
  held.state = 'air';
  held.webHeld = true;
  held.webSpent = true;
  held.pressTime = 1;
  for (let k = 0; k < 60; k++) spider.updateSpiderMan(controllers, held, 1 / 60);
  assert.equal(held.web.phase, 'none', 'no new web without a new press');
  controllers.keys.up = false;
  spider.updateSpiderMan(controllers, ent, 1 / 60);
  assert.equal(ent.web.phase, 'none', 'let go');
});

test('the web catches a fall smoothly, without a hard kink', () => {
  for (const fall of [0, -10, -20]) {
    const controllers = world(avenue());
    const ent = spiderEntity(-6, 30, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, fall, 14);
    controllers.keys.up = true;
    let maxAccel = 0, caught = false;
    for (let i = 0; i < 240; i++) {
      const [x, y, z] = ent.velocity.toArray();
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      if (ent.web.phase !== 'attached' || ent.web.swingTime > 1.5) continue;
      const v = ent.velocity;
      maxAccel = Math.max(maxAccel, Math.hypot(v.x - x, v.y - y, v.z - z) * 60);
      caught ||= ent.web.caught;
    }
    // (a rigid rope stops a 20 m/s fall in one frame: some 600 m/s²)
    assert.ok(maxAccel < 160, `falling at ${-fall} m/s: ${maxAccel.toFixed(0)} m/s² at most`);
    assert.ok(caught, 'and then the web holds firm');
  }
});

test('mid swing the web stays taut: no sudden kink from diving to climbing', () => {
  // All sorts of rhythms of pressing and letting go, with some steering: the swing never jerks (a slack web that
  // snaps tight again down the arc turned a 20 m/s dive into a climb within a frame or two: 500-700 m/s²)
  for (let seed = 0; seed < 12; seed++) {
    const controllers = world(avenue(40 + seed * 5));
    const ent = spiderEntity(-6 + seed % 3 * 4, 0, 0, 0);
    controllers.keys.up = true;
    let off = 0, worst = 0, last = 'none', room = Infinity;
    for (let i = 0; i < 60 * 25; i++) {
      const web = ent.web;
      if (controllers.keys.up && web.phase === 'attached' && web.passedBottom && web.swingTime > 0.8 + (seed % 4) * 0.4) {
        controllers.keys.up = false;
        off = 0;
      } else if (!controllers.keys.up && (off += 1 / 60) > 0.1 + (seed % 5) * 0.15) {
        controllers.keys.up = true;
      }
      controllers.keys.left = seed % 2 && i % 200 < 60 ? 1 : 0;
      const [x, y, z] = ent.velocity.toArray();
      const was = ent.state;
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      const v = ent.velocity;
      // (skipping a web pulled right in to its shortest, where a tight whip round the anchor is fair; and the street
      // itself, where it's that which stops him: only for a web thrown so late in a fall that it caught him a tenth of a second above it)
      if (web.phase === 'attached' && last !== 'attached') room = y < 0 ? ent.position.y / -y : Infinity;
      last = web.phase;
      const tooLate = ent.position.y <= 0.001 && room < 0.1;
      if (was === 'swing' && ent.state === 'swing' && web.length > 6.5 && !tooLate) {
        worst = Math.max(worst, Math.hypot(v.x - x, v.y - y, v.z - z) * 60);
      }
    }
    // (a web that catches him out of a 40 m/s fall is about 300, a very short one a little more)
    assert.ok(worst < 400, `seed ${seed}: ${worst.toFixed(0)} m/s² at worst`);
  }
});

test('a low roof under the swing is cleared in good time, not scraped', () => {
  // Low blocks down the middle of the avenue, right under the swing's path
  const colliders = avenue();
  for (let z = 20; z < 600; z += 45) colliders.push({ minX: -12, maxX: 12, minZ: z, maxZ: z + 25, minY: 0, maxY: 14 });
  const controllers = world(colliders);
  const ent = spiderEntity(-6, 22, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 16);
  controllers.keys.up = true;
  let off = 0, scrapes = 0, worst = 0, swings = 0, last = 'none';
  for (let i = 0; i < 60 * 15; i++) {
    const web = ent.web;
    if (controllers.keys.up && web.phase === 'attached' && web.passedBottom && web.rising && ent.velocity.y < 3) {
      controllers.keys.up = false;
      off = 0;
    } else if (!controllers.keys.up && (off += 1 / 60) > 0.15) {
      controllers.keys.up = true;
    }
    const [x, y, z] = ent.velocity.toArray();
    const was = ent.state;
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    if (web.phase === 'attached' && last !== 'attached') swings++;
    last = web.phase;
    const v = ent.velocity;
    if (was === 'swing' && ent.state === 'swing') {
      if (y < -3 && v.y === 0) scrapes++;
      if (web.length > 6.5) worst = Math.max(worst, Math.hypot(v.x - x, v.y - y, v.z - z) * 60);
    }
  }
  assert.ok(swings >= 4, `${swings} swings`);
  assert.equal(scrapes, 0, 'never dragged over a roof');
  assert.ok(worst < 250, `${worst.toFixed(0)} m/s² at worst`);
});

test('a web is not hauled in as it catches: it swings first, and is taken in over the down-swing', () => {
  // (taken in all at once, as it caught, it lifted him bodily before the swing began: up to ~29 m in 0.4 s)
  for (const h of [45, 60, 90]) {
    const controllers = world(avenue(h));
    const ent = spiderEntity(-6, 0, 0, 0);
    controllers.keys.up = true;
    let last = 'none', off = 0, len0 = 0, worst = 0, swings = 0;
    for (let i = 0; i < 60 * 20; i++) {
      const web = ent.web;
      if (controllers.keys.up && web.phase === 'attached' && web.passedBottom && web.rising && ent.velocity.y < 2) {
        controllers.keys.up = false;
        off = 0;
      } else if (!controllers.keys.up && (off += 1 / 60) > 0.15) {
        controllers.keys.up = true;
      }
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      if (web.phase === 'attached' && last !== 'attached') { len0 = web.length; swings++; }
      if (web.phase === 'attached' && Math.abs(web.swingTime - 0.4) < 0.008) worst = Math.max(worst, len0 - web.length);
      last = web.phase;
    }
    assert.ok(swings >= 4, `${h} m: ${swings} swings`);
    assert.ok(worst < 6, `${h} m: taken in ${worst.toFixed(1)} m in its first 0.4 s`);
  }
});

test('press, swing, release on the way up and press again: swings chain straight down the avenue', () => {
  const colliders = avenue();
  const controllers = world(colliders);
  const ent = spiderEntity(-6, 0, 0, 0);
  controllers.keys.up = true;
  let swings = 0, last = 'none', maxRopeError = 0, minY = Infinity, maxY = 0, offTime = 0;
  for (let i = 0; i < 60 * 20; i++) {
    // The player: lets go once the swing is climbing the far side, presses again a moment later
    const web = ent.web;
    if (controllers.keys.up && web.phase === 'attached' && web.passedBottom
      && (ent.velocity.y < 2 && web.rising || ent.position.y + 1 - web.pivot.y > -0.5 * web.length)) {
      controllers.keys.up = false;
      offTime = 0;
    } else if (!controllers.keys.up && (offTime += 1 / 60) > 0.15) {
      controllers.keys.up = true;
    }
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    if (ent.web.phase === 'attached') {
      if (last !== 'attached') swings++;
      const p = ent.position;
      const d = Math.hypot(p.x - ent.web.pivot.x, p.y + 1 - ent.web.pivot.y, p.z - ent.web.pivot.z);
      if (ent.web.caught) maxRopeError = Math.max(maxRopeError, d - ent.web.length);
    }
    last = ent.web.phase;
    assert.equal(insideAny(colliders, ent.position), false, `inside a building at ${ent.position.toArray()}`);
    assert.ok(Math.abs(ent.position.x) < 15, 'stays in the street');
    if (i > 120) { minY = Math.min(minY, ent.position.y); maxY = Math.max(maxY, ent.position.y); }
  }
  assert.ok(swings >= 5, `${swings} swings`);
  assert.ok(ent.position.z > 300, `travelled ${ent.position.z.toFixed(0)} m`);
  assert.ok(maxRopeError < 0.6, 'once caught, the web barely stretches');
  assert.ok(minY > 1 && maxY < 60, `stays in the canyon (${minY.toFixed(1)}-${maxY.toFixed(1)} m)`);
  assert.ok(Math.abs(Math.sin(ent.heading)) < 0.1, 'still facing down the avenue');
});

test('a released swing flies on as a projectile and lands on its feet', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(-6, 0, 0, 0);
  controllers.keys.up = true;
  let i = 0;
  while (ent.web.phase !== 'attached' && i++ < 600) spider.updateSpiderMan(controllers, ent, 1 / 60);
  for (let k = 0; k < 60; k++) spider.updateSpiderMan(controllers, ent, 1 / 60);
  controllers.keys.up = false;
  spider.updateSpiderMan(controllers, ent, 1 / 60);
  assert.equal(ent.web.phase, 'none');
  assert.equal(ent.state, 'air');
  for (let k = 0; k < 60 * 6 && ent.state !== 'ground'; k++) spider.updateSpiderMan(controllers, ent, 1 / 60);
  assert.equal(ent.state, 'ground');
  assert.ok(ent.position.y >= 0 && ent.position.y < 0.01);
});

test('running into a building climbs it and vaults onto the roof', () => {
  const colliders = [{ minX: -20, maxX: 20, minZ: 10, maxZ: 40, minY: 0, maxY: 24 }];
  const controllers = world(colliders);
  const ent = spiderEntity(0, 0, 0, 0);
  controllers.keys.forward = 1;
  let climbed = false;
  for (let i = 0; i < 60 * 12 && !(ent.state === 'ground' && ent.position.y > 20); i++) {
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    climbed ||= ent.state === 'wall';
    assert.equal(insideAny(colliders, ent.position), false);
  }
  assert.ok(climbed, 'clung to the wall');
  assert.equal(ent.state, 'ground');
  assert.ok(Math.abs(ent.position.y - 24) < 1e-6, 'standing on the roof');
});

test('spawns and teleports perch on a nearby mid-rise roof', () => {
  const controllers = world([
    { minX: 10, maxX: 30, minZ: -10, maxZ: 10, minY: 0, maxY: 35 },
    { minX: -40, maxX: -20, minZ: -10, maxZ: 10, minY: 0, maxY: 300 } // too tall to start on
  ]);
  const ent = spiderEntity(0, 0, 0);
  assert.equal(spider.perchOnRooftop(controllers, ent), true);
  assert.equal(ent.position.y, 35);
  assert.ok(ent.position.x > 10 && ent.position.x < 30);
  const lonely = spiderEntity(500, 0, 500);
  assert.equal(spider.perchOnRooftop(controllers, lonely), false);
  assert.equal(lonely.position.y, 0);
});

test('the follow camera is pulled in front of a wall it would go through', () => {
  const controllers = world([{ minX: -20, maxX: 20, minZ: -30, maxZ: -10, minY: 0, maxY: 50 }]);
  const target = new Vector3(0, 5, 0);
  const camera = new Vector3(0, 6, -20);
  assert.equal(spider.clipCameraToBuildings(controllers, target, camera), true);
  assert.ok(camera.z > -10 && camera.z < 0, `camera at z=${camera.z}`);
  const clear = new Vector3(0, 6, 8);
  assert.equal(spider.clipCameraToBuildings(controllers, target, clear), false);
  assert.equal(clear.z, 8);
});

function step(controllers, ent, seconds, keys = {}) {
  Object.assign(controllers.keys, keys);
  for (let i = 0; i < Math.round(seconds * 60); i++) spider.updateSpiderMan(controllers, ent, 1 / 60);
}

// A 60 m tower whose west face (x = 10) looks onto open ground
const tower = () => [{ minX: 10, maxX: 40, minZ: -100, maxZ: 100, minY: 0, maxY: 60 }];

test('crawling moves only while the stick is held, head first up and down', () => {
  const controllers = world(tower());
  const ent = spiderEntity(0, 0, 0, Math.PI / 2); // facing the wall (+X)
  step(controllers, ent, 4.4, { forward: 0.6 });  // jog into it: sticks
  assert.equal(ent.state, 'wall');
  step(controllers, ent, 1, { forward: 1 });
  let y = ent.position.y;
  assert.ok(y > 3, `climbed to ${y.toFixed(1)} m`);
  assert.ok(Math.cos(ent.wall.angle) > 0.9, 'head up');
  step(controllers, ent, 1.5, { forward: 0 });
  assert.equal(ent.state, 'wall');
  assert.ok(ent.position.y - y < 0.8, `stops within an arm's length (${(ent.position.y - y).toFixed(2)} m)`);
  y = ent.position.y;
  step(controllers, ent, 1, { forward: 0 });
  assert.ok(Math.abs(ent.position.y - y) < 1e-9, 'and holds still');
  step(controllers, ent, 0.8, { backward: 1 });
  assert.ok(ent.position.y < y - 1, 'crawls down');
  assert.ok(Math.cos(ent.wall.angle) < -0.5, 'head first');
  step(controllers, ent, 5, { backward: 1 });
  assert.equal(ent.state, 'ground', 'stands up at the bottom');
});

test('hitting a wall at speed runs along it, and the wall takes speed off him: the harder the hit, the more', () => {
  const controllers = world(tower());
  const W = spider.HERO_MOVES.wallRun;
  // (flying along the wall at 25 m/s, and into it at `into`: the speed he's left on it, and the run)
  const hit = (into) => {
    const ent = spiderEntity(9.4, 20, -30);
    ent.state = 'air';
    ent.velocity.set(into, 0, 25);
    for (let i = 0; i < 40 && ent.state !== 'wallrun'; i++) spider.updateSpiderMan(controllers, ent, 1 / 60);
    assert.equal(ent.state, 'wallrun', 'ran along the wall');
    assert.ok(Math.abs(ent.wallRun.dy) < 0.4, 'along it, not up it');
    return ent;
  };
  const glancing = hit(3), slanting = hit(8), hard = hit(12);
  for (const [ent, into] of [[glancing, 3], [slanting, 8], [hard, 12]]) {
    assert.ok(Math.abs(ent.wallRun.speed - (25 - W.hitLoss * into)) < 0.6, `into it at ${into} m/s leaves ${ent.wallRun.speed.toFixed(1)} m/s of the 25 along it`);
  }
  assert.ok(glancing.wallRun.speed > 23 && hard.wallRun.speed < 21.5, 'a glancing touch costs little, a hard hit a lot');
  assert.ok(Math.abs(spider.wallHitSpeed(25, 8) - (25 - W.hitLoss * 8)) < 1e-9);
  assert.equal(spider.wallHitSpeed(2, 30), 0, 'never thrown back the other way');
  // Holding the button kicks off and carries on the same way, with the speed the wall left him
  const speed = slanting.wallRun.speed;
  step(controllers, slanting, 0.5, { up: true });
  assert.notEqual(slanting.state, 'wallrun');
  assert.ok(Math.hypot(slanting.velocity.x, slanting.velocity.z) > 15 && Math.hypot(slanting.velocity.x, slanting.velocity.z) < speed + 8);
  assert.ok(slanting.velocity.z > 12, 'still heading the same way');
  controllers.keys.up = false;
});

test('on a wall he sheds the speed he cannot run at, down to the pace he can hold; the settings are saved moves', () => {
  const W = spider.HERO_MOVES.wallRun, before = JSON.parse(JSON.stringify(spider.HERO_MOVES));
  const after = (speed, dy, seconds) => { let v = speed; for (let i = 0; i < seconds * 60; i++) v = spider.wallRunSpeedAfter(v, dy, spider.WALL_RUN_DRAG, 1 / 60); return v; };
  // (along the wall, the stick held: fast, he's soon most of the way down to the pace he can hold; at that pace, he
  // loses only the little a run loses anyway)
  assert.ok(after(30, 0, 1) < 22 && after(30, 0, 1) > W.keep, `30 m/s is ${after(30, 0, 1).toFixed(1)} a second later`);
  assert.ok(after(30, 0, 3) < W.keep + 2.5, `and ${after(30, 0, 3).toFixed(1)} after three`);
  assert.ok(Math.abs(after(W.keep, 0, 1) - (W.keep - spider.WALL_RUN_DRAG)) < 0.05, 'no drag at the pace he can hold');
  // (straight up the wall he has the speed he was thrown up there with, against gravity alone: as it was)
  assert.ok(Math.abs(after(25, 1, 0.5) - (25 - (spider.WALL_RUN_DRAG + 15) * 0.5)) < 0.05);
  try {
    spider.setHeroMoves({ wallRun: { hitLoss: 0, shed: 0, keep: 20, lean: 0.3, nonsense: 1 } });
    assert.equal(spider.wallHitSpeed(25, 12), 25, 'no loss set, none taken');
    assert.ok(Math.abs(after(30, 0, 1) - (30 - spider.WALL_RUN_DRAG)) < 0.05);
    assert.equal(spider.HERO_MOVES.wallRun.lean, 0.3);
    assert.equal('nonsense' in spider.HERO_MOVES.wallRun, false);
  } finally {
    spider.setHeroMoves(before);
  }
  assert.equal(spider.HERO_MOVES.wallRun.hitLoss, before.wallRun.hitLoss);
  // (the lean of a run along a wall and its bends are settings too; the slide it replaced is gone)
  for (const key of ['lean', 'legsIn', 'stepIn', 'feetTogether', 'chestUp', 'headUp', 'hitLoss', 'shed', 'keep']) assert.ok(Number.isFinite(W[key]), key);
  // (each foot steps in to the wall in turn, along one line: so he doesn't run on one leg)
  assert.ok(W.stepIn > 0 && W.feetTogether > 0, 'steps in to the wall with each foot in turn');
  assert.ok(W.lean > 0.2 && W.lean < 1.3, 'leaning up off the wall, not standing straight out from it');
  assert.equal('slide' in spider.HERO_MOVES.poses, false);
});

test('brushing a wall in the air rubs speed off him', () => {
  const controllers = world(tower());
  const ent = spiderEntity(9.3, 20, -30);
  ent.state = 'air';
  ent.velocity.set(3, 0, 8); // (too slow to run on it, a web button held: he slides on along it)
  let touched = null;
  for (let i = 0; i < 30 && !touched; i++) {
    const before = { x: ent.velocity.x, y: ent.velocity.y, z: ent.velocity.z };
    step(controllers, ent, 1 / 60, { up: true });
    if (ent.state !== 'air') break;
    if (before.x > 0.5 && Math.abs(ent.velocity.x) < 1e-6) touched = before;
  }
  controllers.keys.up = false;
  assert.ok(touched, `met the wall still in the air (${ent.state})`);
  const along = Math.hypot(touched.y, touched.z), now = Math.hypot(ent.velocity.y, ent.velocity.z);
  const lost = spider.HERO_MOVES.wallRun.hitLoss * touched.x;
  assert.ok(now < along - lost * 0.5 && now > along - lost * 1.5 - 1, `${along.toFixed(1)} m/s along it became ${now.toFixed(1)}`);
});

test('a head-on hit at speed runs up the wall instead of stopping dead', () => {
  const controllers = world(tower());
  const ent = spiderEntity(5, 10, 0);
  ent.state = 'air';
  ent.velocity.set(25, 0, 0);
  step(controllers, ent, 0.4);
  assert.equal(ent.state, 'wallrun');
  assert.ok(ent.wallRun.dy > 0.7);
  assert.ok(ent.position.y > 12.5, `ran up to ${ent.position.y.toFixed(1)} m`); // (3 m up from where he met it, in 0.2 s)
});

test('the wall crawl is two key poses and its own settings, all of them set from a saved set of moves', () => {
  const before = JSON.parse(JSON.stringify(spider.HERO_MOVES));
  for (const name of ['crawlUp', 'crawlDown']) {
    const pose = spider.HERO_MOVES.poses[name];
    for (const joint of ['spine', 'neck', 'shL', 'shR', 'elL', 'elR', 'hipL', 'hipR', 'knL', 'knR', 'ftL', 'ftR']) {
      assert.ok(Array.isArray(pose[joint]) && pose[joint].length === 3 && pose[joint].every(Number.isFinite), `${name}.${joint}`);
    }
  }
  const climbed = () => {
    const controllers = world(tower());
    const ent = spiderEntity(0, 0, 0, Math.PI / 2);
    step(controllers, ent, 4.4, { forward: 0.6 });
    assert.equal(ent.state, 'wall');
    const y = ent.position.y, phase = ent.climbPhase;
    step(controllers, ent, 1, { forward: 1 });
    return { up: ent.position.y - y, strides: (ent.climbPhase - phase) / (Math.PI * 2) };
  };
  const C = spider.HERO_MOVES.crawl;
  // (his limbs follow the stride at the crawl's own quickness: the feel's is too soft for a cycle this fast, and
  // left his hands going barely half as far as the poses reach)
  assert.ok(C.snap >= 3 * C.upSpeed * C.stride / 2 && C.snap > spider.HERO_MOVES.feel.stiffness, `snap ${C.snap} against a stride of ${(C.upSpeed * C.stride).toFixed(1)} rad/s`);
  assert.ok(C.settle > 0.3 && C.settle <= 1);
  const usual = climbed();
  assert.ok(Math.abs(usual.up - C.upSpeed) < 0.2, `climbs at his crawl's own speed (${usual.up.toFixed(1)} m in a second)`);
  assert.ok(Math.abs(usual.strides - C.upSpeed * C.stride / (Math.PI * 2)) < 0.1, `striding as it says (${usual.strides.toFixed(2)} strides)`);
  try {
    spider.setHeroMoves({ crawl: { upSpeed: 2, stride: 4, nonsense: 1 }, poses: { crawlDown: { knL: [1, 0, 0] } } });
    const slow = climbed();
    assert.ok(Math.abs(slow.up - 2) < 0.15, `a saved speed is the speed he climbs at (${slow.up.toFixed(1)} m)`);
    assert.ok(Math.abs(slow.strides - 2 * 4 / (Math.PI * 2)) < 0.1, `and a saved stride the stride (${slow.strides.toFixed(2)})`);
    assert.equal(spider.HERO_MOVES.poses.crawlDown.knL.join(), '1,0,0');
    assert.equal('nonsense' in spider.HERO_MOVES.crawl, false);
  } finally {
    spider.setHeroMoves(before);
  }
  assert.equal(spider.HERO_MOVES.crawl.upSpeed, before.crawl.upSpeed);
});

test('the stick steers a wall run like a crawl, and letting go of it slows him to a stop on the wall', () => {
  const controllers = world(tower());
  const run = () => {
    const ent = spiderEntity(8, 20, -30);
    ent.state = 'air';
    ent.velocity.set(8, 0, 25);
    step(controllers, ent, 0.35, { forward: 0 });
    assert.equal(ent.state, 'wallrun');
    return ent;
  };
  // The camera looking along the wall (+Z), stick up: on along it, level, the wall dragging him down towards the
  // pace he can hold on it
  controllers.cameraYaw = 0;
  let ent = run();
  step(controllers, ent, 1, { forward: 1 });
  assert.equal(ent.state, 'wallrun');
  assert.ok(Math.abs(ent.wallRun.dy) < 0.3 && ent.wallRun.dz > 0.9, 'along the wall');
  const keep = spider.HERO_MOVES.wallRun.keep;
  assert.ok(ent.wallRun.speed > keep && ent.wallRun.speed < 20, `kept going, slower (${ent.wallRun.speed.toFixed(1)} m/s)`);
  // Stick into the wall: the run turns up it (the stick pushed afresh: one held through a turn of the camera keeps
  // the direction it was pushed in)
  controllers.cameraYaw = Math.PI / 2;
  const y = ent.position.y;
  step(controllers, ent, 1 / 60, { forward: 0 });
  step(controllers, ent, 0.6, { forward: 1 });
  assert.ok(ent.wallRun.dy > 0.6, `turned up the wall (dy ${ent.wallRun.dy.toFixed(2)})`);
  assert.ok(ent.position.y > y + 4, 'climbing');
  // Let go of the stick: he slows down and clings on to crawl
  controllers.cameraYaw = 0;
  ent = run();
  let crawled = 0;
  for (let i = 0; i < 300 && !crawled; i++) {
    step(controllers, ent, 1 / 60, { forward: 0 });
    if (ent.state === 'wall') crawled = i / 60;
  }
  assert.ok(crawled > 1 && crawled < 4, `clung on after ${crawled.toFixed(1)} s`);
  step(controllers, ent, 0.5);
  assert.equal(ent.state, 'wall', 'and stays on it');
  controllers.cameraYaw = undefined;
});

test('crawling, a web button zips him on along the wall, or with the stick the other way jumps him off it', () => {
  const controllers = world(tower());
  const climb = () => {
    const ent = spiderEntity(0, 0, 0, Math.PI / 2);
    step(controllers, ent, 4.4, { forward: 0.6 });
    step(controllers, ent, 1, { forward: 1 });
    assert.equal(ent.state, 'wall');
    return ent;
  };
  // Stick the way he crawls (up): a web up the wall pulls him on, much faster than crawling, and he stays on it
  let ent = climb();
  let y = ent.position.y;
  step(controllers, ent, 1 / 60, { forward: 1, webRight: true });
  step(controllers, ent, 0.6, { forward: 1, webRight: true });
  assert.equal(ent.state, 'wall', 'still on the wall (holding the button too)');
  assert.ok(ent.position.y - y > 6, `zipped up ${(ent.position.y - y).toFixed(1)} m (crawling: 2.5 m)`);
  // (the pull is the wall zip's own speed, fading at its own rate: both saved moves)
  const Z = spider.HERO_MOVES.wallZip;
  assert.ok(Math.abs(ent.wall.dash - (Z.speed - Z.fade * (0.6 + 1 / 60))) < 0.3, `the pull has faded to ${ent.wall.dash.toFixed(1)} m/s`);
  step(controllers, ent, 0.5, { forward: 1, webRight: false });
  assert.equal(ent.state, 'wall');
  // Stick the other way (down, head up): he jumps off, out from the building
  ent = climb();
  y = ent.position.y;
  step(controllers, ent, 1 / 60, { forward: 0, backward: 1, webLeft: true });
  assert.equal(ent.state, 'air');
  assert.ok(ent.velocity.x < -8, `out from the wall (${ent.velocity.x.toFixed(1)} m/s)`);
  step(controllers, ent, 0.5, { backward: 0, webLeft: false });
  assert.ok(ent.position.x < 5, `well clear of it (x ${ent.position.x.toFixed(1)})`);
});

test('he falls and swings as fast on the clock at any frame rate: slow frames are simulated in full, in short steps', () => {
  // The same three seconds on the clock at 60, 12 and 5 frames a second, through the game's own stepping (the frame's
  // real time in, steps of at most 50 ms out). Cut to one 50 ms step a frame, as it was, the slow ones fell in slow
  // motion: 3 s at 5 frames a second covered 0.75 s of fall
  const fall = (fps, keys = {}) => {
    const controllers = world([]);
    const ent = spiderEntity(0, 600, 0);
    ent.state = 'air';
    controllers.entities = { spider: ent };
    Object.assign(controllers.keys, keys);
    let steps = 0;
    for (let i = 0; i < 3 * fps; i++) steps += controllers.stepSpiderMan(1 / fps);
    return { fell: 600 - ent.position.y, steps, along: Math.hypot(ent.position.x, ent.position.z) };
  };
  const smooth = fall(60);
  assert.equal(smooth.steps, 180, 'a frame of 50 ms or less is one step, as before');
  for (const fps of [12, 5]) {
    const slow = fall(fps);
    assert.ok(Math.abs(slow.fell - smooth.fell) < 2, `at ${fps} frames a second he fell ${slow.fell.toFixed(1)} m in 3 s (at 60: ${smooth.fell.toFixed(1)} m)`);
    assert.equal(slow.steps, 3 * fps * Math.ceil(1 / fps / 0.05 - 1e-6), 'in steps of at most 50 ms');
  }
  // (the stick pushed has nothing to do with how fast he falls: it only carries him forward)
  const pushed = fall(60, { forward: 1 });
  assert.ok(Math.abs(pushed.fell - smooth.fell) < 1e-6 && pushed.along > 20, `stick up: fell ${pushed.fell.toFixed(1)} m, ${pushed.along.toFixed(0)} m forward`);
  const pushedSlow = fall(8, { forward: 1 });
  assert.ok(Math.abs(pushedSlow.fell - smooth.fell) < 2, `...and at 8 frames a second, ${pushedSlow.fell.toFixed(1)} m`);
  // A stall is not a slow frame: past a quarter of a second, the time is dropped rather than leapt over
  const controllers = world([]);
  const ent = spiderEntity(0, 600, 0);
  ent.state = 'air';
  controllers.entities = { spider: ent };
  assert.equal(controllers.stepSpiderMan(5), 5, 'a 5 s stall is stepped as 0.25 s');
  assert.ok(600 - ent.position.y < 2, `and he fell ${(600 - ent.position.y).toFixed(2)} m over it`);
});

test('a tap zips forward on a web stuck to a building ahead', () => {
  const colliders = avenue();
  const controllers = world(colliders);
  const tapper = spiderEntity(0, 20, 0);
  const faller = spiderEntity(0, 20, 0);
  for (const e of [tapper, faller]) { e.state = 'air'; e.velocity.set(0, 0, 15); }
  const tap = () => {
    step(controllers, tapper, 3 / 60, { up: true });
    step(controllers, tapper, 0.3, { up: false });
  };
  step(controllers, tapper, 3 / 60, { up: true });
  step(controllers, tapper, 1 / 60, { up: false });
  assert.ok(tapper.zip.time >= 0, 'zipped');
  const a = tapper.zip.anchor;
  const onFace = colliders.some((c) => a.x >= c.minX - 1e-6 && a.x <= c.maxX + 1e-6 && a.z >= c.minZ - 1e-6
    && a.z <= c.maxZ + 1e-6 && a.y <= c.maxY + 1e-6);
  assert.ok(onFace, `the web stuck to a building (${a.toArray().map((n) => n.toFixed(1))})`);
  assert.ok(a.z > tapper.position.z, 'ahead');
  assert.ok(Math.hypot(tapper.velocity.x, tapper.velocity.z) < 18, 'the push builds up, not all at once');
  step(controllers, tapper, 0.3, { up: false });
  assert.ok(Math.hypot(tapper.velocity.x, tapper.velocity.z) > 22, 'pushed forward');
  assert.ok(Math.abs(Math.atan2(tapper.velocity.x, tapper.velocity.z)) < 1e-9, 'same direction');
  for (let i = 0; i < 4; i++) tap();
  step(controllers, faller, 0.3 + 3 / 60 + 1 / 60 + 0.3 + 4 * (3 / 60 + 0.3));
  assert.ok(tapper.position.z > faller.position.z + 20, 'went further');
  assert.equal(tapper.web.phase, 'none', 'never swung');
});

test('over open ground no web is thrown at all, tapped or held', () => {
  const controllers = world([]);
  const ent = spiderEntity(0, 40, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 15);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.equal(ent.zip.time, -1, 'no zip into thin air');
  assert.ok(Math.abs(ent.velocity.z - 15) < 1e-9, 'no push from nothing');
  let shown = false;
  for (let i = 0; i < 120; i++) {
    step(controllers, ent, 1 / 60, { up: true });
    shown ||= ent.web.phase !== 'none';
  }
  assert.equal(shown, false, 'no web flies out to miss');
});

test('a zip to a building off to the side keeps the line of travel', () => {
  // One tower ahead and well to the left
  const controllers = world([{ minX: 20, maxX: 50, minZ: 40, maxZ: 80, minY: 0, maxY: 80 }]);
  const ent = spiderEntity(0, 20, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 20);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.ok(ent.zip.time >= 0, 'zipped to the tower');
  assert.ok(ent.zip.anchor.x >= 20 - 1e-6, 'the web is on the tower, off to the side');
  step(controllers, ent, 0.3);
  assert.ok(Math.abs(Math.atan2(ent.velocity.x, ent.velocity.z)) < 1e-9, 'not pulled off his line');
  assert.ok(ent.velocity.z > 25, 'but still pushed on');
});

test('a zip can stick to a roof a little below him, and softens a fall without stopping it', () => {
  // A low block ahead whose roof is 4 m under his feet; nothing taller anywhere
  const roof = { minX: -20, maxX: 20, minZ: 15, maxZ: 60, minY: 0, maxY: 16 };
  const controllers = world([roof]);
  const ent = spiderEntity(0, 20, 0);
  ent.state = 'air';
  ent.velocity.set(0, -12, 18);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.ok(ent.zip.time >= 0, 'zipped');
  assert.ok(ent.zip.anchor.y <= 16 + 1e-6 && ent.zip.anchor.y < ent.position.y, 'on the roof below');
  assert.ok(ent.velocity.y < -8, 'still falling the frame after (no sudden stop)');
  step(controllers, ent, 0.25);
  assert.ok(ent.velocity.y > -12, 'the fall is softened');
  // A roof 6 m under the feet is still in reach; 15 m down is not
  const below = world([{ ...roof, minZ: 30, maxZ: 90, maxY: 39 }]);
  const high = spiderEntity(0, 45, 0);
  high.state = 'air';
  high.velocity.set(0, 0, 18);
  step(below, high, 3 / 60, { up: true });
  step(below, high, 1 / 60, { up: false });
  assert.ok(high.zip.time >= 0, 'zipped to a roof 6 m down');
  const deep = world([{ ...roof, maxY: 30 }]);
  const low = spiderEntity(0, 45, 0);
  low.state = 'air';
  low.velocity.set(0, 0, 18);
  step(deep, low, 3 / 60, { up: true });
  step(deep, low, 1 / 60, { up: false });
  assert.equal(low.zip.time, -1);
});

test('a zip prefers a building over a street light', () => {
  const controllers = world([{ minX: -20, maxX: 20, minZ: 50, maxZ: 70, minY: 0, maxY: 40 }]);
  controllers.lampSites = [{ x: 0, y: 8.02, z: 25 }];
  const ent = spiderEntity(0, 12, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 16);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.ok(ent.zip.time >= 0, 'zipped');
  assert.ok(ent.zip.anchor.z >= 50 - 1e-6, 'to the building, not the lamp');
});

test('a zip can stick to a street light ahead', () => {
  const controllers = world([]);
  controllers.lampSites = [
    { x: 1.5, y: 8.02, z: 30 },  // ahead, a little to the side
    { x: 0, y: 8.02, z: -30 },   // behind: never
    { x: 60, y: 8.02, z: 20 }    // far off to the side: outside the fan
  ];
  const ent = spiderEntity(0, 12, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 16);
  step(controllers, ent, 3 / 60, { up: true });
  step(controllers, ent, 1 / 60, { up: false });
  assert.ok(ent.zip.time >= 0, 'zipped');
  assert.deepEqual(ent.zip.anchor.toArray(), [1.5, 8.02, 30], 'to the lamp head ahead');
  step(controllers, ent, 0.3);
  assert.ok(Math.abs(Math.atan2(ent.velocity.x, ent.velocity.z)) < 1e-9, 'still on his line');
});

test('the stick is relative to the camera: pushing up from in front turns him round', () => {
  const controllers = world([]);
  const ent = spiderEntity(0, 0, 0, 0); // facing +Z
  controllers.cameraYaw = Math.PI;      // the camera is in front of him, looking back at him (towards -Z)
  step(controllers, ent, 1.5, { forward: 1 });
  assert.ok(Math.abs(Math.abs(ent.heading) - Math.PI) < 0.05, `turned round (heading ${ent.heading.toFixed(2)})`);
  assert.ok(ent.position.z < -1.5, 'and jogged away from the camera');
  // Stick right with the camera behind him: he turns to the camera's right (-X) and runs that way
  const side = spiderEntity(0, 0, 0, 0);
  controllers.cameraYaw = 0;
  step(controllers, side, 1.5, { forward: 0, right: 1 });
  assert.ok(side.position.x < -1.5 && Math.abs(side.position.z) < 2, 'jogged to the right of the screen');
  // Letting go: he stops
  step(controllers, side, 1, { right: 0 });
  assert.ok(side.speed < 0.5);
});

test('zips: a little hop up each time, and at most three in a row', () => {
  const colliders = avenue(120);
  const controllers = world(colliders);
  const ent = spiderEntity(0, 40, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 18);
  const tap = () => {
    step(controllers, ent, 3 / 60, { up: true });
    step(controllers, ent, 1 / 60, { up: false });
  };
  tap();
  assert.ok(ent.zip.time >= 0);
  const y0 = ent.position.y;
  let peak = y0;
  for (let i = 0; i < 24; i++) { step(controllers, ent, 1 / 60); peak = Math.max(peak, ent.position.y); }
  assert.ok(peak > y0 + 1, `rose ${(peak - y0).toFixed(2)} m`);
  let zips = 1;
  for (let i = 0; i < 4; i++) {
    const before = ent.zip.chain;
    tap();
    if (ent.zip.chain > before) zips++;
    step(controllers, ent, 0.3);
  }
  assert.equal(zips, 3, 'only three zips in a row');
  // Touching down resets the count
  step(controllers, ent, 10);
  assert.equal(ent.state, 'ground');
  assert.equal(ent.zip.chain, 0);
});

test('on a wall the camera tilts up the wall climbing, and down it crawling down', () => {
  const controllers = world(tower());
  const ent = spiderEntity(0, 0, 0, Math.PI / 2);
  step(controllers, ent, 4.4, { forward: 0.6 });
  step(controllers, ent, 1.5, { forward: 1 });
  assert.equal(ent.state, 'wall');
  assert.ok(ent.cameraPitch > 0.5, `looks up (${ent.cameraPitch.toFixed(2)})`);
  step(controllers, ent, 1.5, { forward: 0, backward: 1 });
  assert.ok(ent.cameraPitch < -0.5, `looks down (${ent.cameraPitch.toFixed(2)})`);
  // (and stands further back from him on the wall, coming in again off it)
  assert.ok(ent.cameraFar > 0.95, `pulled back on the wall (${ent.cameraFar.toFixed(2)})`);
  step(controllers, ent, 4.5, { backward: 1 });
  assert.equal(ent.state, 'ground');
  assert.ok(ent.cameraFar < 0.05, `and in again on his feet (${ent.cameraFar.toFixed(2)})`);
});

test('clicking the stick dives head first, until a web, a second click or the ground', () => {
  const controllers = world([]);
  const diver = spiderEntity(0, 80, 0);
  const faller = spiderEntity(0, 80, 0);
  for (const e of [diver, faller]) { e.state = 'air'; e.velocity.set(0, 0, 15); }
  controllers.requestDive = function () { this.diveRequests = (this.diveRequests || 0) + 1; };
  controllers.requestDive();
  step(controllers, diver, 1);
  assert.equal(diver.diving, true);
  faller.diveClicks = controllers.diveRequests; // the click was the diver's
  step(controllers, faller, 1);
  assert.equal(faller.diving, false);
  assert.ok(diver.velocity.y < faller.velocity.y - 15, 'falls much faster');
  assert.ok(diver.velocity.z > 14, 'keeps going forward');
  controllers.requestDive();
  step(controllers, diver, 1 / 60);
  assert.equal(diver.diving, false, 'a second click ends it');
  controllers.requestDive();
  step(controllers, diver, 1 / 60);
  assert.equal(diver.diving, true);
  step(controllers, diver, 1 / 60, { up: true });
  assert.equal(diver.diving, false, 'the web button ends it');
  step(controllers, diver, 0, { up: false });
  // On the ground a click does nothing
  const standing = spiderEntity(0, 0, 0);
  controllers.requestDive();
  step(controllers, standing, 0.2);
  assert.equal(standing.diving, false);
});

test('crawling sideways turns the camera along the wall the way he goes', () => {
  const controllers = world(tower());
  const ent = spiderEntity(0, 0, 0, Math.PI / 2);
  step(controllers, ent, 4.4, { forward: 0.6 });
  step(controllers, ent, 0.5, { forward: 1 });
  step(controllers, ent, 2, { forward: 0, left: 1 });
  assert.equal(ent.state, 'wall');
  assert.ok(ent.cameraSide > 0.5, `looks to his left (${ent.cameraSide.toFixed(2)})`);
  assert.ok(Math.abs(ent.cameraPitch) < 0.3, 'level');
  step(controllers, ent, 2, { left: 0, right: 1 });
  assert.ok(ent.cameraSide < -0.5, `looks to his right (${ent.cameraSide.toFixed(2)})`);
});

test('slingshot: both hands from the ground web ahead, the stick pulled down backs him off, and letting go flings him', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 0.3, { webLeft: true, webRight: true });
  assert.equal(ent.state, 'sling');
  assert.equal(ent.sling.phase, 'set', 'both webs stuck');
  const [a, b] = ent.sling.anchors;
  assert.ok(a.x > 0 && b.x < 0 && a.z > 0 && b.z > 0, 'one ahead on each side');
  for (const anchor of [a, b]) assert.ok(anchor.y > 12, `high up a building (${anchor.y.toFixed(1)} m)`);
  // (a couple of seconds draws it all the way, and he's never hurried through it: no faster than a slow walk backwards)
  let before = ent.position.z, fastest = 0;
  for (let i = 0; i < 132; i++) {
    step(controllers, ent, 1 / 60, { backward: 1 });
    fastest = Math.max(fastest, (before - ent.position.z) * 60);
    before = ent.position.z;
  }
  assert.equal(ent.state, 'sling', 'still drawing');
  assert.ok(ent.sling.draw > spider.SLING_DRAW * 0.99, `drawn all the way in 2.2 s (${ent.sling.draw.toFixed(2)} m)`);
  assert.ok(ent.position.z > -spider.SLING_DRAW - 0.01, `and no further (${(-ent.position.z).toFixed(2)} m)`);
  assert.ok(fastest < 1.61, `at ${fastest.toFixed(2)} m/s at most`);
  assert.equal(ent.heading, 0, 'still facing ahead');
  // (letting go of one hand is enough)
  step(controllers, ent, 1 / 60, { webLeft: false, backward: 0 });
  assert.equal(ent.state, 'air', 'launched');
  assert.ok(ent.velocity.z > 15 && ent.velocity.y > 15 && ent.velocity.length() > 30,
    `at ${ent.velocity.z.toFixed(0)} m/s, rising ${ent.velocity.y.toFixed(0)}`);
  step(controllers, ent, 0.5);
  assert.equal(ent.web.phase, 'none', 'no swing web from the button still held');
});

test('slingshot: let go before drawing and the webs just drop; one hand alone still jumps', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(0, 0, 0, 0);
  // (the second hand a couple of frames after the first still pairs up)
  step(controllers, ent, 2 / 60, { webLeft: true });
  assert.equal(ent.state, 'ground', 'waiting for the other hand');
  step(controllers, ent, 0.3, { webRight: true });
  assert.equal(ent.state, 'sling');
  step(controllers, ent, 1 / 60, { webLeft: false, webRight: false });
  assert.equal(ent.state, 'ground', 'dropped');
  assert.equal(ent.sling.phase, 'none');
  step(controllers, ent, 0.3);
  step(controllers, ent, 0.15, { webRight: true });
  assert.equal(ent.state, 'air', 'jumped');
});

test('slingshot on a flat roof: the webs stick to the roof ahead and he never backs off its edge', () => {
  const controllers = world([{ minX: -20, maxX: 20, minZ: -6, maxZ: 40, minY: 0, maxY: 30 }]);
  const ent = spiderEntity(0, 30, 0, 0);
  step(controllers, ent, 0.3, { webLeft: true, webRight: true });
  assert.equal(ent.sling.phase, 'set');
  for (const a of ent.sling.anchors) assert.ok(Math.abs(a.y - 30) < 1e-6 && a.z > 2, `on the roof (${a.toArray().map((n) => n.toFixed(1))})`);
  step(controllers, ent, 6, { backward: 1 });
  assert.equal(ent.position.y, 30);
  assert.ok(ent.position.z > -6, `stopped at the edge (z=${ent.position.z.toFixed(2)})`);
  step(controllers, ent, 1 / 60, { webLeft: false, webRight: false, backward: 0 });
  assert.equal(ent.state, 'air');
});

test('gliding: the wings hold the fall to a slow sink and carry him on, out over open ground', () => {
  const controllers = world([]);
  const fall = (glide) => {
    const ent = spiderEntity(0, 300, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 15);
    step(controllers, ent, 1, {});
    if (glide) {
      step(controllers, ent, 1 / 60, { glide: true });
      step(controllers, ent, 1 / 60, { glide: false });
    }
    step(controllers, ent, 5);
    return ent;
  };
  const glider = fall(true), faller = fall(false);
  assert.ok(glider.gliding);
  assert.ok(Math.abs(glider.velocity.y + 3.4) < 0.6, `sinking at ${(-glider.velocity.y).toFixed(1)} m/s`);
  const hs = Math.hypot(glider.velocity.x, glider.velocity.z);
  assert.ok(hs > 25 && hs < 34, `flying on at ${hs.toFixed(1)} m/s`);
  assert.ok(glider.position.y > faller.position.y + 150, `${glider.position.y.toFixed(0)} m up against ${faller.position.y.toFixed(0)} m`);
  // The glide button again folds the wings
  step(controllers, glider, 1 / 60, { glide: true });
  step(controllers, glider, 1 / 60, { glide: false });
  assert.equal(glider.gliding, false);
});

test('gliding: stick back climbs and bleeds speed, stick on dives and gains it, sideways banks; a stick click is no dive', () => {
  const open = world([]);
  const glider = () => {
    const ent = spiderEntity(0, 400, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 15);
    Object.assign(open.keys, { forward: 0, backward: 0, left: 0, right: 0 });
    step(open, ent, 1);
    step(open, ent, 1 / 60, { glide: true });
    step(open, ent, 1 / 60, { glide: false });
    step(open, ent, 6);
    return ent;
  };
  const hs = (ent) => Math.hypot(ent.velocity.x, ent.velocity.z);
  const base = glider();
  const cruise = hs(base);
  assert.ok(cruise > 25 && cruise < 32, `cruising at ${cruise.toFixed(1)} m/s`);

  const climber = glider();
  const y0 = climber.position.y;
  step(open, climber, 1.5, { backward: 1 });
  assert.ok(climber.position.y > y0 + 5, `climbed ${(climber.position.y - y0).toFixed(1)} m`);
  assert.ok(hs(climber) < cruise - 6, `slowed to ${hs(climber).toFixed(1)} m/s`);
  assert.equal(climber.heading, 0, 'pulling back is a climb, not a turn round');
  // held back, the nose drops again by itself near a stall instead of hanging there
  step(open, climber, 4);
  assert.ok(climber.gliding && hs(climber) > 12, `still flying at ${hs(climber).toFixed(1)} m/s`);

  const diver = glider();
  step(open, diver, 1.5, { forward: 1 });
  step(open, diver, 1, { forward: 0 });
  assert.ok(hs(diver) > cruise + 8, `out of the dive at ${hs(diver).toFixed(1)} m/s`);

  const banker = glider();
  step(open, banker, 1, { left: 1 });
  assert.ok(banker.velocity.x > 5, 'banks round to the left');

  const tapper = glider();
  open.requestDive();
  step(open, tapper, 0.5);
  assert.ok(tapper.gliding && !tapper.diving, 'a stick click while gliding keeps the wings open');
});

test('gliding: a fast fall (a dive) pulled out into a glide carries on faster; a web that flies ends the glide, one with nothing to hit does not', () => {
  const open = world([]);
  const glideAfter = (seconds) => {
    const ent = spiderEntity(0, 400, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 15);
    open.requestDive();
    step(open, ent, seconds);
    step(open, ent, 1 / 60, { glide: true });
    step(open, ent, 1 / 60, { glide: false });
    assert.equal(ent.diving, false, 'the wings end the dive');
    step(open, ent, 2);
    return Math.hypot(ent.velocity.x, ent.velocity.z);
  };
  const plain = glideAfter(1 / 60), dived = glideAfter(3);
  assert.ok(dived > plain + 10, `out of a dive ${dived.toFixed(1)} m/s, against ${plain.toFixed(1)}`);

  const ent = spiderEntity(0, 40, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 15);
  step(open, ent, 1 / 60, { glide: true });
  step(open, ent, 1 / 60, { glide: false });
  step(open, ent, 0.3, { webLeft: true });
  step(open, ent, 1 / 60, { webLeft: false });
  assert.ok(ent.gliding, 'nothing to stick to: still gliding');
  const city = world(avenue());
  const swinger = spiderEntity(0, 20, 0, 0);
  swinger.state = 'air';
  swinger.velocity.set(0, 0, 15);
  step(city, swinger, 1 / 60, { glide: true });
  step(city, swinger, 1 / 60, { glide: false });
  assert.ok(swinger.gliding);
  step(city, swinger, 0.3, { webLeft: true });
  assert.equal(swinger.gliding, false, 'a web to swing on folds the wings');
  assert.notEqual(swinger.web.phase, 'none');
});

// An avenue along +Z (30 m wide) with a 20 m cross street opening off to the left (+X) at z = 0..20
const crossroads = () => [
  { minX: 15, maxX: 95, minZ: -300, maxZ: 0, minY: 0, maxY: 60 },
  { minX: 15, maxX: 95, minZ: 20, maxZ: 300, minY: 0, maxY: 60 },
  { minX: -95, maxX: -15, minZ: -300, maxZ: 300, minY: 0, maxY: 60 }
];

test('corner whip: a held web with the stick pushed into a side street whips him round the corner into it, at speed', () => {
  const controllers = world(crossroads());
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, 20, -12, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 25);
  let whipped = false, minZ = Infinity, walls = 0, corner = null;
  for (let i = 0; i < 60 * 2.5; i++) {
    step(controllers, ent, 1 / 60, { left: 1, webLeft: true });
    whipped ||= ent.state === 'whip';
    if (ent.state === 'whip') corner = ent.web.anchor.toArray();
    if (ent.state === 'wall' || ent.state === 'wallrun') walls++;
    if (ent.position.x > 15) minZ = Math.min(minZ, ent.position.z);
  }
  assert.ok(whipped, 'whipped round the corner');
  assert.ok(Math.abs(corner[0] - 15) < 0.01 && Math.abs(corner[2]) < 0.01, `webbed the corner (${corner})`);
  assert.equal(walls, 0, 'never hit a wall');
  const hs = Math.hypot(ent.velocity.x, ent.velocity.z);
  assert.ok(ent.velocity.x > 0.85 * hs, `heading down the side street (${ent.velocity.x.toFixed(1)}, ${ent.velocity.z.toFixed(1)})`);
  assert.ok(hs > 22, `kept his speed (${hs.toFixed(1)} m/s)`);
  assert.ok(ent.position.x > 30 && minZ > 0 && ent.position.z < 20, `in the side street (${ent.position.x.toFixed(0)}, ${ent.position.z.toFixed(0)})`);
});

test('a turn asked for early, late, from the air or on a web, with the stick half round or right over, is remembered until the street comes', () => {
  // (side streets on both sides at z -20 .. 0, 80 .. 100, ...)
  const blocks = avenue().map((c) => ({ ...c, minX: c.minX < 0 ? -200 : 15, maxX: c.minX < 0 ? -15 : 200 }));
  for (const from of [5, 20, 35, 50]) for (const swinging of [false, true]) for (const stick of [{ right: 1 }, { right: 0.7, forward: 0.7 }]) {
    const what = `${from} m into the block, ${swinging ? 'swinging' : 'in the air'}, stick ${stick.forward ? 'half way' : 'right over'}`;
    const controllers = world(blocks);
    controllers.cameraYaw = 0;
    const ent = spiderEntity(0, 32, 60 + from - (swinging ? 25 : 0) - 80, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 28);
    if (swinging) for (let i = 0; i < 120 && ent.position.z < from - 20; i++) step(controllers, ent, 1 / 60, { forward: 1, webLeft: true });
    let whipped = 0, second = 0, walls = 0, jump = 0, end = 0;
    for (let i = 0; i < 60 * 4 && ent.position.x > -50; i++) {
      const v = ent.velocity.toArray();
      // (on a web, the other hand's button goes down before the first is let go)
      step(controllers, ent, 1 / 60, { forward: 0, webLeft: swinging && i < 15, webRight: true, ...stick });
      whipped += ent.state === 'whip';
      second += ent.second.turning;
      if (ent.state !== 'air' && ent.state !== 'swing' && ent.state !== 'whip') walls++;
      if (ent.state === 'whip' || ent.second.turning) jump = Math.max(jump, Math.abs(ent.velocity.y - v[1]));
      end = i;
    }
    Object.assign(controllers.keys, { forward: 0, right: 0, webLeft: false, webRight: false });
    assert.ok((whipped > 5) !== (second > 5), `${what}: round the corner, on one web or with a second, not both (${whipped}, ${second} frames)`);
    assert.equal(walls, 0, `${what}: touched nothing`);
    assert.ok(ent.position.x <= -50, `${what}: well down the side street (${ent.position.toArray().map((n) => n.toFixed(0))}, after ${(end / 60).toFixed(1)} s)`);
    assert.ok(jump < 4.5, `${what}: evens out as he goes into it (${jump.toFixed(1)} m/s in a frame)`);
  }
});
test('a turn asked for just as a web goes out: it still catches him softly', () => {
  const blocks = avenue().map((c) => ({ ...c, minX: c.minX < 0 ? -200 : 15, maxX: c.minX < 0 ? -15 : 200 }));
  for (const z of [48, 52, 56]) {
    const controllers = world(blocks);
    controllers.cameraYaw = 0;
    const ent = spiderEntity(0, 32, z, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 28);
    let jump = 0, swung = false;
    for (let i = 0; i < 40; i++) {
      const v = ent.velocity.toArray();
      step(controllers, ent, 1 / 60, { forward: 0, webRight: true, right: 1 });
      swung ||= ent.state === 'swing';
      if (ent.state === 'swing') jump = Math.max(jump, Math.hypot(...ent.velocity.toArray().map((n, k) => n - v[k])));
    }
    assert.ok(swung, `from z ${z}: on a web`);
    assert.ok(jump < 5, `from z ${z}: no snap as it catches (${jump.toFixed(1)} m/s in a frame)`);
  }
});
test('a turn asked for on a web from far off: a second web to the building on the inside of the turn; from near, the corner web', () => {
  const blocks = avenue().map((c) => ({ ...c, minX: c.minX < 0 ? -200 : 15, maxX: c.minX < 0 ? -15 : 200 }));
  // (the side street is z 40 .. 60: `at`, where on his way to it he asks; `keep`: s he holds on for)
  for (const side of [1, -1]) for (const first of [1, -1]) for (const [at, keep, far] of [[-15, 9, true], [0, 9, true], [0, 0.35, true], [30, 9, false]]) {
    const what = `asked at ${at}, held ${keep} s, turning ${side > 0 ? 'left' : 'right'} off a web from the ${first > 0 ? 'left' : 'right'} hand`;
    const controllers = world(blocks);
    controllers.cameraYaw = 0;
    const ent = spiderEntity(0, 34, at - 32, 0);
    ent.state = 'air'; ent.nextSide = first;
    ent.velocity.set(0, 0, 32);
    for (let i = 0; i < 120 && ent.position.z < at; i++) step(controllers, ent, 1 / 60, { forward: 1, up: true });
    assert.equal(ent.state, 'swing', `${what}: on a web to begin with`);
    controllers.keys.forward = 0;
    const other = ent.web.side > 0 ? 'webRight' : 'webLeft';
    let both = 0, whipped = 0, anchor = null, jump = 0, slowest = Infinity, walls = 0, done = 0, asked = 0;
    for (let i = 0; i < 60 * 4 && done < 6; i++) {
      const v = ent.velocity.toArray(), S = ent.second;
      asked = S.live || asked ? asked + 1 / 60 : 0;
      // (the other hand's button goes down as the first is let go)
      step(controllers, ent, 1 / 60, { up: false, [other]: asked < keep, left: side > 0 ? 1 : 0, right: side < 0 ? 1 : 0 });
      whipped += ent.state === 'whip';
      if (S.on) { both++; anchor = S.anchor.toArray(); assert.equal(ent.web.phase, 'attached', `${what}: the first web holds him meanwhile`); assert.equal(S.hand, -ent.web.side); }
      if (S.turning) {
        jump = Math.max(jump, Math.hypot(...ent.velocity.toArray().map((n, k) => n - v[k])));
        slowest = Math.min(slowest, Math.hypot(ent.velocity.x, ent.velocity.z));
      } else if (both) done++;
      if (ent.state === 'wall' || ent.state === 'wallrun' || ent.state === 'ground') walls++;
    }
    Object.assign(controllers.keys, { left: 0, right: 0, webLeft: false, webRight: false });
    assert.equal(walls, 0, `${what}: touched nothing`);
    if (!far) { assert.equal(both, 0, `${what}: no second web`); assert.ok(whipped > 5, `${what}: the corner web`); continue; }
    assert.equal(whipped, 0, `${what}: no corner web`);
    assert.ok(both > 20, `${what}: on both for a while (${both} frames)`);
    assert.ok(Math.abs(anchor[2] - 40) < 0.01 && anchor[0] * side > 20, `${what}: to the near building, inside the turn, down the new street (${anchor})`);
    assert.ok(jump < 5, `${what}: smoothly (${jump.toFixed(1)} m/s in a frame)`);
    assert.ok(slowest > 18, `${what}: without slowing (${slowest.toFixed(0)} m/s)`);
    assert.ok(ent.velocity.x * side > 0.9 * Math.hypot(ent.velocity.x, ent.velocity.z), `${what}: on down it`);
    if (keep > 1) assert.equal(ent.web.phase, 'attached', `${what}: swinging on, on the new web`);
  }
});
test('the other web button tapped on a web: a tug to the side the stick points, or over; the same swing goes on', () => {
  const blocks = avenue().map((c) => ({ ...c, minX: c.minX < 0 ? -200 : 22, maxX: c.minX < 0 ? -22 : 200 }));
  // (what the same swing does with no tap: the stick only over while the button's down, so that it doesn't steer him)
  const ride = (first, stick, tap, hold = 0.1, wide = 0) => {
    const controllers = world(wide ? blocks.map((c) => ({ ...c, minX: c.minX < 0 ? -200 : wide, maxX: c.minX < 0 ? -wide : 200 })) : blocks);
    controllers.cameraYaw = 0;
    const ent = spiderEntity(0, 44, -100, 0);
    ent.state = 'air'; ent.velocity.set(0, 0, 30);
    const own = first > 0 ? 'webLeft' : 'webRight', other = first > 0 ? 'webRight' : 'webLeft', path = [];
    for (let i = 0; i < 90 && !(ent.state === 'swing' && ent.web.arc > -0.6); i++) step(controllers, ent, 1 / 60, { forward: 0, [own]: true });
    assert.equal(ent.state, 'swing'); assert.equal(ent.web.side, first);
    const anchor = ent.web.anchor.toArray();
    let jump = 0, kind = null, both = 0, last = null;
    for (let i = 0; i < 66; i++) {
      const down = tap && i / 60 < hold;
      const was = ent.position.toArray();
      step(controllers, ent, 1 / 60, { [other]: down, left: down && stick > 0 ? 1 : 0, right: down && stick < 0 ? 1 : 0 });
      const S = ent.second, now = ent.position.toArray().map((n, k) => n - was[k]);
      if (last) jump = Math.max(jump, 60 * Math.hypot(...now.map((n, k) => n - last[k])));
      last = now;
      if (S.live && S.move !== 'turn') { kind = S.move; both += S.on; if (S.on) assert.equal(S.hand, -first); }
      assert.equal(ent.state, 'swing'); assert.deepEqual(ent.web.anchor.toArray(), anchor, 'the web he was on');
      path.push(ent.position.toArray());
    }
    Object.assign(controllers.keys, { left: 0, right: 0, webLeft: false, webRight: false });
    return { path, jump, kind, both, end: path.at(-1) };
  };
  for (const first of [1, -1]) {
    const plain = ride(first, 0, false);
    for (const side of [1, -1]) {
      const yank = ride(first, side, true), by = (yank.end[0] - yank.path[8][0]) * side; // (asking straightens him up along the avenue first)
      assert.equal(yank.kind, 'yank');
      assert.ok(yank.both > 15 && yank.both < 36, `on both a moment: ${yank.both} frames`);
      assert.ok(by > 6 && by < 13, `aside, ${by.toFixed(1)} m`);
      assert.ok(Math.abs(yank.end[2] - plain.end[2]) < 4, 'and as far on as he would have been');
      assert.ok(yank.jump < 6, `no snap: ${yank.jump.toFixed(1)} m/s in a frame`);
      // (nowhere to go that way: he stays off the wall)
      const tight = ride(first, side, true, 0.1, 9);
      assert.ok(tight.path.every((p) => Math.abs(p[0]) < 8), 'never into the wall');
    }
    const over = ride(first, 0, true), high = Math.max(...over.path.map((p, i) => p[1] - plain.path[i][1]));
    assert.equal(over.kind, 'over');
    assert.ok(high > 7 && high < 11, `over it, ${high.toFixed(1)} m up`);
    assert.ok(over.jump < 6, `no snap: ${over.jump.toFixed(1)} m/s in a frame`);
    assert.equal(ride(first, 0, true, 0.4).kind, null, 'held, it is no tap');
  }
});
test('a tug takes him all the way it is meant to, and over, back down again', () => {
  const far = (move, to) => { let d = 0; for (let t = 0; t < to; t += 1e-3) d += forces.tugRate(move, t) * 1e-3; return d; };
  assert.ok(Math.abs(far('yank', 3) - 1) < 0.02);
  assert.ok(Math.abs(far('over', 0.62) - 1) < 0.02 && Math.abs(far('over', 3)) < 0.02);
});
test('a block built wall to wall, of several buildings: the second web goes from its real corner, not a seam in it', () => {
  // (each building in two: the last 6 m of the block before the side street, z 40 .. 60, stand on their own)
  const blocks = avenue().map((c) => ({ ...c, minX: c.minX < 0 ? -200 : 15, maxX: c.minX < 0 ? -15 : 200 }))
    .flatMap((c) => [{ ...c, maxZ: c.maxZ - 6 }, { ...c, minZ: c.maxZ - 6 }]);
  for (const side of [1, -1]) {
    const controllers = world(blocks);
    controllers.cameraYaw = 0;
    const ent = spiderEntity(0, 34, -32, 0);
    ent.state = 'air'; ent.velocity.set(0, 0, 32);
    for (let i = 0; i < 120 && ent.position.z < 0; i++) step(controllers, ent, 1 / 60, { forward: 1, up: true });
    controllers.keys.forward = 0;
    const other = ent.web.side > 0 ? 'webRight' : 'webLeft';
    for (let i = 0; i < 90 && !ent.second.on; i++) step(controllers, ent, 1 / 60, { up: false, [other]: true, left: side > 0 ? 1 : 0, right: side < 0 ? 1 : 0 });
    Object.assign(controllers.keys, { left: 0, right: 0, webLeft: false, webRight: false });
    assert.ok(ent.second.on, 'a second web');
    assert.ok(Math.abs(ent.second.anchor.z - 40) < 0.01, `on the face along the new street (${ent.second.anchor.toArray()})`);
  }
});
test('turned hard on a web, his hips and legs go out level with the pull, his back curving up to the web', () => {
  for (const side of [1, -1]) {
    const ent = spiderEntity(0, 40, 0, 0);
    ent.turnPull = 12 * side;
    assert.ok(spider.hardTurn(ent) > 0.99);
    ent.web.phase = 'attached';
    ent.web.aim.set(12 * side, 70, 0);
    assert.ok(spider.turnBend(ent) * side > 0.3, 'bent up to a web above him');
    ent.web.aim.set(30 * side, 44, 0);
    assert.ok(Math.abs(spider.turnBend(ent)) < 0.1, 'in one line with a web straight out');
    ent.turnPull = 1 * side;
    assert.equal(spider.hardTurn(ent), 0, 'an ordinary swing is as it was');
  }
});
test('a stick only a little off the street, or half over long after the button went down, asks for no turn; right over with the street close, it does', () => {
  const controllers = world(avenue());
  controllers.cameraYaw = 0;
  for (const [late, over] of [[false, 0], [true, 0], [true, 1]]) {
    const ent = spiderEntity(0, 32, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 28);
    step(controllers, ent, late ? 0.5 : 0.05, { forward: 1, left: 0, webLeft: late });
    step(controllers, ent, 0.5, over ? { forward: 0, left: 1, webLeft: true } : late ? { forward: 0.7, left: 0.7, webLeft: true } : { forward: 0.86, left: 0.5, webLeft: true });
    assert.equal(ent.turn.on || ent.second.turning, Boolean(over));
    if (!over) assert.notEqual(ent.state, 'whip');
    Object.assign(controllers.keys, { forward: 0, left: 0, webLeft: false });
  }
});
test('corner whip: with no corner in reach (mid-block) a web pushed sideways is an ordinary swing', () => {
  // (blocks of two buildings side by side: where they meet is not a corner)
  const controllers = world(avenue().flatMap((c) => [{ ...c, maxZ: c.minZ + 30 }, { ...c, minZ: c.minZ + 30 }]));
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, 20, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 25);
  step(controllers, ent, 0.4, { left: 1, webLeft: true });
  assert.notEqual(ent.web.phase, 'none', 'a web flew');
  assert.equal(ent.web.whip, false);
});

test('a tap with the stick pushed sideways zips that way and turns him towards it', () => {
  const controllers = world([{ minX: 30, maxX: 60, minZ: -50, maxZ: 80, minY: 0, maxY: 60 }]);
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, 10, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 20);
  step(controllers, ent, 3 / 60, { left: 1, webLeft: true });
  step(controllers, ent, 1 / 60, { webLeft: false });
  assert.ok(ent.zip.time >= 0, 'zipped');
  assert.ok(ent.zip.anchor.x >= 29.9, `at the building to his left (x=${ent.zip.anchor.x.toFixed(1)})`);
  const yaw = Math.atan2(ent.velocity.x, ent.velocity.z);
  assert.ok(yaw > 0.6 && yaw < 1.0, `turned ${(yaw * 180 / Math.PI).toFixed(0)} degrees towards it`);
});

test('crawling sideways off the edge of a wall, he goes round the corner onto the next face (and the camera locks on)', () => {
  const controllers = world(tower());
  const ent = spiderEntity(0, 0, 90, Math.PI / 2); // facing the west face (x = 10), near its north end (z = 100)
  step(controllers, ent, 4.4, { forward: 0.6 });
  assert.equal(ent.state, 'wall');
  step(controllers, ent, 0.6, { forward: 1 });
  // Crawl along the face to his right (north, +Z), off its end
  let rounded = false, locked = false;
  for (let i = 0; i < 60 * 6 && !rounded; i++) {
    step(controllers, ent, 1 / 60, { forward: 0, right: 1 });
    rounded = ent.state === 'wall' && ent.wall.nz > 0.9;
    locked ||= ent.cameraLock > 0;
  }
  assert.ok(rounded, `round onto the north face (state ${ent.state}, normal ${ent.wall.nx.toFixed(2)}, ${ent.wall.nz.toFixed(2)})`);
  assert.ok(locked, 'the camera locked on');
  step(controllers, ent, 1, { right: 1 });
  assert.equal(ent.state, 'wall', 'still on the wall');
  assert.ok(ent.position.x > 11 && Math.abs(ent.position.z - 100.42) < 0.3, `crawling on along it (${ent.position.x.toFixed(1)}, ${ent.position.z.toFixed(2)})`);
});

test('a hand on a wall is on whichever face of it is there, all the way round a corner, and no arm is pulled out straight', () => {
  const controllers = world(tower());
  const ent = spiderEntity(0, 0, 97, Math.PI / 2);
  step(controllers, ent, 4.4, { forward: 0.6 });
  step(controllers, ent, 0.8, { forward: 1 });
  controllers.keys.forward = 0;
  controllers.keys.right = 1;
  let turning = 0;
  for (let i = 0; i < 160; i++) {
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    const n = new Vector3(), p = ent.position;
    // (points about him, some of them inside the building: moved out by what it says, they're on its face)
    for (const [x, z] of [[0.3, 0], [0.6, 0.3], [0.5, -0.4], [0.2, 0.6]]) {
      const at = new Vector3(p.x + x, p.y + 1, p.z + z), out = spider.wallFace(ent, at, n);
      const fx = at.x - n.x * out, fz = at.z - n.z * out;
      const onWest = Math.abs(fx - 10) < 0.05, onNorth = Math.abs(fz - 100) < 0.05;
      assert.ok(onWest || onNorth, `on a face of it (${fx.toFixed(2)}, ${fz.toFixed(2)})`);
      if (ent.wall.round.on && onNorth && !onWest) turning++;
    }
  }
  assert.ok(turning > 5, 'and on the next one while he was still going round');
  assert.ok(ent.wall.nz > 0.9, 'he got round');
  // A reach comes to its end ever more gently, and never quite straight
  let last = 0, step1 = 0.01;
  for (let far = 0.01; far < 1.5; far += 0.01) {
    const to = far * spider.softReach(far, 0.55, 0);
    assert.ok(to < 0.55 && to >= last, 'never further than his arm is long');
    assert.ok(to - last <= step1 + 1e-9, 'slowing all the way');
    step1 = to - last;
    last = to;
  }
  assert.ok(last > 0.54, 'and most of the way there');
});

test('crawling, his hands and feet go between their own points, still on the wall while they hold it, and his hands point on up it', () => {
  const H = spider.HERO_MOVES.hold, stride = spider.HERO_MOVES.crawl.stride, at = (u, hand) => ({ ...spider.holdPath(u, hand, {}) });
  for (const hand of [true, false]) {
    const top = hand ? H.topY : H.footTop, low = hand ? H.lowY : H.footLow, span = spider.holdSpan(top, low);
    assert.ok(Math.abs(at(-span, hand).up - top) < 1e-9 && Math.abs(at(span, hand).up - low) < 1e-9, 'takes hold at the one, lets go at the other');
    let was = null;
    for (let u = -Math.PI; u <= Math.PI + 1e-9; u += 0.01) {
      const p = at(u, hand);
      // (his hands go by how far over he is, his feet are put back by it)
      const over = hand ? p.out + spider.holdSway(u + Math.PI) : p.out;
      if (was) {
        assert.ok(Math.hypot(p.up - was.up, p.out - was.out) < 0.02, 'never jumping');
        if (p.onward === 0 && was.onward === 0) {
          assert.ok(Math.abs(p.up - was.up + 0.01 / stride) < 1e-6, 'going by at the pace he climbs');
          assert.ok(Math.abs(over - was.over) < 1e-6, 'and not out to his side');
        }
      }
      was = { ...p, over };
    }
  }
  assert.ok(Math.abs(at(Math.PI, true).out - H.backX) < 1e-9, 'and by its third point on the way back up');
  let last = 0;
  for (let a = 0; a <= Math.PI + 1e-9; a += 0.01) {
    const lean = spider.handLean(a);
    if (a < 1.2) assert.ok(lean <= 0.25 && lean <= a + 1e-9, 'only a little in towards him, however far his forearm is');
    assert.ok(lean >= last - 1e-9 && lean - last < 0.03 && Math.abs(spider.handLean(-a) + lean) < 1e-9, 'evenly, the same on both sides');
    last = lean;
  }
  assert.ok(Math.abs(last - Math.PI) < 0.02, 'but an arm hanging down has its hand down too');
});

test('round a corner of a wall, or from a run to a hold on it, nothing jumps: his place, his pace, which way he faces', () => {
  const controllers = world(tower());
  for (const way of [{ right: 1 }, { left: 1 }]) {
    const ent = spiderEntity(0, 0, way.right ? 97 : -97, Math.PI / 2);
    step(controllers, ent, 4.4, { forward: 0.6 });
    step(controllers, ent, 0.8, { forward: 1 });
    let from = { ...ent.position }, heading = ent.heading, led = 0, turned = 0, steps = 0, turnMost = 0, moveMost = 0;
    controllers.keys.forward = 0;
    Object.assign(controllers.keys, way);
    for (let i = 0; i < 100; i++) {
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      assert.equal(ent.state, 'wall');
      const by = Math.abs(spider.angleDiff(ent.heading, heading));
      turnMost = Math.max(turnMost, by);
      moveMost = Math.max(moveMost, Math.hypot(ent.position.x - from.x, ent.position.y - from.y, ent.position.z - from.z));
      if (!turned && Math.abs(ent.cameraLead) > 0.4) led = Math.sign(ent.cameraLead);
      turned += spider.angleDiff(ent.heading, heading);
      steps += i > 40 && Math.hypot(ent.position.x - from.x, ent.position.y - from.y, ent.position.z - from.z) < 0.05 ? 1 : 0;
      heading = ent.heading; from = { ...ent.position };
    }
    Object.assign(controllers.keys, { left: 0, right: 0 });
    assert.ok(Math.abs(ent.wall.nz) > 0.99, 'on the next face');
    assert.ok(Math.abs(Math.abs(turned) - Math.PI / 2) < 0.01 && Math.sign(turned) === led, 'a quarter turn, the way the camera had set off');
    assert.ok(turnMost < 0.1, `turning at most ${(turnMost * 60).toFixed(1)} rad/s`);
    assert.ok(moveMost < 3.7 / 60 && steps === 0, `at an even pace (at most ${(moveMost * 60).toFixed(1)} m/s, ${steps} frames slower)`);
    assert.equal(ent.wall.round.on, false);
  }
  // Out of steam along the wall, the stick let go of: no more than a run's own loss of speed, and a hold's
  const ent = spiderEntity(9.4, 30, -50);
  ent.state = 'air';
  ent.velocity.set(4, 0, 16);
  step(controllers, ent, 0.5);
  assert.equal(ent.state, 'wallrun');
  let was = ent.velocity.length(), most = 0, held = false;
  for (let i = 0; i < 60 * 5; i++) {
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    const now = ent.velocity.length();
    most = Math.max(most, was - now);
    was = now;
    held ||= ent.state === 'wall';
  }
  assert.ok(held && was < 1e-9, 'holding on, still');
  assert.ok(most < 0.6, `never ${most.toFixed(2)} m/s in a frame`);
});

test('climbing over the top of a wall onto the roof locks the camera on', () => {
  const controllers = world(tower());
  const ent = spiderEntity(0, 0, 0, Math.PI / 2);
  step(controllers, ent, 4.4, { forward: 0.6 });
  let locked = false;
  for (let i = 0; i < 60 * 20 && ent.state === 'wall'; i++) step(controllers, ent, 1 / 60, { forward: 1 });
  locked = ent.cameraLock > 0;
  assert.ok(locked, `locked (${ent.state} at ${ent.position.y.toFixed(1)} m)`);
});

test('slingshot: the stick moves him like the pouch, so a step right swings the aim left', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 0.3, { webLeft: true, webRight: true });
  step(controllers, ent, 1.5, { backward: 1 });
  step(controllers, ent, 1.5, { backward: 0, right: 1 });
  assert.ok(ent.position.x < -1, `stepped to his right (x=${ent.position.x.toFixed(1)})`);
  assert.ok(ent.heading > 0.05, `aiming left of straight on (${(ent.heading * 180 / Math.PI).toFixed(0)} degrees)`);
  step(controllers, ent, 1 / 60, { right: 0, webLeft: false });
  assert.equal(ent.state, 'air');
  assert.ok(ent.velocity.x > 1, `launched to the left (vx ${ent.velocity.x.toFixed(1)})`);
});

test('slingshot: he aims where the camera looks, throwing his webs again that way, and is flung there', () => {
  const controllers = world(avenue());
  controllers.aimYaw = 0;
  const ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 0.35, { webLeft: true, webRight: true });
  step(controllers, ent, 1, { backward: 1 });
  const before = ent.sling.anchors.map((a) => a.toArray());
  // (a little: he turns, his webs stay where they are)
  controllers.aimYaw = 0.25;
  step(controllers, ent, 0.5, { backward: 0 });
  assert.ok(Math.abs(ent.heading - 0.25) < 0.01, `facing it (${ent.heading.toFixed(3)})`);
  assert.deepEqual(ent.sling.anchors.map((a) => a.toArray()), before, 'the same webs');
  // (a lot: both hands throw again, one after the other, and he keeps his draw)
  const drawn = ent.sling.draw;
  controllers.aimYaw = 2.4;
  let together = false;
  for (let i = 0; i < 48; i++) {
    step(controllers, ent, 1 / 60);
    if (ent.sling.travelled[0] < 0 && ent.sling.travelled[1] < 0) together = true;
  }
  assert.ok(Math.abs(ent.heading - 2.4) < 0.01, `facing it (${ent.heading.toFixed(3)})`);
  assert.ok(!together, 'not both hands at once');
  assert.deepEqual([...ent.sling.thrown], [2.4, 2.4], 'both thrown that way');
  assert.ok(Math.abs(ent.sling.draw - drawn) < 0.01, `still drawn (${ent.sling.draw.toFixed(3)} m, ${drawn.toFixed(3)})`);
  step(controllers, ent, 1 / 60, { webLeft: false });
  assert.equal(ent.state, 'air');
  assert.ok(Math.abs(Math.atan2(ent.velocity.x, ent.velocity.z) - 2.4) < 0.01, 'flung that way');
});

test('on foot, a stick held to the side turns him once and runs him straight on, however closely the camera follows', () => {
  const controllers = world([]);
  const ent = spiderEntity(0, 0, 0, 0);
  ent.running = true;
  for (let i = 0; i < 180; i++) {
    controllers.cameraYaw = ent.heading; // (the worst case: a camera locked right behind him)
    step(controllers, ent, 1 / 60, { right: 1 });
  }
  assert.ok(Math.abs(angleDelta(ent.heading, -Math.PI / 2)) < 0.05, `turned right and kept on (${ent.heading.toFixed(2)})`);
  assert.ok(ent.position.x < -25, `ran on that way (x=${ent.position.x.toFixed(1)})`);
});

test('on foot, a thumb easing over and back steers him smoothly, and straight up again means straight on', () => {
  // (a camera close behind him, and the thumb's angle, degrees to the right, by the time)
  const run = (thumb, seconds, push = 1) => {
    const controllers = world([]), ent = spiderEntity(0, 0, 0, 0), path = [];
    let camera = 0, pan = 0, fastest = 0, jump = 0;
    controllers.cameraYaw = 0;
    for (let i = 0; i < seconds * 60; i++) {
      const a = thumb(i / 60) * Math.PI / 180, before = ent.heading, sent = ent.stickYaw;
      controllers.cameraYaw = camera;
      step(controllers, ent, 1 / 60, { right: push * Math.max(0, Math.sin(a)), left: push * Math.max(0, -Math.sin(a)), forward: push * Math.max(0, Math.cos(a)), backward: push * Math.max(0, -Math.cos(a)) });
      if (i) { fastest = Math.max(fastest, Math.abs(angleDelta(ent.heading, before)) * 60); jump = Math.max(jump, Math.abs(angleDelta(ent.stickYaw, sent))); }
      pan += (14 * 14 * angleDelta(ent.heading, camera) - 2 * 14 * pan) / 60;
      camera += pan / 60;
      path.push(-ent.heading * 180 / Math.PI);
    }
    return { path, end: path.at(-1), fastest, jump };
  };
  // Leaned over slowly to 45 degrees and held there: that's how far he turns, once
  const lean = run((t) => Math.min(45, 30 * Math.max(0, t - 0.5)), 4);
  assert.ok(Math.abs(lean.end - 45) < 6, `turned ${lean.end.toFixed(0)} degrees`);
  // Over and back up: he goes on the way he'd got to
  const back = run((t) => (t < 0.5 ? 0 : t < 1 ? 80 * (t - 0.5) : t < 1.7 ? 40 : Math.max(0, 40 - 80 * (t - 1.7))), 4);
  assert.ok(Math.abs(back.end - 40) < 10 && Math.max(...back.path) < 44, `straightened up at ${back.end.toFixed(0)} degrees, never past ${Math.max(...back.path).toFixed(0)}`);
  for (const r of [lean, back]) assert.ok(r.jump < 0.06 && r.fastest < 2, `no sudden turn: ${r.fastest.toFixed(1)} rad/s, sent ${r.jump.toFixed(2)} rad off in a frame`);
  // Barely pushed, a trembling thumb doesn't have him twitching
  const shaky = run((t) => 12 * Math.sin(t * 40), 2, 0.3);
  assert.ok(shaky.fastest < 0.5, `${shaky.fastest.toFixed(2)} rad/s`);
  // Flicked right over, once the camera's round: that way on the screen
  const flick = run((t) => (t < 1.5 ? 90 : 180), 3.5);
  assert.ok(Math.abs(angleDelta(flick.end * Math.PI / 180, 270 * Math.PI / 180)) < 0.1, `${flick.end.toFixed(0)} degrees`);
});

function angleDelta(a, b) {
  let d = a - b;
  d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
  return d;
}

test('the swing cam is told to stay low climbing off the ground, then to ride high through a dive', () => {
  const controllers = world([]);
  const ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 0.2);
  ent.state = 'air';
  ent.position.y = 30;
  ent.velocity.set(0, 2, 10);
  step(controllers, ent, 1 / 60);
  assert.equal(ent.swingCam, 'launch');
  controllers.requestDive();
  step(controllers, ent, 0.3);
  assert.ok(ent.diving);
  assert.equal(ent.swingCam, 'swing');
  assert.equal(ent.swingRise, 1, 'up high, looking down');
});

test('the swing cam is told when he is on a swing and when he has let go of it in mid-air', () => {
  const controllers = world(avenue(150));
  controllers.cameraYaw = 0;
  const ent = spiderEntity(-6, 50, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 12);
  assert.equal(ent.swingOnWeb, false);
  let onWeb = false;
  for (let i = 0; i < 180 && !onWeb; i++) {
    step(controllers, ent, 1 / 60, { webRight: true });
    onWeb = ent.swingOnWeb;
  }
  assert.ok(onWeb && ent.web.phase === 'attached', 'on the web');
  step(controllers, ent, 0.5, { webRight: true });
  assert.equal(ent.swingOnWeb, true, 'all through the swing');
  step(controllers, ent, 1 / 30, { webRight: false });
  assert.equal(ent.state, 'air');
  assert.equal(ent.swingOnWeb, false, 'let go');
  assert.equal(ent.swingCam, 'swing', 'and still swinging, as far as the camera goes');
});

test('steering on the web swings him round without costing the swing its speed or its push', () => {
  const swing = (keys) => {
    const controllers = world(avenue(150));
    controllers.cameraYaw = 0;
    const ent = spiderEntity(-6, 50, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 18);
    controllers.keys.up = true;
    let steps = 0;
    while (ent.web.phase !== 'attached' && steps++ < 300) spider.updateSpiderMan(controllers, ent, 1 / 60);
    Object.assign(controllers.keys, keys);
    for (let i = 0; i < 45; i++) spider.updateSpiderMan(controllers, ent, 1 / 60);
    return ent.velocity.length();
  };
  const straight = swing({ forward: 1 }), steered = swing({ forward: 0.8, left: 0.6 });
  assert.ok(steered > straight * 0.92, `steering ${steered.toFixed(1)} m/s against straight ${straight.toFixed(1)} m/s`);
});

test('the speed he falls at (or dives at) goes on into the next swing, with no drop as the web catches', () => {
  for (const dive of [false, true]) {
    const controllers = world(avenue(250));
    controllers.cameraYaw = 0;
    controllers.requestDive = function () { this.diveRequests = (this.diveRequests || 0) + 1; };
    const ent = spiderEntity(-6, 220, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 0.1);
    if (dive) controllers.requestDive();
    step(controllers, ent, 2);
    let last = ent.velocity.length(), worst = 0;
    controllers.keys.webLeft = true;
    for (let i = 0; i < 60; i++) {
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      const now = ent.velocity.length();
      worst = Math.max(worst, last - now);
      last = now;
    }
    controllers.keys.webLeft = false;
    assert.ok(worst < 0.8, `${dive ? 'diving' : 'falling'}: lost ${worst.toFixed(1)} m/s in a frame`);
  }
});

test('landing at speed, webs to the floor behind him stop him within a few metres; a slower landing runs on', () => {
  const controllers = world([]);
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, 1.5, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, -6, 40);
  let i = 0;
  while (ent.state !== 'ground' && i++ < 120) spider.updateSpiderMan(controllers, ent, 1 / 60);
  assert.equal(ent.state, 'ground');
  assert.ok(ent.brake.time >= 0, 'the webs are out');
  const landedAt = ent.position.z;
  // (both stuck to the floor behind where he touched down, one each side of his line of travel)
  for (const anchor of ent.brake.anchors) assert.ok(anchor.z < landedAt && anchor.y < 0.1);
  assert.ok(ent.brake.anchors[0].x > 0 && ent.brake.anchors[1].x < 0);
  step(controllers, ent, 0.35);
  assert.ok(ent.velocity.length() < 0.5, `stopped (${ent.velocity.length().toFixed(1)} m/s)`);
  assert.ok(ent.position.z - landedAt < 5, `within ${(ent.position.z - landedAt).toFixed(1)} m`);
  step(controllers, ent, 0.2);
  assert.equal(ent.brake.time, -1, 'and he lets go of them');

  // Running (the run button), with the stick held on, he skids side on, one web behind him, and never drops below a run
  const running = spiderEntity(0, 1.5, 0, 0);
  running.state = 'air';
  running.running = true;
  running.velocity.set(0, -6, 40);
  controllers.keys.forward = 1;
  let slowest = Infinity, skidded = 0;
  for (let k = 0; k < 90; k++) {
    spider.updateSpiderMan(controllers, running, 1 / 60);
    if (running.brake.time >= 0) { skidded++; assert.ok(running.brake.hand, 'one hand'); }
    if (running.state === 'ground') slowest = Math.min(slowest, running.velocity.length());
  }
  assert.ok(skidded > 15 && skidded < 40, `skidded for ${skidded} frames`);
  assert.equal(running.brake.time, -1);
  assert.ok(slowest > 14.9, `never slower than a run (${slowest.toFixed(1)} m/s)`);
  assert.ok(Math.abs(running.velocity.length() - 15) < 0.5, `running on at ${running.velocity.length().toFixed(1)} m/s`);
  // (the stick not all the way out, and not asked to run, he skids as far as a run and comes down from there to a jog, in a second or so)
  controllers.keys.forward = 0.75;
  const easing = spiderEntity(0, 1.5, 0, 0);
  easing.state = 'air';
  easing.velocity.set(0, -6, 40);
  let most = 0, last = Infinity;
  for (let k = 0; k < 210; k++) {
    spider.updateSpiderMan(controllers, easing, 1 / 60);
    const pace = easing.velocity.length();
    if (easing.state === 'ground' && easing.brake.time < 0 && last < 18.5) most = Math.max(most, (last - pace) * 60);
    last = pace;
  }
  assert.ok(Math.abs(last - (4.5 + 2.5 * 0.3 / 0.55)) < 0.1 && most < 17, `down to a jog (${last.toFixed(1)} m/s), easily (${most.toFixed(0)} m/s²)`);
  // (let go of the stick on the way, and he stops after all)
  const halting = spiderEntity(0, 1.5, 0, 0);
  halting.state = 'air';
  halting.velocity.set(0, -6, 40);
  step(controllers, halting, 0.3, { forward: 1 });
  assert.ok(halting.brake.hand, 'skidding');
  step(controllers, halting, 0.8, { forward: 0 });
  assert.ok(halting.velocity.length() < 0.5, `stopped (${halting.velocity.length().toFixed(1)} m/s)`);
  controllers.keys.forward = 0;

  // A jump's landing needs none
  const slow = spiderEntity(0, 1.5, 0, 0);
  slow.state = 'air';
  slow.velocity.set(0, -6, 13);
  step(controllers, slow, 0.5);
  assert.equal(slow.state, 'ground');
  assert.equal(slow.brake.time, -1);
});

test('the webs that brake a landing hold him at the edge of a roof, and jumping lets go of them', () => {
  const roof = [{ minX: -20, maxX: 20, minZ: -20, maxZ: 2, minY: 0, maxY: 30 }];
  const controllers = world(roof);
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, 30.5, -4, 0);
  ent.state = 'air';
  ent.velocity.set(0, -6, 40);
  step(controllers, ent, 1);
  assert.equal(ent.state, 'ground');
  assert.ok(ent.position.y > 29.9 && ent.position.z < 2.5, `still on the roof (z=${ent.position.z.toFixed(1)}, y=${ent.position.y.toFixed(1)})`);

  const jumper = spiderEntity(0, 1.5, 0, 0);
  const street = world([]);
  jumper.state = 'air';
  jumper.velocity.set(0, -6, 40);
  let i = 0;
  while (jumper.state !== 'ground' && i++ < 120) spider.updateSpiderMan(street, jumper, 1 / 60);
  assert.ok(jumper.brake.time >= 0);
  street.keys.up = true;
  spider.updateSpiderMan(street, jumper, 1 / 60);
  assert.equal(jumper.state, 'air');
  assert.equal(jumper.brake.time, -1);
});

test('asked to run, on foot he sets off at a walk, then breaks into a run', () => {
  const controllers = world([]);
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 0.1, { glide: true });
  step(controllers, ent, 0.5, { glide: false }); // (one press, before he's even moving)
  step(controllers, ent, 0.3, { forward: 1 });
  const early = ent.velocity.length();
  assert.ok(early > 0.8 && early < 3, `walking pace a third of a second in (${early.toFixed(1)} m/s)`);
  step(controllers, ent, 1.3, { forward: 1 });
  assert.ok(ent.velocity.length() > 11, `running after a second and a half (${ent.velocity.length().toFixed(1)} m/s)`);
  step(controllers, ent, 1.2, { forward: 1 });
  assert.ok(Math.abs(ent.velocity.length() - 15) < 0.1, `flat out (${ent.velocity.length().toFixed(1)} m/s)`);
  // (on longer strides, not quicker legs: hardly three steps a second)
  assert.ok(spider.cadence(15) < 3.2 * Math.PI && spider.cadence(15) > spider.cadence(5), `${spider.cadence(18).toFixed(1)} rad/s`);
  // (and he's a second and a bit stopping, in some strides)
  const from = ent.position.z;
  step(controllers, ent, 1.4, { forward: 0 });
  assert.ok(ent.velocity.length() < 0.05 && ent.position.z - from < 9, `${(ent.position.z - from).toFixed(1)} m`);
});

test('each web is ridden its own way: the usual way about half the time, and no other way twice running', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(-6, 40, 0, 0);
  const styles = [];
  for (let n = 0; n < 60; n++) {
    ent.position.set(-6, 40, 100);
    ent.state = 'air';
    ent.velocity.set(0, 0, 15);
    ent.web.phase = 'none';
    ent.webCooldown = ent.webRetry = 0;
    ent.webHeld = false;
    controllers.keys.up = true;
    let i = 0;
    while (ent.web.phase !== 'attached' && i++ < 120) spider.updateSpiderMan(controllers, ent, 1 / 60);
    assert.equal(ent.web.phase, 'attached');
    styles.push(ent.web.style);
    // (where on the arc he is, for the pose: before the bottom as it catches)
    assert.ok(ent.web.arc >= -1 && ent.web.arc < 0, `arc ${ent.web.arc}`);
    controllers.keys.up = false;
    spider.updateSpiderMan(controllers, ent, 1 / 60);
  }
  const usual = styles.filter((style) => style === 'pump').length;
  assert.ok(usual > 12 && usual < 48, `${usual} of 60 the usual way`);
  assert.ok(new Set(styles).size >= 3, `several ways (${[...new Set(styles)].join(', ')})`);
  for (let k = 1; k < styles.length; k++) {
    if (styles[k] !== 'pump') assert.notEqual(styles[k], styles[k - 1]);
  }
});

test('crawling a wall, a double click of the stick turns him round to perch on it; the stick turns him back', () => {
  const controllers = world(tower());
  const click = () => { controllers.diveRequests = (controllers.diveRequests || 0) + 1; };
  const ent = spiderEntity(0, 0, 0, Math.PI / 2);
  ent.diveClicks = controllers.diveRequests || 0;
  step(controllers, ent, 4.4, { forward: 0.6 });
  step(controllers, ent, 1, { forward: 1 });
  assert.equal(ent.state, 'wall');
  // (down the wall a little, head first: he perches head up from any way he was crawling)
  step(controllers, ent, 0.5, { forward: 0, backward: 1 });
  assert.ok(Math.cos(ent.wall.angle) < 0, 'head first');
  step(controllers, ent, 0.1, { backward: 0 });
  // One click does nothing on a wall
  click();
  step(controllers, ent, 1);
  assert.equal(ent.wall.perched, false);
  // Two do: he stays where he is, turns round over the perch's own time and comes head up
  const P = spider.HERO_MOVES.wallPerch, y = ent.position.y;
  click();
  step(controllers, ent, 0.1);
  click();
  step(controllers, ent, 1 / 60);
  assert.equal(ent.wall.perched, true);
  assert.ok(ent.wall.perchTurn > 0 && ent.wall.perchTurn < 0.2, 'only starting to turn');
  step(controllers, ent, P.time + 0.6);
  assert.equal(ent.state, 'wall');
  assert.equal(ent.wall.perchTurn, 1, 'turned right round');
  assert.ok(Math.abs(ent.position.y - y) < 1e-6 && ent.velocity.length() < 1e-9, 'staying put');
  assert.ok(Math.abs(ent.wall.angle) < 0.1, `head up (${ent.wall.angle.toFixed(2)})`);
  assert.ok(ent.cameraPitch < -0.2, 'the camera looks down at the street with him');
  // A nudge of the stick isn't enough; pushed over, he turns back to the wall and crawls on
  step(controllers, ent, 0.3, { forward: 0.3 });
  assert.equal(ent.wall.perched, true);
  step(controllers, ent, P.time + 0.3, { forward: 1 });
  assert.equal(ent.wall.perched, false);
  assert.equal(ent.wall.perchTurn, 0);
  assert.ok(ent.position.y > y + 0.5, 'crawling on up');
  // Another double click perches him again, and a web button still kicks him off the wall
  step(controllers, ent, 0.1, { forward: 0 });
  controllers.diveRequests += 2;
  step(controllers, ent, 0.5);
  assert.equal(ent.wall.perched, true);
  step(controllers, ent, 1 / 60, { webRight: true });
  assert.equal(ent.state, 'air');
  controllers.keys.webRight = false;
  // (and he lands on the next wall crawling, not perched)
  spider.setHeroMoves({ wallPerch: { time: 0.5, tip: 0.2, out: 0.2, nonsense: 1 } });
  assert.equal(spider.HERO_MOVES.wallPerch.time, 0.5);
  assert.equal('nonsense' in spider.HERO_MOVES.wallPerch, false);
  spider.setHeroMoves({ wallPerch: { time: P.time, tip: 0.35, out: 0.16 } });
  // (the wall zip goes from its first pose to its second during the pull, and back to the crawl after that)
  const Z = spider.HERO_MOVES.wallZip;
  for (const key of ['speed', 'fade', 'into', 'kickAt', 'kickSpan', 'flowAt', 'flowSpan', 'backAt', 'tipStart', 'tipEnd', 'outStart', 'outEnd']) assert.ok(Number.isFinite(Z[key]), key);
  assert.ok(Math.max(Z.kickAt + Z.kickSpan / 2, Z.flowAt + Z.flowSpan / 2) <= Z.backAt + 1e-9, 'all in the second pose before he starts back to the crawl');
  assert.ok(Z.into < Math.min(Z.kickAt - Z.kickSpan / 2, Z.flowAt - Z.flowSpan / 2) * Z.speed / Z.fade, 'and all in the first before he starts to change');
  // (as in a zip through the air, the pull tips his whole figure: from the first pose's tip up off the wall and
  // hips out from it to the second's, and back to the crawl's none)
  const pulled = (through) => ({ state: 'wall', wall: { dash: Z.speed * (1 - through) } });
  const whole = Z.speed / Z.fade, first = (Z.into / whole + Math.min(Z.kickAt - Z.kickSpan / 2, Z.flowAt - Z.flowSpan / 2)) / 2;
  const second = (Math.max(Z.kickAt + Z.kickSpan / 2, Z.flowAt + Z.flowSpan / 2) + Z.backAt) / 2;
  for (const part of ['tip', 'out']) {
    assert.equal(spider.wallZipLift({ state: 'wall', wall: { dash: 0 } }, part), 0, `${part}: none, crawling`);
    assert.equal(spider.wallZipLift({ state: 'air', wall: { dash: 9 } }, part), 0, `${part}: none, off the wall`);
    assert.ok(Math.abs(spider.wallZipLift(pulled(first), part) - Z[`${part}Start`]) < 1e-6, `${part}: the first pose's, reaching`);
    assert.ok(Math.abs(spider.wallZipLift(pulled(second), part) - Z[`${part}End`]) < 1e-6, `${part}: the second's, hauled through`);
    assert.ok(Math.abs(spider.wallZipLift(pulled(0.999), part)) < 0.01, `${part}: none again as the pull ends`);
  }
  assert.ok(Z.tipEnd > Z.tipStart && Z.outEnd > Z.outStart, 'hauled through he is tucked up off the wall, further than reaching');
  for (const name of ['wallPerch', 'wallZip', 'wallZipPull']) {
    for (const joint of ['spine', 'neck', 'shL', 'shR', 'elL', 'elR', 'hipL', 'hipR', 'knL', 'knR', 'ftL', 'ftR']) {
      const a = spider.HERO_MOVES.poses[name][joint];
      assert.ok(Array.isArray(a) && a.length === 3 && a.every(Number.isFinite), `${name}.${joint}`);
    }
  }
});

test('a double click of the stick near a roof\'s edge perches him on it, looking down; the stick stands him up', () => {
  const roof = [{ minX: -20, maxX: 20, minZ: -20, maxZ: 2, minY: 0, maxY: 30 }];
  const controllers = world(roof);
  controllers.cameraYaw = 0;
  const click = () => { controllers.diveRequests = (controllers.diveRequests || 0) + 1; };
  const ent = spiderEntity(0, 30, -3, Math.PI); // 5 m from the edge, his back to it
  // (one click does nothing on his feet)
  click();
  step(controllers, ent, 1);
  assert.equal(ent.perch.on, false);
  assert.ok(Math.abs(ent.position.z + 3) < 1e-6);
  click();
  step(controllers, ent, 0.2);
  click();
  step(controllers, ent, 1.2);
  assert.equal(ent.state, 'ground');
  assert.equal(ent.perch.on, true);
  assert.ok(Math.abs(ent.position.z - 1.65) < 0.1 && ent.position.y === 30, `on the edge (z=${ent.position.z.toFixed(2)})`);
  assert.ok(Math.abs(angleDelta(ent.heading, 0)) < 0.05, 'facing out over it');
  assert.ok(ent.cameraPitch < -0.3, 'the camera looks down over it with him');
  assert.equal(ent.velocity.length(), 0);
  let nearest = 0;
  for (let i = 0; i < 36; i++) { step(controllers, ent, 1 / 60, { backward: 1 }); nearest = Math.max(nearest, ent.position.z); }
  assert.equal(ent.perch.on, false);
  assert.ok(nearest < 1.9 && ent.state === 'ground', `turning on the spot, not over the edge (z=${nearest.toFixed(2)})`);
  assert.ok(ent.position.z < 1.6, 'and walks off');
  controllers.keys.backward = 0;

  // Nowhere near an edge, nothing happens
  const street = world([]);
  const walker = spiderEntity(0, 0, 0, 0);
  street.diveRequests = 2;
  step(street, walker, 0.5);
  assert.equal(walker.perch.on || walker.perch.going, false);
  assert.equal(walker.position.length(), 0);
});

test('a long drop with little pace lands on a knee and a fist, held a moment; a short hop or a running landing does not', () => {
  const controllers = world([]);
  controllers.cameraYaw = 0;
  const drop = (height, forward) => {
    const ent = spiderEntity(0, height, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, forward);
    let i = 0;
    while (ent.state !== 'ground' && i++ < 600) spider.updateSpiderMan(controllers, ent, 1 / 60);
    return ent;
  };
  const hard = drop(12, 2);
  assert.ok(hard.landing >= 0, 'down on a knee');
  assert.equal(hard.brake.time, -1);
  step(controllers, hard, 0.6);
  assert.equal(hard.landing, -1, 'and up again');
  assert.equal(drop(2, 2).landing, -1);
  // (with pace he runs on; with a lot of it, his webs stop him)
  assert.equal(drop(12, 10).landing, -1);
  const fast = drop(12, 30);
  assert.equal(fast.landing, -1);
  assert.ok(fast.brake.time >= 0);
});

test('a zip is seen through for as long as the moves give it, with no spin, and a web or the ground cuts it short', () => {
  const Z = spider.HERO_MOVES.zip;
  const zipFrom = (height) => {
    const controllers = world(avenue(140)); // (towers well above him: something to web after)
    const ent = spiderEntity(0, height, 0);
    ent.state = 'air'; ent.velocity.set(0, 0, 15);
    step(controllers, ent, 3 / 60, { up: true });
    step(controllers, ent, 1 / 60, { up: false });
    return { controllers, ent };
  };
  // High up, left alone: its two poses play over Z.time, which outlasts the pull itself (0.35 s)
  const { controllers, ent } = zipFrom(60);
  assert.ok(ent.zip.anim >= 0, 'the zip has begun');
  assert.equal(ent.roll, undefined, 'no corkscrew');
  assert.equal(ent.flip, 1, 'and no somersault');
  let seen = 0;
  for (let i = 0; i < 120 && ent.zip.anim >= 0; i++) { spider.updateSpiderMan(controllers, ent, 1 / 60); seen += 1 / 60; }
  assert.ok(Math.abs(seen - Z.time) < 0.06, `seen for ${seen.toFixed(2)} s of ${Z.time}`);
  // A web thrown once the pull is over takes over at once
  const b = zipFrom(60);
  const long = Z.time; Z.time = 1.2; // (long enough to throw a web into)
  step(b.controllers, b.ent, 0.4, { up: false });
  assert.ok(b.ent.zip.anim >= 0 && b.ent.zip.time < 0, 'still seen zipping after the pull');
  step(b.controllers, b.ent, 0.3, { up: true }); // (held past a tap)
  assert.notEqual(b.ent.web.phase, 'none', 'a web is out');
  assert.equal(b.ent.zip.anim, -1, 'and the zip is over');
  Z.time = long;
  // The saved moves carry the zip's settings and a pose's lean from the hips
  const before = JSON.parse(JSON.stringify(spider.HERO_MOVES));
  spider.setHeroMoves({ zip: { time: 0.9, nonsense: 3 }, poses: { zipPull: { lean: [0.4, 0, 0] }, zip: { tail: [1, 1, 1] } } });
  assert.equal(spider.HERO_MOVES.zip.time, 0.9);
  assert.equal(spider.HERO_MOVES.zip.nonsense, undefined);
  assert.deepEqual([...spider.HERO_MOVES.poses.zipPull.lean], [0.4, 0, 0]);
  assert.equal(spider.HERO_MOVES.poses.zip.tail, undefined);
  for (const [name, pose] of Object.entries(spider.HERO_MOVES_DEFAULT.poses)) assert.equal(pose.lean.length, 3, `${name} has a lean (none, until it's given one)`);
  spider.setHeroMoves(before);
  assert.equal(spider.HERO_MOVES.zip.time, before.zip.time);
});

test('the arm he zips with bends as far as it is set to, halfway through the pull, and not at all set to none', () => {
  const Z = turning.HERO_MOVES.zip, P = turning.HERO_MOVES.poses, kept = Z.bend, deg = 180 / Math.PI;
  // (what the two poses would have it at by themselves, by how far he is from the one to the other)
  const arm = (bend, flow, time = 0.3, side = 1) => {
    Z.bend = bend;
    const t = { elL: { x: 0 }, elR: { x: 0 } }, own = side > 0 ? t.elL : t.elR;
    own.x = P.zip.elL[0] * (1 - flow) + P.zipPull.elL[0] * flow;
    turning.bendZipArm(t, side, flow, time);
    assert.equal((side > 0 ? t.elR : t.elL).x, 0, 'the other arm is left alone');
    return -own.x * deg;
  };
  const near = (a, b, why) => assert.ok(Math.abs(a - b) < 0.1, `${why}: ${a.toFixed(1)}, not ${b.toFixed(1)}`);
  for (const side of [1, -1]) {
    for (const bend of [30, 60, 110]) near(arm(bend / deg, 0.5, 0.3, side), bend, 'halfway');
    for (const flow of [0, 0.25, 0.5]) near(arm(0, flow, 0.3, side), 0, 'straight');
    near(arm(1.5, 0, 0.3, side), -P.zip.elL[0] * deg, 'reaching, as its pose has it');
    near(arm(0, 0, 0, side), -P.zip.elL[0] * deg, 'and so set straight, as he fires');
    near(arm(1.5, 1, 0.3, side), -P.zipPull.elL[0] * deg, 'hauled through, as its pose has it');
  }
  Z.bend = kept;
});

test('two zips are never from the same hand, whichever button is tapped and whatever is thrown in between', () => {
  const controllers = world(avenue(140));
  const ent = spiderEntity(0, 60, 0);
  ent.state = 'air'; ent.velocity.set(0, 0, 15);
  const sides = [];
  const tap = (key) => {
    step(controllers, ent, 3 / 60, { [key]: true });
    step(controllers, ent, 1 / 60, { [key]: false });
    assert.ok(ent.zip.time >= 0 && ent.zip.time < 0.1, `tap ${sides.length + 1} zipped`);
    sides.push(ent.zip.side);
    step(controllers, ent, 0.4);
  };
  // The left hand's button three times running
  tap('webLeft'); tap('webLeft'); tap('webLeft');
  assert.equal(sides[0], 1, 'the first is from the hand tapped (left is +1)');
  assert.deepEqual(sides, [1, -1, 1]);
  // A swing in between (which takes its own hand, and would have left the same one next), then a zip
  step(controllers, ent, 1.2, { up: true });
  assert.equal(ent.state, 'swing');
  step(controllers, ent, 0.3, { up: false });
  ent.nextSide = sides[2]; // (whatever the swing left as next: say, the hand that zipped last)
  tap('up');
  assert.equal(sides[3], -sides[2], 'the other hand from the zip before it');
});

test('a swing that would take him into the street has him zip up its web, by one pull, while it comes in', () => {
  const C = spider.HERO_MOVES.surge;
  // Held swings down an avenue: from the street (the first arcs would scrape it, so their webs are taken in), and
  // from well up among tall towers (nothing under those arcs)
  const ride = (height, from, seconds) => {
    const controllers = world(avenue(height));
    const ent = spiderEntity(-6, from, 0, 0);
    if (from) { ent.state = 'air'; ent.velocity.set(0, 0, 16); }
    controllers.keys.up = true;
    const swings = [];
    let last = 'none', off = 0, now = null;
    ent.onWebPull = () => now.heard++;
    for (let i = 0; i < 60 * seconds; i++) {
      const web = ent.web;
      if (controllers.keys.up && web.phase === 'attached' && web.passedBottom && web.rising && ent.velocity.y < 2) { controllers.keys.up = false; off = 0; }
      else if (!controllers.keys.up && (off += 1 / 60) > 0.15) controllers.keys.up = true;
      const length = web.length, u = web.surge;
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      if (web.phase === 'attached' && last !== 'attached') swings.push(now = { need: 0, zips: 0, share: 0, low: Infinity, shareAtEnd: 0, heard: 0, pulls: [] });
      if (web.phase === 'attached') {
        now.need = Math.max(now.need, web.length - web.targetLength);
        if (web.surge >= 0 && !(u >= 0 && last === 'attached')) { now.zips++; now.pulls.push([]); }
        now.share = Math.max(now.share, web.surgeShare);
        now.low = Math.min(now.low, ent.position.y);
        now.shareAtEnd = web.surgeShare;
        now.on = web.surge >= 0;
        assert.ok(web.surgeShare >= 0 && web.surgeShare <= 1);
        if (last === 'attached' && u >= 0) now.pulls.at(-1).push([u, (length - web.length) * 60]);
      }
      last = web.phase;
    }
    return swings;
  };
  const low = ride(60, 0, 12);
  const zipped = low.filter((s) => s.zips > 0);
  assert.ok(zipped.length >= 1, 'zips up the web of a swing thrown from the street');
  for (const s of low) {
    if (s.need >= C.minHaul + 0.05) assert.ok(s.zips > 0, `a web that had ${s.need.toFixed(1)} m to come in is zipped up`);
    if (s.need < C.minHaul - 0.05) assert.equal(s.zips, 0, `one with only ${s.need.toFixed(1)} m to come in is not`);
  }
  for (const s of zipped) {
    assert.equal(s.share, 1, 'all of him is in it');
    assert.ok(s.zips <= 3, `not many on the same web (${s.zips}): that would be climbing it`);
    assert.ok(s.heard >= s.zips - 1 && s.heard <= s.zips, 'each pull is heard');
    for (const pull of s.pulls) {
      // It comes in by bursts: fast as he yanks on it, and hardly at all as he catches it again
      const fast = Math.max(...pull.map(([, rate]) => rate)), then = pull.filter(([u]) => u > 0.93).map(([, rate]) => rate);
      assert.ok(fast > 9, `a pull brings it in at ${fast.toFixed(1)} m/s`);
      // (he flies: the web's still running in well after his fist is at his hip, which it was at swapAt)
      const flying = pull.filter(([u]) => u > C.swapAt + 0.05 && u < 0.75).map(([, rate]) => rate);
      assert.ok(Math.min(...flying) > fast * 0.4, `and he flies on up it (${Math.min(...flying).toFixed(1)} m/s at the least)`);
      assert.ok(Math.max(0, ...then) < fast * 0.15, `then it rests (${Math.max(0, ...then).toFixed(1)} m/s)`);
      const got = pull.reduce((sum, [, rate]) => sum + rate / 60, 0);
      assert.ok(got > C.least * 0.9, `a pull is worth ${got.toFixed(1)} m`);
    }
    assert.equal(s.on, false, 'he is done before he lets go');
    assert.equal(s.shareAtEnd, 0, 'and he is back to riding the swing by then');
    assert.ok(s.low > 1, `still clear of the street (${s.low.toFixed(1)} m)`);
  }
  const high = ride(140, 90, 12);
  assert.ok(high.length >= 3, `${high.length} swings up high`);
  for (const s of high) if (s.need < C.minHaul - 0.05) assert.equal(s.zips, 0, 'none where the arc is clear');
  assert.ok(high.some((s) => s.zips === 0), 'most swings are just swings');
  // It's the moves' own: poses with every joint, and settings a save can change
  for (const name of spider.SURGE_POSES) {
    for (const joint of spider.HERO_JOINTS) assert.equal(spider.HERO_MOVES.poses[name][joint].length, 3, `${name}.${joint}`);
  }
  const before = JSON.parse(JSON.stringify(spider.HERO_MOVES));
  // (a save from when he climbed it hand over hand has poses and settings there aren't any more: they're passed over)
  spider.setHeroMoves({ climb: { pace: 5 }, surge: { beat: 0.7, minHaul: 99, nonsense: 1 }, poses: { swingClimbPull: { knL: [1, 0, 0] }, swingSurgeShoot: { elL: [-2.2, 0, 0] } } });
  assert.equal(spider.HERO_MOVES.surge.beat, 0.7);
  assert.deepEqual([...spider.HERO_MOVES.poses.swingSurgeShoot.elL], [-2.2, 0, 0]);
  assert.equal(spider.HERO_MOVES.surge.nonsense, undefined);
  spider.setHeroMoves({ surge: { beat: 0.52, haulAt: 1.24 } });
  assert.equal(spider.HERO_MOVES.surge.beat, 0.7, 'nor are the timings of the zip he did with two pulls');
  assert.equal(spider.HERO_MOVES.poses.swingClimbPull, undefined);
  assert.equal(spider.HERO_MOVES.climb, undefined);
  assert.ok(ride(60, 0, 6).every((s) => s.zips === 0), 'never, with the least haul worth it set out of reach');
  spider.setHeroMoves(before);
  assert.equal(spider.HERO_MOVES.surge.beat, before.surge.beat);
});

test('he zips up a web with the hand that has it, and rides on by the one that caught it further up', () => {
  let zipped = 0;
  for (const height of [45, 60, 90, 140]) {
    const controllers = world(avenue(height));
    const ent = spiderEntity(-6, 0, 0, 0), web = ent.web;
    controllers.keys.up = true;
    let off = 0, both = 0, frames = 0;
    for (let i = 0; i < 60 * 12; i++) {
      if (controllers.keys.up && web.phase === 'attached' && web.passedBottom && web.surge < 0 && ent.velocity.y < 2) { controllers.keys.up = false; off = 0; }
      else if (!controllers.keys.up && (off += 1 / 60) > 0.15) controllers.keys.up = true;
      const was = web.surge, phase = web.phase, own = web.side, held = { ...spider.surgeAt(web) };
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      if (web.phase !== 'attached' || phase !== 'attached') continue;
      const at = spider.surgeAt(web);
      if (web.surge >= 0) {
        assert.equal(web.side, own, 'it is one hand that pulls');
        assert.equal(at.side, own);
        assert.ok(Math.max(at.grip, at.caught) > 0.5, 'always one of them on it');
        frames++;
        if (Math.min(at.grip, at.caught) > 0.5) both++;
      } else if (was >= 0) {
        zipped++;
        assert.ok(held.caught > 0.9 && held.grip < 0.1, 'by the end the other hand has it');
        assert.equal(web.side, -own, 'so it is that one he rides it by');
        assert.equal(ent.nextSide, own, 'and the next web is from the one that is free');
      }
      if (web.surgeShare > 0) assert.notEqual(web.style, 'layout', 'and never a ride by both hands');
    }
    assert.ok(both < Math.max(1, frames * 0.12), `both hands on it only as it changes hands (${both} of ${frames} frames)`);
  }
  assert.ok(zipped >= 6, `${zipped} times`);
});

// The same module over quaternions that really turn
const ARM_RIG = { CHEST: 0, UPPER_ARM_L: 1, FOREARM_L: 2, UPPER_ARM_R: 3, FOREARM_R: 4 };
const turning = (() => {
  class V extends Vector3 {
    angleTo(v) { return Math.acos(Math.max(-1, Math.min(1, this.dot(v) / (this.length() * v.length())))); }
    divideScalar(s) { return this.multiplyScalar(1 / s); }
    applyQuaternion(q) {
      const { x, y, z } = this, tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
      return this.set(x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx);
    }
  }
  class Q {
    constructor(x = 0, y = 0, z = 0, w = 1) { this.set(x, y, z, w); }
    set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
    copy(q) { return this.set(q.x, q.y, q.z, q.w); }
    invert() { return this.set(-this.x, -this.y, -this.z, this.w); }
    angleTo(q) { return 2 * Math.acos(Math.min(1, Math.abs(this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w))); }
    normalize() { const n = Math.hypot(this.x, this.y, this.z, this.w); return this.set(this.x / n, this.y / n, this.z / n, this.w / n); }
    multiply(b) { const a = new Q().copy(this); return this.copy(b).premultiply(a); }
    slerp(q, u) { const by = new Q().copy(this).invert().premultiply(q); if (by.w < 0) by.set(-by.x, -by.y, -by.z, -by.w); const t = 2 * Math.acos(Math.min(1, by.w)), n = Math.hypot(by.x, by.y, by.z) || 1; return this.premultiply(new Q().setFromAxisAngle({ x: by.x / n, y: by.y / n, z: by.z / n }, t * u)); }
    setFromUnitVectors(a, b) { const w = 1 + a.dot(b); return w > 1e-6 ? this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x, w).normalize() : this.set(-a.y, a.x, 0, 0).normalize(); }
    setFromAxisAngle(a, t) { const s = Math.sin(t / 2); return this.set(a.x * s, a.y * s, a.z * s, Math.cos(t / 2)); }
    premultiply(a) { const b = { x: this.x, y: this.y, z: this.z, w: this.w }; return this.set(a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w, a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z); }
  }
  const module = loadModule(spiderSource, {
    globals: { Math },
    imports: { 'three/webgpu': { Vector3: V, Quaternion: Q, Matrix4: Rotation }, './city-config.js': { ISLAND_BOUNDS, streetZ: () => 0 }, './pedestrians.js': { PERSON_BONES: ARM_RIG }, './hero-stride.js': stride, './hero-idle.js': idle, './hero-edge.js': edge, './joint-limits.js': limits, './web-line.js': {}, './web-style.js': webStyle, './loose-web.js': LOOSE, './hero-body.js': { HAND_NAMES: [], handShare: () => [], heroGeometry: () => {}, heroJoints: () => {}, heroSkeleton: () => {}, writeHeroBones: () => {} } }
  });
  // (a joint's angles as the turn they are, and how far one is from another, in degrees)
  const turnOf = ([x, y, z]) => new Q().setFromAxisAngle({ x: 0, y: 0, z: 1 }, z).premultiply(new Q().setFromAxisAngle({ x: 0, y: 1, z: 0 }, y)).premultiply(new Q().setFromAxisAngle({ x: 1, y: 0, z: 0 }, x));
  const apart = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w))) * 180 / Math.PI;
  return { ...module, V, Q, turnOf, apart };
})();
test('zipping up his web is one move: he hangs, his knees come up, his legs shoot out as he pulls, and he flies', () => {
  const C = turning.HERO_MOVES.surge, P = turning.HERO_MOVES.poses, names = turning.SURGE_POSES;
  const at = (surge, side = 1) => { const t = Object.fromEntries(turning.HERO_JOINTS.concat('lean').map((joint) => [joint, { x: 0, y: 0, z: 0 }])); turning.surgePose(t, { side, surge }); return t; };
  const shoulder = (joint) => joint === 'shL' || joint === 'shR', turnIn = (t, joint) => turning.turnOf([t[joint].x, t[joint].y, t[joint].z]);
  const same = (t, name, why) => { for (const joint of turning.HERO_JOINTS) if (shoulder(joint)) assert.ok(turning.apart(turnIn(t, joint), turning.turnOf(P[name][joint])) < 0.01, `${why}: ${joint}`); else ['x', 'y', 'z'].forEach((c, i) => assert.ok(Math.abs(t[joint][c] - P[name][joint][i]) < 1e-6, `${why}: ${joint}.${c}`)); };
  // In each of its poses when it's meant to be, in their order
  const when = [...turning.surgeWhen()];
  assert.equal(when.length, names.length);
  names.forEach((name, i) => { if (i < names.length - 1) same(at(when[i]), name, name); });
  for (let i = 1; i < when.length; i++) assert.ok(when[i] > when[i - 1]);
  same(at(-1), names.at(-1), 'and in the last of them till he is back to riding the swing');
  // It never jumps within it
  let last = at(0);
  for (let u = 0.005; u < 1; u += 0.005) {
    const now = at(u);
    for (const joint of turning.HERO_JOINTS) if (shoulder(joint)) assert.ok(turning.apart(turnIn(now, joint), turnIn(last, joint)) < 17, `${joint} at ${u.toFixed(3)}`); else for (const c of ['x', 'y', 'z']) assert.ok(Math.abs(now[joint][c] - last[joint][c]) < 0.3, `${joint}.${c} at ${u.toFixed(3)}`);
    last = now;
  }
  // A kick with the pull: knees folded up under him with one leg ahead, then both snapped out straight with the other ahead
  const a = P[names[1]], b = P[names[2]], ahead = (p) => p.hipR[0] - p.hipL[0]; // (+: his left)
  for (const kn of ['knL', 'knR']) assert.ok(a[kn][0] > 1.7 && b[kn][0] < 0.5, `${kn} folded, then out`);
  assert.ok(ahead(a) * ahead(b) < 0, 'his legs change places');
  // His arms go from one pose to the next the short way, however their angles are written: no swinging out and back on the way
  for (const joint of ['shL', 'shR']) for (let i = 1; i < when.length - 1; i++) {
    let gone = 0, before = turnIn(at(when[i - 1]), joint);
    for (let k = 1; k <= 40; k++) { const now = turnIn(at(when[i - 1] + (when[i] - when[i - 1]) * k / 40), joint); gone += turning.apart(now, before); before = now; }
    const straight = turning.apart(turning.turnOf(P[names[i - 1]][joint]), turning.turnOf(P[names[i]][joint]));
    assert.ok(gone < straight * 1.2 + 4, `${joint}, ${names[i - 1]} to ${names[i]}: ${gone.toFixed(0)} degrees, ${straight.toFixed(0)} straight there`);
  }
  // From his right hand it's the same, the other way round
  const left = at(0.3), right = at(0.3, -1);
  assert.ok(Math.abs(left.shL.x - right.shR.x) < 1e-9 && Math.abs(left.shL.z + right.shR.z) < 1e-9 && Math.abs(left.hipR.x - right.hipL.x) < 1e-9 && Math.abs(left.spine.y + right.spine.y) < 1e-9);
  // The fist is at his hip before the other hand has the web
  const hip = { ...turning.surgeAt({ side: 1, surge: C.swapAt }) };
  assert.ok(hip.side === 1 && hip.pull > 0.99 && hip.caught < 0.01);
  // (settings that make no sense together are put in order, not followed)
  const kept = { ...C };
  Object.assign(C, { kneesAt: 1.5, shootAt: 0.1, againAt: 0.2 });
  const odd = [...turning.surgeWhen()];
  for (let i = 1; i < odd.length; i++) assert.ok(odd[i] > odd[i - 1] && odd[i] <= 1);
  Object.assign(C, kept);
});

test('pulling at once, near the street, his knees still come up: his legs are behind his arms in it, and catch up', () => {
  const C = turning.HERO_MOVES.surge, legs = ['hipL', 'knL', 'hipR', 'knR', 'lean'];
  const at = (surge, surgeLate) => { const t = Object.fromEntries(turning.HERO_JOINTS.concat('lean').map((joint) => [joint, { x: 0, y: 0, z: 0 }])); turning.surgePose(t, { side: 1, surge, surgeLate }); return t; };
  // (by the time all of him is in it, `ease` after it began)
  const late = turning.SURGE_LATE, u = C.kneesAt + C.ease / C.beat, tuck = at(C.kneesAt, 0), hurried = at(u, late), level = at(u, 0);
  for (const hip of ['hipL', 'hipR']) assert.ok(Math.abs(hurried[hip].x - tuck[hip].x) < 0.35, `${hip} is still up in the tuck (${hurried[hip].x.toFixed(2)}, of ${tuck[hip].x.toFixed(2)})`);
  for (const joint of ['shL', 'elL', 'shR', 'elR', 'spine']) assert.deepEqual({ ...hurried[joint] }, { ...level[joint] }, `${joint}: his arms pull as early as ever`);
  // (the poses are quick ones: what's kept to is their own pace)
  const fastest = (joint, lag) => { let most = 0; for (let k = C.kneesAt; k <= 1; k += 1 / 60 / C.beat) most = Math.max(most, Math.abs(at(k + 1 / 60 / C.beat, lag)[joint].x - at(k, lag)[joint].x)); return most; };
  for (const joint of legs) assert.ok(fastest(joint, late) < fastest(joint, 0) * 1.7 + 0.02, `${joint} catches up without a jump (${fastest(joint, late).toFixed(2)} a frame, ${fastest(joint, 0).toFixed(2)} unhurried)`);
  for (const joint of legs) assert.deepEqual({ ...at(0.8, late)[joint] }, { ...at(0.8, 0)[joint] }, `${joint} has caught up`);
});

test('zipping up a web that has not pulled tight yet, nothing of his flying pose is left in him', () => {
  const on = (surgeShare, phase = 'attached', tight = -1) => turning.stillFlying({ body: { idle: 0, tight }, web: { phase, surgeShare } });
  assert.ok(on(0) > 0.5, 'riding it he is still flying till it is tight');
  assert.equal(on(1), 0, 'zipping up it he is all in the zip: its turn and its tuck are as they were set');
  assert.ok(on(0.5) < on(0.2) && on(0.2) < on(0), 'and goes into it smoothly');
  assert.ok(on(1, 'shooting') > 0.5, 'not before the web has caught');
  assert.equal(on(0, 'attached', 0.1), 0);
});

test('his whole body stays turned the way it was as his hands change at the end of a zip', () => {
  const at = (web) => { const t = Object.fromEntries(turning.HERO_JOINTS.concat('lean').map((joint) => [joint, { x: 0, y: 0, z: 0 }])); turning.surgePose(t, web); return t; };
  const P = turning.HERO_MOVES.poses, ride = P.swingSurgeRide, again = P.swingSurgeAgain, kept = [ride.lean, again.lean];
  ride.lean = [0.1, -0.4, 0]; again.lean = [0, -0.5, 0];
  for (const hand of [1, -1]) {
    const last = at({ side: hand, surge: 0.99 }), on = at({ side: -hand, surge: -1, surgeFrom: hand });
    assert.ok(Math.abs(on.lean.y - last.lean.y) < 0.15, `turned ${last.lean.y.toFixed(2)}, and then ${on.lean.y.toFixed(2)}`);
    assert.equal(on[hand > 0 ? 'elR' : 'elL'].x, ride.elL[0], 'the arm he rides by is the other one');
  }
  assert.equal(at({ side: 1, surge: -1 }).lean.y, -0.4, 'held in the editor it is as written');
  [ride.lean, again.lean] = kept;
});

test('zipping up his web his arm pulls down across him, his chest turning and bending after it', () => {
  const C = turning.HERO_MOVES.surge;
  const at = (surge, web = 1) => { const t = Object.fromEntries(turning.HERO_JOINTS.concat('lean').map((joint) => [joint, { x: 0, y: 0, z: 0 }])); turning.surgePose(t, { side: web, surge }); return t; };
  // How far out to his left of the middle of his hips a hand is (m): bent at the elbow, turned at the shoulder, and that by his back
  const turned = ([x, y, z], e) => { // (tilt, then turn, then nod)
    [x, y] = [x * Math.cos(e.z) - y * Math.sin(e.z), x * Math.sin(e.z) + y * Math.cos(e.z)];
    [x, z] = [x * Math.cos(e.y) + z * Math.sin(e.y), z * Math.cos(e.y) - x * Math.sin(e.y)];
    return [x, y * Math.cos(e.x) - z * Math.sin(e.x), y * Math.sin(e.x) + z * Math.cos(e.x)];
  };
  const hand = (t, left) => {
    let [x, y, z] = turned([0, -0.3, 0], t[left ? 'elL' : 'elR']);
    [x, y, z] = turned([x, y - 0.27, z], t[left ? 'shL' : 'shR']);
    return turned([x + (left ? 0.19 : -0.19), y + 0.45, z], t.spine)[0];
  };
  for (const web of [1, -1]) {
    const left = web > 0, a = at(C.kneesAt, web), b = at(C.swapAt, web), why = `web on his ${left ? 'left' : 'right'}`;
    assert.ok(hand(a, left) * web > -0.1, `${why}: it has the web over his head or on its own side (${hand(a, left).toFixed(2)})`);
    assert.ok(hand(b, left) * web < -0.1, `${why}: and comes down on the other (${hand(b, left).toFixed(2)})`);
    // (+: his front to his left)
    assert.equal(Math.sign(b.spine.y), -web, `${why}: his chest turns to that side`);
    assert.ok(Math.abs(b.spine.y) > 0.25 && Math.abs(b.spine.y) < 0.7, `${why}: a little (${b.spine.y})`);
    assert.ok(b.spine.x > a.spine.x + 0.15 && b.spine.x < 0.6, `${why}: and bends over it a little (${b.spine.x})`);
    assert.ok(Math.abs(b.spine.y + b.neck.y) < 0.65, `${why}: his eyes not turned far from ahead`);
  }
});

test('zipping up his web it is his arm that lifts him: it comes in as his fist comes down, never before', () => {
  const C = spider.HERO_MOVES.surge, kept = { ...C };
  const check = (why) => {
    const [, straight, folded, down] = spider.surgeWhen();
    assert.equal(spider.surgeIn(0), 0, why);
    assert.equal(spider.surgeIn(straight), 0, `${why}: none while he hangs from a straight arm`);
    assert.ok(spider.surgeIn(folded) < 0.25, `${why}: little before that arm has folded (${spider.surgeIn(folded).toFixed(2)})`);
    assert.ok(spider.surgeIn(down) > 0.15 && spider.surgeIn(down) < 0.5, `${why}: he's thrown by the time his fist is at his hip, and flies the rest (${spider.surgeIn(down).toFixed(2)})`);
    assert.equal(spider.surgeIn(1), 1, why);
    let last = 0;
    for (let u = 0; u <= 1.0001; u += 0.01) {
      const now = spider.surgeIn(Math.min(1, u));
      assert.ok(now >= last - 1e-9 && now - last < 0.06, `${why}: it only comes in, and never all at once (at ${u.toFixed(2)})`);
      last = now;
    }
  };
  check('as it is');
  // It goes by when his poses are, so moving those in the editor moves the lift with them
  const before = spider.surgeIn(0.4);
  Object.assign(C, { kneesAt: 0.25, shootAt: 0.38, swapAt: 0.55 });
  check('with the pull later');
  assert.ok(spider.surgeIn(0.4) < before - 0.1, 'a later pull lifts him later');
  Object.assign(C, kept);
});

test('every pose the game asks for by name is there', () => {
  const names = new Set([...spiderSource.matchAll(/Pose(?:Parts)?\(\w+, P\.(\w+)/g)].map((m) => m[1]));
  assert.ok(names.size > 20, `${names.size} of them`);
  for (const name of names) assert.ok(spider.HERO_MOVES.poses[name], `poses.${name}`);
});

test('both hands go on the web only when it is thrown close to overhead', () => {
  // (thrown over and over from the same spot: how far to the side its web goes depends on how far out he is)
  const thrown = { steep: { both: 0, all: 0 }, slanted: { both: 0, all: 0 } };
  for (const [x, y] of [[0, 20], [-6, 40], [0, 50], [8, 30], [-11, 20], [11, 25]]) {
    const controllers = world(avenue());
    const ent = spiderEntity(x, y, 0, 0);
    for (let n = 0; n < 25; n++) {
      ent.position.set(x, y, 100);
      ent.state = 'air';
      ent.velocity.set(0, 0, 15);
      ent.web.phase = 'none';
      ent.webCooldown = ent.webRetry = 0;
      ent.webHeld = false;
      controllers.keys.up = true;
      for (let i = 0; ent.web.phase === 'none' && i < 120; i++) spider.updateSpiderMan(controllers, ent, 1 / 60);
      const tilt = Math.atan2(Math.abs(ent.web.anchor.x - ent.position.x), ent.web.anchor.y - ent.position.y);
      const kind = tilt < 0.3 ? thrown.steep : tilt > 0.5 ? thrown.slanted : null;
      if (kind) { kind.all++; if (ent.web.style === 'layout') kind.both++; }
      controllers.keys.up = false;
      spider.updateSpiderMan(controllers, ent, 1 / 60);
    }
  }
  assert.ok(thrown.slanted.all > 20, `${thrown.slanted.all} webs out to the side`);
  assert.equal(thrown.slanted.both, 0, 'none of them ridden with both hands');
  assert.ok(thrown.steep.all > 20, `${thrown.steep.all} close to overhead`);
  assert.ok(thrown.steep.both > 0, 'and some of those are');
});

// The tricks he does swinging down the avenue, letting go of each web once he's rising and throwing the next `gap`
// seconds later (`steer`: the stick held over to that side from partway down): which, its side, how fast the
// swing was turning, and off which web
function tricksDown(gap, { count = 12, steer = null, height = 40, chance = 0.1 } = {}) {
  const controllers = world(avenue(height * 1.5));
  controllers.cameraYaw = 0;
  const ent = spiderEntity(0, height, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 25);
  const tricks = [], random = Math.random;
  let was = 1, off = 0, seed = 7, flights = 0, before = 'none';
  Math.random = () => (chance === null ? (seed = (seed * 16807) % 2147483647) / 2147483647 : chance);
  try {
    for (let i = 0; i < 60 * 60 && tricks.length < count; i++) {
      const web = ent.web;
      if (ent.position.z > 1700) { ent.position.z -= 1600; web.phase = 'none'; ent.state = 'air'; }
      if (controllers.keys.up && web.phase === 'attached' && web.passedBottom && web.rising) { controllers.keys.up = false; off = 0; }
      else if (!controllers.keys.up && (off += 1 / 60) > gap) {
        controllers.keys.up = true;
        if (height > 60) ent.position.y = height; // (kept high up, so there's always the time for a big one)
      }
      if (steer) controllers.keys[steer] = ent.state === 'swing' && web.arc > -0.4;
      const turning = ent.swingTurn;
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      if (before === 'attached' && web.phase === 'none') flights++;
      before = web.phase;
      if (ent.flip < was && ent.flip < 0.1) tricks.push({ trick: ent.trick, side: ent.trickSide, turning, flight: flights });
      was = ent.flip;
    }
  } finally { Math.random = random; }
  return tricks;
}

test('one web straight after another, he fits in a quick trick; left to himself between them, a big one, a different one each time', () => {
  const quick = tricksDown(0.25);
  assert.ok(quick.length >= 6, `${quick.length} tricks`);
  assert.ok(quick.every(({ trick }) => !spider.TRICKS[trick].big), quick.map((t) => t.trick).join());
  const big = tricksDown(1, { chance: null, height: 110, count: 14 }).map((t) => t.trick).filter((trick) => spider.TRICKS[trick].big);
  assert.ok(big.length >= 4, `${big.length} big ones`);
  assert.ok(new Set(big).size >= 2, big.join());
  for (let k = 1; k < big.length; k++) assert.notEqual(big[k], big[k - 1]);
});

test('after a trick he goes without for a flight or two, longer before the same one again', () => {
  for (const [gap, height] of [[0.25, 40], [1, 110]]) {
    const done = tricksDown(gap, { chance: null, height, count: 8 });
    assert.ok(done.length >= 4, `${done.length} tricks`);
    for (let k = 1; k < done.length; k++) {
      const plain = done[k].flight - done[k - 1].flight - 1;
      assert.ok(plain >= (done[k - 1].trick === done[k].trick && done[k - 2]?.trick === done[k].trick ? 2 : 1), `${plain} plain ones before trick ${k}`);
    }
  }
});

test('caught with nothing to hold on to, he rolls his arms forwards, each doing what the other did half a turn before', () => {
  const at = (ent) => {
    const out = Object.fromEntries(spider.HERO_JOINTS.map((name) => [name, { x: 0, y: 0, z: 0 }]));
    spider.flailPose(out, { trickSide: 1, trickTime: spider.TRICKS.flail.time, ...ent });
    return out;
  };
  // Which way an arm hangs with its shoulder turned (his left, up, ahead), from its angles however they're put
  const arm = ({ x, y, z }) => {
    const v = [Math.sin(z), -Math.cos(z)], u = [v[0] * Math.cos(y), v[1], -v[0] * Math.sin(y)];
    return [u[0], u[1] * Math.cos(x) - u[2] * Math.sin(x), u[1] * Math.sin(x) + u[2] * Math.cos(x)];
  };
  const angle = (a, b) => Math.acos(Math.min(1, a.reduce((sum, v, i) => sum + v * b[i], 0)));
  const names = spider.FLAIL_POSES, P = spider.HERO_MOVES.poses;
  // (the editor's five are the poses themselves)
  assert.equal(names.length, 5);
  assert.equal(spider.TRICKS.flail.pose.at(-1)[1], 'trickFlailOut');
  spider.FLAIL_SHOWN.forEach((flip, k) => {
    const pose = P[names[k]], out = at({ flip, trickSeed: null });
    assert.ok(flip > 0.22 && flip < 0.78, 'while he is rolling them');
    for (const name of ['shL', 'shR']) {
      const [x, y, z] = pose[name];
      assert.ok(angle(arm(out[name]), arm({ x, y, z })) < 0.01, `${name} in pose ${k}`);
    }
    for (const name of ['lean', 'hipL', 'hipR', 'elL', 'spine']) assert.ok(Math.abs(out[name].x - pose[name][0]) < 1e-6, name);
  });
  for (const trickSeed of [0.12, 0.45, 0.83]) {
    // (longer than he ever does it, to have whole turns of it)
    const outs = [];
    for (let flip = 0; flip < 3; flip += 0.01) outs.push(at({ flip, trickSeed }));
    const ways = { shL: outs.map((out) => arm(out.shL)), shR: outs.map((out) => arm(out.shR)) };
    for (const name of ['shL', 'shR']) {
      const arms = ways[name], flip = ([x, y, z]) => [-x, y, z];
      for (let i = 1; i < arms.length; i++) assert.ok(angle(arms[i], arms[i - 1]) < 0.2, `${name} never jumps`);
      for (const pose of names) {
        const [[x, y, z], [x2, y2, z2]] = [P[pose][name], P[pose][name === 'shL' ? 'shR' : 'shL']];
        for (const to of [arm({ x, y, z }), flip(arm({ x: x2, y: y2, z: z2 }))]) assert.ok(Math.min(...arms.map((a) => angle(a, to))) < 0.15, `${name} comes by ${pose} and the other arm's`);
      }
      // forwards: up behind him, down in front
      const ahead = (rising) => { const zs = arms.slice(1).map((a, i) => [a[1] - arms[i][1], a[2]]).filter(([dy]) => (rising ? dy > 0.02 : dy < -0.02)).map(([, z]) => z); return zs.reduce((sum, z) => sum + z, 0) / zs.length; };
      assert.ok(ahead(false) > ahead(true) + 0.3, `${name} rolls forwards`);
    }
    // (the rest of him stays about where the poses have it)
    for (const name of ['lean', 'hipL', 'hipR', 'knL', 'knR']) {
      const xs = outs.map((out) => out[name].x), set = names.map((pose) => P[pose][name][0]);
      const slack = 0.02 + 0.3 * (Math.max(...set) - Math.min(...set));
      assert.ok(Math.max(...xs) < Math.max(...set) + slack && Math.min(...xs) > Math.min(...set) - slack, `${name} stays`);
    }
  }
});

test('every joint of the arm-rolling poses is his to set, the lean from the hips and the turn of his whole body too', () => {
  const poses = spider.FLAIL_POSES.map((name) => spider.HERO_MOVES.poses[name]);
  const shown = () => {
    const out = Object.fromEntries(spider.HERO_JOINTS.map((name) => [name, { x: 0, y: 0, z: 0 }]));
    spider.flailPose(out, { trickSeed: null, trickSide: 1, flip: 0.5, trickTime: spider.TRICKS.flail.time });
    return out;
  };
  for (const joint of spider.HERO_JOINTS) {
    const before = shown(), kept = poses.map((pose) => pose[joint]);
    poses.forEach((pose, k) => { pose[joint] = kept[k].map((v) => v + 0.3); });
    const after = shown();
    poses.forEach((pose, k) => { pose[joint] = kept[k]; });
    if (joint.startsWith('sh')) { assert.ok(['x', 'y', 'z'].some((axis) => Math.abs(after[joint][axis] - before[joint][axis]) > 0.1), joint); continue; }
    for (const axis of ['y', 'z']) assert.ok(Math.abs(after[joint][axis] - before[joint][axis] - 0.3) < 1e-6, `${joint} ${axis}`);
    if (!/^(el|kn)/.test(joint)) assert.ok(Math.abs(after[joint].x - before[joint].x - 0.3) < 1e-6, `${joint} x`);
  }
});

test('the spin kick only comes off a swing that was turning, and goes on round the same way', () => {
  assert.ok(tricksDown(0.25).every(({ trick }) => trick !== 'kick'), 'none going straight');
  const ways = { left: 0, right: 0 };
  for (const steer of ['left', 'right']) {
    // (steered into the houses sooner or later, he gets a few goes at it)
    for (const { trick, side, turning } of [40, 44, 48, 52, 56].flatMap((height) => tricksDown(0.25, { steer, height, count: 2 }))) {
      if (trick !== 'kick') continue;
      const [, end] = spider.TRICKS.kick.turn.find(([axis]) => axis === 'y').at(-1);
      assert.equal(Math.sign(end * side), Math.sign(turning), `steered ${steer}`);
      ways[steer]++;
    }
  }
  assert.ok(ways.left > 0 && ways.right > 0, JSON.stringify(ways));
});

test('every trick off a web starts in the same shape and turning the way the swing left him; those off his feet go forwards', () => {
  for (const [name, { pose, turn, upright, carries }] of Object.entries(spider.TRICKS)) {
    assert.equal(pose[0][1], 'from', `${name} begins from however he was`);
    for (const [, shape] of pose) assert.ok(shape === 'from' || shape === 'flail' || spider.HERO_MOVES.poses[shape], `${name}: ${shape}`);
    for (const [, ...points] of turn) assert.equal(Math.abs(points.at(-1)[1] % 360), 0, `${name} ends the right way up`);
    const over = turn.find(([axis]) => axis === 'x').at(-1)[1];
    if (over < 0) assert.ok(pose[1][1] === 'trickOff' && carries, name);
    if (over > 0) assert.ok(pose[1][1] === 'trickReach' && upright, name);
  }
  assert.equal(spider.TRICKS.tuck.turn[0].at(-1)[1], -360, 'a single back tuck');
});

test('head down in a leap of faith he zips himself out of it, and that zip is not one of his three', () => {
  const controllers = world(avenue());
  const ent = spiderEntity(0, 60, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 5, 30);
  step(controllers, ent, 1 / 60);
  ent.flip = 0; ent.trick = 'leap'; ent.trickSide = 1; ent.trickTime = spider.TRICKS.leap.time;
  let at = -1, before = 0;
  for (let i = 0; i < 100 && at < 0; i++) {
    before = ent.flip;
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    if (ent.zip.anim >= 0) at = before;
  }
  assert.ok(Math.abs(at - spider.TRICKS.leap.zip) < 0.03, `zipped at ${at}`);
  assert.equal(ent.zip.chain, 0);
});

test('running off a roof with a long way down he goes into the twist; off a low one he does not', () => {
  const off = (height) => {
    const controllers = world([{ minX: -10, maxX: 10, minZ: -30, maxZ: 10, minY: 0, maxY: height }]);
    const ent = spiderEntity(0, height, -20, 0);
    ent.running = true;
    controllers.cameraYaw = 0;
    controllers.keys.forward = 1;
    for (let i = 0; i < 60 * 6; i++) {
      spider.updateSpiderMan(controllers, ent, 1 / 60);
      if (ent.flip < 1) return ent.trick;
    }
    return null;
  };
  const random = Math.random;
  Math.random = () => 0.1;
  try {
    assert.equal(off(60), 'twist');
    assert.equal(off(6), null);
  } finally { Math.random = random; }
});

test('a hard landing jars the camera, a step off a kerb does not; put up on a ledge, the camera is told how far', () => {
  const drop = (height) => {
    const controllers = world([]);
    const ent = spiderEntity(0, height, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 0);
    for (let i = 0; ent.state !== 'ground' && i < 600; i++) spider.updateSpiderMan(controllers, ent, 1 / 60);
    return ent.impact;
  };
  assert.ok(drop(20) > 0.6, `${drop(20)}`);
  assert.ok(drop(0.3) < 0.15, `${drop(0.3)}`);
  const controllers = world(tower());
  const ent = spiderEntity(5, 57, 0, Math.PI / 2);
  ent.state = 'air';
  ent.velocity.set(12, 0, 0);
  controllers.keys.forward = 1;
  controllers.cameraYaw = Math.PI / 2;
  let most = 0;
  for (let i = 0; i < 240; i++) {
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    most = Math.max(most, ent.cameraJolt.length());
    ent.cameraJolt.set(0, 0, 0);
  }
  assert.ok(most > 0.3 && most < 4, `over the top of the wall: ${most.toFixed(2)} m`);
});

test('put somewhere else with the stick held, he reads it afresh, against the view he arrives in', () => {
  const controllers = world([]);
  const ent = spiderEntity(0, 0, 0, 0);
  controllers.cameraYaw = Math.PI;
  controllers.keys.forward = 1;
  step(controllers, ent, 1, { forward: 1 });
  assert.ok(ent.velocity.z < -1, 'away from a camera looking down the street');
  spider.resetSpiderMan(ent);
  ent.heading = 0;
  controllers.cameraYaw = 0;
  step(controllers, ent, 1, { forward: 1 });
  assert.ok(ent.velocity.z > 1, `now up it (${ent.velocity.z.toFixed(1)})`);
});

// The swing's pull on his body (moveBody): the same module over a three.js that really turns things
const forces = (() => {
  class V extends Vector3 {
    negate() { return this.multiplyScalar(-1); }
    clone() { return new V(this.x, this.y, this.z); }
    cross(v) { return this.crossVectors(this.clone(), v); }
    applyQuaternion(q) {
      const { x, y, z } = this, tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
      return this.set(x + q.w * tx + q.y * tz - q.z * ty, y + q.w * ty + q.z * tx - q.x * tz, z + q.w * tz + q.x * ty - q.y * tx);
    }
  }
  class Q extends Rotation {
    constructor() { super(); this.set(0, 0, 0, 1); }
    set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
    copy(q) { return this.set(q.x, q.y, q.z, q.w); }
    invert() { return this.set(-this.x, -this.y, -this.z, this.w); }
  }
  return loadModule(spiderSource, {
    globals: { Math },
    imports: { 'three/webgpu': { Vector3: V, Quaternion: Q, Matrix4: Rotation }, './city-config.js': { ISLAND_BOUNDS, streetZ: () => 0 }, './pedestrians.js': {}, './hero-stride.js': stride, './hero-idle.js': idle, './hero-edge.js': edge, './joint-limits.js': limits, './web-line.js': {}, './web-style.js': webStyle, './loose-web.js': LOOSE, './hero-body.js': { HAND_NAMES: [], handShare: () => [], heroGeometry: () => {}, heroJoints: () => {}, heroSkeleton: () => {}, writeHeroBones: () => {} } }
  });
})();
// Falling free for half a second, then a web overhead that catches him with `pull` g, for `time` s more
function caught({ pull = 2.2, time = 1, hz = 60, feed = true, hip = -0.3, knee = 0.4 } = {}) {
  const ent = forces.createSpiderManState(0, 100, 0, 0), dt = 1 / hz, seen = [];
  ent.state = 'air';
  Object.assign(ent.pose.hipL, { x: hip }); Object.assign(ent.pose.knL, { x: knee }); Object.assign(ent.pose.shR, { z: -0.7 });
  const web = ent.web;
  for (let i = 0; i < (0.5 + time) * hz; i++) {
    const t = i * dt;
    if (t >= 0.3 && web.phase === 'none') { web.phase = 'shooting'; web.distance = 26; web.aim.set(0, 131, 0); web.shotTime = 0; web.aimTime = 0; }
    if (t >= 0.45 && web.phase === 'shooting') { web.phase = 'attached'; ent.state = 'swing'; }
    if (web.phase !== 'none') web.shotTime += dt;
    if (feed) forces.feelLoad(ent, 0, (web.phase === 'attached' ? pull - 1 : -1) * 30 * dt, 0, dt);
    forces.feelWeb(ent, dt);
    forces.moveBody(ent, dt);
    const B = ent.body;
    seen.push({ t, tight: B.tight, wave: [...B.wave], sink: B.sink, hip: B.limbs.hipL.off.x, arm: B.limbs.shR.off.length(), knee: B.hinges.knL.off, impact: ent.impact });
  }
  return seen;
}

test('a web pulling tight runs down him, shoulder to feet, from gathered in to stretched out, and leaves him in his pose', () => {
  const seen = caught({ time: 3, pull: 1.6 });
  const before = seen.filter((f) => f.t > 0.35 && f.tight < 0).at(-1), after = seen.filter((f) => f.tight >= 0);
  assert.ok(before.wave.every((w, i) => w < [-0.4, -0.25, -0.1, -0.03][i]), `gathered in, waiting for it: ${before.wave}`);
  const peak = (i) => after.reduce((best, f) => (f.wave[i] > best.wave[i] ? f : best)).tight;
  for (let i = 1; i < 4; i++) assert.ok(peak(i) > peak(i - 1), `each part after the last: ${[0, 1, 2, 3].map(peak)}`);
  assert.ok(peak(3) - peak(0) > 0.05 && peak(3) < 0.4, 'all of it within a moment');
  assert.ok(Math.max(...after.map((f) => f.wave[2])) > 0.4, 'stretched');
  assert.ok(Math.max(...after.map((f) => f.hip)) > 0.1, 'his legs, held up in front, are dragged down');
  const sink = Math.max(...after.map((f) => f.sink));
  assert.ok(sink > 0.04 && sink < 0.3, `drops on past where he hangs: ${sink} m`);
  assert.ok(after.some((f) => f.impact > 0.1), 'the view feels it');
  const last = seen.at(-1);
  for (const [name, v] of [...last.wave.map((w, i) => [`wave ${i}`, w]), ['sink', last.sink], ['hip', last.hip], ['arm', last.arm], ['knee', last.knee]]) assert.ok(Math.abs(v) < 0.03, `${name} settles: ${v}`);
});

test('the harder the web catches him the more he gives, the same at any frame rate; turned off, or in the editor, not at all', () => {
  const most = (o) => { const s = caught(o); return [Math.max(...s.map((f) => f.wave[1])), Math.max(...s.map((f) => Math.abs(f.hip))), Math.max(...s.map((f) => f.sink))]; };
  const soft = most({ pull: 1.2 }), hard = most({ pull: 3.4 });
  for (let i = 0; i < 3; i++) assert.ok(hard[i] > soft[i] * 1.2, `${hard[i]} against ${soft[i]}`);
  assert.ok(hard[1] < 0.75, 'never past what a joint would give');
  const slow = most({ hz: 30 }), fast = most({ hz: 120 });
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(slow[i] - fast[i]) < 0.25 * fast[i] + 0.01, `${slow[i]} at 30 a second, ${fast[i]} at 120`);
  assert.deepEqual(most({ feed: false }), [0, 0, 0]);
  forces.setHeroMoves({ body: { snap: 0, trail: 0, stretch: 0, sway: 0 } });
  assert.equal(forces.HERO_MOVES.body.trail, 0);
  const off = caught({ time: 1 });
  assert.ok(off.every((f) => f.hip === 0 && f.arm === 0 && f.knee === 0 && f.sink === 0));
  forces.setHeroMoves(forces.HERO_MOVES_DEFAULT);
});

test('legs pulled in are held firm, legs let hang go with the pull, and neither bounces', () => {
  const far = (s, k) => Math.max(...s.map((f) => Math.abs(f[k])));
  const loose = caught({ time: 3, pull: 2.6, hip: -0.5, knee: 0.3 }), tucked = caught({ time: 3, pull: 2.6, hip: -1.9, knee: 2.1 });
  assert.ok(far(loose, 'hip') > 0.1, `dragged by the pull: ${far(loose, 'hip')}`);
  assert.ok(far(tucked, 'hip') < 0.35 * far(loose, 'hip'), `held at his chest: ${far(tucked, 'hip')} against ${far(loose, 'hip')}`);
  assert.ok(far(tucked, 'knee') < 0.08, `${far(tucked, 'knee')}`);
  // (once the web has him: out with the pull, and back, not back past his pose and out again)
  for (const seen of [loose, tucked]) {
    const after = seen.filter((f) => f.tight >= 0), top = after.reduce((best, f) => (f.hip > best.hip ? f : best)), back = after.filter((f) => f.tight > top.tight);
    assert.ok(Math.min(...back.map((f) => f.hip)) > -0.25 * top.hip - 0.01, `${Math.min(...back.map((f) => f.hip))} after ${top.hip}`);
  }
});

test('a change of pose runs out through him, and he goes on moving in one he holds; in the editor neither', () => {
  const flying = (idle) => {
    const ent = forces.createSpiderManState(0, 100, 0, 0);
    ent.state = 'swing'; ent.body.idle = idle; ent.web.phase = 'attached'; ent.web.side = 1;
    let share = 0;
    for (let i = 0; i < 90; i++) share = forces.supple(ent, 1 / 60);
    return { ent, share };
  };
  // Asked for a new pose all at once, how long till each joint's half way there
  const { ent, share } = flying(0);
  assert.ok(share > 0.95, `${share}`);
  const half = (name) => {
    forces.passedOn(ent, name, { x: 0, y: 0, z: 0 }, share, 1 / 240);
    let t = 0;
    while (forces.passedOn(ent, name, { x: 1, y: 0, z: 0 }, share, 1 / 240).x < 0.5 && t < 1) t += 1 / 240;
    return t;
  };
  const [spine, shoulder, elbow, knee, foot] = ['spine', 'shR', 'elR', 'knR', 'ftR'].map(half);
  assert.ok(spine === 0 && spine < shoulder && shoulder < elbow && shoulder < knee && knee < foot && foot < 0.12, `${[spine, shoulder, elbow, knee, foot]}`);
  // Down a long arc and up again: never the same two moments running, and never far from the pose
  const held = [];
  for (let i = 0; i <= 40; i++) { ent.web.swingTime = i * 0.05; ent.web.arc = -1; held.push(forces.heldOn(ent, 0)); }
  assert.ok(held[0] > 0.1 && held.at(-1) < -0.1 && held.every((k) => Math.abs(k) < 0.2), `${held}`);
  assert.ok(held.slice(4, 30).every((k, i) => k < held[i + 3]), 'on into it all the way');
  // Held for the editor, a pose is just the pose
  const still = flying(1);
  assert.equal(still.share, 0);
  assert.equal(forces.heldOn(still.ent, 0.4), 0.4);
  const want = { x: 1, y: 2, z: 3 };
  assert.deepEqual({ ...forces.passedOn(still.ent, 'ftL', want, still.share, 1 / 60) }, want);
});

test('he sees the ground and a wall coming, and only what he is really about to hit', () => {
  const controllers = world([]), ent = spiderEntity(0, 12, 0, 0);
  ent.state = 'air';
  ent.velocity.set(0, 0, 4);
  const seen = [];
  for (let i = 0; ent.state === 'air' && i < 600; i++) { spider.updateSpiderMan(controllers, ent, 1 / 60); seen.push(ent.landIn); }
  assert.equal(ent.state, 'ground');
  assert.equal(seen[0], Infinity, 'too far off yet');
  const ready = seen.filter((t) => t < Infinity).length / 60;
  assert.ok(ready > 0.4 && ready < 0.6, `about half a second's notice: ${ready}`);
  assert.ok(seen.at(-2) < 0.04, `down when he said he would be: ${seen.at(-2)}`);
  const at = (vx, vz) => {
    const e = spiderEntity(5, 30, 0, Math.PI / 2);
    e.state = 'air';
    e.velocity.set(vx, 0, vz);
    spider.updateSpiderMan(world(tower()), e, 1 / 60);
    return [e.wallIn, e.wallOn];
  };
  assert.ok(at(20, 0)[0] < 0.5 && at(20, 0)[1] > 0.9, `a wall square ahead: ${at(20, 0)}`);
  assert.equal(at(-20, 0)[0], Infinity, 'one behind him');
});

test('jumping, he is off at once, but seen to push first, and then caught up; the button loses nothing', () => {
  const controllers = world([]), ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 0.3, {});
  step(controllers, ent, 1 / 60, { up: true });
  assert.equal(ent.state, 'air');
  assert.ok(ent.position.y > 0.1 && Math.abs(ent.pushBelow - ent.position.y) < 1e-6, 'risen, and drawn with his feet still down');
  let most = 0;
  for (let i = 0; i < 30; i++) { step(controllers, ent, 1 / 60, {}); most = Math.max(most, ent.pushBelow); }
  assert.ok(most > 0.5 && most < 1.6, `${most}`);
  assert.equal(ent.pushBelow, 0);
});

test('landing to a stop he comes down on both feet, stays on them, sinks and comes back up; the stick takes him out of it at once', () => {
  const jump = (then, secs) => {
    const controllers = world([]), ent = spiderEntity(0, 0, 0, 0);
    step(controllers, ent, 0.3, {});
    step(controllers, ent, 1 / 60, { up: true });
    assert.ok(ent.hop.on && !ent.hop.ran, 'jumping, from standing');
    while (ent.state === 'air') step(controllers, ent, 1 / 60, {});
    assert.ok(!ent.hop.on && ent.settle.time >= 0 && ent.settle.hard > 0.5, 'landed, both feet down');
    const from = ent.position.z;
    step(controllers, ent, secs, then);
    return [ent, ent.position.z - from];
  };
  const [stood, went] = jump({}, 0.2);
  assert.ok(Math.hypot(stood.velocity.x, stood.velocity.z) < 0.05 && Math.abs(went) < 0.25, `stopped over his feet, ${went} m on`);
  assert.ok(stood.settle.time >= 0);
  assert.equal(jump({}, 1.2)[0].settle.time, -1, 'and up again');
  const [ran] = jump({ forward: 1 }, 0.1);
  assert.equal(ran.settle.time, -1);
  assert.ok(ran.velocity.length() > 0.3, 'off again');
  // Off a run, the foot that's down pushes him up and the other knee leads; a web ends it
  const controllers = world([]), ent = spiderEntity(0, 0, 0, 0);
  step(controllers, ent, 1.5, { forward: 1 });
  const down = stride.strideAt(ent.runPhase, 0) < 0.5 ? 0 : 1;
  step(controllers, ent, 1 / 60, { forward: 1, up: true });
  assert.ok(ent.hop.on && ent.hop.ran);
  assert.ok(ent.hop.lead === (down === 0 ? -1 : 1) || Math.abs(stride.strideAt(ent.runPhase, down) - 0.5) < 0.1);
  step(controllers, ent, 0.2, { forward: 1 });
  ent.gliding = true;
  step(controllers, ent, 1 / 60, { forward: 1 });
  assert.equal(ent.hop.on, false);
});

test('on foot, a foot that is down stays where it is, at any pace, and his hips come down onto it running', () => {
  const G = spider.HERO_MOVES.gait, TURN = Math.PI * 2;
  for (const speed of [0.8, 1.25, 2.2, 2.8, 4, 6, 9, 13, 18]) {
    const S = stride.strideFor(speed, G), secs = TURN / stride.cadence(speed, G), at = `at ${speed} m/s`, N = 400;
    assert.ok(Math.abs(S.far - speed * secs) < 1e-9);
    let planted = null, was = null, first = null;
    for (let i = 0; i <= N; i++) {
      const u = i / N % 1, hips = stride.hipsAt(S, G, stride.phaseAt(u, 0)), f = stride.footAt(S, G, u, hips, {});
      assert.ok(Object.values(f).every((v) => typeof v === 'boolean' || Number.isFinite(v)), at);
      if (f.down && i < N) {
        // (he's gone on over it by as much as it's come back under him)
        planted ??= f.flat;
        assert.ok(Math.abs(f.flat + speed * u * secs - planted) < 1e-6, `slides ${at}`);
      }
      // (his leg gets there, and never points its knee back)
      const leg = stride.reach(f.z, f.y - hips, {});
      assert.ok(Math.hypot(f.z, f.y - hips) < 0.84 && leg.knee >= 0 && leg.knee < 2.6, `a leg of ${Math.hypot(f.z, f.y - hips).toFixed(3)} m ${at}, ${u}`);
      // (all in one movement, round into the next stride too)
      if (was) assert.ok(Math.hypot(f.z - was.z, f.y - was.y) < 0.06, `jumps ${at}, ${u}`);
      was = { ...f }; first ??= { ...f };
    }
    assert.ok(Math.hypot(was.z - first.z, was.y - first.y) < 1e-9);
    const mid = stride.hipsAt(S, G, stride.phaseAt(S.down / 2, 0)), between = stride.hipsAt(S, G, stride.phaseAt((S.down + 0.5) / 2, 0));
    if (speed >= 4) assert.ok(S.down < 0.5 && mid < between - 0.02, `lowest in the middle of a step ${at}`);
    else if (speed < 2) assert.ok(S.down > 0.5 && mid > between + 0.005, `walking, up over the leg he stands on ${at}`);
  }
  for (const foot of [0, 1]) assert.ok(Math.abs(stride.strideAt(stride.phaseAt(0.3, foot), foot) - 0.3) < 1e-9);
});

test('he walks or he jogs: all of him goes over from the one to the other together, in about a step', () => {
  const steady = (forward) => { const controllers = world([]), ent = spiderEntity(0, 0, 0, 0); step(controllers, ent, 2.5, { forward }); return ent; };
  const on = (controllers, ent, seconds, forward) => { for (let i = 0; i < Math.round(seconds * 60); i++) { step(controllers, ent, 1 / 60, { forward }); spider.changeGait(ent, 1 / 60); } };
  const pace = (ent) => Math.hypot(ent.velocity.x, ent.velocity.z);
  // The stick a little way out walks him, further and he jogs; there's no paces between
  for (let stick = 0.15; stick <= 1; stick += 0.05) {
    const speed = pace(steady(stick));
    assert.ok(speed < 1.4 || speed > 2.8, `${speed.toFixed(1)} m/s at ${stick.toFixed(2)} of the stick is neither`);
  }
  // (and with it held just where the one goes over to the other he keeps to what he's doing)
  { const controllers = world([]), ent = spiderEntity(0, 0, 0, 0); on(controllers, ent, 1, 0.42); assert.ok(pace(ent) < 2); on(controllers, ent, 1.5, 0.5); on(controllers, ent, 1, 0.42); assert.ok(pace(ent) > 2.8); }
  assert.ok(pace(steady(0.2)) < pace(steady(0.4)) && pace(steady(0.5)) < pace(steady(0.8)) && Math.abs(pace(steady(1)) - 7) < 0.01);
  const at = (speed, run) => stride.strideFor(speed, spider.HERO_MOVES.gait, 1, run);
  assert.ok(at(1.25).run === 0 && at(2.8).run === 1);
  // He builds up to a pace and eases into it, and into a stop: his push never jumps, and he never overshoots
  {
    const controllers = world([]), ent = spiderEntity(0, 0, 0, 0);
    let last = 0, was = 0, jump = 0, top = 0;
    for (let i = 0; i < 240; i++) {
      step(controllers, ent, 1 / 60, { forward: i < 120 ? 1 : 0 });
      const push = (pace(ent) - last) * 60;
      jump = Math.max(jump, Math.abs(push - was)); last = pace(ent); was = push; top = Math.max(top, last);
      if (i === 45) assert.ok(last > 2.8, `${last} m/s after three quarters of a second`);
    }
    assert.ok(jump < 7.5 && top < 7.05 && last < 0.01, `${jump.toFixed(1)} m/s² in a frame, ${top.toFixed(2)} m/s, ${last}`);
  }
  // Pushed right out from standing, or on from a walk, he's into a jog in under three quarters of a second, and never quicker than he can
  for (const before of [0, 0.35]) {
    const controllers = world([]), ent = spiderEntity(0, 0, 0, 0);
    on(controllers, ent, before ? 1 : 0.2, before);
    assert.ok(ent.stride.run < 0.01);
    let last = pace(ent), most = 0;
    for (let i = 0; i < 42; i++) { on(controllers, ent, 1 / 60, 0.5); most = Math.max(most, (pace(ent) - last) * 60); last = pace(ent); }
    assert.ok(ent.stride.run > 0.85, `${ent.stride.run}`);
    assert.ok(most < 20, `${most} m/s²`);
    // (and back to a walk again)
    on(controllers, ent, 1.6, 0.3);
    assert.ok(ent.stride.run < 0.05 && pace(ent) < 2, `${ent.stride.run}`);
  }
});

test('the glide button has him run on his feet: one press, until he stops or it is pressed again', () => {
  const controllers = world([]), ent = spiderEntity(0, 0, 0, 0), pace = () => Math.hypot(ent.velocity.x, ent.velocity.z);
  const press = () => { step(controllers, ent, 0.1, { glide: true }); step(controllers, ent, 0.1, { glide: false }); };
  controllers.cameraYaw = 0;
  step(controllers, ent, 3, { forward: 1 });
  assert.ok(Math.abs(pace() - 7) < 0.01, `all the way out it's a jog (${pace().toFixed(1)} m/s)`);
  press();
  assert.equal(ent.gliding, false);
  step(controllers, ent, 3);
  assert.ok(Math.abs(pace() - 15) < 0.01, `running, the button let go long ago (${pace().toFixed(1)} m/s)`);
  // (the thumb leaving the stick for a moment, or a jump, doesn't end it)
  step(controllers, ent, 0.1, { forward: 0 });
  step(controllers, ent, 2, { forward: 1 });
  assert.ok(ent.running && Math.abs(pace() - 15) < 0.01);
  step(controllers, ent, 1 / 60, { up: true });
  step(controllers, ent, 0.3, { up: false });
  assert.equal(ent.state, 'air');
  assert.ok(ent.running);
  for (let i = 0; i < 200 && ent.state === 'air'; i++) step(controllers, ent, 1 / 60);
  // Pressed again he goes back to a jog
  press();
  step(controllers, ent, 3);
  assert.ok(!ent.running && Math.abs(pace() - 7) < 0.01, `${pace()}`);
  // And stopping ends it: setting off again he jogs
  press();
  step(controllers, ent, 1);
  assert.ok(ent.running);
  step(controllers, ent, 1.6, { forward: 0 });
  assert.equal(ent.running, false);
  step(controllers, ent, 3, { forward: 1 });
  assert.ok(Math.abs(pace() - 7) < 0.01);
  // A tap that's over before the game looks tells all the same, once
  controllers.glidePresses = 1;
  step(controllers, ent, 1);
  assert.ok(ent.running);
  // In the air it's the wings, as ever
  ent.running = false;
  ent.state = 'air'; ent.position.y = 200;
  press();
  assert.ok(ent.gliding && !ent.running);
});

test('landing at a run or faster with the stick all the way out he runs on, till it comes back in; a jump that gets him up to it, too', () => {
  const controllers = world([]), pace = (ent) => Math.hypot(ent.velocity.x, ent.velocity.z);
  controllers.cameraYaw = 0;
  const landing = (speed, stick, z = 1) => {
    const ent = spiderEntity(0, 1.5, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, -6, speed * z);
    step(controllers, ent, 0.5, { forward: stick, up: false });
    assert.equal(ent.state, 'ground');
    return ent;
  };
  // As fast as he runs, down from a swing (through the skid), or only just
  for (const speed of [40, 18, 11]) {
    const ent = landing(speed, 1);
    let slowest = Infinity;
    for (let i = 0; i < 600; i++) { step(controllers, ent, 1 / 60); slowest = Math.min(slowest, pace(ent)); }
    assert.ok(ent.running && slowest > 10 && Math.abs(pace(ent) - 15) < 0.05, `from ${speed}: never under ${slowest.toFixed(1)}, ${pace(ent).toFixed(1)} m/s ten seconds on`);
    // (through a jump, too, and a thumb that slips for a moment)
    step(controllers, ent, 1 / 60, { up: true });
    step(controllers, ent, 1.5, { up: false });
    step(controllers, ent, 0.1, { forward: 0.5 });
    step(controllers, ent, 1.5, { forward: 1 });
    assert.ok(ent.running && Math.abs(pace(ent) - 15) < 0.05, `${pace(ent)}`);
    // The stick back in a little: a jog, and pushed out again it stays one
    step(controllers, ent, 2.5, { forward: 0.7 });
    assert.ok(!ent.running && pace(ent) < 7, `${pace(ent)}`);
    step(controllers, ent, 2, { forward: 1 });
    assert.ok(Math.abs(pace(ent) - 7) < 0.05);
  }
  // Let go, he stops; and the button takes him down to a jog
  const stops = landing(18, 1);
  step(controllers, stops, 1.5, { forward: 0 });
  assert.ok(!stops.running && pace(stops) < 0.05);
  const jogs = landing(18, 1);
  step(controllers, jogs, 0.1, { glide: true }); step(controllers, jogs, 3, { glide: false });
  assert.ok(!jogs.running && Math.abs(pace(jogs) - 7) < 0.05);
  // Slower than a run, the stick not all the way out, or pulled back the other way: not that
  for (const ent of [landing(8, 1), landing(18, 0.7), landing(18, 1, -1)]) assert.equal(ent.running, false);
  // A jump from a jog: with the stick held he gains enough in the air to land running; eased or let go up there, he lands to jog on
  for (const [air, runs] of [[1, true], [0.6, false], [0, false]]) {
    const hops = spiderEntity(0, 0, 0, 0);
    step(controllers, hops, 3, { forward: 1 });
    step(controllers, hops, 1 / 60, { up: true });
    step(controllers, hops, 1 / 60, { up: false, forward: air });
    for (let i = 0; i < 200 && hops.state === 'air'; i++) step(controllers, hops, 1 / 60);
    assert.ok(hops.state === 'ground' && hops.running === runs, `the stick at ${air} in the air`);
    step(controllers, hops, 3, { forward: 1 });
    assert.ok(Math.abs(pace(hops) - (runs ? 15 : 7)) < 0.05, `${pace(hops)}`);
  }
});

test('jogging, his arms hang closer than running, and his fingers are closed, though not as tight as round a web', () => {
  const G = spider.HERO_MOVES.gait;
  assert.ok(G.jogArmsOut >= 0 && G.jogArmsOut < 0.5 * G.runArmsOut, `${G.jogArmsOut}`);
  const src = readFileSync(join(__dirname, '../js/hero-body.js'), 'utf8'), HANDS = new Function(`return ${src.match(/const HANDS = (\{[\s\S]*?\n\});/)[1]}`)();
  HANDS.loose.slice(2).forEach(([root, out], i) => {
    const [r, o] = HANDS.grip[i + 2];
    assert.ok(root + out > 2.4 && root < r && out < o, `finger ${i}: ${root + out}`);
  });
});

test('jogging, his arms go straight forward and back, never in and out: as far from his side all the way through, lower than he carries them running', () => {
  const at = (speed, phase) => { const t = Object.fromEntries(spider.HERO_JOINTS.map((n) => [n, { x: 0, y: 0, z: 0 }])); spider.gaitPose(t, { crouch: 0, runPhase: phase }, speed, 0); return t; };
  const over = (speed) => [...Array(40).keys()].map((i) => at(speed, i / 40 * Math.PI * 2));
  for (const speed of [4.5, 7]) {
    const all = over(speed), out = all[0].shL.z;
    for (const t of all) {
      assert.ok(t.shL.y === 0 && Math.abs(t.shR.y) === 0 && Math.abs(t.shL.z - out) < 1e-9 && Math.abs(t.shR.z + out) < 1e-9, `${t.shL.y} ${t.shL.z}`);
      assert.ok(t.elL.y === 0 && t.elL.z === 0);
    }
    // (about 11 degrees at the armpit; running, 18)
    assert.ok(out > 0.15 && out < 0.23 && out < over(18)[0].shL.z - 0.08, `${out}`);
    const swing = all.map((t) => t.shL.x);
    assert.ok(Math.max(...swing) - Math.min(...swing) > 0.8);
  }
});

test('a jog is not a slow run: springy, his foot swinging through low to where it lands, his knee never locked', () => {
  const G = spider.HERO_MOVES.gait, jog = stride.strideFor(7, G), run = stride.strideFor(18, G);
  assert.ok(jog.fast === 0 && run.fast === 1);
  const steps = stride.cadence(7, G) / Math.PI;
  assert.ok(steps > 2.55 && steps < 2.85 && jog.far / 2 > 2.3 && jog.far / 2 < 2.6, `${steps.toFixed(2)} steps a second of ${(jog.far / 2).toFixed(2)} m`);
  const highest = (S) => { let high = 0; for (let u = 0; u < 1; u += 0.01) high = Math.max(high, stride.footAt(S, G, u, stride.hipsAt(S, G, stride.phaseAt(u, 0)), {}).y); return high; };
  assert.ok(highest(jog) < 0.4 && highest(run) > 0.7, `${highest(jog).toFixed(2)} m, running ${highest(run).toFixed(2)} m`);
  // His hips go up and down a good tenth of a metre with it, near twice as far as in a run
  const spring = (S) => { const at = [...Array(100).keys()].map((i) => stride.hipsAt(S, G, stride.phaseAt(i / 100, 0))); return Math.max(...at) - Math.min(...at); };
  assert.ok(spring(jog) > 0.09 && spring(jog) < 0.12 && spring(run) < 0.075, `${spring(jog).toFixed(3)} m, running ${spring(run).toFixed(3)} m`);
  let ahead = 0, straightest = 9;
  for (let u = 0; u < 1; u += 0.01) {
    const hips = stride.hipsAt(jog, G, stride.phaseAt(u, 0)), foot = stride.footAt(jog, G, u, hips, {});
    ahead = Math.max(ahead, foot.z);
    straightest = Math.min(straightest, stride.reach(foot.z, foot.y - hips, {}).knee);
    // (coming through under him, the ankle is well over where it stands: 8 cm)
    if (u > 0.5 && u < 0.85) assert.ok(foot.y > 0.14, `${foot.y.toFixed(2)} m at ${u.toFixed(2)}`);
  }
  // (never reaching out past where it comes down, and pulled back to it, as a runner's does)
  assert.ok(ahead < stride.footAt(jog, G, 0, 0.86, {}).z + 0.02, `${ahead.toFixed(2)} m ahead`);
  assert.ok(straightest > 0.38, `the knee's straightest: ${straightest.toFixed(2)}`);
});

test('coming down into a run he lands on the foot that is ahead, and strides on from it', () => {
  for (const ahead of [0, 1]) {
    const controllers = world([]), ent = spiderEntity(0, 3, 0, 0);
    ent.state = 'air';
    ent.velocity.set(0, 0, 14);
    step(controllers, ent, 1 / 60, { forward: 1 });
    ent.stride.feet[ahead].at.z = 0.3; ent.stride.feet[1 - ahead].at.z = -0.2;
    for (let i = 0; ent.state === 'air' && i < 200; i++) step(controllers, ent, 1 / 60, { forward: 1 });
    assert.equal(ent.state, 'ground');
    // (that foot's step begins as he lands or a moment after: he takes a hard landing in quicker, shorter steps)
    const at = stride.strideAt(ent.runPhase, ahead);
    assert.ok(at < 0.06 || at > 0.88, `${at}`);
    assert.ok(ent.stride.quick > 1.2, `${ent.stride.quick}`);
    step(controllers, ent, 1.5, { forward: 1 });
    assert.ok(ent.stride.quick < 1.02, 'and is soon back to his own');
  }
});

// How far (degrees) an arm turned like this has its elbow past where one can be, and where that has its hand
const elbowPast = (q, side) => {
  const own = (v) => { v.applyQuaternion(q); return [v.x * side, v.y, v.z]; };
  return Math.abs(limits.turnPast('shoulder', own(new turning.V(0, -1, 0)), own(new turning.V(0, 0, 1))));
};
const handOf = (q, el) => new turning.V(0, -0.3 - 0.33 * Math.cos(el), -0.33 * Math.sin(el)).applyQuaternion(q);

test('an elbow is swivelled the short way to where an elbow can be, and his hand stays where it is', () => {
  const { V, Q } = turning, about = (q, x, y, z, turn) => q.premultiply(new Q().setFromAxisAngle({ x, y, z }, turn));
  let twisted = 0;
  for (const side of [1, -1]) for (const out of [-10, 20, 50, 90]) for (const ahead of [-15, 20, 50]) for (const el of [-0.45, -1.4]) for (let turn = 0; turn < 360; turn += 30) {
    // Tipped this far out to his side from straight up and ahead, turned about its own length by `turn`, its elbow bent a bit or a lot
    const q = about(about(new Q().setFromAxisAngle({ x: 0, y: 1, z: 0 }, turn * Math.PI / 180), 0, 0, 1, side * (180 - out) * Math.PI / 180), 1, 0, 0, ahead * Math.PI / 180);
    const line = new V().copy(turning.handLine(q, el)), was = elbowPast(q, side), roll = turning.elbowRoll(q, side, 0);
    const swivelled = (by) => about(new Q().copy(q), line.x, line.y, line.z, by), now = swivelled(roll), what = `side ${side}, ${out} out, ${ahead} ahead, bent ${el}, turned ${turn}`;
    assert.ok(handOf(now, el).distanceTo(handOf(q, el)) < 1e-6, 'his hand has not moved');
    if (was === 0) { assert.equal(roll, 0, `${what}: left alone`); continue; }
    twisted++;
    assert.ok(elbowPast(now, side) < 1, `${what}: ${was.toFixed(0)} past, then ${elbowPast(now, side).toFixed(1)}`);
    // (and no nearer place would have done)
    for (let by = 0; by < Math.abs(roll) - 0.2; by += 0.1) for (const way of [1, -1]) assert.ok(elbowPast(swivelled(way * by), side) > 0, `${what}: ${roll.toFixed(2)} round, but ${(way * by).toFixed(1)} would do`);
  }
  assert.ok(twisted > 80, `${twisted} of them twisted to begin with`);
});

test('between two poses that are both fine his elbow never points in for long, and a pose that has it so is kept once he is in it', () => {
  const { V, Q, apart } = turning, h = 1 / 60, EL = -0.8, none = new V();
  // His arm (side 1, the left) on its way from one turn of his shoulder to another as the game takes it there, and as it's drawn: for
  // how long its elbow is where no elbow can be, how fast it ever turns, and where it ends up
  const way = (from, to, side, kept, seconds = 1) => {
    const ent = spider.createSpiderManState(0, 100, 0, 0), i = side > 0 ? 0 : 1, upper = 1 + 2 * i, arms = [0, 1].map(() => ({ at: new V(), held: false, roll: 0, room: 6, want: new Q().copy(to), kept: false, ask: new V(), way: new V(), lean: new Q(), line: new V(), fold: new V() }));
    ent.state = 'air'; ent.armAim = { each: arms };
    const rig = {
      pose: new Float64Array(5 * 8), bind: Array.from({ length: 5 }, () => new V()),
      writeBone(bone, q, at) { this.pose.set([q.x, q.y, q.z, q.w, at.x, at.y, at.z, 1], bone * 8); }
    };
    const hang = (k) => new Q().setFromAxisAngle({ x: 0, y: 0, z: 1 }, (k ? 1 : -1) * 0.14), hands = [new V(), new V()], q = new Q().copy(from), spin = new V(), last = new Q().copy(from), now = new Q();
    let wrong = 0, fast = 0;
    for (let t = 0; t < seconds; t += h) {
      turning.turnArm(arms[i], q, to, spin, EL, side, 10, 0.45, h, kept);
      rig.writeBone(0, new Q(), none);
      for (const k of [0, 1]) {
        const arm = k === i ? q : turning.turnOf([0, 0, k ? -0.4 : 0.4]);
        rig.writeBone(1 + 2 * k, new Q().copy(arm).multiply(hang(k)), none);
        rig.writeBone(2 + 2 * k, arm, new V(0, -0.3, 0).applyQuaternion(arm));
        hands[k].copy(handOf(arm, EL));
      }
      if (kept) turning.keepElbows(ent, { rig, hands }, h);
      now.set(...rig.pose.slice(upper * 8, upper * 8 + 4)).multiply(hang(i).invert());
      assert.ok(handOf(now, EL).distanceTo(hands[i]) < 1e-6, 'the hand on the end of it');
      if (elbowPast(now, side) > 12) wrong += h;
      fast = Math.max(fast, apart(last, now));
      last.copy(now);
    }
    return { wrong, fast, off: apart(now, to) };
  };
  // Every way between the arms of the poses he goes through in the air and on his webs that have their elbows right
  const P = turning.HERO_MOVES.poses, poses = Object.keys(P).filter((name) => /^(swing|air|jump)/.test(name) && Array.isArray(P[name].shL));
  let ways = 0, before = 0, after = 0;
  for (const [joint, side] of [['shL', 1], ['shR', -1]]) {
    const arms = poses.map((name) => ({ name, q: turning.turnOf(P[name][joint]) })).filter(({ q }) => elbowPast(q, side) === 0);
    for (const from of arms) for (const to of arms) {
      if (apart(from.q, to.q) < 40) continue;
      const was = way(from.q, to.q, side, false), is = way(from.q, to.q, side, true), what = `${joint} from ${from.name} to ${to.name}`;
      ways++;
      before += was.wrong; after += is.wrong;
      assert.ok(is.wrong < 0.13, `${what}: past where an elbow can be for ${is.wrong.toFixed(2)} s`);
      assert.ok(is.fast < 70, `${what}: ${is.fast.toFixed(0)} degrees in a frame`);
      assert.ok(is.off < 16, `${what}: ${is.off.toFixed(0)} degrees short of it`);
    }
  }
  assert.ok(ways > 300 && before > 2, `${before.toFixed(1)} s of it in ${ways} ways, left to themselves`);
  assert.ok(after < before / 5, `${before.toFixed(1)} s, and now ${after.toFixed(1)}`);
  // A pose shaped with its elbow past the limits is somebody's choice
  const twisted = new Q().setFromAxisAngle({ x: 0, y: 1, z: 0 }, 2.6);
  assert.ok(elbowPast(twisted, 1) > 20);
  const there = way(new Q(), twisted, 1, true, 2.5);
  assert.ok(there.off < 3, `${there.off.toFixed(0)} degrees from the pose as it was made`);
});

// A street 18 m wide along z, between a roof 40 m up (to x = 0) and taller buildings opposite. `length`: how far it goes on either way
function crossStreet(length = 400) {
  return [
    { minX: -30, maxX: 0, minZ: -length, maxZ: length, minY: 0, maxY: 40 },
    { minX: 18, maxX: 60, minZ: -length, maxZ: length, minY: 0, maxY: 95 }
  ];
}
// Holding a web button (1 left, -1 right) from standing still at that roof's edge, looking out from it
function stepOff(colliders, hand, seconds, { x = -0.42, held = Infinity, stick = null } = {}) {
  const controllers = world(colliders), ent = spiderEntity(x, 40, 0, Math.PI / 2), seen = [];
  ent.courseX = 1; ent.courseZ = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    controllers.keys[hand > 0 ? 'webLeft' : 'webRight'] = t < held;
    if (stick) stick(controllers.keys, t);
    spider.updateSpiderMan(controllers, ent, 1 / 60);
    seen.push({ t, x: ent.position.x, y: ent.position.y, z: ent.position.z, state: ent.state, edging: spider.edging(ent), v: ent.velocity.length() });
  }
  return { ent, seen };
}

test('at a roof edge across a street, a web button steps him off into a swing along the street, towards the hand it is', () => {
  for (const hand of [1, -1]) {
    const { seen } = stepOff(crossStreet(), hand, 3), off = seen.find((s) => s.state === 'swing');
    assert.ok(seen.some((s) => s.edging), 'he steps off instead of jumping');
    assert.ok(off && off.t > 0.7 && off.t < 1.1, `off the roof at ${off?.t}`);
    assert.ok(Math.max(...seen.map((s) => s.y)) < 40.6, 'down, not up');
    assert.ok(seen.every((s) => !/wall/.test(s.state)), 'and not into the building opposite');
    const end = seen.at(-1);
    // (looking along +x, his left is -z)
    assert.ok(end.z * hand < -25, `along the street to that side: ${end.z}`);
    assert.ok(end.x > 1 && end.x < 17, `over the street: ${end.x}`);
  }
});

test('the other way along the street, if the way he asked for is blocked', () => {
  const blocked = [...crossStreet(), { minX: 0, maxX: 18, minZ: -60, maxZ: -12, minY: 0, maxY: 60 }];
  assert.ok(stepOff(blocked, 1, 3).seen.at(-1).z > 20);
});

test('away from the edge, or with nowhere to swing to, he jumps as before', () => {
  for (const { seen } of [stepOff(crossStreet(), 1, 0.6, { x: -3 }), stepOff(crossStreet().slice(0, 1), 1, 0.6)]) {
    assert.ok(!seen.some((s) => s.edging));
    assert.ok(Math.max(...seen.map((s) => s.y)) > 41);
  }
});

test('letting go of the web before he leans out leaves him standing on the roof', () => {
  const { ent, seen } = stepOff(crossStreet(), -1, 2, { held: 0.35 });
  assert.ok(seen.some((s) => s.edging));
  assert.equal(ent.state, 'ground');
  assert.equal(ent.position.y, 40);
});

test('no sudden change of speed as he steps off', () => {
  const { seen } = stepOff(crossStreet(), 1, 2.5);
  for (let i = 1; i < seen.length; i++) assert.ok(Math.abs(seen[i].v - seen[i - 1].v) < 2, `${seen[i].t}: ${seen[i - 1].v} to ${seen[i].v}`);
});

test('the camera goes up over him before he drops behind the edge, never all at once', () => {
  const { edge } = spiderEntity(), ent = { edge }, V = THREE.Vector3;
  Object.assign(edge, { time: 0, view: true, y: 40, outX: 1, outZ: 0, edge: 0 });
  let was = 0;
  for (let f = 0; f < 90; f++) {
    edge.time = f / 60;
    const fall = Math.max(0, f / 60 - 0.9), him = new V(0.3 + 3 * fall, 41.3 - 12 * fall * fall, 0), at = new V(him.x - 11, him.y + 3, 0);
    spider.viewOverEdge(ent, him, at, new V(him.x + 5, him.y, 0), 1 / 60);
    assert.ok(Math.abs(edge.lift - was) < 0.03, `${f}: ${was} to ${edge.lift}`);
    was = edge.lift;
  }
  assert.ok(was > 0.4);
});
