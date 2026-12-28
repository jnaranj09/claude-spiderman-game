import {
  HalfFloatType, LinearFilter, Node, NodeMaterial, NodeUpdateType, QuadMesh, RenderTarget, RendererUtils, RGBAFormat, RGBFormat,
  UnsignedInt101111Type, Vector2
} from 'three/webgpu';
import { Fn, Loop, dot, exp, float, luminance, passTexture, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

// js/glow.js
// The glow round bright lights, for phones: the look of three.js's bloom at half resolution, which takes twelve passes
// over some 330,000 pixels, in five over 45,000. The picture's bright parts are shrunk to a quarter, an eighth and a
// sixteenth, the widest halos blurred in one go from the last at a thirty-second, where a hundred metres of street are
// a few pixels, and the sizes added up. The weights are fitted to three.js's.

const WEIGHTS = [0.57, 0.19, 0.57]; // of the three sizes
const HALOS = [[1.2, 0.63], [3.0, 0.31], [6.8, 0.69]]; // [width, weight] in pixels of the smallest
const REACH = 12; // pixels of it either way

const _quad = new QuadMesh();
const _size = new Vector2();
let _rendererState;

// The average of four samples of a picture, `spread` of its pixels (each `pixel` big) out from the middle
const four = (picture, pixel, spread, at = uv()) => {
  const step = pixel.mul(spread);
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]]
    .map(([x, y]) => picture.sample(at.add(step.mul(vec2(x, y)))).rgb)
    .reduce((sum, sample) => sum.add(sample)).mul(0.25);
};

class GlowNode extends Node {
  static get type() {
    return 'GlowNode';
  }

  // `picture` is the scene's texture node, and `expose` turns one of its colours into what's compared with `threshold`.
  // `small` keeps the glow in four bytes a pixel, where the device can draw that
  constructor(picture, expose, { small = false } = {}) {
    super('vec4');
    this.picture = picture;
    this.expose = expose;
    this.strength = uniform(0.24);
    this.threshold = uniform(1.2);
    this.smoothWidth = uniform(0.3);
    // How big a pixel is in the scene's picture and in each of the first four below
    this.pixels = Array.from({ length: 5 }, () => uniform(new Vector2()));
    this.reach = uniform(new Vector2(1, 1)); // how far those four go, the scene's picture being 1
    const target = (name) => {
      const t = new RenderTarget(1, 1, {
        depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter,
        type: small ? UnsignedInt101111Type : HalfFloatType, format: small ? RGBFormat : RGBAFormat
      });
      t.texture.name = `Glow.${name}`;
      return t;
    };
    this.targets = ['quarter', 'eighth', 'sixteenth', 'halos', 'sum'].map(target);
    this.materials = this.targets.map(({ texture: { name } }) => Object.assign(new NodeMaterial(), { name }));
    this.output = passTexture(this, this.targets[4].texture);
    this.updateBeforeType = NodeUpdateType.FRAME;
  }

  setSize(width, height) {
    // Each size is exactly half the one before, and the first a pixel to 4 x 4: they reach a little past the scene's
    // picture where it isn't a multiple of 32. Rounded instead, the samples drift off the middle of the pixels, count
    // some rows twice and others not at all, and small lamps flicker as they move
    const across = Math.ceil(width / 32), down = Math.ceil(height / 32);
    [8, 4, 2, 1].forEach((n, i) => this.targets[i].setSize(across * n, down * n));
    this.targets[4].setSize(Math.max(1, Math.floor(width / 4)), Math.max(1, Math.floor(height / 4)));
    this.reach.value.set(across * 32 / width, down * 32 / height);
    this.pixels[0].value.set(1 / width, 1 / height);
    this.pixels.slice(1).forEach((pixel, i) => pixel.value.set(1 / this.targets[i].width, 1 / this.targets[i].height));
  }

  updateBefore({ renderer }) {
    _rendererState = RendererUtils.resetRendererState(renderer, _rendererState);
    const { width, height } = renderer.getDrawingBufferSize(_size);
    this.setSize(width, height);
    this.targets.forEach((target, i) => {
      renderer.setRenderTarget(target);
      _quad.material = this.materials[i];
      _quad.name = target.texture.name;
      _quad.render(renderer);
    });
    RendererUtils.restoreRendererState(renderer, _rendererState);
  }

  setup() {
    const [quarter, eighth, sixteenth, halos] = this.targets.map((t) => texture(t.texture));
    const [scenePixel, quarterPixel, eighthPixel, sixteenthPixel, haloPixel] = this.pixels;

    const bright = Fn(() => { // of 4 x 4 pixels, two by two
      const sum = vec3(0).toVar();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const color = this.expose(this.picture.sample(uv().mul(this.reach).add(scenePixel.mul(vec2(x, y)))).rgb).toVar();
        sum.addAssign(color.mul(smoothstep(this.threshold, this.threshold.add(this.smoothWidth), luminance(color))));
      }
      return vec4(sum.mul(0.25), 1);
    })();

    const wide = Fn(() => {
      const sum = vec3(0).toVar();
      const total = HALOS.map(([width]) => {
        let line = 0;
        for (let i = -REACH; i <= REACH; i++) line += Math.exp(-0.5 * (i / width) ** 2);
        return line * line;
      });
      const range = { start: -REACH, end: REACH, type: 'int', condition: '<=' };
      Loop({ ...range, name: 'x' }, { ...range, name: 'y' }, ({ x, y }) => {
        const at = vec2(float(x), float(y));
        const away = dot(at, at);
        const weight = dot(exp(away.mul(vec3(...HALOS.map(([width]) => -0.5 / width ** 2)))), vec3(...HALOS.map(([, w], i) => w / total[i])));
        sum.addAssign(sixteenth.sample(uv().add(at.mul(haloPixel))).rgb.mul(weight));
      });
      return vec4(sum, 1);
    })();

    const sum = Fn(() => {
      const at = uv().div(this.reach).toVar();
      const color = four(halos, haloPixel, 0.5, at);
      const sizes = [[quarter, quarterPixel], [eighth, eighthPixel], [sixteenth, sixteenthPixel]];
      return vec4(sizes.reduce((c, [size, pixel], i) => c.add(four(size, pixel, 0.5, at).mul(WEIGHTS[i])), color).mul(this.strength), 1);
    })();

    [bright, vec4(four(quarter, quarterPixel, 1), 1), vec4(four(eighth, eighthPixel, 1), 1), wide, sum].forEach((node, i) => {
      this.materials[i].fragmentNode = node;
      this.materials[i].needsUpdate = true;
    });
    return this.output;
  }

  dispose() {
    super.dispose();
    for (const target of this.targets) target.dispose();
    for (const material of this.materials) material.dispose();
  }
}

export { GlowNode };
