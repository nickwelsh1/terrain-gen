// Prototype D — Layer editor: the B-style mask editor on a real layer stack, with
//   * geology-named recipes (plain JSON, see lib/recipes.js)
//   * a "why is this pixel in / out?" probe (hover to look, click to pin)
//   * JSON save / load of the whole stack or a single recipe
import { MaskStackRenderer } from './lib/MaskStackRenderer.js';
import { describeMask } from './lib/maskTypes.js';
import { makeLayer } from './lib/layers.js';
import {
  RECIPE_GROUPS, ALL_RECIPES, FORMAT, layerFromRecipe, recipeFromLayer, serializeStack, parseStack,
} from './lib/recipes.js';
import { explainLayer } from './lib/probe.js';
import {
  el, genotypeEditor, blendEditor, maskEditor, viewControls, showError,
} from './lib/ui.js';

const MAX_LAYERS = 10;
const recipeByName = (name) => ALL_RECIPES.find((r) => r.name === name);

try {
  const renderer = new MaskStackRenderer({ canvas: document.getElementById('view'), size: 768 });
  const square = document.getElementById('square');
  const pin = document.getElementById('pin');
  const probeEl = document.getElementById('probe');
  const toolbar = document.getElementById('toolbar');
  const panel = document.getElementById('panel');

  const makeBase = () => makeLayer({
    name: 'Alpine rock (base)', preset: 'Runevision Eroded Peaks', palette: 'Alpine rock',
    genes: { seed: 231.5 },
  });
  const defaultStack = () => [
    makeBase(),
    layerFromRecipe(recipeByName('Scree & talus')),
    layerFromRecipe(recipeByName('Snowfields')),
  ];

  let layers = defaultStack();
  let activeId = layers[2].id;
  let pinned = null; // { u, v }
  let hover = null;
  let statusMsg = { text: '', kind: '' };
  const chips = new Map();

  // ----- stack updates -----------------------------------------------------

  const update = () => {
    renderer.setLayers(layers);
    renderer.setView({ maskLayerId: activeId });
    renderer.invalidate();
    refreshProbe();
  };

  const setStatus = (text, kind = '') => {
    statusMsg = { text, kind };
    const node = document.getElementById('status');
    if (node) { node.textContent = text; node.className = `status ${kind ? `is-${kind}` : ''}`; }
  };

  function move(i, d) {
    const j = i + d;
    if (j < 1 || j >= layers.length) return; // base stays at the bottom
    [layers[i], layers[j]] = [layers[j], layers[i]];
    build(); update();
  }

  // ----- probe -------------------------------------------------------------

  function placePin() {
    const pt = pinned ?? hover;
    if (!pt || renderer.view.mode !== '2d') { pin.style.display = 'none'; return; }
    pin.style.display = 'block';
    pin.style.left = `${pt.u * 100}%`;
    pin.style.top = `${(1 - pt.v) * 100}%`;
    pin.classList.toggle('is-pinned', !!pinned);
  }

  function pointFromEvent(e) {
    const r = square.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width;
    const v = 1 - (e.clientY - r.top) / r.height;
    if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    return { u, v };
  }

  function refreshProbe() {
    placePin();
    const pt = pinned ?? hover;
    if (renderer.view.mode !== '2d') {
      probeEl.replaceChildren(el('p', { class: 'probe__empty', text: 'The probe works in the 2D view. Switch to 2D, then hover over the map (click to pin a point).' }));
      return;
    }
    if (!pt) {
      probeEl.replaceChildren(el('p', {
        class: 'probe__empty',
        text: 'Hover over the map to see, for every layer, whether the mask applies at that pixel and why. Click to pin a point so you can keep it while you adjust sliders.',
      }));
      return;
    }

    const results = new Map();
    for (const layer of renderer.layers) {
      const reading = renderer.probe(layer, pt.u, pt.v);
      if (reading) results.set(layer.id, { reading, why: explainLayer(layer, reading) });
    }
    const active = layers.find((l) => l.id === activeId);
    const act = active && results.get(active.id);

    // left: every layer, top first
    const table = el('table');
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      const r = results.get(layer.id);
      const hidden = !r;
      const eff = r ? r.why.effective : 0;
      const row = el('tr', {
        class: [layer.id === activeId ? 'is-active' : '', eff >= 0.5 ? 'is-hit' : ''].join(' ').trim(),
        title: 'Click to inspect this layer',
        onclick: () => { activeId = layer.id; build(); update(); },
      }, [
        el('td', { text: hidden ? `${layer.name} (hidden)` : layer.name }),
        el('td', {}, [el('div', { class: `bar ${eff >= 0.5 ? 'is-ok' : ''}` }, [el('i', { style: `width:${Math.round(eff * 100)}%` })])]),
        el('td', { text: hidden ? '–' : `${Math.round(eff * 100)}%` }),
      ]);
      table.append(row);
    }

    const left = el('div', {}, [
      el('h3', { text: `Pixel (${pt.u.toFixed(2)}, ${pt.v.toFixed(2)})${pinned ? ' · pinned' : ''}` }),
      el('p', { class: 'note', text: `Terrain height below the selected layer: ${act ? act.reading.heightBelow.toFixed(2) : '–'}` }),
      table,
    ]);

    const right = el('div');
    if (act) {
      right.append(
        el('h3', { text: `Why: ${active.name}` }),
        el('p', { class: 'verdict', text: `${act.why.verdict} (mask ${Math.round(act.why.mask * 100)}%${active.blend.amount < 1 ? `, blended at ${Math.round(act.why.effective * 100)}%` : ''})` }),
      );
      act.why.rows.forEach((row) => {
        right.append(el('div', { class: 'cond' }, [
          el('span', { class: `tick ${row.ok ? 'ok' : 'no'}`, text: row.ok ? '✔' : '✘' }),
          el('span', {}, [`${row.label}`, el('small', { text: row.text })]),
          el('div', { class: `bar ${row.ok ? 'is-ok' : ''}` }, [el('i', { style: `width:${Math.round(row.value * 100)}%` })]),
        ]));
      });
      if (Math.abs(act.why.edgeNoise) > 0.001) {
        right.append(el('p', {
          class: 'note',
          text: `Edge noise nudges the thresholds here by ${act.why.edgeNoise >= 0 ? '+' : ''}${act.why.edgeNoise.toFixed(2)} so boundaries look natural.`,
        }));
      }
    } else {
      right.append(el('p', { class: 'probe__empty', text: 'Select a visible layer to see why it does or does not apply.' }));
    }
    probeEl.replaceChildren(el('div', { class: 'probe__cols' }, [left, right]));
  }

  let probeQueued = false;
  square.addEventListener('pointermove', (e) => {
    if (renderer.view.mode !== '2d' || pinned) return;
    hover = pointFromEvent(e);
    if (probeQueued) return;
    probeQueued = true;
    requestAnimationFrame(() => { probeQueued = false; refreshProbe(); });
  });
  square.addEventListener('pointerleave', () => {
    if (pinned) return;
    hover = null; refreshProbe();
  });
  square.addEventListener('click', (e) => {
    if (renderer.view.mode !== '2d') return;
    const pt = pointFromEvent(e);
    if (!pt) return;
    if (pinned && Math.hypot(pt.u - pinned.u, pt.v - pinned.v) < 0.02) { pinned = null; hover = pt; } else { pinned = pt; }
    refreshProbe();
  });

  // ----- toolbar -----------------------------------------------------------

  function download(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'layer';

  function mountToolbar() {
    const vc = viewControls(renderer);
    vc.addEventListener('click', () => setTimeout(() => {
      square.classList.toggle('is-3d', renderer.view.mode === '3d');
      refreshProbe();
    }, 0));
    toolbar.replaceChildren(vc);
  }

  // ----- load / apply ------------------------------------------------------

  function applyStack(parsed, { announce = true } = {}) {
    layers = parsed.layers;
    layers[0].mask.terms = []; // the bottom layer is the base: it applies everywhere
    activeId = layers[layers.length - 1].id;
    pinned = null;
    if (parsed.relief !== null) renderer.setView({ relief: parsed.relief });
    mountToolbar(); build(); update();
    if (announce) {
      setStatus(
        parsed.warnings.length ? `Loaded with notes: ${parsed.warnings.join(' ')}` : `Loaded ${layers.length} layers.`,
        parsed.warnings.length ? 'warn' : 'ok',
      );
    }
  }

  function loadText(text) {
    let data;
    try { data = JSON.parse(text); } catch (err) { setStatus(`Not valid JSON: ${err.message}`, 'err'); return; }
    try {
      if (data && data.format !== FORMAT && data.preset) {
        // a single recipe: add it as a new layer on top of the current stack
        if (layers.length >= MAX_LAYERS) { setStatus(`Stack is full (${MAX_LAYERS} layers).`, 'err'); return; }
        const parsed = parseStack(data);
        const layer = parsed.layers[0];
        layers.push(layer);
        activeId = layer.id;
        build(); update();
        setStatus(parsed.warnings.length ? `Added recipe. ${parsed.warnings.join(' ')}` : `Added recipe "${layer.name}".`, parsed.warnings.length ? 'warn' : 'ok');
        return;
      }
      applyStack(parseStack(data));
    } catch (err) {
      setStatus(err.message, 'err');
    }
  }

  // ----- panel -------------------------------------------------------------

  function layerCard(layer, i) {
    const isBase = i === 0;
    const open = layer.id === activeId;
    const body = el('div', { class: 'layer__body' });
    if (open) {
      const nameInput = el('input', { type: 'text', value: layer.name, 'aria-label': 'Layer name' });
      nameInput.addEventListener('input', () => {
        layer.name = nameInput.value;
        const strong = document.querySelector(`[data-layer-title="${layer.id}"]`);
        if (strong) strong.textContent = `${i + 1}. ${layer.name}`;
        refreshProbe();
      });
      body.append(
        el('label', { class: 'row' }, [el('span', { text: 'Name' }), nameInput, el('span')]),
        genotypeEditor(layer, update),
      );
      if (isBase) {
        body.append(el('p', { class: 'note', text: 'The base layer applies everywhere, so it has no mask.' }));
      } else {
        body.append(
          el('h2', { text: 'Where does it apply?' }),
          el('p', { class: 'note', text: 'Conditions are measured on the terrain composited below this layer.' }),
          maskEditor(layer.mask, () => { chips.get(layer.id).textContent = describeMask(layer.mask); update(); }),
          el('h2', { text: 'How does it blend?' }),
          blendEditor(layer, update),
        );
      }
      body.append(el('div', { class: 'recipes' }, [
        el('button', {
          type: 'button', text: 'Save as recipe (.json)',
          onclick: () => { download(`${slug(layer.name)}.recipe.json`, { format: FORMAT, version: 1, ...recipeFromLayer(layer) }); setStatus(`Saved recipe "${layer.name}".`, 'ok'); },
        }),
        isBase ? null : el('button', {
          type: 'button', text: 'Duplicate',
          onclick: () => {
            if (layers.length >= MAX_LAYERS) { setStatus(`Stack is full (${MAX_LAYERS} layers).`, 'err'); return; }
            const copy = layerFromRecipe({ ...recipeFromLayer(layer), name: `${layer.name} copy` });
            layers.splice(i + 1, 0, copy);
            activeId = copy.id; build(); update();
          },
        }),
      ]));
    }

    const chip = el('span', { class: 'layer__chip', text: isBase ? 'everywhere' : describeMask(layer.mask) });
    chips.set(layer.id, chip);
    const vis = el('input', { type: 'checkbox', title: 'Visible' });
    vis.checked = layer.visible;
    vis.addEventListener('change', () => { layer.visible = vis.checked; update(); });
    const head = el('div', {
      class: 'layer__head',
      onclick: (e) => {
        if (e.target.closest('button, input, label')) return;
        activeId = layer.id; build(); update();
      },
    }, [
      vis,
      el('strong', { 'data-layer-title': layer.id, text: `${i + 1}. ${layer.name}` }),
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
    return el('div', { class: open ? 'layer is-active' : 'layer' }, [head, body]);
  }

  function jsonBox() {
    const ta = el('textarea', { class: 'json', spellcheck: 'false', 'aria-label': 'Stack JSON' });
    const details = el('details', {}, [
      el('summary', { text: 'Stack JSON (copy / paste to share)' }),
      ta,
      el('div', { class: 'recipes' }, [
        el('button', { type: 'button', text: 'Refresh from stack', onclick: () => { ta.value = JSON.stringify(serializeStack(layers, renderer.view), null, 2); } }),
        el('button', { type: 'button', text: 'Apply JSON', onclick: () => loadText(ta.value) }),
      ]),
    ]);
    details.addEventListener('toggle', () => {
      if (details.open && !ta.value) ta.value = JSON.stringify(serializeStack(layers, renderer.view), null, 2);
    });
    return details;
  }

  function build() {
    chips.clear();
    const stack = el('div');
    for (let i = layers.length - 1; i >= 0; i--) stack.append(layerCard(layers[i], i)); // top first

    const fileInput = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      if (file.size > 1_000_000) { setStatus('That file is too large to be a mask stack.', 'err'); return; }
      loadText(await file.text());
    });

    panel.replaceChildren(
      el('h1', { text: 'D · Layer editor' }),
      el('p', {
        class: 'lede',
        text: 'Build a landscape from layers. Each layer is a shader, a mask ("where") and a blend ("how"). '
          + 'Hover the map to see why a pixel is or is not in each mask.',
      }),
      el('div', { class: 'recipes' }, [
        el('button', {
          type: 'button', text: 'Save stack',
          onclick: () => { download('mask-stack.json', serializeStack(layers, renderer.view)); setStatus('Saved mask-stack.json.', 'ok'); },
        }),
        el('button', { type: 'button', text: 'Load…', onclick: () => fileInput.click() }),
        el('button', { type: 'button', text: 'Reset', onclick: () => { layers = defaultStack(); activeId = layers[2].id; pinned = null; build(); update(); setStatus('Reset to the default stack.', 'ok'); } }),
        fileInput,
      ]),
      el('p', { id: 'status', class: `status ${statusMsg.kind ? `is-${statusMsg.kind}` : ''}`, text: statusMsg.text }),
      el('h2', { text: 'Add a recipe' }),
      ...RECIPE_GROUPS.map((g) => el('div', { class: 'recipe-group' }, [
        el('h3', { text: g.group }),
        el('div', { class: 'recipes' }, g.recipes.map((r) => el('button', {
          type: 'button', text: `+ ${r.name}`,
          onclick: () => {
            if (layers.length >= MAX_LAYERS) { setStatus(`Stack is full (${MAX_LAYERS} layers).`, 'err'); return; }
            const layer = layerFromRecipe(r);
            layers.push(layer);
            activeId = layer.id; build(); update();
          },
        }))),
      ])),
      el('h2', { text: 'Layers (top first)' }),
      stack,
      el('h2', { text: 'Share' }),
      jsonBox(),
    );
  }

  renderer.setView({ mode: '2d', maskStyle: 1 });
  mountToolbar();
  build();
  update();
  window.__masks = {
    renderer,
    get layers() { return layers; },
    loadText,
    serialize: () => serializeStack(layers, renderer.view),
  };
} catch (err) {
  console.error(err);
  showError(String(err?.stack || err));
}
