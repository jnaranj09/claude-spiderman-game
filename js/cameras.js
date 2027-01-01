import * as THREE from 'three/webgpu';
import { bryantParkLawn } from './landmarks.js';

// js/cameras.js
// Multi-camera system supporting Third-Person Chase (with mouse/touch orbit + zoom),
// Low-Angle Action Cam, POV/Cockpit Cam, 7 Iconic NYC Architectural Cameras, and Auto-Director Drone.

// How quickly the swing cam pans back round behind Spider-Man (rad/s): lower lags more
const SWING_CAM_PAN = 1.4;
const LOCKED_PAN = 14;           // 1/s: how closely the view keeps behind him on foot...
const WALL_PAN = 4;              // ...and on a wall, where a corner turns him a quarter round at once
const CAMERA_SHOCK = 7;          // m/s: how hard the view is knocked down by his hardest landing
const CAMERA_KICK_MIN = 6;       // m/s: a change of speed in one frame that is a blow, not steering...
const CAMERA_KICK_MAX = 90;      // ...and one that is no change of speed at all, but being put somewhere else
const CAMERA_JOLT_MAX = 4;       // m: moved further than this in an instant, he has been put somewhere else, and the camera goes with him
// The swing cam's height above Spider-Man's feet (m, at the default zoom), the same at any height: low behind him all
// the way through the swing, looking up with him towards the sky ahead as he rises up the far side (like your head
// following your body up at the end of a swing). As he lets go it rises above him and looks down on him, ready for the
// next swing, staying up there through a dive, and sinks back slowly as he falls into the next one. Climbing off the
// ground (the first zips and jumps, before any swing) it keeps a little below him, looking up past him to aim
const SWING_CAM_LOW = -1;
const SWING_CAM_HIGH = 5;      // (and while diving)
const SWING_CAM_LAUNCH = -0.5;
const SWING_CAM_LOOK_UP = 0.5;       // m: how much higher it aims up the far side of a swing, at the default zoom
const SWING_CAM_LOOK_DOWN = 4;     // m: how much lower it aims up there (looking down more steeply), at the default zoom
const SWING_CAM_RISE_RATE = 2;     // 1/s: how quickly it rises (and tilts down) as he lets go
const SWING_CAM_SINK_RATE = 1.6;   // 1/s: how slowly it comes back down (and level) as he falls into the next swing
// Each time he lets go of a swing the view also tips up over him by itself, the way a short drag down the screen
// tips it: the camera swings up and in on its orbit round him, looking down on him more. It holds there a moment,
// then eases back through the next swing, the same as a dragged view does once it's let go
const SWING_CAM_KICK = 0.25;       // rad: how far it tips (the drag's own limits still apply)
const SWING_CAM_KICK_HOLD = 1.5;   // s: how long it stays tipped after he lets go
const SWING_CAM_KICK_IN = 6;       // 1/s: how quickly it tips
const SWING_CAM_KICK_BACK = 1.5;   // 1/s: how slowly it eases back
// Spider-Man crawling a wall. The camera stands this much further back from him than it otherwise would (a share of
// its distance), and frames him this far from the middle of the view (rad): climbing, a little below it, so that
// most of the view is the wall ahead of him; crawling down, a little above it, likewise
const WALL_CAM_FARTHER = 0.1;
const WALL_CAM_FRAMING = 4 * Math.PI / 180;
// ...and climbing, how far below him it goes: 1, as far below as it goes above him crawling down; 0, as far below as
// the plain tilt up the wall takes it (it frames him the same either way, from further or nearer). With these two,
// about 16 m from him climbing, 19 m crawling down and 13 m crawling sideways
const WALL_CAM_BELOW = 0.5;

// ...and sideways, it comes in close to the wall behind him and looks along it, down the street. How far round it looks goes
// by how wide the screen is (a phone held upright sees only 14 degrees either side), in shares of half its width: the wall
// runs away to this far short of the middle, leaving the rest of that side to the street; and he's this far the other side
const WALL_CAM_STREET = 0.22;
const WALL_CAM_ASIDE = 0.5;
const WALL_CAM_BACK = 1.15;      // how far from him, a share of the usual distance
const WALL_CAM_OVER = 0.09;      // rad: how far above him it aims (it looks down past him at the street from there)

// The swing cam over to one side of a street goes round him a little, the way a short drag across the screen takes it: out over the
// roadway, and turned towards his side. He stays where he was in the view
const STREET_CAM_MIDDLE = 0.5;     // how far from the middle of the roadway it can be before it does, a share of half its width
const STREET_CAM_EASE = 2;         // m: how gently that comes in, from there on
const STREET_CAM_TURN = 0.2;       // rad: the furthest round it goes, by a wall, before the share of it below. Much more, and on a phone held upright the street ahead is out of view
const STREET_CAM_NARROW = [9, 0.87]; // (a side street: how wide its roadway is, m, and the share of that turn it makes there...
const STREET_CAM_WIDE = [20, 0.7];   // ...and a wide avenue, where it makes less of it; in between, in between)
const STREET_CAM_WALL = 0.16;      // rad: how far round it goes running along a wall with no street in front of it (a courtyard, a park): as on an avenue
const STREET_CAM_REACH = 12;       // m: how far past the kerb he can be and still be going along that street
const STREET_CAM_RATE = 0.9;       // 1/s: how slowly it goes round, and back: about as it pans round after him in a zigzag (SWING_CAM_PAN)

const CAMERA_PRESETS = [
  { id: 'chase',       name: '3rd-Person Chase',         short: 'Chase',       category: 'follow', fov: 56 },
  { id: 'swing',       name: 'Swing Cam',                short: 'Swing',       category: 'follow', fov: 58 },
  { id: 'action',      name: 'Low-Angle Action',         short: 'Action',      category: 'follow', fov: 60 },
  { id: 'pov',         name: 'First-Person / Cockpit',   short: 'POV / Dash',  category: 'follow', fov: 68 },
  { id: 'centralPark', name: 'Central Park Oasis',       short: 'Central Pk',  category: 'scenic', fov: 52 },
  { id: 'fifthAve',    name: '5th Ave & Empire State',   short: '5th Ave',     category: 'scenic', fov: 48 },
  { id: 'timesSquare', name: 'Times Square Crossroads',  short: 'Times Sq',    category: 'scenic', fov: 58 },
  { id: 'chryslerGCT', name: '42nd St · Chrysler & GCT', short: 'Chrysler',    category: 'scenic', fov: 50 },
  { id: 'observatory', name: 'Empire State 86th Deck',   short: '86th Deck',   category: 'scenic', fov: 52 },
  { id: 'bryantPark',  name: 'Bryant Park & NYPL',       short: 'Bryant Pk',   category: 'scenic', fov: 52 },
  { id: 'waterfront',  name: 'East River & Skyline',     short: 'Skyline',     category: 'scenic', fov: 46 },
  { id: 'drone',       name: 'Auto-Director Aerial',     short: 'Director',    category: 'scenic', fov: 50 }
];

// Moves `at` (a Vector3) towards `to` as a critically damped spring that trails it about as far as easing at `rate` (1/s) would,
// but sets off gently: a plain ease starts every move at its fastest, a lurch whenever the framing changes at once
function springTo(at, speed, to, rate, dt) {
  const w = rate * 2, fade = Math.exp(-w * dt);
  for (const axis of ['x', 'y', 'z']) {
    const off = at[axis] - to[axis];
    const push = (speed[axis] + w * off) * dt;
    speed[axis] = (speed[axis] - w * push) * fade;
    at[axis] = to[axis] + (off + push) * fade;
  }
}

class CameraSystem {
  constructor(domElement, controllerManager) {
    this.domElement = domElement;
    this.controllerManager = controllerManager;

    this.camera = new THREE.PerspectiveCamera(
      56,
      window.innerWidth / window.innerHeight,
      0.35,
      60000 // at 1:1 the boroughs & harbor run out ~20-40 km to the fogged horizon (reversed float depth keeps precision)
    );

    this.activePresetId = 'chase';
    this.orbitYawOffset = 0.0;
    this.aimYaw = null;
    this.orbitYawVel = 0; // the swing cam's pan speed back round behind him (rad/s)
    this.orbitPitchOffset = 0.09;
    // Unlocked, a view dragged round or up or down drifts back behind him at the usual tilt shortly after letting go;
    // locked, it stays as it was put, looking the same way however he turns. See setViewLocked
    this.viewLocked = false;
    this.zoomMultiplier = 1.0;
    this.isDragging = false;
    this.userOrbitTimer = 0;
    // The swing cam's tip up over him as he lets go of a swing (0 .. 1 of SWING_CAM_KICK), and how long it's still held
    this.swingKick = 0;
    this.swingKickHold = 0;

    this.currentPos = new THREE.Vector3(0, 10, 380);
    this.currentLookAt = new THREE.Vector3(0, 8, 440);
    this.initialized = false;

    // Follow cameras (chase / action) are smoothed relative to the followed entity, see update()
    this.followEntity = null;
    this.followOffset = new THREE.Vector3();
    this.followLookOffset = new THREE.Vector3();
    this.followSpeed = new THREE.Vector3();      // (how fast each is moving: see springTo)
    this.followLookSpeed = new THREE.Vector3();
    this.shock = 0;                              // m: the view knocked down by a hard landing, and how fast
    this.shockSpeed = 0;
    this.followLead = 0;
    this.followBaseY = 0;
    this.smoothedSpeed = 0;
    // The swing cam gone round him to be over the street: how far (rad), how fast that's changing (see springTo), and which street
    this.streetPan = { x: 0, y: 0, z: 0 };
    this.streetPanSpeed = { x: 0, y: 0, z: 0 };
    this.streetTurn = 0;
    this.street = null;
    this._desiredPos = new THREE.Vector3();
    this._desiredLook = new THREE.Vector3();

    this.bindPointerControls();
  }

  bindPointerControls() {
    const canvas = this.domElement;
    const pointers = new Map();
    canvas.style.touchAction = 'none';

    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pointers.size >= 2) return;
      // (a thumb that lands beside the stick meant the stick)
      if (e.pointerType === 'touch' && this.isReserved?.(e.clientX, e.clientY)) { e.preventDefault(); return; }
      // Only two touch pointers may share a gesture; mouse and pen drags stay independent.
      if (pointers.size && (e.pointerType !== 'touch' || pointers.values().next().value.type !== 'touch')) return;
      e.preventDefault();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
      canvas.setPointerCapture(e.pointerId);
      this.isDragging = true;
      this.userOrbitTimer = 4.0;
    });

    canvas.addEventListener('pointermove', (e) => {
      const pointer = pointers.get(e.pointerId);
      if (!pointer) return;
      e.preventDefault();
      const dx = e.clientX - pointer.x;
      const dy = e.clientY - pointer.y;
      const pair = pointers.size === 2 ? [...pointers.values()] : null;
      const previousDistance = pair ? Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y) : 0;
      pointer.x = e.clientX;
      pointer.y = e.clientY;

      if (pair) {
        const distance = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
        if (previousDistance > 1 && distance > 1) {
          this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier * previousDistance / distance));
        }
      } else {
        this.orbitYawOffset -= dx * 0.0065;
        this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + dy * 0.005));
      }
      this.userOrbitTimer = 4.0;
    });

    const releasePointer = (id) => {
      if (!pointers.delete(id)) return;
      this.isDragging = pointers.size > 0;
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (e) => releasePointer(e.pointerId));
    }
    const clearPointers = () => {
      for (const id of pointers.keys()) releasePointer(id);
    };
    this._clearPointers = clearPointers;
    window.addEventListener('blur', clearPointers);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearPointers();
    });

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + e.deltaY * 0.001));
    }, { passive: false });
  }

  setCameraPreset(presetId, snapImmediately = false) {
    const preset = CAMERA_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.activePresetId = preset.id;
    this.camera.fov = preset.fov;
    this.camera.updateProjectionMatrix();
    if (snapImmediately) {
      this.initialized = false;
    }
  }

  applyGamepadInput(lookX, lookY, zoom, dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    if (this.activePresetId !== 'chase' && this.activePresetId !== 'pov') return;
    // POV uses the orbit angles, but only chase renders a zoomed camera distance.
    if (this.activePresetId !== 'chase') zoom = 0;
    if (!lookX && !lookY && !zoom) return;
    this.orbitYawOffset -= lookX * 2.0 * dt;
    this.orbitPitchOffset = Math.max(-0.32, Math.min(0.68, this.orbitPitchOffset + lookY * 1.25 * dt));
    this.zoomMultiplier = Math.max(0.45, Math.min(2.4, this.zoomMultiplier + zoom * 0.9 * dt));
    this.userOrbitTimer = 4.0;
  }

  // Locking keeps the view as it is now; unlocking lets it go back behind him at the usual tilt straight away
  setViewLocked(locked) {
    this.viewLocked = locked;
    if (!locked) this.userOrbitTimer = 0;
  }

  resetOrbit() {
    this.orbitYawOffset = 0;
    this.orbitYawVel = 0;
    this.orbitPitchOffset = 0.09;
    this.zoomMultiplier = 1;
    this.userOrbitTimer = 0;
    this.swingKick = this.swingKickHold = 0;
  }

  // The swing cam's tip up over Spider-Man each time he lets go of a swing in mid-air (radians, added to the orbit's
  // tilt). Not while the view is locked: that view stays as it was put
  swingKickTilt(entity, dt) {
    const onWeb = !!entity.swingOnWeb;
    const swinging = entity.swingCam === 'swing';
    if (this._kickEntity !== entity) {
      this._kickEntity = entity;
      this.swingKick = this.swingKickHold = 0;
    } else if (this._kickOnWeb && !onWeb && swinging) {
      this.swingKickHold = SWING_CAM_KICK_HOLD;
    }
    this._kickOnWeb = onWeb;
    if (!swinging || this.viewLocked) this.swingKickHold = 0;
    const want = this.swingKickHold > 0 ? 1 : 0;
    this.swingKickHold = Math.max(0, this.swingKickHold - dt);
    this.swingKick += (want - this.swingKick) * (1 - Math.exp(-dt * (want > this.swingKick ? SWING_CAM_KICK_IN : SWING_CAM_KICK_BACK)));
    return this.swingKick * SWING_CAM_KICK;
  }

  // Which way the camera looks, as a heading (radians, 0 = +Z): Spider-Man's stick is relative to it. (Without the turn round
  // him that takes it out over the street: pushing the stick straight up would take him into the wall he's beside)
  get yaw() {
    const d = this.camera.getWorldDirection(this._yawDir ??= new THREE.Vector3());
    return Math.atan2(d.x, d.z) - this.streetTurn;
  }

  resetForTeleport() {
    // Arrive with a fresh chase view, without carrying a previous drive or gesture into the destination.
    this._clearPointers();
    this.isDragging = false;
    this.resetOrbit();
    this.smoothedSpeed = 0;
    this.followEntity = null;
    this.followOffset.set(0, 0, 0);
    this.followLookOffset.set(0, 0, 0);
    this.followBaseY = 0;
    this.setCameraPreset('chase', true);
  }

  getActivePreset() {
    return CAMERA_PRESETS.find((p) => p.id === this.activePresetId) || CAMERA_PRESETS[0];
  }

  onResize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(dt, elapsed) {
    const entity = this.controllerManager.getActiveEntity();
    const desiredPos = this._desiredPos;
    const desiredLook = this._desiredLook;

    if (this.userOrbitTimer > 0 && !this.isDragging) {
      this.userOrbitTimer = Math.max(0, this.userOrbitTimer - dt);
    }
    if (!this.viewLocked && !this.isDragging && this.userOrbitTimer < 2.5) {
      this.orbitPitchOffset += (0.09 - this.orbitPitchOffset) * (1 - Math.exp(-dt * 1.5));
    }

    // Spider-Man turns to wherever the stick points relative to the camera, so the camera must not swing round with
    // his heading (that would turn "away from the camera" as he turns, and he'd run in circles): it holds its
    // direction as he turns, then drifts back behind him
    const spider = entity.type === 'spider';
    // ...except when he locks it on (entity.cameraLock: on foot, drawing a slingshot, whipping round a corner, on a
    // wall, and a moment after): then it turns with him, close behind. (Spider-Man reads the stick against the camera
    // as it was when the stick was pushed, so a camera that follows him round can't run him in circles)
    const locked = spider && entity.cameraLock > 0;
    if (spider) {
      if (this._headingEntity !== entity) {
        this._headingEntity = entity;
        this._lastHeading = entity.heading;
      }
      let turned = entity.heading - this._lastHeading;
      turned -= Math.round(turned / (Math.PI * 2)) * (Math.PI * 2);
      this._lastHeading = entity.heading;
      this.orbitYawOffset -= turned;
    }

    // ...and drawing a slingshot he turns to where the camera looks, so it stays where it's put (turning only as far as he
    // steps round the webs himself: see cameraTurn)
    const leads = spider && entity.state === 'sling';
    if (spider && entity.cameraTurn) {
      this.orbitYawOffset += entity.cameraTurn;
      entity.cameraTurn = 0;
    }

    if (leads) {
      this.orbitYawVel = 0;
    } else if (!this.isDragging && this.userOrbitTimer <= 0 && (spider || Math.abs(entity.speed) > 0.5)) {
      this.orbitYawOffset -= Math.round(this.orbitYawOffset / (Math.PI * 2)) * (Math.PI * 2);
      if (this.viewLocked) {
        // A locked view keeps looking the way it was left (it still follows him about, but doesn't swing round
        // behind him as he turns), so the stick, read against the camera, steers him round steadily
        this.orbitYawVel = 0;
      } else if (locked) {
        // (a spring, so that it starts round as gently as it stops: close behind him on foot, and on a wall taking its
        // time, turning ahead of him towards the face he's about to come round a corner onto)
        const w = LOCKED_PAN + (WALL_PAN - LOCKED_PAN) * (entity.cameraSoft || 0), to = entity.cameraLead || 0;
        const off = this.orbitYawOffset - to, fade = Math.exp(-w * dt), push = (this.orbitYawVel + w * off) * dt;
        this.orbitYawVel = (this.orbitYawVel - w * push) * fade;
        this.orbitYawOffset = to + (off + push) * fade;
      } else if (spider && this.activePresetId === 'swing') {
        // The swing cam pans like someone filming him by hand: slow to react as he changes direction (a zigzag's
        // new swing sets off with the view still looking the old way), then swinging round to catch up and settling
        // in behind him. A damped spring, rather than easing straight back, which reacts at once
        const w = SWING_CAM_PAN, damping = 0.85;
        this.orbitYawVel += (-w * w * this.orbitYawOffset - 2 * damping * w * this.orbitYawVel) * dt;
        this.orbitYawOffset += this.orbitYawVel * dt;
      } else {
        this.orbitYawVel = 0;
        this.orbitYawOffset += (0.0 - this.orbitYawOffset) * (1 - Math.exp(-dt * (spider ? 1.3 : 2.2)));
      }
    } else {
      this.orbitYawVel = 0;
    }

    // The follow cameras pull back with speed, eased so that they drift back as the entity speeds up (and in as it
    // slows down); speedLag is about how far their former world-space smoothing left them trailing at 60 FPS
    this.smoothedSpeed += (Math.abs(entity.speed) - this.smoothedSpeed) * (1 - Math.exp(-dt * 3.0));
    const speedLag = this.smoothedSpeed * 0.1;

    const totalYaw = entity.heading + this.orbitYawOffset;
    // Which way the view is set to look (a heading), for Spider-Man to aim a slingshot along: not the way the camera has
    // got to (`yaw`, which is still easing there). None in a view that isn't turned round him
    this.aimYaw = this.activePresetId === 'chase' || this.activePresetId === 'swing' || this.activePresetId === 'pov' ? totalYaw : null;

    switch (this.activePresetId) {
      case 'swing':
      case 'chase': {
        // (chaseZoom: how far out this entity's view starts, which pinch / wheel zoom then scales)
        const zoom = this.zoomMultiplier * (entity.chaseZoom ?? 1);
        const dist = entity.chaseDistance * zoom * (1 + Math.min(0.25, this.smoothedSpeed * 0.01)) * (1 + WALL_CAM_FARTHER * (entity.cameraFar || 0));
        // (the swing cam tips up over him by itself as he lets go of a swing, within the limits of a dragged view)
        const orbitPitch = this.activePresetId === 'swing' && spider
          ? Math.min(0.68, this.orbitPitchOffset + this.swingKickTilt(entity, dt))
          : this.orbitPitchOffset;
        let height = entity.chaseHeight * zoom + Math.sin(orbitPitch) * dist * 0.85;
        // The swing cam dips low behind him through each swing and rises above him at its end (eased; dragging the
        // view up or down still tilts it from there)
        if (this.activePresetId === 'swing' && entity.type === 'spider') {
          const usual = entity.chaseHeight * zoom + Math.sin(0.09) * dist * 0.85;
          const mode = entity.swingCam ?? 'off';
          const want = mode === 'swing' ? (SWING_CAM_LOW + (SWING_CAM_HIGH - SWING_CAM_LOW) * (entity.swingRise ?? 0)) * this.zoomMultiplier
            : mode === 'launch' ? SWING_CAM_LAUNCH * this.zoomMultiplier : usual;
          this.swingHeight ??= want;
          // Quick to rise up the far side, but slow to come back down from up there, so it sinks with him as he falls
          // into the next swing. The lag is a time, not a place in the swing: through a long swing the camera keeps up
          // with it, through a fast one it trails a little behind, which gives quick swings a livelier camera
          const rate = want > this.swingHeight ? SWING_CAM_RISE_RATE : SWING_CAM_SINK_RATE;
          this.swingHeight += (want - this.swingHeight) * (1 - Math.exp(-dt * rate));
          height += this.swingHeight - usual;
          // Up there it also looks further down, at him and the street ahead (eased the same way)
          const lookWant = mode === 'swing' ? (entity.swingRise ?? 0) : 0;
          this.swingLookDown ??= lookWant;
          this.swingLookDown += (lookWant - this.swingLookDown) * (1 - Math.exp(-dt * (lookWant > this.swingLookDown ? SWING_CAM_RISE_RATE : SWING_CAM_SINK_RATE)));
        }
        // Spider-Man on a wall: the camera drops below him (and comes in a little) to look steeply up the wall at the
        // sky as he climbs, and rises above him to look down it at the street as he crawls down
        // ...and likewise slides the other way along the wall to look ahead as he crawls sideways
        // (climbing a wall it goes as far below him as it goes above him crawling down: the usual height above his
        // middle, a metre up, turned round to below it)
        const tilt = entity.cameraPitch || 0;
        const side = entity.cameraSide || 0;
        const lean = Math.min(1, Math.hypot(tilt, side));
        const climbing = entity.type === 'spider' ? Math.max(0, Math.min(1, tilt / 0.8)) * (entity.cameraFar || 0) : 0;
        if (climbing > 0) height += WALL_CAM_BELOW * climbing * (2 - 2 * height);
        const horizDist = (Math.cos(orbitPitch) * dist + speedLag) * (1 - 0.35 * lean);
        desiredPos.set(
          entity.position.x - Math.sin(totalYaw) * horizDist,
          Math.max(0.65, entity.position.y + height - tilt * dist * 1.25),
          entity.position.z - Math.cos(totalYaw) * horizDist
        );

        const lookUpBias = entity.type === 'helicopter' ? 0.2 : (entity.type === 'car' ? 0.52 : entity.type === 'spider' ? 0.75 : 1.55);
        // Spider-Man: look past him along the camera's own direction, so orbiting the view turns around him and
        // keeps him centred (the vehicles look ahead along their heading)
        const lookYaw = entity.type === 'spider' ? totalYaw : entity.heading;
        const lookAhead = 5.2 * (1 - 0.85 * lean);
        desiredLook.set(
          entity.position.x + Math.sin(lookYaw) * lookAhead,
          entity.position.y + entity.cameraTargetOffset.y + lookUpBias + tilt * 9,
          entity.position.z + Math.cos(lookYaw) * lookAhead
        );
        if (side) this.alongWall(entity, totalYaw, side, dist, height, desiredPos, desiredLook);
        if (this.activePresetId === 'swing') {
          if (entity.type === 'spider') {
            const upWant = (entity.swingCam ?? 'off') === 'swing' ? (entity.swingLookUp ?? 0) : 0;
            // (tilting up with him eases in at 3/s; letting go, it comes back down as slowly as the camera rises)
            this.swingLookUp ??= upWant;
            this.swingLookUp += (upWant - this.swingLookUp) * (1 - Math.exp(-dt * (upWant > this.swingLookUp ? 3 : SWING_CAM_RISE_RATE)));
            desiredLook.y += (this.swingLookUp * SWING_CAM_LOOK_UP - (this.swingLookDown ?? 0) * SWING_CAM_LOOK_DOWN) * this.zoomMultiplier;
          }
          this.swingFraming(entity, dt, dist, desiredPos, desiredLook);
        }
        if (entity.type === 'spider' && entity.cameraFar > 0.01) this.wallFraming(entity, tilt, desiredPos, desiredLook);
        break;
      }

      case 'action': {
        const sideOffset = entity.type === 'car' ? 2.65 : (entity.type === 'helicopter' ? 4.2 : 0.95);
        const backDist = (entity.type === 'car' ? 3.6 : (entity.type === 'helicopter' ? 8.5 : 2.8)) + speedLag;
        const lowY = entity.type === 'helicopter' ? entity.position.y + 1.2 : entity.position.y + 0.92;

        desiredPos.set(
          entity.position.x - Math.sin(entity.heading) * backDist + Math.cos(entity.heading) * sideOffset,
          Math.max(0.55, lowY),
          entity.position.z - Math.cos(entity.heading) * backDist - Math.sin(entity.heading) * sideOffset
        );
        desiredLook.set(
          entity.position.x + Math.sin(entity.heading) * 3.2,
          entity.position.y + 1.05,
          entity.position.z + Math.cos(entity.heading) * 3.2
        );
        break;
      }

      case 'pov': {
        let fwdOffset = 0.35;
        let eyeY = 1.68;
        if (entity.type === 'car') {
          fwdOffset = 0.55;
          eyeY = 1.52;
        } else if (entity.type === 'cyclist') {
          fwdOffset = 0.35;
          eyeY = 1.55;
        } else if (entity.type === 'helicopter') {
          fwdOffset = 1.65;
          eyeY = 1.65;
        }

        desiredPos.set(
          entity.position.x + Math.sin(entity.heading) * fwdOffset,
          entity.position.y + eyeY,
          entity.position.z + Math.cos(entity.heading) * fwdOffset
        );
        desiredLook.set(
          entity.position.x + Math.sin(totalYaw) * 40.0,
          entity.position.y + eyeY + Math.sin(-this.orbitPitchOffset) * 18.0 + 1.5,
          entity.position.z + Math.cos(totalYaw) * 40.0
        );
        break;
      }

      case 'centralPark': {
        // Inside Central Park South looking across The Pond, Gapstow Bridge, The Mall, Sheep Meadow & UWS/UES Skylines
        const sway = Math.sin(elapsed * 0.22) * 3.5;
        desiredPos.set(-70.0 + sway, 14.0, -1425.0);
        desiredLook.set(-250.0, 6.5, -1690.0);
        break;
      }

      case 'fifthAve': {
        // 5th Avenue & 42nd St looking South down the 5th Ave canyon toward the Empire State Building
        const sway = Math.sin(elapsed * 0.25) * 1.8;
        desiredPos.set(0.0 + sway, 6.5, -20.0);
        desiredLook.set(-60.0, 150.0, 686.0);
        break;
      }

      case 'timesSquare': {
        // Times Square & Broadway looking across Duffy Square red steps and One Times Square billboards
        const sway = Math.sin(elapsed * 0.3) * 3.0;
        desiredPos.set(-603.0 + sway, 5.5, -290.0);
        desiredLook.set(-566.0, 40.0, -40.0);
        break;
      }

      case 'chryslerGCT': {
        // Park Ave & 42nd St intersection looking straight at Grand Central, MetLife, and Chrysler Building Crown
        const sway = Math.cos(elapsed * 0.22) * 2.5;
        desiredPos.set(300.0 + sway, 9.5, 95.0);
        desiredLook.set(470.0, 120.0, -50.0);
        break;
      }

      case 'observatory': {
        // Empire State Building 86th Floor Deck looking North-East across Midtown skyline
        const pan = Math.sin(elapsed * 0.18) * 80.0;
        desiredPos.set(-58.0, 322.0, 660.0);
        desiredLook.set(420.0 + pan, 150.0, -200.0);
        break;
      }

      case 'bryantPark': {
        // Inside Bryant Park Great Lawn looking East toward NYPL portico, One Vanderbilt & Chrysler Building
        const sway = Math.sin(elapsed * 0.25) * 1.5;
        const lawn = bryantParkLawn || { minX: -260, maxX: -150, minZ: 40, maxZ: 120, top: 1.3 };
        const lz = (lawn.minZ + lawn.maxZ) * 0.5;
        desiredPos.set(lawn.minX + 18.0, lawn.top + 1.7, lz + sway);
        desiredLook.set(lawn.maxX + 260.0, 70.0, lz - 60.0);
        break;
      }

      case 'waterfront': {
        // Over the shimmering East River looking across the FDR Drive, Queensboro Bridge & Midtown Skyline
        const drift = Math.sin(elapsed * 0.15) * 40.0;
        desiredPos.set(1640.0, 60.0, 60.0 + drift);
        desiredLook.set(150.0, 150.0, -150.0);
        break;
      }

      case 'drone': {
        const angle = elapsed * 0.07 + 0.65;
        const radius = 720.0 + Math.sin(elapsed * 0.23) * 140.0;
        const alt = 330.0 + Math.cos(elapsed * 0.19) * 90.0;
        desiredPos.set(
          Math.cos(angle) * radius + 60.0,
          alt,
          Math.sin(angle) * radius + 250.0
        );
        desiredLook.set(60.0, 160.0, 250.0);
        break;
      }
    }

    const arriving = !this.initialized;
    if (!this.initialized || this.activePresetId === 'pov') {
      this.currentPos.copy(desiredPos);
      this.currentLookAt.copy(desiredLook);
      this.initialized = true;
      this.followEntity = null; // the follow cameras re-anchor from here
    } else if (this.activePresetId === 'chase' || this.activePresetId === 'action' || this.activePresetId === 'swing') {
      // Smoothed in the followed entity's frame rather than in world space. A world-space follower trails a moving
      // target by a distance that depends on the frame time (about speed x dt), so with uneven frame times the camera
      // surged back and forth behind an accelerating or fast car. Relative to the entity a steady drive keeps the
      // camera steady, while turns, orbit drags, zoom & the speed pull-back are still eased. The entity's height is
      // eased in world space (curbs, park lawns, jumps, the helicopter climbing).
      if (this.followEntity !== entity) {
        // preset or mode switch: start from where the camera is and glide over to the new framing
        this.followEntity = entity;
        this.followBaseY = entity.position.y;
        this.followOffset.subVectors(this.currentPos, entity.position);
        this.followLookOffset.subVectors(this.currentLookAt, entity.position);
        this.followSpeed.set(0, 0, 0);
        this.followLookSpeed.set(0, 0, 0);
        this.shock = this.shockSpeed = this.followLead = 0;
        this.followedX = entity.position.x; this.followedZ = entity.position.z; // (where he was last, and how fast he was going)
        this.followedVx = entity.velocity?.x ?? 0; this.followedVz = entity.velocity?.z ?? 0;
      }
      // (hauled up over a parapet or round a corner of a wall in an instant, Spider-Man leaves the camera where it was,
      // to ease after him: see ent.cameraJolt)
      const jolt = spider ? entity.cameraJolt : null;
      if (jolt && jolt.lengthSq() > 0) {
        if (jolt.length() < CAMERA_JOLT_MAX) {
          this.followOffset.x -= jolt.x; this.followOffset.z -= jolt.z;
          this.followLookOffset.x -= jolt.x; this.followLookOffset.z -= jolt.z;
        }
      }
      // ...and stopped or turned aside in an instant (into a wall, onto the street, taken up by a web), the camera carries
      // on a little as it was going, and is brought round after him
      if (spider && dt > 0) {
        const vx = (entity.position.x - this.followedX - (jolt?.x ?? 0)) / dt, vz = (entity.position.z - this.followedZ - (jolt?.z ?? 0)) / dt;
        const kickX = vx - this.followedVx, kickZ = vz - this.followedVz, kick = Math.hypot(kickX, kickZ);
        if (kick > CAMERA_KICK_MIN && kick < CAMERA_KICK_MAX) {
          for (const speed of [this.followSpeed, this.followLookSpeed]) {
            speed.x -= kickX;
            speed.z -= kickZ;
          }
        }
        this.followedX = entity.position.x; this.followedZ = entity.position.z;
        this.followedVx = vx; this.followedVz = vz;
        jolt?.set(0, 0, 0);
      }
      // The swing cam eases more softly: it floats with the swing rather than locking on
      // (but locks on, see above)
      const soft = spider ? entity.cameraSoft || 0 : 0; // (and on a wall and just off it, gentler too)
      const rate = this.activePresetId === 'swing' && !(entity.cameraLock > 0) ? 4.5 : 7 - 2 * soft;
      const k = 1 - Math.exp(-dt * rate);
      // Spider-Man drops and climbs far faster than any vehicle (a dive tops 60 m/s): his height is followed
      // tightly, or he'd fall out of the bottom of the frame
      const riseRate = 16 - 9 * soft;
      const ky = entity.type === 'spider' ? 1 - Math.exp(-dt * riseRate) : k;
      // (on the swing cam, led by most of his climb or drop: a plain ease trails him by a metre or more, which
      // left it under him all the way up every swing)
      const lead = this.activePresetId === 'swing' && entity.type === 'spider' ? (entity.velocity?.y ?? 0) * 0.8 / riseRate : 0;
      this.followLead += (lead - this.followLead) * (1 - Math.exp(-dt * 14)); // (landing, he stops dead: the view doesn't)
      // (jumping, not before he's seen to leave the ground: see jumpLag in spiderman.js)
      this.followBaseY += (entity.position.y - (spider ? entity.pushBelow ?? 0 : 0) + this.followLead - this.followBaseY) * ky;
      desiredPos.sub(entity.position);
      desiredLook.sub(entity.position);
      if (spider) {
        springTo(this.followOffset, this.followSpeed, desiredPos, rate, dt);
        springTo(this.followLookOffset, this.followLookSpeed, desiredLook, rate, dt);
      } else {
        this.followOffset.lerp(desiredPos, k);
        this.followLookOffset.lerp(desiredLook, k);
      }
      this.currentPos.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followOffset);
      this.currentLookAt.set(entity.position.x, this.followBaseY, entity.position.z).add(this.followLookOffset);
      // (Spider-Man coming down hard, or caught by his web: the view gives with the blow, and comes back)
      if (spider) {
        this.shockSpeed = this.shockSpeed - (entity.impact || 0) * CAMERA_SHOCK;
        entity.impact = 0;
        for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 60) {
          const h = Math.min(left, 1 / 60);
          this.shockSpeed += (-this.shock * 196 - this.shockSpeed * 17) * h;
          this.shock = this.shock + this.shockSpeed * h;
        }
        this.currentPos.y += this.shock;
        this.currentLookAt.y += this.shock * 0.8;
      }
      this.currentPos.y = Math.max(0.55, this.currentPos.y);
    } else {
      this.followEntity = null;
      const k = 1 - Math.exp(-dt * 8.5);
      this.currentPos.lerp(desiredPos, k);
      this.currentLookAt.lerp(desiredLook, k);
    }

    this.keepToStreet(entity, dt, arriving);

    this.camera.position.copy(this.currentPos);
    // The swing cam rolls a little with the swing; every other view stays level
    if (this.activePresetId === 'swing' && this.swingRoll) {
      this.camera.up.copy(this.swingRoll);
      this._rolled = true;
    } else if (this._rolled) {
      this.camera.up.set(0, 1, 0);
      this._rolled = false;
    }
    this.camera.lookAt(this.currentLookAt);
  }

  /**
   * Spider-Man on a wall, looking up it or down it: aims the view so that he's WALL_CAM_FRAMING from its middle
   * (below it climbing, above it crawling down), wherever the camera has ended up: held up off the street near the
   * foot of the wall, it looks up at him less steeply instead of past him at the sky. Crawling sideways (no tilt) the
   * view is as it was set
   */
  wallFraming(entity, tilt, desiredPos, desiredLook) {
    const share = Math.min(1, Math.abs(tilt) / 0.8) * Math.min(1, entity.cameraFar);
    if (share <= 0) return;
    const p = entity.position;
    const toHim = Math.atan2(p.y + 1 - desiredPos.y, Math.hypot(p.x - desiredPos.x, p.z - desiredPos.z));
    const look = Math.max(-1.4, Math.min(1.4, toHim + Math.sign(tilt) * WALL_CAM_FRAMING));
    const across = Math.hypot(desiredLook.x - desiredPos.x, desiredLook.z - desiredPos.z);
    desiredLook.y += (desiredPos.y + Math.tan(look) * across - desiredLook.y) * share;
  }

  /**
   * Spider-Man crawling sideways along a wall (`side`: 0.8 to his left, -0.8 to his right, less on a slant): takes the view
   * from square on to the wall round to looking along it the way he's going, with him to one side of the frame and the
   * street running away on the other. Only as far round as there's room for it behind him (entity.cameraRoom)
   */
  alongWall(entity, yaw, side, dist, height, desiredPos, desiredLook) {
    const p = entity.position, way = Math.sign(side), share = Math.min((Math.abs(side) / 0.8) ** 2, entity.cameraRoom ?? 1, 1);
    const half = Math.atan(Math.tan(this.camera.fov * Math.PI / 360) * this.camera.aspect);
    // (into the wall from straight along it: the view, and him from the camera)
    const look = half * WALL_CAM_STREET, him = look + half * WALL_CAM_ASIDE;
    const inX = Math.sin(yaw), inZ = Math.cos(yaw), onX = inZ * way, onZ = -inX * way;
    const far = dist * WALL_CAM_BACK;
    const down = Math.atan2(height - 1, far) - WALL_CAM_OVER, ahead = 20;
    const at = this._along ??= new THREE.Vector3();
    at.set(
      p.x - onX * Math.cos(him) * far - inX * Math.sin(him) * far,
      Math.max(0.65, p.y + height),
      p.z - onZ * Math.cos(him) * far - inZ * Math.sin(him) * far
    );
    desiredPos.lerp(at, share);
    at.x += (onX * Math.cos(look) + inX * Math.sin(look)) * ahead;
    at.y -= Math.tan(down) * ahead;
    at.z += (onZ * Math.cos(look) + inZ * Math.sin(look)) * ahead;
    desiredLook.lerp(at, share);
  }

  /**
   * Swing cam, as he swings, flies or runs along a wall down a street: the further over to one side he is, the further it goes round
   * him, out over the roadway and turned towards his side, as if the view had been dragged a little that way. Straight behind him it
   * went along the facade, and into it. Running along a wall that has no street in front of it, it goes as far round, out from
   * the wall. The whole view turns about him, so he stays where he was in it. Not in a view that's
   * turned across the street (going round a corner, or dragged), nor a locked one, which stays as it was put
   */
  keepToStreet(entity, dt, arriving) {
    const pos = this.currentPos, look = this.currentLookAt, p = entity.position;
    const aimX = look.x - pos.x, aimZ = look.z - pos.z, aim = Math.hypot(aimX, aimZ);
    const backX = pos.x - p.x, backZ = pos.z - p.z, far = Math.hypot(backX, backZ);
    const swings = this.activePresetId === 'swing' && entity.type === 'spider';
    const streets = this.controllerManager;
    let want = 0;
    if (!swings) this.street = null;
    if (swings && streets.streetAlong && aim > 0.01 && far > 0.01) {
      const reach = (road) => road.w / 2 + STREET_CAM_REACH;
      const over = (road) => {
        const found = streets.streetAlong(p.x, p.z, aimX, aimZ, road ? reach(road) : 30, road);
        return found && Math.hypot(found.x - p.x, found.z - p.z) < reach(found.road) ? found : null;
      };
      const on = (this.street && over(this.street)) || over(null);
      this.street = on?.road ?? null;
      const keeps = on && !this.viewLocked && ((entity.swingCam ?? 'off') !== 'off' || entity.state === 'wallrun');
      // (measured from where the camera is, not from him: a street that bends is somewhere else back there)
      const line = keeps && streets.streetAlong(pos.x, pos.z, on.dx, on.dz, 60, on.road);
      if (line) {
        // (down the street the way it's looking, and to the side of that)
        const way = Math.sign(aimX * line.dx + aimZ * line.dz), onX = line.dx * way, onZ = line.dz * way;
        const along = (aimX * onX + aimZ * onZ) / aim, level = Math.max(0, Math.min(1, (along - 0.86) / 0.1));
        const off = (pos.x - line.x) * onZ - (pos.z - line.z) * onX, past = Math.abs(off) - line.road.w / 2 * STREET_CAM_MIDDLE;
        if (past > 0) {
          const over = past - STREET_CAM_EASE * (1 - Math.exp(-past / STREET_CAM_EASE));
          const aside = (backX * onZ - backZ * onX) / far, to = Math.max(-1, Math.min(1, aside - Math.sign(off) * over / far));
          const turn = Math.asin(aside) - Math.asin(to);
          const [narrow, most] = STREET_CAM_NARROW, [wide, least] = STREET_CAM_WIDE;
          const share = most + (least - most) * Math.max(0, Math.min(1, (line.road.w - narrow) / (wide - narrow)));
          want = STREET_CAM_TURN * Math.tanh(turn / STREET_CAM_TURN) * share * level * level * (3 - 2 * level);
        }
      }
    }
    // (the street may be round the other side of the building: then it's no guide, and would take the view into the wall)
    const wall = swings && !this.viewLocked && entity.state === 'wallrun' && aim > 0.01 && far > 0.01 ? entity.wall : null;
    if (wall && (wall.nx || wall.nz)) {
      // (along the wall the way it's looking, and which side of that is out from it. Up or down the wall, it looks at the wall: nothing to do)
      const way = Math.sign(aimZ * wall.nx - aimX * wall.nz) || 1, onX = -wall.nz * way, onZ = wall.nx * way;
      const out = Math.sign(wall.nx * onZ - wall.nz * onX);
      const along = (aimX * onX + aimZ * onZ) / aim;
      if (along > 0.86 && (!this.street || want * out > 0)) {
        const level = Math.min(1, (along - 0.86) / 0.1);
        // (less what it's out from the wall already)
        const already = Math.asin(Math.max(-1, Math.min(1, (backX * wall.nx + backZ * wall.nz) / far)));
        want = -out * Math.max(0, Math.min(STREET_CAM_WALL, STREET_CAM_WALL - already)) * level * level * (3 - 2 * level);
      }
    }
    if (arriving || !swings) {
      this.streetPan.x = want;
      this.streetPanSpeed.x = 0;
    } else {
      springTo(this.streetPan, this.streetPanSpeed, { x: want, y: 0, z: 0 }, STREET_CAM_RATE, dt);
    }
    const turn = this.streetTurn = this.streetPan.x;
    if (Math.abs(turn) < 1e-5) return;
    const sin = Math.sin(turn), cos = Math.cos(turn), lookX = look.x - p.x, lookZ = look.z - p.z;
    pos.x = p.x + backX * cos + backZ * sin;
    pos.z = p.z + backZ * cos - backX * sin;
    look.x = p.x + lookX * cos + lookZ * sin;
    look.z = p.z + lookZ * cos - lookX * sin;
  }

  /**
   * Swing cam: the chase framing, moved along with the swing. The camera rides part of the way round the arc with
   * him (his up along the web, `entity.swingUp`), looks along where he's flying (down the drop, up the rise, down a
   * dive) and rolls gently with the swing. Everything is smoothed, so it moves with the pendulum without jolting.
   */
  swingFraming(entity, dt, dist, desiredPos, desiredLook) {
    const k = 1 - Math.exp(-dt * 3);
    this._swingUp ??= new THREE.Vector3(0, 1, 0);
    this._flight ??= new THREE.Vector3(0, 0, 0);
    this.swingRoll ??= new THREE.Vector3(0, 1, 0);
    if (entity.swingUp) this._swingUp.lerp(entity.swingUp, k).normalize();
    const v = entity.velocity;
    const speed = v ? v.length() : 0;
    // Flight direction's climb or drop (-1 .. 1), only once he's really moving
    const climb = speed > 4 ? Math.max(-1, Math.min(1, v.y / speed)) : 0;
    this._flight.y += (climb - this._flight.y) * k;
    // Ride the arc: offset along how far his up leans from vertical (only a little of it downwards: how high the
    // camera is through the swing is set by swingRise, see swingHeight)
    desiredPos.x += (this._swingUp.x) * dist * 0.45;
    desiredPos.y += (this._swingUp.y - 1) * dist * 0.13;
    desiredPos.z += (this._swingUp.z) * dist * 0.45;
    // (never down in the street)
    desiredPos.y = Math.max(0.65, entity.position.y - (entity.altitude ?? 1e3) + 1, desiredPos.y);
    // Look where he's going
    desiredLook.y += this._flight.y * 6;
    // A gentle roll: a quarter of the way from level towards his lean
    this.swingRoll.set(0, 1, 0).lerp(this._swingUp, 0.25).normalize();
  }
}

export { CAMERA_PRESETS, CameraSystem };
