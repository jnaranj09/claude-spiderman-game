// Someone playing: he's sent swinging down made-up streets by the game's own controls, and every frame is written down.
// The same `seed` is the same play to the frame, in every version whose swinging is the same, so one can be laid beside another
import * as THREE from 'three/webgpu';
import * as SPIDER from './js/spiderman.js';
import * as LIMITS from '/today/js/joint-limits.js';
import { ThirdPersonControllerManager } from './js/controllers.js';

const DT = 1 / 60, ARM_OUT = 0.14; // (his arms are drawn that far out from hanging straight)
const CHEST = 1, ARMS = [['L', 1, 3, 4], ['R', -1, 5, 6]]; // side, sign, upper arm bone, forearm bone
const chances = (state) => () => (state = (state * 16807) % 2147483647) / 2147483647;
const round = (v) => Math.round(v * 100) / 100;

// Blocks of buildings of all heights either side of long avenues
function streets() {
  const blocks = [];
  for (let z = -1200; z < 4000; z += 80) for (let x = -400; x < 400; x += 100) {
    blocks.push({ minX: x + 15, maxX: x + 85, minZ: z, maxZ: z + 60, minY: 0, maxY: 40 + ((x * 7 + z * 13) % 70 + 70) % 70 });
  }
  return blocks;
}

function quatOf({ x, y, z }) {
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}
// An arm: [the way it points (3), the way its forearm folds (3), elbow's bend, past its reach, turned past where an elbow can be as far as
// that shows, and however little it shows], in degrees
function armOf(shoulder, elbow, side) {
  const limb = LIMITS.limbOf('shoulder', shoulder, elbow, side), past = LIMITS.limbPast('shoulder', limb);
  return [...limb.d.map(round), ...limb.f.map(round), Math.round(limb.bend), Math.round(past.reach), Math.round(past.turn), Math.round(LIMITS.turnPast('shoulder', limb.d, limb.f))];
}
// What he's doing, in a few words
function doing(ent) {
  const { web, state } = ent;
  if (state === 'swing' || web.phase !== 'none') {
    return (web.phase === 'attached' ? 'on web ' : 'shooting ') + (ent.second?.on ? `second:${ent.second.move}` : web.double ? 'double' : (web.surgeShare || 0) > 0.3 ? 'surge' : web.style);
  }
  if (state !== 'air') return state;
  return ent.flip < 1 ? `trick ${ent.trick}` : ent.zip.time >= 0 || ent.zip.anim >= 0 ? 'zip' : ent.gliding ? 'glide' : ent.diving ? 'dive' : ent.hop?.on ? 'hop' : `air ${ent.airStyle}`;
}

// Presses the buttons: swings from alternate hands mostly, with gaps, taps, both hands and second webs thrown in, and turns now and then
function thumbs(keys, ent, chance) {
  let until = 0, act = '', hand = 1, tap = 0;
  const web = (on) => { keys[(on > 0) ? 'webLeft' : 'webRight'] = true; };
  return (t) => {
    if (t >= until) {
      const which = chance();
      keys.up = keys.webLeft = keys.webRight = keys.web = keys.glide = false;
      keys.left = keys.right = keys.backward = 0;
      keys.forward = 1;
      tap = 0;
      if (ent.state !== 'air' && ent.state !== 'swing') {
        act = 'jump'; keys.up = true; until = t + 0.35;
        if (which < 0.6) { act = 'web'; keys.up = false; web(hand = -hand); until = t + 1.4; }
        if (ent.state === 'ground' && which > 0.9) { act = 'run'; keys.up = false; until = t + 0.8; }
      } else if (act === 'swing' || act === 'both' || act === 'web') {
        act = 'go'; until = t + (which < 0.55 ? 0.12 + chance() * 0.25 : which < 0.9 ? 0.4 + chance() * 0.6 : 1.2 + chance());
      } else {
        if (chance() >= 0.12) hand = -hand;
        act = which < 0.1 ? 'both' : which < 0.17 ? 'zip' : 'swing';
        until = t + (act === 'zip' ? 0.06 : 1 + chance() * 1.5);
        if (act === 'both') keys.webLeft = keys.webRight = true; else web(hand);
        if (act === 'swing' && chance() < 0.16) tap = t + 0.35 + chance() * 0.6;
      }
      if (chance() < 0.3) { const way = chance() < 0.5 ? 'left' : 'right'; keys[way] = 0.4 + chance() * 0.6; keys.forward = 1 - keys[way] * 0.5; }
    }
    if (tap && t > tap) keys[hand > 0 ? 'webRight' : 'webLeft'] = t < tap + 0.4;
  };
}

// `seconds` of it. Every frame: [time, doing, side of his web, time since it was shot, how far along its arc, trick's share, [each arm as it's
// drawn, in the pose it's going to, and on its way there, [held by a web, how much, swivelled by]], put somewhere else, zipping up his web].
// `each(frame, time, ent, row)` is called as they come
export async function play(seed, seconds, { scene = new THREE.Scene(), each } = {}) {
  // (the game's own chances and clock are kept apart from the renderer's, so that being filmed changes nothing)
  let clock = 0, luck = chances(seed * 104729);
  const inGame = (run) => {
    const { random } = Math, { now } = performance;
    Math.random = () => luck(); performance.now = () => clock;
    try { return run(); } finally { Math.random = random; performance.now = now; }
  };
  const keys = { forward: 0, backward: 0, left: 0, right: 0, up: false, down: false }, player = chances(seed * 7919);
  const controls = Object.assign(Object.create(ThirdPersonControllerManager.prototype), { colliders: streets(), _colliderCells: null, activeMode: 'spider', cameraYaw: 0, keys, getGroundHeight: () => 0 });
  const ent = inGame(() => SPIDER.createSpiderManEntity(scene)), press = thumbs(keys, ent, player), rows = [];
  luck = chances(seed * 104729);
  ent.position.set(0, 0, 0);
  const bone = (i) => new THREE.Quaternion(...ent.model.rig.pose.slice(i * 8, i * 8 + 4)), between = (a, b) => a.clone().invert().multiply(b).toArray();
  let grounded = 0;
  for (let frame = 0; frame < seconds * 60; frame++) {
    const t = frame * DT;
    clock = t * 1000;
    press(t);
    try { inGame(() => { SPIDER.updateSpiderMan(controls, ent, DT); SPIDER.updateSpiderManVisuals(ent, DT, true); }); } catch (error) { return { rows, stopped: error.stack.slice(0, 400) }; }
    // Off the end of the street, or too long on the ground or a wall: back up in the air
    grounded = ent.state === 'air' || ent.state === 'swing' ? 0 : grounded + DT;
    const moved = ent.position.z > 3500 || Math.abs(ent.position.x) > 380 || grounded > 1.6;
    if (moved) {
      grounded = 0;
      ent.position.set(Math.round(ent.position.x / 100) * 100 % 300, 55 + player() * 25, ent.position.z > 3000 ? 0 : ent.position.z + 20);
      ent.velocity.set(0, 4, 22);
      ent.heading = 0; ent.state = 'air'; ent.web.phase = 'none';
    }
    const target = globalThis.__target, out = new THREE.Vector3(0, 0, 1), chest = bone(CHEST);
    const arms = ARMS.map(([name, side, upper, fore], i) => {
      const slant = new THREE.Quaternion().setFromAxisAngle(out, side * ARM_OUT), arm = bone(upper).multiply(slant), forearm = bone(fore).multiply(slant), aim = ent.armAim.each[i];
      return [armOf(between(chest, arm), between(arm, forearm), side), armOf(quatOf(target[`sh${name}`]), quatOf(target[`el${name}`]), side), armOf(quatOf(ent.pose[`sh${name}`]), quatOf(ent.pose[`el${name}`]), side), [aim.held ? 1 : 0, round(aim.weight), round(aim.roll || 0)]];
    });
    const row = [Math.round(t * 1000) / 1000, doing(ent), ent.web.side || 1, round(ent.web.shotTime || 0), round(ent.web.arc || 0), round(ent.flip), arms, moved ? 1 : 0, round(ent.web.surge || 0)];
    rows.push(row);
    if (each) await each(frame, t, ent, row);
  }
  return { rows };
}
export { THREE };
