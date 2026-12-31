// Strips of moments of that same play, one version above another, to see what the numbers mean:
//   node tools/motion-check/film.cjs <out.png> <moment> [<moment> ...] [--versions v169,now] [--size 300]
// A moment is seed,time,frames,step[,round[,height]]: how many pictures from that second on, one every `step` frames, seen from `round` degrees
// round him (0 behind, 90 his side, 180 in front) and that high. For example 1,86.93,5,2
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { launch, openGame, options, run, versionOf } = require('./game.cjs');

const JOIN = `
import sys
from PIL import Image
strips = [Image.open(f).convert('RGB') for f in sys.argv[2:]]
sheet = Image.new('RGB', (max(s.width for s in strips), sum(s.height + 4 for s in strips)), 'white')
y = 0
for s in strips:
    sheet.paste(s, (0, y)); y += s.height + 4
sheet.save(sys.argv[1])
`;

// In the page: one strip, as a picture
async function strip({ version, seed, from, count, step, round, height, size }) {
  const { play, THREE } = await import('./player.js'), { cityUniforms } = await import('./js/tsl-materials.js');
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: true });
  renderer.setPixelRatio(1); renderer.setSize(size, size);
  document.body.appendChild(renderer.domElement);
  await renderer.init();
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(0xffffff, 3), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 300);
  scene.background = new THREE.Color(0.86, 0.89, 0.94);
  scene.add(sun, sun.target);
  cityUniforms.uAmbientFlat?.value.setRGB(0.5, 0.5, 0.5);
  const sheet = document.createElement('canvas'), pen = sheet.getContext('2d'), first = Math.round(from * 60);
  sheet.width = size * count; sheet.height = size;
  await play(seed, from + count * step / 60 + 0.05, { scene, each: async (frame, t, ent, row) => {
    const at = (frame - first) / step;
    if (at < 0 || at >= count || at % 1) return;
    const middle = ent.position.clone().add(ent.pelvisOffset).add(new THREE.Vector3(0, 0.25, 0)), yaw = ent.heading + Math.PI + round * Math.PI / 180;
    const away = new THREE.Vector3(Math.sin(yaw), height, Math.cos(yaw)).normalize();
    camera.position.copy(middle).addScaledVector(away, 4.6); camera.lookAt(middle); camera.updateMatrixWorld();
    sun.position.copy(middle).addScaledVector(away, 3).add(new THREE.Vector3(1.5, 3, 0)); sun.target.position.copy(middle); sun.target.updateMatrixWorld();
    await new Promise((done) => requestAnimationFrame(done));
    renderer.render(scene, camera);
    pen.drawImage(renderer.domElement, at * size, 0, size, size);
    pen.fillStyle = '#111'; pen.font = '12px sans-serif';
    pen.fillText(`${version}  ${t.toFixed(2)}  ${row[1]}`, at * size + 5, 14);
    pen.fillText(['L', 'R'].map((side, i) => { const [, , , , , , , reach, turn] = row[6][i][0]; return reach || turn ? `${side} arm past:${reach ? ` reach ${reach}` : ''}${turn ? ` elbow ${Math.abs(turn)}` : ''}` : ''; }).filter(Boolean).join('   '), at * size + 5, 28);
  } });
  return sheet.toDataURL('image/png');
}

run(async () => {
  const { rest: [out, ...moments], versions, size } = options(process.argv.slice(2), { versions: 'now', size: 300 });
  if (!moments.length) throw new Error('of what? node tools/motion-check/film.cjs <out.png> 1,86.93,5,2 --versions v169,now');
  const browser = await launch(), from = versions.split(',').map(versionOf), left = [], files = [];
  for (const moment of moments) for (const version of from) left.push({ version, moment, file: `${out}.${left.length}.png` });
  for (const { file } of left) files.push(file);
  await Promise.all([0, 1, 2].map(async () => {
    for (let one; (one = left.shift());) {
      const [seed, time, count, step, round = 0, height = 0.25] = one.moment.split(',').map(Number), { page, errors, close } = await openGame(browser, one.version);
      await page.goto('http://localhost/blank.html');
      const picture = await page.evaluate(strip, { version: one.version.name, seed, from: time, count, step, round, height, size: +size });
      if (errors.length) console.log(one.version.name, one.moment, errors.join(' | '));
      fs.writeFileSync(one.file, Buffer.from(picture.split(',')[1], 'base64'));
      await close();
    }
  }));
  await browser.close();
  execFileSync('python3', ['-c', JOIN, out, ...files]);
  for (const file of files) fs.unlinkSync(file);
  console.log(out);
});
