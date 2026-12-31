// Draws the River Network base height into a float texture, once per (seed, size), and
// lets loose rock slide on it. The main shader then only reads the texture.
// Textures belong to one WebGL context, so each renderer owns a baker.
import * as THREE from 'three';
import { erode } from './erode.js';
import { buildCanyons, buildRivers, MARGIN } from './rivers.js';

export const RIVER_NOISE_TYPE = 6;
const SIZE = 512;
const SLIDE_PASSES = 160;
const CANYON_SIZE = 1024;
const CANYON_MARGIN = 0.15;   // small, so the baked texels are close to one per pixel of the picture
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

// Canyon mode draws each channel piece as a box. The depth test keeps, for every pixel, the
// channel it is nearest to (counting faded gullies as further away).
const CHANNEL_VERT = /* glsl */ `
precision highp float;
attribute vec4 aEnds;          // a.xy, b.xy
attribute vec4 aData;          // bed at a, bed at b, lift at a, lift at b
attribute vec2 aFloor;          // floor half-width, gully size (0 = a river)
uniform vec4 uRect;
uniform float uPad;
varying vec2 vPos;
flat varying vec4 vEnds, vData;
flat varying vec2 vFloor;
void main() {
  vEnds = aEnds; vData = aData; vFloor = aFloor;
  vec2 lo = min(aEnds.xy, aEnds.zw) - uPad, hi = max(aEnds.xy, aEnds.zw) + uPad;
  vPos = mix(lo, hi, position.xy * 0.5 + 0.5);
  gl_Position = vec4((vPos - uRect.xy) / uRect.zw * 2.0 - 1.0, 0.0, 1.0);
}
`;

const CHANNEL_FRAG = /* glsl */ `
precision highp float;
uniform float uPad;
varying vec2 vPos;
flat varying vec4 vEnds, vData;
flat varying vec2 vFloor;
void main() {
  vec2 ab = vEnds.zw - vEnds.xy;
  float t = clamp(dot(vPos - vEnds.xy, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
  float d = distance(vPos, vEnds.xy + ab * t);
  if (d > uPad) discard;
  float away = max(d - vFloor.x, 0.0) + mix(vData.z, vData.w, t);
  // Where floors overlap (all away = 0) a river beats a gully, then the nearest centre line wins.
  gl_FragDepth = clamp((away + 0.01 * vFloor.y + 0.01 * d) / 2.5, 0.0, 1.0);
  gl_FragColor = vec4(away, mix(vData.x, vData.y, t), d, 1.0);
}
`;

// r = height: the channel bed, then talus, a ledged cliff, and the tableland on top.
// g = -1 on the floor to +1 on top, b = distance from the channel's centre line.
const CANYON = /* glsl */ `
precision highp float;
uniform sampler2D uChannels, uBroad;
uniform vec4 uRect, uBroadRect;
uniform vec2 uRange;
uniform float uWidth, uDepth, uTerraces, uSteps;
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
  vec3 c = texture2D(uChannels, vUv).rgb;
  // Side gullies taper in straight lines. Away from the floor, wander where the channels are
  // looked up and round the result, so their notches come out irregular.
  float loose = smoothstep(0.15 * uWidth, 0.6 * uWidth, c.r);
  vec2 wander = vec2(vnoise(p * 8.0 + 13.0) + 0.5 * vnoise(p * 21.0 + 5.0),
    vnoise(p * 8.0 + 71.0) + 0.5 * vnoise(p * 21.0 + 29.0)) - 0.75;
  vec2 look = vUv + 0.11 * loose * wander / uRect.zw;
  vec3 moved = texture2D(uChannels, look).rgb;
  float near = moved.r;
  for (int k = 0; k < 12; k++) {
    float a = float(k) * 2.399963, r = 0.07 * sqrt((float(k) + 0.5) / 12.0);
    near += min(texture2D(uChannels, look + r * vec2(cos(a), sin(a)) / uRect.zw).r, 2.0 * uWidth);
  }
  c.r = mix(c.r, near / 13.0, loose);
  // Neighbouring channels sit at different heights: blur the bed, more the further up the
  // wall, so that where two of them meet there is no sharp facet.
  float reach = uWidth * (0.12 + 0.9 * smoothstep(0.0, 1.0, c.r / uWidth));
  float sum = c.g, taps = 1.0;
  for (int k = 0; k < 40; k++) {
    float a = float(k) * 2.399963, r = reach * sqrt((float(k) + 0.5) / 40.0);
    vec2 n = texture2D(uChannels, vUv + r * vec2(cos(a), sin(a)) / uRect.zw).rg;
    if (n.r < 1.5) { sum += n.g; taps += 1.0; }
  }
  c.g = sum / taps;
  // ragged rims and small bumps, faded out on the river floor so the floor stays flat
  float rough = (vnoise(p * 9.0) - 0.5) + 0.5 * (vnoise(p * 23.0) - 0.5) + 0.25 * (vnoise(p * 57.0) - 0.5);
  float away = c.r + 0.3 * uWidth * rough * smoothstep(0.1 * uWidth, 0.7 * uWidth, c.r);
  float x = away / uWidth;
  float wall = 0.4 * pow(clamp(x / 0.72, 0.0, 1.0), 1.5) + 0.3 * smoothstep(0.72, 0.8, x)
    + 0.2 * smoothstep(0.9, 0.98, x) + 0.1 * smoothstep(0.98, 1.7, x);
  float bed = clamp(0.12 + (c.g - uRange.x) * 0.25 / uRange.y, 0.0, 0.42);
  // the smooth shape of the old base, blurred: its creases would show as sharp facets on top
  vec2 at = (p - uBroadRect.xy) * uBroadRect.zw;
  float broad = 0.0;
  for (int k = 0; k < 25; k++) broad += texture2D(uBroad, at + vec2(k % 5 - 2, k / 5 - 2) * 0.09 * uBroadRect.zw).r;
  broad /= 25.0;
  float top = 0.12 + uDepth + 0.35 * (broad - 0.3)
    + 0.012 * (vnoise(p * 6.0 + 7.0) - 0.5) + 0.004 * (vnoise(p * 31.0) - 0.5);
  float height = mix(bed, top, wall);
  // bumps and mounds at a few small sizes; they also give the gullies somewhere to start
  float land = smoothstep(0.02, 0.15, wall);
  // rougher in some places than others
  float rugged = 0.25 + 1.5 * smoothstep(0.25, 0.75, vnoise(p * 2.5 + 19.0));
  height += land * rugged * (0.006 * (vnoise(p * 14.0 + 11.0) - 0.5) + 0.0025 * (vnoise(p * 37.0) - 0.5)
    + 0.0008 * (vnoise(p * 90.0) - 0.5));
  // rock layers, steps of uneven height, cut here so that gullies can run down across them
  float t = height * uSteps + 0.5 * (vnoise(vec2(height * uSteps * 0.6, 3.7)) - 0.5) + 0.25 * (vnoise(p * 4.0) - 0.5);
  float stepped = floor(t) + smoothstep(0.25, 0.75, fract(t));
  height += (stepped - t) / uSteps * uTerraces * 0.6 * land;
  // river floor: low bars running along the flow, so lines follow the river and not across it
  float floorMask = 1.0 - smoothstep(0.0, 0.12, x);
  float bars = vnoise(vec2(c.b / uWidth * 22.0 + 1.5 * vnoise(p * 3.0), 0.5));
  height += floorMask * 0.004 * (bars - 0.5);
  gl_FragColor = vec4(height, clamp(wall * 2.0 - 1.0, -1.0, 1.0), c.b, 1.0);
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
    this.channel = new THREE.ShaderMaterial({
      vertexShader: CHANNEL_VERT, fragmentShader: CHANNEL_FRAG,
      uniforms: { uRect: { value: new THREE.Vector4() }, uPad: { value: 0.5 } },
    });
    this.canyon = material(CANYON, {
      uChannels: { value: null }, uBroad: { value: null }, uRect: { value: new THREE.Vector4() },
      uRange: { value: new THREE.Vector2() }, uWidth: { value: 0.3 }, uDepth: { value: 0.5 },
      uBroadRect: { value: new THREE.Vector4() }, uTerraces: { value: 0 }, uSteps: { value: 10 },
    });
    this.floats = renderer.extensions.has('OES_texture_float_linear');
    this.scratch = this._target();
  }

  _target(size = SIZE, depth = false) {
    return new THREE.WebGLRenderTarget(size, size, {
      type: this.floats ? THREE.FloatType : THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: depth,
    });
  }

  _draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
  }

  // Cuts canyons around winding channels into the smooth base drawn by _build.
  _carve(entry, { seed, frequency, meander, gorge, gorgeWidth: width, terraces, terraceSteps }) {
    const pieces = buildCanyons(seed, frequency, meander, width);
    const ends = new Float32Array(pieces.length * 4), data = new Float32Array(pieces.length * 4);
    const floors = new Float32Array(pieces.length * 2);
    let zMin = 1e9, zMax = -1e9;
    pieces.forEach(({ a, b, floor, level }, i) => {
      ends.set([a.x, a.y, b.x, b.y], i * 4);
      data.set([a.z, b.z, a.lift, b.lift], i * 4);
      floors.set([floor, level], i * 2);
      if (level === 0 && a.x > 0 && a.y > 0 && a.x < frequency && a.y < frequency) {
        zMin = Math.min(zMin, a.z);
        zMax = Math.max(zMax, a.z);
      }
    });
    const boxes = new THREE.InstancedBufferGeometry();
    boxes.index = this.quad.geometry.index.clone();   // own copies: dispose() frees them
    boxes.setAttribute('position', this.quad.geometry.getAttribute('position').clone());
    boxes.setAttribute('aEnds', new THREE.InstancedBufferAttribute(ends, 4));
    boxes.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4));
    boxes.setAttribute('aFloor', new THREE.InstancedBufferAttribute(floors, 2));
    boxes.instanceCount = pieces.length;
    const mesh = new THREE.Mesh(boxes, this.channel);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);

    const extent = frequency + 2 * CANYON_MARGIN;
    const rect = [-CANYON_MARGIN, -CANYON_MARGIN, extent, extent];
    const channels = this._target(CANYON_SIZE, true);
    const out = this._target(CANYON_SIZE);
    const previous = this.renderer.getRenderTarget();
    const clear = this.renderer.getClearColor(new THREE.Color());
    const alpha = this.renderer.getClearAlpha();
    this.channel.uniforms.uRect.value.set(...rect);
    this.channel.uniforms.uPad.value = Math.max(0.45, width * 1.8);
    this.renderer.setRenderTarget(channels);
    this.renderer.setClearColor(new THREE.Color(2, 0, 0), 1);   // 2 = no channel anywhere near
    this.renderer.clear();
    this.renderer.render(scene, this.camera);
    this.renderer.setClearColor(clear, alpha);

    const u = this.canyon.uniforms;
    u.uChannels.value = channels.texture;
    u.uBroad.value = entry.target.texture;
    u.uRect.value.set(...rect);
    u.uRange.value.set(zMin, Math.max(zMax - zMin, 0.5));
    u.uWidth.value = width;
    u.uDepth.value = 0.6 * gorge;
    u.uBroadRect.value.set(entry.rect[0], entry.rect[1], entry.rect[2], entry.rect[3]);
    u.uTerraces.value = terraces;
    u.uSteps.value = terraceSteps;
    this._draw(this.canyon, out);
    const texture = this._erode(out);
    this.renderer.setRenderTarget(previous);
    boxes.dispose();
    channels.dispose();
    out.dispose();
    entry.target.dispose();
    entry.target = { texture, dispose: () => texture.dispose() };
    entry.rect = [-CANYON_MARGIN, -CANYON_MARGIN, 1 / extent, 1 / extent];
    return entry;
  }

  // Reads the canyon back, lets water cut gullies into it, and returns it as a new texture.
  _erode(target) {
    const n = CANYON_SIZE, half = !this.floats;
    const pixels = half ? new Uint16Array(n * n * 4) : new Float32Array(n * n * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, n, n, pixels);
    const values = half ? Float32Array.from(pixels, THREE.DataUtils.fromHalfFloat) : pixels;
    const height = new Float32Array(n * n), keep = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) {
      height[i] = values[4 * i];
      keep[i] = Math.min(Math.max((-values[4 * i + 1] - 0.85) / 0.13, 0), 1);   // the river floor
    }
    erode(height, keep, n);
    for (let i = 0; i < n * n; i++) values[4 * i] = height[i];
    const data = half ? Uint16Array.from(values, THREE.DataUtils.toHalfFloat) : values;
    const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat,
      half ? THREE.HalfFloatType : THREE.FloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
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
    const key = [genes.seed, genes.frequency, genes.scree, genes.gorge, genes.meander,
      genes.gorgeWidth, genes.terraces, genes.terraceSteps].join('|');
    let entry = this.cache.get(key);
    if (!entry) {
      entry = this._build(genes.seed, genes.frequency, genes.scree);
      if (genes.gorge > 0.001) {
        entry = this._carve(entry, genes);
      }
      if (this.cache.size >= CACHE_LIMIT) {
        const [oldKey, old] = this.cache.entries().next().value;
        old.target.dispose();
        this.cache.delete(oldKey);
      }
    } else {
      this.cache.delete(key);   // most recently used goes last
    }
    this.cache.set(key, entry);
    if (genes.gorge > 0.001) uniforms.uTerraces.value = 0;   // canyon layers are already baked in
    uniforms.uRiverTex.value = entry.target.texture;
    uniforms.uRiverRect.value = entry.rect;
  }

  dispose() {
    for (const { target } of this.cache.values()) target.dispose();
    this.cache.clear();
    this.scratch.dispose();
    this.bake.dispose();
    this.slide.dispose();
    this.channel.dispose();
    this.canyon.dispose();
    this.quad.geometry.dispose();
  }
}
