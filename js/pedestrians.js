import * as THREE from 'three/webgpu';
import {
  Fn,
  float,
  int,
  vec2,
  vec3,
  vec4,
  color,
  attribute,
  instanceIndex,
  attributeArray,
  normalLocal,
  varying,
  cross,
  normalize,
  sin,
  cos,
  abs,
  fract,
  floor,
  max,
  min,
  atan,
  length,
  clamp,
  mix,
  step,
  smoothstep,
  normalWorld,
  diffuseColor,
  positionLocal,
  cameraPosition,
  fwidth,
  dFdx,
  dFdy,
  select,
  acos,
  dot,
  pow,
  mod,
  uniform,
  uniformArray,
  output,
  positionWorld,
  BRDF_Lambert
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cityUniforms } from './tsl-materials.js';

// js/pedestrians.js
// Skinned, procedurally animated New Yorkers: the sidewalk crowds (traffic.js), the player's pedestrian and the
// cyclist's rider (controllers.js).
// - One continuous lofted body (torso & neck, trouser legs, sleeves, hands, head, hair, shoes) skinned to a 15-bone
//   skeleton, with bind-pose morphs for build (girth), female proportions and hair volume & length; a near and a far
//   level of detail.
// - A whole crowd is one instanced draw per level of detail: every person's bone transforms (quaternion, translation &
//   scale) live in a storage buffer the vertex stage skins from, and a per-person seed dresses them (TSL material).
// - PersonRig walks a body along whatever path its owner moves it on: footsteps are planted in the world (heel strike,
//   foot flat, heel-off & toe-off rolling over a toe joint), so feet never slide; two-bone IK bends hips & knees to
//   reach them, the pelvis rides as high as the planted legs allow (the inverted pendulum's bob), and the pelvis
//   rotation & sway, the chest's counter-rotation and the arm swing all follow the feet. It turns on the spot, stops
//   with its feet together, steps up & down curbs, runs, jumps, and rides a bicycle (feet on the pedals).

// ============================================================================
// 1. SKELETON
// ============================================================================
const BONE = {
  PELVIS: 0,
  CHEST: 1,
  HEAD: 2,
  UPPER_ARM_L: 3,
  FOREARM_L: 4,
  UPPER_ARM_R: 5,
  FOREARM_R: 6,
  THIGH_L: 7,
  SHIN_L: 8,
  FOOT_L: 9,
  TOE_L: 10,
  THIGH_R: 11,
  SHIN_R: 12,
  FOOT_R: 13,
  TOE_R: 14
};
const BONE_COUNT = 15;
// vec4s per person in the pose buffer: (quaternion) and (translation, scale) per bone, then (seed, female, girth, hair)
const STRIDE = BONE_COUNT * 2 + 1;

// Bind pose (metres, a 1.75 m person standing at the origin facing +Z, +X on their left): legs straight down, arms
// hanging 8 degrees out from the body
const THIGH = 0.42;
const SHIN = 0.42;
const ANKLE_H = 0.08;
const HIP_X = 0.09;
const UPPER_ARM = 0.3;
const FOREARM = 0.255;
const ARM_BIND_ABDUCTION = 0.14;
const PELVIS_Y = 0.96;
const HIP_Y = ANKLE_H + SHIN + THIGH;
const SIDES = [1, -1]; // left (+X), right (-X)
const LIMB = {
  upperArm: [BONE.UPPER_ARM_L, BONE.UPPER_ARM_R],
  forearm: [BONE.FOREARM_L, BONE.FOREARM_R],
  thigh: [BONE.THIGH_L, BONE.THIGH_R],
  shin: [BONE.SHIN_L, BONE.SHIN_R],
  foot: [BONE.FOOT_L, BONE.FOOT_R],
  toe: [BONE.TOE_L, BONE.TOE_R]
};

function shoulderJoint(female) {
  return female ? [0.165, 1.415, -0.015] : [0.185, 1.43, -0.015];
}

function bindJoints(female, shoulderX = null) {
  const sh = shoulderJoint(female);
  if (shoulderX !== null) sh[0] = shoulderX;
  const ax = Math.sin(ARM_BIND_ABDUCTION) * UPPER_ARM;
  const ay = -Math.cos(ARM_BIND_ABDUCTION) * UPPER_ARM;
  const j = [];
  j[BONE.PELVIS] = new THREE.Vector3(0, PELVIS_Y, 0);
  j[BONE.CHEST] = new THREE.Vector3(0, 1.12, -0.01);
  j[BONE.HEAD] = new THREE.Vector3(0, 1.52, -0.012);
  SIDES.forEach((side, k) => {
    j[LIMB.upperArm[k]] = new THREE.Vector3(side * sh[0], sh[1], sh[2]);
    j[LIMB.forearm[k]] = new THREE.Vector3(side * (sh[0] + ax), sh[1] + ay, sh[2]);
    j[LIMB.thigh[k]] = new THREE.Vector3(side * HIP_X, HIP_Y, 0);
    j[LIMB.shin[k]] = new THREE.Vector3(side * HIP_X, ANKLE_H + SHIN, 0);
    j[LIMB.foot[k]] = new THREE.Vector3(side * HIP_X, ANKLE_H, 0);
    j[LIMB.toe[k]] = new THREE.Vector3(side * HIP_X, 0.02, 0.135);
  });
  return j;
}
const BIND = [bindJoints(false), bindJoints(true)];

// ============================================================================
// 2. SKINNED LOFTED BODY GEOMETRY
// ============================================================================
const PART = { BODY: 0, LEG: 1, SHOE: 2, ARM: 3, HAND: 4, HEAD: 5, HAIR: 6, LONG_HAIR: 7 };

// Superellipse ring around a vertical axis (x across, z to the front `rzF` or back `rzB`); `bump(a)` pushes points out
function ringY(y, rx, rzF, rzB, cz, n, ex = 2, bump = null, cx = 0) {
  const e = 2 / ex;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let x = Math.sign(c) * Math.abs(c) ** e * rx;
    let z = Math.sign(s) * Math.abs(s) ** e * (s >= 0 ? rzF : rzB);
    const b = bump ? bump(a) : 0;
    if (b) {
      const r = Math.hypot(x, z) || 1;
      x += (x / r) * b;
      z += (z / r) * b;
    }
    out.push(new THREE.Vector3(cx + x, y, cz + z));
  }
  return out;
}

const _down = new THREE.Vector3(0, -1, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);
// Ring around a limb axis `dir` (rows run along it): x stays roughly across the body, z to the front; `twist` turns
// the ring about the axis
function limbRing(center, dir, rx, rz, n, ex = 2, twist = 0) {
  const q = new THREE.Quaternion().setFromUnitVectors(_down, dir);
  return ringY(0, rx, rz, rz, 0, n, ex).map((p) => p.applyAxisAngle(_yAxis, twist).applyQuaternion(q).add(center));
}

// Gaussian bump around angle a0 (wrapping)
function lobe(a, a0, width) {
  let d = a - a0;
  d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
  return Math.exp(-(d * d) / (width * width));
}

// Closed loft through rings of equal size (rows of the surface), with optional flat caps (centroid fans). Returns
// positions, uvs (u along the rows, v around), indices and the row each vertex belongs to; rings with the same layout
// give vertex-for-vertex matching positions, which the morph targets rely on.
function loftRings(sections, capStart, capEnd) {
  const rows = sections.length;
  const columns = sections[0].length;
  const per = columns + 1;
  const positions = [];
  const uvs = [];
  const indices = [];
  const rowOf = [];
  const rowU = [0];
  for (let i = 1; i < rows; i++) {
    let d = 0;
    for (let j = 0; j < columns; j++) d += sections[i][j].distanceTo(sections[i - 1][j]);
    rowU.push(rowU[i - 1] + d / columns);
  }
  const totalU = rowU[rows - 1] || 1;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < per; j++) {
      const p = sections[i][j % columns];
      positions.push(p.x, p.y, p.z);
      uvs.push(rowU[i] / totalU, j / columns);
      rowOf.push(i);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < columns; j++) {
      const a = i * per + j;
      const b = a + 1;
      const c = a + per + 1;
      const d = a + per;
      indices.push(a, b, d, b, c, d);
    }
  }
  const cap = (row, flip) => {
    const start = positions.length / 3;
    const centre = new THREE.Vector3();
    for (let j = 0; j < columns; j++) {
      const p = sections[row][j];
      centre.add(p);
      positions.push(p.x, p.y, p.z);
      uvs.push(row === 0 ? 0 : 1, j / columns);
      rowOf.push(row);
    }
    centre.divideScalar(columns);
    positions.push(centre.x, centre.y, centre.z);
    uvs.push(row === 0 ? 0 : 1, 0.5);
    rowOf.push(row);
    const c = start + columns;
    for (let j = 0; j < columns; j++) {
      const a = start + j;
      const b = start + ((j + 1) % columns);
      if (flip) indices.push(c, b, a);
      else indices.push(c, a, b);
    }
  };
  // rings run counter-clockwise looking back along the rows: the first cap faces back, the last one forward
  if (capStart) cap(0, true);
  if (capEnd) cap(rows - 1, false);
  return { positions, uvs, indices, rowOf, rows, per };
}

class BodyBuilder {
  constructor() {
    this.geometries = [];
  }

  // rows: { pts, ptsF (female), ptsH (more hair volume), ptsL (long hair), skin: [boneA, boneB, weightB], axis }
  // flattenBelow: normals of vertices lower than this face less downwards (the crotch of the trousers reads as cloth,
  // not as a dark gap between the legs)
  loft(rows, part, { capStart = false, capEnd = false, flattenBelow = -1, skinAt = null } = {}) {
    const lo = loftRings(rows.map((r) => r.pts), capStart, capEnd);
    const variant = (key) => (rows.some((r) => r[key]) ? loftRings(rows.map((r) => r[key] || r.pts), capStart, capEnd).positions : null);
    const fem = variant('ptsF');
    const vol = variant('ptsH');
    const long = variant('ptsL');

    const geo = new THREE.BufferGeometry();
    geo.setIndex(lo.indices);
    // normals of the shape as seen: the long hair's hanging down, not its bind pose folded away inside the head
    geo.setAttribute('position', new THREE.Float32BufferAttribute(long || lo.positions, 3));
    geo.computeVertexNormals();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(lo.positions, 3));
    // weld the normals along the seam of every ring
    const normals = geo.attributes.normal;
    for (let i = 0; i < lo.rows; i++) {
      const a = i * lo.per;
      const b = a + lo.per - 1;
      _seam.set(normals.getX(a) + normals.getX(b), normals.getY(a) + normals.getY(b), normals.getZ(a) + normals.getZ(b)).normalize();
      normals.setXYZ(a, _seam.x, _seam.y, _seam.z);
      normals.setXYZ(b, _seam.x, _seam.y, _seam.z);
    }
    for (let v = 0; v < normals.count; v++) {
      if (lo.positions[v * 3 + 1] >= flattenBelow || normals.getY(v) >= 0) continue;
      _seam.set(normals.getX(v), normals.getY(v) * 0.3, normals.getZ(v)).normalize();
      normals.setXYZ(v, _seam.x, _seam.y, _seam.z);
    }

    // Packed (WebGPU allows 8 vertex buffers): skin = (bone A, bone B, weight of B, part), extra = (girth direction
    // x & z, u along the loft), femaleDelta, hairDelta (hair volume on the shell, hair length on the long hair)
    const pos = lo.positions;
    const count = pos.length / 3;
    const skin = new Float32Array(count * 4);
    const extra = new Float32Array(count * 3);
    const femaleDelta = new Float32Array(count * 3);
    const hairDelta = new Float32Array(count * 3);
    const hair = vol || long;
    for (let v = 0; v < count; v++) {
      const row = rows[lo.rowOf[v]];
      // (a per-vertex weighting, when given, instead of the row's: e.g. the chest round the hero's shoulders)
      const sk = skinAt ? skinAt(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], row.skin) : row.skin;
      skin[v * 4] = sk[0];
      skin[v * 4 + 1] = sk[1];
      skin[v * 4 + 2] = sk[2];
      skin[v * 4 + 3] = part;
      if (row.axis) {
        extra[v * 3] = pos[v * 3] - row.axis.x;
        extra[v * 3 + 1] = pos[v * 3 + 2] - row.axis.z;
      }
      extra[v * 3 + 2] = lo.uvs[v * 2];
      for (let k = 0; k < 3; k++) {
        if (fem) femaleDelta[v * 3 + k] = fem[v * 3 + k] - pos[v * 3 + k];
        if (hair) hairDelta[v * 3 + k] = hair[v * 3 + k] - pos[v * 3 + k];
      }
    }
    geo.setAttribute('skin', new THREE.BufferAttribute(skin, 4));
    geo.setAttribute('extra', new THREE.BufferAttribute(extra, 3));
    geo.setAttribute('femaleDelta', new THREE.BufferAttribute(femaleDelta, 3));
    geo.setAttribute('hairDelta', new THREE.BufferAttribute(hairDelta, 3));
    this.geometries.push(geo);
  }

  build() {
    const geo = mergeGeometries(this.geometries);
    geo.computeBoundingSphere();
    return geo;
  }
}
const _seam = new THREE.Vector3();

// Profiles: [y, rx, rzFront, rzBack, centreZ, keepInFarLod] for the male base and the female morph target
const TORSO = {
  m: [
    [1.615, 0.046, 0.044, 0.048, -0.004, 1],
    [1.575, 0.051, 0.049, 0.053, -0.008, 0],
    [1.53, 0.058, 0.053, 0.057, -0.013, 1],
    [1.5, 0.1, 0.064, 0.07, -0.018, 0],
    [1.47, 0.163, 0.08, 0.082, -0.02, 1],
    [1.44, 0.188, 0.095, 0.089, -0.018, 1],
    [1.4, 0.186, 0.108, 0.093, -0.014, 0],
    [1.34, 0.177, 0.118, 0.096, -0.01, 1],
    [1.27, 0.167, 0.117, 0.093, -0.006, 0],
    [1.2, 0.157, 0.11, 0.089, -0.002, 1],
    [1.13, 0.15, 0.104, 0.086, 0, 0],
    [1.06, 0.154, 0.101, 0.089, 0, 1],
    [0.99, 0.163, 0.099, 0.099, 0, 0],
    [0.935, 0.166, 0.095, 0.106, 0, 1],
    [0.885, 0.152, 0.078, 0.1, 0, 0],
    [0.845, 0.1, 0.055, 0.075, 0, 1]
  ],
  f: [
    [1.615, 0.042, 0.04, 0.044, -0.004],
    [1.575, 0.045, 0.043, 0.047, -0.008],
    [1.53, 0.051, 0.047, 0.051, -0.012],
    [1.5, 0.086, 0.056, 0.062, -0.016],
    [1.47, 0.142, 0.072, 0.074, -0.018],
    [1.44, 0.164, 0.085, 0.081, -0.016],
    [1.4, 0.163, 0.1, 0.084, -0.012],
    [1.34, 0.157, 0.122, 0.087, -0.006],
    [1.27, 0.148, 0.118, 0.084, -0.002],
    [1.2, 0.136, 0.097, 0.08, 0],
    [1.13, 0.127, 0.09, 0.078, 0],
    [1.06, 0.144, 0.094, 0.086, 0],
    [0.99, 0.165, 0.098, 0.103, 0],
    [0.935, 0.174, 0.096, 0.112, 0],
    [0.885, 0.16, 0.08, 0.106, 0],
    [0.845, 0.104, 0.056, 0.078, 0]
  ]
};

function torsoSkin(y) {
  if (y > 1.6) return [BONE.CHEST, BONE.HEAD, 1];
  if (y > 1.56) return [BONE.CHEST, BONE.HEAD, 0.65];
  if (y > 1.52) return [BONE.CHEST, BONE.HEAD, 0.2];
  if (y > 1.15) return [BONE.CHEST, BONE.CHEST, 0];
  if (y > 1.1) return [BONE.PELVIS, BONE.CHEST, 0.5];
  if (y > 1.03) return [BONE.PELVIS, BONE.CHEST, 0.15];
  return [BONE.PELVIS, BONE.PELVIS, 0];
}

// [y, rx, rzFront, rzBack, centreZ, keepInFarLod] around each leg's axis (x = +-HIP_X)
const LEG = {
  m: [
    [0.975, 0.054, 0.054, 0.054, 0, 1],
    [0.925, 0.062, 0.072, 0.075, 0, 0],
    [0.865, 0.083, 0.088, 0.091, 0.003, 1],
    [0.77, 0.078, 0.083, 0.083, 0.006, 0],
    [0.67, 0.071, 0.075, 0.073, 0.008, 1],
    [0.59, 0.064, 0.067, 0.064, 0.008, 0],
    [0.535, 0.058, 0.062, 0.058, 0.008, 1],
    [0.5, 0.056, 0.061, 0.056, 0.008, 1],
    [0.465, 0.054, 0.058, 0.056, 0.004, 1],
    [0.415, 0.054, 0.056, 0.06, 0, 0],
    [0.335, 0.053, 0.054, 0.061, -0.004, 1],
    [0.245, 0.051, 0.052, 0.054, -0.003, 0],
    [0.17, 0.051, 0.053, 0.053, 0, 1],
    [0.13, 0.052, 0.055, 0.053, 0.004, 0],
    [0.1, 0.044, 0.046, 0.044, 0.004, 1]
  ],
  f: [
    [0.975, 0.056, 0.056, 0.056, 0],
    [0.925, 0.066, 0.074, 0.08, 0],
    [0.865, 0.087, 0.087, 0.094, 0.003],
    [0.77, 0.078, 0.079, 0.08, 0.006],
    [0.67, 0.067, 0.069, 0.067, 0.008],
    [0.59, 0.057, 0.059, 0.057, 0.008],
    [0.535, 0.051, 0.055, 0.051, 0.008],
    [0.5, 0.049, 0.053, 0.049, 0.008],
    [0.465, 0.047, 0.051, 0.049, 0.004],
    [0.415, 0.047, 0.049, 0.054, 0],
    [0.335, 0.046, 0.047, 0.056, -0.004],
    [0.245, 0.04, 0.042, 0.045, -0.003],
    [0.17, 0.035, 0.037, 0.037, 0],
    [0.13, 0.034, 0.036, 0.035, 0.003],
    [0.1, 0.031, 0.033, 0.032, 0.003]
  ]
};

function legSkin(y, k) {
  const thigh = LIMB.thigh[k];
  const shin = LIMB.shin[k];
  const foot = LIMB.foot[k];
  // the hip bends over 0.75-0.95 m, below the jacket's hem, so the thigh tops stay inside the pelvis
  if (y > 0.95) return [BONE.PELVIS, thigh, 0.05];
  if (y > 0.9) return [BONE.PELVIS, thigh, 0.3];
  if (y > 0.84) return [BONE.PELVIS, thigh, 0.72];
  if (y > 0.74) return [BONE.PELVIS, thigh, 0.93];
  if (y > 0.55) return [thigh, thigh, 0];
  if (y > 0.52) return [thigh, shin, 0.12];
  if (y > 0.48) return [thigh, shin, 0.5];
  if (y > 0.44) return [thigh, shin, 0.88];
  if (y > 0.15) return [shin, shin, 0];
  if (y > 0.115) return [shin, foot, 0.25];
  return [shin, foot, 0.5];
}

// [distance along the arm from the shoulder, rx, rz, offset towards the body's side, offset forward, keepInFarLod]
const ARM = [
  [-0.022, 0.026, 0.032, -0.024, 0, 1],
  [-0.008, 0.042, 0.05, -0.014, 0, 0],
  [0.012, 0.052, 0.057, -0.006, 0, 1],
  [0.05, 0.055, 0.057, 0.001, 0, 0],
  [0.1, 0.052, 0.052, 0.003, 0, 1],
  [0.16, 0.048, 0.049, 0.001, 0.003, 0],
  [0.23, 0.044, 0.046, 0, 0, 1],
  [0.272, 0.042, 0.043, 0, -0.003, 0],
  [0.3, 0.041, 0.042, 0, -0.005, 1],
  [0.328, 0.042, 0.043, 0, -0.003, 0],
  [0.39, 0.043, 0.042, 0, 0, 1],
  [0.465, 0.038, 0.035, 0, 0, 0],
  [0.525, 0.034, 0.031, 0, 0, 1],
  [0.542, 0.036, 0.033, 0, 0, 1],
  [0.55, 0.028, 0.026, 0, 0, 1]
];
// [distance along the arm, thickness (across), width (front-back), offset forward, keepInFarLod]
const HAND = [
  [0.525, 0.023, 0.026, 0, 1],
  [0.555, 0.021, 0.03, 0.002, 0],
  [0.595, 0.023, 0.04, 0.004, 1],
  [0.64, 0.021, 0.042, 0.004, 0],
  [0.68, 0.017, 0.037, 0.002, 1],
  [0.712, 0.013, 0.028, 0, 0],
  [0.728, 0.008, 0.015, 0, 1]
];
const HAND_TWIST = 0.45; // relaxed hands: palms turned from facing the thighs towards the back

function armSkin(d, k) {
  const ua = LIMB.upperArm[k];
  const fa = LIMB.forearm[k];
  if (d < -0.03) return [BONE.CHEST, ua, 0.32];
  if (d < 0) return [BONE.CHEST, ua, 0.6];
  if (d < 0.06) return [BONE.CHEST, ua, 0.88];
  if (d < 0.26) return [ua, ua, 0];
  if (d < 0.29) return [ua, fa, 0.15];
  if (d < 0.315) return [ua, fa, 0.5];
  if (d < 0.36) return [ua, fa, 0.85];
  return [fa, fa, 0];
}

// [y, rx, rzFront, rzBack, centreZ, keepInFarLod]
const HEAD = {
  m: [
    [1.752, 0.018, 0.018, 0.02, -0.012, 1],
    [1.738, 0.056, 0.058, 0.064, -0.013, 0],
    [1.712, 0.078, 0.082, 0.092, -0.013, 1],
    [1.682, 0.087, 0.09, 0.102, -0.011, 0],
    [1.652, 0.088, 0.093, 0.103, -0.009, 1],
    [1.622, 0.084, 0.094, 0.098, -0.007, 0],
    [1.592, 0.078, 0.095, 0.09, -0.005, 1],
    [1.562, 0.071, 0.091, 0.078, -0.002, 0],
    [1.537, 0.063, 0.085, 0.066, 0.002, 1],
    [1.514, 0.052, 0.074, 0.054, 0.008, 0],
    [1.497, 0.03, 0.048, 0.032, 0.016, 1]
  ],
  f: [
    [1.748, 0.017, 0.017, 0.019, -0.012],
    [1.734, 0.053, 0.055, 0.061, -0.013],
    [1.709, 0.074, 0.078, 0.088, -0.013],
    [1.68, 0.083, 0.086, 0.097, -0.011],
    [1.651, 0.083, 0.089, 0.098, -0.009],
    [1.622, 0.079, 0.09, 0.093, -0.007],
    [1.594, 0.073, 0.09, 0.085, -0.005],
    [1.566, 0.066, 0.086, 0.073, -0.002],
    [1.543, 0.058, 0.08, 0.061, 0.002],
    [1.522, 0.046, 0.068, 0.049, 0.008],
    [1.507, 0.026, 0.042, 0.028, 0.014]
  ]
};

// Nose, brow, cheekbones, chin & ears pushed out of the head's rings
function headBump(y) {
  const front = Math.PI / 2;
  return (a) => {
    let b = 0;
    if (Math.abs(y - 1.592) < 0.02) b += 0.017 * lobe(a, front, 0.16); // nose tip
    if (Math.abs(y - 1.622) < 0.02) b += 0.007 * lobe(a, front, 0.14); // bridge
    if (Math.abs(y - 1.652) < 0.02) b += 0.004 * lobe(a, front, 0.6); // brow ridge
    if (Math.abs(y - 1.562) < 0.02) b += 0.004 * lobe(a, front, 0.2) + 0.004 * (lobe(a, front - 0.75, 0.3) + lobe(a, front + 0.75, 0.3));
    if (Math.abs(y - 1.514) < 0.012) b += 0.006 * lobe(a, front, 0.35); // chin
    if (y < 1.64 && y > 1.575) b += 0.011 * (lobe(a, -0.12, 0.22) + lobe(a, Math.PI + 0.12, 0.22)); // ears
    return b;
  };
}

// Head profile at any height (for the hair shell)
function headAt(table, y) {
  if (y >= table[0][0]) return table[0];
  for (let i = 0; i < table.length - 1; i++) {
    const a = table[i];
    const b = table[i + 1];
    if (y <= a[0] && y >= b[0]) {
      const t = (a[0] - y) / (a[0] - b[0]);
      return a.map((v, k) => v + (b[k] - v) * t);
    }
  }
  return table[table.length - 1];
}

const hairlineY = (a) => 1.62 + 0.055 * Math.sin(a) - 0.005 * Math.cos(2 * a);

// Hair shell over the scalp, from the crown to the hairline, `t` thick (thinning to a soft edge at the hairline)
function hairShellRing(table, f, t, n) {
  const crown = table[0][0];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const y = crown + (hairlineY(a) - crown) * f;
    const [, rx, rzF, rzB, cz] = headAt(table, y);
    const p = new THREE.Vector3(Math.cos(a) * rx, y, cz + Math.sin(a) * (Math.sin(a) >= 0 ? rzF : rzB));
    const k = t * (1 - 0.75 * f * f);
    const c = new THREE.Vector3(0, 1.635, -0.012);
    out.push(p.sub(c).multiplyScalar(1 + k / Math.max(0.05, p.length())).add(c));
  }
  return out;
}

// Long hair falling behind the shoulders: [y, rx, rzFront, rzBack, centreZ]
const LONG_HAIR = [
  [1.635, 0.094, 0.045, 0.108, -0.01],
  [1.59, 0.098, 0.034, 0.107, -0.015],
  [1.55, 0.097, 0.03, 0.101, -0.022],
  [1.5, 0.093, 0.028, 0.09, -0.036],
  [1.45, 0.096, 0.028, 0.08, -0.05],
  [1.4, 0.091, 0.026, 0.07, -0.06],
  [1.36, 0.066, 0.02, 0.052, -0.068]
];

// [z from the ankle, half width, top, sole, keepInFarLod] (relative to the ankle joint)
const SHOE = [
  [-0.088, 0.02, -0.02, -0.066, 1],
  [-0.078, 0.034, 0.016, -0.08, 0],
  [-0.05, 0.042, 0.036, -0.08, 1],
  [-0.01, 0.045, 0.032, -0.08, 0],
  [0.04, 0.048, 0.006, -0.08, 1],
  [0.09, 0.05, -0.022, -0.08, 0],
  [0.13, 0.051, -0.035, -0.08, 1],
  [0.165, 0.048, -0.044, -0.08, 0],
  [0.192, 0.039, -0.05, -0.079, 1],
  [0.208, 0.022, -0.056, -0.075, 1]
];

function shoeRing(cx, z, hw, top, sole, n) {
  const out = [];
  const mid = sole + (top - sole) * 0.38;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** 0.6 * hw;
    const y = s >= 0 ? mid + (top - mid) * s ** 0.85 : mid - (mid - sole) * Math.abs(s) ** 0.35;
    out.push(new THREE.Vector3(cx + x, ANKLE_H + y, z));
  }
  return out;
}

function shoeSkin(z, k) {
  const foot = LIMB.foot[k];
  const toe = LIMB.toe[k];
  if (z < 0.07) return [foot, foot, 0];
  if (z < 0.11) return [foot, toe, 0.12];
  if (z < 0.15) return [foot, toe, 0.55];
  return [toe, toe, 0];
}

// The hero's measures (Spider-Man), in metres. His skin is js/hero-mesh.js (tools/build-hero-body.mjs): of these, it goes by the
// head's rings (his mask), the torso's middle and armRoot (where his shoulder joints are).
// Head, torso & legs: [height, half width, front depth, back depth, front/back offset] per ring;
// arms: [distance from the shoulder, half width, half depth]; feet: their size. A cartoon superhero: broad traps, deltoids, chest &
// lats, a narrow waist, big arms & legs, slim ankles, a rounded masked head.
const HERO_BODY = {
  head: [
    [1.7426, 0.0242, 0.0303, 0.004, -0.013],
    [1.7328, 0.0479, 0.0603, 0.0469, -0.0138],
    [1.713, 0.0722, 0.0803, 0.0783, -0.0084],
    [1.6748, 0.0876, 0.0986, 0.0881, -0.0152],
    [1.6383, 0.0898, 0.1089, 0.0896, -0.0178],
    [1.606, 0.0857, 0.1121, 0.0822, -0.019],
    [1.5615, 0.075, 0.0985, 0.0559, -0.0128],
    [1.5386, 0.0527, 0.0974, 0.0388, -0.014],
    [1.5261, 0.0484, 0.0817, 0.0237, -0.01],
    [1.5221, 0.0458, 0.0718, 0.004, -0.0185],
    [1.4811, 0.0349, 0.004, 0.0104, 0.0037]
  ],
  torso: [
    [1.579, 0.0605, 0.0484, 0.0456, -0.004],
    [1.4976, 0.0499, 0.0539, 0.0466, -0.008],
    [1.4745, 0.1103, 0.0633, 0.0468, -0.013],
    [1.4432, 0.1612, 0.0912, 0.0585, -0.018],
    [1.3723, 0.1835, 0.133, 0.0903, -0.02],
    [1.3301, 0.1811, 0.1409, 0.0959, -0.018],
    [1.2852, 0.1744, 0.1404, 0.0993, -0.014],
    [1.2504, 0.1696, 0.1317, 0.1028, -0.01],
    [1.2161, 0.1569, 0.124, 0.0911, -0.006],
    [1.1835, 0.1454, 0.1168, 0.0872, -0.002],
    [1.1025, 0.1407, 0.0998, 0.0817, 0],
    [1.0587, 0.1435, 0.097, 0.0845, 0],
    [0.9839, 0.1463, 0.097, 0.1116, 0],
    [0.9125, 0.1549, 0.095, 0.1161, 0],
    [0.8735, 0.1609, 0.078, 0.0863, 0],
    [0.8602, 0.1587, 0.004, 0.004, 0]
  ],
  arm: [
    [-0.022, 0.004, 0.004],
    [-0.008, 0.0404, 0.0411],
    [0.012, 0.0587, 0.0621],
    [0.05, 0.0666, 0.0703],
    [0.1, 0.0693, 0.055],
    [0.16, 0.0655, 0.0576],
    [0.23, 0.0511, 0.0503],
    [0.272, 0.0459, 0.0473],
    [0.3, 0.0427, 0.0462],
    [0.328, 0.0404, 0.0473],
    [0.39, 0.0452, 0.0521],
    [0.465, 0.0371, 0.0392],
    [0.525, 0.0264, 0.0322],
    [0.542, 0.0291, 0.0343],
    [0.55, 0.0247, 0.031]
  ],
  leg: [
    [0.9235, 0.063, 0.0594, 0.0594, 0.0],
    [0.8641, 0.0724, 0.0792, 0.0825, 0.0],
    [0.7893, 0.0763, 0.0968, 0.1001, 0.003],
    [0.7207, 0.0762, 0.0954, 0.0954, 0.006],
    [0.6613, 0.0744, 0.0825, 0.0803, 0.008],
    [0.5822, 0.065, 0.0697, 0.0666, 0.008],
    [0.5348, 0.0546, 0.0608, 0.0568, 0.008],
    [0.4841, 0.0519, 0.0598, 0.0549, 0.008],
    [0.4587, 0.0509, 0.0568, 0.0549, 0.004],
    [0.4159, 0.0569, 0.0605, 0.0648, 0.0],
    [0.3732, 0.0624, 0.0616, 0.0756, -0.004],
    [0.3154, 0.0599, 0.053, 0.0709, -0.003],
    [0.2271, 0.0448, 0.0488, 0.0488, 0.0],
    [0.143, 0.0376, 0.0327, 0.0391, 0.004],
    [0.0574, 0.0264, 0.0423, 0.0642, 0.004]
  ],
  // where the arms hang: how far out from the middle their line runs (m)
  armRoot: 0.15,
  // how much of the arm's turn the chest round each armpit & shoulder follows (0 none .. 1 all), fading out from the
  // joint
  armpit: 0.4,
  // how far round each shoulder joint the chest follows the arm (m)
  armpitReach: 0.15,
  // how much further down the flank than elsewhere the chest follows (the lat)
  latReach: 1.0,
  // how much more of the arm's turn its root rings take (0 as the city's, 1 all of it)
  armRootFollow: 0.0,
  // how much deeper inside the shoulder than the arm's line the joint it turns about sits (m)
  armDepth: 0.0,
  // corrective shapes per arm pose ('out': raised level, 'up': overhead): ring changes on top of the rest shape,
  // { part: { ringIndex: [changes] } }, faded in for each arm as it reaches that pose (the body editor's Shape for)
  poses: {"out": {"torso": {"2": [0.017, 0.0029, 0, 0, 0], "3": [0.0146, 0.0222, 0, 0, 0]}}, "up": {"torso": {"2": [0.0102, -0.0072, 0, 0, 0], "3": [0.0084, 0.0228, 0, 0, 0]}}},
  // feet: [length, width, height] as shares of the city's shoe
  foot: [0.7, 0.76, 0.98]
};
// A masked head: no nose or ears through the mask, just the chin's point and a hint of cheekbones
function maskBump(y) {
  const front = Math.PI / 2;
  return (a) => {
    let b = 0;
    if (Math.abs(y - 1.592) < 0.02) b += 0.004 * lobe(a, front, 0.4);
    return b;
  };
}

const _geometryCache = new Map();

/**
 * The skinned person: detail 1 near (~2000 vertices), 0 far (~600 vertices). Attributes: position & normal (male bind
 * pose), skin (two bones & the weight of the second, part id), extra (girth direction, u along the loft) and the
 * femaleDelta & hairDelta morph targets.
 */
function buildPersonGeometry(detail = 1, hero = false, body = HERO_BODY) {
  // (a hero body other than HERO_BODY, from the body editor, is built fresh every time)
  const cacheKey = hero ? `hero${detail}` : detail;
  const cached = !hero || body === HERO_BODY;
  if (cached && _geometryCache.has(cacheKey)) return _geometryCache.get(cacheKey);
  const hi = detail > 0;
  const keep = (row, flagIndex) => hi || row[flagIndex] === 1;
  const B = new BodyBuilder();
  const nTorso = hi ? 16 : 8;
  const nLeg = hi ? 12 : 6;
  const nArm = hi ? 10 : 6;
  const nHand = hi ? 8 : 4;
  const nHead = hi ? 20 : 8;
  const nShoe = hi ? 12 : 6;

  // Torso & neck: a soft-cornered chest (superellipse), with a hint of bust on the female target
  const bust = (a) => 0.011 * (lobe(a, Math.PI / 2 - 0.5, 0.38) + lobe(a, Math.PI / 2 + 0.5, 0.38));
  const torsoRows = [];
  TORSO.m.forEach((m0, i) => {
    if (!keep(m0, 5)) return;
    const m = hero ? body.torso[i] : m0;
    const f = TORSO.f[i];
    const ex = m[0] > 1.5 ? 2 : m[0] > 1.0 ? 2.35 : 2.15;
    const fBump = m[0] < 1.37 && m[0] > 1.25 ? bust : null;
    torsoRows.push({
      pts: ringY(m[0], m[1], m[2], m[3], m[4], nTorso, ex),
      ptsF: ringY(f[0], f[1], f[2], f[3], f[4], nTorso, ex, fBump),
      skin: torsoSkin(m[0]),
      axis: new THREE.Vector3(0, m[0], m[4])
    });
  });
  // The hero's armpits & shoulders: the chest near each shoulder joint follows the shoulder helper bone (which turns
  // half as far as the arm, about the joint), fading out over armpitReach, and the arm's root is shared between that
  // helper and the arm instead of the chest and the arm. A raised arm then bends smoothly out of the chest instead of
  // the two surfaces pivoting past each other (a crease), and nothing is averaged between rotations far apart (which
  // pinches the skin in towards the joint when the arm goes overhead)
  let skinAt = null;
  if (hero) {
    const share = body.armpit ?? HERO_BODY.armpit;
    const jx = (body.armRoot ?? HERO_BODY.armRoot) - (body.armDepth ?? HERO_BODY.armDepth);
    const reach = body.armpitReach ?? HERO_BODY.armpitReach;
    const [, jy, jz] = shoulderJoint(false);
    skinAt = (x, y, z, sk) => {
      if (sk[0] !== BONE.CHEST || sk[1] !== BONE.CHEST || share <= 0) return sk;
      const k = x >= 0 ? 0 : 1;
      // (reaching further down the flank, where the lat runs from the arm into the side of the body)
      const dy = y < jy ? (y - jy) / (body.latReach ?? HERO_BODY.latReach) : y - jy;
      const d = Math.hypot(Math.abs(x) - jx, dy, z - jz);
      const t = Math.min(1, Math.max(0, (reach - d) / (reach * 0.77)));
      // (not the trapezius: skin above the joint on the neck side turns down as the arm goes up sideways, where a real
      // trapezius bunches up; it stays with the chest)
      const ease = (a, b, v) => { const c = Math.min(1, Math.max(0, (v - a) / (b - a))); return c * c * (3 - 2 * c); };
      const trap = ease(jy - 0.03, jy + 0.02, y) * ease(jx - 0.005, jx - 0.05, Math.abs(x));
      const w = share * t * t * (3 - 2 * t) * (1 - trap);
      return w > 0.001 ? [BONE.CHEST, SHOULDER_HELPER[k], w] : sk;
    };
  }
  B.loft(torsoRows, PART.BODY, { capEnd: true, flattenBelow: 0.95, skinAt });

  // Trouser legs
  SIDES.forEach((side, k) => {
    const rows = [];
    LEG.m.forEach((m0, i) => {
      if (!keep(m0, 5)) return;
      const m = hero ? body.leg[i] : m0;
      const f = LEG.f[i];
      const cx = side * HIP_X;
      rows.push({
        pts: ringY(m[0], m[1], m[2], m[3], m[4], nLeg, 2, null, cx),
        ptsF: ringY(f[0], f[1], f[2], f[3], f[4], nLeg, 2, null, cx),
        skin: legSkin(m[0], k),
        axis: new THREE.Vector3(cx, m[0], m[4])
      });
    });
    B.loft(rows, PART.LEG, { capStart: true, capEnd: true });
  });

  // Sleeves & hands, along each arm's bind direction (female arms: slimmer & from narrower shoulders)
  SIDES.forEach((side, k) => {
    const dir = new THREE.Vector3(side * Math.sin(ARM_BIND_ABDUCTION), -Math.cos(ARM_BIND_ABDUCTION), 0);
    const shM = new THREE.Vector3(...shoulderJoint(false));
    if (hero) shM.x = body.armRoot ?? HERO_BODY.armRoot;
    const shF = new THREE.Vector3(...shoulderJoint(true));
    shM.x *= side;
    shF.x *= side;
    const at = (sh, d, ox, oz) => sh.clone().addScaledVector(dir, d).add(new THREE.Vector3(side * ox, 0, oz));
    const sleeve = [];
    ARM.forEach((r, i) => {
      if (!keep(r, 5)) return;
      const [d, rx0, rz0, ox, oz] = r;
      const rx = hero ? body.arm[i][1] : rx0;
      const rz = hero ? body.arm[i][2] : rz0;
      const c = at(shM, d, ox, oz);
      sleeve.push({
        pts: limbRing(c, dir, rx, rz, nArm),
        ptsF: limbRing(at(shF, d, ox * 0.9, oz), dir, rx * 0.84, rz * 0.84, nArm),
        skin: hero ? heroArmSkin(armSkin(d, k), k, body) : armSkin(d, k),
        axis: c
      });
    });
    B.loft(sleeve, PART.ARM, { capStart: true, capEnd: true });


    const hand = [];
    const twist = -side * HAND_TWIST;
    for (const r of HAND) {
      if (!keep(r, 4)) continue;
      const hk = hero ? 1.12 : 1;
      const [d, rx0, rz0, oz] = r;
      const rx = rx0 * hk;
      const rz = rz0 * hk;
      hand.push({
        pts: limbRing(at(shM, d, 0, oz), dir, rx, rz, nHand, 2, twist),
        ptsF: limbRing(at(shF, d * 0.985, 0, oz), dir, rx * 0.88, rz * 0.88, nHand, 2, twist),
        skin: [LIMB.forearm[k], LIMB.forearm[k], 0],
        axis: null
      });
    }
    B.loft(hand, PART.HAND, { capStart: true, capEnd: true });

    if (hi) {
      // Thumb, along the front edge of the (turned) palm
      const thumb = [
        [0.565, 0.026, 0.011],
        [0.605, 0.038, 0.0105],
        [0.64, 0.044, 0.008]
      ].map(([d, oz, r]) => {
        const off = new THREE.Vector3(side * -0.006, 0, oz).applyAxisAngle(_yAxis, twist);
        return {
          pts: limbRing(shM.clone().addScaledVector(dir, d).add(off), dir, r, r, 6),
          ptsF: limbRing(shF.clone().addScaledVector(dir, d * 0.985).addScaledVector(off, 0.9), dir, r * 0.88, r * 0.88, 6),
          skin: [LIMB.forearm[k], LIMB.forearm[k], 0],
          axis: null
        };
      });
      B.loft(thumb, PART.HAND, { capStart: true, capEnd: true });
    }
  });

  // Head (nose, brow, cheekbones, chin & ears sculpted into the rings)
  const headRows = [];
  HEAD.m.forEach((m, i) => {
    if (!keep(m, 5)) return;
    const f = HEAD.f[i];
    const h = body.head[i];
    headRows.push({
      pts: hero
        ? ringY(h[0], h[1], h[2], h[3], h[4], nHead, 2, hi ? maskBump(h[0]) : null)
        : ringY(m[0], m[1], m[2], m[3], m[4], nHead, 2, hi ? headBump(m[0]) : null),
      ptsF: ringY(f[0], f[1], f[2], f[3], f[4], nHead, 2, hi ? headBump(m[0]) : null),
      skin: [BONE.HEAD, BONE.HEAD, 0],
      axis: null
    });
  });
  B.loft(headRows, PART.HEAD, { capStart: true, capEnd: true });

  // Hair shell (volume morph) & long hair (length morph, folded away inside the head when short); none under a mask
  if (!hero) {
    const shell = (hi ? [0.04, 0.22, 0.45, 0.68, 0.86, 1] : [0.04, 0.45, 1]).map((f) => ({
      pts: hairShellRing(HEAD.m, f, 0.006, nHead),
      ptsF: hairShellRing(HEAD.f, f, 0.006, nHead),
      ptsH: hairShellRing(HEAD.m, f, 0.022, nHead),
      skin: [BONE.HEAD, BONE.HEAD, 0],
      axis: null
    }));
    B.loft(shell, PART.HAIR, { capStart: true });
    const nLong = hi ? 14 : 6;
    const longRows = (hi ? LONG_HAIR : LONG_HAIR.filter((r, i) => i % 2 === 0)).map(([y, rx, rzF, rzB, cz]) => ({
      pts: ringY(1.64, 0.02, 0.02, 0.02, -0.03, nLong),
      ptsL: ringY(y, rx, rzF, rzB, cz, nLong, 2.2),
      skin: y > 1.56 ? [BONE.HEAD, BONE.HEAD, 0] : y > 1.47 ? [BONE.HEAD, BONE.CHEST, 0.4] : [BONE.HEAD, BONE.CHEST, 0.8],
      axis: null
    }));
    B.loft(longRows, PART.LONG_HAIR, { capEnd: true });
  }

  const foot = body.foot || HERO_BODY.foot;
  // Shoes, heel to toe (the toes bend at the ball of the foot)
  SIDES.forEach((side, k) => {
    const rows = SHOE.filter((r) => keep(r, 4)).map(([z, hw, top, sole]) => ({
      pts: hero ? shoeRing(side * HIP_X, z * foot[0], hw * foot[1], top * foot[2], sole * 0.92, nShoe) : shoeRing(side * HIP_X, z, hw, top, sole, nShoe),
      ptsF: shoeRing(side * HIP_X, z * 0.93, hw * 0.88, top * 0.92, sole, nShoe),
      skin: shoeSkin(z, k),
      axis: null
    }));
    B.loft(rows, PART.SHOE, { capStart: true, capEnd: true });
  });

  const geo = B.build();
  if (cached) _geometryCache.set(cacheKey, geo);
  return geo;
}

// ============================================================================
// 3. TSL MATERIAL: GPU SKINNING + PROCEDURAL CLOTHES
// ============================================================================
const COAT_COLORS = [0x2b3a52, 0x33332f, 0x8a6a44, 0x5a2f2f, 0x4f5238, 0x6a6a66, 0x222024, 0x7d3f22];
const COAT_COLORS_F = [0x7a2630, 0xb89a72, 0x2e3e5c, 0x1f1d22, 0xc9c1b2, 0x5b6b4a, 0x8c5a7a, 0x3c3c40];
const SHIRT_COLORS = [0xe8e6e0, 0xb8c4d8, 0xcfc8b8, 0x9aa7b8];
const LEG_COLORS = [0x22242c, 0x35485b, 0x51473d, 0x7c7160, 0x252526];
const LEG_COLORS_F = [0x1c1c22, 0x2f4a6e, 0x46413b, 0xcfc8bb, 0x5a2a2e];
const SKIN_COLORS = [0xc68863, 0xa96f4c, 0x8a5535, 0x6b3d24, 0xd9a077];
const HAIR_COLORS = [0x1a1512, 0x3a2a1a, 0x584022, 0x6e6862, 0x2a2624, 0x8f6d43, 0x5e3020];

// Branchless TSL palette selector from an array of hex colors and a [0..1) hash value
function pickColorFromPalette(hexArray, tNode) {
  const n = hexArray.length;
  const scaled = tNode.mul(n);
  let acc = color(hexArray[0]);
  for (let i = 1; i < n; i++) {
    acc = mix(acc, color(hexArray[i]), step(float(i), scaled));
  }
  return acc;
}

// v rotated by unit quaternion q
const qrot = (q, v) => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2.0));

/**
 * Material for one crowd mesh. `pose` is its storage buffer (STRIDE vec4s per instance). The vertex stage morphs the
 * bind pose (girth, female, hair) and skins it with two bones; the fragment stage dresses the person from their seed:
 * skin tone, hair & hairline, eyes, brows & mouth, a tailored jacket (lapels, shirt V) or casual coat (zip, hem,
 * collar), cuffs, trousers, sneakers or leather shoes with soles & laces.
 */
function createPersonMaterial(pose) {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const info = applySkinning(mat, pose);
  const vInfo = varying(info, 'vPersonInfo');
  const isPart = (partId, id) => step(abs(partId.sub(id)), 0.25);
  const lane = (salt) => fract(sin(vInfo.x.add(salt).mul(12.9898)).mul(43758.5453));
  const partOf = () => attribute('skin', 'vec4').w;
  return dressPerson(mat, vInfo, isPart, lane, partOf);
}

// Vertex stage shared by every outfit: bind-pose morphs, then two-bone skinning from the pose buffer. Returns the
// person's info vec4 (seed, female, girth, hair)
function applySkinning(mat, pose) {
  const base = int(instanceIndex).mul(STRIDE);
  const info = pose.element(base.add(STRIDE - 1)); // seed, female, girth, hair

  mat.positionNode = Fn(() => {
    const skin = attribute('skin', 'vec4');
    const extra = attribute('extra', 'vec3');
    // hair volume on the shell (part 6), hair length on the long hair (part 7)
    const hairAmount = mix(clamp(info.w.mul(2.0), 0.0, 1.0), clamp(info.w.mul(2.0).sub(1.0), 0.0, 1.0), step(PART.LONG_HAIR - 0.5, skin.w));
    const p = attribute('position', 'vec3')
      .add(vec3(extra.x, 0.0, extra.y).mul(info.z.sub(1.0)))
      .add(attribute('femaleDelta', 'vec3').mul(info.y))
      .add(attribute('hairDelta', 'vec3').mul(hairAmount));
    const n = attribute('normal', 'vec3');
    const w = skin.z;
    const ia = base.add(int(skin.x).mul(2));
    const ib = base.add(int(skin.y).mul(2));
    const qa = pose.element(ia);
    const ta = pose.element(ia.add(1));
    const qb = pose.element(ib);
    const tb = pose.element(ib.add(1));
    normalLocal.assign(normalize(mix(qrot(qa, n), qrot(qb, n), w)));
    return mix(qrot(qa, p).mul(ta.w).add(ta.xyz), qrot(qb, p).mul(tb.w).add(tb.xyz), w);
  })();
  return info;
}

function dressPerson(mat, vInfo, isPart, lane, partOf) {
  mat.colorNode = Fn(() => {
    const partId = partOf();
    const female = vInfo.y;
    const q = attribute('position', 'vec3').toVar();
    const along = attribute('extra', 'vec3').z;

    const skinCol = pickColorFromPalette(SKIN_COLORS, lane(17.0)).toVar();
    const hairCol = pickColorFromPalette(HAIR_COLORS, lane(3.0)).toVar();
    const coatCol = mix(pickColorFromPalette(COAT_COLORS, lane(29.0)), pickColorFromPalette(COAT_COLORS_F, lane(29.0)), female).toVar();
    const shirtCol = pickColorFromPalette(SHIRT_COLORS, lane(71.0)).toVar();
    const legsCol = mix(pickColorFromPalette(LEG_COLORS, lane(47.0)), pickColorFromPalette(LEG_COLORS_F, lane(47.0)), female);

    // Head: skin, hairline (none for the bald), eyes, brows, lips
    const hd = normalize(vec2(q.x, q.z.add(0.01)));
    const bald = step(lane(41.0), 0.08).mul(float(1.0).sub(female));
    const hairline = hd.y.mul(0.055).add(1.62).sub(hd.x.mul(hd.x).sub(hd.y.mul(hd.y)).mul(0.005)).add(bald.mul(0.3));
    const hairMask = smoothstep(hairline.sub(0.004), hairline.add(0.004), q.y);
    const front = smoothstep(0.06, 0.08, q.z);
    const eyeX = abs(abs(q.x).sub(0.031));
    const eyes = smoothstep(0.011, 0.006, eyeX).mul(smoothstep(0.0055, 0.002, abs(q.y.sub(1.627)))).mul(front);
    const brows = smoothstep(0.016, 0.01, eyeX).mul(smoothstep(0.0035, 0.0012, abs(q.y.sub(1.646)))).mul(front);
    const mouth = smoothstep(0.022, 0.014, abs(q.x)).mul(smoothstep(0.0045, 0.0015, abs(q.y.sub(1.549)))).mul(front);
    const faceCol = mix(
      skinCol.mul(float(1.0).sub(eyes.mul(0.7)).sub(brows.mul(0.45))),
      skinCol.mul(color(0xb06a5c)).mul(1.15),
      mouth.mul(0.7)
    );
    const headCol = mix(faceCol, hairCol, hairMask);
    const hairStrands = hairCol.mul(sin(q.x.mul(170.0).add(q.z.mul(130.0))).mul(0.06).add(0.97));
    const hairPartCol = mix(hairStrands, skinCol, bald.mul(step(q.y, 1.755)));

    // Torso: collar & neck, tailored jacket (lapels, shirt V) or casual coat (zip, collar band), hem, trousers below
    const tailored = step(0.42, lane(89.0));
    const hemY = mix(mix(0.955, 1.0, lane(61.0)), mix(0.88, 1.0, lane(61.0)), female);
    const chestFront = smoothstep(0.035, 0.075, q.z);
    const opening = q.y.sub(1.33).mul(0.42);
    const shirtV = smoothstep(1.33, 1.35, q.y).mul(smoothstep(0.004, 0.0, abs(q.x).sub(opening))).mul(chestFront).mul(tailored);
    const lapel = smoothstep(0.024, 0.009, abs(abs(q.x).sub(opening)))
      .mul(smoothstep(1.32, 1.37, q.y))
      .mul(chestFront)
      .mul(tailored)
      .mul(float(1.0).sub(shirtV));
    const zip = smoothstep(0.006, 0.0025, abs(q.x)).mul(chestFront).mul(float(1.0).sub(tailored));
    const collarBand = smoothstep(1.455, 1.48, q.y).mul(float(1.0).sub(tailored));
    const neckLine = mix(1.5, 1.49, tailored);
    const neck = smoothstep(neckLine.sub(0.004), neckLine.add(0.004), q.y);
    const hem = smoothstep(hemY.sub(0.004), hemY.add(0.004), q.y);
    const hemShade = smoothstep(hemY.add(0.035), hemY, q.y).mul(0.12);
    const jacketCol = mix(
      coatCol.mul(float(1.0).sub(lapel.mul(0.25)).sub(zip.mul(0.4)).sub(collarBand.mul(0.15)).sub(hemShade)),
      shirtCol,
      shirtV
    );
    const torsoCol = mix(mix(legsCol, jacketCol, hem), skinCol, neck);

    // Sleeves: cuffs (shirt cuff under a tailored jacket)
    const cuff = smoothstep(0.93, 0.96, along);
    const sleeveCol = mix(coatCol, mix(coatCol.mul(0.72), shirtCol, tailored), cuff);

    // Trousers: subtle front crease
    const crease = smoothstep(0.004, 0.0, abs(abs(q.x).sub(HIP_X))).mul(step(0.0, q.z)).mul(0.08);
    const trouserCol = legsCol.mul(float(1.0).sub(crease));

    // Shoes: sneakers or leather, soles, laces over the instep
    const sneaker = step(0.4, lane(5.0));
    const leatherCol = mix(color(0x201e1c), color(0x4a3524), lane(23.0));
    const sneakerCol = mix(color(0x252b32), color(0xc8c3b8), step(0.55, lane(31.0)));
    const upperCol = mix(leatherCol, sneakerCol, sneaker);
    const sole = smoothstep(0.024, 0.016, q.y);
    const soleCol = mix(color(0x191816), color(0xd5d1c8), sneaker);
    const laceCoord = q.z.mul(80.0);
    const laces = smoothstep(0.6, 0.75, fract(laceCoord))
      .mul(step(abs(abs(q.x).sub(HIP_X)), 0.016))
      .mul(step(0.0, q.z))
      .mul(step(q.z, 0.09))
      .mul(step(0.075, q.y))
      .mul(sneaker);
    const shoeCol = mix(mix(upperCol, soleCol, sole), color(0xb8b4aa), laces.mul(0.6));

    return mix(
      mix(
        mix(
          mix(
            mix(mix(torsoCol, trouserCol, isPart(partId, PART.LEG)), shoeCol, isPart(partId, PART.SHOE)),
            sleeveCol,
            isPart(partId, PART.ARM)
          ),
          skinCol,
          isPart(partId, PART.HAND)
        ),
        headCol,
        isPart(partId, PART.HEAD)
      ),
      hairPartCol,
      step(PART.HAIR - 0.5, partId)
    );
  })();

  mat.roughnessNode = Fn(() => {
    const partId = partOf();
    const skin = max(isPart(partId, PART.HAND), isPart(partId, PART.HEAD));
    const leather = isPart(partId, PART.SHOE).mul(step(lane(5.0), 0.4));
    return mix(mix(mix(float(0.86), float(0.55), skin), float(0.74), step(PART.HAIR - 0.5, partId)), float(0.38), leather);
  })();

  return mat;
}

// Share of the ambient light the suit takes (less than a real surface: the cartoon's shadow tones are deep)
const AMBIENT_SHARE = 2.0;
// The lenses: one outline, drawn on the face as seen from the front (bind-pose metres: x out from the middle of the
// face, y up), mirrored for the other eye. A smooth closed curve through the points, sharp at those marked `corner`;
// `rim` is the black rim's width. Drawn in the lens editor (tools/lens-editor.html), whose "Copy code" writes this.
const LENS_OUTLINE = {
  rim: 0.007,
  points: [
    { x: 0.0147, y: 1.6289, corner: true },
    { x: 0.0319, y: 1.6518, corner: false },
    { x: 0.0515, y: 1.665, corner: false },
    { x: 0.0683, y: 1.6715, corner: true },
    { x: 0.0717, y: 1.6482, corner: false },
    { x: 0.0679, y: 1.6256, corner: false },
    { x: 0.0587, y: 1.6103, corner: false },
    { x: 0.0393, y: 1.6069, corner: false }
  ]
};
// The other eyes there are (SUIT_STYLE.eyes picks: 0 the ones above). Big drops, wide low by the nose and narrow at the top
// outside, in a black frame that's heavier on the outside (`outer`: that much more, m) and runs up past the lens to a sharp
// `tip` ([where it ends, a point down its outside edge, a point along its top edge])
const EYE_SHAPES = [LENS_OUTLINE, {
  rim: 0.0052, outer: 0.0045,
  tip: [[0.0735, 1.6825], [0.0768, 1.655], [0.0515, 1.6614]],
  points: [
    { x: 0.0658, y: 1.6613, corner: true },
    { x: 0.0667, y: 1.6449, corner: false },
    { x: 0.0641, y: 1.6302, corner: false },
    { x: 0.0563, y: 1.6146, corner: false },
    { x: 0.0438, y: 1.6062, corner: false },
    { x: 0.0313, y: 1.6066, corner: false },
    { x: 0.0225, y: 1.6125, corner: false },
    { x: 0.0225, y: 1.6215, corner: false },
    { x: 0.0301, y: 1.6335, corner: false },
    { x: 0.0428, y: 1.6476, corner: false },
    { x: 0.0544, y: 1.6562, corner: false }
  ]
}];
// The outline as the shader gets it: the curve sampled into a closed polygon (uniforms, so the editor can reshape it
// live). The tip as the two lines it lies between (which way is out, how far out they are: far, there's none)
const LENS_SAMPLES = 48;
const lensPolygon = uniformArray(Array.from({ length: LENS_SAMPLES }, () => new THREE.Vector2()), 'vec2');
const lensRim = uniform(LENS_OUTLINE.rim), lensRimOuter = uniform(0);
const lensTip = [uniform(new THREE.Vector3(0, 0, 1)), uniform(new THREE.Vector3(0, 0, 1))], lensTipFrom = uniform(9);

// Points along a closed curve through `points` ({x, y, corner}): Hermite segments with Catmull-Rom tangents, a zero
// tangent (a sharp corner) at the corner points
function sampleLensOutline(points, count = LENS_SAMPLES) {
  const n = points.length;
  const tangent = (i) => {
    const p = points[i];
    if (p.corner) return [0, 0];
    const a = points[(i + n - 1) % n];
    const b = points[(i + 1) % n];
    return [(b.x - a.x) * 0.5, (b.y - a.y) * 0.5];
  };
  const out = [];
  for (let k = 0; k < count; k++) {
    const u = (k / count) * n;
    const i = Math.floor(u);
    const t = u - i;
    const p0 = points[i % n];
    const p1 = points[(i + 1) % n];
    const m0 = tangent(i % n);
    const m1 = tangent((i + 1) % n);
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    out.push([
      h00 * p0.x + h10 * m0[0] + h01 * p1.x + h11 * m1[0],
      h00 * p0.y + h10 * m0[1] + h01 * p1.y + h11 * m1[1]
    ]);
  }
  return out;
}

// Reshapes the lenses (on every suit material, live): { points, rim, outer, tip } (the last two if it has them)
function setLensOutline(outline) {
  sampleLensOutline(outline.points).forEach(([x, y], i) => lensPolygon.array[i].set(x, y));
  if (outline.rim !== undefined) lensRim.value = outline.rim;
  lensRimOuter.value = outline.outer || 0;
  lensTipFrom.value = outline.tip ? (outline.tip[1][1] + outline.tip[2][1]) / 2 : 9; // (only up from there)
  lensTip.forEach((line, i) => {
    if (!outline.tip) return line.value.set(0, 0, 1);
    const [t, a] = [outline.tip[0], outline.tip[i + 1]], d = [t[0] - a[0], t[1] - a[1]], l = Math.hypot(...d), out = i ? -1 : 1;
    return line.value.set(d[1] / l * out, -d[0] / l * out, -(t[0] * d[1] - t[1] * d[0]) / l * out);
  });
}

// Anti-aliased line of half-width w at distance d (both in metres). Where the surface is seen edge-on (or folds
// sharply) the distance changes fast across a pixel: the line is softened over that width but fades in proportion, so
// it keeps about the same amount of ink instead of swelling into a solid black band
const inkLine = (d, w) => {
  const fw = min(fwidth(d), 0.01);
  const fade = clamp(float(w).mul(2).div(fw.add(w)), 0.0, 1.0);
  return smoothstep(fw.add(w), fw.negate().add(w), d).mul(fade);
};
// Inside of a shape from its (approximate) signed distance in metres, anti-aliased
const fillSDF = (d) => {
  const fw = min(fwidth(d), 0.01);
  return smoothstep(fw, fw.negate(), d);
};
// Distance (in units of `period`) from x to the nearest multiple of `period`
// A web line painted by a pattern projected straight on from the front: where the surface runs front to back (the
// side of the chest, a shelf at the shoulders) the projection stretches and one line would cover a broad strip.
// Measured on the surface (how fast the distance changes per metre of skin, from the screen derivatives of both),
// the line keeps its width wherever it lands
const projectedLine = (d, w, q) => {
  const perSkin = max(abs(dFdx(d)).div(max(length(dFdx(q)), 1e-7)), abs(dFdy(d)).div(max(length(dFdy(q)), 1e-7)));
  // (only where it really is stretched: elsewhere the measurement's pixel-to-pixel noise would break lines into dots)
  const stretch = mix(float(1.0), clamp(perSkin, 0.2, 1.0), smoothstep(0.65, 0.4, perSkin));
  return inkLine(d.div(stretch), w);
};
const toGrid = (x, period) => abs(fract(x.div(period).add(0.5)).sub(0.5)).mul(period);
// Distance from p to the segment a-b (2D)
const segment = (p, a, b) => {
  const pa = p.sub(a);
  const ba = b.sub(a);
  const h = clamp(dot(pa, ba).div(dot(ba, ba)), 0.0, 1.0);
  return length(pa.sub(ba.mul(h)));
};
// ...of a stroke that is `ra` thick (half) at a and `rb` at b: negative in it
const stroke = (p, a, b, ra, rb) => {
  const pa = p.sub(a), ba = b.sub(a), h = clamp(dot(pa, ba).div(dot(ba, ba)), 0.0, 1.0);
  return length(pa.sub(ba.mul(h))).sub(mix(ra, rb, h));
};
// His spiders as they can be drawn (SUIT_STYLE.chestLogo and backLogo pick), about their own middle (m, at 100%): the
// `body`'s ovals [middle's height, half width, half height], the legs down one side as strokes, and how thick those are
// (half: at the body, at their ends)
const CHEST_LOGOS = [
  { body: [[0, 0.011, 0.024], [0.03, 0.008, 0.008]], thick: [0.0026, 0.0026], legs: [
    [[0.005, 0.012], [0.03, 0.035], [0.034, 0.06]], [[0.008, 0.004], [0.04, 0.012], [0.05, 0.03]],
    [[0.008, -0.004], [0.04, -0.014], [0.05, -0.035]], [[0.005, -0.012], [0.03, -0.035], [0.034, -0.062]]] },
  // long in the body, its legs bent up and down close by it
  { body: [[-0.0235, 0.0092, 0.0385], [0.028, 0.008, 0.0165]], thick: [0.0026, 0.0012], legs: [
    [[0.003, 0.0075], [0.029, 0.0095], [0.0345, 0.028], [0.0275, 0.055]], [[0.003, 0.0085], [0.019, 0.0145], [0.0235, 0.03], [0.0155, 0.054]],
    [[0.003, 0], [0.0275, -0.0025], [0.0315, -0.018], [0.0215, -0.064]], [[0.003, -0.004], [0.0185, -0.0115], [0.0225, -0.025], [0.0145, -0.056]]] }
];
const BACK_LOGOS = [
  { body: [0, 0.07, 0.07], thick: [0.0105, 0.0105], legs: [
    [[0.05, 0.05], [0.082, 0.072], [0.082, 0.094]], [[0.06, 0.018], [0.1, 0.03], [0.1, 0.052]],
    [[0.06, -0.018], [0.1, -0.03], [0.1, -0.052]], [[0.05, -0.05], [0.082, -0.072], [0.082, -0.094]]] },
  // a big egg of a body with short thick claws, bent down
  { body: [0, 0.0545, 0.1], thick: [0.0125, 0.0008], legs: [
    [[0.037, 0.057], [0.067, 0.0675], [0.0835, 0.041]], [[0.046, 0.022], [0.0785, 0.022], [0.0905, -0.0105]],
    [[0.046, -0.02], [0.0765, -0.0345], [0.076, -0.0655]], [[0.037, -0.052], [0.064, -0.0775], [0.053, -0.1085]]] }
];
// (each leg in `most` strokes: one with fewer has its first in two)
const logoLegs = (logo, most) => logo.legs.flatMap((l) => (l.length > most ? l : [l[0], [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2], ...l.slice(1)]));
const vec2s = (n) => uniformArray(Array.from({ length: n }, () => new THREE.Vector2()), 'vec2'), ovals = (n) => Array.from({ length: n }, () => uniform(new THREE.Vector3()));
const chestLogo = { legs: vec2s(16), body: ovals(2), thick: uniform(new THREE.Vector2()) }, backLogo = { legs: vec2s(12), body: ovals(1), thick: uniform(new THREE.Vector2()) };
function setLogos(chest, back) {
  logoLegs(chest, 3).forEach((p, i) => chestLogo.legs.array[i].set(...p)); chest.body.forEach((o, i) => chestLogo.body[i].value.set(...o)); chestLogo.thick.value.set(...chest.thick);
  back.legs.flat().forEach((p, i) => backLogo.legs.array[i].set(...p)); backLogo.body[0].value.set(...back.body); backLogo.thick.value.set(...back.thick);
}
// Nearest of the legs' strokes at p (all as thick as at the body but for the last `ends` strokes of each, which run out to the end's)
const legStrokes = (p, legs, points, thick, scale) => {
  let d = null;
  for (let l = 0; l < 4; l++) {
    for (let i = 0; i < points - 1; i++) {
      const last = i === points - 2, one = stroke(p, legs.element(l * points + i), legs.element(l * points + i + 1), thick.x, last ? thick.y : thick.x).mul(scale);
      d = d ? min(d, one) : one;
    }
  }
  return d;
};

// The suit's pattern from the bind-pose position: { color, lens (mask) } (plain node graph, shared by the colour and
// the emissive)
// The suit's look, as the suit editor (suit-editor.html) shows and writes it. Angles in radians round each part's
// own axis (0 the front of the torso / the outside of a limb); heights & lengths in metres of the standing body.
const SUIT_STYLE = {
  // colours
  red: 0x8f0032, blue: 0x00236e, ink: 0x292929, lens: 0x858585,
  // the gleam down the blue where it catches the light: how broad (0: none), and its colour
  gleam: 0, gleamColor: 0x1a4a6e,
  // which eyes (EYE_SHAPES), which spider on his chest and which on his back (CHEST_LOGOS, BACK_LOGOS)
  eyes: 0, chestLogo: 0, backLogo: 0,
  // torso: the red front panel, how far round from the front it reaches at the chest and at the waist (then blue
  // flanks), where it narrows (waist height, chest height), the belt
  chestWrap: 0.6283, waistWrap: 0.5236, waistY: 1.04, chestY: 1.235, beltBottom: 1.03, beltTop: 1.085,
  // ... and over the tops of the shoulders: how far round from the front, at what height
  shoulderWrap: 1.85, shoulderY: 1.5,
  // the top of the blue back: its height in the middle of the back, and how much the edge drops (negative) or rises
  // towards the shoulders (red above it)
  yoke: 1.47, yokeCurve: -0.03,
  // red V below the belt at the front: how far down it reaches (m) and how wide it is at the belt (radians)
  trunksDepth: 0.03, trunksWidth: 0.9425,
  // arms: the red shoulder cap down the outside of the arm (length from the shoulder, how far round), the red stripe
  // down the arm (how wide, and where round it: 0 the outside, towards the front positive), where the red glove & forearm start (share of the arm's length)
  // (capPoint: how far below that it comes to a point, on the outside of the arm, its edge falling to it from capWrap round on
  // either side; 0: it eases into the stripe)
  capLength: 0.03, capPoint: 0, capWrap: 0.8727, stripeWrap: 1.3963, stripeCenter: 0.6, gloveStart: 0.65,
  // legs: the boots' top (and how far it dips to a point at the shin), the red stripe down the inside of each leg
  bootTop: 0.335, bootPoint: 0, innerStripe: 0,
  // webbing: line half-width; torso: strands (counted all the way round the neck) & ring spacing; limbs: spokes, ring spacing; head: spokes, ring spacing
  line: 0.0012, chestStrands: 24, chestRings: 0.034, limbSpokes: 10, limbRings: 0.055, headSpokes: 20, headRings: 0.4,
  // ... and how much each cross line (ring) sags between two strands (1 = the original scallops, 0 = straight)
  ringSag: 0.5,
  // ... and the height below which the torso's strands stop fanning out and run straight down, following the body
  // (they bend over the 12 cm above it)
  fanEnd: 1.345,
  // ... and how close together they are at the waist, as a share of their spacing at the fanEnd height (they close
  // in between the two, like the red panel, for a V-shaped torso; 1 = straight down)
  waistPinch: 0.7,
  // spiders: chest (black) size & height, back (red) size & height
  chestSpider: 0.75, chestSpiderY: 1.345, backSpider: 1.05, backSpiderY: 1.31,
  // the black ink line round his silhouette: its thickness (1 = the original, about two pixels on screen), what it's never thinner
  // than (m: up close it would be, next to his webbing), and how thick the same line is along his jaw (a share of it; 0: none)
  outline: 0.2, outlineNear: 0, jawLine: 0
};
// Live uniforms for every setting (the suit editor changes them without rebuilding anything)
const suitUniforms = Object.fromEntries(Object.entries(SUIT_STYLE).map(([k, v]) => [k, uniform(['red', 'blue', 'ink', 'lens', 'gleamColor'].includes(k) ? new THREE.Color(v) : v)]));
// The blue of his back and of his arms ends in one line, from glove to glove, and `yoke` moves all of it. This is how far the
// arms' own edge (as their cap and stripe settings place it) has to go down with it, to meet the back's at his shoulder: by an
// angle further round the arm, the whole way down it; or, for a cap that comes to a point, by a length further down the arm (m)
const BACK_LINE = { yoke: 1.495, edge: 0.8727, arm: 0.06, point: 1.5 }; // (a height where the two do meet, his arm's edge there (rad), how thick his arm is (m); and with a point: how far above the arm's edge the back's is)
const easeIn = (t) => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
function backLineDrop(S) {
  if (S.capPoint > 0.001) return BACK_LINE.point - S.capLength - S.capPoint * Math.max(0, 1 - Math.PI / 2 / Math.max(S.capWrap, 0.01)) - S.yoke;
  const stripe = S.stripeWrap - S.stripeCenter, own = stripe + (Math.max(stripe, S.capWrap) - stripe) * easeIn(S.capLength / 0.02);
  return Math.acos(Math.max(-1, Math.min(1, Math.cos(BACK_LINE.edge) + (S.yoke - BACK_LINE.yoke) / BACK_LINE.arm))) - own;
}
// ...and the other way round, for the editors: what else changes with these settings. The back's top goes along with his arms'
// edge, as far as that has moved since `from` (the whole suit)
function suitChange(from, changes) {
  const to = { ...from, ...changes }, pointed = to.capPoint > 0.001, still = backLineDrop(from) - backLineDrop(to);
  if ('yoke' in changes) return changes;
  if (!still || pointed !== from.capPoint > 0.001) return { ...changes, yoke: from.yoke }; // (his arms' edge is where it was, or is another kind of edge)
  const edge = Math.acos(Math.max(-1, Math.min(1, Math.cos(BACK_LINE.edge) + (from.yoke - BACK_LINE.yoke) / BACK_LINE.arm))) + still;
  const yoke = pointed ? from.yoke - still : BACK_LINE.yoke + BACK_LINE.arm * (Math.cos(Math.max(0, Math.min(Math.PI, edge))) - Math.cos(BACK_LINE.edge));
  return { ...changes, yoke: Math.max(1.2, Math.min(1.65, yoke)) };
}
const armsDrop = uniform(0);
const oneOf = (list, i) => list[Math.max(0, Math.min(list.length - 1, Math.round(i) || 0))];
function setSuitStyle(style) {
  for (const [k, v] of Object.entries(style)) {
    const u = suitUniforms[k];
    if (!u) continue;
    if (u.value && u.value.isColor) u.value.set(v);
    else u.value = v;
  }
  armsDrop.value = backLineDrop(Object.fromEntries(['yoke', 'capLength', 'capPoint', 'capWrap', 'stripeWrap', 'stripeCenter'].map((k) => [k, suitUniforms[k].value])));
  if (style.eyes !== undefined) setLensOutline(oneOf(EYE_SHAPES, style.eyes));
  if (style.chestLogo !== undefined || style.backLogo !== undefined) setLogos(oneOf(CHEST_LOGOS, suitUniforms.chestLogo.value), oneOf(BACK_LOGOS, suitUniforms.backLogo.value));
}
setSuitStyle(SUIT_STYLE); // (the eyes and the spiders he starts with)

// The ink line round him, how thick it is (m) at this distance (m)
const outlineWidth = (dist) => max(clamp(dist.mul(0.0024), 0.004, 0.025).mul(suitUniforms.outline), suitUniforms.outlineNear);
// His jaw's edge, where that line runs on over him, between his face and his neck: from the middle of his chin back along it and
// up behind it to where it runs out (his left side: a place on the head he was made with, the paint's, so it stays on his jaw
// whatever he's sculpted into), and which way is across it on his skin there, up onto his face
const JAW_EDGE = [
  [0, 1.5513, 0.0787, 0, 0.86, 0.5],
  [0.0131, 1.551, 0.0757, 0.53, 0.78, 0.33],
  [0.0187, 1.5437, 0.0665, 0.84, 0.53, -0.13],
  [0.02, 1.5355, 0.0556, 0.83, 0.56, -0.05],
  [0.0246, 1.533, 0.0438, 0.64, 0.62, 0.46],
  [0.0331, 1.5379, 0.0343, 0.25, 0.63, 0.74],
  [0.0417, 1.5458, 0.0272, 0.13, 0.51, 0.85],
  [0.0501, 1.5549, 0.0213, 0.1, 0.37, 0.92],
  [0.0593, 1.5643, 0.0177, 0.08, 0.27, 0.96],
  [0.0666, 1.5753, 0.0142, 0.06, 0.2, 0.98],
  [0.0731, 1.5872, 0.012, -0.01, 0.12, 0.99],
  [0.0778, 1.6, 0.0113, -0.09, 0.06, 0.99],
  [0.0804, 1.6135, 0.011, -0.19, 0.06, 0.98]
];

// His arms' own middle line, for the paint on his trunk beside them: where from (m), and how far out they were sculpted (rad)
const ARM_LINE = { root: 0.15, out: 1 };
function suitPattern(place) {
  const U = suitUniforms;
  const isPart = (partId, id) => step(abs(partId.sub(id)), 0.25);
  const TAU = Math.PI * 2;
  const partId = attribute('skin', 'vec4').w;
  const extra = attribute('extra', 'vec3');
  const along = extra.z;
  const q = attribute(place, 'vec3');
  const side = step(0.0, q.x).mul(2.0).sub(1.0);
  const head = max(isPart(partId, PART.HEAD), step(PART.HAIR - 0.5, partId));
  const hand = isPart(partId, PART.HAND);
  const arm = isPart(partId, PART.ARM);
  const leg = isPart(partId, PART.LEG);
  const foot = isPart(partId, PART.SHOE);
  const torso = isPart(partId, PART.BODY);
  // Angle round the loft's own axis (torso: 0 at his left side, pi/2 at the front; limbs: 0 on the outside, pi/2 at
  // the front, -pi/2 at the back)
  const limbAngle = atan(extra.y, extra.x.mul(side));
  const torsoAngle = atan(extra.y, extra.x);
  const line = U.line;

  // Red or blue
  // torso: a red front panel wrapping round the chest and narrowing to the waist (blue flanks), red above the yoke,
  // a red belt, and a red V below it running into the inner leg stripes; a blue back
  const fromFront = abs(torsoAngle.sub(Math.PI / 2));
  const frontWidth = mix(mix(U.waistWrap, U.chestWrap, smoothstep(U.waistY, U.chestY, q.y)), U.shoulderWrap, smoothstep(U.chestY.add(0.05), U.shoulderY, q.y));
  const chest = step(fromFront, frontWidth).mul(step(U.beltTop, q.y));
  const belt = step(U.beltBottom, q.y).mul(step(q.y, U.beltTop));
  const trunksV = step(fromFront, q.y.sub(U.beltBottom.sub(U.trunksDepth)).div(max(U.trunksDepth, 0.001)).mul(U.trunksWidth)).mul(step(q.y, U.beltBottom));
  // arms: a red stripe down the outside, as wide as the shoulder's cap up there and easing into its own width below it
  // (measured along the arm and round it, so it stays put whatever the arm does), the red glove & forearm; blue between
  const capEased = (a) => float(1.0).sub(smoothstep(U.capLength.div(0.55), U.capLength.div(0.55).add(0.25), a)).mul(smoothstep(0.0, 0.02, U.capLength));
  // (with a point, it's red all round the arm above an edge that falls from the cap's length, capWrap round from the outside,
  // to its point on the outside: how far below that edge a place is (m), by how far down the arm it is and where round it)
  const pointed = step(0.001, U.capPoint);
  const belowCap = (a, round) => a.mul(0.55).sub(U.capLength.add(armsDrop)).sub(U.capPoint.mul(clamp(float(1.0).sub(abs(round).div(max(U.capWrap, 0.01))), 0.0, 1.0)));
  const capShare = (a) => capEased(a).mul(float(1.0).sub(pointed));
  const [stripeBack, stripeFront] = [U.stripeCenter.sub(U.stripeWrap), U.stripeCenter.add(U.stripeWrap)];
  // (its back edge goes down with the blue of his back: see backLineDrop. Never past the front one, nor round to it from behind)
  const armBack = (a) => clamp(mix(stripeBack, min(stripeBack, U.capWrap.negate()), capShare(a)).sub(armsDrop.mul(max(capShare(a), clamp(U.stripeWrap.mul(5.0), 0.0, 1.0)))), -Math.PI, max(stripeFront, stripeBack));
  const armFront = mix(stripeFront, max(stripeFront, U.capWrap), capShare(along));
  const armRed = max(max(step(U.gloveStart, along), pointed.mul(step(belowCap(along, limbAngle), 0.0))), step(armBack(along), limbAngle).mul(step(limbAngle, armFront)));
  // the blue back's top edge, one line from arm to arm: yoke in the middle of the back, curving by yokeCurve out to his
  // sides (by how far across his back it is: by the angle round him it came to a point in the middle, where his neck's
  // thin), and coming in to the red of the arm's own stripe at the seam (`along` is how near that is, on his trunk). Each as
  // how far above the edge a point is (m)
  const acrossBack = abs(q.x).div(0.15);
  const overTop = max(q.z.add(U.shoulderWrap.sub(Math.PI / 2).mul(0.18)), 0.0).mul(0.8); // (forward over his shoulders it's red sooner)
  // (his spine's in a groove, and his shoulder blades stand out: seen from above, as in the game, a level line across them goes up
  // and down. So where his back is further in than it is at its fullest at that height, the line's lower)
  const fullest = max(q.y.sub(1.425), 0.0).mul(0.4).sub(0.106);
  const groove = clamp(q.z.sub(fullest), 0.0, 0.02).mul(0.27).mul(float(1.0).sub(pointed));
  const aboveBack = q.y.sub(U.yoke.add(U.yokeCurve.mul(acrossBack.mul(acrossBack)))).add(overTop).add(groove);
  const [sx, sy, sz] = [abs(q.x).sub(ARM_LINE.root), q.y.sub(1.43), q.z.add(0.015)]; // (from his shoulder joint, arms out as he was sculpted)
  const [ac, as] = [Math.cos(ARM_LINE.out), Math.sin(ARM_LINE.out)];
  const downArm = sx.mul(as).sub(sy.mul(ac)).add(0.022).div(0.572), armEdge = armBack(downArm);
  const outArm = sx.mul(ac).add(sy.mul(as)).mul(0.99);
  const aboveArm = mix(sz.mul(cos(armEdge)).sub(outArm.mul(sin(armEdge))), belowCap(downArm, atan(sz, outArm)).negate(), pointed);
  const backRed = step(0.0, mix(aboveBack, aboveArm, along));
  const behind = step(Math.PI / 2, fromFront);
  const torsoRed = max(max(mix(chest, backRed, behind), belt), trunksV);
  // legs: red boots (the top dipping to a point at the front of the shin) and stripes down the inside
  const bootTop = U.bootTop.add(smoothstep(0.6, 0.0, abs(limbAngle.sub(Math.PI / 2))).mul(U.bootPoint));
  const innerStripe = step(float(Math.PI).sub(U.innerStripe), abs(limbAngle));
  const legRed = max(step(q.y, bootTop), innerStripe);
  const red0 = max(max(max(head, hand), max(foot, arm.mul(armRed))), max(leg.mul(legRed), torso.mul(torsoRed)));

  // Webbing over the red: straight strands with only a slight sag between them, as drawn in the cartoon. Like the
  // real suits, the whole web has one centre, between the eyes: the strands leave it, run over the head, down the
  // back of the head & neck and fan out over the shoulders, chest and back, crossed by rings round it. No other
  // strands meet at a point.
  // head: strands radiating evenly from between the eyes (F), crossed by rings round it.
  // Strands: angles round a line that starts at F, runs back into the head and bends down (a quarter circle, radius
  // 10 cm) into the neck, then straight down it. Seen from the front they are straight lines out from F, evenly
  // spaced; round the sides and back they follow the bend down to the neck, where they end evenly spaced round it.
  // The line never comes out through the head, so the strands meet nowhere but between the eyes.
  const hBend = 0.1;
  const hUp = max(q.y.sub(1.626 - hBend), 0.0);
  const hIn = max(float(0.092).sub(q.z), 0.0);
  const hOut = length(vec2(hUp, hIn)).sub(hBend);
  const hAcross = length(vec2(q.x, hOut));
  const hPhi = atan(hOut, q.x);
  const hSpokes = toGrid(hPhi, float(TAU).div(U.headSpokes)).mul(hAcross);
  // Rings: the distance from F, divided by the distance from a point at the base of the neck (so they are circles
  // round F on the face, and further out lean back: over the top of the head and under the chin, then across the
  // back of the head and round the neck, never closing into a circle on the back of the head)
  const hU = length(q.sub(vec3(0.0, 1.626, 0.092))).div(length(q.sub(vec3(0.0, 1.4, -0.01)))).mul(0.248);
  const hSag = abs(sin(hPhi.mul(U.headSpokes).mul(0.5))).mul(U.ringSag.mul(0.004)).mul(smoothstep(0.035, 0.09, hU));
  const hRings = toGrid(hU.sub(hSag).sub(0.044), U.headRings.mul(0.1)).add(step(hU, 0.024));
  const headWeb = max(inkLine(hSpokes, line).mul(step(0.0015, hAcross)), projectedLine(hRings, line, q));
  // torso: the head's strands carried on, as on a cape laid over him with its hole at the neck. Strands: straight
  // down the neck (angles round the neck's axis, as the head's end there), out over the trapezius & shoulders (still
  // straight out from the neck seen from above), then down the chest and the back, fanning out. Rings: round the
  // neck, then at equal distances along that cape (level round the neck, loops round its base on the shoulders,
  // arcs across the chest and back).
  // tAway: how far along the cape the point is from the neck's axis towards the front (+) or the back (-): the
  // level distance, plus the drop below the line of the trapezius & shoulder tops (blended in from the sides, where
  // it would otherwise jump from front to back)
  const tZ = q.z.add(0.008);
  const tTop = float(1.5).sub(clamp(abs(q.x).sub(0.05), 0.0, 0.11).mul(0.55));
  const tDrop = max(tTop.sub(q.y), 0.0);
  const tSide = clamp(tZ.div(0.06), -1.0, 1.0);
  // (for the strands the drop stops counting below the fanEnd height, easing in over the 12 cm above it: from there
  // down they stop spreading and run down following the body's depth, closing in towards the waist by waistPinch;
  // the rings keep the full drop)
  const tBend = U.fanEnd.add(0.12);
  const tEase = clamp(min(tBend, tTop).sub(q.y), 0.0, 0.12);
  const tDropFan = max(tTop.sub(max(q.y, tBend)), 0.0).add(tEase).sub(tEase.mul(tEase).div(0.24));
  const tPinch = mix(U.waistPinch, 1.0, smoothstep(U.waistY, max(U.fanEnd, U.waistY.add(0.01)), q.y));
  const tAway = tZ.add(tSide.mul(tDropFan)).mul(tPinch);
  const tr = length(vec2(q.x, tAway));
  const tPhi = atan(q.x, tAway);
  const tAlong0 = length(vec2(q.x, tZ.add(tSide.mul(tDrop)))).sub(max(q.y.sub(1.5), 0.0));
  // (the neck carries only the head's strands, so every line runs on from the mask; the rest start at the ring
  // round the base of the neck, where the web spreads out. They line up when the torso's count is a multiple of the
  // head's. Each ring sags between the strands that cross it.)
  const tBase = max(floor(float(0.055).div(U.chestRings).add(0.5)), 1.0).mul(U.chestRings);
  const tSagNeck = abs(sin(tPhi.mul(U.headSpokes).mul(0.5))).mul(U.ringSag.mul(0.008));
  const tSagBody = abs(sin(tPhi.mul(U.chestStrands).mul(0.5))).mul(U.ringSag.mul(0.008));
  const tAlong = tAlong0.add(mix(tSagNeck, tSagBody, step(tBase.add(U.chestRings.mul(0.5)), tAlong0)));
  const tRings = toGrid(tAlong, U.chestRings);
  const tOnBody = step(tBase, tAlong0.add(tSagNeck));
  const tSpokes = toGrid(tPhi, float(TAU).div(mix(U.headSpokes, U.chestStrands, tOnBody))).mul(tr);
  const torsoWeb = max(projectedLine(tSpokes, line, q), projectedLine(tRings, line, q));
  // limbs: strands along them, rings round them
  const lR = length(extra.xy);
  const lSpokes = toGrid(limbAngle, float(TAU).div(U.limbSpokes)).mul(lR);
  const lSag = abs(sin(limbAngle.mul(U.limbSpokes).mul(0.5))).mul(U.ringSag.mul(0.008));
  const armRings = toGrid(along.mul(0.6).add(lSag), U.limbRings);
  const legRings = toGrid(q.y.add(lSag), U.limbRings.mul(1.09));
  // (none on the arm's rounded top end: it sits inside the shoulder, and the first ring would paint it solid black
  // where a slimmer chest lets it show)
  const armWeb = max(inkLine(lSpokes, line), inkLine(armRings, line)).mul(step(0.03, along));
  const legWeb = max(inkLine(lSpokes, line), inkLine(legRings, line));
  // gloves & feet: a few lines across and one along
  const handWeb = max(inkLine(toGrid(q.y, 0.035), line.mul(0.8)), inkLine(abs(q.z.sub(0.012)), line.mul(0.8)));
  const footWeb = max(inkLine(toGrid(q.z.add(0.02), 0.05), line), inkLine(abs(q.x.sub(side.mul(HIP_X))), line))
    .mul(step(0.03, q.y));

  // Lenses (the lens outline: LENS_OUTLINE)
  const faceFront = smoothstep(-0.03, -0.01, q.z).mul(head);
  // Signed distance to the outline (negative inside): the nearest of its edges, the sign from how many of them a
  // ray out along +x crosses
  const lp = vec2(abs(q.x), q.y);
  let edge = float(1.0);
  let inside = float(0.0);
  for (let i = 0; i < LENS_SAMPLES; i++) {
    const a = lensPolygon.element(i);
    const b = lensPolygon.element((i + 1) % LENS_SAMPLES);
    edge = min(edge, segment(lp, a, b));
    const spans = abs(step(a.y, lp.y).sub(step(b.y, lp.y)));
    const crossX = a.x.add(b.x.sub(a.x).mul(lp.y.sub(a.y)).div(b.y.sub(a.y).add(1e-7)));
    inside = inside.add(spans.mul(step(lp.x, crossX)));
  }
  const lensD = edge.mul(float(1.0).sub(mod(inside, 2.0).mul(2.0)));
  const lens = fillSDF(lensD).mul(faceFront);
  const tipD = max(max(dot(lp, lensTip[0].xy).add(lensTip[0].z), dot(lp, lensTip[1].xy).add(lensTip[1].z)), lensTipFrom.sub(lp.y));
  const rimD = lensD.sub(lensRim.add(lensRimOuter.mul(smoothstep(0.04, 0.07, lp.x))));
  const rim = fillSDF(min(rimD, tipD)).mul(faceFront);

  // The ink line of his silhouette carried on along his jaw, running out to nothing at its end behind it. A drawn line: as thick
  // on screen as the rest of his outline whichever way the skin it's on is turned (measured across his view, not along the skin)
  const jawAt = vec3(abs(q.x), q.y, q.z);
  let jaw = { far: float(1.0), off: float(1.0), across: vec3(0.0, 1.0, 0.0), thick: float(0.0) };
  const jawThick = (k) => Math.min(1, (JAW_EDGE.length - 1 - k) / 2.5);
  for (let i = 0; i < JAW_EDGE.length - 1; i++) {
    const [a, b] = [JAW_EDGE[i], JAW_EDGE[i + 1]], ba = [0, 1, 2].map((k) => b[k] - a[k]);
    const pa = jawAt.sub(vec3(a[0], a[1], a[2])), h = clamp(dot(pa, vec3(...ba)).div(ba[0] ** 2 + ba[1] ** 2 + ba[2] ** 2), 0.0, 1.0);
    const from = pa.sub(vec3(...ba).mul(h)), across = mix(vec3(a[3], a[4], a[5]), vec3(b[3], b[4], b[5]), h);
    const far = length(from), nearer = far.lessThan(jaw.far);
    jaw = {
      far: min(far, jaw.far), off: select(nearer, dot(from, across), jaw.off), across: select(nearer, across, jaw.across),
      thick: select(nearer, mix(float(jawThick(i)), float(jawThick(i + 1)), h), jaw.thick)
    };
  }
  const toEye = cameraPosition.sub(positionWorld), eyeWay = normalize(toEye);
  const pixel = [dFdx, dFdy].map((d) => max(length(cross(d(positionWorld), eyeWay)), 1e-7)); // (how much of the view one covers, m)
  const jawSlope = length(vec2(...[dFdx, dFdy].map((d, i) => dot(jaw.across, d(q).mul(vec3(side, 1.0, 1.0))).div(pixel[i]))));
  const jawHalf = outlineWidth(length(toEye)).mul(0.65).mul(U.jawLine).mul(jaw.thick), soft = max(pixel[0], pixel[1]).mul(0.8);
  const jawInk = smoothstep(jawHalf.add(soft), jawHalf.sub(soft), abs(jaw.off).div(max(jawSlope, 0.2)))
    .mul(clamp(jawHalf.div(soft), 0.0, 1.0)).mul(smoothstep(0.016, 0.012, jaw.far)).mul(head);

  // Spiders: small and black on the chest (thin legs), big and red on the blue back (a round body, short thick legs
  // with hooked ends); each drawn at its size about its centre
  const front = step(0.02, q.z).mul(torso);
  const back = step(q.z, -0.02).mul(torso);
  const cs = U.chestSpider;
  const cp = vec2(abs(q.x), q.y.sub(U.chestSpiderY)).div(cs);
  const oval = (p, o) => length(vec2(p.x.div(o.y), p.y.sub(o.x).div(o.z)));
  const chestBody = max(step(oval(cp, chestLogo.body[0]), 1.0), step(oval(cp, chestLogo.body[1]), 1.0));
  const chestLegs = legStrokes(cp, chestLogo.legs, 4, chestLogo.thick, cs);
  const chestSpider = max(chestBody, inkLine(chestLegs.add(chestLogo.thick.x.mul(cs)), chestLogo.thick.x.mul(cs))).mul(front);
  const bs = U.backSpider;
  const bp = vec2(abs(q.x), q.y.sub(U.backSpiderY)).div(bs);
  const backBody = oval(bp, backLogo.body[0]).sub(1.0).mul(backLogo.body[0].y);
  const backSpider = max(fillSDF(backBody.mul(bs)), fillSDF(legStrokes(bp, backLogo.legs, 3, backLogo.thick, bs))).mul(back);
  const isRed = max(red0, backSpider);

  const web = max(
    max(head.mul(headWeb), torso.mul(torsoWeb)),
    max(max(arm.mul(armWeb), leg.mul(legWeb)), max(hand.mul(handWeb), foot.mul(footWeb)))
  ).mul(red0).mul(float(1.0).sub(backSpider));

  const suit = mix(U.blue, mix(U.red, U.ink, web), isRed);
  return { color: mix(mix(suit, U.ink, max(max(chestSpider, rim), jawInk)), U.lens, lens), lens, blue: float(1.0).sub(isRed) };
}

/**
 * Spider-Man's suit, drawn like the 1990s animated series: flat red and blue, cel-shaded (a toon material: one hard
 * step from lit to shadow), thin dark webbing over the red radiating from the face and from the chest spider, big
 * pale lenses in thick black rims, a small black spider on the chest and a big red one on the blue back, a red belt,
 * red boots, red stripes down the inner legs and the outsides of the arms. Painted from the bind-pose position (and the
 * loft's own axes), so the pattern stays on the body whatever pose the bones take. Meant for the hero geometry
 * (buildPersonGeometry(detail, true)). With a crowd's `pose` buffer it skins itself like the crowds do; without one
 * it's for an ordinary THREE.SkinnedMesh (which also draws on the WebGL 2 fallback, where the storage-buffer crowds
 * can't). `place` is the attribute that has where each point is when he stands with his arms hanging.
 */
function createSpiderSuitMaterial(pose = null, place = 'position') {
  const mat = new THREE.MeshToonNodeMaterial();
  if (pose) applySkinning(mat, pose);
  const pattern = suitPattern(place);
  mat.colorNode = pattern.color;
  // Cel shading. The toon model already lights in one hard step (lit or not, no fall-off across the form); what's
  // left to flatten: the ambient, which a real surface takes more of facing the sky than the ground (and from the
  // environment map), so the shadow side came out in soft bands: here it's one flat colour for every direction.
  // Shadows the buildings (or his own head) cast: looked up a few centimetres off the skin along its normal (the city's
  // shadow map is coarse for a body this size, and its grazing self-shadow broke into a dotted pattern), with a hard
  // edge like a painted shadow's
  const toonLighting = mat.setupLightingModel.bind(mat);
  mat.setupLightingModel = (builder) => {
    const model = toonLighting(builder);
    model.indirect = ({ context }) => {
      context.reflectedLight.indirectDiffuse.addAssign(cityUniforms.uAmbientFlat.mul(BRDF_Lambert({ diffuseColor: diffuseColor.rgb })).mul(AMBIENT_SHARE));
    };
    return model;
  };
  mat.receivedShadowPositionNode = positionWorld.add(normalWorld.mul(0.07));
  mat.receivedShadowNode = Fn(([shadow]) => smoothstep(0.4, 0.6, shadow));
  // The lenses don't shade: pale and bright whichever way they face (dimmer at night). At night the rest of the suit
  // gets a little soft light from above, shaded with his shape (stronger on what faces up, fading underneath, like a
  // sky fill), so its red and blue still read in the dark without looking lit from inside (nothing by day)
  mat.emissiveNode = Fn(() => {
    const night = smoothstep(0.6, 1.6, cityUniforms.uInteriorGlow);
    const up = clamp(normalWorld.y.mul(0.5).add(0.5), 0.0, 1.0);
    const fill = diffuseColor.rgb.mul(up.mul(up).mul(0.12).add(0.02)).mul(night);
    return mix(fill, suitUniforms.lens.mul(mix(0.45, 0.12, night)), pattern.lens);
  })();
  // Cartoon colour: the light's brightness, not its tint. The golden-hour sun and the blue sky would turn the red
  // orange and the lenses cream; the cel colours keep (most of) their own hue at any time of day, only lighter or
  // darker, with the shadow tones a little greyer, like the painted shadow colours of the cartoon
  mat.outputNode = Fn(() => {
    const lw = vec3(0.2126, 0.7152, 0.0722);
    const albedo = diffuseColor.rgb;
    // (the gleam down the blue: where he'd shine if he were polished, as one flat strip of a lighter colour)
    const half = normalize(normalize(cityUniforms.uSkySunDir).add(normalize(cameraPosition.sub(positionWorld))));
    const shine = float(1.0).sub(suitUniforms.gleam.mul(0.3)), facing = dot(normalWorld, half);
    const gleam = smoothstep(shine, shine.add(0.015), facing).mul(step(0.001, suitUniforms.gleam)).mul(pattern.blue);
    const level0 = dot(output.rgb, lw).div(max(dot(albedo, lw), 0.001));
    // ...and within the range the cartoon's colours keep: a stronger sun (midday) no longer bleaches them pale, and
    // at night they keep some of their colour instead of sinking into mud (still darker, and still lit by the lamps)
    const level = min(max(level0, level0.mul(0.5).add(0.22)), 1.3);
    const neutral = mix(albedo, suitUniforms.gleamColor, gleam).mul(level);
    const grey = dot(neutral, lw);
    const shadowGrey = smoothstep(0.3, 0.06, grey).mul(0.5);
    return vec4(mix(output.rgb, mix(neutral, vec3(grey), shadowGrey), 0.85), output.a);
  })();
  return mat;
}

// Black, back faces only, every vertex pushed out along its (skinned) normal: what shows round the edge of the body is
// a line. Its width grows with the distance to the camera (so it stays about two pixels thick on screen), within limits
// (never a thick black shell far away, never a hairline up close): outlineWidth
function createInkOutlineMaterial() {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  mat.colorNode = suitUniforms.ink;
  mat.positionNode = Fn(() => {
    const dist = length(cameraPosition.sub(positionLocal));
    return positionLocal.add(normalLocal.mul(outlineWidth(dist)));
  })();
  mat.fog = true;
  return mat;
}

// ============================================================================
// 4. CROWD: ONE INSTANCED, SKINNED DRAW PER LEVEL OF DETAIL
// ============================================================================
class PersonCrowd {
  /**
   * @param {number} maxCount - most people drawn at once
   * @param {{ farDistance?: number, castShadow?: boolean }} options - beyond farDistance (m) people use the far LOD
   */
  constructor(maxCount, { farDistance = 34, castShadow = true, createMaterial = createPersonMaterial } = {}) {
    this.farDistance = farDistance;
    this.lods = [1, 0].map((detail) => {
      const pose = attributeArray(maxCount * STRIDE, 'vec4').toReadOnly();
      const mesh = new THREE.Mesh(buildPersonGeometry(detail), createMaterial(pose));
      mesh.name = detail ? 'PeopleNear' : 'PeopleFar';
      mesh.count = 1; // one (degenerate) person until the first frame, so the pipelines compile up front
      mesh.frustumCulled = false;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      return { pose, mesh, count: 0, max: maxCount };
    });
    this.meshes = this.lods.map((l) => l.mesh);
  }

  begin() {
    for (const l of this.lods) l.count = 0;
  }

  add(rig, distance = 0) {
    const l = this.lods[distance > this.farDistance ? 1 : 0];
    if (l.count >= l.max) return;
    l.pose.value.array.set(rig.pose, l.count * STRIDE * 4);
    l.count++;
  }

  end() {
    for (const l of this.lods) {
      l.mesh.count = l.count;
      if (l.count === 0) continue;
      const attr = l.pose.value;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, l.count * STRIDE * 4);
      attr.needsUpdate = true;
    }
  }
}

// ============================================================================
// 5. PERSON RIG: PLANTED FOOTSTEPS, TWO-BONE IK & A GAIT THAT FOLLOWS THE FEET
// ============================================================================
const GAIT = {
  dutyWalk: 0.6, // share of the gait cycle each foot spends on the ground (a walk always has a foot down)
  dutyRun: 0.29, // ...and running (both feet off the ground in between)
  minCadence: 0.95, // gait cycles per second stepping on the spot
  startCadence: 0.72,
  turnRate: 3.4, // rad/s
  spread: 0.074, // each foot's distance from the line of travel
  toeOut: 0.09,
  heelStrike: -0.26, // foot pitch at heel strike (toes up) and toe-off (heel up)
  toeOff: 0.72,
  heelRoll: 0.14, // share of the stance spent rolling onto the sole, and when the heel comes up
  heelOff: 0.5
};
const HEEL = new THREE.Vector3(0, -ANKLE_H, -0.07); // heel contact, from the ankle
const TOE_JOINT = new THREE.Vector3(0, 0.02 - ANKLE_H, 0.135);

const PEDESTRIAN_DIVE_DURATION = 2.5;
// Time, pelvis height/pitch, chest/head pitch, hand height/forward/spread, left and right ankle height/forward,
// foot pitch. The hands catch the landing; a short prone pause leads into a push-up, one knee under the body,
// and a staggered rise. Positions are metres in the escape direction, before each person's height scaling.
const DIVE_POSES = [
  [0,    0.957, 0.035, 0.05, 0.05, 0.82, 0.03, 0.23, 0.08, 0,     0.08, 0,     0],
  [0.12, 0.79,  0.38,  0.50, 0.10, 0.76, 0.42, 0.27, 0.08, -0.06, 0.08, 0.10,  0.15],
  [0.30, 1.10,  0.88,  1.05, 0.65, 0.92, 0.76, 0.29, 0.61, -0.55, 0.72, -0.52, 0.9],
  [0.55, 0.50,  1.45,  1.46, 1.05, 0.10, 0.72, 0.32, 0.32, -0.70, 0.41, -0.64, 1.35],
  [0.72, 0.135, 1.49,  1.45, 1.10, 0.08, 0.60, 0.32, 0.16, -0.80, 0.19, -0.76, 1.4],
  [1.15, 0.135, 1.49,  1.45, 1.10, 0.08, 0.60, 0.32, 0.16, -0.80, 0.19, -0.76, 1.4],
  [1.55, 0.40,  1.10,  1.00, 0.25, 0.11, 0.57, 0.30, 0.10, -0.44, 0.12, -0.50, 0.9],
  [1.90, 0.65,  0.55,  0.60, 0.10, 0.62, 0.40, 0.27, 0.08, 0.15,  0.12, -0.35, 0.3],
  [2.20, 0.83,  0.20,  0.30, 0.08, 0.80, 0.20, 0.25, 0.08, 0.03,  0.08, -0.03, 0],
  [PEDESTRIAN_DIVE_DURATION, 0.957, 0.035, 0.05, 0.05, 0.82, 0.03, 0.23, 0.08, 0, 0.08, 0, 0]
];

const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qPelvis = new THREE.Quaternion();
const _qChest = new THREE.Quaternion();
const _qUpper = new THREE.Quaternion();
const _qRoot = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _pelvis = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _target = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _front = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _bx = new THREE.Vector3();
const _by = new THREE.Vector3();
const _bz = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _rootPos = new THREE.Vector3();
const _euler = new THREE.Euler();
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const qX = (out, a) => out.setFromAxisAngle(AX, a);
const qY = (out, a) => out.setFromAxisAngle(AY, a);
const qZ = (out, a) => out.setFromAxisAngle(AZ, a);

function makeFoot(side) {
  return {
    side,
    swing: false,
    // planted: ground point under the ankle (foot flat), heading
    px: 0, py: 0, pz: 0, yaw: 0,
    // current ankle, foot pitch (+ heel up), toe bend (relative), ground contact 0..1
    ax: 0, ay: 0, az: 0, pitch: 0, toe: 0, contact: 1,
    // lift-off state and landing target during a swing
    w: 0, lx: 0, ly: 0, lz: 0, lyaw: 0, lpitch: 0, ltoe: 0, lground: 0,
    tx: 0, ty: 0, tz: 0, tyaw: 0
  };
}

class PersonRig {
  /**
   * @param {object} o - seed (dresses them), scale (height / 1.75 m), female, girth (build, ~0.9-1.15),
   *   hair (0 short .. 0.5 voluminous .. 1 long), armSwing & stride (gait personality, ~1)
   */
  constructor({ seed = 0, scale = 1, female = false, girth = 1, hair = 0.2, armSwing = 1, stride = 1, bind = null } = {}) {
    this.seed = seed;
    this.s = scale;
    this.female = female ? 1 : 0;
    this.girth = girth;
    this.hair = hair;
    this.armSwing = armSwing;
    this.stride = stride;
    this.bind = bind || BIND[this.female]; // (a hero's own skeleton: heroBind)
    this.placed = false;
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.gait = 0; // how much of the walking motion shows (0 standing .. 1 walking)
    this.run = 0;
    this.phase = 0.05;
    this.pelvisY = 0;
    this.sway = 0;
    this.air = 0;
    this.diving = false;
    this.diveGround = 0;
    this.time = seed * 7.3;
    this.feet = [makeFoot(1), makeFoot(-1)];
    this.pose = new Float32Array(STRIDE * 4);
    this.pose.set([seed, this.female, girth, hair], (STRIDE - 1) * 4);
  }

  get legLength() {
    return (THIGH + SHIN) * this.s;
  }

  // Standing still at (x, z) facing yaw, feet side by side on the ground
  reset(x, z, yaw, ground, owner = null) {
    const s = this.s;
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vx = this.vz = this.speed = 0;
    this.gait = this.run = this.sway = this.air = 0;
    this.diving = false;
    this.phase = 0.05;
    for (const foot of this.feet) {
      this.restPoint(foot, x, z, yaw, _v);
      foot.px = _v.x;
      foot.pz = _v.z;
      foot.py = ground(owner, _v.x, _v.z);
      foot.yaw = yaw + foot.side * GAIT.toeOut;
      foot.swing = false;
      foot.pitch = foot.toe = 0;
      foot.contact = 1;
      this.footAnkle(foot, 0, HEEL);
    }
    this.pelvisY = (this.feet[0].py + this.feet[1].py) * 0.5 + ANKLE_H * s + this.legLength * 0.997 + (PELVIS_Y - HIP_Y) * s;
    this.placed = true;
    this.solve();
  }

  restPoint(foot, x, z, yaw, out) {
    const d = foot.side * GAIT.spread * this.s;
    return out.set(x + Math.cos(yaw) * d, 0, z - Math.sin(yaw) * d);
  }

  // Ankle of a foot planted at (px, py, pz) heading foot.yaw, pitched by `pitch` about `pivot` (heel or toe joint)
  footAnkle(foot, pitch, pivot) {
    const s = this.s;
    const sn = Math.sin(foot.yaw);
    const cs = Math.cos(foot.yaw);
    const pyl = pivot.y * s;
    const pzl = pivot.z * s;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const vy = -pyl * cp + pzl * sp;
    const vz = -pyl * sp - pzl * cp;
    foot.ax = foot.px + sn * (pzl + vz);
    foot.ay = foot.py + pyl + ANKLE_H * s + vy;
    foot.az = foot.pz + cs * (pzl + vz);
    foot.pitch = pitch;
  }

  /**
   * Walk the body to ground position (x, z), turning towards `heading`. `ground(owner, x, z)` gives the walking
   * surface's height anywhere around. `air` lifts the body off the ground (jumps). Set `updatePose` false for hidden
   * pedestrians: their gait and planted feet still advance, while bone transforms wait until they are drawn.
   * `diveTime` is elapsed seconds in an evasive dive, or -1 for ordinary locomotion.
   */
  update(dt, x, z, heading, ground, owner = null, air = 0, updatePose = true, diveTime = -1) {
    if (!this.placed || Math.hypot(x - this.x, z - this.z) > 3) {
      this.reset(x, z, heading, ground, owner);
      if (diveTime < 0) return;
    }
    dt = Math.min(Math.max(dt, 1e-4), 0.1);
    const s = this.s;
    this.time += dt;

    if (diveTime >= 0) {
      if (!this.diving) this.diveGround = ground(owner, this.x, this.z);
      const groundY = ground(owner, x, z);
      // Crossing a curb in flight changes the landing surface, without stepping the whole airborne body.
      // Travel ends before .55 s; settle exactly onto the surface by the prone pose at .72 s.
      this.diveGround += (groundY - this.diveGround) * (diveTime >= 0.72 ? 1 : 1 - Math.exp(-dt / 0.06));
      this.diving = true;
      this.x = x;
      this.z = z;
      this.yaw = wrap(this.yaw + Math.max(-10 * dt, Math.min(10 * dt, wrap(heading - this.yaw))));
      this.vx = this.vz = this.speed = this.gait = this.run = this.air = 0;
      if (updatePose) this.solveDive(diveTime, this.diveGround);
      return;
    }
    if (this.diving) {
      this.pelvisYaw = this.pelvisRoll = this.spreadF = 0;
      this.pelvisTilt = 0.035;
      this.reset(x, z, this.yaw, ground, owner);
      return;
    }

    // Body velocity (smoothed) and heading
    const kv = 1 - Math.exp(-dt / 0.1);
    this.vx += ((x - this.x) / dt - this.vx) * kv;
    this.vz += ((z - this.z) / dt - this.vz) * kv;
    this.x = x;
    this.z = z;
    const speed = (this.speed = Math.hypot(this.vx, this.vz));
    const yawErr = wrap(heading - this.yaw);
    this.yaw = wrap(this.yaw + Math.max(-GAIT.turnRate * dt, Math.min(GAIT.turnRate * dt, yawErr)));
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdSpeed = this.vx * sinY + this.vz * cosY;

    this.gait += (Math.min(1, speed / 0.9) - this.gait) * (1 - Math.exp(-dt / 0.22));
    this.run += (smooth(2.3, 3.6, speed) - this.run) * (1 - Math.exp(-dt / 0.3));
    const run = this.run;
    const duty = lerp(GAIT.dutyWalk, GAIT.dutyRun - 0.07 * smooth(4.5, 8, speed), run);

    // Airborne (jumping): legs tuck under the body, feet land wherever they come down
    this.air += (air - this.air) * (1 - Math.exp(-dt / 0.04));
    if (air > 0.03) {
      for (const foot of this.feet) {
        this.restPoint(foot, x, z, this.yaw, _v);
        foot.swing = false;
        foot.px = _v.x;
        foot.pz = _v.z;
        foot.py = ground(owner, _v.x, _v.z) + air * 0.85 + 0.04 * s;
        foot.yaw = this.yaw + foot.side * GAIT.toeOut;
        foot.contact = 0;
        this.footAnkle(foot, 0.25, HEEL);
        foot.toe = 0;
      }
      this.pelvisY = ground(owner, x, z) + air + ANKLE_H * s + this.legLength * 0.97 + (PELVIS_Y - HIP_Y) * s;
      if (updatePose) this.solve();
      return;
    }

    // Cadence: the walking gait cycle shortens with speed (step length ~0.61 v^0.57 m); running ~1.5 cycles/s jogging,
    // ~2 sprinting
    const moving = speed > 0.08;
    let f = 0;
    if (moving) {
      const walkF = Math.pow(speed, 0.43) / (1.22 * s * this.stride);
      const runF = (1.3 + 0.13 * (speed - 3)) / Math.sqrt(s);
      f = Math.max(GAIT.startCadence, lerp(walkF, runF, run));
    } else {
      let unsettled = Math.abs(yawErr) > 0.12;
      for (const foot of this.feet) {
        this.restPoint(foot, x, z, this.yaw, _v);
        if (Math.hypot(foot.px - _v.x, foot.pz - _v.z) > 0.07 * s) unsettled = true;
        if (Math.abs(wrap(foot.yaw - this.yaw - foot.side * GAIT.toeOut)) > 0.25) unsettled = true;
        if (foot.swing) unsettled = true;
      }
      if (unsettled) f = GAIT.minCadence;
    }
    if (Math.abs(yawErr) > 0.12) f = Math.max(f, GAIT.minCadence);

    // Advance the cycle: feet lift off when their phase passes the duty factor, land when it wraps
    const prev = this.phase;
    this.phase = (this.phase + f * dt) % 1;
    const tSwing = f > 0 ? (1 - duty) / f : 0.4;
    const tStance = f > 0 ? duty / f : 0.6;
    const landFrac = lerp(0.33, 0.33, run); // feet land a third of the stance's travel ahead of the hips
    const g = this.gait;

    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      const off = i === 0 ? 0 : 0.5;
      const lp0 = (prev + off) % 1;
      const lp = (this.phase + off) % 1;
      if (f > 0 && foot.swing && lp < lp0) {
        // touch down on the target
        foot.swing = false;
        foot.px = foot.tx;
        foot.py = foot.ty;
        foot.pz = foot.tz;
        foot.yaw = foot.tyaw;
      } else if (f > 0 && !foot.swing && lp >= duty && lp >= lp0) {
        // lift off
        foot.swing = true;
        foot.lx = foot.ax;
        foot.ly = foot.ay;
        foot.lz = foot.az;
        foot.lyaw = foot.yaw;
        foot.lpitch = foot.pitch;
        foot.ltoe = foot.toe;
        foot.lground = foot.py;
      }

      if (foot.swing) {
        const w = (foot.w = clamp01((lp - duty) / (1 - duty)));
        // Where to land: under the hips' future position, ahead by the share of the next stance's travel
        const tRem = (1 - w) * tSwing;
        const yawPred = this.yaw + Math.max(-GAIT.turnRate * tRem, Math.min(GAIT.turnRate * tRem, wrap(heading - this.yaw)));
        const sn = Math.sin(yawPred);
        const cs = Math.cos(yawPred);
        const lead = fwdSpeed * tStance * landFrac;
        const lat = foot.side * GAIT.spread * s;
        foot.tx = x + this.vx * tRem + sn * lead + cs * lat;
        foot.tz = z + this.vz * tRem + cs * lead - sn * lat;
        foot.ty = ground(owner, foot.tx, foot.tz);
        foot.tyaw = yawPred + foot.side * GAIT.toeOut;

        // Landing pose (heel strike), then the swing from the lift-off pose to it
        const sx = foot.px, sy = foot.py, sz = foot.pz, syaw = foot.yaw;
        foot.px = foot.tx;
        foot.py = foot.ty;
        foot.pz = foot.tz;
        foot.yaw = foot.tyaw;
        const strike = GAIT.heelStrike * g * (1 - run * 0.5);
        this.footAnkle(foot, strike, HEEL);
        const ex = foot.ax, ey = foot.ay, ez = foot.az;
        foot.px = sx;
        foot.py = sy;
        foot.pz = sz;
        foot.yaw = syaw;

        const e = lerp(w * w * (3 - 2 * w), smooth(0.12, 1, w), run);
        const stepLen = Math.hypot(ex - foot.lx, ez - foot.lz);
        // foot clearance; running, the heel flicks up behind early in the swing
        const clearance =
          (0.03 + 0.055 * Math.min(1, stepLen / (0.9 * s))) * s * (1 - run) + run * 0.3 * s + Math.max(0, foot.ty - foot.lground) * 1.15;
        const bump = lerp(Math.sin(Math.PI * w) * (1.12 - 0.3 * w), Math.sin(Math.PI * Math.pow(w, 0.6)), run);
        foot.ax = lerp(foot.lx, ex, e);
        foot.ay = lerp(foot.ly, ey, e) + clearance * bump;
        foot.az = lerp(foot.lz, ez, e);
        foot.pitch = foot.lpitch * (1 - smooth(0, 0.5, w)) + strike * smooth(0.35, 1, w) - 0.12 * g * Math.sin(Math.PI * w) * (1 - run);
        foot.toe = foot.ltoe * (1 - smooth(0, 0.3, w));
        foot.swingYaw = foot.lyaw + wrap(foot.tyaw - foot.lyaw) * e;
        foot.contact = Math.max(0.25 * (1 - smooth(0, 0.2, w)), smooth(0.82, 1, w));
      } else {
        // Stance: roll onto the sole, then up onto the toes (handing the body's weight over to the other foot)
        const u = clamp01(lp / duty);
        let pitch = 0;
        let pivot = HEEL;
        if (u < GAIT.heelRoll) {
          const t = 1 - u / GAIT.heelRoll;
          pitch = GAIT.heelStrike * g * (1 - run * 0.5) * t * t;
        } else if (u > GAIT.heelOff) {
          const t = (u - GAIT.heelOff) / (1 - GAIT.heelOff);
          pitch = GAIT.toeOff * g * Math.pow(t, 1.6);
          pivot = TOE_JOINT;
        }
        this.footAnkle(foot, pitch, pivot);
        foot.toe = pitch > 0 ? -pitch : 0;
        foot.swingYaw = foot.yaw;
        // running, a foot carries the body only until mid-stance; behind the hips the leg just pushes off
        foot.contact = 1 - 0.75 * smooth(lerp(GAIT.heelOff, 0.3, run), lerp(1, 0.62, run), u) * Math.max(g, run);
        foot.stance = Math.sin(Math.PI * u);
      }
      if (foot.swing) foot.stance = 0;
    }

    // Pelvis: as high as the planted legs reach, never above a slightly bent standing height; sways over the foot
    // carrying the weight
    const left = this.feet[0];
    const right = this.feet[1];
    const zl = (left.ax - x) * sinY + (left.az - z) * cosY;
    const zr = (right.ax - x) * sinY + (right.az - z) * cosY;
    const spreadF = (zl - zr) / s; // > 0 with the left foot ahead
    const latL = (left.ax - x) * cosY - (left.az - z) * sinY;
    const latR = (right.ax - x) * cosY - (right.az - z) * sinY;
    const cSum = left.contact + right.contact;
    const swayTarget = cSum > 0.01 ? ((left.contact * latL + right.contact * latR) / cSum) * 0.42 * g * (1 - run * 0.6) : 0;
    this.sway += (swayTarget - this.sway) * (1 - Math.exp(-dt / 0.12));

    this.pelvisYaw = Math.max(-0.13, Math.min(0.13, -0.13 * spreadF * g));
    this.pelvisRoll = 0.045 * g * (left.contact - right.contact) * (1 - run * 0.5);
    this.pelvisTilt = 0.035 + 0.035 * g + 0.12 * run;
    this.spreadF = spreadF;
    this.setPelvisRotation();

    const groundAvg = cSum > 0.01 ? (left.contact * left.py + right.contact * right.py) / cSum : (left.py + right.py) * 0.5;
    const bend = lerp(lerp(0.997, 0.989, g), 0.965, run); // knees all but straight standing, ~15 degrees at mid-stance
    // running: the legs give under the landing (lowest at mid-stance), the body floats between steps
    const compress = run * s * (0.075 * Math.max(left.stance || 0, right.stance || 0) - 0.015);
    let target = groundAvg + ANKLE_H * s + this.legLength * bend + (PELVIS_Y - HIP_Y) * s - compress;
    const reach = this.legLength * 0.997;
    const hard = [Infinity, Infinity];
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      this.hipOffset(i, _v);
      const hx = x + cosY * this.sway + _v.x;
      const hz = z - sinY * this.sway + _v.z;
      const d = Math.hypot(foot.ax - hx, foot.az - hz);
      const top = foot.ay + Math.sqrt(Math.max(0, reach * reach - d * d)) - _v.y;
      if (foot.contact > 0.97) hard[i] = top;
      target = Math.min(target, top + (1 - foot.contact) * lerp(0.35, 1.5, run));
    }
    this.pelvisY += (target - this.pelvisY) * (1 - Math.exp(-dt / 0.045));
    this.pelvisY = Math.min(this.pelvisY, hard[0], hard[1]);
    if (updatePose) this.solve();
  }

  setPelvisRotation() {
    qY(_qPelvis, this.yaw + this.pelvisYaw);
    _qPelvis.multiply(qZ(_q, this.pelvisRoll)).multiply(qX(_q, this.pelvisTilt));
  }

  // Hip joint relative to the pelvis joint (out.y < 0: the hips are below it)
  hipOffset(i, out) {
    const j = this.bind;
    return out.copy(j[LIMB.thigh[i]]).sub(j[BONE.PELVIS]).multiplyScalar(this.s).applyQuaternion(_qPelvis);
  }

  writeBone(b, q, p) {
    const s = this.s;
    _v2.copy(this.bind[b]).applyQuaternion(q).multiplyScalar(s);
    const o = b * 8;
    const a = this.pose;
    a[o] = q.x;
    a[o + 1] = q.y;
    a[o + 2] = q.z;
    a[o + 3] = q.w;
    a[o + 4] = p.x - _v2.x;
    a[o + 5] = p.y - _v2.y;
    a[o + 6] = p.z - _v2.z;
    a[o + 7] = s;
  }

  // Bone rotation whose +Y points `up` (from the child joint to this one) and +Z towards `front`
  basis(up, front, out) {
    _by.copy(up).normalize();
    _bz.copy(front).addScaledVector(_by, -front.dot(_by));
    if (_bz.lengthSq() < 1e-8) _bz.set(0, 0, 1).addScaledVector(_by, -_by.z);
    _bz.normalize();
    _bx.crossVectors(_by, _bz);
    _m.makeBasis(_bx, _by, _bz);
    return out.setFromRotationMatrix(_m);
  }

  // Two-bone leg IK from the hip to the ankle target, knee towards the foot's heading
  solveLeg(i, hip, ankleTarget, footYaw) {
    const s = this.s;
    const l1 = THIGH * s;
    const l2 = SHIN * s;
    _v.subVectors(ankleTarget, hip);
    let dist = _v.length();
    const dn = _v.divideScalar(dist || 1);
    dist = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min((l1 + l2) * 0.9999, dist));
    _pole.set(Math.sin(footYaw) + Math.sin(this.yaw), 0, Math.cos(footYaw) + Math.cos(this.yaw));
    _pole.addScaledVector(dn, -_pole.dot(dn));
    if (_pole.lengthSq() < 1e-8) _pole.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _pole.normalize();
    const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _knee.copy(hip).addScaledVector(dn, l1 * cosA).addScaledVector(_pole, l1 * sinA);
    _ankle.copy(hip).addScaledVector(dn, dist);
    this.reachError = Math.max(this.reachError || 0, _ankle.distanceTo(ankleTarget));
    if (this.feet[i].contact > 0.97) this.stanceReachError = Math.max(this.stanceReachError || 0, _ankle.distanceTo(ankleTarget));
    const front = _front.set(Math.sin(footYaw), 0, Math.cos(footYaw)).add(_pole);
    this.writeBone(LIMB.thigh[i], this.basis(_v2.subVectors(hip, _knee), front, _q), hip);
    this.writeBone(LIMB.shin[i], this.basis(_v2.subVectors(_knee, _ankle), front, _q), _knee);
    return _ankle;
  }

  // Grounded escape animation, independent of the walking gait and evaluated only for visible people.
  solveDive(time, groundY) {
    const s = this.s;
    const j = this.bind;
    let frame = 0;
    while (frame < DIVE_POSES.length - 2 && time > DIVE_POSES[frame + 1][0]) frame++;
    const a = DIVE_POSES[frame];
    const b = DIVE_POSES[frame + 1];
    const t = smooth(a[0], b[0], time);
    const pitch = lerp(a[2], b[2], t);
    const footPitch = lerp(a[12], b[12], t);
    const footClearance = ANKLE_H * Math.cos(footPitch) + 0.208 * Math.sin(footPitch);
    qY(_qRoot, this.yaw);
    _qPelvis.copy(_qRoot).multiply(qX(_q, pitch));
    _pelvis.set(this.x, groundY + lerp(a[1], b[1], t) * s, this.z);
    this.pelvisY = _pelvis.y;
    this.writeBone(BONE.PELVIS, _qPelvis, _pelvis);
    _qChest.copy(_qRoot).multiply(qX(_q, lerp(a[3], b[3], t)));
    _chest.copy(j[BONE.CHEST]).sub(j[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(_qPelvis).add(_pelvis);
    this.writeBone(BONE.CHEST, _qChest, _chest);
    _qa.copy(_qRoot).multiply(qX(_q, lerp(a[4], b[4], t)));
    _v.copy(j[BONE.HEAD]).sub(j[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
    this.writeBone(BONE.HEAD, _qa, _v);

    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      _shoulder.copy(j[LIMB.upperArm[i]]).sub(j[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
      _target.set(side * lerp(a[7], b[7], t), lerp(a[5], b[5], t), lerp(a[6], b[6], t))
        .multiplyScalar(s).applyQuaternion(_qRoot);
      _target.x += this.x;
      _target.y += groundY;
      _target.z += this.z;
      _pole.set(side * 0.9, 0.25, -0.5).applyQuaternion(_qRoot);
      this.solveDiveLimb(LIMB.upperArm[i], LIMB.forearm[i], _shoulder, _target,
        UPPER_ARM * s, (FOREARM + 0.07) * s, side * ARM_BIND_ABDUCTION);

      _hip.copy(j[LIMB.thigh[i]]).sub(j[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(_qPelvis).add(_pelvis);
      const ankleIndex = 8 + i * 2;
      _target.set(side * GAIT.spread, Math.max(footClearance, lerp(a[ankleIndex], b[ankleIndex], t)), lerp(a[ankleIndex + 1], b[ankleIndex + 1], t))
        .multiplyScalar(s).applyQuaternion(_qRoot);
      _target.x += this.x;
      _target.y += groundY;
      _target.z += this.z;
      // Knees fold towards the chest, then tuck beneath the hips for the rise. A little outward bend keeps
      // the knees clear of the pavement when the body is lying flat.
      _pole.set(side * 0.45 * Math.sin(pitch), -0.2 * Math.sin(pitch), Math.cos(pitch)).applyQuaternion(_qRoot);
      this.solveDiveLimb(LIMB.thigh[i], LIMB.shin[i], _hip, _target, THIGH * s, SHIN * s);
      _qa.copy(_qRoot).multiply(qX(_q, footPitch));
      this.writeBone(LIMB.foot[i], _qa, _ankle);
      _v.copy(j[LIMB.toe[i]]).sub(j[LIMB.foot[i]]).multiplyScalar(s).applyQuaternion(_qa).add(_ankle);
      this.writeBone(LIMB.toe[i], _qa, _v);
    }
  }

  // Two-bone reach with an explicit bend direction for the bracing arms and folded legs of the dive.
  solveDiveLimb(upper, lower, root, target, l1, l2, bindTilt = 0) {
    _v.subVectors(target, root);
    const length = _v.length();
    _v.divideScalar(length || 1);
    const dist = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min((l1 + l2) * 0.999, length));
    _pole.addScaledVector(_v, -_pole.dot(_v)).normalize();
    const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    _knee.copy(root).addScaledVector(_v, l1 * cosA).addScaledVector(_pole, l1 * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
    _ankle.copy(root).addScaledVector(_v, dist);
    _front.set(0, 0, 1).applyQuaternion(_qChest);
    this.basis(_v2.subVectors(root, _knee), _front, _qUpper).multiply(qZ(_q, -bindTilt));
    this.writeBone(upper, _qUpper, root);
    this.basis(_v2.subVectors(_knee, _ankle), _front, _q2).multiply(qZ(_q, -bindTilt));
    this.writeBone(lower, _q2, _knee);
  }

  // Bones of the whole body from the feet, pelvis and gait state (world space)
  solve() {
    const s = this.s;
    const j = this.bind;
    const g = this.gait;
    const run = this.run;
    const yaw = this.yaw;
    if (this.pelvisYaw === undefined) {
      this.pelvisYaw = this.pelvisRoll = 0;
      this.pelvisTilt = 0.035;
      this.spreadF = 0;
    }
    this.setPelvisRotation();
    _pelvis.set(this.x + Math.cos(yaw) * this.sway, this.pelvisY, this.z - Math.sin(yaw) * this.sway);
    this.writeBone(BONE.PELVIS, _qPelvis, _pelvis);

    // Chest counter-rotates against the pelvis, leans into the walk; the head stays level, looking ahead
    const idle = 1 - g;
    const breathe = Math.sin(this.time * 1.7) * 0.008 * idle;
    _qChest.copy(_qPelvis)
      .multiply(qY(_q, -1.75 * this.pelvisYaw))
      .multiply(qX(_q, 0.015 + 0.03 * g + 0.14 * run + breathe))
      .multiply(qZ(_q, -0.8 * this.pelvisRoll));
    _chest.copy(j[BONE.CHEST]).sub(j[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(_qPelvis).add(_pelvis);
    this.writeBone(BONE.CHEST, _qChest, _chest);

    const look = Math.sin(this.time * 0.37 + this.seed) * 0.25 * idle * idle;
    qY(_qa, yaw + look).multiply(qX(_q, 0.05 - 0.1 * run));
    _v.copy(j[BONE.HEAD]).sub(j[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
    this.writeBone(BONE.HEAD, _qa, _v);

    // Arms swing against the legs (elbows bend more on the forward swing, ~90 degrees running)
    const swingAmp = 0.42 * this.armSwing * g * (1 + run * 0.6);
    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      const flex = 0.06 - side * this.spreadF * swingAmp + idle * 0.02;
      const abduction = 0.1 + (this.girth - 1) * 0.35 + run * 0.08;
      _shoulder.copy(j[LIMB.upperArm[i]]).sub(j[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
      _qUpper.copy(_qChest).multiply(qZ(_q, side * (abduction - ARM_BIND_ABDUCTION))).multiply(qX(_q, -flex));
      this.writeBone(LIMB.upperArm[i], _qUpper, _shoulder);
      const elbow = 0.2 + 0.55 * Math.max(0, flex) + 0.1 * g + run * 1.05;
      _v.copy(j[LIMB.forearm[i]]).sub(j[LIMB.upperArm[i]]).multiplyScalar(s).applyQuaternion(_qUpper).add(_shoulder);
      _q2.copy(_qUpper).multiply(qX(_q, -elbow));
      this.writeBone(LIMB.forearm[i], _q2, _v);
    }

    // Legs: IK to the ankles, then the feet & toes
    for (let i = 0; i < 2; i++) {
      const foot = this.feet[i];
      const footYaw = foot.swing ? foot.swingYaw : foot.yaw;
      _hip.copy(j[LIMB.thigh[i]]).sub(j[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(_qPelvis).add(_pelvis);
      _target.set(foot.ax, foot.ay, foot.az);
      const ankle = this.solveLeg(i, _hip, _target, footYaw);
      qY(_qa, footYaw).multiply(qX(_q, foot.pitch));
      this.writeBone(LIMB.foot[i], _qa, ankle);
      _v.copy(j[LIMB.toe[i]]).sub(j[LIMB.foot[i]]).multiplyScalar(s).applyQuaternion(_qa).add(ankle);
      qY(_q2, footYaw).multiply(qX(_q, foot.pitch + foot.toe));
      this.writeBone(LIMB.toe[i], _q2, _v);
    }
  }

  /**
   * Poses the body by forward kinematics, for animation that isn't walking (Spider-Man): `root` is the pelvis's
   * world rotation, `pelvis` its world position, and `j` joint rotations as {x, y, z} Euler angles (radians, XYZ
   * order) in their parent's frame, from a T-less rest pose with the arms and legs hanging straight down:
   * spine, neck, shL/shR, elL/elR (x only), hipL/hipR, knL/knR (x only), ftL/ftR (x only). The figure faces +Z with
   * its left on +X: negative x swings a limb forward, positive z raises the left arm (negative the right). Returns
   * the hand positions in `hands` ([left, right] Vector3s) when given.
   */
  poseFK(root, pelvis, j, hands = null) {
    const s = this.s;
    const b = this.bind;
    const euler = (out, e) => out.setFromEuler(_euler.set(e.x, e.y, e.z));
    this.writeBone(BONE.PELVIS, root, pelvis);
    this.pelvisY = pelvis.y;
    _qChest.copy(root).multiply(euler(_q, j.spine));
    _chest.copy(b[BONE.CHEST]).sub(b[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(root).add(pelvis);
    this.writeBone(BONE.CHEST, _qChest, _chest);
    _qa.copy(_qChest).multiply(euler(_q, j.neck));
    _v.copy(b[BONE.HEAD]).sub(b[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
    this.writeBone(BONE.HEAD, _qa, _v);
    const arms = [[j.shL, j.elL], [j.shR, j.elR]];
    const legs = [[j.hipL, j.knL, j.ftL], [j.hipR, j.knR, j.ftR]];
    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      const [sh, el] = arms[i];
      // The arm's own frame (hanging straight down), then the bind pose's small abduction undone for the bones
      const qArm = _qUpper.copy(_qChest).multiply(euler(_q, sh));
      _shoulder.copy(b[LIMB.upperArm[i]]).sub(b[BONE.CHEST]);
      // (a hero's collarbones: his shoulder goes along with where his arm points)
      if (this.collarbone) _shoulder.add(this.collarbone(side, _v.set(0, -1, 0).applyQuaternion(euler(_q, sh)), _v2));
      _shoulder.multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
      _q2.copy(qArm).multiply(qZ(_q, -side * ARM_BIND_ABDUCTION));
      this.writeBone(LIMB.upperArm[i], _q2, _shoulder);
      // the elbow where the upper arm carries it (straight below the shoulder in the arm's frame for the city's people;
      // off the pivot's line for a hero whose shoulder joint sits deeper than his arm)
      _knee.copy(b[LIMB.forearm[i]]).sub(b[LIMB.upperArm[i]]).multiplyScalar(s).applyQuaternion(_q2).add(_shoulder);
      qArm.multiply(qX(_q, el.x));
      _q2.copy(qArm).multiply(qZ(_q, -side * ARM_BIND_ABDUCTION));
      this.writeBone(LIMB.forearm[i], _q2, _knee);
      if (hands) hands[i].set(0, -(FOREARM + 0.075) * s, 0).applyQuaternion(qArm).add(_knee);

      const [hip, kn, ft] = legs[i];
      _hip.copy(b[LIMB.thigh[i]]).sub(b[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(root).add(pelvis);
      const qLeg = _qa.copy(root).multiply(euler(_q, hip));
      this.writeBone(LIMB.thigh[i], qLeg, _hip);
      _knee.copy(b[LIMB.shin[i]]).sub(b[LIMB.thigh[i]]).multiplyScalar(s).applyQuaternion(qLeg).add(_hip);
      qLeg.multiply(qX(_q, kn.x));
      this.writeBone(LIMB.shin[i], qLeg, _knee);
      _ankle.copy(b[LIMB.foot[i]]).sub(b[LIMB.shin[i]]).multiplyScalar(s).applyQuaternion(qLeg).add(_knee);
      qLeg.multiply(qX(_q, ft ? ft.x : 0));
      this.writeBone(LIMB.foot[i], qLeg, _ankle);
      _v.copy(b[LIMB.toe[i]]).sub(b[LIMB.foot[i]]).multiplyScalar(s).applyQuaternion(qLeg).add(_ankle);
      this.writeBone(LIMB.toe[i], qLeg, _v);
    }
  }

  /**
   * Riding a bicycle: `root` (Object3D) is the bike frame (pose in its parent's space, e.g. the scene), `crank` the
   * pedal crank angle. Seat, bars and bottom bracket in the frame's space (metres, +Z forward).
   */
  ride(root, crank, { seat, bars, gripHalf = 0.22, bracket, crankLength = 0.17 }) {
    const s = this.s;
    const j = this.bind;
    this.gait = 0;
    this.run = 0;
    root.updateWorldMatrix(true, false);
    root.matrixWorld.decompose(_rootPos, _qRoot, _v);
    const toWorld = (local) => local.applyQuaternion(_qRoot).add(_rootPos);

    // Pelvis on the saddle, leaning forward; chest further forward, head up looking ahead
    qX(_qPelvis, 0.42).premultiply(_qRoot);
    _pelvis.set(0, seat.y + 0.055 * s, seat.z + 0.03);
    toWorld(_pelvis);
    this.writeBone(BONE.PELVIS, _qPelvis, _pelvis);
    _qChest.copy(_qPelvis).multiply(qX(_q, 0.2));
    _chest.copy(j[BONE.CHEST]).sub(j[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(_qPelvis).add(_pelvis);
    this.writeBone(BONE.CHEST, _qChest, _chest);
    _qa.copy(_qRoot).multiply(qX(_q, -0.12));
    _v.copy(j[BONE.HEAD]).sub(j[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
    this.writeBone(BONE.HEAD, _qa, _v);
    this.headPosition = (this.headPosition || new THREE.Vector3()).copy(_v);
    this.headQuaternion = (this.headQuaternion || new THREE.Quaternion()).copy(_qa);

    // Hands on the grips (two-bone arm IK, elbows out & down), feet on the pedals (leg IK, knees over the feet)
    _fwd.set(0, 0, 1).applyQuaternion(_qRoot);
    this.yaw = Math.atan2(_fwd.x, _fwd.z);
    for (let i = 0; i < 2; i++) {
      const side = SIDES[i];
      _shoulder.copy(j[LIMB.upperArm[i]]).sub(j[BONE.CHEST]).multiplyScalar(s).applyQuaternion(_qChest).add(_chest);
      _target.set(side * gripHalf, bars.y + 0.02, bars.z - 0.07);
      toWorld(_target);
      const l1 = UPPER_ARM * s;
      const l2 = (FOREARM + 0.07) * s;
      _v.subVectors(_target, _shoulder);
      let dist = _v.length();
      const dn = _v.divideScalar(dist || 1);
      dist = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min((l1 + l2) * 0.999, dist));
      _pole.set(side * 0.6, -1, -0.4).applyQuaternion(_qRoot);
      _pole.addScaledVector(dn, -_pole.dot(dn)).normalize();
      const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      _knee.copy(_shoulder).addScaledVector(dn, l1 * cosA).addScaledVector(_pole, l1 * sinA);
      _ankle.copy(_shoulder).addScaledVector(dn, dist);
      // Bind arms point down & slightly out; their +Z (front) is kept towards the bike's front
      this.basis(_v2.subVectors(_shoulder, _knee), _fwd, _qUpper);
      _qUpper.multiply(qZ(_q, -side * ARM_BIND_ABDUCTION));
      this.writeBone(LIMB.upperArm[i], _qUpper, _shoulder);
      this.basis(_v2.subVectors(_knee, _ankle), _fwd, _q2);
      _q2.multiply(qZ(_q, -side * ARM_BIND_ABDUCTION));
      this.writeBone(LIMB.forearm[i], _q2, _knee);

      // pedals go round bottom, back, top, front as `crank` grows (pedalling forwards)
      const a = crank + (i === 0 ? 0 : Math.PI);
      const pedal = _v.set(side * 0.1, bracket.y - Math.cos(a) * crankLength, bracket.z - Math.sin(a) * crankLength);
      const footPitch = 0.16 + 0.16 * Math.cos(a) - 0.1 * Math.sin(a);
      qX(_q2, footPitch);
      // ball of the foot on the pedal: ankle = pedal - R * (ball offset from the ankle)
      _v2.set(0, TOE_JOINT.y * s - 0.012, TOE_JOINT.z * s * 0.85).applyQuaternion(_q2);
      const ankleTarget = _target.copy(pedal).sub(_v2);
      toWorld(ankleTarget);
      _hip.copy(j[LIMB.thigh[i]]).sub(j[BONE.PELVIS]).multiplyScalar(s).applyQuaternion(_qPelvis).add(_pelvis);
      const ankle = this.solveLeg(i, _hip, ankleTarget, this.yaw);
      _qa.copy(_qRoot).multiply(_q2);
      this.writeBone(LIMB.foot[i], _qa, ankle);
      _v.copy(j[LIMB.toe[i]]).sub(j[LIMB.foot[i]]).multiplyScalar(s).applyQuaternion(_qa).add(ankle);
      this.writeBone(LIMB.toe[i], _qa, _v);
    }
  }
}

// Where the hero's rings sit (for the body editor): the legs' centre lines, each arm's shoulder, its hanging angle and
// its rings' offsets
// The hero's two extra bones (after the city's 15): a shoulder helper per side, at the shoulder joint, turning half as
// far as the upper arm (from the chest's rotation). Only the hero's own SkinnedMesh has them; the crowds' never do
const SHOULDER_HELPER = [BONE_COUNT, BONE_COUNT + 1];
// The arm's root rings for the hero: shared between the shoulder helper and the arm (not the chest), turning with the
// arm by at least HERO_BODY.armRootFollow, so the arm's rounded top end turns up inside the shoulder with the arm
// instead of lagging and pointing out of his side
function heroArmSkin(sk, k, body) {
  if (sk[0] !== BONE.CHEST) return sk;
  const follow = body.armRootFollow ?? HERO_BODY.armRootFollow;
  return [SHOULDER_HELPER[k], sk[1], sk[2] + (1 - sk[2]) * follow];
}
const HERO_BONE_COUNT = BONE_COUNT + 3; // (the body editor's: the game's own is hero-body.js)
// ...and one more in the small of his back, between hips and chest: with the city's two alone his trunk is a block that
// folds at one line round his waist. His skin goes over from hips to chest by way of it, all up his trunk, so he bends
// in a curve. (Where it is, each frame, is up to whoever poses him: see layBack in spiderman.js)
const WAIST_HELPER = BONE_COUNT + 2;
const _hq = new THREE.Quaternion();
const _hqA = new THREE.Quaternion();
const _hqC = new THREE.Quaternion();
const _hj = new THREE.Vector3();
const _hp = new THREE.Vector3();
// Writes each helper's pose ({q, t, s}: world = q * (s * bindPoint) + t, as the rig's pose buffer) from a posed rig
function heroHelperPoses(rig, out) {
  const a = rig.pose;
  const read = (b, q) => q.set(a[b * 8], a[b * 8 + 1], a[b * 8 + 2], a[b * 8 + 3]);
  for (let k = 0; k < 2; k++) {
    const ua = LIMB.upperArm[k];
    const s = a[ua * 8 + 7];
    read(BONE.CHEST, _hqC);
    read(ua, _hqA);
    _hq.slerpQuaternions(_hqC, _hqA, 0.5);
    // the joint where the arm puts it, and the helper turning about it
    _hj.copy(rig.bind[ua]).multiplyScalar(s);
    _hp.set(a[ua * 8 + 4], a[ua * 8 + 5], a[ua * 8 + 6]).add(_hj.clone().applyQuaternion(_hqA));
    const t = _hp.sub(_hj.applyQuaternion(_hq));
    out[k].q.copy(_hq);
    out[k].t.copy(t);
    out[k].s = s;
  }
  return out;
}

// ---- Corrective shapes ----------------------------------------------------------------------------------------------
// The body with a pose's ring changes on top
function correctedBody(body, delta) {
  if (!delta) return body;
  const out = { ...body };
  for (const key of ['head', 'torso', 'arm', 'leg']) {
    if (!delta[key]) continue;
    out[key] = body[key].map((r, i) => r.map((v, j) => v + (((delta[key][i] || [])[j]) || 0)));
  }
  return out;
}
const HERO_POSES = ['out', 'up'];
// Morph targets on the hero geometry, one per pose and side (out L, out R, up L, up R): the pose's corrected body
// minus the rest body, split down his middle so each arm drives its own side. None when no pose is corrected
function addHeroMorphs(geometry, body = HERO_BODY) {
  const poses = body.poses || {};
  if (!HERO_POSES.some((n) => poses[n] && Object.keys(poses[n]).length)) {
    delete geometry.morphAttributes.position;
    delete geometry.morphAttributes.normal;
    return geometry;
  }
  const base = geometry.getAttribute('position');
  const baseN = geometry.getAttribute('normal');
  const positions = [];
  const normals = [];
  for (const name of HERO_POSES) {
    const g = poses[name] ? buildPersonGeometry(1, true, correctedBody(body, poses[name])) : null;
    const P = g && g.getAttribute('position');
    const N = g && g.getAttribute('normal');
    for (const side of [1, -1]) {
      const dp = new Float32Array(base.count * 3);
      const dn = new Float32Array(base.count * 3);
      if (P && P.count === base.count) {
        for (let v = 0; v < base.count; v++) {
          const x = base.getX(v) * side;
          const w = x > 0.002 ? 1 : x < -0.002 ? 0 : 0.5;
          if (!w) continue;
          dp[v * 3] = (P.getX(v) - base.getX(v)) * w;
          dp[v * 3 + 1] = (P.getY(v) - base.getY(v)) * w;
          dp[v * 3 + 2] = (P.getZ(v) - base.getZ(v)) * w;
          dn[v * 3] = (N.getX(v) - baseN.getX(v)) * w;
          dn[v * 3 + 1] = (N.getY(v) - baseN.getY(v)) * w;
          dn[v * 3 + 2] = (N.getZ(v) - baseN.getZ(v)) * w;
        }
      }
      positions.push(new THREE.Float32BufferAttribute(dp, 3));
      normals.push(new THREE.Float32BufferAttribute(dn, 3));
    }
    if (g) g.dispose();
  }
  geometry.morphAttributes.position = positions;
  geometry.morphAttributes.normal = normals;
  geometry.morphTargetsRelative = true;
  return geometry;
}
// How much of each pose each arm is in (out[0..3]: out L, out R, up L, up R) from a posed rig: by how far the upper
// arm is raised from hanging, in the chest's frame (out at 90 degrees, up at 160)
const _pa = new THREE.Vector3();
function heroPoseWeights(rig, out) {
  const a = rig.pose;
  const UP = 2.8;
  const ease = (t) => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
  _hqC.set(a[BONE.CHEST * 8], a[BONE.CHEST * 8 + 1], a[BONE.CHEST * 8 + 2], a[BONE.CHEST * 8 + 3]).invert();
  for (let k = 0; k < 2; k++) {
    const ua = LIMB.upperArm[k];
    _hqA.set(a[ua * 8], a[ua * 8 + 1], a[ua * 8 + 2], a[ua * 8 + 3]);
    _pa.copy(rig.bind[LIMB.forearm[k]]).sub(rig.bind[ua]).normalize().applyQuaternion(_hqA).applyQuaternion(_hqC);
    const e = Math.acos(Math.max(-1, Math.min(1, -_pa.y)));
    const half = Math.PI / 2;
    out[k] = e <= half ? ease(e / half) : 1 - ease((e - half) / (UP - half));
    out[2 + k] = e <= half ? 0 : ease((e - half) / (UP - half));
  }
  return out;
}

// The hero's skeleton in the bind pose: the city's, with the shoulder joints where his body puts them
// (the shoulder joint armDepth deeper than where the arm hangs, as in a real shoulder: the arm's top end turns under
// the deltoid instead of at the surface; the elbow stays on the arm's own line)
function heroBind(body = HERO_BODY) {
  const hang = body.armRoot ?? HERO_BODY.armRoot;
  const j = bindJoints(false, hang - (body.armDepth ?? HERO_BODY.armDepth));
  SIDES.forEach((side, k) => { j[LIMB.forearm[k]].x = side * (hang + Math.sin(ARM_BIND_ABDUCTION) * UPPER_ARM); });
  return j;
}

const HERO_FRAME = { hipX: HIP_X, shoulder: shoulderJoint(false), // (x: the city's; the hero's is HERO_BODY.armRoot)
   armAbduction: ARM_BIND_ABDUCTION, arm: ARM.map((r) => r.slice(0, 5)) };

export { BONE as PERSON_BONES, SUIT_STYLE, setSuitStyle, suitChange, HERO_BODY, HERO_FRAME, HERO_BONE_COUNT, WAIST_HELPER, HERO_POSES, heroBind, heroHelperPoses, heroPoseWeights, correctedBody, addHeroMorphs, buildPersonGeometry, createInkOutlineMaterial, createPersonMaterial, createSpiderSuitMaterial, LENS_OUTLINE, sampleLensOutline, setLensOutline, PersonCrowd, PersonRig, PEDESTRIAN_DIVE_DURATION };
