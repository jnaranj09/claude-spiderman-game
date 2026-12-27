const assert = require('node:assert/strict');
const test = require('node:test');

const load = () => import('../js/skyline.js');
const box = (x, z, w, d, top, turn = 0, base = 0) => ({ x, z, hx: w / 2, hz: d / 2, cos: Math.cos(turn), sin: Math.sin(turn), base, top });

// The same numbers every run
function dice(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

// Whether the straight line between two points goes through a box
function stops(b, from, to) {
  const local = ([x, y, z]) => [(x - b.x) * b.cos - (z - b.z) * b.sin, y, (x - b.x) * b.sin + (z - b.z) * b.cos];
  const p = local(from), q = local(to);
  const low = [-b.hx, b.base, -b.hz], high = [b.hx, b.top, b.hz];
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 3; k++) {
    const d = q[k] - p[k];
    const a = (low[k] - p[k]) / (d || 1e-12), c = (high[k] - p[k]) / (d || 1e-12);
    t0 = Math.max(t0, Math.min(a, c));
    t1 = Math.min(t1, Math.max(a, c));
  }
  return t1 > t0;
}

// The skyline round a camera of the buildings nearer than a distance
function skylineTo(Skyline, buildings, [x, y, z], distance) {
  const skyline = new Skyline(buildings);
  skyline.begin(x, y, z);
  buildings.forEach((_, i) => skyline.add(i));
  skyline.advance(distance);
  return skyline;
}

test('a wide building hides the street behind it, up to its roofline', async () => {
  const { Skyline } = await load();
  const skyline = skylineTo(Skyline, [box(0, -60, 200, 40, 50)], [0, 2, 0], 200);
  assert.equal(skyline.hides(-20, 20, -260, -210, 10), true);
  // 50 m tall 40 m away: at 250 m, what's under about 300 m is out of sight
  assert.equal(skyline.hides(-20, 20, -260, -250, 290), true);
  assert.equal(skyline.hides(-20, 20, -260, -250, 310), false);
  assert.equal(skyline.hides(-20, 20, 210, 260, 10), false); // the other way
  assert.equal(skyline.hides(150, 900, -260, -210, 10), false); // sticks out past its side
});

test('from above the roofs, a building hides only what is close behind it', async () => {
  const { Skyline } = await load();
  const skyline = skylineTo(Skyline, [box(0, -60, 40, 40, 50)], [0, 150, 0], 96);
  // Over the far edge of the roof, 80 m away & 100 m below, the ground comes into view 120 m away
  assert.equal(skyline.hides(-5, 5, -110, -100, 0), true);
  assert.equal(skyline.hides(-5, 5, -200, -130, 0), false);
});

test('a building joins the skyline only once all of it is nearer', async () => {
  const { Skyline } = await load();
  const near = skylineTo(Skyline, [box(0, -100, 200, 100, 50)], [0, 2, 0], 120);
  assert.equal(near.hides(-5, 5, -140, -130, 5), false);
  near.advance(320);
  assert.equal(near.hides(-5, 5, -340, -330, 5), true);
});

test('the towers on podiums count as solid, the bridges between buildings do not', async () => {
  const { solidBoxes } = await load();
  const podium = box(0, 0, 60, 60, 20), tower = box(5, 5, 30, 30, 120, 0, 20);
  const overhang = box(28, 0, 20, 20, 60, 0, 20), bridge = box(60, 0, 60, 4, 30, 0, 26);
  assert.deepEqual(solidBoxes([bridge, tower, overhang, podium]), [podium, tower]);
});

test('nothing that can be seen is ever hidden: checked against straight lines of sight in random cities', async () => {
  const { Skyline } = await load();
  const random = dice(7);
  const pick = (low, high) => low + random() * (high - low);
  let hidden = 0, checked = 0;
  for (let city = 0; city < 60; city++) {
    const buildings = Array.from({ length: 90 }, () => box(pick(-500, 500), pick(-500, 500), pick(12, 90), pick(12, 60), pick(8, 160), random() < 0.4 ? pick(-1, 1) : 0));
    const camera = [pick(-60, 60), city % 3 ? pick(1.5, 30) : pick(60, 260), pick(-60, 60)];
    if (buildings.some((b) => stops({ ...b, hx: b.hx + 1, hz: b.hz + 1 }, camera, [camera[0], camera[1] + 0.01, camera[2]]))) continue;
    for (let i = 0; i < 60; i++) {
      const x = pick(-700, 700), z = pick(-700, 700), w = pick(4, 64), top = pick(0.5, 60);
      const gap = Math.hypot(Math.max(x - w - camera[0], camera[0] - x - w, 0), Math.max(z - w - camera[2], camera[2] - z - w, 0));
      if (gap < 16) continue;
      checked++;
      if (!skylineTo(Skyline, buildings, camera, gap).hides(x - w, x + w, z - w, z + w, top)) continue;
      hidden++;
      for (let k = 0; k < 60; k++) {
        const point = [x + pick(-w, w), pick(0, top), z + pick(-w, w)];
        assert.ok(buildings.some((b) => stops(b, camera, point)), `city ${city}: ${point} can be seen from ${camera}`);
      }
    }
  }
  assert.ok(checked > 1500 && hidden > checked * 0.1, `${hidden} of ${checked} hidden`);
});
