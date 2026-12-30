import * as THREE from 'three/webgpu';
import { HERO_FRAME, PERSON_BONES as BONE } from './pedestrians.js';
import { writeHeroBones } from './hero-body.js';
import { JOINT_LIMITS, LIMB_FRAMES, RAD, clamp, cross, dot, foldAt, jointsOf, limbOf, limbPast, mergeLimits, pastOf, reachAt, sayPast, scaled, shows, square, towards, turnAt, turnOf } from './joint-limits.js';

// js/joint-limits-editor.js
// The joint limits (js/joint-limits.js), seen and set on him: the moves editor's other half (pose-editor.html). Only that page loads it.

const clone = (o) => JSON.parse(JSON.stringify(o));
const LIMITS = clone(JOINT_LIMITS); // (as they're being set)
const readJoints = (rig) => jointsOf(rig.pose, BONE, HERO_FRAME.armAbduction);
const GREEN = 0x46d184, RED = 0xff3d2a, WHITE = 0xffffff;
const flat = (color, opacity, over = false) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, depthTest: !over, toneMapped: false });
const mesh = (geometry, material, order) => { const m = new THREE.Mesh(geometry, material); m.frustumCulled = false; m.renderOrder = order; return m; };
// Where a bone's joint is
function jointAt(rig, bone, out = new THREE.Vector3()) {
  const a = rig.pose, o = bone * 8;
  return out.copy(rig.bind[bone]).applyQuaternion(_q.set(a[o], a[o + 1], a[o + 2], a[o + 3])).multiplyScalar(a[o + 7]).add(_v.set(a[o + 4], a[o + 5], a[o + 6]));
}
const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
// How he is right now, to be put back so later
const copyPose = (model) => ({ pose: model.rig.pose.slice(), hands: model.hands.map((h) => h.clone()) });
function setPose(model, was) {
  model.rig.pose.set(was.pose); was.hands.forEach((h, i) => model.hands[i].copy(h));
  writeHeroBones(model.rig, model.waist, model.grips, model.matrices, model.laid);
}

// ---- What's past its limits, drawn on him: a red line through the limb ---------------------------------------------------------------
function createMarks(scene) {
  const rod = new THREE.CylinderGeometry(1, 1, 1, 12), ball = new THREE.SphereGeometry(1, 16, 12), red = flat(RED, 0.8, true), group = new THREE.Group();
  const rods = [], balls = [], a = new THREE.Vector3(), b = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  scene.add(group);
  let r = 0, n = 0;
  const line = (from, to) => { const m = rods[r] ||= group.add(mesh(rod, red, 20)).children.at(-1); r++; m.visible = true; m.position.addVectors(from, to).multiplyScalar(0.5); _v.subVectors(to, from); m.scale.set(0.016, _v.length(), 0.016); m.quaternion.setFromUnitVectors(UP, _v.normalize()); };
  const dot3 = (at, size) => { const m = balls[n] ||= group.add(mesh(ball, red, 20)).children.at(-1); n++; m.visible = true; m.position.copy(at); m.scale.setScalar(size); };
  return {
    show(rig, hands, past) {
      r = n = 0;
      const seen = new Set();
      for (const { joint, side } of past) {
        const part = joint === 'elbow' ? 'shoulder' : joint === 'knee' ? 'hip' : joint;
        if (seen.has(part + side)) continue;
        seen.add(part + side);
        if (part === 'shoulder') { jointAt(rig, BONE[`UPPER_ARM_${side}`], a); jointAt(rig, BONE[`FOREARM_${side}`], b); line(a, b); dot3(b, 0.034); line(b, hands[side === 'L' ? 0 : 1]); }
        if (part === 'hip') { jointAt(rig, BONE[`THIGH_${side}`], a); jointAt(rig, BONE[`SHIN_${side}`], b); line(a, b); dot3(b, 0.04); line(b, jointAt(rig, BONE[`FOOT_${side}`], a)); }
        if (part === 'ankle') { line(jointAt(rig, BONE[`FOOT_${side}`], a), jointAt(rig, BONE[`TOE_${side}`], b)); dot3(a, 0.034); }
        if (part === 'spine') { line(jointAt(rig, BONE.PELVIS, a), jointAt(rig, BONE.CHEST, b)); dot3(b, 0.04); }
        if (part === 'neck') dot3(jointAt(rig, BONE.HEAD, a), 0.04);
      }
      rods.forEach((m, i) => { if (i >= r) m.visible = false; }); balls.forEach((m, i) => { if (i >= n) m.visible = false; });
    }
  };
}

// (a forearm folds to the front of its arm, a shin to the back of its thigh)
const FOLDS = { shoulder: 1, hip: -1 };

// ---- The range round a limb's joint ---------------------------------------------------------------------------------------------------
// A patch of the ball its elbow (its knee) moves on, green as far as it goes and red past there; and round the elbow (the knee), a slice
// of a pie: which ways the forearm (the shin) can fold, held where the limb is
const BALL = new THREE.SphereGeometry(1, 20, 14);
function ballOf(size, color) { const m = mesh(BALL, flat(color, 0.95, true), 12); m.scale.setScalar(size); return m; }
function createRange(scene, handles) {
  const AROUND = 72, IN = 14, OUT = 5, PAST = 34, group = new THREE.Group(), loose = new THREE.Group();
  const grid = (rings) => {
    const g = new THREE.BufferGeometry(), index = [];
    for (let r = 0; r < rings; r++) for (let a = 0; a < AROUND; a++) { const b = (a + 1) % AROUND, p = r * AROUND; index.push(p + a, p + b, p + AROUND + a, p + b, p + AROUND + b, p + AROUND + a); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((rings + 1) * AROUND * 3), 3)); g.setIndex(index);
    return g;
  };
  const inside = mesh(grid(IN), flat(GREEN, 0.17), 5), outside = mesh(grid(OUT), flat(RED, 0.3), 4), edge = mesh(new THREE.BufferGeometry(), flat(GREEN, 1), 6);
  const hourBalls = handles ? Array.from({ length: 12 }, () => ballOf(0.0135, GREEN)) : [];
  const fanGood = mesh(new THREE.BufferGeometry(), flat(GREEN, 0.42), 7), fanBad = mesh(new THREE.BufferGeometry(), flat(RED, 0.36), 6), fanEnds = handles ? [ballOf(0.017, GREEN), ballOf(0.017, GREEN)] : [];
  group.add(inside, outside, edge, ...hourBalls); loose.add(fanGood, fanBad, ...fanEnds); scene.add(group, loose);
  group.visible = loose.visible = false;
  const pivot = new THREE.Vector3(), bendAt = new THREE.Vector3(), frame = new THREE.Quaternion();
  let laid = '', cut = '';
  function lay(name, L, radius) {
    const put = (g, rings, from) => {
      const p = g.attributes.position;
      for (let a = 0; a < AROUND; a++) {
        const hour = a / AROUND * 12, far = reachAt(L, hour);
        for (let r = 0; r <= rings; r++) p.setXYZ(r * AROUND + a, ...towards(name, hour, Math.min(178, from(far, r / rings))).map((v) => v * radius));
      }
      p.needsUpdate = true;
    };
    put(inside.geometry, IN, (far, t) => far * t); put(outside.geometry, OUT, (far, t) => far + PAST * t);
    const loop = new THREE.CatmullRomCurve3(Array.from({ length: 48 }, (_, i) => new THREE.Vector3(...towards(name, i / 4, reachAt(L, i / 4))).multiplyScalar(radius)), true);
    edge.geometry.dispose(); edge.geometry = new THREE.TubeGeometry(loop, 144, 0.0035, 6, true);
    hourBalls.forEach((b, i) => b.position.set(...towards(name, i, L.reach[i])).multiplyScalar(radius));
  }
  function slice(name, d, from, to, size) {
    const n = Math.max(2, Math.ceil((to - from) / 5)), pos = [0, 0, 0], index = [];
    for (let i = 0; i <= n; i++) { pos.push(...foldAt(name, d, from + (to - from) * i / n).map((v) => v * size * FOLDS[name])); if (i) index.push(0, i, i + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index);
    return g;
  }
  const out = {
    hourBalls, fanEnds, pivot, bendAt, frame, radius: 0.28,
    hide() { group.visible = loose.visible = false; },
    // (`d` is where the limb points, as if it were his left; `extra` how much further it may be turned, held nearly straight)
    show(rig, name, S, limits, d, again = false, extra = 0) {
      const [upper, lower, parent] = name === 'shoulder' ? [BONE[`UPPER_ARM_${S}`], BONE[`FOREARM_${S}`], BONE.CHEST] : [BONE[`THIGH_${S}`], BONE[`SHIN_${S}`], BONE.PELVIS], L = limits[name];
      group.visible = loose.visible = true;
      jointAt(rig, upper, pivot); jointAt(rig, lower, bendAt); frame.set(...rig.pose.subarray(parent * 8, parent * 8 + 4));
      out.radius = pivot.distanceTo(bendAt);
      group.position.copy(pivot); group.quaternion.copy(frame); group.scale.set(S === 'L' ? 1 : -1, 1, 1);
      const key = name + out.radius.toFixed(3);
      if (again || key !== laid) { laid = key; cut = ''; lay(name, L, out.radius); }
      const [lo, hi] = turnAt(name, L, d), from = lo - extra, to = Math.min(hi + extra, from + 360), size = 0.2, way = [name, ...d.map((v) => v.toFixed(3)), from.toFixed(1), to.toFixed(1)].join();
      if (way !== cut) { cut = way; fanGood.geometry.dispose(); fanBad.geometry.dispose(); fanGood.geometry = slice(name, d, from, to, size); fanBad.geometry = slice(name, d, to, from + 360, size); }
      for (const f of [fanGood, fanBad]) { f.position.copy(bendAt); f.quaternion.copy(frame); f.scale.copy(group.scale); }
      [lo, hi].forEach((t, i) => { if (fanEnds[i]) fanEnds[i].position.set(...foldAt(name, d, t)).multiplyScalar(size * FOLDS[name]).applyQuaternion(frame).add(bendAt); });
    }
  };
  return out;
}

// ---- Nudging one of his poses into them -------------------------------------------------------------------------------------------------
// On him as he's posed: a ball at each elbow and knee, red where it's past a limit. One picked shows its range, and it's moved by that ball
// and the one at its hand (its foot): the first carries the limb, all else as it is; the second folds it and turns it about its length.
// `poseOf(S)` is his pose's own limb there: { q: its turn, bend }, or null if it isn't the pose that's moving it; `write(S, name, q, bend)`
// puts it in the pose
function createNudge({ scene, camera, stage, body, poseOf, write, picked }) {
  const LIMBS = ['shoulder L', 'shoulder R', 'hip L', 'hip R'], range = createRange(scene, false), balls = LIMBS.map(() => ballOf(0.024, WHITE)), end = ballOf(0.03, WHITE);
  scene.add(...balls, end); for (const b of [...balls, end]) b.visible = false;
  const pointer = new THREE.Vector2(), ray = new THREE.Raycaster(), hit = new THREE.Vector3(), centre = new THREE.Vector3(), foot = new THREE.Vector3();
  let on = false, pick = null, drag = null, again = false, movable = {};
  const partsOf = (key) => { const [name, S] = key.split(' '); return { name, S, side: S === 'L' ? 1 : -1 }; };
  const seen = (J, { name, S, side }) => limbOf(name, J[(name === 'shoulder' ? 'sh' : 'hip') + S], J[(name === 'shoulder' ? 'el' : 'kn') + S], side);
  const endOf = ({ name, S }, out) => (name === 'shoulder' ? out.copy(body.hands[S === 'L' ? 0 : 1]) : jointAt(body.rig, BONE[`FOOT_${S}`], out));
  // (what's under the finger, on the ball of this size round `at`: its near or its far side, whichever `near` is on; from its middle)
  function under(ev, at, radius, near) {
    const b = stage.getBoundingClientRect(); pointer.set((ev.clientX - b.left) / b.width * 2 - 1, 1 - (ev.clientY - b.top) / b.height * 2); ray.setFromCamera(pointer, camera);
    const o = ray.ray.origin, v = ray.ray.direction, m = _v.subVectors(o, at), k = m.dot(v), h = k * k - m.lengthSq() + radius * radius;
    if (h <= 0) hit.copy(o).addScaledVector(v, -k);
    else { const [p, q] = [-k - Math.sqrt(h), -k + Math.sqrt(h)].map((t) => new THREE.Vector3().copy(o).addScaledVector(v, t)); hit.copy(p.distanceTo(near) < q.distanceTo(near) ? p : q); }
    return hit.sub(at).normalize();
  }
  const own = (v, limb) => { const a = v.applyQuaternion(_q.copy(range.frame).invert()).toArray(); a[0] *= limb.side; return a; };
  return {
    get pick() { return pick; },
    set pick(key) { if (key !== pick) { pick = key; again = true; picked(key); } },
    get on() { return on; },
    set on(v) { on = v; if (!v) { range.hide(); drag = null; for (const b of [...balls, end]) b.visible = false; } },
    limitsChanged() { again = true; },
    draw() {
      if (!on) return;
      const J = readJoints(body.rig), past = pastOf(J, LIMITS, 0.5);
      LIMBS.forEach((key, i) => {
        const limb = partsOf(key), bad = past.some((p) => p.side === limb.S && (p.joint === limb.name || p.joint === (limb.name === 'shoulder' ? 'elbow' : 'knee')));
        movable[key] = Boolean(poseOf(limb.S, limb.name, seen(J, limb)));
        jointAt(body.rig, BONE[`${limb.name === 'shoulder' ? 'FOREARM' : 'SHIN'}_${limb.S}`], balls[i].position);
        balls[i].visible = true; balls[i].material.color.setHex(bad ? RED : WHITE); balls[i].material.opacity = key === pick || bad ? 0.95 : 0.6; balls[i].scale.setScalar(key === pick ? 0.032 : 0.024);
        if (key === pick) { end.material.color.setHex(bad ? RED : WHITE); endOf(limb, end.position); }
      });
      end.visible = Boolean(pick && movable[pick]);
      if (!pick) { range.hide(); return; }
      const limb = partsOf(pick), l = seen(J, limb);
      range.show(body.rig, limb.name, limb.S, LIMITS, l.d, again, LIMITS[limb.name].straight * (1 - shows(l.bend))); again = false;
    },
    grab(ev) {
      if (!on) return false;
      const b = stage.getBoundingClientRect(), spot = (o) => { hit.copy(o.position).project(camera); return Math.hypot((hit.x * 0.5 + 0.5) * b.width - (ev.clientX - b.left), (0.5 - hit.y * 0.5) * b.height - (ev.clientY - b.top)); };
      const slack = ev.pointerType === 'touch' ? 28 : 18, all = [...(end.visible ? [{ kind: 'end', key: pick, from: spot(end) - 6 }] : []), ...LIMBS.map((key, i) => ({ kind: 'limb', key, from: spot(balls[i]) - (key === pick ? 4 : 0) }))]
        .filter((o) => o.from < slack).sort((p, q) => p.from - q.from);
      if (!all.length) return false;
      const { kind, key } = all[0], limb = partsOf(key), was = poseOf(limb.S, limb.name, seen(readJoints(body.rig), limb));
      // (from the pose itself, not from where he's got to on the way into it)
      const half = was ? was.bend * RAD / 2 * (limb.name === 'shoulder' ? -1 : 1) : 0, l = was && limbOf(limb.name, was.q.toArray(), [Math.sin(half), 0, 0, Math.cos(half)], limb.side);
      this.pick = key; this.draw();
      hit.copy((kind === 'end' ? end : balls[LIMBS.indexOf(key)]).position).project(camera);
      // (by the ball, not by where on it the finger came down)
      const off = [(hit.x * 0.5 + 0.5) * b.width + b.left - ev.clientX, (0.5 - hit.y * 0.5) * b.height + b.top - ev.clientY];
      drag = { kind, limb, l, was, off, moved: false, x: ev.clientX, y: ev.clientY, turn: l ? turnOf(limb.name, l.d, l.f) : 0 };
      return true;
    },
    pull(ev) {
      if (!drag || !drag.was) return;
      if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 4) return; // (a tap only picks it)
      const { limb, l, was, off } = drag, first = !drag.moved; drag.moved = true;
      ev = { clientX: ev.clientX + off[0], clientY: ev.clientY + off[1] };
      if (drag.kind === 'limb') {
        // (carried the shortest way from where it was to where the finger is)
        const d = own(under(ev, range.pivot, range.radius, range.bendAt), limb), mirror = (v) => _w.set(v[0] * limb.side, v[1], v[2]).clone();
        write(limb.S, limb.name, new THREE.Quaternion().setFromUnitVectors(mirror(l.d), mirror(d)).multiply(was.q), was.bend, first);
      } else {
        centre.copy(range.bendAt); endOf(limb, foot);
        const e = own(under(ev, centre, foot.distanceTo(centre), foot), limb), { d } = l, along = clamp(dot(e, d), -1, 1), bend = Math.acos(along) / RAD;
        const turn = bend > 8 ? turnOf(limb.name, d, scaled(square(e, d), FOLDS[limb.name])) - drag.turn : 0, axis = _w.set(0, -1, 0).applyQuaternion(was.q).clone();
        write(limb.S, limb.name, new THREE.Quaternion().setFromAxisAngle(axis, -turn * RAD * limb.side).multiply(was.q), Math.max(0, was.bend + bend - l.bend), first);
      }
    },
    letGo() { const was = drag; drag = null; return Boolean(was && was.moved); },
    get movable() { return movable; }
  };
}
const _w = new THREE.Vector3();

// ---- Setting them ----------------------------------------------------------------------------------------------------------------------
const TABS = [['shoulder', 'Shoulder & elbow'], ['hip', 'Hip & knee'], ['ankle', 'Ankle'], ['spine', 'Back'], ['neck', 'Neck']];
const PLACES = {
  shoulder: { down: 'Hanging', forward: 'Forward', out: 'Out to the side', up: 'Overhead', back: 'Behind him', across: 'Across his chest' },
  hip: { down: 'Standing', forward: 'Lifted in front', out: 'Out to the side', back: 'Behind him', across: 'Crossed over' }
};
// (what the two ends of its turn look like there)
const ENDS = {
  shoulder: {
    down: ['forearm across his belly', 'forearm out, elbow in at his ribs'], forward: ['folded across him', 'up and out'], out: ['hanging down', 'up and back, a thrower’s arm'],
    up: ['over his brow', 'down behind his neck'], back: ['a hand up behind his back', 'out to his side'], across: ['hugging himself', 'up and out']
  },
  hip: {
    down: ['pigeon-toed', 'a dancer’s feet'], forward: ['foot swung out', 'foot in under him'], out: ['foot behind him', 'foot in front, cross-legged'],
    back: ['foot swung out', 'foot swung in'], across: ['foot swung out', 'foot swung in']
  }
};
const HOURS = {
  shoulder: ['Straight up', 'Up, a bit out', 'Up and behind', 'Out and behind', 'Back and out', 'Straight back', 'Down behind him', 'Down across his front', 'Across, low', 'Across his chest', 'Across, high', 'Up across his head'],
  hip: ['Knee to his chest', 'Knee up and out', 'Out, high', 'Side split', 'Back and out', 'Straight back', 'Behind the other leg', 'Crossed over, down', 'Crossed over, low', 'Crossed over', 'Crossed over, high', 'Knee up and across']
};
const NOTES = {
  shoulder: 'An elbow is a hinge: it folds one way. Which way comes from how far the arm is turned at the shoulder, so an elbow pointing in at his ribs is an arm twisted out too far. Green is where he can go. Drag the white ball to move his arm, the ball at his hand to turn it, and the small green balls to widen or narrow the range.',
  hip: 'A knee is a hinge too: which way it points comes from the hip. A knee pointing in or back while it’s bent is a hip turned too far. Drag the white ball to move his thigh, the one at his ankle to turn it, and the small green balls to widen or narrow the range.',
  ankle: 'How far his foot pulls up towards his shin, and how far his toes point away from it.',
  spine: 'How far his chest goes from his hips: bent, leaning to a side, and twisted.',
  neck: 'How far his head goes from his chest.'
};
const NEUTRAL = {
  spine: [0, 0, 0], neck: [0, 0, 0], shL: [0.05, 0, 0.16], elL: [-0.22, 0, 0], shR: [0.05, 0, -0.16], elR: [-0.22, 0, 0], hipL: [-0.03, 0, 0.05], knL: [0.06, 0, 0], ftL: [0, 0, 0], hipR: [-0.03, 0, -0.05],
  knR: [0.06, 0, 0], ftR: [0, 0, 0]
};
const LIFT = 0.16; // m: he's held this much off the floor, for his feet to clear it

function createLimitsEditor({ ent, scene, camera, stage, box, sliderRow, section, setCamera, changed }) {
  let tab = 'shoulder', place = 'down', on = false, tour = -1, stale = true;
  const at = {
    shoulder: { d: [...LIMB_FRAMES.shoulder.at.down.d], turn: 0, bend: 90 }, hip: { d: [...LIMB_FRAMES.hip.at.down.d], turn: 0, bend: 70 },
    ankle: 0, spine: { bend: 0, side: 0, turn: 0 }, neck: { bend: 0, side: 0, turn: 0 }
  };
  const limb = () => (tab === 'shoulder' || tab === 'hip' ? tab : null), hingeOf = (name) => LIMITS[name === 'shoulder' ? 'elbow' : 'knee'];
  const nearest = (name, d) => Object.keys(LIMB_FRAMES[name].at).reduce((b, k) => (dot(LIMB_FRAMES[name].at[k].d, d) > dot(LIMB_FRAMES[name].at[b].d, d) ? k : b));
  const middleTurn = (name, d) => { const [lo, hi] = turnAt(name, LIMITS[name], d); return (lo + hi) / 2; };

  // --- him, held as `at` has him
  const J = Object.fromEntries(Object.keys(NEUTRAL).map((k) => [k, { x: 0, y: 0, z: 0 }]));
  const basis = new THREE.Matrix4(), euler = new THREE.Euler(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), upright = new THREE.Quaternion(), hips = new THREE.Vector3();
  function hold() {
    for (const k in NEUTRAL) [J[k].x, J[k].y, J[k].z] = NEUTRAL[k];
    const name = limb();
    if (name) {
      const { d, turn, bend } = at[name], f = foldAt(name, d, turn), top = name === 'shoulder' ? J.shL : J.hipL;
      Y.set(-d[0], -d[1], -d[2]); Z.set(...f); X.crossVectors(Y, Z);
      euler.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
      top.x = euler.x; top.y = euler.y; top.z = euler.z;
      if (name === 'shoulder') J.elL.x = -bend * RAD; else J.knL.x = bend * RAD;
    } else if (tab === 'ankle') { J.hipL.x = -0.9; J.knL.x = 0.9; J.ftL.x = at.ankle * RAD; } else { const t = at[tab]; J[tab].x = t.bend * RAD; J[tab].y = t.turn * RAD; J[tab].z = t.side * RAD; }
    const rig = ent.model.rig;
    hips.copy(rig.bind[BONE.PELVIS]); hips.y += LIFT;
    rig.poseFK(upright, hips, J, ent.model.hands);
    writeHeroBones(rig, null, ent.model.grips, ent.model.matrices, ent.model.laid);
  }

  // --- the range round the joint, and the white balls he's moved by
  const range = createRange(scene, true), { hourBalls, fanEnds } = range, limbBall = ballOf(0.03, WHITE), turnBall = ballOf(0.026, WHITE);
  scene.add(limbBall, turnBall);
  const pivot = range.pivot, bendAt = range.bendAt, frame = range.frame;
  const showBalls = (yes) => { limbBall.visible = turnBall.visible = yes; };
  showBalls(false);
  function draw() {
    const name = limb(), rig = ent.model.rig;
    showBalls(Boolean(name));
    if (!name) { range.hide(); return; }
    range.show(rig, name, 'L', LIMITS, at[name].d, stale); stale = false;
    const bad = past().length > 0;
    for (const b of [limbBall, turnBall]) b.material.color.setHex(bad ? RED : WHITE);
    limbBall.position.copy(bendAt);
    turnBall.position.copy(name === 'shoulder' ? ent.model.hands[0] : jointAt(rig, BONE.FOOT_L, _w));
  }
  const past = () => pastOf(readJoints(ent.model.rig), LIMITS, 0.5).filter((p) => p.side !== 'R');

  // --- dragging
  const pointer = new THREE.Vector2(), ray = new THREE.Raycaster(), hit = new THREE.Vector3(), plane = new THREE.Plane(), view = new THREE.Vector3();
  function aim(ev) { const b = stage.getBoundingClientRect(); pointer.set((ev.clientX - b.left) / b.width * 2 - 1, 1 - (ev.clientY - b.top) / b.height * 2); ray.setFromCamera(pointer, camera); return b; }
  // (the direction from the joint under the finger: on the side of the ball it's on already, `near`, or round its rim)
  function under(ev, near) {
    aim(ev);
    const o = ray.ray.origin, v = ray.ray.direction, m = _v.subVectors(o, pivot), b = m.dot(v), c = m.lengthSq() - range.radius ** 2, h = b * b - c;
    if (h <= 0) hit.copy(o).addScaledVector(v, -b);
    else { const [p, q] = [-b - Math.sqrt(h), -b + Math.sqrt(h)].map((t) => new THREE.Vector3().copy(o).addScaledVector(v, t)); hit.copy(p.distanceTo(near) < q.distanceTo(near) ? p : q); }
    return hit.sub(pivot).applyQuaternion(_q.copy(frame).invert()).normalize().toArray();
  }
  // (the way the forearm folds, under the finger: on the plane square to the upper arm)
  function foldUnder(ev, name) {
    aim(ev);
    view.set(...at[name].d).applyQuaternion(frame); plane.setFromNormalAndCoplanarPoint(view, bendAt);
    if (!ray.ray.intersectPlane(plane, hit) || Math.abs(ray.ray.direction.dot(view)) < 0.12) { ray.ray.closestPointToPoint(bendAt, hit); }
    const f = hit.sub(bendAt).applyQuaternion(_q.copy(frame).invert()).toArray();
    return Math.hypot(...f) < 0.02 ? null : turnOf(name, at[name].d, scaled(square(f, at[name].d), FOLDS[name]));
  }
  let drag = null;
  function grab(ev) {
    const name = limb();
    if (!on || !name) return false;
    const b = aim(ev), spot = (o) => { o.getWorldPosition(hit).project(camera); return Math.hypot((hit.x * 0.5 + 0.5) * b.width - (ev.clientX - b.left), (0.5 - hit.y * 0.5) * b.height - (ev.clientY - b.top)); };
    const slack = ev.pointerType === 'touch' ? 30 : 20, all = [
      { kind: 'limb', from: spot(limbBall) - 8 }, { kind: 'turn', from: spot(turnBall) - 8 },
      ...fanEnds.map((o, i) => ({ kind: 'end', i, from: spot(o) })), ...hourBalls.map((o, i) => ({ kind: 'hour', i, from: spot(o) + 2 }))].filter((o) => o.from < slack).sort((p, q) => p.from - q.from);
    if (!all.length) return false;
    drag = all[0]; setTour(false);
    if (drag.kind === 'end') goTo(nearest(name, at[name].d), drag.i);
    if (drag.kind === 'hour') toEdge(drag.i);
    return true;
  }
  function pull(ev) {
    const name = limb(), L = LIMITS[name], me = at[name];
    if (!drag) return;
    if (drag.kind === 'limb') { const kept = me.turn - middleTurn(name, me.d); me.d = under(ev, bendAt); me.turn = middleTurn(name, me.d) + kept; mark(nearest(name, me.d)); }
    if (drag.kind === 'turn') { const t = foldUnder(ev, name); if (t !== null) { me.turn = t; me.bend = Math.max(me.bend, 45); } }
    if (drag.kind === 'hour') {
      const d = under(ev, bendAt), F = LIMB_FRAMES[name], a = drag.i * Math.PI / 6, way = F.twelve.map((v, k) => v * Math.cos(a) + F.three[k] * Math.sin(a));
      const far = Math.atan2(dot(d, way), dot(d, F.middle)) / RAD;
      L.reach[drag.i] = Math.round(clamp(far < -60 ? 170 : far, 15, 170)); stale = true; toEdge(drag.i); touched();
    }
    if (drag.kind === 'end') { const t = foldUnder(ev, name); if (t !== null) setEnd(drag.i, t - LIMB_FRAMES[name].at[place].zero); }
  }
  function letGo() { if (drag && (drag.kind === 'hour' || drag.kind === 'end' || drag.kind === 'limb')) build(); const was = drag; drag = null; return Boolean(was); }
  function setEnd(i, value) {
    const name = limb(), v = value - Math.round((value - (i ? 60 : -60)) / 360) * 360;
    LIMITS[name].turn[place][i] = Math.round(i ? clamp(v, 0, 175) : clamp(v, -175, 0)); showEnd(i); touched();
  }
  // Him at one of the named places, turned halfway or to one end
  function goTo(where, end = null) {
    const name = limb(), P = LIMB_FRAMES[name].at[where], me = at[name];
    me.d = [...P.d]; mark(where);
    if (end === null) me.turn = middleTurn(name, me.d); else showEnd(end);
  }
  function showEnd(i) { const name = limb(), me = at[name]; me.turn = LIMB_FRAMES[name].at[place].zero + LIMITS[name].turn[place][i]; me.bend = Math.max(me.bend, 70); }
  function toEdge(hour) { const name = limb(), me = at[name]; me.d = towards(name, hour, reachAt(LIMITS[name], hour % 12)); me.turn = middleTurn(name, me.d); mark(nearest(name, me.d)); }
  function mark(where) { if (where !== place) { place = where; box.querySelectorAll('[data-place]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.place === place))); refreshEnds(); } }
  function touched() { stale = true; changed(); }

  // --- the panel
  let refreshEnds = () => {};
  const deg = (v) => `${Math.round(v)}°`;
  const press = (text, act, pressed) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed)); b.addEventListener('click', () => act(b)); return b; };
  function build() {
    box.textContent = '';
    const tabs = document.createElement('div'); tabs.className = 'keys'; tabs.style.padding = '12px 12px 0';
    for (const [id, label] of TABS) tabs.append(press(label, () => { tab = id; place = 'down'; stale = true; setTour(false); setCamera(id); if (limb()) goTo('down'); build(); }, id === tab));
    const about = document.createElement('p'); about.className = 'note'; about.style.padding = '10px 12px 12px'; about.textContent = `${NOTES[tab]} Both sides are alike.`;
    box.append(tabs, about);
    const name = limb();
    if (name) {
      const L = LIMITS[name], hinge = hingeOf(name), joint = name === 'shoulder' ? 'Elbow' : 'Knee', keys = document.createElement('div'); keys.className = 'keys';
      for (const k in PLACES[name]) { const b = press(PLACES[name][k], () => { setTour(false); goTo(k); }, k === place); b.dataset.place = k; keys.append(b); }
      const ends = document.createElement('div'); ends.style.cssText = 'display:grid;gap:9px';
      refreshEnds = () => {
        ends.textContent = '';
        [0, 1].forEach((i) => ends.append(sliderRow(`${name === 'shoulder' ? 'Twisted' : 'Turned'} ${i ? 'out' : 'in'}: ${ENDS[name][place][i]}`, 0, 175, 1, Math.abs(L.turn[place][i]), deg, (v) => { setTour(false); at[name].d = [...LIMB_FRAMES[name].at[place].d]; setEnd(i, i ? v : -v); })));
      };
      refreshEnds();
      box.append(section(`Which way his ${joint.toLowerCase()} points`, [keys, ends, sliderRow(`Let off when the ${joint.toLowerCase()} is straight`, 0, 120, 1, L.straight, deg, (v) => { L.straight = v; touched(); })], true,
        `Pick where the ${name === 'shoulder' ? 'arm' : 'thigh'} points, then how far it can turn there. In between places it goes smoothly from one to the next. The last slider is how much further it may turn while the ${joint.toLowerCase()} is straight, when it hardly shows.`));
      box.append(section(`How far his ${joint.toLowerCase()} bends`, [
        sliderRow('Bent, at most', 60, 175, 1, hinge.bend[1], deg, (v) => { setTour(false); hinge.bend[1] = v; at[name].bend = v; touched(); }),
        sliderRow('Past straight, at most', 0, 40, 1, -hinge.bend[0], deg, (v) => { setTour(false); hinge.bend[0] = -v; at[name].bend = -v; touched(); }),
        sliderRow('Bend now (only to look)', -30, 170, 1, at[name].bend, deg, (v) => { at[name].bend = v; })]));
      box.append(section(`How far his ${name === 'shoulder' ? 'arm' : 'thigh'} reaches`, HOURS[name].map((label, i) => sliderRow(label, 15, 170, 1, L.reach[i], deg, (v) => { setTour(false); L.reach[i] = v; stale = true; toEdge(i); touched(); })), false,
        'The same twelve as the small green balls on the edge of the green, in degrees from the middle of it.'));
    } else if (tab === 'ankle') {
      const A = LIMITS.ankle.bend;
      box.append(section('Ankle', [
        sliderRow('Foot pulled up, at most', 0, 80, 1, -A[0], deg, (v) => { A[0] = -v; at.ankle = -v; touched(); }), sliderRow('Toes pointed, at most', 0, 100, 1, A[1], deg, (v) => { A[1] = v; at.ankle = v; touched(); }),
        sliderRow('Ankle now (only to look)', -90, 110, 1, at.ankle, deg, (v) => { at.ankle = v; })]));
    } else {
      const L = LIMITS[tab], me = at[tab], only = (o) => Object.assign(me, { bend: 0, side: 0, turn: 0 }, o), it = tab === 'spine' ? 'Chest' : 'Head';
      box.append(section(tab === 'spine' ? 'Back' : 'Neck', [
        sliderRow(tab === 'spine' ? 'Arched back, at most' : 'Looking up, at most', 0, 110, 1, -L.bend[0], deg, (v) => { L.bend[0] = -v; only({ bend: -v }); touched(); }),
        sliderRow(tab === 'spine' ? 'Bent forward, at most' : 'Chin down, at most', 0, 120, 1, L.bend[1], deg, (v) => { L.bend[1] = v; only({ bend: v }); touched(); }),
        sliderRow(`${it} leaning to a side, at most`, 0, 90, 1, L.side, deg, (v) => { L.side = v; only({ side: v }); touched(); }),
        sliderRow(`${it} turned to a side, at most`, 0, 120, 1, L.turn, deg, (v) => { L.turn = v; only({ turn: v }); touched(); })]));
    }
    const foot = document.createElement('div'); foot.className = 'btns'; foot.style.padding = '12px';
    foot.append(...(name ? [tourButton] : []), press('Reset this joint', () => { for (const k of name ? [name, name === 'shoulder' ? 'elbow' : 'knee'] : [tab]) LIMITS[k] = clone(JOINT_LIMITS[k]); touched(); build(); }));
    box.append(foot);
  }
  // Round the whole edge of the range and through its turns, over and over
  const tourButton = press('Run through the range', () => setTour(tour < 0), false);
  function setTour(go) { tour = go ? 0 : -1; tourButton.setAttribute('aria-pressed', String(go)); }
  build();
  return {
    LIMITS, grab, pull, letGo, past, say: () => { const p = past()[0]; return p ? sayPast({ ...p, side: '' }) : ''; },
    get on() { return on; },
    set on(v) { on = v; range.hide(); showBalls(false); if (v) { stale = true; setCamera(tab); } else setTour(false); },
    frame(dt) {
      const name = limb();
      if (tour >= 0 && name) {
        tour += dt;
        const me = at[name], hour = (tour / 9 * 12) % 12; me.d = towards(name, hour, reachAt(LIMITS[name], hour) - 0.5);
        const [lo, hi] = turnAt(name, LIMITS[name], me.d); me.turn = (lo + hi) / 2 + (hi - lo) * 0.495 * Math.sin(tour * 1.9); me.bend = 80; mark(nearest(name, me.d));
      }
      hold(); draw();
    },
    load(saved) { mergeLimits(LIMITS, clone(JOINT_LIMITS)); mergeLimits(LIMITS, saved); stale = true; build(); },
    get looking() { return jointAt(ent.model.rig, { shoulder: BONE.CHEST, hip: BONE.PELVIS, ankle: BONE.SHIN_L, spine: BONE.CHEST, neck: BONE.HEAD }[tab], _w); }
  };
}

export { LIMITS, copyPose, createLimitsEditor, createMarks, createNudge, limbOf, limbPast, pastOf, readJoints, sayPast, setPose };
