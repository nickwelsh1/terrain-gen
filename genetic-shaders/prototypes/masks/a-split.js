// Prototype A — Split screen: shader A on the base, shader B where the mask applies.
// Proves render-to-texture compositing, the 3D displaced mesh and mask invert.
import { MaskStackRenderer } from './lib/MaskStackRenderer.js';
import { makeLayer, makeMask, makeTerm } from './lib/layers.js';
import { el, genotypeEditor, blendEditor, maskEditor, viewControls, showError } from './lib/ui.js';

try {
  const renderer = new MaskStackRenderer({ canvas: document.getElementById('view'), size: 512 });

  const layerA = makeLayer({
    name: 'Shader A (base)', preset: 'Jagged Ridges', palette: 'Alpine rock',
  });
  const layerB = makeLayer({
    name: 'Shader B (masked)', preset: 'Soft Foothills', palette: 'Alpine turf',
    genes: { seed: 412.3 },
    mask: makeMask([makeTerm('split', { angle: 0, pos: 0.5, feather: 0.02 })], { warp: 0.15 }),
  });
  const layers = [layerA, layerB];
  const update = () => renderer.invalidate();

  renderer.setLayers(layers);
  renderer.setView({ maskLayerId: layerB.id });
  document.getElementById('toolbar').append(viewControls(renderer));

  const panel = document.getElementById('panel');
  panel.append(
    el('h1', { text: 'A · Split screen' }),
    el('p', {
      class: 'lede',
      text: 'The simplest mask: shader A is the base, shader B applies where the mask is white. '
        + 'Try Invert, a radial patch, a ramp, or a second condition. Switch to 3D to check the mesh follows the composite.',
    }),
    el('h2', { text: 'Shader A — base (applies everywhere)' }),
    genotypeEditor(layerA, update),
    el('h2', { text: 'Shader B — applies where mask = 1' }),
    genotypeEditor(layerB, update),
    el('h2', { text: 'Mask for B' }),
    maskEditor(layerB.mask, update, { allowedTypes: ['split', 'radial', 'ramp', 'stripes', 'shader'] }),
    el('h2', { text: 'How B blends over A' }),
    blendEditor(layerB, update),
  );

  window.__masks = { renderer, layers };
} catch (err) {
  console.error(err);
  showError(String(err?.stack || err));
}
