import * as THREE from 'three/webgpu';
import { HERO_BODY, PERSON_BONES as BONE, WAIST_HELPER, heroBind } from './pedestrians.js';
import { HERO_HAND, HERO_MESH, HERO_MESH_POSE } from './hero-mesh.js';
import { HERO_POINTS, HERO_SCULPT, HERO_SHAPE, HERO_SHAPE_DEFAULT, movePoints, pullPoints, raisedShoulder, drawnChest, shapePoints, shapedShoulder, skinHalf, unpackMoves } from './hero-shape.js';

// js/hero-body.js
// Spider-Man's body: one skin, an artist's, made ours by tools/build-hero-body.mjs, on the city people's skeleton and 37 bones more.
//
// The skeleton's joints each turn in one place, and a skin shared between the two bones that meet there caves in as they
// fold (a cardboard tube's elbow). So at every joint there's one bone more, turning half as far as the joint does: the
// skin goes over from the one to the other by way of it, and bends in a curve. Two joints are more than one in a body:
// - his neck bends all along its length: it leans from its root, and his skull tips on top of it (a head turned about one
//   point, as the city's people's is, folds the back of his neck in and draws his chin into his throat);
// - an arm that's swung also rolls about its own length, up to half a turn, and his shoulder's cap takes none of that:
//   it swings with the arm, and the roll comes in down to his elbow, over two bones (all of it at the shoulder wrings
//   the skin there: a knob behind, a dip before his biceps). His collarbone carries the whole of it to where he reaches.
// And his hands, which the city's people
// don't have bones for: a wrist, and two for every finger (HANDS: the shapes they take).

const HERO_BONES = 52;
const HANGING = 0.14; // rad: how far out his arms hang, standing (pedestrians.js: ARM_BIND_ABDUCTION)
const SIDES = [1, -1];
const HALF = [ // [the bone, the ones it turns halfway between]
  [18, BONE.UPPER_ARM_L, BONE.FOREARM_L], [19, BONE.UPPER_ARM_R, BONE.FOREARM_R],
  [20, BONE.THIGH_L, BONE.SHIN_L], [21, BONE.THIGH_R, BONE.SHIN_R],
  [22, BONE.PELVIS, BONE.THIGH_L], [23, BONE.PELVIS, BONE.THIGH_R]
];
// Neck: the bone, its root (m, standing), where his skull tips on it (from the skeleton's head joint), and the share of the
// turn from his chest to his head that it takes; and how much less of one backwards: looking ahead from a crouch, a neck
// goes on forward where the spine points, and it's the skull that tips up
const NECK = 24, NECK_ROOT = new THREE.Vector3(0, 1.45, -0.032), SKULL = new THREE.Vector3(0, 0.05, 0), NECK_SHARE = 0.5, NECK_AHEAD = 0.4;
// (up to there, rad: looking further up than that the neck has to bend back too)
const NECK_GIVES = 0.44;
// The back of it, under his skull. As he looks up it's folded in there, skull onto neck; what a neck has inside (muscle, and
// skin with nowhere to go) fills that out. So does this bone, his neck's own moved out: [from how far back his head's tipped
// (rad), how far out at most (m), over how much further], and the way out. The skin there goes 0.45 with it, at the most
const NAPE = 51, NAPE_FILL = [0.25, 0.0225, 0.11], NAPE_WAY = new THREE.Vector3(0, -0.9647, -0.2633);
function napeFill(back) {
  const over = Math.max(0, back - NAPE_FILL[0]);
  return NAPE_FILL[1] * (1 - Math.exp(-over * over / (over + 0.06) / NAPE_FILL[2]));
}
// Shoulders: [halfway from his chest to the cap, the cap, below it] for each arm, and the shares of the arm's roll in the last two
const SHOULDERS = [[15, 47, 49], [16, 48, 50]], ROLL = [0.3, 0.65];
const SHRUG = 0.025, SETTLE = 0.022; // m
// How far his collarbones carry his shoulder joints with his arms (m), as in the artist's animation clips (Quaternius'
// Universal Animation Library, every frame of it): hardly at all for an arm that hangs or swings, 5 to 9 cm forward on a
// broader man for one that really reaches, most for one that reaches across him, back a little for one behind him.
// (Theirs go out a little too. His chest's slimmer, and that would open a gap between it and his arm: they come in)
const COLLARBONE = { forward: 0.045, across: 0.025, in: 0.008, up: 0.02, upIn: 0.012, back: 0.018 };
function collarbone(side, way, out) {
  const ahead = smooth(0.3, 1, way.z), over = smooth(0.2, 1, way.y);
  const C = COLLARBONE, across = ahead * smooth(0.1, 0.7, -way.x * side);
  return out.set(-side * (C.in * (ahead + across) + C.upIn * over), C.up * over, C.forward * ahead + C.across * across - C.back * smooth(0.3, 1, -way.z));
}
const SCULPTED = -Math.cos(HERO_MESH_POSE.arm); // how high (-1 .. 1) his arms point in the pose he was sculpted in
// The way each arm points as he was sculpted, and the middle of all the ways it ever does. An arm that swings straight
// from the one way to another hasn't rolled; but straight across from where it was sculpted there's no telling which way
// it went round, so towards there it's taken to have gone by way of the middle (that leaves only behind his back untold)
const ARM_WAY = SIDES.map((side) => new THREE.Vector3(side * Math.sin(HERO_MESH_POSE.arm), SCULPTED, 0));
const REACH_WAY = SIDES.map((side) => new THREE.Vector3(side * 0.6, 0.35, 0.7).normalize());
const TO_REACH = SIDES.map((_, k) => new THREE.Quaternion().setFromUnitVectors(ARM_WAY[k], REACH_WAY[k]));
const HAND = 25, FINGERS = 27; // (left & right wrists; then the left hand's ten, thumb first, and the right's)

// The shapes of a hand: the wrist (bent back, positive), then each finger from the thumb: how far it's curled at its
// root and further out (rad), and how far it's spread from the middle one
const HANDS = {
  relaxed: [0.05, [0.15, 0.2, 0], [0.28, 0.38, 0], [0.36, 0.46, 0], [0.44, 0.52, 0], [0.5, 0.56, 0]],
  // in the air: easy, the fingers a little apart
  open: [0.12, [-0.02, 0.15, 0], [0.08, 0.26, 0.08], [0.18, 0.34, 0.02], [0.22, 0.36, -0.05], [0.2, 0.34, -0.13]],
  // jogging and running: an easy fist, not a tight one
  loose: [0.03, [0.85, 0.65, 0], [1.14, 1.32, 0], [1.22, 1.4, 0], [1.27, 1.42, 0], [1.3, 1.4, 0]],
  // holding on to a web
  grip: [0.12, [0.95, 0.75, 0], [1.3, 1.5, 0], [1.38, 1.55, 0], [1.42, 1.55, 0], [1.45, 1.5, 0]],
  // shooting one: the two middle fingers on the button in his palm
  web: [0.45, [-0.25, 0.05, 0], [-0.05, 0.12, 0.1], [1.2, 1.45, 0], [1.25, 1.45, 0], [0, 0.15, -0.16]],
  // flat on a wall or the ground, or thrown wide
  splay: [0.1, [-0.2, 0.1, 0], [-0.05, 0.14, 0.13], [-0.05, 0.16, 0.02], [-0.05, 0.16, -0.1], [0, 0.16, -0.22]]
};
const HAND_NAMES = Object.keys(HANDS);

const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
const _axis = new THREE.Vector3(), _way = new THREE.Vector3();
const _qc = new THREE.Quaternion(), _arm = new THREE.Quaternion(), _swing = new THREE.Quaternion();
const vec = (a) => new THREE.Vector3(...a);
const wristAt = vec(HERO_HAND.wrist), across = vec(HERO_HAND.across), palm = vec(HERO_HAND.palm);
const fingers = HERO_HAND.fingers.map((f) => ({ root: vec(f.root), middle: vec(f.middle), curl: vec(f.curl) }));
// (where they are in the shape he's in: his wrists as far out as his shoulders, his fingers as long as his hands are big)
function shapeHandJoints() {
  const out = shapedShoulder(HERO_SHAPE, HERO_BODY.armRoot) - HERO_BODY.armRoot, wrist = vec(HERO_HAND.wrist);
  const place = (at, from) => { at.fromArray(from).sub(wrist).multiplyScalar(HERO_SHAPE.hand).add(wrist); at.x += out; };
  place(wristAt, HERO_HAND.wrist);
  HERO_HAND.fingers.forEach((f, i) => { place(fingers[i].root, f.root); place(fingers[i].middle, f.middle); });
}
shapeHandJoints();
// The rig's joints for the shape he's in (see PersonRig's `bind`)
function heroJoints() {
  const joints = heroBind({ armRoot: shapedShoulder(HERO_SHAPE, HERO_BODY.armRoot) });
  joints[BONE.HEAD].y += HERO_SHAPE.neckHeight;
  for (const toe of [BONE.TOE_L, BONE.TOE_R]) joints[toe].z *= HERO_SHAPE.footLength; // (his toes bend where his foot now does)
  return joints;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// How far a turn goes about an axis (rad, -PI .. PI)
const rollOf = (q, axis) => { const r = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w); return r > Math.PI ? r - 2 * Math.PI : r < -Math.PI ? r + 2 * Math.PI : r; };
const mirrored = (q) => q.set(q.x, -q.y, -q.z, q.w);

// The bones' transforms from the posed skeleton (`rig`), all of them from where he'd be standing with his arms hanging.
// `waist`: how far the small of his back turns from his hips (or null: halfway to his chest). `hands`: for each hand,
// how much of each of HANDS it's in (a list, in their order, adding up to 1). `laid`: for each hand, if it's laid on
// something, how it's turned in the world (`turn`), whatever its forearm does, and the share it is (see layHand)
function writeHeroBones(rig, waist, hands, out, laid = null) {
  const a = rig.pose;
  const turned = (b, q) => q.set(a[b * 8], a[b * 8 + 1], a[b * 8 + 2], a[b * 8 + 3]);
  // a bone turned by `q`, with the joint of bone `b` where the skeleton has it
  const about = (matrix, b, q) => {
    const o = b * 8, s = a[o + 7];
    _t.copy(rig.bind[b]).multiplyScalar(s);
    _v.copy(_t).applyQuaternion(turned(b, _qb));
    _v.x += a[o + 4]; _v.y += a[o + 5]; _v.z += a[o + 6];
    matrix.compose(_v.sub(_t.applyQuaternion(q)), q, _one.setScalar(s));
  };
  for (let b = 0; b < 15; b++) {
    const o = b * 8;
    out[b].compose(_t.set(a[o + 4], a[o + 5], a[o + 6]), turned(b, _q), _one.setScalar(a[o + 7]));
  }
  for (const [b, from, to] of HALF) about(out[b], to, turned(from, _q).slerp(turned(to, _qa), 0.5));
  // His neck, from its root, and his head on it
  {
    const s = a[BONE.CHEST * 8 + 7], chest = out[BONE.CHEST], skull = _axis.copy(rig.bind[BONE.HEAD]).add(SKULL);
    turned(BONE.CHEST, _q); turned(BONE.HEAD, _qa);
    const back = Math.asin(Math.min(1, Math.max(0, -_v.set(0, 1, 0).applyQuaternion(_qa).applyQuaternion(_qb.copy(_q).invert()).z)));
    _q.slerp(_qa, NECK_SHARE).multiply(_qb.setFromAxisAngle(_v.set(1, 0, 0), NECK_AHEAD * (back < NECK_GIVES ? back : NECK_GIVES + 0.15 * (1 - Math.exp((NECK_GIVES - back) / 0.15)))));
    _v.copy(NECK_ROOT).applyMatrix4(chest).sub(_t.copy(NECK_ROOT).multiplyScalar(s).applyQuaternion(_q));
    out[NECK].compose(_v, _q, _one.setScalar(s));
    out[NAPE].compose(_v.add(_t.copy(NAPE_WAY).applyQuaternion(_q).multiplyScalar(s * napeFill(back) / 0.45)), _q, _one);
    _v.copy(skull).applyMatrix4(out[NECK]).sub(_t.copy(skull).multiplyScalar(s).applyQuaternion(_qa));
    out[BONE.HEAD].compose(_v, _qa, _one);
  }
  // His shoulders
  for (let k = 0; k < 2; k++) {
    const arm = k ? BONE.UPPER_ARM_R : BONE.UPPER_ARM_L, chest = turned(BONE.CHEST, _qc), [half, cap, below] = SHOULDERS[k];
    // (from his chest: how the arm's turned since he was sculpted, the way it points, how it swung there, and its roll)
    _arm.copy(chest).invert().multiply(turned(arm, _q)).multiply(_q.setFromAxisAngle(_axis.set(0, 0, 1), -(k ? -1 : 1) * (HERO_MESH_POSE.arm - HANGING)));
    const way = _way.copy(ARM_WAY[k]).applyQuaternion(_arm);
    if (out.raised) { out.raised[k] = raisedBy(way); out.raised[2 + k] = drawnBy(way); }
    _swing.setFromUnitVectors(ARM_WAY[k], way);
    const across = smooth(-0.3, 0.4, -way.dot(ARM_WAY[k]));
    if (across) _swing.multiply(_qa.setFromAxisAngle(ARM_WAY[k], across * rollOf(_q.copy(_swing).invert().multiply(_qa.setFromUnitVectors(REACH_WAY[k], way)).multiply(TO_REACH[k]), ARM_WAY[k])));
    // (near half a turn, where one way round becomes the other, so that neither bone jumps: none of it, and all of it)
    const roll = rollOf(_q.copy(_swing).invert().multiply(_arm), ARM_WAY[k]), round = smooth(2.1, Math.PI, Math.abs(roll));
    about(out[half], arm, _q.identity().slerp(_swing, 0.5).premultiply(chest));
    about(out[cap], arm, _q.copy(chest).multiply(_swing).multiply(_qa.setFromAxisAngle(ARM_WAY[k], roll * ROLL[0] * (1 - round))));
    about(out[below], arm, _q.copy(chest).multiply(_swing).multiply(_qa.setFromAxisAngle(ARM_WAY[k], roll * (ROLL[1] + (1 - ROLL[1]) * round))));
    // (over his collarbones, his shoulder rises with an arm that goes up over it, and settles in as it comes down)
    const up = Math.min(1, Math.max(0, way.y + 0.1)), down = Math.min(1, Math.max(0, (SCULPTED - way.y) / (1 + SCULPTED)));
    _v.set((k ? 1 : -1) * (SHRUG * 0.3 * up + SETTLE * down), SHRUG * up - SETTLE * 0.7 * down, 0).applyQuaternion(chest);
    const e = out[half].elements;
    e[12] += _v.x; e[13] += _v.y; e[14] += _v.z;
  }
  turned(BONE.PELVIS, _q);
  if (waist) _q.multiply(waist); else _q.slerp(turned(BONE.CHEST, _qa), 0.5);
  about(out[WAIST_HELPER], BONE.CHEST, _q);

  for (let k = 0; k < 2; k++) {
    const fore = out[k ? BONE.FOREARM_R : BONE.FOREARM_L], share = hands[k];
    const mix = (at) => { let v = 0; for (let i = 0; i < HAND_NAMES.length; i++) if (share[i]) v += share[i] * at(HANDS[HAND_NAMES[i]]); return v; };
    // each on the one before it: a turn about its joint
    const joint = (b, on, at) => {
      if (k) { mirrored(_q); _t.set(-at.x, at.y, at.z); } else _t.copy(at);
      _v.copy(_t).sub(_axis.copy(_t).applyQuaternion(_q));
      out[b].multiplyMatrices(on, _m.compose(_v, _q, _one.setScalar(1)));
    };
    _q.setFromAxisAngle(across, mix((h) => h[0]));
    if (laid && laid[k].share > 0) {
      turned(k ? BONE.FOREARM_R : BONE.FOREARM_L, _qa).invert().multiply(laid[k].turn);
      _q.slerp(k ? mirrored(_qa) : _qa, laid[k].share);
    }
    const hand = out[HAND + k];
    joint(HAND + k, fore, wristAt);
    fingers.forEach((f, i) => {
      const b = FINGERS + k * 10 + i * 2;
      _q.setFromAxisAngle(palm, mix((h) => h[i + 1][2])).multiply(_qa.setFromAxisAngle(f.curl, mix((h) => h[i + 1][0])));
      joint(b, hand, f.root);
      _q.setFromAxisAngle(f.curl, mix((h) => h[i + 1][1]));
      joint(b + 1, out[b], f.middle);
    });
  }
}
const _m = new THREE.Matrix4();
// How a hand (0 his left, 1 his right) is turned, laid palm down on a surface (`down`: the way into it), its fingers
// pointing `ahead` along it (unit vectors, square to each other); and where its wrist is on a posed skeleton
const HAND_LONG = wristAt.clone().sub(fingers[2].root).addScaledVector(palm, -wristAt.clone().sub(fingers[2].root).dot(palm)).normalize().negate();
const _laidFrom = [0, 1].map((k) => {
  const down = palm.clone().normalize(), ahead = HAND_LONG.clone();
  if (k) { down.x *= -1; ahead.x *= -1; }
  return new THREE.Matrix4().makeBasis(down, ahead, new THREE.Vector3().crossVectors(down, ahead)).transpose();
});
function layHand(k, down, ahead, out) {
  return out.setFromRotationMatrix(_m.makeBasis(down, ahead, _v.crossVectors(down, ahead)).multiply(_laidFrom[k]));
}
function wristOf(rig, k, out) {
  const a = rig.pose, o = (k ? BONE.FOREARM_R : BONE.FOREARM_L) * 8;
  out.copy(wristAt);
  if (k) out.x *= -1;
  out.applyQuaternion(_q.set(a[o], a[o + 1], a[o + 2], a[o + 3])).multiplyScalar(a[o + 7]);
  out.x += a[o + 4]; out.y += a[o + 5]; out.z += a[o + 6];
  return out;
}
// All of one of HANDS, for writeHeroBones
const handShare = (name) => HAND_NAMES.map((n) => (n === name ? 1 : 0));

const PART = { BODY: 0, LEG: 1, SHOE: 2, ARM: 3, HAND: 4, HEAD: 5 };
const SHOULDER_Y = 1.43, SHOULDER_Z = -0.015, HIP_X = 0.09, HIP_Y = 0.92;

/**
 * His skin, in the pose it was sculpted in (arms out, feet apart). For the suit's paint (suitPattern), every point also
 * has the part it's of (skin.w), where it is when he stands with his arms hanging (paint), and which way it is from the
 * middle of its limb (extra).
 */
let shared = null;
function heroGeometry() {
  if (shared) return shared;
  const bytes = Uint8Array.from(atob(HERO_MESH), (c) => c.charCodeAt(0)), view = new DataView(bytes.buffer);
  const n = view.getUint32(0, true), m = view.getUint32(4, true);
  const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), paint = new Float32Array(n * 3);
  const extra = new Float32Array(n * 3), skin = new Float32Array(n * 4), skinWeight = new Float32Array(n * 4);
  const skinIndex = new Uint16Array(n * 4), index = new Uint16Array(m);
  const middle = (y) => { // of his trunk, front to back
    const T = HERO_BODY.torso;
    let i = 0;
    while (i < T.length - 2 && y < T[i + 1][0]) i++;
    const t = Math.min(1, Math.max(0, (y - T[i][0]) / (T[i + 1][0] - T[i][0])));
    return T[i][4] + (T[i + 1][4] - T[i][4]) * t;
  };
  for (let v = 0; v < n; v++) {
    const o = 8 + v * 18, p = [0, 1, 2].map((q) => view.getInt16(o + q * 2, true) / 16000), part = bytes[o + 9];
    position.set(p, v * 3);
    normal.set([0, 1, 2].map((q) => view.getInt8(o + 6 + q) / 127), v * 3);
    for (let q = 0; q < 4; q++) { skinIndex[v * 4 + q] = bytes[o + 10 + q]; skinWeight[v * 4 + q] = bytes[o + 14 + q] / 255; }
    skin[v * 4 + 3] = part;
    const side = p[0] < 0 ? -1 : 1;
    // turned back about its joint to hanging
    const back = (jx, jy, angle) => {
      const x = p[0] * side - jx, y = p[1] - jy, c = Math.cos(angle), s = Math.sin(angle);
      return [(jx + c * x + s * y) * side, jy - s * x + c * y, p[2]];
    };
    let at = p;
    if (part === PART.ARM || part === PART.HAND) {
      const root = HERO_BODY.armRoot;
      at = back(root, SHOULDER_Y, HERO_MESH_POSE.arm - HANGING);
      const [s, c] = [Math.sin(HANGING), Math.cos(HANGING)];
      const down = (at[0] * side - root) * s - (at[1] - SHOULDER_Y) * c; // how far down his arm
      extra.set([at[0] - side * (root + s * down), at[2] - SHOULDER_Z, Math.min(1, Math.max(0, ALONG(down)))], v * 3);
    } else if (part === PART.LEG || part === PART.SHOE) {
      at = back(HIP_X, HIP_Y, HERO_MESH_POSE.leg);
      extra.set([at[0] - side * HIP_X, at[2], 0], v * 3);
    } else extra.set([p[0], p[2] - middle(p[1]), 0], v * 3);
    paint.set(at, v * 3);
  }
  // (on his trunk, the last of `extra`: how near the seam with his arm it is, 1 on it to 0 at 7 cm: the paint of the two meets there)
  const key = (v) => `${position[v * 3]},${position[v * 3 + 1]},${position[v * 3 + 2]}`, arms = new Set(), seam = [];
  for (let v = 0; v < n; v++) if (skin[v * 4 + 3] === PART.ARM) arms.add(key(v));
  for (let v = 0; v < n; v++) if (skin[v * 4 + 3] === PART.BODY && arms.has(key(v))) seam.push(v);
  for (let v = 0; v < n; v++) {
    if (skin[v * 4 + 3] !== PART.BODY) continue;
    let near = 1;
    for (const s of seam) near = Math.min(near, Math.hypot(position[v * 3] - position[s * 3], position[v * 3 + 1] - position[s * 3 + 1], position[v * 3 + 2] - position[s * 3 + 2]) / 0.07);
    extra[v * 3 + 2] = 1 - smooth(0, 1, near);
  }
  for (let i = 0; i < m; i++) index[i] = view.getUint16(8 + n * 18 + i * 2, true);
  const geometry = new THREE.BufferGeometry();
  const set = (name, array, size) => geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  set('position', position, 3); set('normal', normal, 3); set('paint', paint, 3); set('extra', extra, 3); set('skin', skin, 4);
  set('skinIndex', skinIndex, 4); set('skinWeight', skinWeight, 4);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  shared = geometry;
  shapeGeometry();
  flexMuscles(geometry);
  geometry.computeBoundingSphere();
  return geometry;
}

// How his skin changes as his left arm, and his right, is raised (see raisedShoulder), and then as each is drawn back (see
// drawnChest): four shapes the graphics chip adds to his own before the bones move it, each by its arm's share (`raised`, from
// writeHeroBones)
function flexMuscles(geometry) {
  const at = geometry.getAttribute('position').array, index = geometry.index.array, was = facing(at, index);
  const frame = { ...HERO_MESH_POSE, root: shapedShoulder(HERO_SHAPE, HERO_BODY.armRoot) }, attribute = (array) => new THREE.BufferAttribute(array, 3);
  const moves = [...SIDES.map((side) => raisedShoulder(at, side, frame)), ...SIDES.map((side) => drawnChest(at, side))];
  geometry.morphAttributes.position = moves.map(attribute);
  geometry.morphAttributes.normal = moves.map((by) => attribute(facing(at.map((x, i) => x + by[i]), index).map((x, i) => x - was[i])));
  geometry.morphTargetsRelative = true;
}
// How raised an arm is, for that, from the way it points (from his chest): not at all hanging, all of it by the time it's level,
// a little less overhead (there his shoulder blade does the rest of the lifting)
const raisedBy = (way) => smooth(-0.88, -0.1, way.y) * (1 - 0.4 * smooth(0.4, 1, way.y)) * HERO_SHAPE.shoulderFlex;
// ...and how drawn back: how far behind him it points, and out to his side, which stretches his chest too, if less. Not hanging,
// nor forward; nor low behind him, which leaves his ribs where they are (or his chest would pump with every stride he runs)
const drawnBy = (way) => smooth(0.22, 0.72, 0.35 * Math.abs(way.x) - way.z) * smooth(-0.7, -0.3, way.y) * HERO_SHAPE.chestFlex;

// Which way the surface faces at every point (points in the same place, all alike)
let welded = null;
function facing(at, index) {
  if (!welded) {
    const seen = new Map();
    welded = Uint32Array.from({ length: at.length / 3 }, (_, v) => {
      const key = `${at[v * 3]},${at[v * 3 + 1]},${at[v * 3 + 2]}`;
      if (!seen.has(key)) seen.set(key, v);
      return seen.get(key);
    });
  }
  const sum = new Float32Array(at.length), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < index.length; t += 3) {
    a.fromArray(at, index[t] * 3); b.fromArray(at, index[t + 1] * 3).sub(a); c.fromArray(at, index[t + 2] * 3).sub(a);
    b.cross(c);
    for (let q = 0; q < 3; q++) { const o = welded[index[t + q]] * 3; sum[o] += b.x; sum[o + 1] += b.y; sum[o + 2] += b.z; }
  }
  const out = new Float32Array(at.length);
  for (let v = 0; v < welded.length; v++) a.fromArray(sum, welded[v] * 3).normalize().toArray(out, v * 3);
  return out;
}
// His skin put in the shape of HERO_SHAPE. (Its normals were taken from the sculpture itself, finer than its triangles
// can tell: they're turned by as much as the triangles have)
let sculpted = null, moves = null; // (moves: HERO_SCULPT's, unpacked)
// ...as he was sculpted: his points (`at`), and the places on one half of them
function heroSkin() {
  heroGeometry();
  if (!sculpted) keepSculpted();
  return sculpted;
}
function keepSculpted() {
  const at = shared.getAttribute('position').array.slice();
  sculpted = { at, normals: shared.getAttribute('normal').array.slice(), facing: facing(at, shared.index.array), half: skinHalf(at), paint: shared.getAttribute('paint').array.slice() };
}
function shapeGeometry() {
  const position = shared.getAttribute('position'), normal = shared.getAttribute('normal'), index = shared.index.array;
  if (!sculpted) {
    if (!HERO_POINTS.length && !HERO_SCULPT.moves && Object.keys(HERO_SHAPE).every((k) => HERO_SHAPE[k] === HERO_SHAPE_DEFAULT[k])) return;
    keepSculpted();
  }
  position.array.set(shapePoints(sculpted.at, shared.getAttribute('skinIndex').array, shared.getAttribute('skinWeight').array, HERO_SHAPE,
    { ...HERO_MESH_POSE, root: HERO_BODY.armRoot }));
  pullPoints(sculpted.at, position.array, HERO_POINTS);
  if (!moves && HERO_SCULPT.moves) moves = unpackMoves(HERO_SCULPT.moves, sculpted.half.first.length);
  if (moves) {
    movePoints(sculpted.half, position.array, moves);
    // (the suit's cut to him as he's sculpted: the lines across his trunk stay level, where paint stuck to his skin would go up
    // and down with it. Beside his arms it keeps to them)
    const paint = shared.getAttribute('paint'), extra = shared.getAttribute('extra').array, part = shared.getAttribute('skin').array;
    for (let v = 0; v < position.count; v++) {
      if (part[v * 4 + 3] === PART.BODY) paint.array[v * 3 + 1] = sculpted.paint[v * 3 + 1] + moves[sculpted.half.of[v] * 3 + 1] * (1 - extra[v * 3 + 2]);
    }
    paint.needsUpdate = true;
  }
  const now = facing(position.array, index);
  for (let v = 0; v < position.count; v++) {
    _v.fromArray(sculpted.normals, v * 3).add(_t.fromArray(now, v * 3)).sub(_t.fromArray(sculpted.facing, v * 3)).normalize().toArray(normal.array, v * 3);
  }
  position.needsUpdate = normal.needsUpdate = true;
}
// Changes his shape (for the editor: whoever has him posed binds him again, with bindHero). `by`: how far each place on half of
// him is moved (see skinHalf)
function setHeroShape(shape, points = null, by = null) {
  for (const key in HERO_SHAPE) if (Number.isFinite(shape[key])) HERO_SHAPE[key] = shape[key];
  if (points) HERO_POINTS.splice(0, HERO_POINTS.length, ...points);
  if (by) moves = by;
  shapeHandJoints();
  if (shared) shapeGeometry();
}
// Puts him in another body altogether, and gives his new skin (heroGeometry's from here on): a new one, as the graphics chip
// keeps what flexMuscles makes for as long as a geometry lasts. Whoever has him posed binds him again, with bindHero, and
// disposes of the old one. `sculpt`: as HERO_SCULPT's moves
function changeHeroBody(shape, sculpt) {
  const { half } = heroSkin();
  shared = shared.clone();
  setHeroShape(shape, [], unpackMoves(sculpt, half.first.length));
  flexMuscles(shared);
  shared.computeBoundingSphere();
  return shared;
}
// How much of the arm's length is above a point `d` m down it, as the suit's settings count it (they were made on a
// sleeve that began in the middle of his shoulder: the way out to its side counts too)
const ALONG = (d) => (d + 0.022) / 0.572;

// His bones, to be posed by writeHeroBones into `matrices` (each bone's matrixWorld), and bound to the pose he was
// sculpted in: `rig` is posed in it for the purpose
function heroSkeleton(rig) {
  const bones = Array.from({ length: HERO_BONES }, () => {
    const bone = new THREE.Bone();
    bone.matrixAutoUpdate = bone.matrixWorldAutoUpdate = false; // outside the scene graph
    return bone;
  });
  const matrices = bones.map((b) => b.matrixWorld), skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  matrices.raised = [0, 0, 0, 0]; // (each arm's shares of flexMuscles, raised and then drawn back: his meshes' morphTargetInfluences)
  bindHero(rig, skeleton);
  return { skeleton, matrices };
}
function bindHero(rig, skeleton) {
  const zero = () => ({ x: 0, y: 0, z: 0 }), pose = {};
  for (const name of ['spine', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'ftL', 'hipR', 'knR', 'ftR']) pose[name] = zero();
  SIDES.forEach((side, k) => { pose[k ? 'shR' : 'shL'].z = side * HERO_MESH_POSE.arm; pose[k ? 'hipR' : 'hipL'].z = side * HERO_MESH_POSE.leg; });
  rig.collarbone = null;
  rig.poseFK(new THREE.Quaternion(), rig.bind[BONE.PELVIS].clone(), pose);
  const matrices = skeleton.bones.map((b) => b.matrixWorld), open = HAND_NAMES.map(() => 0);
  writeHeroBones(rig, null, [open, open], matrices); // (no hand's shape at all: as sculpted, flat)
  matrices.forEach((m, b) => skeleton.boneInverses[b].copy(m).invert());
  rig.collarbone = collarbone;
}

export { HAND_NAMES, HANDS, HERO_BONES, bindHero, changeHeroBody, handShare, heroGeometry, heroJoints, heroSkeleton, heroSkin, layHand, setHeroShape, wristOf, writeHeroBones };
