// Landform shapes: fault blocks, lopsided ridges, dunes (on the base shape, so gullies follow
// them) and rock layers (after erosion, so layers cut level across the gullies).
// Every amount is 0 by default and then costs nothing.
export const LANDFORMS = /* glsl */ `
float lfHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed.x * 0.013 + uSeed.y * 0.017) * 43758.5453);
}
float lfNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lfHash(i), lfHash(i + vec2(1.0, 0.0)), f.x),
             mix(lfHash(i + vec2(0.0, 1.0)), lfHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Straight faults in two sets. Each one lifts the land on one side and tilts it back towards
// level further away; the throw changes along the fault, so faults die out instead of meeting.
float faultBlocks(vec2 p) {
  float size = max(uFaultSize, 0.05);
  float strike = lfHash(vec2(3.0, 61.0)) * 3.14159;
  float sum = 0.0;
  for (int i = 0; i < 6; i++) {
    float k = float(i);
    float a = strike + (i < 4 ? 0.0 : 1.25) + 0.45 * (lfHash(vec2(k, 5.0)) - 0.5);
    vec2 n = vec2(cos(a), sin(a));
    float along = dot(p, vec2(-n.y, n.x)) / size;
    float d = (dot(p, n) - lfHash(vec2(k, 9.0)) * 5.0 + 1.0) / size
      + 0.28 * (lfNoise(vec2(along * 1.3, k)) - 0.5) + 0.07 * (lfNoise(vec2(along * 5.0, k)) - 0.5)
      + 0.025 * (lfNoise(vec2(along * 17.0, k)) - 0.5);
    float throwHere = smoothstep(0.25, 0.75, lfNoise(vec2(along * 0.55, k * 7.0)));
    float side = lfHash(vec2(k, 17.0)) < 0.5 ? -1.0 : 1.0;
    float x = d * side;
    float width = 0.04 + 0.3 * lfNoise(vec2(along * 2.3, k * 3.0 + 1.0)); // the face, worn back unevenly
    sum += throwHere * smoothstep(-width, 0.25 * width, x) * exp(-max(x, 0.0) * 0.6);
  }
  return 0.55 * sum - 0.6;
}

// A scarp-and-dip ridge: long gentle side, short steep side, sharp crest.
float cuesta(float q, float gentle) {
  float s = fract(q);
  if (s < gentle) return pow(s / gentle, 1.5);
  float t = (s - gentle) / (1.0 - gentle);
  return (1.0 - t) * (1.0 - t);
}

float lopsidedRidges(vec2 p, vec2 wind) {
  vec2 side = vec2(-wind.y, wind.x);
  vec2 q = vec2(dot(p, wind), dot(p, side));
  float bend = 0.7 * lfNoise(q * vec2(0.5, 0.9)) + 0.16 * lfNoise(q * 3.1) + 0.05 * lfNoise(q * 9.0);
  float x = q.x * 1.3 + bend;
  // each ridge has its own height, and rises and dies out along its length
  float id = floor(x - 0.86 + 1.0);
  float tall = smoothstep(0.2, 0.7, lfNoise(vec2(q.y * 0.9, id * 5.3)));
  float x2 = q.x * 3.7 + 1.9 * bend + 0.4;
  float small = cuesta(x2, 0.8) * smoothstep(0.45, 0.8, lfNoise(vec2(q.y * 2.3, floor(x2) * 3.1)));
  return tall * cuesta(x, 0.86) + 0.22 * small;
}

// Scattered crescent dunes, overlapping into ragged chains: gentle upwind side, steep slip face.
float duneLayer(vec2 q) {
  vec2 cell = floor(q);
  float best = 0.0;
  for (int y = -2; y <= 2; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = cell + vec2(float(x), float(y));
      vec2 d = q - c - vec2(lfHash(c), lfHash(c + 19.0));
      float across = d.y / (0.8 + 0.9 * lfHash(c + 7.0));
      float taper = 1.0 - across * across;
      if (taper <= 0.0) continue;
      float u = d.x - (0.35 * lfHash(c + 31.0) + 0.1) * across * across; // horns point downwind
      float len = 0.45 + 0.55 * taper;
      float shape = u < 0.0 ? clamp(1.0 + u / (0.9 * len), 0.0, 1.0) : clamp(1.0 - u / (0.34 * len), 0.0, 1.0);
      float h = pow(shape, 1.3) * pow(taper, 1.3) * (0.35 + 0.65 * lfHash(c + 43.0));
      best = max(best, h) + 0.15 * min(best, h);
    }
  }
  return best;
}

float duneField(vec2 p, vec2 wind) {
  vec2 side = vec2(-wind.y, wind.x);
  float spacing = max(uDuneSpacing, 0.05);
  vec2 q = vec2(dot(p, wind), dot(p, side)) / spacing;
  q += 0.7 * (vec2(lfNoise(q * 0.35), lfNoise(q * 0.35 + 9.0)) - 0.5);
  float supply = 0.12 + 0.88 * smoothstep(0.25, 0.75, lfNoise(q * 0.18 + 5.0)); // thin sand in places
  float big = duneLayer(q * vec2(1.0, 0.8));
  float small = duneLayer(q * vec2(2.9, 2.2) + 13.0);
  return supply * (big + 0.18 * small * (0.4 + big));
}

// Flat-topped tableland: everything above the rim is cut flat, and below it lie a cliff, a talus
// slope and a floor. The canyons take their branching from the base shape (best: River Network).
float mesaShape(float h, vec2 p) {
  float rim = clamp(0.62 - 0.17 * uMesaSize, 0.12, 0.6);
  float slope = clamp((h - 0.25 * rim) / (0.75 * rim), 0.0, 1.0);
  // only the edge is ragged: moving the whole slope with it would speckle the canyon walls
  float edge = h + 0.05 * (lfNoise(p * 7.0) - 0.5) + 0.025 * (lfNoise(p * 19.0) - 0.5);
  float cliff = smoothstep(rim - 0.012, rim + 0.012, edge);
  return 0.22 + 0.34 * pow(slope, 1.6) + 0.22 * cliff + 0.03 * (h - rim);
}

float landforms(float h, vec2 p) {
  float angle = radians(uWindAngle);
  vec2 wind = vec2(cos(angle), sin(angle));
  if (uMesas > 0.001) h = mix(h, mesaShape(h, p), uMesas);
  if (uFaults > 0.001) h = mix(h, 0.5 + 0.1 * (h - 0.5) + 0.4 * faultBlocks(p), uFaults);
  if (uLopsided > 0.001) h = mix(h, 0.25 + 0.25 * h + 0.4 * lopsidedRidges(p, wind), uLopsided);
  if (uDunes > 0.001) h = mix(h, 0.3 + 0.12 * h + 0.3 * duneField(p, wind), uDunes);
  return clamp(h, 0.0, 1.0);
}

// Layers of uneven thickness and hardness: hard ones stand as cliffs, soft ones form benches.
float rockLayers(float h) {
  if (uTerraces <= 0.001) return h;
  float t = h * uTerraceSteps + 0.7 * (lfNoise(vec2(h * uTerraceSteps * 0.6, 3.7)) - 0.5);
  float layer = floor(t);
  float width = mix(0.5, 0.18, lfHash(vec2(layer, 11.0)));
  float stepped = layer + smoothstep(0.5 - width, 0.5 + width, fract(t));
  return clamp(mix(h, h + (stepped - t) / uTerraceSteps, uTerraces), 0.0, 1.0);
}
`;
