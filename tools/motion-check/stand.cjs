// Left alone: he runs, is let go of, and stands about; then sets off again. What his feet and joints do all the while, and pictures of it
//   node tools/motion-check/stand.cjs <out.png> [--version now] [--from 1.5] [--every 0.5] [--count 48] [--round 180] [--go 50] [--jump 1]
// He's let go of at 1.5 s. A picture every `every` seconds from `from`, seen from `round` degrees round him (0 behind, 180 in front);
// at `go` seconds he's sent off again (or jumps)
const fs = require('node:fs');
const { launch, openGame, options, run, versionOf } = require('./game.cjs');

async function stand({ from, every, count, round, go, jump, size }) {
  const THREE = await import('three/webgpu'), SPIDER = await import('./js/spiderman.js'), { ThirdPersonControllerManager } = await import('./js/controllers.js'), { PERSON_BONES: B } = await import('./js/pedestrians.js'), { cityUniforms } = await import('./js/tsl-materials.js');
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: true });
  renderer.setPixelRatio(1); renderer.setSize(size, size); document.body.appendChild(renderer.domElement);
  await renderer.init();
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(0xffffff, 3), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 300), floor = new THREE.GridHelper(40, 160, 0x777777, 0xaaaaaa);
  scene.background = new THREE.Color(0.86, 0.89, 0.94);
  scene.add(sun, sun.target, floor);
  cityUniforms.uAmbientFlat?.value.setRGB(0.5, 0.5, 0.5);
  const keys = { forward: 1, backward: 0, left: 0, right: 0, up: false, down: false };
  const controls = Object.assign(Object.create(ThirdPersonControllerManager.prototype), { colliders: [], _colliderCells: null, activeMode: 'spider', cameraYaw: 0, keys, getGroundHeight: () => 0 });
  const ent = SPIDER.createSpiderManEntity(scene), rig = ent.model.rig, across = 8, sheet = document.createElement('canvas'), pen = sheet.getContext('2d');
  sheet.width = across * size; sheet.height = Math.ceil(count / across) * size;
  const at = (bone) => { const a = rig.pose, o = bone * 8, q = new THREE.Quaternion(a[o], a[o + 1], a[o + 2], a[o + 3]); return rig.bind[bone].clone().applyQuaternion(q).multiplyScalar(a[o + 7]).add(new THREE.Vector3(a[o + 4], a[o + 5], a[o + 6])); };
  const turn = (bone) => new THREE.Quaternion(...rig.pose.slice(bone * 8, bone * 8 + 4));
  const FEET = [[B.FOOT_L, B.TOE_L], [B.FOOT_R, B.TOE_R]], clock = performance.now;
  const worst = { slide: [0, 0], through: [0, 0], turned: {}, jerk: {} }, was = {}, log = [], end = Math.max(go + 2, from + every * count);
  const most = (to, v, t) => { if (v > to[0]) { to[0] = Math.round(v * 1000) / 1000; to[1] = Math.round(t * 100) / 100; } };
  let shot = 0, steps = 0, idle = null;
  for (let frame = 0; frame < end * 60; frame++) {
    const t = frame / 60;
    performance.now = () => t * 1000;
    keys.forward = t < 1.5 || (t >= go && !jump) ? 1 : 0;
    keys.up = !!jump && t >= go && t < go + 0.3;
    SPIDER.updateSpiderMan(controls, ent, 1 / 60); SPIDER.updateSpiderManVisuals(ent, 1 / 60, true);
    performance.now = clock;
    const stood = Math.hypot(ent.velocity.x, ent.velocity.z) < 0.05;
    FEET.forEach(([foot, toe], i) => {
      const ball = at(toe), ankle = at(foot), key = `f${i}`;
      if (was[key] && stood && Math.min(ball.y, was[key].y) < 0.05 && ankle.y < 0.1) most(worst.slide, Math.hypot(ball.x - was[key].x, ball.z - was[key].z) * 60, t);
      if (stood) most(worst.through, -Math.min(ball.y, ankle.y - 0.08), t);
      was[key] = ball;
    });
    for (const name of ['CHEST', 'HEAD', 'UPPER_ARM_L', 'UPPER_ARM_R', 'FOREARM_L', 'FOREARM_R', 'PELVIS', 'THIGH_L', 'THIGH_R', 'SHIN_L', 'SHIN_R']) {
      const q = turn(B[name]), before = was[name];
      if (before && t > 1.5) { const pace = before.q.angleTo(q) * 60; most(worst.turned[name] ||= [0, 0], pace, t); if (before.pace !== undefined) most(worst.jerk[name] ||= [0, 0], Math.abs(pace - before.pace), t); was[name] = { q, pace }; } else was[name] = { q };
    }
    const hips = at(B.PELVIS);
    if (was.hips && t > 1.5) most(worst.jerk.hipsMoved ||= [0, 0], hips.clone().sub(ent.position).distanceTo(was.hips) * 60, t);
    was.hips = hips.clone().sub(ent.position);
    if (ent.still && ent.still.round !== idle) { idle = ent.still.round; log.push([Math.round(t * 100) / 100, idle]); }
    if (shot < count && t + 1e-6 >= from + shot * every) {
      const middle = ent.position.clone().add(new THREE.Vector3(0, 0.9, 0)), yaw = ent.heading + Math.PI + round * Math.PI / 180, away = new THREE.Vector3(Math.sin(yaw), 0.25, Math.cos(yaw)).normalize();
      camera.position.copy(middle).addScaledVector(away, 4.4); camera.lookAt(middle); camera.updateMatrixWorld();
      floor.position.set(Math.round(ent.position.x * 4) / 4, 0, Math.round(ent.position.z * 4) / 4);
      sun.position.copy(middle).addScaledVector(away, 3).add(new THREE.Vector3(1.5, 3, 0)); sun.target.position.copy(middle); sun.target.updateMatrixWorld();
      await new Promise((done) => requestAnimationFrame(done));
      renderer.render(scene, camera);
      const x = shot % across * size, y = Math.floor(shot / across) * size;
      pen.drawImage(renderer.domElement, x, y, size, size);
      pen.fillStyle = '#111'; pen.font = '12px sans-serif'; pen.fillText(`${t.toFixed(2)}  ${idle ?? ''}`, x + 5, y + 14);
      shot++;
    }
  }
  return { picture: sheet.toDataURL('image/png'), worst, log };
}

run(async () => {
  const { rest: [out], version, ...rest } = options(process.argv.slice(2), { version: 'now', from: 1.5, every: 0.5, count: 48, round: 180, go: 50, jump: 0, size: 220 });
  if (!out) throw new Error('where to? node tools/motion-check/stand.cjs <out.png>');
  const browser = await launch(), { page, errors } = await openGame(browser, versionOf(version));
  await page.goto('http://localhost/blank.html');
  const { picture, worst, log } = await page.evaluate(stand, Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, +v])));
  await browser.close();
  fs.writeFileSync(out, Buffer.from(picture.split(',')[1], 'base64'));
  console.log(`a foot on the floor slides at most ${worst.slide[0]} m/s (at ${worst.slide[1]} s), and goes ${worst.through[0]} m into it (${worst.through[1]} s)`);
  for (const [what, of] of [['turns at most, rad/s', worst.turned], ['and that changes in a frame by at most', worst.jerk]]) console.log(`${what}: ${Object.entries(of).map(([name, [v, t]]) => `${name} ${v} (${t} s)`).join(', ')}`);
  if (log.length) console.log('rounds begin at', log.map(([t, k]) => `${t}: ${k}`).join('  '));
  if (errors.length) { console.log(errors.join('\n')); process.exit(1); }
});
