// js/skyline.js
// What the buildings hide from the camera. A building is solid from the ground to its roof, so all that's behind it and
// below its roofline, as the camera sees it, can't be seen. Kept as a skyline: for every stretch of directions round the
// camera, the steepest line of sight (rise over run) that a building stops. The city is gone through outwards from the camera
// (scene-culling.js), every piece checked against the skyline of the buildings wholly nearer than it, so nothing's ever
// hidden by what stands behind it, or beside it.

const COLUMNS = 2880; // directions: an eighth of a degree apart
const PER_RADIAN = COLUMNS / (2 * Math.PI);
const STEP = 16; // m: buildings join the skyline in rings this wide
const RINGS = 160;
const STRIDE = 7; // of a box's numbers: x, z, half width, half depth, cos & sin of its turn, roof height
const MARGIN = 0.5; // m a piece must be below the skyline

const COS = new Float32Array(COLUMNS);
const SIN = new Float32Array(COLUMNS);
for (let i = 0; i < COLUMNS; i++) {
  COS[i] = Math.cos(i / PER_RADIAN);
  SIN[i] = Math.sin(i / PER_RADIAN);
}

// Of `boxes` ({ x, z, hx, hz, cos, sin, base, top }), those solid all the way down: standing on the ground, or on a
// solid box that holds all of their footprint
function solidBoxes(boxes, ground = 1) {
  const CELL = 64;
  const cells = new Map();
  const corners = (b) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [
    b.x + i * b.hx * b.cos + j * b.hz * b.sin,
    b.z - i * b.hx * b.sin + j * b.hz * b.cos
  ]);
  const holds = (b, points) => points.every(([x, z]) => {
    const dx = x - b.x, dz = z - b.z;
    return Math.abs(dx * b.cos - dz * b.sin) <= b.hx + 0.05 && Math.abs(dx * b.sin + dz * b.cos) <= b.hz + 0.05;
  });
  const solid = [];
  for (const b of [...boxes].sort((p, q) => p.base - q.base)) {
    const points = corners(b);
    const under = cells.get(Math.floor(b.x / CELL) + ',' + Math.floor(b.z / CELL)) || [];
    if (b.base > ground && !under.some((u) => u.top >= b.base - 0.1 && holds(u, points))) continue;
    solid.push(b);
    const xs = points.map((p) => Math.floor(p[0] / CELL)), zs = points.map((p) => Math.floor(p[1] / CELL));
    for (let i = Math.min(...xs); i <= Math.max(...xs); i++) {
      for (let j = Math.min(...zs); j <= Math.max(...zs); j++) {
        const key = i + ',' + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(b);
      }
    }
  }
  return solid;
}

class Skyline {
  // `boxes`: solid boxes (see solidBoxes), told by their place in the list from here on
  constructor(boxes) {
    this.boxes = new Float32Array(boxes.length * STRIDE);
    boxes.forEach((b, i) => this.boxes.set([b.x, b.z, b.hx, b.hz, b.cos, b.sin, b.top], i * STRIDE));
    this.slopes = new Float32Array(COLUMNS);
    this.waiting = new Int32Array(RINGS); // first box waiting to join at each ring, and the next one after each box
    this.next = new Int32Array(boxes.length);
    this.begin(0, 0, 0);
  }

  // An empty skyline round a camera
  begin(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.ring = 0;
    this.slopes.fill(-1e9);
    this.waiting.fill(-1);
  }

  // Building `i` joins the skyline once advance() gets past its far side
  add(i) {
    const o = i * STRIDE, b = this.boxes;
    const dx = b[o] - this.x, dz = b[o + 1] - this.z, cos = b[o + 4], sin = b[o + 5];
    const farX = Math.abs(dx * cos - dz * sin) + b[o + 2];
    const farZ = Math.abs(dx * sin + dz * cos) + b[o + 3];
    const ring = Math.max(this.ring, Math.ceil(Math.sqrt(farX * farX + farZ * farZ) / STEP));
    if (ring >= RINGS) return;
    this.next[i] = this.waiting[ring];
    this.waiting[ring] = i;
  }

  // The skyline of the buildings wholly nearer than `distance` (never less than the time before)
  advance(distance) {
    const last = Math.min(RINGS - 1, Math.floor(distance / STEP));
    for (; this.ring <= last; this.ring++) {
      for (let i = this.waiting[this.ring]; i >= 0; i = this.next[i]) this._raise(i);
      this.waiting[this.ring] = -1;
    }
    this.ring = last; // (more may still join at this ring)
  }

  _raise(i) {
    const o = i * STRIDE, b = this.boxes;
    const wx = this.x - b[o], wz = this.z - b[o + 1], hx = b[o + 2], hz = b[o + 3], cos = b[o + 4], sin = b[o + 5];
    const rise = b[o + 6] - this.y;
    // The camera in the box's own axes
    const px = wx * cos - wz * sin, pz = wx * sin + wz * cos;
    if (Math.abs(px) < hx + 0.2 && Math.abs(pz) < hz + 0.2) return; // on its roof or in it
    const middle = Math.atan2(-wz, -wx);
    let from = 0, to = 0;
    for (let c = 0; c < 4; c++) {
      const cx = c === 0 || c === 3 ? -hx : hx, cz = c < 2 ? -hz : hz;
      let a = Math.atan2(cz * cos - cx * sin - wz, cx * cos + cz * sin - wx) - middle;
      if (a > Math.PI) a -= 2 * Math.PI;
      else if (a < -Math.PI) a += 2 * Math.PI;
      if (a < from) from = a;
      if (a > to) to = a;
    }
    // Each stretch between two directions takes the lower of what's stopped at its ends, if the building covers all of it:
    // a slit between two buildings, however thin, is seen through
    const last = Math.floor((middle + to) * PER_RADIAN);
    let before = -1e9;
    for (let k = Math.ceil((middle + from) * PER_RADIAN); k <= last; k++) {
      const c = ((k % COLUMNS) + COLUMNS) % COLUMNS;
      const dx = COS[c] * cos - SIN[c] * sin, dz = COS[c] * sin + SIN[c] * cos;
      // Where the line of sight enters & leaves the footprint
      const ix = 1 / (dx || 1e-9), iz = 1 / (dz || 1e-9);
      const x0 = (-hx - px) * ix, x1 = (hx - px) * ix, z0 = (-hz - pz) * iz, z1 = (hz - pz) * iz;
      const enter = Math.max(Math.min(x0, x1), Math.min(z0, z1));
      const leave = Math.min(Math.max(x0, x1), Math.max(z0, z1));
      // From below its roof it stops what's under the near edge; from above, what's under the far one
      const slope = leave > enter && enter > 0 ? rise / (rise > 0 ? enter : leave) : -1e9;
      const stretch = c > 0 ? c - 1 : COLUMNS - 1;
      const both = Math.min(before, slope);
      if (both > this.slopes[stretch]) this.slopes[stretch] = both;
      before = slope;
    }
  }

  // Whether nothing in a box of space, up to height `top`, can be seen over the skyline as it stands. The box must be
  // no nearer than advance() has got to
  hides(minX, maxX, minZ, maxZ, top) {
    const x0 = minX - this.x, x1 = maxX - this.x, z0 = minZ - this.z, z1 = maxZ - this.z;
    if (x0 <= 0 && x1 >= 0 && z0 <= 0 && z1 >= 0) return false;
    const rise = top + MARGIN - this.y;
    let run;
    if (rise > 0) {
      run = Math.hypot(Math.max(x0, -x1, 0), Math.max(z0, -z1, 0));
      if (run < 1) return false;
    } else run = Math.hypot(Math.max(-x0, x1), Math.max(-z0, z1));
    const slope = rise / run;
    const middle = Math.atan2(z0 + z1, x0 + x1);
    let from = 0, to = 0;
    for (let c = 0; c < 4; c++) {
      let a = Math.atan2(c < 2 ? z0 : z1, c & 1 ? x1 : x0) - middle;
      if (a > Math.PI) a -= 2 * Math.PI;
      else if (a < -Math.PI) a += 2 * Math.PI;
      if (a < from) from = a;
      if (a > to) to = a;
    }
    const last = Math.floor((middle + to) * PER_RADIAN);
    for (let k = Math.floor((middle + from) * PER_RADIAN); k <= last; k++) {
      if (!(this.slopes[((k % COLUMNS) + COLUMNS) % COLUMNS] > slope)) return false;
    }
    return true;
  }
}

export { Skyline, solidBoxes, STEP as SKYLINE_STEP, RINGS as SKYLINE_RINGS };
