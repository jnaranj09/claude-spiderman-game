// A mock, not in the game: stepping off a roof's edge into a swing, next to the jump he does now, in a made-up street with the
// game's own code (js/spiderman.js, its camera and its touch controls). See EDGE in js/spiderman.js
import * as THREE from 'three/webgpu';
import { createSpiderManEntity, updateSpiderMan, updateSpiderManVisuals, clipCameraToBuildings, resetSpiderMan, viewOverEdge, EDGE } from './js/spiderman.js';
import { edgeMove, edgeShape, EDGE_LENGTH } from './js/hero-edge.js';
import { handShare, writeHeroBones } from './js/hero-body.js';
import { ThirdPersonControllerManager } from './js/controllers.js';
import { CameraSystem } from './js/cameras.js';
import { TouchControls } from './js/touch-controls.js';
import { cityUniforms } from './js/tsl-materials.js';

const $ = (id) => document.getElementById(id);
const asked = new URLSearchParams(location.search); // (for the test: ?webgl)
let beside = false, original = false; // (original: the move as it was captured, above the new one)
const RUN = Boolean(globalThis.RUNNING); // (the other mock: he runs off the roof instead of standing at its edge)
let perched = false;              // he starts standing at the edge, or perched on it
const LAP = 1600;                 // m of street, then it starts over
const SKY = 0x8fc7ea;

// --- The street: blocks of buildings either side of avenues, flat colours and ink lines ------------------------------
const PAINT = [0xc9674a, 0xd9a766, 0x8f9fb8, 0xb98a78, 0xe0c793, 0x7f8f86, 0xa8574a, 0x9aa7c7];
const blocks = [];
for (let z = -240; z < LAP + 480; z += 80) for (let x = -200; x < 200; x += 100) {
  const n = Math.abs(((x / 100) * 7 + (z / 80) * 13 + (x / 100) * (z / 80) * 3) % 8);
  blocks.push({ minX: x + 15, maxX: x + 85, minZ: z, maxZ: z + 62, minY: 0, maxY: 38 + n * 9, paint: PAINT[(n * 3 + (x > 0 ? 1 : 0)) % 8] });
}
// (a tall one on either side of him to throw at)
for (const b of blocks) if (b.minZ === 0 && (b.minX === 15 || b.maxX === -15)) b.maxY = b.minX > 0 ? 92 : 83;
// (the roof he starts from: across the end of the middle avenue, looking down it)
const ROOF = 46;
blocks.push({ minX: -14, maxX: 14, minZ: -46, maxZ: 0, minY: 0, maxY: ROOF, paint: 0xd9a766 });
function windows() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const pen = c.getContext('2d');
  pen.fillStyle = '#fff'; pen.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    pen.fillStyle = '#26304a'; pen.fillRect(12 + i * 64, 14 + j * 64, 40, 44);
    pen.fillStyle = '#5f7fae'; pen.fillRect(17 + i * 64, 19 + j * 64, 30, 34);
    pen.fillStyle = '#26304a'; pen.fillRect(17 + i * 64, 34 + j * 64, 30, 4);
  }
  pen.fillStyle = '#d5cfc4'; pen.fillRect(0, 0, 128, 4); pen.fillRect(0, 64, 128, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}
const faces = { at: [], uv: [], tint: [], index: [] }, ink = [];
function face(corners, across, up, colour, shade) {
  const n = faces.at.length / 3, c = new THREE.Color(colour).multiplyScalar(shade);
  corners.forEach(([x, y, z], i) => { faces.at.push(x, y, z); faces.uv.push([0, across, across, 0][i], [0, 0, up, up][i]); faces.tint.push(c.r, c.g, c.b); });
  faces.index.push(n, n + 1, n + 2, n, n + 2, n + 3);
}
for (const b of blocks) {
  const { minX: a, maxX: c, minZ: e, maxZ: f, maxY: h } = b, X = Math.round((c - a) / 7), Z = Math.round((f - e) / 7), Y = h / 7.6;
  face([[c, 0, f], [c, 0, e], [c, h, e], [c, h, f]], Z, Y, b.paint, 1);
  face([[a, 0, e], [a, 0, f], [a, h, f], [a, h, e]], Z, Y, b.paint, 0.72);
  face([[a, 0, f], [c, 0, f], [c, h, f], [a, h, f]], X, Y, b.paint, 0.6);
  face([[c, 0, e], [a, 0, e], [a, h, e], [c, h, e]], X, Y, b.paint, 0.86);
  // (its roof has no windows: one spot of the wall between them)
  const n = faces.at.length / 3;
  face([[a, h, f], [c, h, f], [c, h, e], [a, h, e]], 0, 0, b.paint, 1.1);
  for (let i = 0; i < 4; i++) { faces.uv[(n + i) * 2] = 0.5; faces.uv[(n + i) * 2 + 1] = 0.5; }
  for (const [p, q] of [[[a, h, e], [c, h, e]], [[c, h, e], [c, h, f]], [[c, h, f], [a, h, f]], [[a, h, f], [a, h, e]], [[a, 0, e], [a, h, e]], [[c, 0, e], [c, h, e]], [[c, 0, f], [c, h, f]], [[a, 0, f], [a, h, f]]]) ink.push(...p, ...q);
}
const walls = new THREE.BufferGeometry();
walls.setAttribute('position', new THREE.Float32BufferAttribute(faces.at, 3));
walls.setAttribute('uv', new THREE.Float32BufferAttribute(faces.uv, 2));
walls.setAttribute('color', new THREE.Float32BufferAttribute(faces.tint, 3));
walls.setIndex(faces.index);
const lines = new THREE.BufferGeometry();
lines.setAttribute('position', new THREE.Float32BufferAttribute(ink, 3));
const wallPaint = new THREE.MeshBasicNodeMaterial({ map: windows(), vertexColors: true, side: THREE.DoubleSide }), inkPaint = new THREE.LineBasicNodeMaterial({ color: 0x14161f });
const flat = (color) => new THREE.MeshBasicNodeMaterial({ color });
const ROAD = flat(0x4d525e), WALK = flat(0xb9b4a8), PAINTED = flat(0xf2d15c), SHADE = new THREE.MeshBasicNodeMaterial({ color: 0x0c0e16, transparent: true, opacity: 0.45, depthWrite: false });

function street(scene) {
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 160, 620);
  scene.add(new THREE.Mesh(walls, wallPaint), new THREE.LineSegments(lines, inkPaint));
  const slab = (w, l, x, y, z, paint) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), paint); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m; };
  slab(900, LAP + 1200, 0, -0.4, LAP / 2, WALK);
  for (const x of [-100, 0, 100]) {
    slab(20, LAP + 1200, x, 0, LAP / 2, ROAD);
    const dashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.35, 5).rotateX(-Math.PI / 2), PAINTED, 180), m = new THREE.Matrix4();
    for (let i = 0; i < 180; i++) dashes.setMatrixAt(i, m.makeTranslation(x, 0.02, -240 + i * 12));
    dashes.frustumCulled = false;
    scene.add(dashes);
  }
  const under = new THREE.Mesh(new THREE.CircleGeometry(0.6, 24).rotateX(-Math.PI / 2), SHADE);
  scene.add(under);
  return under;
}

// --- One Spider-Man, with his own street, camera and buttons. `steps`: whether he steps off the edge (or jumps, as now) -------------
function player(steps, element) {
  const scene = new THREE.Scene(), under = street(scene), sun = new THREE.DirectionalLight(0xffffff, 3);
  scene.add(sun, sun.target);
  const manager = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    colliders: blocks.map((b) => ({ ...b })), _colliderCells: null, // (each his own: what's near is marked on them)
    activeMode: 'spider', cameraYaw: 0, getGroundHeight: () => 0,
    keys: { forward: 0, backward: 0, left: 0, right: 0, up: false, down: false, webLeft: false, webRight: false, glide: false }
  });
  manager.bindKeyboard();
  const ent = createSpiderManEntity(scene);
  manager.entities = { spider: ent };
  const camera = new CameraSystem(element, manager);
  camera.setCameraPreset('swing', true);
  const P = { steps, scene, manager, ent, camera, under, sun, time: 0, look: new THREE.Vector3() };
  P.reset = () => {
    resetSpiderMan(ent);
    for (const splat of ent.webs.splats) splat.life = 0;
    for (const F of ent.body.freed) F.time = 1;
    ent.heading = 0; ent.courseX = 0; ent.courseZ = 1; ent.nextSide = 1; ent.webSpent = true; ent.webHeld = false; ent.lastSwingStyle = 'pump';
    ent.position.set(0, ROOF, RUN ? -38 : perched ? -0.35 : -0.42);
    if (perched) Object.assign(ent.perch, { on: true, going: false, x: 0, z: -0.35, heading: 0 });
    for (const key of ['forward', 'backward', 'left', 'right', 'webLeft', 'webRight']) manager.keys[key] = 0;
    manager.cameraYaw = 0;
    for (let i = 0; i < 60; i++) { manager.stepSpiderMan(1 / 60); updateSpiderManVisuals(ent, 1 / 60, true); }
    Object.assign(ent.edge, { yaw: 0, outX: 0, outZ: 1, edge: 0, y: ROOF, view: !RUN, lift: 0 }); ent.edge.at.set(0, ROOF, -EDGE.toes);
    P.time = 0;
    camera.resetForTeleport?.(); camera.setCameraPreset('swing', true);
  };
  const target = new THREE.Vector3();
  P.step = (dt, elapsed) => {
    EDGE.on = P.steps || RUN; EDGE.running = P.steps && RUN;
    if (RUN && ent.state === 'ground' && manager.keys.forward > 0.5) ent.running = true;
    manager.stepSpiderMan(dt);
    updateSpiderManVisuals(ent, Math.min(dt, 0.25), true);
    P.time += dt;
    // Off the end of the street, he's back at the start of it, just as he was
    if (ent.position.z > LAP) shift(P, -LAP + 160 - (LAP % 80));
    camera.update(dt, elapsed);
    manager.cameraYaw = camera.yaw; manager.aimYaw = camera.aimYaw;
    const fov = 58 + Math.min(16, Math.max(0, camera.smoothedSpeed - 8) * 0.5);
    camera.camera.fov = fov * (P.near || 1); camera.camera.updateProjectionMatrix();
    target.set(ent.position.x, ent.position.y + 1.3, ent.position.z);
    // (the camera goes up over him as he drops past the roof, in both: there's no other way to see him)
    const look = P.look.copy(camera.currentLookAt);
    const over = viewOverEdge(ent, target, camera.camera.position, look, dt);
    if (clipCameraToBuildings(manager, target, camera.camera.position) || over) camera.camera.lookAt(look);
    // (from his side, close, to see how he moves; only what's seen: the stick still goes by the camera behind him)
    if (beside || original) {
      const c = camera.camera;
      target.copy(ent.position).add(ent.pelvisOffset); target.y += 0.2;
      c.fov = 34; c.updateProjectionMatrix();
      c.position.set(target.x - Math.cos(ent.heading) * 5.6 - Math.sin(ent.heading) * 1.6, target.y + 0.9, target.z + Math.sin(ent.heading) * 5.6 - Math.cos(ent.heading) * 1.6);
      c.lookAt(target);
    }
    camera.camera.updateMatrixWorld();
    sun.position.copy(ent.position).add(new THREE.Vector3(-3, 6, -5)); sun.target.position.copy(ent.position); sun.target.updateMatrixWorld();
    under.position.set(ent.position.x, ent.position.z < 0 && Math.abs(ent.position.x) < 14 && ent.position.y > ROOF - 0.5 ? ROOF + 0.03 : 0.03, ent.position.z);
    under.scale.setScalar(under.position.y > 1 ? 0.8 : 1 + ent.position.y * 0.02);
  };
  return P;
}
// --- The move as Jose sent it: all of it, at its own speed, on his body. Nothing cut, no web (there's none in it), no game -------
function captured() {
  const scene = new THREE.Scene(), under = street(scene), sun = new THREE.DirectionalLight(0xffffff, 3), ent = createSpiderManEntity(scene), { model } = ent;
  under.visible = ent.webs.group.visible = false;
  scene.add(sun, sun.target);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 700), M = edgeShape(), turn = new THREE.Quaternion(), hips = new THREE.Vector3(), at = new THREE.Vector3();
  const open = handShare('relaxed'), fist = handShare('grip');
  return { scene, camera: { camera }, time: 0, show(t) {
    this.time = Math.max(0, Math.min(EDGE_LENGTH, t));
    edgeMove(this.time, -1, M, true);
    hips.set(M.hips[0], ROOF + M.hips[1], M.hips[2] - EDGE.toes);
    model.rig.poseFK(turn.set(...M.turn), hips, M.joints, model.hands);
    writeHeroBones(model.rig, null, [this.time > 0.9 ? fist : open, this.time > 0.45 ? fist : open], model.matrices);
    at.copy(hips); at.y += 0.2;
    camera.position.set(at.x - 5.6, at.y + 0.9, at.z - 1.6); camera.lookAt(at); camera.updateMatrixWorld();
    sun.position.copy(hips).add(new THREE.Vector3(-3, 6, -5)); sun.target.position.copy(hips); sun.target.updateMatrixWorld();
  } };
}
function shift(P, by) {
  const { ent, camera } = P, all = [ent.position, ent.web.anchor, ent.web.anchor2, ent.web.aim, ent.web.pivot, ent.web.tip, ent.zip.anchor, camera.currentPos, camera.currentLookAt, camera.camera.position];
  for (const at of all) at.z += by;
  if (camera.followEntity === ent) camera.followEntity = null;
  camera.initialized = false;
}

// --- The same thumb for both: he holds R at the edge till he's well up the far side of the swing, lets go, and as he comes down
// again holds L ------------------------------------------------------------------------------
const PRESS = 0.9; // s: when he presses
const PRESS_AT = 8; // m: how far from the edge, at a run
const SHOW = RUN ? 10 : 7.5; // s, then again from the start
function thumb(P) {
  const { ent, manager: { keys } } = P;
  let hand = first, on = false, since = 0, swings = 0;
  return (dt) => {
    since += dt;
    keys.forward = ent.state === 'ground' && !RUN ? 0 : 1;
    if (on) {
      const done = ent.state === 'swing' && ent.web.arc > 0.55 && ent.velocity.y > 0;
      if (done || since > 5) { on = false; since = 0; }
    } else if ((RUN ? swings > 0 || ent.position.z > -PRESS_AT : P.time > PRESS) && since > 0.25 && (swings === 0 || ent.velocity.y < -4)) { on = true; since = 0; if (swings++) hand = -hand; }
    keys.webLeft = on && hand > 0; keys.webRight = on && hand < 0;
  };
}

// --- The page ------------------------------------------------------------------------------------------------------
const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: asked.has('webgl') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$('view').appendChild(renderer.domElement);
await renderer.init();
renderer.toneMapping = THREE.NoToneMapping;
renderer.setScissorTest(true);
renderer.autoClear = true;
cityUniforms.uAmbientFlat?.value.setRGB(0.5, 0.5, 0.5);

const never = document.createElement('div');
let first = -1;                    // the hand he throws with: -1 his right, 1 his left
const pair = [player(false, never), player(true, never)], thumbs = pair.map(thumb);
for (const P of pair) P.near = 0.72; // (nearer, in half a screen)
const mine = player(true, renderer.domElement), file = captured();
const touch = new TouchControls(mine.manager);
mine.camera.isReserved = (x, y) => touch.nearStick(x, y);

let playing = false, slow = false, elapsed = 0, shown = 0, still = false;
function setPlaying(on, sent = false) {
  playing = on; original = sent;
  document.body.classList.toggle('original', sent);
  $('original').setAttribute('aria-pressed', String(sent));
  document.body.classList.toggle('playing', on);
  document.body.classList.toggle('watching', !on);
  $('watch').setAttribute('aria-pressed', String(!on && !sent)); $('play').setAttribute('aria-pressed', String(on));
  touch.setEnabled(on);
  if (on) touch.setMode('spider'); 
  resize();
}
function setSteps(on) {
  mine.steps = on;
  $('way-now').setAttribute('aria-pressed', String(!on)); $('way-new').setAttribute('aria-pressed', String(on));
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  for (const P of [...pair, file]) { P.camera.camera.aspect = w > h ? w / 2 / h : w / (h / 2); P.camera.camera.updateProjectionMatrix(); }
  mine.camera.camera.aspect = w / h; mine.camera.camera.updateProjectionMatrix();
}
$('watch').onclick = () => { setPlaying(false); again(); };
$('original').onclick = () => { setPlaying(false, true); again(); };
$('play').onclick = () => { setPlaying(true); mine.reset(); };
$('way-now').onclick = () => { setSteps(false); mine.reset(); };
$('way-new').onclick = () => { setSteps(true); mine.reset(); };
$('beside').onclick = () => { beside = !beside; $('beside').setAttribute('aria-pressed', String(beside)); };
$('perch').onclick = () => { perched = !perched; $('perch').setAttribute('aria-pressed', String(perched)); mine.reset(); again(); };
$('restart').onclick = () => (playing ? mine.reset() : again());
$('slow').onclick = () => { slow = !slow; $('slow').setAttribute('aria-pressed', String(slow)); };
function again() { shown = 0; for (const P of pair) P.reset(); for (let i = 0; i < 2; i++) thumbs[i] = thumb(pair[i]); }

const tag = [$('h-now'), $('h-new')], held = [$('b-now'), $('b-new')];
function readout() {
  if (playing) { $('h-mine').textContent = mine.ent.state === 'ground' && mine.ent.edge.time < 0 ? RUN ? 'Run at the edge, hold L or R' : 'Hold L or R' : `${Math.round(mine.ent.position.y)} m up`; return; }
  $('n-now').textContent = original ? 'Your original' : 'Now: jumps';
  pair.forEach((P, i) => {
    const { webLeft, webRight } = P.manager.keys;
    tag[i].textContent = `${Math.round(P.ent.position.y)} m up`;
    held[i].textContent = webLeft ? 'Holding L' : webRight ? 'Holding R' : 'Let go';
    held[i].classList.toggle('on', Boolean(webLeft || webRight));
  });
  if (original) { tag[0].textContent = `${file.time.toFixed(1)} of ${EDGE_LENGTH.toFixed(1)} s`; held[0].textContent = 'Full length'; held[0].classList.remove('on'); }
}
function draw(P, x, y, w, h) {
  renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
  renderer.render(P.scene, P.camera.camera);
}
function step(dt) {
  elapsed += dt;
  if (playing) mine.step(dt, elapsed);
  else {
    if ((shown += dt) > (original ? PRESS + EDGE_LENGTH + 0.8 : SHOW)) again();
    // (both begin at once: his hand goes up in the one as the button's pressed in the other)
    if (original) { file.show(shown - PRESS); thumbs[1](dt); pair[1].step(dt, elapsed); return; }
    pair.forEach((P, i) => { thumbs[i](dt); P.step(dt, elapsed); });
  }
}
function paint() {
  const w = innerWidth, h = innerHeight;
  if (playing) draw(mine, 0, 0, w, h);
  else if (w > h) { draw(original ? file : pair[0], 0, 0, w / 2, h); draw(pair[1], w / 2, 0, w / 2, h); }
  else { draw(original ? file : pair[0], 0, 0, w, h / 2); draw(pair[1], 0, h / 2, w, h / 2); }
  readout();
}
let last = 0;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  if (last && dt < 1 / 75) return; // (60 a second at most: the phone stays cooler)
  last = now;
  if (still) return;
  step(dt * (slow ? 0.25 : 1));
  paint();
}
addEventListener('resize', resize);
again(); mine.reset(); setSteps(true); setPlaying(false, location.hash === '#original');
$('wait').remove();
renderer.setAnimationLoop(frame);
globalThis.mock = { pair, mine, file, EDGE, perch(on) { perched = on; mine.reset(); again(); }, hand(h) { first = h; again(); }, step, paint, again, setPlaying, setSteps, hold: (on) => { still = on; } };
