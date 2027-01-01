// GLSL ES 1.00 shaders for the Noise Gallery WebGL renderer.
// Compatible with both WebGL1 and WebGL2 contexts.

export const VERT_SHADER = /* glsl */ `
attribute vec2 aPos;
uniform vec2 uViewOffset;
uniform float uViewZoom;
uniform vec2 uViewAspect;
varying vec2 vUv;
void main() {
    vec2 centered = (aPos * 0.5) * uViewAspect / max(uViewZoom, 1e-4);
    vUv = centered + vec2(0.5) + uViewOffset;
    gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const COMMON_GLSL = /* glsl */ `
precision highp float;
varying vec2 vUv;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

// Artifact-free float hashes (Dave Hoskins) — safe across mobile & desktop GPUs.
float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

vec2 hash22Signed(vec2 p) {
    return hash22(p) * 2.0 - 1.0;
}

vec2 seedToOffset(float seed) {
    vec2 s = vec2(seed * 0.1031, seed * 0.0973);
    return fract(s) * 256.0 + floor(mod(seed, 97.0)) * vec2(1.73, 2.31);
}

vec2 rotate2d(vec2 p, float c, float s) {
    return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

// 2D Simplex gradient noise (Ashima / McEwen), output ~[-1, 1].
vec3 permute289(vec3 x) {
    return mod(((x * 34.0) + 1.0) * x, 289.0);
}

float simplex2D(vec2 v, vec2 seedOff) {
    v += seedOff;
    const vec4 C = vec4(
        0.211324865405187,
        0.366025403784439,
        -0.577350269189626,
        0.024390243902439
    );
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute289(permute289(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return clamp(130.0 * dot(m, g), -1.0, 1.0);
}

// Smoother SuperSimplex-style 2D gradient noise (wider falloff kernel), output ~[-1, 1].
float simplex2DSmooth(vec2 v, vec2 seedOff) {
    v += seedOff;
    const vec4 C = vec4(
        0.211324865405187,
        0.366025403784439,
        -0.577350269189626,
        0.024390243902439
    );
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute289(permute289(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.66667 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m;
    m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return clamp(26.0 * dot(m, g), -1.0, 1.0);
}

// Classic 2D Perlin gradient noise, output ~[-1, 1].
float perlin2D(vec2 p, vec2 seedOff) {
    vec2 pi = floor(p);
    vec2 pf = fract(p);
    vec2 w = pf * pf * pf * (pf * (pf * 6.0 - 15.0) + 10.0);

    vec2 ga = normalize(hash22Signed(pi + seedOff) + vec2(1e-5, 0.0));
    vec2 gb = normalize(hash22Signed(pi + vec2(1.0, 0.0) + seedOff) + vec2(1e-5, 0.0));
    vec2 gc = normalize(hash22Signed(pi + vec2(0.0, 1.0) + seedOff) + vec2(1e-5, 0.0));
    vec2 gd = normalize(hash22Signed(pi + vec2(1.0, 1.0) + seedOff) + vec2(1e-5, 0.0));

    float a = dot(ga, pf);
    float b = dot(gb, pf - vec2(1.0, 0.0));
    float c = dot(gc, pf - vec2(0.0, 1.0));
    float d = dot(gd, pf - vec2(1.0, 1.0));

    return clamp(mix(mix(a, b, w.x), mix(c, d, w.x), w.y) * 1.41421356, -1.0, 1.0);
}

// Smoothstep 2D value noise, output [0, 1].
float value2D(vec2 p, vec2 seedOff) {
    vec2 pi = floor(p);
    vec2 pf = fract(p);
    vec2 u = pf * pf * (3.0 - 2.0 * pf);
    float a = hash12(pi + seedOff);
    float b = hash12(pi + vec2(1.0, 0.0) + seedOff);
    float c = hash12(pi + vec2(0.0, 1.0) + seedOff);
    float d = hash12(pi + vec2(1.0, 1.0) + seedOff);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Catmull-Rom 1D cubic interpolation used by ValueCubic.
float cubicLerp(float a, float b, float c, float d, float t) {
    float p = (d - c) - (a - b);
    return t * t * t * p + t * t * ((a - b) - p) + t * (c - a) + b;
}

// 4x4 bicubic ValueCubic noise, output [0, 1].
float valueCubic2D(vec2 p, vec2 seedOff) {
    vec2 pi = floor(p);
    vec2 pf = fract(p);
    float rows[4];
    for (int j = -1; j <= 2; j++) {
        float c0 = hash12(pi + vec2(-1.0, float(j)) + seedOff);
        float c1 = hash12(pi + vec2( 0.0, float(j)) + seedOff);
        float c2 = hash12(pi + vec2( 1.0, float(j)) + seedOff);
        float c3 = hash12(pi + vec2( 2.0, float(j)) + seedOff);
        float rowVal = cubicLerp(c0, c1, c2, c3, pf.x);
        if (j == -1) rows[0] = rowVal;
        else if (j == 0) rows[1] = rowVal;
        else if (j == 1) rows[2] = rowVal;
        else rows[3] = rowVal;
    }
    return clamp(cubicLerp(rows[0], rows[1], rows[2], rows[3], pf.y), 0.0, 1.0);
}

// 3x3 Cellular Voronoi noise. Returns vec3(F1, F2, nearestCellValue).
vec3 cellular2D(vec2 p, float jitter, vec2 seedOff) {
    vec2 pi = floor(p);
    vec2 pf = fract(p);
    float f1 = 8.0;
    float f2 = 8.0;
    float cellVal = 0.0;
    for (int i = -1; i <= 1; i++) {
        for (int j = -1; j <= 1; j++) {
            vec2 g = vec2(float(i), float(j));
            vec2 h = hash22(pi + g + seedOff);
            vec2 offset = vec2(0.5) + (h - 0.5) * jitter;
            vec2 r = g + offset - pf;
            float d = dot(r, r);
            if (d < f1) {
                f2 = f1;
                f1 = d;
                cellVal = hash12(pi + g + seedOff + vec2(41.7, 19.3));
            } else if (d < f2) {
                f2 = d;
            }
        }
    }
    return vec3(sqrt(f1), sqrt(f2), cellVal);
}
`;

// -----------------------------------------------------------------------------
// 1. Base & Fractal Noise Shader (OpenSimplex2, OpenSimplex2S, Perlin,
//    Value, ValueCubic, Cellular, fBm, Ridged, PingPong, DomainWarp, Crossed)
// -----------------------------------------------------------------------------
export const BASE_NOISE_FRAG = /* glsl */ `
${COMMON_GLSL}

uniform float uSeed;
uniform float uFrequency;
uniform int uBaseType;       // 0=OS2, 1=OS2S, 2=Perlin, 3=Value, 4=ValueCubic, 5=Cellular
uniform int uFractalType;    // 0=None, 1=FBm, 2=Ridged, 3=PingPong, 4=DomainWarp
uniform int uCellularReturn; // 0=Distance, 1=CellValue, 2=Distance2Sub, 3=CellularFaults
uniform int uOctaves;
uniform float uJitter;
uniform float uContrast;
uniform float uCrossAngle;
uniform int uCrossed;

// Signed single-octave noise in [-1, 1] for fractal combination.
float sampleBaseSigned(vec2 p, vec2 seedOff) {
    if (uBaseType == 0) return simplex2D(p, seedOff);
    if (uBaseType == 1) return simplex2DSmooth(p, seedOff);
    if (uBaseType == 2) return perlin2D(p, seedOff);
    if (uBaseType == 3) return value2D(p, seedOff) * 2.0 - 1.0;
    if (uBaseType == 4) return valueCubic2D(p, seedOff) * 2.0 - 1.0;
    vec3 c = cellular2D(p, uJitter, seedOff);
    return clamp(c.x, 0.0, 1.0) * 2.0 - 1.0;
}

float pingPong(float t) {
    t -= floor(t * 0.5) * 2.0;
    return t < 1.0 ? t : 2.0 - t;
}

float evalFractal(vec2 p, vec2 seedOff) {
    if (uBaseType == 5 && uFractalType == 0) {
        vec3 c = cellular2D(p, uJitter, seedOff);
        if (uCellularReturn == 0) return clamp(c.x, 0.0, 1.0);
        if (uCellularReturn == 1) return c.z;
        if (uCellularReturn == 2) return 1.0 - clamp(c.y - c.x, 0.0, 1.0);
        return pow(clamp(c.x, 0.0, 1.0), uContrast);
    }

    if (uFractalType == 0) {
        float n = sampleBaseSigned(p, seedOff);
        return clamp(n * 0.5 + 0.5, 0.0, 1.0);
    }

    if (uFractalType == 4) {
        // Progressive domain warp (FastNoiseLite DomainWarpProgressive style)
        vec2 wp = p;
        float amp = 0.65;
        float freq = 1.0;
        for (int i = 0; i < 6; i++) {
            if (i >= uOctaves) break;
            vec2 off = seedOff + vec2(float(i) * 19.3, float(i) * 37.1);
            float wx = sampleBaseSigned(wp * freq, off);
            float wy = sampleBaseSigned(wp * freq + vec2(52.3, 17.8), off + vec2(7.1, 13.9));
            wp += vec2(wx, wy) * amp;
            amp *= 0.5;
            freq *= 2.0;
        }
        float v = sampleBaseSigned(wp, seedOff + vec2(91.2, 43.6)) * 0.65
            + sampleBaseSigned(wp * 2.0, seedOff + vec2(17.4, 83.1)) * 0.35;
        return clamp(v * 0.5 + 0.5, 0.0, 1.0);
    }

    float sum = 0.0;
    float amp = 0.5;
    float ampSum = 0.0;
    float freq = 1.0;
    float weight = 1.0;

    for (int i = 0; i < 10; i++) {
        if (i >= uOctaves) break;
        vec2 off = seedOff + vec2(float(i) * 23.1, float(i) * 41.7);
        float n = sampleBaseSigned(p * freq, off);
        if (uFractalType == 1) {
            sum += (n * 0.5 + 0.5) * amp;
        } else if (uFractalType == 2) {
            float r = 1.0 - abs(n);
            r = r * r * weight;
            weight = clamp(r * 2.0, 0.0, 1.0);
            sum += r * amp;
        } else if (uFractalType == 3) {
            float pp = pingPong((n + 1.0) * 2.0);
            sum += pp * amp;
        }
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }

    return clamp(sum / max(ampSum, 1e-5), 0.0, 1.0);
}

void main() {
    vec2 seedOff = seedToOffset(uSeed);
    vec2 p = vUv * 128.0 * uFrequency;

    float v;
    if (uCrossed == 1) {
        float rad = uCrossAngle * PI / 180.0;
        float c = cos(rad);
        float s = sin(rad);
        float v1 = evalFractal(rotate2d(p, c, s), seedOff);
        float v2 = evalFractal(rotate2d(p, c, -s), seedOff + vec2(73.1, 29.4));
        v = (v1 + v2) * 0.5;
    } else {
        v = evalFractal(p, seedOff);
    }

    gl_FragColor = vec4(vec3(clamp(v, 0.0, 1.0)), 1.0);
}
`;

// -----------------------------------------------------------------------------
// 2. Custom Hash Value / fBm / Ridged / Warped / Waves Shader
// -----------------------------------------------------------------------------
export const CUSTOM_NOISE_FRAG = /* glsl */ `
${COMMON_GLSL}

uniform float uSeed;
uniform float uFrequency;
uniform int uMode; // 0=value, 1=fbm, 2=ridged, 3=warp, 4=ridgedCross, 5=sine, 6=square, 7=triangle, 8=sawtooth
uniform float uModifier; // warpAmount / crossAngle / waveFreq

float customFbm(vec2 p, vec2 seedOff) {
    float val = 0.0;
    float amp = 0.5;
    float freq = 1.0;
    float ampSum = 0.0;
    for (int i = 0; i < 6; i++) {
        val += amp * value2D(p * freq, seedOff + vec2(float(i) * 17.0, float(i) * 34.0));
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return val / ampSum;
}

float customRidged(vec2 p, vec2 seedOff) {
    float val = 0.0;
    float amp = 0.5;
    float freq = 1.0;
    float weight = 1.0;
    float ampSum = 0.0;
    for (int i = 0; i < 5; i++) {
        float n = value2D(p * freq, seedOff + vec2(float(i) * 31.0, float(i) * 62.0));
        n = 1.0 - abs(n * 2.0 - 1.0);
        n = n * n * weight;
        weight = clamp(n * 2.0, 0.0, 1.0);
        val += amp * n;
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return val / ampSum;
}

void main() {
    vec2 seedOff = seedToOffset(uSeed);
    vec2 p = vUv * 128.0 * uFrequency;
    float v = 0.0;

    if (uMode == 0) {
        v = value2D(p, seedOff);
    } else if (uMode == 1) {
        v = customFbm(p, seedOff);
    } else if (uMode == 2) {
        v = customRidged(p, seedOff);
    } else if (uMode == 3) {
        float wx = customFbm(p * 2.0 + vec2(50.0, 0.0), seedOff + vec2(13.0, 26.0)) * uModifier;
        float wy = customFbm(p * 2.0 + vec2(0.0, 50.0), seedOff + vec2(19.0, 38.0)) * uModifier;
        v = customFbm(p + vec2(wx, wy), seedOff + vec2(23.0, 46.0));
    } else if (uMode == 4) {
        float rad = uModifier * PI / 180.0;
        float c = cos(rad);
        float s = sin(rad);
        float v1 = customRidged(rotate2d(p, c, s), seedOff);
        float v2 = customRidged(rotate2d(p, c, -s), seedOff + vec2(99.0, 198.0));
        v = (v1 + v2) * 0.5;
    } else {
        float n = customFbm(p, seedOff);
        float phase = n * uModifier * TAU;
        if (uMode == 5) {
            v = (sin(phase) + 1.0) * 0.5;
        } else if (uMode == 6) {
            v = sin(phase) >= 0.0 ? 1.0 : 0.0;
        } else if (uMode == 7) {
            v = acos(clamp(cos(phase), -1.0, 1.0)) / PI;
        } else {
            float t = phase / TAU;
            v = t - floor(t);
        }
    }

    gl_FragColor = vec4(vec3(clamp(v, 0.0, 1.0)), 1.0);
}
`;

// -----------------------------------------------------------------------------
// 3. Striations & Crest Bands Shader (Anisotropic, Sine Crests, Sawtooth Crests)
// -----------------------------------------------------------------------------
export const STRIATIONS_FRAG = /* glsl */ `
${COMMON_GLSL}

uniform float uSeed;
uniform float uFrequency;
uniform int uMode; // 0=anisotropic, 1=sineCrests, 2=sawtoothCrests
uniform float uLineFreq;
uniform float uDisplacement;
uniform float uAngle;
uniform float uAngle2;
uniform float uLineWidth;
uniform float uWaviness;
uniform float uSpacingVar;
uniform int uCross;

float customFbm(vec2 p, vec2 seedOff) {
    float val = 0.0;
    float amp = 0.5;
    float freq = 1.0;
    float ampSum = 0.0;
    for (int i = 0; i < 6; i++) {
        val += amp * value2D(p * freq, seedOff + vec2(float(i) * 17.0, float(i) * 34.0));
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return val / ampSum;
}

float customRidged(vec2 p, vec2 seedOff) {
    float val = 0.0;
    float amp = 0.5;
    float freq = 1.0;
    float weight = 1.0;
    float ampSum = 0.0;
    for (int i = 0; i < 5; i++) {
        float n = value2D(p * freq, seedOff + vec2(float(i) * 31.0, float(i) * 62.0));
        n = 1.0 - abs(n * 2.0 - 1.0);
        n = n * n * weight;
        weight = clamp(n * 2.0, 0.0, 1.0);
        val += amp * n;
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return val / ampSum;
}

float evalSineCrestLayer(vec2 p, float rad, float layerFreq, vec2 seedOff) {
    float c = cos(rad);
    float s = sin(rad);
    vec2 rp = rotate2d(p, c, s);
    float uu = rp.x * layerFreq;
    float ww = rp.y;
    float warp = (customFbm(vec2(uu * 0.05, ww * 0.05), seedOff + vec2(1.0, 2.0)) - 0.5) * uWaviness * 3.0;
    float phaseNoise = (customFbm(vec2(uu * 0.2, ww * 0.2), seedOff + vec2(10.0, 20.0)) - 0.5) * uWaviness * 1.5;
    float phase = uu + warp + phaseNoise;
    float wave = (sin(phase) + 1.0) * 0.5;
    float cutoff = 1.0 - uLineWidth;
    return clamp((wave - cutoff) / max(uLineWidth, 1e-4), 0.0, 1.0);
}

void main() {
    vec2 seedOff = seedToOffset(uSeed);
    vec2 p = vUv * 128.0 * uFrequency;
    float v = 0.0;

    if (uMode == 0) {
        float rad = uAngle * PI / 180.0;
        float c = cos(rad);
        float s = sin(rad);
        float u = p.x * c + p.y * s;
        float w = -p.x * s + p.y * c;
        float vNoise = customFbm(vec2(u * 0.5, w * 0.5), seedOff + vec2(99.0, 198.0)) - 0.5;
        float perpScale = uLineFreq * 0.4;
        v = customRidged(vec2(u * 4.0, w * perpScale + vNoise * uDisplacement * 0.8), seedOff);
    } else if (uMode == 1) {
        float rad1 = uAngle * PI / 180.0;
        float rad2 = (uCross == 1) ? -rad1 : (uAngle2 * PI / 180.0);
        float c1 = evalSineCrestLayer(p, rad1, 6.0, seedOff);
        float c2 = evalSineCrestLayer(p, rad2, 9.0, seedOff + vec2(50.0, 100.0));
        v = max(c1, c2);
    } else {
        float rad = uAngle * PI / 180.0;
        vec2 rp = rotate2d(p, cos(rad), sin(rad));
        float uu = rp.x * 6.0;
        float ww = rp.y;
        float spacingMod = 1.0 + (customFbm(vec2(uu * 0.03, ww * 0.03), seedOff + vec2(3.0, 6.0)) - 0.5) * uSpacingVar;
        float warp = (customFbm(vec2(uu * 0.05, ww * 0.05), seedOff + vec2(1.0, 2.0)) - 0.5) * uWaviness * 8.0;
        float phase = uu * spacingMod + warp;
        float t = phase / TAU;
        float wave = t - floor(t);
        float cutoff = 1.0 - uLineWidth;
        v = clamp((wave - cutoff) / max(uLineWidth, 1e-4), 0.0, 1.0);
    }

    gl_FragColor = vec4(vec3(clamp(v, 0.0, 1.0)), 1.0);
}
`;

// -----------------------------------------------------------------------------
// 4. Erosion Filters Shader:
//    - Mode 0: Phacelle (Rune Skovbo Johansen 2026 Advanced Terrain Erosion Filter)
//    - Mode 1: Classic (Clay John / Fewes Gavoronoise Erosion Filter)
//    Applied over base patterns (fBm, Ridged, Cellular, Warped fBm) and
//    geometric SDF shapes (Square, Circle, Triangle) with bevelled edges.
// -----------------------------------------------------------------------------
export const EROSION_FRAG = /* glsl */ `
${COMMON_GLSL}

uniform float uSeed;
uniform float uFrequency;
uniform int uErosionMode; // 0 = Phacelle, 1 = Classic
uniform int uBaseKind;    // 0=fBm, 1=Ridged, 2=Cellular, 3=Warped, 4=Square, 5=Circle, 6=Triangle
uniform float uStrength;
uniform float uErosionScale;
uniform float uBevel;

// --- Geometric SDF primitives (centered around origin) ---

float sdCircle(vec2 p, float r) {
    return length(p) - r;
}

float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdEquilateralTriangle(vec2 p, float r) {
    const float k = 1.73205080757;
    p.x = abs(p.x) - r;
    p.y = p.y + r / k;
    if (p.x + k * p.y > 0.0) {
        p = vec2(p.x - k * p.y, -k * p.x - p.y) * 0.5;
    }
    p.x -= clamp(p.x, -2.0 * r, 0.0);
    return -length(p) * sign(p.y);
}

// --- Smooth base noise patterns for erosion ---

float baseFbm(vec2 p, vec2 seedOff) {
    float val = 0.0;
    float amp = 0.5;
    float ampSum = 0.0;
    float freq = 1.0;
    for (int i = 0; i < 4; i++) {
        val += (perlin2D(p * freq, seedOff + vec2(float(i) * 19.7, float(i) * 31.3)) * 0.5 + 0.5) * amp;
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return clamp((val / ampSum - 0.5) * 1.45 + 0.5, 0.0, 1.0);
}

float baseRidged(vec2 p, vec2 seedOff) {
    float val = 0.0;
    float amp = 0.5;
    float ampSum = 0.0;
    float freq = 1.0;
    float weight = 1.0;
    for (int i = 0; i < 4; i++) {
        float n = 1.0 - abs(simplex2D(p * freq, seedOff + vec2(float(i) * 29.1, float(i) * 43.7)));
        n = n * n * weight;
        weight = clamp(n * 1.8, 0.0, 1.0);
        val += n * amp;
        ampSum += amp;
        amp *= 0.5;
        freq *= 2.0;
    }
    return clamp(val / ampSum, 0.0, 1.0);
}

float evalBase(vec2 uv, vec2 seedOff) {
    if (uBaseKind >= 4) {
        float b = max(uBevel, 0.025);
        float d;
        if (uBaseKind == 4) {
            d = sdBox(uv - vec2(0.5, 0.5), vec2(0.22));
        } else if (uBaseKind == 5) {
            d = sdCircle(uv - vec2(0.5, 0.5), 0.24);
        } else {
            d = sdEquilateralTriangle(uv - vec2(0.5, 0.44), 0.24);
        }
        float profile = 1.0 - smoothstep(-b, b, d);
        return 0.14 + 0.72 * profile;
    }

    vec2 p = uv * 128.0 * uFrequency;
    float h = 0.5;
    if (uBaseKind == 0) {
        h = baseFbm(p, seedOff);
    } else if (uBaseKind == 1) {
        h = baseRidged(p, seedOff);
    } else if (uBaseKind == 2) {
        // Inverted smooth Voronoi domes so erosion carves outward from cell peaks into basins.
        vec3 c = cellular2D(p, 0.9, seedOff);
        float dome = 1.0 - clamp(c.x * 1.05, 0.0, 1.0);
        h = dome * dome * (3.0 - 2.0 * dome);
    } else {
        vec2 warp = vec2(
            baseFbm(p * 1.2 + vec2(17.3, 4.1), seedOff + vec2(11.0, 23.0)) - 0.5,
            baseFbm(p * 1.2 + vec2(6.7, 29.4), seedOff + vec2(37.0, 13.0)) - 0.5
        ) * 1.6;
        h = baseFbm(p + warp, seedOff + vec2(53.0, 71.0));
    }
    return 0.14 + 0.72 * h;
}

// --- Erosion math helpers ---

float erosionPowInv(float t, float power) {
    return 1.0 - pow(1.0 - clamp(t, 0.0, 1.0), max(power, 0.001));
}

float erosionEaseOut(float t) {
    float v = 1.0 - clamp(t, 0.0, 1.0);
    return 1.0 - v * v;
}

float erosionSmoothStart(float t, float smoothing) {
    if (t >= smoothing) return t - 0.5 * smoothing;
    return 0.5 * t * t / max(smoothing, 0.0001);
}

vec2 erosionSafeNormalize(vec2 n) {
    float l = length(n);
    return (l > 1e-6) ? (n / l) : vec2(0.0);
}

// Mode 0: Rune Skovbo Johansen's Simple Phacelle Noise (4x4 cell phasor blend).
vec4 phacelleNoise(
    vec2 p,
    vec2 normDir,
    float freq,
    float offsetCycles,
    float normalization,
    vec2 seed
) {
    vec2 sideDir = normDir.yx * vec2(-1.0, 1.0) * freq * TAU;
    float offset = offsetCycles * TAU;

    vec2 pInt = floor(p);
    vec2 pFrac = fract(p);

    vec2 phaseDir = vec2(0.0);
    float weightSum = 0.0;

    for (int i = -1; i <= 2; i++) {
        for (int j = -1; j <= 2; j++) {
            vec2 gridOffset = vec2(float(i), float(j));
            vec2 gridPoint = pInt + gridOffset;
            vec2 randomOffset = hash22Signed(gridPoint + seed) * 0.5;
            vec2 v = pFrac - gridOffset - randomOffset;

            float sqrDist = dot(v, v);
            float weight = max(exp(-sqrDist * 2.0) - 0.01111, 0.0);
            weightSum += weight;

            float waveInput = dot(v, sideDir) + offset;
            phaseDir += vec2(cos(waveInput), sin(waveInput)) * weight;
        }
    }

    vec2 interpolated = phaseDir / max(weightSum, 1e-5);
    float magRaw = length(interpolated);
    float magnitude = max(max(1.0 - normalization, magRaw), 1e-5);
    vec2 normalized = interpolated / magnitude;
    return vec4(normalized.x, normalized.y, sideDir.x, sideDir.y);
}

// Runevision 2026 Advanced Terrain Erosion Filter (stacked-fade Phacelle).
// Returns vec2(heightDelta, magnitudeSum).
vec2 erosionFilterPhacelle(
    vec2 p,
    vec3 baseHeightAndSlope,
    float fadeTargetIn,
    float scale,
    float strengthIn,
    vec2 seed
) {
    const float cellScale = 0.70;
    const float normalization = 0.55;
    const float gullyWeight = 0.65;
    const float detail = 1.65;
    const float rounding = 0.10;
    const float lacunarity = 2.0;
    const float gain = 0.50;

    float strength = strengthIn * scale;
    float fadeTarget = clamp(fadeTargetIn, -1.0, 1.0);

    vec3 inputHS = baseHeightAndSlope;
    vec3 hAndS = baseHeightAndSlope;

    float safeScale = max(scale * cellScale, 0.005);
    float freq = 1.0 / safeScale;
    vec2 slope = baseHeightAndSlope.yz;
    float slopeLength = max(length(slope), 1e-6);
    float roundingMult = 1.0;
    float magSum = 0.0;

    vec4 roundingVec = vec4(rounding, rounding * 0.35, 0.1, 2.0);
    vec4 onset = vec4(1.25, 1.25, 2.8, 1.5);
    vec2 assumedSlope = vec2(0.7, 0.78);

    float roundingForInput = mix(
        roundingVec.y,
        roundingVec.x,
        clamp(fadeTarget + 0.5, 0.0, 1.0)
    ) * roundingVec.z;

    float combiMask = erosionEaseOut(erosionSmoothStart(
        slopeLength * onset.x,
        roundingForInput * onset.x
    ));

    vec2 gullySlope = mix(
        slope,
        (slope / slopeLength) * assumedSlope.x,
        assumedSlope.y
    );

    for (int eo = 0; eo < 4; eo++) {
        vec2 octSeed = seed + vec2(float(eo) * 17.3, float(eo) * 31.7);
        vec4 phacelle = phacelleNoise(
            p * freq,
            erosionSafeNormalize(gullySlope),
            cellScale,
            0.25,
            normalization,
            octSeed
        );

        vec2 pZw = phacelle.zw * (-freq);
        float sloping = abs(phacelle.y);

        float sgn = (phacelle.y > 0.0) ? 1.0 : ((phacelle.y < 0.0) ? -1.0 : 0.0);
        gullySlope += sgn * pZw * strength * gullyWeight;

        vec3 octaveHS = vec3(phacelle.x, phacelle.y * pZw.x, phacelle.y * pZw.y);
        vec3 faded = mix(vec3(fadeTarget, 0.0, 0.0), octaveHS * gullyWeight, combiMask);
        hAndS += faded * strength;
        magSum += strength;

        fadeTarget = faded.x;

        float roundingForOctave = mix(
            roundingVec.y,
            roundingVec.x,
            clamp(phacelle.x + 0.5, 0.0, 1.0)
        ) * roundingMult;

        float newMask = erosionEaseOut(erosionSmoothStart(
            sloping * onset.y,
            roundingForOctave * onset.y
        ));
        combiMask = erosionPowInv(combiMask, detail) * newMask;

        strength *= gain;
        freq *= lacunarity;
        roundingMult *= roundingVec.w;
    }

    return vec2(hAndS.x - inputHS.x, magSum);
}

// Mode 1: Clay John / Fewes 4x4 cellular Gavoronoise directional wave kernel.
vec3 gavoronoiseErosion(vec2 p, vec2 dir, float normalization, vec2 seed) {
    vec2 ip = floor(p);
    vec2 fp = fract(p);
    vec3 va = vec3(0.0);
    float wt = 0.0;

    for (int i = -2; i <= 1; i++) {
        for (int j = -2; j <= 1; j++) {
            vec2 o = vec2(float(i), float(j));
            vec2 h = hash22Signed(ip - o + seed) * 0.5;
            vec2 pp = fp + o - h;
            float d = dot(pp, pp);
            float w = exp(-d * 2.0);
            wt += w;
            float mag = dot(pp, dir);
            va += vec3(cos(mag * TAU), -sin(mag * TAU) * dir) * w;
        }
    }

    vec3 res = va / max(wt, 1e-5);
    if (normalization > 0.01) {
        float waveAmp = clamp(abs(res.x), max(1.0 - normalization * 0.7, 0.25), 1.0);
        res.x = res.x / max(waveAmp, 0.25);
    }
    return res;
}

// Classic Clay John / Fewes Frequency-Approach Erosion Filter.
float erosionFilterClassic(
    vec2 p,
    vec3 baseHeightAndSlope,
    float scale,
    float strengthIn,
    vec2 seed
) {
    const float cellScale = 0.70;
    const float normalization = 0.45;
    const float gullyWeight = 0.60;
    const float detail = 1.50;
    const float rounding = 0.10;
    const float lacunarity = 2.0;
    const float gain = 0.50;

    float tiles = 1.0 / max(scale * cellScale * 1.35, 0.02);
    float slopeStrength = 1.6 + gullyWeight * 2.8;
    float branchStrength = 1.0 + detail * 1.25;

    vec2 dir = baseHeightAndSlope.zy * vec2(1.0, -1.0) * slopeStrength;

    vec3 h = vec3(0.0);
    float a = 0.5;
    float f = 1.0;

    // Valley damping + flat-area slope gate so flat floors & plateau centers stay clean.
    float slopeLen = length(baseHeightAndSlope.yz);
    float valleySmooth = mix(1.0, smoothstep(0.14, 0.52, baseHeightAndSlope.x), clamp(rounding * 2.5, 0.0, 1.0));
    float slopeGate = smoothstep(0.02, 0.22, slopeLen);
    a *= valleySmooth * slopeGate;

    for (int eo = 0; eo < 4; eo++) {
        vec2 octSeed = seed + vec2(float(eo) * 19.1, float(eo) * 29.3);
        vec2 branchDir = dir + h.zy * vec2(1.0, -1.0) * branchStrength;
        vec3 er = gavoronoiseErosion(p * tiles * f, branchDir, normalization, octSeed);
        h += er * a * vec3(1.0, f, f);
        a *= gain;
        f *= lacunarity;
    }

    return h.x * strengthIn * 0.55;
}

void main() {
    vec2 seedOff = seedToOffset(uSeed);
    float h = evalBase(vUv, seedOff);

    if (uStrength <= 0.0001) {
        gl_FragColor = vec4(vec3(clamp(h, 0.0, 1.0)), 1.0);
        return;
    }

    // Central-difference gradient in normalized tile space.
    float eps = 0.004;
    float hxp = evalBase(vUv + vec2(eps, 0.0), seedOff);
    float hxm = evalBase(vUv - vec2(eps, 0.0), seedOff);
    float hyp = evalBase(vUv + vec2(0.0, eps), seedOff);
    float hym = evalBase(vUv - vec2(0.0, eps), seedOff);
    vec2 grad = vec2((hxp - hxm) / (2.0 * eps), (hyp - hym) / (2.0 * eps)) * 0.34;

    // Soft-compress extreme slopes on tight geometric bevels so gullies stay crisp.
    float gl = length(grad);
    if (gl > 1e-5) {
        grad = grad * (1.8 * gl / (1.8 + gl)) / gl;
    }

    vec3 baseHS = vec3(h, grad.x, grad.y);
    vec2 ep = vUv;
    vec2 erosionSeed = seedOff + vec2(11.3, 23.7);

    float outH = h;
    if (uErosionMode == 0) {
        float fadeTarget = clamp((h - 0.5) * 2.5, -1.0, 1.0);
        vec2 er = erosionFilterPhacelle(ep, baseHS, fadeTarget, uErosionScale, uStrength, erosionSeed);
        // Compensate flat-area fadeTarget shift so plateaus & floors retain full contrast.
        float offset = -fadeTarget * er.y * 0.55;
        outH = clamp(h + (er.x + offset) * 3.8, 0.0, 1.0);
    } else {
        float delta = erosionFilterClassic(ep, baseHS, uErosionScale, uStrength, erosionSeed);
        outH = clamp(h + delta * 2.8, 0.0, 1.0);
    }

    gl_FragColor = vec4(vec3(outH), 1.0);
}
`;
