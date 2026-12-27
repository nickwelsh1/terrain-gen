// Small DOM helpers shared by the three mask prototypes.
import { MASK_TYPES, MAX_TERMS, defaultParams, describeMask } from './maskTypes.js';
import { PALETTES } from './palettes.js';
import {
  BLEND_MODES, PRESET_NAMES, makeTerm, setLayerPreset, setMaskShaderPreset, ensureMaskShader,
} from './layers.js';

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) {
    if (c !== null && c !== undefined) node.append(c);
  }
  return node;
}

// replaceChildren that ignores null / false entries.
function fill(node, items) {
  node.replaceChildren(...items.filter((c) => c !== null && c !== undefined && c !== false));
}

export function slider({ label, min, max, step, value, unit = '', hint = '' }, onInput) {
  const out = el('output', { text: fmt(value, step) + unit });
  const input = el('input', { type: 'range', min, max, step, value });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = fmt(v, step) + unit;
    onInput(v);
  });
  return el('label', { class: 'row', title: hint }, [el('span', { text: label }), input, out]);
}

function fmt(v, step) {
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return Number(v).toFixed(dec);
}

export function select({ label, options, value, hint = '' }, onChange) {
  const sel = el('select');
  for (const [val, text] of options) {
    const o = el('option', { value: val, text });
    if (String(val) === String(value)) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  return el('label', { class: 'row', title: hint }, [el('span', { text: label }), sel, el('span')]);
}

export function checkbox({ label, checked, hint = '' }, onChange) {
  const cb = el('input', { type: 'checkbox' });
  cb.checked = !!checked;
  cb.addEventListener('change', () => onChange(cb.checked));
  return el('label', { class: 'check', title: hint }, [cb, el('span', { text: label })]);
}

// Shader (genotype) macro controls for one layer.
export function genotypeEditor(layer, onChange, { colours = true } = {}) {
  const wrap = el('div', { class: 'group' });
  const build = () => {
    fill(wrap, [
      select({
        label: 'Shader', value: layer.preset,
        options: PRESET_NAMES.map((n) => [n, n]),
        hint: 'Which shader preset generates this layer\'s terrain.',
      }, (v) => { setLayerPreset(layer, v); build(); onChange(); }),
      slider({ label: 'Seed', min: 0, max: 1000, step: 0.1, value: layer.genotype.genes.seed }, (v) => {
        layer.genotype.genes.seed = v; onChange();
      }),
      slider({ label: 'Frequency', min: 0.5, max: 16, step: 0.05, value: layer.genotype.genes.frequency }, (v) => {
        layer.genotype.genes.frequency = v; layer.genotype.validate(); onChange();
      }),
      slider({ label: 'Contrast', min: 0.5, max: 2.5, step: 0.01, value: layer.genotype.genes.contrast }, (v) => {
        layer.genotype.genes.contrast = v; onChange();
      }),
      !colours ? null : select({
        label: 'Colours', value: layer.palette,
        options: Object.keys(PALETTES).map((n) => [n, n]),
        hint: 'Colour ramp applied to this layer\'s height.',
      }, (v) => { layer.palette = v; onChange(); }),
    ]);
  };
  build();
  return wrap;
}

export function blendEditor(layer, onChange) {
  const b = layer.blend;
  const wrap = el('div', { class: 'group' });
  const build = () => {
    const mode = BLEND_MODES.find((m) => m.id === b.mode);
    fill(wrap, [
      select({
        label: 'Blend', value: b.mode, options: BLEND_MODES.map((m) => [m.id, m.label]),
      }, (v) => { b.mode = v; build(); onChange(); }),
      el('p', { class: 'note', text: mode?.hint ?? '' }),
      slider({ label: 'Amount', min: 0, max: 1, step: 0.01, value: b.amount }, (v) => { b.amount = v; onChange(); }),
      slider({ label: 'Height scale', min: 0, max: 1.5, step: 0.01, value: b.amp }, (v) => { b.amp = v; onChange(); }),
      b.mode === 'add' ? null : slider({ label: 'Height offset', min: -0.5, max: 1, step: 0.01, value: b.offset }, (v) => { b.offset = v; onChange(); }),
      b.mode === 'fill' ? slider({ label: 'Fill smoothing', min: 0.005, max: 0.3, step: 0.005, value: b.smooth }, (v) => { b.smooth = v; onChange(); }) : null,
    ]);
  };
  build();
  return wrap;
}

// Full mask editor: conditions list + combine / invert / edge noise + plain summary.
export function maskEditor(mask, onChange, { allowedTypes = Object.keys(MASK_TYPES) } = {}) {
  const wrap = el('div', { class: 'group mask-editor' });
  const summary = el('p', { class: 'mask-summary' });
  const refreshSummary = () => { summary.textContent = describeMask(mask); };

  const build = () => {
    const termsEl = el('div', { class: 'terms' });
    mask.terms.forEach((term, idx) => termsEl.append(termRow(term, idx)));

    const addSel = el('select', { class: 'add-term' }, [
      el('option', { value: '', text: '+ Add condition…' }),
      ...allowedTypes.map((t) => el('option', { value: t, text: `${MASK_TYPES[t].group}: ${MASK_TYPES[t].label}` })),
    ]);
    addSel.addEventListener('change', () => {
      if (!addSel.value || mask.terms.length >= MAX_TERMS) { addSel.value = ''; return; }
      mask.terms.push(makeTerm(addSel.value));
      if (addSel.value === 'shader') ensureMaskShader(mask);
      build(); onChange();
    });

    fill(wrap, [
      summary,
      termsEl,
      mask.terms.length < MAX_TERMS ? addSel : el('p', { class: 'note', text: `Up to ${MAX_TERMS} conditions.` }),
      mask.terms.length > 1 ? select({
        label: 'Combine', value: mask.combine,
        options: [['and', 'ALL conditions (AND)'], ['or', 'ANY condition (OR)']],
      }, (v) => { mask.combine = v; refreshSummary(); onChange(); }) : null,
      checkbox({
        label: 'Invert mask (apply everywhere else)', checked: mask.invert,
        hint: 'Swap where the layer applies and where it does not.',
      }, (v) => { mask.invert = v; refreshSummary(); onChange(); }),
      slider({
        label: 'Edge noise', min: 0, max: 1, step: 0.01, value: mask.warp,
        hint: 'Wobbles every threshold with noise so the boundary looks natural instead of a clean contour.',
      }, (v) => { mask.warp = v; onChange(); }),
      mask.warp > 0 ? slider({ label: 'Noise scale', min: 1, max: 24, step: 0.5, value: mask.warpFreq }, (v) => { mask.warpFreq = v; onChange(); }) : null,
    ]);
    refreshSummary();
  };

  const termRow = (term, idx) => {
    const def = MASK_TYPES[term.type];
    const body = el('div', { class: 'term__body' });
    def.params.forEach((pd) => {
      const value = term.params[pd.key] ?? pd.def;
      if (pd.type === 'select') {
        body.append(select({ label: pd.label, value, options: pd.options }, (v) => {
          term.params[pd.key] = Number(v); refreshSummary(); onChange();
        }));
      } else {
        body.append(slider({ ...pd, value }, (v) => {
          term.params[pd.key] = v; refreshSummary(); onChange();
        }));
      }
    });
    if (term.type === 'shader') {
      body.append(select({
        label: 'Mask shader', value: mask.shaderPreset, options: PRESET_NAMES.map((n) => [n, n]),
      }, (v) => { setMaskShaderPreset(mask, v); onChange(); }));
      const g = ensureMaskShader(mask);
      body.append(slider({ label: 'Mask seed', min: 0, max: 1000, step: 0.1, value: g.genes.seed }, (v) => {
        g.genes.seed = v; onChange();
      }));
      body.append(slider({ label: 'Mask frequency', min: 0.5, max: 16, step: 0.05, value: g.genes.frequency }, (v) => {
        g.genes.frequency = v; g.validate(); onChange();
      }));
    }
    const head = el('div', { class: 'term__head' }, [
      el('strong', { text: def.label }),
      checkbox({ label: 'NOT', checked: term.invert, hint: 'Invert just this condition.' }, (v) => {
        term.invert = v; refreshSummary(); onChange();
      }),
      el('button', {
        type: 'button', class: 'icon-btn', title: 'Remove condition', text: '✕',
        onclick: () => { mask.terms.splice(idx, 1); build(); onChange(); },
      }),
    ]);
    return el('div', { class: 'term', title: def.hint }, [head, el('p', { class: 'note', text: def.hint }), body]);
  };

  build();
  return wrap;
}

export function viewControls(renderer, { maskLayerChoices = null } = {}) {
  const wrap = el('div', { class: 'toolbar' });
  const modeBtns = ['2d', '3d'].map((m) => el('button', {
    type: 'button', class: m === renderer.view.mode ? 'btn is-on' : 'btn', text: m.toUpperCase(),
    onclick: () => {
      renderer.setView({ mode: m });
      modeBtns.forEach((b) => b.classList.toggle('is-on', b.textContent.toLowerCase() === m));
    },
  }));
  wrap.append(el('div', { class: 'seg' }, modeBtns));
  wrap.append(select({
    label: '', value: renderer.view.maskStyle,
    options: [[0, 'Mask: off'], [1, 'Mask: overlay'], [2, 'Mask: only']],
    hint: 'Show where the selected layer\'s mask applies.',
  }, (v) => renderer.setView({ maskStyle: Number(v) })));
  wrap.append(slider({ label: 'Relief', min: 0.05, max: 0.8, step: 0.01, value: renderer.view.relief }, (v) => {
    renderer.setView({ relief: v }); renderer.invalidate();
  }));
  wrap.append(slider({ label: 'Shading', min: 0, max: 1, step: 0.05, value: renderer.view.shade }, (v) => renderer.setView({ shade: v })));
  void maskLayerChoices;
  return wrap;
}

export function showError(message) {
  document.body.prepend(el('pre', { class: 'fatal', text: message }));
}
