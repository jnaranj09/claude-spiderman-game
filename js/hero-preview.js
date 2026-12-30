import * as THREE from 'three/webgpu';
import { PersonRig, createSpiderSuitMaterial, createInkOutlineMaterial } from './pedestrians.js';
import { bindHero, changeHeroBody, handShare, heroGeometry, heroJoints, heroSkeleton, setHeroShape, writeHeroBones } from './hero-body.js';

// js/hero-preview.js
// Spider-Man as the game draws him (his body, suit & ink outline), posed in a few
// fixed poses, for the editors.

// Joint angles as the game uses them (x swings a limb forward when negative, z raises the left arm sideways when
// positive and the right when negative), the pelvis's height and forward tilt
const J = (o) => Object.fromEntries(['spine', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'knL', 'ftL', 'hipR', 'knR', 'ftR']
  .map((k) => [k, { x: (o[k] || [0])[0], y: (o[k] || [0, 0])[1] || 0, z: (o[k] || [0, 0, 0])[2] || 0 }]));
const HERO_POSE_SET = {
  stand: { label: 'Standing', pelvis: 0.96, pitch: 0, j: J({}) },
  out: { label: 'Arms out', pelvis: 0.96, pitch: 0, j: J({ shL: [0, 0, 1.5], shR: [0, 0, -1.5] }) },
  up: { label: 'Arms up', pelvis: 0.96, pitch: 0, j: J({ shL: [0, 0, 2.9], shR: [0, 0, -2.9] }) },
  reach: { label: 'Reach', pelvis: 0.96, pitch: 0, j: J({ shL: [-1.6, 0, 0.1], shR: [-1.6, 0, -0.1], elL: [-0.1], elR: [-0.1] }) },
  swing: { label: 'Swing', pelvis: 0.96, pitch: 0.15, j: J({ spine: [0.1], shL: [-0.5, 0, 2.7], elL: [-0.1], shR: [0.4, 0, -0.5], elR: [-1.2], hipL: [-0.9], knL: [1.4], hipR: [0.2], knR: [0.5] }) },
  crouch: { label: 'Crouch', pelvis: 0.5, pitch: 0.75, j: J({ spine: [0.2], neck: [-0.92], shL: [-0.7, 0, 0.75], elL: [-0.9], shR: [-0.35, 0, -1.25], elR: [-0.25], hipL: [-2.1, 0, 0.45], knL: [2.3], ftL: [0.2], hipR: [-2.1, 0, -0.45], knR: [2.3], ftR: [0.2] }) }
};

// { group (add it to a scene), setPose(name), setShape(shape), setBody(version), mesh, outline }
function createHeroPreview() {
  const rig = new PersonRig({ seed: 1, scale: 1, girth: 1, hair: 0, bind: heroJoints() });
  const { skeleton, matrices } = heroSkeleton(rig);
  const mesh = new THREE.SkinnedMesh(heroGeometry(), createSpiderSuitMaterial(null, 'paint'));
  const outline = new THREE.SkinnedMesh(heroGeometry(), createInkOutlineMaterial());
  mesh.bind(skeleton, new THREE.Matrix4());
  outline.bind(skeleton, new THREE.Matrix4());
  mesh.morphTargetInfluences = outline.morphTargetInfluences = matrices.raised;
  mesh.frustumCulled = outline.frustumCulled = false;
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(mesh, outline);
  const hands = [handShare('relaxed'), handShare('relaxed')];
  let posed = 'stand';
  function setPose(name) {
    posed = name;
    const P = HERO_POSE_SET[name] || HERO_POSE_SET.stand;
    rig.poseFK(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), P.pitch), new THREE.Vector3(0, P.pelvis, 0), P.j, [new THREE.Vector3(), new THREE.Vector3()]);
    writeHeroBones(rig, null, hands, matrices);
  }
  // (HERO_SHAPE's settings, HERO_POINTS, and how far each place is moved: see js/hero-shape.js)
  function setShape(shape, points, by) {
    setHeroShape(shape, points, by);
    rig.bind = heroJoints();
    bindHero(rig, skeleton);
    setPose(posed);
  }
  // Another body altogether (one of his versions': js/hero-versions.js)
  function setBody({ shape, sculpt }) {
    const old = mesh.geometry, before = outline.geometry;
    mesh.geometry = outline.geometry = changeHeroBody(shape, sculpt);
    rig.bind = heroJoints();
    bindHero(rig, skeleton);
    setPose(posed);
    old.dispose(); if (before !== old) before.dispose();
  }
  setPose('stand');
  return { group, mesh, outline, setPose, setShape, setBody };
}

export { HERO_POSE_SET, createHeroPreview };
