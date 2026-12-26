import { UNIFORM_DECLS, NOISE_LIB, HEIGHT_SHAPING } from '../../../src/shaders/noiseLib.glsl.js';

// ---------------------------------------------------------------------------
// Pass 1 — layer pass: one genotype -> RGBA float: (height, ridge*.5+.5, lap*.5+.5, 1)
// Same maths as the main app's FRAG_2D, but writes data instead of colour.
// ---------------------------------------------------------------------------
export const FRAG_LAYER =
  UNIFORM_DECLS +
  NOISE_LIB +
  HEIGHT_SHAPING +
  /* glsl */ `
varying vec2 vUv;
void main() {
  vec2 p = vUv * uFrequency;
  vec2 hr = erodedHeightAndRidge(p);
  float h = hr.x;
  float ridgeMap = hr.y;
  float lap = 0.0;
  if (abs(uLaplacianWeight) > 0.0001) {
    float eps = max(uLaplacianStep, 0.0005) * uFrequency;
    float rawLap = laplacianAt(p, eps) - ridgeMap * 2.2;
    lap = tanh(rawLap * 0.35);
    h = clamp(h - uLaplacianWeight * 0.22 * lap, 0.0, 1.0);
  }
  h = shapeHeight(h);
  gl_FragColor = vec4(h, clamp(ridgeMap * 0.5 + 0.5, 0.0, 1.0), lap * 0.5 + 0.5, 1.0);
}
`;

// ---------------------------------------------------------------------------
// Mask evaluation. A mask reads the composite BELOW the layer (uBase: rgb=colour,
// a=height) so terrain-derived selectors (height / slope / curvature / aspect) are
// grounded in what the viewer actually sees under the layer.
// ---------------------------------------------------------------------------
export const MASK_GLSL = /* glsl */ `
uniform sampler2D uBase;
uniform sampler2D uMaskTex;
uniform vec2 uTexel;
uniform float uRelief;
uniform int uTermCount;
uniform int uTermType[4];
uniform vec4 uTermP[4];
uniform float uTermInv[4];
uniform float uCombineOr;
uniform float uMaskInvert;
uniform float uMaskWarp;
uniform float uMaskWarpFreq;
uniform float uMaskSeed;

float mhash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float mvnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mhash(i), mhash(i + vec2(1.0, 0.0)), f.x),
             mix(mhash(i + vec2(0.0, 1.0)), mhash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float mfbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * mvnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s / 0.875;
}

float baseH(vec2 uv) { return texture2D(uBase, uv).a; }

// Sobel gradient (d/duv) over a stencil of widthPct % of the map width.
vec2 baseGradW(vec2 uv, float widthPct) {
  vec2 o = vec2(max(widthPct * 0.01, uTexel.x));
  float a = baseH(uv + vec2(o.x, o.y));
  float b = baseH(uv + vec2(o.x, 0.0));
  float c = baseH(uv + vec2(o.x, -o.y));
  float d = baseH(uv + vec2(-o.x, o.y));
  float e = baseH(uv + vec2(-o.x, 0.0));
  float f = baseH(uv + vec2(-o.x, -o.y));
  float g = baseH(uv + vec2(0.0, o.y));
  float k = baseH(uv + vec2(0.0, -o.y));
  float gx = ((a + 2.0 * b + c) - (d + 2.0 * e + f)) / (8.0 * o.x);
  float gy = ((a + 2.0 * g + d) - (c + 2.0 * k + f)) / (8.0 * o.x);
  return vec2(gx, gy);
}

// The 3D plane is 2 units wide, so world slope = |dh/duv| * relief / 2.
float slopeDeg(vec2 uv, float widthPct) {
  return degrees(atan(length(baseGradW(uv, widthPct)) * uRelief * 0.5));
}

float boxAvg9(vec2 uv, float a) {
  float s = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      s += baseH(uv + vec2(float(i), float(j)) * a);
    }
  }
  return s / 9.0;
}

// Difference of two box blurs (small - large): positive on ridges, negative in valleys.
float curvatureAt(vec2 uv, float radiusPct) {
  float r = max(radiusPct * 0.01, uTexel.x);
  float small = boxAvg9(uv, r * 0.5);
  float large = boxAvg9(uv, r * 1.5);
  return tanh((small - large) / (r * r) * 0.05);
}

float along(vec2 uv, float angDeg) {
  float a = radians(angDeg);
  return dot(uv - 0.5, vec2(cos(a), sin(a))) + 0.5;
}

float band(float v, float lo, float hi, float f) {
  f = max(f, 1e-4);
  return smoothstep(lo - f, lo + f, v) * (1.0 - smoothstep(hi - f, hi + f, v));
}

float evalTerm(int type, vec4 p, vec2 uv, float wn) {
  if (type == 1) {
    float s = along(uv, p.x) + wn * 0.35;
    float f = max(p.z, 1e-4);
    return smoothstep(p.y - f, p.y + f, s);
  }
  if (type == 2) {
    float d = length(uv - p.xy) + wn * 0.35;
    float f = max(p.w, 1e-4);
    return 1.0 - smoothstep(p.z - f, p.z + f, d);
  }
  if (type == 3) {
    float s = along(uv, p.x) + wn * 0.35;
    return clamp((s - p.y) / max(p.z - p.y, 1e-4), 0.0, 1.0);
  }
  if (type == 4) {
    float s = along(uv, p.x) * p.y + wn * p.y * 0.35;
    float t = fract(s);
    float f = max(p.w, 1e-3);
    return smoothstep(0.0, f, t) * (1.0 - smoothstep(p.z, p.z + f, t));
  }
  if (type == 5) {
    return band(baseH(uv) + wn * 0.3, p.x, p.y, p.z);
  }
  if (type == 6) {
    return band(slopeDeg(uv, p.w) + wn * 40.0, p.x, p.y, p.z);
  }
  if (type == 7) {
    float c = curvatureAt(uv, p.w) * (p.x >= 0.0 ? 1.0 : -1.0) + wn * 0.6;
    float f = max(p.z, 1e-3);
    return smoothstep(p.y - f, p.y + f, c);
  }
  if (type == 8) {
    vec2 g = baseGradW(uv, p.w);
    float len = length(g);
    vec2 d = -g / max(len, 1e-5);
    float a = radians(p.x) + wn * 1.5;
    float facing = dot(d, vec2(cos(a), sin(a)));
    float cw = cos(radians(p.y));
    float f = max(p.z, 1e-3);
    return smoothstep(cw - f, cw + f, facing) * smoothstep(0.1, 0.6, len);
  }
  if (type == 9) {
    return band(texture2D(uMaskTex, uv).x + wn * 0.3, p.x, p.y, p.z);
  }
  return 1.0;
}

float maskAt(vec2 uv) {
  float wn = 0.0;
  if (uMaskWarp > 0.0001) {
    wn = (mfbm(uv * uMaskWarpFreq + uMaskSeed) - 0.5) * uMaskWarp;
  }
  float acc = uCombineOr > 0.5 ? 0.0 : 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uTermCount) break;
    float t = evalTerm(uTermType[i], uTermP[i], uv, wn);
    if (uTermInv[i] > 0.5) t = 1.0 - t;
    acc = uCombineOr > 0.5 ? max(acc, t) : acc * t;
  }
  if (uMaskInvert > 0.5) acc = 1.0 - acc;
  return clamp(acc, 0.0, 1.0);
}
`;

// ---------------------------------------------------------------------------
// Pass 2 — compose pass: out = (colour.rgb, height) from base composite + layer + mask.
// ---------------------------------------------------------------------------
export const FRAG_COMPOSE =
  MASK_GLSL +
  /* glsl */ `
uniform sampler2D uLayer;
uniform float uIsBase;
uniform float uAmount;
uniform int uMode;       // 0 replace, 1 fill, 2 add
uniform float uAmp;
uniform float uOffset;
uniform float uSmooth;
uniform int uPalCount;
uniform vec3 uPalCol[4];
uniform float uPalPos[4];
varying vec2 vUv;

vec3 palette(float t) {
  vec3 c = uPalCol[0];
  for (int i = 1; i < 4; i++) {
    if (i >= uPalCount) break;
    c = mix(c, uPalCol[i], smoothstep(uPalPos[i - 1], uPalPos[i], t));
  }
  return c;
}

float smaxPoly(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}

void main() {
  vec4 L = texture2D(uLayer, vUv);
  float hL = L.x;
  float ridge = L.y * 2.0 - 1.0;
  float hLayer = uOffset + hL * uAmp;
  vec3 cL = palette(hL) * (1.0 + 0.22 * ridge);

  if (uIsBase > 0.5) {
    gl_FragColor = vec4(cL, hLayer);
    return;
  }

  vec4 B = texture2D(uBase, vUv);
  float m = maskAt(vUv) * uAmount;
  float h;
  float w;
  if (uMode == 1) {
    float k = max(uSmooth, 1e-3);
    h = mix(B.a, smaxPoly(B.a, hLayer, k), m);
    w = m * smoothstep(-k, k, hLayer - B.a);
  } else if (uMode == 2) {
    h = B.a + m * (hL - 0.5) * uAmp;
    w = m;
  } else {
    h = mix(B.a, hLayer, m);
    w = m;
  }
  gl_FragColor = vec4(mix(B.rgb, cL, w), h);
}
`;

// Mask preview pass: greyscale mask of one layer.
export const FRAG_MASKVIEW =
  MASK_GLSL +
  /* glsl */ `
varying vec2 vUv;
void main() {
  float m = maskAt(vUv);
  gl_FragColor = vec4(vec3(m), 1.0);
}
`;

// ---------------------------------------------------------------------------
// Probe pass — answers "why is THIS pixel in / out of the mask?".
// Renders into an 8x1 float target; pixel i holds:
//   0..3  per condition: (measured value, term before NOT, term after NOT, extra)
//   4     (edge-noise shift, combined before mask-invert, final mask, height below)
//   5     colour + height of the composite below (rgb, a)
//   6     this layer's own shader output (h, ridge, lap)
// Uses the exact same evalTerm as the real mask, so it cannot disagree with it.
// ---------------------------------------------------------------------------
export const FRAG_PROBE =
  MASK_GLSL +
  /* glsl */ `
uniform sampler2D uLayer;
uniform vec2 uProbeUV;
varying vec2 vUv;

float termMeasure(int type, vec4 p, vec2 uv) {
  if (type == 1 || type == 3) return along(uv, p.x);
  if (type == 2) return length(uv - p.xy);
  if (type == 4) return fract(along(uv, p.x) * p.y);
  if (type == 5) return baseH(uv);
  if (type == 6) return slopeDeg(uv, p.w);
  if (type == 7) return curvatureAt(uv, p.w) * (p.x >= 0.0 ? 1.0 : -1.0);
  if (type == 8) {
    vec2 d = -baseGradW(uv, p.w);
    float a = degrees(atan(d.y, d.x));
    return a < 0.0 ? a + 360.0 : a;
  }
  if (type == 9) return texture2D(uMaskTex, uv).x;
  return 0.0;
}

float termExtra(int type, vec4 p, vec2 uv) {
  if (type == 8) return smoothstep(0.1, 0.6, length(baseGradW(uv, p.w)));
  return 0.0;
}

void main() {
  int idx = int(floor(gl_FragCoord.x));
  vec2 uv = uProbeUV;
  float wn = 0.0;
  if (uMaskWarp > 0.0001) {
    wn = (mfbm(uv * uMaskWarpFreq + uMaskSeed) - 0.5) * uMaskWarp;
  }
  vec4 outv = vec4(0.0);
  float acc = uCombineOr > 0.5 ? 0.0 : 1.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uTermCount) break;
    float pre = evalTerm(uTermType[i], uTermP[i], uv, wn);
    float t = uTermInv[i] > 0.5 ? 1.0 - pre : pre;
    acc = uCombineOr > 0.5 ? max(acc, t) : acc * t;
    if (i == idx) {
      outv = vec4(termMeasure(uTermType[i], uTermP[i], uv), pre, t, termExtra(uTermType[i], uTermP[i], uv));
    }
  }
  if (idx == 4) {
    float fin = uMaskInvert > 0.5 ? 1.0 - acc : acc;
    outv = vec4(wn, acc, clamp(fin, 0.0, 1.0), baseH(uv));
  } else if (idx == 5) {
    outv = texture2D(uBase, uv);
  } else if (idx == 6) {
    outv = texture2D(uLayer, uv);
  }
  gl_FragColor = outv;
}
`;

// ---------------------------------------------------------------------------
// Display — used for 2D (fullscreen quad) and 3D (displaced mesh).
// Normals come from the composite height texture, so shading matches the stack.
// ---------------------------------------------------------------------------
export const FRAG_DISPLAY = /* glsl */ `
uniform sampler2D uComp;
uniform sampler2D uMaskView;
uniform vec2 uTexel;
uniform float uRelief;
uniform float uBoost;
uniform float uShade;
uniform int uMaskStyle; // 0 off, 1 overlay, 2 mask only
uniform float uHeightView; // 1 = greyscale composite height
varying vec2 vUv;

float H(vec2 uv) { return texture2D(uComp, uv).a; }

void main() {
  vec4 c = texture2D(uComp, vUv);
  float gx = (H(vUv + vec2(uTexel.x, 0.0)) - H(vUv - vec2(uTexel.x, 0.0))) / (2.0 * uTexel.x);
  float gy = (H(vUv + vec2(0.0, uTexel.y)) - H(vUv - vec2(0.0, uTexel.y))) / (2.0 * uTexel.y);
  vec3 n = normalize(vec3(-gx * uRelief * 0.5 * uBoost, -gy * uRelief * 0.5 * uBoost, 1.0));
  vec3 L = normalize(vec3(-0.55, 0.5, 0.65));
  float diff = max(dot(n, L), 0.0);
  float lit = mix(1.0, 0.25 + 0.95 * diff, uShade);
  vec3 col = (uHeightView > 0.5 ? vec3(c.a) : c.rgb) * lit;
  if (uMaskStyle > 0) {
    float m = texture2D(uMaskView, vUv).r;
    if (uMaskStyle == 1) {
      col = mix(col, vec3(1.0, 0.15, 0.25), 0.55 * m);
    } else {
      col = vec3(m);
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

export const VERT_DISPLAY_3D = /* glsl */ `
uniform sampler2D uComp;
uniform float uRelief;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 pos = position;
  pos.z += texture2D(uComp, uv).a * uRelief;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;
