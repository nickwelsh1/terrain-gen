// Prototype C — Biome stack: layers of shader + mask + blend, bottom to top.
// Each upper layer's mask reads the composite BELOW it, so "snow where high and gentle"
// means exactly what you see underneath. One rule, no "source step" menu.
import { MaskStackRenderer } from './lib/MaskStackRenderer.js';
import { describeMask } from './lib/maskTypes.js';
import { makeLayer, makeMask, makeTerm } from './lib/layers.js';
import { el, genotypeEditor, blendEditor, maskEditor, viewControls, showError } from './lib/ui.js';

// Biome recipes: shader preset + palette + mask recipe + blend. Designed to be saved/shared later.
const RECIPES = {
  'Scree & talus': () => makeLayer({
    name: 'Scree & talus', preset: 'Cellular Cracks', palette: 'Scree / talus',
    genes: { frequency: 9, contrast: 1.1 },
    mask: makeMask([
      makeTerm('slope', { min: 27, max: 52, feather: 6 }),
      makeTerm('altitude', { min: -0.2, max: 0.56, feather: 0.06 }),
    ], { warp: 0.35, warpFreq: 5 }),
    blend: { mode: 'add', amp: 0.05 },
  }),
  'Snowfields': () => makeLayer({
    name: 'Snowfields', preset: 'Soft Foothills', palette: 'Snow',
    genes: { seed: 91, frequency: 5 },
    mask: makeMask([
      makeTerm('altitude', { min: 0.56, max: 1.2, feather: 0.05 }),
      makeTerm('slope', { min: 0, max: 40, feather: 8 }),
    ], { warp: 0.35, warpFreq: 4 }),
    blend: { mode: 'add', amp: 0.06 },
  }),
  'Alpine turf': () => makeLayer({
    name: 'Alpine turf', preset: 'Soft Foothills', palette: 'Alpine turf',
    genes: { seed: 233, frequency: 8 },
    mask: makeMask([
      makeTerm('altitude', { min: 0.2, max: 0.5, feather: 0.05 }),
      makeTerm('slope', { min: 0, max: 24, feather: 6 }),
    ], { warp: 0.4, warpFreq: 6 }),
    blend: { mode: 'add', amp: 0.03 },
  }),
  'Valley sediment': () => makeLayer({
    name: 'Valley sediment', preset: 'Soft Foothills', palette: 'Valley sediment',
    genes: { seed: 15, frequency: 3 },
    mask: makeMask([makeTerm('altitude', { min: -0.2, max: 0.36, feather: 0.05 })], { warp: 0.3 }),
    blend: { mode: 'fill', amp: 0.2, offset: 0.1, smooth: 0.05 },
  }),
  'Gully patches': () => makeLayer({
    name: 'Gully patches', preset: 'Cellular Cracks', palette: 'Volcanic ash',
    genes: { seed: 8, frequency: 4 },
    mask: makeMask([makeTerm('curvature', { dir: -1, threshold: 0.1, feather: 0.2, radius: 3 })], { warp: 0.2 }),
    blend: { mode: 'add', amp: 0.03 },
  }),
};

try {
  const renderer = new MaskStackRenderer({ canvas: document.getElementById('view'), size: 768 });

  const base = makeLayer({
    name: 'Alpine rock (base)', preset: 'Runevision Eroded Peaks', palette: 'Alpine rock',
    genes: { seed: 231.5 },
  });
  const layers = [base, RECIPES['Scree & talus'](), RECIPES['Snowfields']()];
  let activeId = layers[2].id;

  const update = () => {
    renderer.setLayers(layers);
    renderer.setView({ maskLayerId: activeId });
    renderer.invalidate();
  };

  renderer.setView({ mode: '3d', maskStyle: 0 });
  document.getElementById('toolbar').append(viewControls(renderer));
  const panel = document.getElementById('panel');

  function move(i, d) {
    const j = i + d;
    if (j < 1 || j >= layers.length) return; // base stays at the bottom
    [layers[i], layers[j]] = [layers[j], layers[i]];
    build(); update();
  }

  function layerCard(layer, i) {
    const isBase = i === 0;
    const body = el('div', { class: 'layer__body' });
    const open = layer.id === activeId;
    if (open) {
      body.append(
        genotypeEditor(layer, update),
        ...(isBase ? [el('p', { class: 'note', text: 'The base layer applies everywhere — it has no mask.' })] : [
          el('h2', { text: 'Where does it apply?' }),
          el('p', { class: 'note', text: 'Conditions are measured on the terrain composited below this layer.' }),
          maskEditor(layer.mask, () => { chipFor(layer).textContent = describeMask(layer.mask); update(); }),
          el('h2', { text: 'How does it blend?' }),
          blendEditor(layer, update),
        ]),
      );
    }
    const chip = el('span', { class: 'layer__chip', text: isBase ? 'everywhere' : describeMask(layer.mask) });
    chipsById.set(layer.id, chip);
    const head = el('div', {
      class: 'layer__head',
      onclick: (e) => {
        if (e.target.closest('button, input, label')) return;
        activeId = layer.id; build(); update();
      },
    }, [
      el('input', { type: 'checkbox', title: 'Visible' }),
      el('strong', { text: `${i + 1}. ${layer.name}` }),
      chip,
      ...(isBase ? [] : [
        el('button', { type: 'button', title: 'Move up (applied later)', text: '↑', onclick: () => move(i, +1) }),
        el('button', { type: 'button', title: 'Move down', text: '↓', onclick: () => move(i, -1) }),
        el('button', {
          type: 'button', title: 'Delete layer', text: '✕',
          onclick: () => {
            layers.splice(i, 1);
            if (activeId === layer.id) activeId = layers[Math.max(0, i - 1)].id;
            build(); update();
          },
        }),
      ]),
    ]);
    head.querySelector('input').checked = layer.visible;
    head.querySelector('input').addEventListener('change', (e) => { layer.visible = e.target.checked; update(); });
    return el('div', { class: open ? 'layer is-active' : 'layer' }, [head, body]);
  }

  const chipsById = new Map();
  const chipFor = (layer) => chipsById.get(layer.id);

  function build() {
    chipsById.clear();
    const stack = el('div');
    // top of stack shown first, like a paint program
    for (let i = layers.length - 1; i >= 0; i--) stack.append(layerCard(layers[i], i));

    panel.replaceChildren(
      el('h1', { text: 'C · Biome stack' }),
      el('p', {
        class: 'lede',
        text: 'Layers apply bottom to top. Each one is a shader, a mask ("where") and a blend ("how"). '
          + 'Pick a layer, then use Mask: overlay in the toolbar to see exactly where it lands.',
      }),
      el('h2', { text: 'Add a biome layer' }),
      el('div', { class: 'recipes' }, Object.entries(RECIPES).map(([name, make]) => el('button', {
        type: 'button', text: `+ ${name}`,
        onclick: () => {
          if (layers.length >= 8) return;
          const layer = make();
          layers.push(layer);
          activeId = layer.id; build(); update();
        },
      }))),
      el('h2', { text: 'Layers (top first)' }),
      stack,
    );
  }

  build();
  update();
  window.__masks = { renderer, layers };
} catch (err) {
  console.error(err);
  showError(String(err?.stack || err));
}
