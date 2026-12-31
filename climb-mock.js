// A mock, not in the game: two ways of gaining the height a swing needs, on one held button, in a made-up street with the
// game's own code (js/spiderman.js, its camera and its touch controls). See RISE in js/spiderman.js
import * as THREE from 'three/webgpu';
import { createSpiderManEntity, updateSpiderMan, updateSpiderManVisuals, clipCameraToBuildings, RISE } from './js/spiderman.js';
import { ThirdPersonControllerManager } from './js/controllers.js';
import { CameraSystem } from './js/cameras.js';
import { TouchControls } from './js/touch-controls.js';
import { cityUniforms } from './js/tsl-materials.js';

const $ = (id) => document.getElementById(id);
const asked = new URLSearchParams(location.search); // (for the test: ?webgl)
const LAP = 1600;                 // m of street, then it starts over
const SKY = 0x8fc7ea;

// --- The street: blocks of buildings either side of avenues, flat colours and ink lines ------------------------------
const PAINT = [0xc9674a, 0xd9a766, 0x8f9fb8, 0xb98a78, 0xe0c793, 0x7f8f86, 0xa8574a, 0x9aa7c7];
const blocks = [];
for (let z = -240; z < LAP + 480; z += 80) for (let x = -200; x < 200; x += 100) {
  const n = Math.abs(((x / 100) * 7 + (z / 80) * 13 + (x / 100) * (z / 80) * 3) % 8);
  blocks.push({ minX: x + 15, maxX: x + 85, minZ: z, maxZ: z + 62, minY: 0, maxY: 38 + n * 9, paint: PAINT[(n * 3 + (x > 0 ? 1 : 0)) % 8] });
}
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

// --- One Spider-Man, with his own street, camera and buttons. `zips`: whether he gains height with separate zips -------------
function player(zips, element) {
  const scene = new THREE.Scene(), under = street(scene), sun = new THREE.DirectionalLight(0xffffff, 3);
  scene.add(sun, sun.target);
  const manager = Object.assign(Object.create(ThirdPersonControllerManager.prototype), {
    colliders: blocks, _colliderCells: null, activeMode: 'spider', cameraYaw: 0, getGroundHeight: () => 0,
    keys: { forward: 0, backward: 0, left: 0, right: 0, up: false, down: false, webLeft: false, webRight: false, glide: false }
  });
  manager.bindKeyboard();
  const ent = createSpiderManEntity(scene);
  manager.entities = { spider: ent };
  const camera = new CameraSystem(element, manager);
  camera.setCameraPreset('swing', true);
  const P = { zips, scene, manager, ent, camera, under, sun, time: 0, zipCount: 0, best: 0 };
  P.reset = () => {
    const fresh = createSpiderManEntity(new THREE.Scene());
    for (const key of ['state', 'heading', 'speed', 'nextSide', 'webHeld', 'webSpent', 'flip', 'gliding', 'diving', 'webCooldown', 'webRetry', 'courseX', 'courseZ', 'pressTime']) ent[key] = fresh[key];
    ent.position.set(0, 0, 0); ent.velocity.set(0, 0, 0); ent.web.phase = 'none'; ent.rise.on = false; ent.zip.anim = ent.zip.time = -1; ent.zip.chain = 0;
    P.time = 0;
    camera.resetForTeleport?.(); camera.setCameraPreset('swing', true);
  };
  const target = new THREE.Vector3();
  P.step = (dt, elapsed) => {
    RISE.on = P.zips;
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
    if (clipCameraToBuildings(manager, target, camera.camera.position)) camera.camera.lookAt(camera.currentLookAt);
    camera.camera.updateMatrixWorld();
    sun.position.copy(ent.position).add(new THREE.Vector3(-3, 6, -5)); sun.target.position.copy(ent.position); sun.target.updateMatrixWorld();
    under.position.set(ent.position.x, 0.03, ent.position.z);
    under.scale.setScalar(1 + ent.position.y * 0.02);
  };
  return P;
}
function shift(P, by) {
  const { ent, camera } = P, all = [ent.position, ent.web.anchor, ent.web.anchor2, ent.web.aim, ent.web.pivot, ent.web.tip, ent.zip.anchor, camera.currentPos, camera.currentLookAt, camera.camera.position];
  for (const at of all) at.z += by;
  if (camera.followEntity === ent) camera.followEntity = null;
  camera.initialized = false;
}

// --- The same thumb for both: he holds a web button till he's well up the far side of the swing, lets go, and as he comes
// down low again presses the other ------------------------------------------------------------------------------
const SHOW = 13; // s, then again from the start
function thumb(P) {
  const { ent, manager: { keys } } = P;
  let hand = 1, on = false, since = 0;
  return (dt) => {
    since += dt;
    keys.forward = 1;
    if (on) {
      const done = ent.state === 'swing' && ent.web.arc > 0.55 && ent.velocity.y > 0;
      if (done || since > 5) { on = false; since = 0; }
    } else if (P.time > 0.7 && since > 0.25 && (ent.state === 'ground' || (ent.velocity.y < -4 && ent.position.y < 15) || ent.velocity.y < -24)) { on = true; since = 0; hand = -hand; }
    keys.webLeft = on && hand < 0; keys.webRight = on && hand > 0;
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
const pair = [player(false, never), player(true, never)], thumbs = pair.map(thumb);
for (const P of pair) P.near = 0.72; // (nearer, in half a screen)
const mine = player(true, renderer.domElement);
const touch = new TouchControls(mine.manager);
mine.camera.isReserved = (x, y) => touch.nearStick(x, y);

let playing = false, slow = false, elapsed = 0, shown = 0, still = false;
function setPlaying(on) {
  playing = on;
  document.body.classList.toggle('playing', on);
  document.body.classList.toggle('watching', !on);
  $('watch').setAttribute('aria-pressed', String(!on)); $('play').setAttribute('aria-pressed', String(on));
  touch.setEnabled(on);
  if (on) touch.setMode('spider'); 
  resize();
}
function setZips(on) {
  mine.zips = on;
  $('way-now').setAttribute('aria-pressed', String(!on)); $('way-zips').setAttribute('aria-pressed', String(on));
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  for (const P of pair) { P.camera.camera.aspect = w > h ? w / 2 / h : w / (h / 2); P.camera.camera.updateProjectionMatrix(); }
  mine.camera.camera.aspect = w / h; mine.camera.camera.updateProjectionMatrix();
}
$('watch').onclick = () => { setPlaying(false); again(); };
$('play').onclick = () => setPlaying(true);
$('way-now').onclick = () => setZips(false);
$('way-zips').onclick = () => setZips(true);
$('restart').onclick = () => (playing ? mine.reset() : again());
$('slow').onclick = () => { slow = !slow; $('slow').setAttribute('aria-pressed', String(slow)); };
function again() { shown = 0; for (const P of pair) P.reset(); for (let i = 0; i < 2; i++) thumbs[i] = thumb(pair[i]); }

const tag = [$('h-now'), $('h-zips')], held = [$('b-now'), $('b-zips')];
function readout() {
  if (playing) { $('h-mine').textContent = `${Math.round(mine.ent.position.y)} m up`; return; }
  pair.forEach((P, i) => {
    const { webLeft, webRight } = P.manager.keys;
    tag[i].textContent = `${Math.round(P.ent.position.y)} m up`;
    held[i].textContent = webLeft ? 'Holding L' : webRight ? 'Holding R' : 'Let go';
    held[i].classList.toggle('on', Boolean(webLeft || webRight));
  });
}
function draw(P, x, y, w, h) {
  renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
  renderer.render(P.scene, P.camera.camera);
}
function step(dt) {
  elapsed += dt;
  if (playing) mine.step(dt, elapsed);
  else {
    if ((shown += dt) > SHOW) again();
    pair.forEach((P, i) => { thumbs[i](dt); P.step(dt, elapsed); });
  }
}
function paint() {
  const w = innerWidth, h = innerHeight;
  if (playing) draw(mine, 0, 0, w, h);
  else if (w > h) { draw(pair[0], 0, 0, w / 2, h); draw(pair[1], w / 2, 0, w / 2, h); }
  else { draw(pair[0], 0, 0, w, h / 2); draw(pair[1], 0, h / 2, w, h / 2); }
  readout();
}
let last = 0;
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  if (last && dt < 1 / 75) return; // (60 a second at most: the phone stays cooler)
  last = now;
  if (still) return;
  step(dt * (slow ? 0.35 : 1));
  paint();
}
addEventListener('resize', resize);
again(); mine.reset(); setZips(true); setPlaying(false);
$('wait').remove();
renderer.setAnimationLoop(frame);
globalThis.mock = { pair, mine, RISE, step, paint, again, setPlaying, setZips, hold: (on) => { still = on; } };
