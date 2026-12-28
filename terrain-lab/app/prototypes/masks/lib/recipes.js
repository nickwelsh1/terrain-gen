// Recipes and stack (de)serialisation.
//
// A recipe is plain JSON describing ONE layer: shader + palette + mask + blend.
// A saved stack is { format, version, relief, layers: [recipe, ...] }.
// Because both are data, recipes can be shared, diffed, and later become genes
// for the target matcher.
import { MASK_TYPES } from './maskTypes.js';
import { PALETTES } from './palettes.js';
import {
  makeLayer, makeMask, makeTerm, ensureMaskShader, PRESET_NAMES,
} from './layers.js';
import { Genotype } from '../../../src/ga/Genotype.js';
import { PRESETS } from '../../../src/config/presets.js';

export const FORMAT = 'genetic-shaders/mask-stack';
export const VERSION = 1;

const term = (type, params, invert = false) => ({ type, params, invert });

// Geology-named recipes. Thresholds are tuned against the base terrain in
// d-editor.js (height median ~0.50, p95 ~0.69; slope median ~23°, p95 ~44°).
export const RECIPE_GROUPS = [
  {
    group: 'Bedrock, cliffs & ridges',
    recipes: [
      {
        name: 'Exposed bedrock & cliffs', preset: 'Jagged Ridges', palette: 'Alpine rock',
        genes: { seed: 52, frequency: 7 },
        mask: { terms: [term('slope', { min: 34, max: 90, feather: 5, smooth: 1.2 })], warp: 0.3, warpFreq: 7 },
        blend: { mode: 'add', amp: 0.06 },
      },
      {
        name: 'Arêtes & ridge crests', preset: 'Jagged Ridges', palette: 'Alpine rock',
        genes: { seed: 77, frequency: 9 },
        mask: {
          terms: [
            term('curvature', { dir: 1, threshold: 0.14, feather: 0.2, radius: 2.5 }),
            term('altitude', { min: 0.5, max: 1.2, feather: 0.05 }),
          ],
          warp: 0.25, warpFreq: 6,
        },
        blend: { mode: 'add', amp: 0.05 },
      },
    ],
  },
  {
    group: 'Volcanic',
    recipes: [
      {
        name: 'Volcanic ash field', preset: 'Soft Foothills', palette: 'Volcanic ash',
        genes: { seed: 301, frequency: 4 },
        mask: { terms: [term('radial', { cx: 0.5, cy: 0.5, radius: 0.28, feather: 0.1 })], warp: 0.5, warpFreq: 4 },
        blend: { mode: 'add', amp: 0.05 },
      },
    ],
  },
  {
    group: 'Scree, boulders & gullies',
    recipes: [
      {
        name: 'Scree & talus', preset: 'Cellular Cracks', palette: 'Scree / talus',
        genes: { seed: 3, frequency: 9, contrast: 1.1 },
        mask: {
          terms: [
            term('slope', { min: 27, max: 52, feather: 6, smooth: 1.2 }),
            term('altitude', { min: -0.2, max: 0.56, feather: 0.06 }),
          ],
          warp: 0.35, warpFreq: 5,
        },
        blend: { mode: 'add', amp: 0.05 },
      },
      {
        name: 'Boulder field', preset: 'Cellular Cracks', palette: 'Scree / talus',
        genes: { seed: 144, frequency: 15 },
        mask: {
          terms: [
            term('slope', { min: 12, max: 30, feather: 5, smooth: 1.5 }),
            term('altitude', { min: 0.36, max: 0.58, feather: 0.05 }),
          ],
          warp: 0.4, warpFreq: 6,
        },
        blend: { mode: 'add', amp: 0.04 },
      },
      {
        name: 'Gullies & couloirs', preset: 'Cellular Cracks', palette: 'Volcanic ash',
        genes: { seed: 8, frequency: 4 },
        mask: {
          terms: [
            term('curvature', { dir: -1, threshold: 0.1, feather: 0.2, radius: 3 }),
            term('slope', { min: 24, max: 90, feather: 6, smooth: 1.2 }),
          ],
          warp: 0.2, warpFreq: 6,
        },
        blend: { mode: 'add', amp: 0.03 },
      },
    ],
  },
  {
    group: 'Snow, ice & glacial',
    recipes: [
      {
        name: 'Snowfields', preset: 'Soft Foothills', palette: 'Snow',
        genes: { seed: 91, frequency: 5 },
        mask: {
          terms: [
            term('altitude', { min: 0.56, max: 1.2, feather: 0.05 }),
            term('slope', { min: 0, max: 40, feather: 8, smooth: 1.2 }),
          ],
          warp: 0.35, warpFreq: 4,
        },
        blend: { mode: 'add', amp: 0.06 },
      },
      {
        name: 'Moraine benches', preset: 'Cellular Cracks', palette: 'Scree / talus',
        genes: { seed: 61, frequency: 11 },
        mask: {
          terms: [
            term('altitude', { min: 0.42, max: 0.6, feather: 0.04 }),
            term('slope', { min: 0, max: 16, feather: 5, smooth: 2 }),
          ],
          warp: 0.4, warpFreq: 5,
        },
        blend: { mode: 'add', amp: 0.03 },
      },
    ],
  },
  {
    group: 'Soil & vegetation',
    recipes: [
      {
        name: 'Alpine turf', preset: 'Soft Foothills', palette: 'Alpine turf',
        genes: { seed: 233, frequency: 8 },
        mask: {
          terms: [
            term('altitude', { min: 0.2, max: 0.5, feather: 0.05 }),
            term('slope', { min: 0, max: 24, feather: 6, smooth: 1.2 }),
          ],
          warp: 0.4, warpFreq: 6,
        },
        blend: { mode: 'add', amp: 0.03 },
      },
      {
        name: 'Montane forest', preset: 'Soft Foothills', palette: 'Forest',
        genes: { seed: 412, frequency: 14 },
        mask: {
          terms: [
            term('altitude', { min: 0.1, max: 0.4, feather: 0.05 }),
            term('slope', { min: 0, max: 28, feather: 6, smooth: 1.2 }),
          ],
          warp: 0.45, warpFreq: 7,
        },
        blend: { mode: 'add', amp: 0.02 },
      },
    ],
  },
  {
    group: 'Valleys & margins',
    recipes: [
      {
        name: 'Valley sediment', preset: 'Soft Foothills', palette: 'Valley sediment',
        genes: { seed: 15, frequency: 3 },
        mask: { terms: [term('altitude', { min: -0.2, max: 0.36, feather: 0.05 })], warp: 0.3, warpFreq: 6 },
        blend: { mode: 'fill', amp: 0.2, offset: 0.1, smooth: 0.05 },
      },
      {
        name: 'Alluvial fan & floodplain', preset: 'Soft Foothills', palette: 'Sand',
        genes: { seed: 27, frequency: 3 },
        mask: {
          terms: [
            term('altitude', { min: -0.2, max: 0.36, feather: 0.04 }),
            term('slope', { min: 0, max: 14, feather: 4, smooth: 2.5 }),
          ],
          warp: 0.35, warpFreq: 5,
        },
        blend: { mode: 'add', amp: 0.02 },
      },
    ],
  },
];

export const ALL_RECIPES = RECIPE_GROUPS.flatMap((g) => g.recipes);

// ----- recipe <-> layer ---------------------------------------------------

export function layerFromRecipe(recipe) {
  const mask = makeMask(
    (recipe.mask?.terms ?? []).map((t) => makeTerm(t.type, t.params, !!t.invert)),
    {
      combine: recipe.mask?.combine === 'or' ? 'or' : 'and',
      invert: !!recipe.mask?.invert,
      warp: recipe.mask?.warp ?? 0,
      warpFreq: recipe.mask?.warpFreq ?? 6,
      seed: recipe.mask?.seed ?? 3.7,
      shaderPreset: recipe.mask?.shaderPreset ?? 'Cellular Cracks',
    },
  );
  if (recipe.mask?.shaderGenes) {
    mask.shaderGenotype = new Genotype({ ...PRESETS[mask.shaderPreset], ...recipe.mask.shaderGenes });
  } else if (mask.terms.some((t) => t.type === 'shader')) {
    ensureMaskShader(mask);
  }
  return makeLayer({
    name: recipe.name, preset: recipe.preset, palette: recipe.palette,
    genes: recipe.genes, mask, blend: recipe.blend, visible: recipe.visible !== false,
  });
}

export function recipeFromLayer(layer) {
  const m = layer.mask;
  const usesShader = m.terms.some((t) => t.type === 'shader');
  return {
    name: layer.name,
    preset: layer.preset,
    palette: layer.palette,
    visible: layer.visible,
    genes: { ...layer.genotype.genes },
    mask: {
      terms: m.terms.map((t) => ({ type: t.type, params: { ...t.params }, invert: !!t.invert })),
      combine: m.combine,
      invert: !!m.invert,
      warp: m.warp,
      warpFreq: m.warpFreq,
      seed: m.seed,
      shaderPreset: m.shaderPreset,
      ...(usesShader ? { shaderGenes: { ...ensureMaskShader(m).genes } } : {}),
    },
    blend: { ...layer.blend },
  };
}

// ----- stack <-> JSON -----------------------------------------------------

export function serializeStack(layers, { relief }) {
  return {
    format: FORMAT,
    version: VERSION,
    relief,
    layers: layers.map(recipeFromLayer),
  };
}

// Validates untrusted JSON and returns { layers, relief, warnings }. Never throws on a
// bad individual layer; it skips it and says why, so one typo does not lose a whole stack.
export function parseStack(json) {
  const warnings = [];
  let data = json;
  if (typeof json === 'string') {
    try { data = JSON.parse(json); } catch (err) { throw new Error(`Not valid JSON: ${err.message}`); }
  }
  if (!data || typeof data !== 'object') throw new Error('Expected a JSON object.');
  // A bare recipe (one layer) is accepted too.
  if (data.format !== FORMAT && data.preset) data = { format: FORMAT, version: VERSION, layers: [data] };
  if (data.format !== FORMAT) throw new Error(`Not a mask stack file (expected format "${FORMAT}").`);
  if (!Array.isArray(data.layers) || data.layers.length === 0) throw new Error('The file has no layers.');
  if (data.version > VERSION) warnings.push(`File version ${data.version} is newer than this editor (${VERSION}).`);

  const layers = [];
  data.layers.slice(0, 12).forEach((raw, i) => {
    const label = `Layer ${i + 1}${raw?.name ? ` (${raw.name})` : ''}`;
    try {
      const recipe = sanitiseRecipe(raw, label, warnings);
      layers.push(layerFromRecipe(recipe));
    } catch (err) {
      warnings.push(`${label} skipped: ${err.message}`);
    }
  });
  if (layers.length === 0) throw new Error(`No usable layers in the file. ${warnings.join(' ')}`.trim());
  const relief = Number.isFinite(data.relief) ? Math.min(0.8, Math.max(0.05, data.relief)) : null;
  return { layers, relief, warnings };
}

function sanitiseRecipe(raw, label, warnings) {
  if (!raw || typeof raw !== 'object') throw new Error('not an object');
  if (!PRESET_NAMES.includes(raw.preset)) throw new Error(`unknown shader preset "${raw.preset}"`);
  const out = {
    name: String(raw.name ?? 'Layer').slice(0, 60),
    preset: raw.preset,
    palette: raw.palette in PALETTES ? raw.palette : 'Grey ramp',
    visible: raw.visible !== false,
    genes: raw.genes && typeof raw.genes === 'object' ? raw.genes : {},
    blend: raw.blend && typeof raw.blend === 'object' ? raw.blend : {},
    mask: { ...(raw.mask ?? {}), terms: [] },
  };
  if (raw.palette && !(raw.palette in PALETTES)) warnings.push(`${label}: unknown palette "${raw.palette}", using Grey ramp.`);
  for (const t of raw.mask?.terms ?? []) {
    if (!MASK_TYPES[t?.type]) { warnings.push(`${label}: dropped unknown condition "${t?.type}".`); continue; }
    out.mask.terms.push({ type: t.type, params: t.params ?? {}, invert: !!t.invert });
  }
  if (out.mask.terms.length > 4) {
    warnings.push(`${label}: only the first 4 conditions are used.`);
    out.mask.terms = out.mask.terms.slice(0, 4);
  }
  return out;
}
