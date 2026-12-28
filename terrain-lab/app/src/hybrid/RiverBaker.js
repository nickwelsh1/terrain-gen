// Draws the River Network base height into a float texture, once per (seed, size), and
// lets loose rock slide on it. The main shader then only reads the texture.
// Textures belong to one WebGL context, so each renderer owns a baker.
import * as THREE from 'three';
import { buildRivers, MARGIN } from './rivers.js';

export const RIVER_NOISE_TYPE = 6;
const SIZE = 512;
const SLIDE_PASSES = 160;
const CACHE_LIMIT = 24;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// r = height (0..1), g = -1 in valley bottoms to +1 on crests.
const BAKE = /* glsl */ `
precision highp float;
uniform sampler2D uSegments;   // 2 texels per piece: (a.xy, b.xy), (a.z, b.z, level, 0)
uniform int uCount, uTrunks;
uniform vec4 uRect;            // origin.xy, size.xy in cell units
uniform vec2 uRange;           // lowest river, height span
varying vec2 vUv;

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)),
    dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}

void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  p += 0.04 * (vec2(vnoise(p * 3.0 + 3.0), vnoise(p * 3.0 + 41.0)) - 0.5) * 2.0;   // fixed, small river bend
  const float ROUND = 0.342, FLOOR = 0.08, BRANCH = 0.655;
  float low = 1e3, sum = 0.0, riverSum = 0.0, h = 0.0, cut = 0.0;
  bool merged = false;
  for (int i = 0; i < uCount; i++) {
    vec4 ab = texelFetch(uSegments, ivec2(0, i), 0);
    vec4 z = texelFetch(uSegments, ivec2(1, i), 0);
    vec2 d2 = ab.zw - ab.xy;
    float t = clamp(dot(p - ab.xy, d2) / max(dot(d2, d2), 1e-6), 0.0, 1.0);
    float river = mix(z.x, z.y, t);
    float d = distance(p, ab.xy + d2 * t);
    float level = z.z;
    float floorWidth = FLOOR / (1.0 + 2.0 * level);
    float wall = BRANCH * (sqrt(d * d + floorWidth * floorWidth) - floorWidth);
    if (i < uTrunks) {   // soft minimum, the same whatever order the pieces come in
      float v = river + wall;
      float weight = exp(-(v - uRange.x) / ROUND * 4.0);
      low = min(low, v);
      sum += weight;
      riverSum += weight * river;
      continue;
    }
    if (!merged) { h = max(uRange.x - ROUND / 4.0 * log(max(sum, 1e-30)), low - ROUND); merged = true; }
    cut = max(cut, (h - river - wall) * (1.0 - smoothstep(0.12, 0.3, d)));
  }
  if (!merged) h = max(uRange.x - ROUND / 4.0 * log(max(sum, 1e-30)), low - ROUND);
  h -= cut;
  float above = h - riverSum / max(sum, 1e-30);
  float height = clamp(0.3 + (h - uRange.x) * 0.55 / uRange.y, 0.0, 1.0);   // room below for gullies
  gl_FragColor = vec4(height, clamp(above / 0.2 - 1.0, -1.0, 1.0), 0.0, 1.0);
}
`;

// Thermal erosion: where the drop to a neighbour exceeds the talus step, move material down.
// Equal and opposite for each pair of texels, so nothing is created or lost inside the texture.
const SLIDE = /* glsl */ `
precision highp float;
uniform sampler2D uHeight;
uniform float uStep;        // largest stable drop between neighbouring texels
varying vec2 vUv;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 here = texelFetch(uHeight, at, 0);
  float change = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 n = at + ivec2(k == 0 ? 1 : (k == 1 ? -1 : 0), k == 2 ? 1 : (k == 3 ? -1 : 0));
    if (n.x < 0 || n.y < 0 || n.x >= ${SIZE} || n.y >= ${SIZE}) continue;
    float drop = here.r - texelFetch(uHeight, n, 0).r;
    change -= 0.2 * sign(drop) * max(abs(drop) - uStep, 0.0);
  }
  gl_FragColor = vec4(here.r + change, here.gba);
}
`;

export class RiverBaker {
  constructor(renderer) {
    this.renderer = renderer;
    this.cache = new Map();
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene.add(this.quad);
    const material = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false,
    });
    this.bake = material(BAKE, {
      uSegments: { value: null }, uCount: { value: 0 }, uTrunks: { value: 0 },
      uRect: { value: new THREE.Vector4() }, uRange: { value: new THREE.Vector2() },
    });
    this.slide = material(SLIDE, { uHeight: { value: null }, uStep: { value: 1 } });
    this.floats = renderer.extensions.has('OES_texture_float_linear');
    this.scratch = this._target();
  }

  _target() {
    return new THREE.WebGLRenderTarget(SIZE, SIZE, {
      type: this.floats ? THREE.FloatType : THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
  }

  _draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  _build(seed, frequency, scree) {
    const rivers = buildRivers(seed, frequency);
    const count = rivers.segments.length;
    const data = new Float32Array(count * 8);
    rivers.segments.forEach(({ a, b, level }, i) => {
      data.set([a.x, a.y, b.x, b.y, a.z, b.z, level, 0], i * 8);
    });
    const segments = new THREE.DataTexture(data, 2, count, THREE.RGBAFormat, THREE.FloatType);
    segments.needsUpdate = true;

    const extent = frequency + 2 * MARGIN;
    const span = rivers.zMax - rivers.zMin + 0.5;
    const u = this.bake.uniforms;
    u.uSegments.value = segments;
    u.uCount.value = count;
    u.uTrunks.value = rivers.trunkCount;
    u.uRect.value.set(-MARGIN, -MARGIN, extent, extent);
    u.uRange.value.set(rivers.zMin, span);

    const previous = this.renderer.getRenderTarget();
    let from = this._target();
    this._draw(this.bake, from);
    if (scree > 0.001) {
      // scree 0..1 lowers the steepest stable slope, in height per cell.
      this.slide.uniforms.uStep.value = (0.6 - 0.48 * scree) * (0.55 / span) * (extent / SIZE);
      let to = this.scratch;
      for (let i = 0; i < SLIDE_PASSES; i++) {
        this.slide.uniforms.uHeight.value = from.texture;
        this._draw(this.slide, to);
        [from, to] = [to, from];
      }
      this.scratch = to;
    }
    this.renderer.setRenderTarget(previous);
    segments.dispose();
    return { target: from, rect: [-MARGIN, -MARGIN, 1 / extent, 1 / extent] };
  }

  /** Call before rendering with these genes. Sets uRiverTex / uRiverRect on `uniforms`. */
  prepare(genes, uniforms) {
    if (Math.round(genes.noiseType) !== RIVER_NOISE_TYPE) return;
    const key = `${genes.seed}|${genes.frequency}|${genes.scree}`;
    let entry = this.cache.get(key);
    if (!entry) {
      entry = this._build(genes.seed, genes.frequency, genes.scree);
      if (this.cache.size >= CACHE_LIMIT) {
        const [oldKey, old] = this.cache.entries().next().value;
        old.target.dispose();
        this.cache.delete(oldKey);
      }
    } else {
      this.cache.delete(key);   // most recently used goes last
    }
    this.cache.set(key, entry);
    uniforms.uRiverTex.value = entry.target.texture;
    uniforms.uRiverRect.value = entry.rect;
  }

  dispose() {
    for (const { target } of this.cache.values()) target.dispose();
    this.cache.clear();
    this.scratch.dispose();
    this.bake.dispose();
    this.slide.dispose();
    this.quad.geometry.dispose();
  }
}
