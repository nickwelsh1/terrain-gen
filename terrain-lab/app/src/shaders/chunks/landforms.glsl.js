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

// Voronoi blocks, each lifted and tilted its own way, with a shallow groove along the faults.
float faultBlocks(vec2 p) {
  // ragged, not ruled, fault lines
  vec2 q = p / max(uFaultSize, 0.05) + 0.22 * (vec2(lfNoise(p * 4.0), lfNoise(p * 4.0 + 23.0)) - 0.5);
  vec2 cell = floor(q);
  float d1 = 9.0, d2 = 9.0, o1 = 0.0, o2 = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = cell + vec2(float(x), float(y));
      vec2 site = c + vec2(lfHash(c), lfHash(c + 19.0));
      vec2 away = q - site;
      float d = length(away);
      float offset = lfHash(c + 7.0) - 0.5
        + dot(away, vec2(lfHash(c + 31.0), lfHash(c + 43.0)) - 0.5) * 0.6;
      if (d < d1) { d2 = d1; o2 = o1; d1 = d; o1 = offset; }
      else if (d < d2) { d2 = d; o2 = offset; }
    }
  }
  float inside = smoothstep(0.0, 0.12, d2 - d1);
  return mix(0.5 * (o1 + o2), o1, inside) - 0.02 * (1.0 - inside);
}

// Long gentle dip slope, short steep scarp.
float scarpProfile(float q, float gentle) {
  float s = fract(q);
  return s < gentle ? s / gentle : 1.0 - smoothstep(0.0, 1.0, (s - gentle) / (1.0 - gentle));
}

float duneField(vec2 p, vec2 wind) {
  vec2 side = vec2(-wind.y, wind.x);
  float spacing = max(uDuneSpacing, 0.05);
  vec2 q = vec2(dot(p, wind), dot(p, side)) / spacing;
  float bend = lfNoise(vec2(q.y * 0.7, q.x * 0.3)) + 0.5 * lfNoise(vec2(q.y * 1.9, q.x * 0.6));
  float big = scarpProfile(q.x + 0.9 * bend, 0.68) * (0.45 + 0.55 * lfNoise(q * 0.8 + 5.0));
  float small = scarpProfile(q.x * 2.3 + q.y * 0.9 + 1.4 * lfNoise(q * 1.7), 0.7) * lfNoise(q * 1.3 + 11.0);
  return big + 0.28 * small;
}

float landforms(float h, vec2 p) {
  float angle = radians(uWindAngle);
  vec2 wind = vec2(cos(angle), sin(angle));
  if (uFaults > 0.001) h += uFaults * 0.4 * faultBlocks(p);
  if (uLopsided > 0.001) {
    float q = dot(p, wind) * 1.1 + 0.6 * lfNoise(p * 1.3) + 0.2 * lfNoise(p * 3.1);
    h += uLopsided * 0.35 * (scarpProfile(q, 0.8) - 0.5);
  }
  if (uDunes > 0.001) h = mix(h, 0.3 + 0.3 * h + 0.22 * duneField(p, wind), uDunes);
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
