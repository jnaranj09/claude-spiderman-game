import {
  HalfFloatType, LinearFilter, Node, NodeMaterial, NodeUpdateType, QuadMesh, RenderTarget, RendererUtils, RGBAFormat, RGBFormat,
  UnsignedInt101111Type, Vector2
} from 'three/webgpu';
import { Fn, Loop, dot, exp, float, luminance, passTexture, smoothstep, texture, textureSize, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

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

// The average of four samples, `spread` pixels of it out from the middle
const four = (picture, spread) => {
  const step = vec2(spread).div(vec2(textureSize(picture)));
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]]
    .map(([x, y]) => picture.sample(uv().add(step.mul(vec2(x, y)))).rgb)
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
    this.haloStep = uniform(new Vector2()); // a pixel of the halos (whose own picture can't be asked as it's drawn)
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
    [4, 8, 16, 32, 4].forEach((n, i) => {
      this.targets[i].setSize(Math.max(1, Math.floor(width / n)), Math.max(1, Math.floor(height / n)));
    });
    this.haloStep.value.set(1 / this.targets[3].width, 1 / this.targets[3].height);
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

    const bright = Fn(() => {
      const step = vec2(1).div(vec2(textureSize(this.picture))); // of 4 x 4 pixels, two by two
      const sum = vec3(0).toVar();
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const color = this.expose(this.picture.sample(uv().add(step.mul(vec2(x, y)))).rgb).toVar();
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
        const weight = HALOS.map(([width, w], i) => exp(away.mul(-0.5 / width ** 2)).mul(w / total[i])).reduce((a, b) => a.add(b));
        sum.addAssign(sixteenth.sample(uv().add(at.mul(this.haloStep))).rgb.mul(weight));
      });
      return vec4(sum, 1);
    })();

    const sum = Fn(() => {
      const color = four(halos, 0.5);
      return vec4([quarter, eighth, sixteenth].reduce((c, size, i) => c.add(four(size, 0.5).mul(WEIGHTS[i])), color).mul(this.strength), 1);
    })();

    [bright, vec4(four(quarter, 1), 1), vec4(four(eighth, 1), 1), wide, sum].forEach((node, i) => {
      this.materials[i].fragmentNode = node;
      this.materials[i].needsUpdate = true;
    });
    return this.output;
  }

  // The bright parts of the last picture drawn, blurred a little: what a wet street mirrors (tsl-materials.js)
  get lights() {
    return this.targets[1].texture;
  }

  dispose() {
    super.dispose();
    for (const target of this.targets) target.dispose();
    for (const material of this.materials) material.dispose();
  }
}

export { GlowNode };
