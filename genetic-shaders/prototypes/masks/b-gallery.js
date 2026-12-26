// Prototype B — Mask gallery: how two HEIGHTMAPS meet through each mask type.
// Base terrain = layer 1 (everywhere). Second terrain = layer 2, applied where the mask is white.
// Each card shows: the mask tinted red over the base terrain (to check the mask lands where it says),
// and the resulting combined heightmap (white = high).
import { MaskStackRenderer } from './lib/MaskStackRenderer.js';
import { MASK_TYPES, describeMask } from './lib/maskTypes.js';
import { makeLayer, makeMask, makeTerm, PRESET_NAMES, setLayerPreset } from './lib/layers.js';
import { el, genotypeEditor, blendEditor, maskEditor, select, slider, checkbox, showError } from './lib/ui.js';

// Sensible defaults per type so every card shows something meaningful.
const CARD_DEFAULTS = {
  split: { angle: 30, pos: 0.5, feather: 0.03 },
  radial: { radius: 0.32, feather: 0.1 },
  ramp: { angle: 90, start: 0.2, end: 0.8 },
  stripes: { angle: 20, count: 5, duty: 0.45, feather: 0.03 },
  altitude: { min: 0.5, max: 1.1, feather: 0.06 },
  slope: { min: 14, max: 40, feather: 6, smooth: 3.5 },
  curvature: { dir: 1, threshold: 0.12, feather: 0.25, radius: 3.5 },
  aspect: { dir: 90, width: 65, feather: 0.2, smooth: 4 },
  shader: { low: 0.55, high: 1.05, soft: 0.03 },
};

try {
  const renderer = new MaskStackRenderer({ size: 384, interactive: false });

  const base = makeLayer({ name: 'Base terrain', preset: 'Runevision Eroded Peaks', palette: 'Grey ramp' });
  const overlay = makeLayer({
    name: 'Second terrain', preset: 'Warped Continents', palette: 'Grey ramp', genes: { seed: 77 },
    blend: { mode: 'replace', amp: 1, offset: 0 },
  });

  // One mask spec per card, kept so edits persist while browsing.
  const cards = Object.keys(MASK_TYPES).map((type) => ({
    type,
    mask: makeMask([makeTerm(type, CARD_DEFAULTS[type])], { warp: 0.0 }),
    maskCanvas: el('canvas', { class: 'thumb' }), // mask tinted over the base terrain
    resultCanvas: el('canvas', { class: 'thumb' }), // combined heightmap
  }));
  let selected = cards[0];
  const bigPure = el('canvas', { class: 'thumb' });
  const bigMask = el('canvas', { class: 'thumb' });
  const bigResult = el('canvas', { class: 'thumb' });
  let shaded = false;

  function renderCard(card, mCanvas, rCanvas, pureCanvas = null) {
    overlay.mask = card.mask;
    renderer.setLayers([base, overlay]);
    renderer.renderStack();
    renderer.finalToCanvas(mCanvas, { upTo: 0, maskLayer: overlay, heightView: true, shade: 0.5 });
    renderer.finalToCanvas(rCanvas, { heightView: true, shade: shaded ? 1 : 0 });
    if (pureCanvas) renderer.maskToCanvas(overlay, pureCanvas);
  }

  function renderAll() {
    cards.forEach((c) => renderCard(c, c.maskCanvas, c.resultCanvas));
    renderBig();
  }

  function renderBig() {
    renderCard(selected, bigMask, bigResult, bigPure);
    document.getElementById('summary').textContent = describeMask(selected.mask);
    // keep the small card in sync
    renderCard(selected, selected.maskCanvas, selected.resultCanvas);
  }

  // ----- gallery grid -----
  const gallery = document.getElementById('gallery');
  let lastGroup = null;
  for (const card of cards) {
    const def = MASK_TYPES[card.type];
    if (def.group !== lastGroup) {
      gallery.append(el('div', { class: 'group-title', text: def.group }));
      lastGroup = def.group;
    }
    card.node = el('div', {
      class: 'card',
      onclick: () => { selected = card; buildPanel(); markSelected(); renderBig(); },
    }, [
      el('div', { class: 'card__pair' }, [card.maskCanvas, card.resultCanvas]),
      el('h3', { text: def.label }),
      el('p', { text: def.hint }),
    ]);
    gallery.append(card.node);
  }
  const markSelected = () => cards.forEach((c) => c.node.classList.toggle('is-selected', c === selected));

  // ----- toolbar: base terrain + overlay chooser -----
  const toolbar = document.getElementById('toolbar');
  toolbar.append(
    select({
      label: 'Base terrain (layer 1)', value: base.preset, options: PRESET_NAMES.map((n) => [n, n]),
    }, (v) => { setLayerPreset(base, v); renderAll(); }),
    select({
      label: 'Second terrain (layer 2)', value: overlay.preset, options: PRESET_NAMES.map((n) => [n, n]),
    }, (v) => { setLayerPreset(overlay, v); buildPanel(); renderAll(); }),
    checkbox({
      label: 'Lit relief', checked: false,
      hint: 'Light the result so ridges and seams are easier to read. Off = pure heightmap.',
    }, (v) => { shaded = v; renderAll(); }),
    slider({
      label: 'Edge noise (all)', min: 0, max: 1, step: 0.01, value: 0,
      hint: 'Wobbles every mask boundary so edges look natural.',
    }, (v) => { cards.forEach((c) => { c.mask.warp = v; }); buildPanel(); renderAll(); }),
  );

  // ----- side panel: selected mask editor -----
  const panel = document.getElementById('panel');
  function buildPanel() {
    const def = MASK_TYPES[selected.type];
    panel.replaceChildren(
      el('h1', { text: 'B · Mask gallery' }),
      el('p', {
        class: 'lede',
        text: 'Click a card to edit it. Each card shows the mask in red over the base terrain, '
          + 'and the combined heightmap where the second terrain applies through the mask. '
          + 'Height, slope, ridge and direction masks measure the base terrain.',
      }),
      el('h2', { text: def.label }),
      el('div', { class: 'big' }, [
        el('figure', {}, [bigPure, el('figcaption', { text: 'Mask (white = second terrain)' })]),
        el('figure', {}, [bigMask, el('figcaption', { text: 'Mask over base terrain' })]),
        el('figure', { class: 'big__wide' }, [bigResult, el('figcaption', { text: 'Combined heightmap' })]),
      ]),
      el('p', { class: 'mask-summary', id: 'summary' }),
      el('h2', { text: 'Conditions' }),
      maskEditor(selected.mask, renderBig),
      el('h2', { text: 'Second terrain' }),
      genotypeEditor(overlay, renderAll, { colours: false }),
      el('h2', { text: 'How the heights meet' }),
      blendEditor(overlay, renderAll),
    );
  }

  buildPanel();
  markSelected();
  renderAll();
  window.__masks = { renderer, cards, base, overlay };
} catch (err) {
  console.error(err);
  showError(String(err?.stack || err));
}
