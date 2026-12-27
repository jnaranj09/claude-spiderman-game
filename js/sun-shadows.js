import * as THREE from 'three/webgpu';
import { Fn, If, float, mix, normalWorld, positionView, reference, renderGroup, shadowPositionWorld, smoothstep, uniform, vec4 } from 'three/tsl';
import { SunLightShadow } from 'three/addons/lights/SunLightShadow.js';
import { SunLightNode } from 'three/addons/lights/SunLightNode.js';
import { SunShadowNode } from 'three/addons/lights/SunShadowNode.js';

// js/sun-shadows.js
// The sun's two shadow cascades (near and far), as three.js's SunLight has them but for what they cost. three.js keeps
// both in one picture and draws it afresh every frame in three passes (clear, near, far), each reading the whole of it
// back from memory and writing it out again, along with a colour picture of the same size that nothing looks at: a
// phone's graphics chip spends more on that than on the screen itself. Here:
// 1. Each cascade has a depth map of its own and no colour, cleared and drawn in a single pass.
// 2. The far cascade can be kept for a few frames (`farFrames`). It's drawn a little wider than the view needs, and
//    again as soon as the view leaves what was drawn, however soon that is: no turn is fast enough to see its edge.
// 3. The near cascade draws only as much of a mesh as its shadows need (`partial` meshes, the first `userData.nearShadow`
//    of their instances): traffic.js puts the cars and people near enough first, and buildings.js the rooftops' details.

const FAR = 1;
const FAR_MARGIN = 1.12; // how much wider the kept cascade is drawn than the view needs
const FAR_MAX_AGE = 100; // ms: at low frame rates it's redrawn after this long rather than after `farFrames`
const FAR_RISE = 60; // m the view may climb before it's redrawn (casters are taken in from ~300 m above the view)

// Drawing without a colour picture came with three.js r187; the editors run on r186
const COLOR_MAPS = Number.parseInt(THREE.REVISION, 10) >= 187 ? 0 : 1;

const _toLight = new THREE.Quaternion();
const _offset = new THREE.Vector3();
const _center = new THREE.Vector3();

// A ball of space the sun shines on, to tell what can cast a shadow into it: whatever comes across it seen from the sun,
// and isn't beyond it
class LitBall {
  constructor() {
    this.sun = new THREE.Vector3(0, 1, 0); // towards it
    this.across = new THREE.Vector3(1, 0, 0); // directions square to that: a level one, and one up from it
    this.up = new THREE.Vector3(0, 0, 1);
    this.center = new THREE.Vector3();
    this.radius = 0;
  }

  set(sun, center, radius) {
    this.sun.copy(sun).normalize();
    this.across.set(this.sun.z, 0, -this.sun.x);
    if (this.across.lengthSq() < 1e-6) this.across.set(1, 0, 0);
    this.up.crossVectors(this.sun, this.across.normalize());
    this.center.copy(center);
    this.radius = radius;
    return this;
  }

  // Around the camera, all it sees up to `depth` whichever way it turns, and as it goes `room` metres
  around(camera, sun, depth, room) {
    const e = camera.projectionMatrix.elements;
    return this.set(sun, camera.position, depth * Math.hypot(1, 1 / e[0], 1 / e[5]) + room);
  }

  // Whether all of `ball` is in this one, under the same sun
  holds(ball) {
    return this.sun.distanceToSquared(ball.sun) < 1e-8 && this.center.distanceTo(ball.center) + ball.radius <= this.radius;
  }

  // Whether something at a point can, reaching `rx`, `ry` & `rz` from it along the axes
  shadedBy(x, y, z, rx, ry = rx, rz = rx) {
    const { sun, across, up, center, radius } = this;
    x -= center.x;
    y -= center.y;
    z -= center.z;
    return Math.abs(x * across.x + z * across.z) < radius + rx * Math.abs(across.x) + rz * Math.abs(across.z) &&
      Math.abs(x * up.x + y * up.y + z * up.z) < radius + rx * Math.abs(up.x) + ry * Math.abs(up.y) + rz * Math.abs(up.z) &&
      x * sun.x + y * sun.y + z * sun.z > -radius - rx * Math.abs(sun.x) - ry * Math.abs(sun.y) - rz * Math.abs(sun.z);
  }

  // ...or within bounds `i` of `b` ([min x, max x, min y, max y, min z, max z]...)
  shadedByBounds(b, i = 0) {
    const o = i * 6;
    const rx = (b[o + 1] - b[o]) / 2, ry = (b[o + 3] - b[o + 2]) / 2, rz = (b[o + 5] - b[o + 4]) / 2;
    return this.shadedBy(b[o] + rx, b[o + 2] + ry, b[o + 4] + rz, rx, ry, rz);
  }
}

// Cuts instanced meshes down to what the near cascade needs of them. Returns what puts them back
function nearParts(meshes) {
  const cut = [];
  for (const mesh of meshes) {
    const near = mesh.userData.nearShadow; // (none until the shaders are compiled: all of it)
    if (near === undefined || !mesh.visible || near >= mesh.count) continue;
    cut.push([mesh, mesh.count]);
    if (near > 0) mesh.count = near;
    else mesh.visible = false;
  }
  return () => {
    for (const [mesh, count] of cut) {
      mesh.visible = true;
      mesh.count = count;
    }
  };
}

class CityShadow extends SunLightShadow {
  constructor() {
    super();
    this.farFrames = 1; // frames a drawn far cascade is good for: 1 draws it every frame
    this._frameExtents.set(1, 1); // (a map each, not one side by side)
    this._farMatrix = new THREE.Matrix4();
    this._drawn = null; // what the far map covers: { position, quaternion, radius, bottom }
    this._age = 0;
    this._drawnAt = 0;
    this.partial = []; // meshes the near cascade draws only a part of (nearParts)
    this.drawFar = true; // whether this frame draws the far cascade
  }

  // The next frame draws both cascades
  invalidate() {
    this._drawn = null;
  }

  // Whether the kept far map still covers the sphere the view needs (the fitted cascade camera `cam`)
  _covers(cam) {
    const d = this._drawn;
    if (!d || Math.abs(d.quaternion.dot(cam.quaternion)) < 0.9999999) return false;
    _offset.copy(cam.position).sub(d.position).applyQuaternion(_toLight.copy(cam.quaternion).invert());
    return Math.hypot(_offset.x, _offset.y) + cam.right <= d.radius && _offset.z < FAR_RISE &&
      _offset.z - cam.far >= -d.bottom;
  }

  updateMatrices(light, viewCamera) {
    if (viewCamera === undefined) return;
    super.updateMatrices(light, viewCamera);
    for (let i = 0; i < this._cameras.length; i++) {
      this._viewports[i].x -= i;
      this._updateMatrix(this._cameras[i], this._matrices[i], this._frustums[i], this._viewports[i]);
    }

    this.drawFar = true;
    if (!(this.farFrames > 1)) return;
    const cam = this._cameras[FAR];
    const now = performance.now();
    if (++this._age < this.farFrames && now - this._drawnAt < FAR_MAX_AGE && this._covers(cam)) {
      this._matrices[FAR].copy(this._farMatrix);
      this.drawFar = false;
      return;
    }

    // Widen it, on the grid of its own texels so its edges don't crawl from one drawing to the next
    const radius = cam.right * FAR_MARGIN;
    const viewport = this._viewports[FAR];
    const texelX = 2 * radius / (this.mapSize.x * viewport.z);
    const texelY = 2 * radius / (this.mapSize.y * viewport.w);
    _center.copy(cam.position).applyQuaternion(_toLight.copy(cam.quaternion).invert());
    _center.x = Math.round(_center.x / texelX) * texelX;
    _center.y = Math.round(_center.y / texelY) * texelY;
    cam.position.copy(_center.applyQuaternion(cam.quaternion));
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.far += radius - radius / FAR_MARGIN;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this._updateMatrix(cam, this._matrices[FAR], this._frustums[FAR], viewport);
    this._farMatrix.copy(this._matrices[FAR]);
    this._drawn = { position: cam.position.clone(), quaternion: cam.quaternion.clone(), radius, bottom: cam.far };
    this._age = 0;
    this._drawnAt = now;
  }
}

class CityShadowNode extends SunShadowNode {
  static get type() {
    return 'CityShadowNode';
  }

  setupRenderTarget(shadow, builder) {
    const { width, height } = shadow.mapSize;
    this.maps = Array.from({ length: shadow.getViewportCount() }, (_, i) => {
      const depthTexture = new THREE.DepthTexture(width, height);
      depthTexture.name = `SunShadowDepth${i}`;
      depthTexture.compareFunction = builder.renderer.reversedDepthBuffer ? THREE.GreaterEqualCompare : THREE.LessEqualCompare;
      const map = builder.createRenderTarget(width, height, { count: COLOR_MAPS });
      map.depthTexture = depthTexture;
      return map;
    });
    return { shadowMap: this.maps[0], depthTexture: this.maps[0].depthTexture };
  }

  setupShadow(builder) {
    const node = super.setupShadow(builder);
    // (three.js sets how the first map is read)
    const first = this.maps[0].depthTexture;
    for (const { depthTexture } of this.maps) {
      depthTexture.minFilter = first.minFilter;
      depthTexture.magFilter = first.magFilter;
    }
    return node;
  }

  // As SunShadowNode's, with each cascade read from its own map
  _setupCascades(builder, filterFn) {
    builder.observer.hasNode = true;
    const { shadow } = this;
    const shadowIntensity = reference('intensity', 'float', shadow).setGroup(renderGroup);
    const normalBias = reference('normalBias', 'float', shadow).setGroup(renderGroup);
    const shadowPosition = vec4(shadowPositionWorld.add(normalWorld.mul(normalBias)), 1).toVar();
    const viewDepth = positionView.z.negate().toVar();
    const shadowValue = float(1).toVar('shadowValue');
    for (let i = shadow.getViewportCount() - 1; i >= 0; i--) {
      const shadowMatrix = uniform('mat4').setGroup(renderGroup).onRenderUpdate(() => shadow.getMatrix(i));
      const cascade = uniform('vec4').setGroup(renderGroup).onRenderUpdate(() => shadow._cascadeData[i]);
      If(viewDepth.greaterThanEqual(cascade.x).and(viewDepth.lessThan(cascade.y)), () => {
        const cascadeShadow = this.setupShadowFilter(builder, {
          filterFn,
          depthTexture: this.maps[i].depthTexture,
          shadowCoord: this.setupShadowCoord(builder, shadowMatrix.mul(shadowPosition)),
          shadow: this._filterShadow,
          depthLayer: this.depthLayer
        });
        shadowValue.assign(mix(cascadeShadow, shadowValue, smoothstep(cascade.z, cascade.y, viewDepth)));
      });
    }
    return mix(1, shadowValue, shadowIntensity);
  }

  renderShadow(frame) {
    const { shadow, light } = this;
    const { renderer, scene, camera } = frame;
    shadow.updateMatrices(light, camera);

    const sceneName = scene.name;
    const { autoClear } = renderer;
    scene.name = `Shadow Map [ ${light.name || 'ID: ' + light.id} ]`;
    renderer.autoClear = true;
    this.maps.forEach((map, i) => {
      if (i === FAR && !shadow.drawFar) return;
      const viewport = shadow.getViewport(i);
      map.viewport.set(map.width * viewport.x, map.height * (1 - viewport.y - viewport.w), map.width * viewport.z, map.height * viewport.w);
      renderer.setRenderTarget(map);
      const restore = i === FAR ? null : nearParts(shadow.partial);
      renderer.render(scene, shadow.getCamera(i));
      restore?.();
    });
    renderer.autoClear = autoClear;
    scene.name = sceneName;
  }

  _reset() {
    super._reset();
    if (!this.maps) return;
    this.maps.slice(1).forEach((map) => map.dispose()); // (the first is the base class's own)
    this.maps = null;
    this.shadow.invalidate();
  }
}

class CitySunLightNode extends SunLightNode {
  static get type() {
    return 'CitySunLightNode';
  }

  setupShadowNode() {
    return new CityShadowNode(this.light);
  }
}

export { LitBall, CityShadow, CityShadowNode, CitySunLightNode };
