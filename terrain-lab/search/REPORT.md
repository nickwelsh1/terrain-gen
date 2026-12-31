# WP5: why matching fails

Run on 2026-12-27 on an RTX 4070 laptop. The `genetic-shaders` matcher was run unmodified, with
fixes applied from outside. 30 generations per run, two seeds each, analysis size 128.

Look at `reports/wp5/matches.png` first (real target left, best corrected match right).
No match has a branching valley network.

## Causes, most important first

| # | Cause | Evidence | Confidence |
|---|---|---|---|
| 1 | The score does not measure how terrain is connected or shaped | On a random target, a match scored 90 with no pixel correlation to it. Real matches differ most in flow direction, drainage and landform shares | High that the score misses structure; the images show it |
| 2 | The shader cannot produce some real shapes | Over 150 random settings at 6 targets, direction strength (anisotropy) was out of range 83 % of the time, relief 57 %, slopes 22 to 27 % | Medium: random sampling gives only a lower bound on what it can do |
| 3 | The search misses settings that exist | Two random shader-made targets were never recovered, though the true settings score 100 | Medium: 30 generations, the app allows 300 |
| 4 | Warp is locked by default | Unlocking recovered both preset targets exactly. On real targets it made little difference | High for shader-made targets |
| 5 | File targets are compared upside down | A flipped target matches the app's own render exactly; unflipped differs by 7 to 25 % of full brightness | Certain it is a bug; small measured effect |
| 6 | Targets are area averaged, candidates are not | The true settings score 65 to 77; with equal shrinking, 100 | Certain it is a bug; small measured effect |
| 7 | 8-bit rounding | No improvement when removed | No sign it matters here |

Cause 4 is **not** a reason to unlock warp: in the owner's experience more warp raises scores
but looks less realistic. See [../AGENTS.md](../AGENTS.md).

The plan suspected 8-bit measurement. These runs do not support that.

## Numbers

Distance is an independent judge: the mean gap between the terrain fingerprints of match and
target, in standard deviations of the real tiles. Lower is better. 0 is identical.

| Condition (each adds to the one above) | Shader targets: score, distance | Real targets: score, distance |
|---|---|---|
| A app as it is | 86.8, 0.97 | 72.3, 0.84 |
| B target upright | 88.3, 0.94 | 74.5, 0.78 |
| C no 8-bit rounding | 88.5, 0.90 | 72.6, 0.91 |
| D same shrinking | 89.6, 0.82 | 73.2, 0.81 |
| E warp unlocked | 95.1, 0.34 | 74.5, 0.77 |
| F layout matching | 92.2, 0.33 | not run |

Two seeds of the same run differ by about 0.15 in distance, so differences below about 0.1
between real-target rows mean nothing. Scores from different conditions are not strictly
comparable, because each condition scores differently.

## Limits

- Six real targets from three parks, from training and validation tiles only.
- Shader output has no metres. It is mapped to the target's height range and ground size.
- Each drainage measure on its own was almost always within the shader's range, yet the images
  plainly lack real drainage. The drainage measures do not yet capture what the eye sees.
- Anisotropy and flow direction depend on which way the terrain faces, which a matcher that
  ignores position cannot be expected to hit.

## What this means for the plan

1. **Multi-pass erosion (WP8) stays first.** The missing branching valleys are the plainest gap.
2. **Strengthen the drainage measures before the search (WP10),** and check them by eye at
   Gate B. A search against today's measures could succeed on paper and still look wrong.
3. **Fix the upside-down target and the shrinking mismatch** in `terrain-lab/app` when it is
   made (WP8), or in `genetic-shaders` sooner if wanted.

Repeat with `python -m contracts diagnose`. Finished matcher runs are cached in
`<data root>/diagnosis/runs`.

## Gate B: the score against the owner's eye (2026-12-28)

100 blind pairs, all judged. The owner preferred real terrain over plain noise in 20 of 20 pairs,
over `genetic-shaders` in 35 of 35 and over the branching prototype in 24 of 25.

| Score | Agrees with the owner | Ranks real above noise |
|---|---|---|
| All measure groups equal | 87% | 75% |
| Groups weighted (`score_weights.json`) | 94% | 90% |

- Weights come from training tiles against fresh plain noise (`python -m search.gate_b weights`),
  not from the picks. Spectrum, hypsometry, anisotropy and mesas get zero weight.
- 94% is optimistic: the weighted form was chosen from several candidates using these picks.
  Treat new picks as the real test.
- Classifiers trained to spot generated terrain were rejected: trained on noise alone they agreed
  only 74% of the time, so they do not carry over to generators they have not seen.
- A search can still game the score. Zero-weight measures are unguarded, so check winners by eye.
- The owner preferred plain noise to the branching prototype in 3 of 5 pairs.
- `genetic-shaders` images were given a real tile's height range, which may make them busier than
  in the app. Their 0 wins are not a fair measure of the app's look.

## Branching valleys: three methods (2026-12-28)

`python -m prototypes.valleys.compare`. 12 mountain training tiles not used for tuning, 768 px,
RTX 4070 Laptop. Score: lower is more like real land. Times are medians of repeated renders;
those printed by the script vary with what else the GPU is doing.

| Method | Score | Time | By eye (agent, not yet the owner) |
|---|---|---|---|
| Old network prototype (`prototypes/dendry/`) | 0.78 | - | Leaf-shaped facets, square seams |
| Network, fixed | 0.45 | about 360 ms | Smooth, side valleys are only small notches |
| Phacelle | 0.34 | about 13 ms | Dense gullies, but ridges curl and meet in stars |
| Hybrid: network valleys, Phacelle gullies | 0.38 | about 200 ms | Longest, most connected valleys |

- For scale on the same tiles: plain noise 0.72, the real tiles themselves 0.27.
- Recommendation: Phacelle, unless the owner judges the hybrid's long valleys worth about 15 times
  the time. The hybrid's network is recomputed 5 times per pixel; storing it in a texture should
  cut that a lot, but this is untried.
- The score was fooled twice during tuning (broken terrain with knife-edged walls scored 0.34), so
  settings were also checked by eye.
- Neither method makes the flat, silted valley floors seen in real tiles. Faint square patches
  remain in places.
- Settings were tuned by random search on 6 other tiles. Warp (`bend`) was left fixed.

## WP8: the hybrid in `app/` (2026-12-28)

12 mountain training tiles, 512 px, RTX 4070 Laptop. Score: lower is more like real land.

| Version | Score | Time, same seed | Time, new seed |
|---|---|---|---|
| Hybrid prototype (768 px) | 0.38 | about 200 ms | the same |
| `app/`, River Valleys preset | 0.45 | about 6 ms | about 12 ms (30 ms the first time) |
| `app/`, with Loose Rock Slide 0.7 | 0.46 | about 6 ms | about 12 ms |
| `app/`, Runevision Eroded Peaks preset | 1.04 | about 6 ms | - |

- The river tree is built once in JavaScript and its height drawn once into a float texture, so
  the main shader costs no more than other presets.
- `app/` scores a little worse than the prototype and was not tuned against the score. By eye
  (agent only) its ridges and winding valleys look closer to real, with no square patches.
- Loose Rock Slide rounds ridges and fills valley bottoms slightly. It acts on the base shape,
  before the gullies are carved.
- The last row's preset is made for stylised viewing: given real height ranges it is far too busy.
- Rivers drain to the edge of the built region, not to a sea. Separate tiles or zoom levels do not
  yet share rivers.

## WP9: landform shapes (2026-12-28)

Terraces and rock layers, fault blocks, lopsided ridges and dunes are in
`app/src/shaders/chunks/landforms.glsl.js`. Each preset was tuned twice on 6 real tiles of its group,
with the shape off and on, then scored on 6 other tiles. Lower is more like real land.

| Preset | Off | On | Off (weighted) | On (weighted) | By eye |
|---|---|---|---|---|---|
| Canyon Lands | 0.64 | 0.59 | 0.62 | 0.55 | Better tuned: the contour-like stripes are gone |
| Mesa Country | 0.90 | 0.86 | 1.19 | 1.06 | Fails: no flat tops; stripes, not cliffs |
| Fault Blocks | 0.75 | 0.70 | 0.78 | 0.58 | Fails: not blocky; small ladder-like faults where lines meet |
| Lopsided Ridges | 0.86 | 0.74 | 0.55 | 0.47 | Fails: cracked ground, not ridges |
| Dune Sea | 1.28 | 1.17 | 1.30 | 1.13 | Tuned looks like rough noise; the hand-set preset looks more like dunes |

- Every shape improves the score, so the plan's test is met on numbers. By eye only Canyon Lands is
  clearly better. **WP9 is not done.**
- Only Canyon Lands took its tuned settings. The other four presets keep their hand-set values.
- One try at mesas (flat tops over the River Network) did not give flat tops.
- The GLSL export compiles for the four presets it supports, as GLSL ES 3.00 (Shadertoy). It does not
  compile as ES 1.00, which has no `tanh`. Canyon Lands cannot be exported (River Network).
- Dunes have only 6 reference tiles.

### WP9 shapes reworked (2026-12-28)

The four failing shapes were rewritten and set by eye against 4 real tiles each. No search was run.
Scores are on the same held-out tiles as the table above (lower is better).

| Preset | How it works now | Score | Weighted | By eye | Still wrong |
|---|---|---|---|---|---|
| Mesa Country | New `mesas` gene on the River Network: cut flat above a rim, cliff, talus | 1.05 | 1.45 | Flat tops, cliffs, branching canyons | Rims look beaded; walls smoother than real |
| Fault Blocks | Straight faults in two sets, on the River Network | 0.72 | 0.66 | Gullied scarps | Scarps too straight, evenly spaced |
| Lopsided Ridges | Parallel ridges that rise and die out, over weak noise | 0.91 | 0.75 | Reads as ridges | Too parallel and regular |
| Dune Sea | Scattered crescent dunes, with bare patches | 1.29 | 0.96 | Close to the first real tile | All one kind of dune |

- Mesa Country scores worse than the failing version (0.86 / 1.06) although it looks far closer.
  The score misses flat tops and cliffs; strengthen it before WP10 searches this group.
- Lopsided Ridges also scores worse than the tuned failing version (0.74 / 0.47).
- Mesa Country and Fault Blocks now use the River Network, so neither can be exported to GLSL.
- The export of the other shapes compiles. Tests: 54 passed, 9 skipped.
