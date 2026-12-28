// Turns raw probe readback (MaskStackRenderer.probe) into plain-language reasons.
import { MASK_TYPES, defaultParams } from './maskTypes.js';

const f2 = (v) => Number(v).toFixed(2);
const f0 = (v) => Math.round(Number(v));

// What was measured at this pixel, next to what the condition wanted.
const MEASURE = {
  split: (m, p) => `position ${f2(m)} along ${f0(p.angle)}° (line at ${f2(p.pos)})`,
  radial: (m, p) => `${f2(m)} from the centre (radius ${f2(p.radius)})`,
  ramp: (m, p) => `position ${f2(m)} (fades in ${f2(p.start)}–${f2(p.end)})`,
  stripes: (m, p) => `${f2(m)} of the way through a stripe (stripe width ${f2(p.duty)})`,
  altitude: (m, p) => `height ${f2(m)} (wanted ${f2(p.min)}–${f2(p.max)})`,
  slope: (m, p) => `slope ${f0(m)}° (wanted ${f0(p.min)}–${f0(p.max)}°)`,
  curvature: (m, p) => `${Number(p.dir) > 0 ? 'ridge' : 'valley'}-ness ${m.toFixed(2)} (needs about ${f2(p.threshold)} or more)`,
  aspect: (m, p, extra) => `slope faces ${f0(m)}° (wanted ${f0(p.dir)}° ±${f0(p.width)}°)`
    + (extra < 0.5 ? ' — ground is too flat to have a direction' : ''),
  shader: (m, p) => `mask shader level ${f2(m)} (wanted ${f2(p.low)}–${f2(p.high)})`,
};

export function explainTerm(term, reading) {
  const def = MASK_TYPES[term.type];
  const params = { ...defaultParams(term.type), ...term.params };
  const text = MEASURE[term.type](reading.measure, params, reading.extra);
  return {
    label: def.label,
    text: term.invert ? `NOT: ${text}` : text,
    value: reading.post, // 0..1 after NOT
    ok: reading.post >= 0.5,
  };
}

// One layer at one point: the per-condition breakdown + a one-sentence verdict.
export function explainLayer(layer, reading) {
  const terms = (layer.mask.terms ?? []).filter((t) => MASK_TYPES[t.type]).slice(0, reading.terms.length);
  const rows = terms.map((t, i) => explainTerm(t, reading.terms[i]));
  const isOr = layer.mask.combine === 'or';
  const amount = layer.blend.amount;
  const effective = reading.mask * amount;
  let verdict;
  if (rows.length === 0) {
    verdict = 'No conditions, so this layer applies everywhere.';
  } else {
    const failing = rows.filter((r) => !r.ok);
    const passing = rows.filter((r) => r.ok);
    const on = reading.mask >= 0.5;
    if (layer.mask.invert) {
      verdict = on
        ? 'The conditions are NOT all met here, and the mask is inverted, so the layer applies.'
        : 'The conditions are met here, but the mask is inverted, so the layer is kept out.';
    } else if (on) {
      verdict = isOr
        ? `Applies because "${passing[0]?.label}" holds (any one is enough).`
        : 'Applies because every condition holds here.';
    } else {
      verdict = isOr
        ? 'Does not apply: none of the conditions hold here.'
        : `Does not apply because ${failing.map((r) => `"${r.label}"`).join(' and ')} ${failing.length > 1 ? 'fail' : 'fails'} here.`;
    }
  }
  return { rows, verdict, mask: reading.mask, effective, edgeNoise: reading.warp };
}
