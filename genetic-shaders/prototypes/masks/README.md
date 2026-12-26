# Mask prototypes (dev only)

Experiments for combining shaders with masks. Not part of the production build (`vite build` only bundles `index.html`).

```bash
cd genetic-shaders && pnpm dev      # then open /prototypes/masks/
```

| Page | What it proves |
|---|---|
| `a-split.html` | Render-to-texture compositing, 2D + displaced 3D mesh, mask invert, shader-as-mask |
| `b-gallery.html` | Every mask type on one terrain, plain-language summary per mask |
| `c-biome-stack.html` | Layer stack: scree / snow / turf driven by height, slope, curvature |
| `d-editor.html` | B's mask editor on a real stack: 12 geology recipes, a hover/pin "why is this pixel in / out" probe, JSON save / load |

## Architecture

```
genotype ──► layerTex (float: height, ridge, laplacian)             one pass per layer, cached by gene JSON
comp[i-1] + layerTex[i] + mask(comp[i-1]) ──► comp[i] (rgb, height)  one compose pass per layer
comp[last] ──► 2D quad / 3D mesh + optional mask overlay
```

- A mask always reads the composite **below** its layer — no "source step" setting.
- `lib/maskTypes.js` is the single source of truth for mask terms (params, UI, summary text, uniform packing).
- `lib/shaders.js` holds the GLSL (`evalTerm` ids must match `maskTypes.js` ids).
- Reuses `src/` (shaders, genotype, presets) read-only; nothing in the main app is modified.

## Prototype D notes

- **Probe** (`FRAG_PROBE` + `MaskStackRenderer.probe`): one 8x1 float pass that runs the real `evalTerm`, so it cannot disagree with the mask. Checked against a full mask readback: max difference 0.002 (8-bit rounding) over 400 random points per layer. Works in 2D only.
- **Recipes** (`lib/recipes.js`) are plain JSON: `{ name, preset, palette, genes, mask: { terms, combine, invert, warp... }, blend }`. A saved stack is `{ format: "genetic-shaders/mask-stack", version: 1, relief, layers: [recipe] }`. Loading validates the file, skips bad layers / unknown conditions with a warning, and accepts a bare recipe (added on top). Round trip (serialize, load, serialize) is lossless.
- Recipe thresholds are tuned for the default base (Runevision Eroded Peaks, seed 231.5) at relief 0.28; other bases may need retuning. Slope is relief-dependent by design, so changing Relief moves slope masks.
- The base layer's mask is always cleared on load: the bottom layer applies everywhere.

## Findings so far

- Terrain-derived masks need smoothing: raw per-pixel slope/curvature on eroded terrain is speckle. Slope, aspect and curvature therefore measure over a % of map width.
- Float render targets + linear filtering need `OES_texture_float_linear`; the renderer falls back to nearest.
- Not yet solved: GLSL export of a composite (needs per-layer uniform prefixing / codegen) and masks on the 81-tile explorer grid (cost).
