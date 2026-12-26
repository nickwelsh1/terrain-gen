import { Genotype } from '../../../src/ga/Genotype.js';
import { PRESETS } from '../../../src/config/presets.js';
import { MASK_TYPES, defaultParams } from './maskTypes.js';

let nextId = 1;

export const BLEND_MODES = [
  {
    id: 'replace', label: 'Replace',
    hint: 'Where the mask applies, this layer\'s height and colour replace what is below.',
  },
  {
    id: 'fill', label: 'Fill (smooth max)',
    hint: 'This layer fills the low parts of what is below, like sand settling into crevices.',
  },
  {
    id: 'add', label: 'Add relief',
    hint: 'This layer\'s height is added on top of what is below, and its colour is painted over it.',
  },
];

export function makeTerm(type, params = {}, invert = false) {
  if (!MASK_TYPES[type]) throw new Error(`Unknown mask type ${type}`);
  return { type, params: { ...defaultParams(type), ...params }, invert };
}

export function makeMask(terms = [], extra = {}) {
  return {
    terms,
    combine: 'and',
    invert: false,
    warp: 0,
    warpFreq: 6,
    seed: 3.7,
    shaderPreset: 'Cellular Cracks',
    shaderGenotype: null,
    ...extra,
  };
}

export function ensureMaskShader(mask) {
  if (!mask.shaderGenotype) {
    mask.shaderGenotype = new Genotype({ ...PRESETS[mask.shaderPreset] });
  }
  return mask.shaderGenotype;
}

export function setMaskShaderPreset(mask, name) {
  mask.shaderPreset = name;
  mask.shaderGenotype = new Genotype({ ...PRESETS[name] });
}

export function makeLayer({
  name = 'Layer', preset = 'Soft Foothills', genes = {}, palette = 'Grey ramp',
  mask = null, blend = {}, visible = true,
} = {}) {
  return {
    id: nextId++,
    name,
    preset,
    visible,
    genotype: new Genotype({ ...PRESETS[preset], ...genes }),
    palette,
    mask: mask ?? makeMask(),
    blend: { mode: 'replace', amount: 1, amp: 1, offset: 0, smooth: 0.06, ...blend },
  };
}

export function setLayerPreset(layer, name) {
  const seed = layer.genotype.genes.seed;
  layer.preset = name;
  layer.genotype = new Genotype({ ...PRESETS[name], seed });
}

export const PRESET_NAMES = Object.keys(PRESETS);
