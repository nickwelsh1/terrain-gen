// Mask term catalogue — single source of truth for the mask prototypes.
// Generates: GLSL type ids (see shaders.js evalTerm), uniform packing, UI rows
// and the plain-language "Applies where..." summary.
//
// A mask is 1 where the layer applies and 0 where it does not.
// Terms are ANDed (multiplied) or ORed (max); each term can be inverted.

export const MAX_TERMS = 4;

const f2 = (v) => Number(v).toFixed(2);
const f0 = (v) => Math.round(Number(v));

export const MASK_TYPES = {
  split: {
    id: 1, group: 'Position', label: 'Split (half / half)',
    hint: 'A straight dividing line. The layer applies on one side of it.',
    params: [
      { key: 'angle', label: 'Direction', unit: '°', min: 0, max: 360, step: 1, def: 0 },
      { key: 'pos', label: 'Line position', min: 0, max: 1, step: 0.005, def: 0.5 },
      { key: 'feather', label: 'Feather', min: 0, max: 0.5, step: 0.005, def: 0.02 },
    ],
    describe: (p) => `on the far side of a line at ${f0(p.angle)}° (position ${f2(p.pos)})`,
  },
  radial: {
    id: 2, group: 'Position', label: 'Radial (circle)',
    hint: 'A circular patch. The layer applies inside the circle.',
    params: [
      { key: 'cx', label: 'Centre X', min: 0, max: 1, step: 0.005, def: 0.5 },
      { key: 'cy', label: 'Centre Y', min: 0, max: 1, step: 0.005, def: 0.5 },
      { key: 'radius', label: 'Radius', min: 0.02, max: 1, step: 0.005, def: 0.3 },
      { key: 'feather', label: 'Feather', min: 0, max: 0.5, step: 0.005, def: 0.08 },
    ],
    describe: (p) => `inside a circle of radius ${f2(p.radius)} at (${f2(p.cx)}, ${f2(p.cy)})`,
  },
  ramp: {
    id: 3, group: 'Position', label: 'Gradient ramp',
    hint: 'A smooth fade across the map. The layer fades in from the start line to the end line.',
    params: [
      { key: 'angle', label: 'Direction', unit: '°', min: 0, max: 360, step: 1, def: 0 },
      { key: 'start', label: 'Fade starts', min: 0, max: 1, step: 0.005, def: 0.25 },
      { key: 'end', label: 'Fade ends', min: 0, max: 1, step: 0.005, def: 0.75 },
    ],
    describe: (p) => `fading in along ${f0(p.angle)}° between ${f2(p.start)} and ${f2(p.end)}`,
  },
  stripes: {
    id: 4, group: 'Position', label: 'Stripes',
    hint: 'Repeating bands, mostly useful for debugging blends.',
    params: [
      { key: 'angle', label: 'Direction', unit: '°', min: 0, max: 360, step: 1, def: 0 },
      { key: 'count', label: 'Stripes', min: 1, max: 24, step: 1, def: 6 },
      { key: 'duty', label: 'Stripe width', min: 0.05, max: 0.95, step: 0.01, def: 0.5 },
      { key: 'feather', label: 'Feather', min: 0, max: 0.4, step: 0.005, def: 0.03 },
    ],
    describe: (p) => `in ${f0(p.count)} stripes at ${f0(p.angle)}°`,
  },
  altitude: {
    id: 5, group: 'Terrain', label: 'Height band',
    hint: 'Where the terrain below is between two heights (0 = lowest, 1 = highest).',
    params: [
      { key: 'min', label: 'From height', min: -0.2, max: 1.2, step: 0.005, def: 0.55 },
      { key: 'max', label: 'To height', min: -0.2, max: 1.2, step: 0.005, def: 1.1 },
      { key: 'feather', label: 'Feather', min: 0, max: 0.3, step: 0.005, def: 0.05 },
    ],
    describe: (p) => `height is between ${f2(p.min)} and ${f2(p.max)}`,
  },
  slope: {
    id: 6, group: 'Terrain', label: 'Slope band',
    hint: 'Where the ground steepness is between two angles. Measured at the current 3D relief.',
    params: [
      { key: 'min', label: 'From angle', unit: '°', min: 0, max: 90, step: 0.5, def: 20 },
      { key: 'max', label: 'To angle', unit: '°', min: 0, max: 90, step: 0.5, def: 45 },
      { key: 'feather', label: 'Feather', unit: '°', min: 0, max: 30, step: 0.5, def: 4 },
      { key: 'smooth', label: 'Smoothing', unit: '%', min: 0.2, max: 6, step: 0.1, def: 1.2, hint: 'Measure slope over this much of the map width. Higher ignores fine gullies.' },
    ],
    describe: (p) => `slope is between ${f0(p.min)}° and ${f0(p.max)}°`,
  },
  curvature: {
    id: 7, group: 'Terrain', label: 'Ridges / valleys',
    hint: 'Where the ground bulges outward (ridges) or curves inward (valleys and gullies).',
    params: [
      {
        key: 'dir', label: 'Select', type: 'select', def: 1,
        options: [[1, 'Ridges (convex)'], [-1, 'Valleys (concave)']],
      },
      { key: 'threshold', label: 'Strength needed', min: -0.5, max: 0.9, step: 0.01, def: 0.15 },
      { key: 'feather', label: 'Feather', min: 0.01, max: 0.6, step: 0.01, def: 0.2 },
      { key: 'radius', label: 'Detail size', unit: '%', min: 0.3, max: 8, step: 0.1, def: 1.5, hint: 'Compare each point to the ground this far around it.' },
    ],
    describe: (p) => `the ground is ${Number(p.dir) > 0 ? 'ridge-like (convex)' : 'valley-like (concave)'}`,
  },
  aspect: {
    id: 8, group: 'Terrain', label: 'Slope direction',
    hint: 'Where slopes face a compass direction (0° = right/east, 90° = up/north).',
    params: [
      { key: 'dir', label: 'Faces toward', unit: '°', min: 0, max: 360, step: 1, def: 90 },
      { key: 'width', label: 'Half width', unit: '°', min: 10, max: 180, step: 1, def: 70 },
      { key: 'feather', label: 'Feather', min: 0.01, max: 0.6, step: 0.01, def: 0.2 },
      { key: 'smooth', label: 'Smoothing', unit: '%', min: 0.2, max: 8, step: 0.1, def: 2, hint: 'Measure direction over this much of the map width.' },
    ],
    describe: (p) => `slopes face ${f0(p.dir)}° (±${f0(p.width)}°)`,
  },
  shader: {
    id: 9, group: 'Shader', label: 'Shader as mask',
    hint: 'Any shader\'s height output, cut with levels. Cellular shaders give patchy regions.',
    params: [
      { key: 'low', label: 'Levels low', min: -0.1, max: 1.1, step: 0.005, def: 0.55 },
      { key: 'high', label: 'Levels high', min: -0.1, max: 1.2, step: 0.005, def: 1.05 },
      { key: 'soft', label: 'Softness', min: 0, max: 0.3, step: 0.005, def: 0.03 },
    ],
    describe: () => 'the mask shader is inside its levels',
  },
};

export function defaultParams(type) {
  const out = {};
  for (const p of MASK_TYPES[type].params) out[p.key] = p.def;
  return out;
}

// Plain-language one-liner, e.g. "Applies where: slope is between 20° and 45° AND height is between ..."
export function describeMask(mask) {
  const terms = (mask?.terms ?? []).filter((t) => MASK_TYPES[t.type]);
  if (terms.length === 0) return 'Applies everywhere.';
  const join = mask.combine === 'or' ? ' OR ' : ' AND ';
  const parts = terms.map((t) => {
    const text = MASK_TYPES[t.type].describe({ ...defaultParams(t.type), ...t.params });
    return t.invert ? `NOT (${text})` : text;
  });
  const body = parts.join(join);
  return mask.invert ? `Applies everywhere EXCEPT where ${body}.` : `Applies where ${body}.`;
}

// Packs a mask spec into flat arrays for shader uniforms.
export function packMask(mask) {
  const terms = (mask?.terms ?? []).filter((t) => MASK_TYPES[t.type]).slice(0, MAX_TERMS);
  const types = new Array(MAX_TERMS).fill(0);
  const inv = new Array(MAX_TERMS).fill(0);
  const params = Array.from({ length: MAX_TERMS }, () => [0, 0, 0, 0]);
  terms.forEach((t, i) => {
    const def = MASK_TYPES[t.type];
    types[i] = def.id;
    inv[i] = t.invert ? 1 : 0;
    def.params.forEach((pd, k) => {
      const v = t.params?.[pd.key];
      params[i][k] = Number.isFinite(Number(v)) ? Number(v) : pd.def;
    });
  });
  return {
    count: terms.length,
    types,
    inv,
    params,
    combineOr: mask?.combine === 'or' ? 1 : 0,
    invert: mask?.invert ? 1 : 0,
    warp: Number(mask?.warp ?? 0),
    warpFreq: Number(mask?.warpFreq ?? 6),
    seed: Number(mask?.seed ?? 3.7),
    usesShader: terms.some((t) => t.type === 'shader'),
  };
}
