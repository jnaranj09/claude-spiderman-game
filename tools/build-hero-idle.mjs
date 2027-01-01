// Puts motion-captured idles on Spider-Man's joints and writes them into js/hero-idle.js (its CLIPS line):
//   THREE=<folder of an installed three> node tools/build-hero-idle.mjs <briefcase.fbx> <transition.fbx> <offensive.fbx>
// (`npm i three` in any folder outside this one, and give its node_modules/three)
//
// The files are Mixamo's "Standing W_Briefcase Idle", "Idle Transition" and "Offensive Idle", downloaded "without skin".
// They aren't in the repo and mustn't be: Mixamo's animations are free to use in a game, not to hand on as files.
//
// What's kept isn't the files' bones but what ours need: each bone's turn from the T-pose, put on a body whose arms hang
// straight down (see poseFK in js/pedestrians.js), his elbows and knees as plain hinges; how his hips turn and shift; and
// where each foot is on the floor, which is what he's really posed by (stepFeet in js/spiderman.js).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), FILE = join(HERE, '../js/hero-idle.js');
const from = (path) => import(pathToFileURL(join(process.env.THREE || 'node_modules/three', path)).href);
globalThis.self = globalThis;
globalThis.window = { innerWidth: 1, innerHeight: 1 };
globalThis.document = { createElementNS: () => ({}) };
const THREE = await from('build/three.module.js'), { FBXLoader } = await from('examples/jsm/loaders/FBXLoader.js');
const { rolled } = await import('../js/hero-stride.js');
const { FPS, UNIT, CHANNELS } = await import('../js/hero-idle.js');

const LEG = 0.84;     // m: his (THIGH + SHIN in js/hero-stride.js)
const STILL = 0.006;  // m: a foot less than this off the floor is on it

const files = process.argv.slice(2);
if (files.length !== 3) throw new Error('which? <briefcase.fbx> <transition.fbx> <offensive.fbx>');
const clips = {};
['briefcase', 'transition', 'offensive'].forEach((name, k) => { clips[name] = bake(files[k]); });

// Each where he stands the least far from where the briefcase one has him, as it comes in and goes out (seconds)
const mid = (clip, t) => { const f = clip.frames[Math.min(clip.frames.length - 1, Math.round(t * FPS))]; return [(f[29] + f[35]) / 2, (f[30] + f[36]) / 2]; };
const ends = { briefcase: [0, 7.1], transition: [0, 2.8], offensive: [0, 6.7] };
for (const name in clips) {
  const [a, b] = ends[name].map((t) => mid(clips[name], t)), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
  for (const f of clips[name].frames) { for (const c of [27, 29, 35]) f[c] -= x; for (const c of [28, 30, 36]) f[c] -= z; }
}

const written = Object.entries(clips).map(([name, { frames }]) => {
  const out = new Int16Array(frames.length * CHANNELS);
  frames.forEach((f, i) => f.forEach((v, c) => { out[i * CHANNELS + c] = Math.max(-32767, Math.min(32767, Math.round(v / UNIT))); }));
  console.log(`${name}: ${frames.length} frames, ${(frames.length - 1) / FPS} s`);
  return `${name}: '${Buffer.from(out.buffer).toString('base64')}'`;
});
writeFileSync(FILE, readFileSync(FILE, 'utf8').replace(/^const CLIPS = .*$/m, () => `const CLIPS = { ${written.join(', ')} };`));

function bake(file) {
  const bytes = readFileSync(file), root = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const bones = {}, rest = {}, at = {}, turn = {}, Q = THREE.Quaternion, V = THREE.Vector3;
  root.traverse((o) => { if (o.isBone) bones[o.name.replace('mixamorig', '')] = o; });
  const names = ['Hips', 'Spine2', 'Head', ...['Left', 'Right'].flatMap((s) => ['Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((n) => s + n))];
  root.updateMatrixWorld(true);
  for (const n of names) rest[n] = bones[n].getWorldQuaternion(new Q()).invert();
  const place = (n) => new V().setFromMatrixPosition(bones[n].matrixWorld);
  const scale = LEG / (place('LeftUpLeg').distanceTo(place('LeftLeg')) + place('LeftLeg').distanceTo(place('LeftFoot'))), sole = place('LeftFoot').y;
  const mixer = new THREE.AnimationMixer(root), action = mixer.clipAction(root.animations[0]), length = root.animations[0].duration;
  action.setLoop(THREE.LoopOnce); action.clampWhenFinished = true; action.play();
  const frames = [], count = Math.round(length * FPS);
  for (let i = 0; i <= count; i++) {
    action.time = Math.min(length - 1e-4, i * length / count); mixer.update(0); root.updateMatrixWorld(true);
    for (const n of names) { at[n] = place(n); turn[n] = bones[n].getWorldQuaternion(new Q()).multiply(rest[n]); }
    const f = [], put = (q) => { const e = new THREE.Euler().setFromQuaternion(q, 'XYZ'); f.push(e.x, e.y, e.z); };
    const inside = (parent, q) => parent.clone().invert().multiply(q), chest = turn.Spine2;
    put(chest); put(inside(chest, turn.Head));
    for (const [side, sign] of [['Left', 1], ['Right', -1]]) {
      const upper = at[`${side}ForeArm`].clone().sub(at[`${side}Arm`]).normalize(), fore = at[`${side}Hand`].clone().sub(at[`${side}ForeArm`]).normalize();
      const bend = upper.angleTo(fore), across = fore.clone().addScaledVector(upper, -fore.dot(upper));
      // (which way his elbow faces: by how the arm folds; out straight, by how the bone itself is turned)
      const own = new V(0, 0, 1).applyQuaternion(turn[`${side}Arm`]), much = Math.min(1, bend / 0.35);
      const z = across.normalize().multiplyScalar(much).addScaledVector(own.addScaledVector(upper, -own.dot(upper)).normalize(), 1 - much).normalize();
      const y = upper.clone().negate(), x = y.clone().cross(z);
      put(inside(chest, new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))));
      f.push(-bend);
    }
    for (const side of ['Left', 'Right']) {
      const thigh = turn[`${side}UpLeg`], shin = inside(thigh, turn[`${side}Leg`]), foot = inside(turn[`${side}Leg`], turn[`${side}Foot`]);
      put(thigh);
      f.push(new THREE.Euler().setFromQuaternion(shin, 'XYZ').x, new THREE.Euler().setFromQuaternion(foot, 'XYZ').x);
    }
    put(turn.Hips);
    f.push(at.Hips.x * scale, at.Hips.z * scale);
    for (const side of ['Left', 'Right']) {
      const ahead = new V(0, 0, 1).applyQuaternion(turn[`${side}Foot`]), toes = new V(0, 0, 1).applyQuaternion(turn[`${side}ToeBase`]);
      const pitch = Math.asin(-ahead.y), under = {};
      rolled(pitch, under);
      const up = (at[`${side}Foot`].y - sole) * scale - (under.y - 0.08);
      f.push(at[`${side}Foot`].x * scale, at[`${side}Foot`].z * scale, up < STILL ? 0 : up - STILL, Math.atan2(ahead.x, ahead.z), pitch, Math.asin(-toes.y));
    }
    if (f.length !== CHANNELS) throw new Error(`${f.length} numbers a frame, not ${CHANNELS}`);
    frames.push(f);
  }
  return { frames };
}
