import * as THREE from 'three/webgpu';
import { HERO_BODY, PERSON_BONES as BONE, WAIST_HELPER, heroBind } from './pedestrians.js';
import { HERO_HAND, HERO_MESH, HERO_MESH_POSE } from './hero-mesh.js';
import { HERO_SHAPE, HERO_SHAPE_DEFAULT, shapePoints, shapedShoulder } from './hero-shape.js';

// js/hero-body.js
// Spider-Man's body: one skin, an artist's, made ours by tools/build-hero-body.mjs, on the city people's skeleton and 32 bones more.
//
// The skeleton's joints each turn in one place, and a skin shared between the two bones that meet there caves in as they
// fold (a cardboard tube's elbow). So at every joint there's one bone more, turning half as far as the joint does: the
// skin goes over from the one to the other by way of it, and bends in a curve. And his hands, which the city's people
// don't have bones for: a wrist, and two for every finger (HANDS: the shapes they take).

const HERO_BONES = 47;
const SIDES = [1, -1];
const HALF = [ // [the bone, the ones it turns halfway between]
  [15, BONE.CHEST, BONE.UPPER_ARM_L], [16, BONE.CHEST, BONE.UPPER_ARM_R],
  [18, BONE.UPPER_ARM_L, BONE.FOREARM_L], [19, BONE.UPPER_ARM_R, BONE.FOREARM_R],
  [20, BONE.THIGH_L, BONE.SHIN_L], [21, BONE.THIGH_R, BONE.SHIN_R],
  [22, BONE.PELVIS, BONE.THIGH_L], [23, BONE.PELVIS, BONE.THIGH_R],
  [24, BONE.CHEST, BONE.HEAD]
];
const SHRUG = 0.04, SETTLE = 0.022; // m
const SCULPTED = -Math.cos(HERO_MESH_POSE.arm); // how high (-1 .. 1) his arms point in the pose he was sculpted in
const HAND = 25, FINGERS = 27; // (left & right wrists; then the left hand's ten, thumb first, and the right's)

// The shapes of a hand: the wrist (bent back, positive), then each finger from the thumb: how far it's curled at its
// root and further out (rad), and how far it's spread from the middle one
const HANDS = {
  relaxed: [0.05, [0.15, 0.2, 0], [0.28, 0.38, 0], [0.36, 0.46, 0], [0.44, 0.52, 0], [0.5, 0.56, 0]],
  // in the air: easy, the fingers a little apart
  open: [0.12, [-0.02, 0.15, 0], [0.08, 0.26, 0.08], [0.18, 0.34, 0.02], [0.22, 0.36, -0.05], [0.2, 0.34, -0.13]],
  // running: loosely closed
  loose: [0, [0.55, 0.45, 0], [0.75, 1.0, 0], [0.85, 1.1, 0], [0.92, 1.15, 0], [0.98, 1.15, 0]],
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
const _axis = new THREE.Vector3();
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
  return joints;
}
const mirrored = (q) => q.set(q.x, -q.y, -q.z, q.w);

// The bones' transforms from the posed skeleton (`rig`), all of them from where he'd be standing with his arms hanging.
// `waist`: how far the small of his back turns from his hips (or null: halfway to his chest). `hands`: for each hand,
// how much of each of HANDS it's in (a list, in their order, adding up to 1)
function writeHeroBones(rig, waist, hands, out) {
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
  // (his shoulder rises with an arm that goes up over it, and settles in as it comes down to his side)
  turned(BONE.CHEST, _qb).invert();
  for (let k = 0; k < 2; k++) {
    _v.set(0, -1, 0).applyQuaternion(turned(k ? BONE.UPPER_ARM_R : BONE.UPPER_ARM_L, _q)).applyQuaternion(_qb);
    const up = Math.min(1, Math.max(0, _v.y + 0.1)), down = Math.min(1, Math.max(0, (SCULPTED - _v.y) / (1 + SCULPTED)));
    _v.set((k ? 1 : -1) * (SHRUG * 0.3 * up + SETTLE * down), SHRUG * up - SETTLE * 0.7 * down, 0).applyQuaternion(turned(BONE.CHEST, _q));
    const e = out[15 + k].elements;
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
// All of one of HANDS, for writeHeroBones
const handShare = (name) => HAND_NAMES.map((n) => (n === name ? 1 : 0));

const PART = { BODY: 0, LEG: 1, SHOE: 2, ARM: 3, HAND: 4, HEAD: 5 };
const HANGING = 0.14; // rad: how far out his arms hang, standing (pedestrians.js: ARM_BIND_ABDUCTION)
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
  for (let i = 0; i < m; i++) index[i] = view.getUint16(8 + n * 18 + i * 2, true);
  const geometry = new THREE.BufferGeometry();
  const set = (name, array, size) => geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  set('position', position, 3); set('normal', normal, 3); set('paint', paint, 3); set('extra', extra, 3); set('skin', skin, 4);
  set('skinIndex', skinIndex, 4); set('skinWeight', skinWeight, 4);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  shared = geometry;
  shapeGeometry();
  geometry.computeBoundingSphere();
  return geometry;
}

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
let sculpted = null;
function shapeGeometry() {
  const position = shared.getAttribute('position'), normal = shared.getAttribute('normal'), index = shared.index.array;
  if (!sculpted) {
    if (Object.keys(HERO_SHAPE).every((k) => HERO_SHAPE[k] === HERO_SHAPE_DEFAULT[k])) return;
    sculpted = { at: position.array.slice(), normals: normal.array.slice(), facing: facing(position.array, index) };
  }
  position.array.set(shapePoints(sculpted.at, shared.getAttribute('skinIndex').array, shared.getAttribute('skinWeight').array, HERO_SHAPE,
    { ...HERO_MESH_POSE, root: HERO_BODY.armRoot }));
  const now = facing(position.array, index);
  for (let v = 0; v < position.count; v++) {
    _v.fromArray(sculpted.normals, v * 3).add(_t.fromArray(now, v * 3)).sub(_t.fromArray(sculpted.facing, v * 3)).normalize().toArray(normal.array, v * 3);
  }
  position.needsUpdate = normal.needsUpdate = true;
}
// Changes his shape (for the editor: whoever has him posed binds him again, with bindHero)
function setHeroShape(shape) {
  for (const key in HERO_SHAPE) if (Number.isFinite(shape[key])) HERO_SHAPE[key] = shape[key];
  shapeHandJoints();
  if (shared) shapeGeometry();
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
  bindHero(rig, skeleton);
  return { skeleton, matrices };
}
function bindHero(rig, skeleton) {
  const zero = () => ({ x: 0, y: 0, z: 0 }), pose = {};
  for (const name of ['spine', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'ftL', 'hipR', 'knR', 'ftR']) pose[name] = zero();
  SIDES.forEach((side, k) => { pose[k ? 'shR' : 'shL'].z = side * HERO_MESH_POSE.arm; pose[k ? 'hipR' : 'hipL'].z = side * HERO_MESH_POSE.leg; });
  rig.poseFK(new THREE.Quaternion(), rig.bind[BONE.PELVIS].clone(), pose);
  const matrices = skeleton.bones.map((b) => b.matrixWorld), open = HAND_NAMES.map(() => 0);
  writeHeroBones(rig, null, [open, open], matrices); // (no hand's shape at all: as sculpted, flat)
  matrices.forEach((m, b) => skeleton.boneInverses[b].copy(m).invert());
}

export { HAND_NAMES, HANDS, HERO_BONES, bindHero, handShare, heroGeometry, heroJoints, heroSkeleton, setHeroShape, writeHeroBones };
