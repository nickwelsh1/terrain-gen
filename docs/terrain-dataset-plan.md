# Plan: Real-Terrain Data to Improve Genetic Shaders

Version 2, 2026-12-27. Adds `terrain-dataset-notes1.txt`, a review of earlier work, and the constraints below.

## 1. Goal and constraints

**Goal:** make `genetic-shaders` produce much more realistic terrain without dramatically increasing compute.

| Constraint | Effect on the plan |
|---|---|
| No Claude API key | No automated Claude tagging or grading. Tags are computed or looked up |
| Claude Pro plan | Usage limits. Run one work package per session, not many agents at once |
| RTX 4070 laptop, 8 GB VRAM | No LLM or VLM training. Parameter search, plus small models only if needed |
| Target is WebGL (Three.js, GLSL) | The real GLSL is what gets optimised. Python is used for data and measurement |
| B&W heightmaps only | No hillshade files. Lighting is computed on screen when a person needs it |

**Approach:** algorithms first. Measure real terrain, then search for shader settings and new shader operations that reproduce those measurements. The result is a shader, which can then make any number of variations from seeds with no model involved.

## 2. What has already been tried

| Piece | What it is | State and limits | Reuse |
|---|---|---|---|
| `genetic-shaders` matcher | Genetic search matching a target image (histogram, slope, curvature, FFT) | Matches in `test-images/` miss the target structure. See below | Main target. Keep the search and features |
| `genetic-shaders` erosion chunk | Runevision Phacelle and Gavoronoise filters | Single pass, gives a gully texture | Keep as genes |
| `genetic-shaders/prototypes/masks` | Layer compositing with float render targets | GLSL export of a stack and the cost on the 81-tile grid are unsolved | Base for multi-pass |
| `src/webgpu/` | Compositor with generators, shapers and simulations | WebGPU, so GLSL ports are needed. Quality not assessed here | Reference for algorithms |
| `dunes.html` | Star dune prototype | Prototype only | Reference for dunes |
| `src/fastnoise-terrain.js` | CPU pipeline with thermal erosion and rivers | `notes-thermal-rock.md` lists its limits (soft scree, unnatural rocks) | Reference for drainage |
| `src/terrain.js`, `erodemountains.html` | Early renderer and filter demo | Superseded | None |

### Why matching has struggled

- **Missing expressiveness.** `target-canyon3.png` has a connected, branching canyon network. `match-canyon3.png` has warped blobs and no drainage. As `genetic-shaders/docs/thoughts1.txt` says, no parameter setting can produce what the shader pipeline cannot express. Connected river networks generally need several passes with water flow.
- **8-bit measurement.** The targets are 16-bit PNGs, but `ImageAnalyzer.js` reads them through a 2D canvas (8-bit), and `sampleLuminance` reads candidates back as `Uint8Array`. This creates steps that distort slope and curvature. Its effect on match quality is likely but not yet measured.
- **No physical scale.** Images are compared as brightness, without metres per pixel or height range.
- **One target, hand-set weights.** There is no benchmark saying whether a score change is an improvement.
- **Analysis is 256 px at most**, center-cropped.

WP5 tests how much each of these matters before new shader work begins.

## 3. Data

| Need | Source |
|---|---|
| Elevation outside the US (tepui) | Copernicus GLO-30, see section 4 |
| Elevation | USGS 3DEP ImageServer `exportImage`, no key, 32-bit float, public domain. `py3dep` is an acceptable library for it |
| Real resolution check | 3DEPElevationIndex `MapServer` (layer 18 = 1 m, 20 = 5 m Alaska, 21 = about 10 m) |
| Park boundaries | NPS Land Resources Division `FeatureServer/2` |
| Extra tags | NLCD land cover, Macrostrat rock type, USGS GNIS names |

- ImageServer: `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer`
- Index: `https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer`
- Parks: `https://services1.arcgis.com/fBc8EJBxQRMcHlei/ArcGIS/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2`

Not used now: OpenTopography (50 calls a day for non-academics, 1 m academic only), AWS terrain tiles (blended web tiles, so real resolution is harder to check), SRTM / ASTER / AW3D30 (30 m, for places outside the US later).

The ImageServer can silently fill missing 1 m areas with upsampled 10 m data, so every square is checked against the index.

Checked on 2026-12-27: a small Grand Canyon export request returned a GeoTIFF link in about 3 s (file not downloaded). A single sample point showed 1 m coverage at eight parks and 5 m at Denali. The boundary service lists 62 units typed `National Parks`; New River Gorge must be added by hand.

## 4. Dataset

### Sizes

Masters are **1024 x 1024, 16-bit grayscale PNG**. 512 and 256 versions are made in memory by area averaging. 512 alone (as the notes suggest) would turn a 2 km square into 3.9 m per pixel and lose much of the fine detail that is the point of this work.

| Tier | Ground size | Metres per pixel | Source needed | Per park |
|---|---|---|---|---|
| T1 | 2 x 2 km | 1.95 | 1 m | 16 |
| T2 | 5 x 5 km | 4.9 | 1 m or 5 m | 10 |
| T3 | 10 x 10 km | 9.8 | 10 m | 6 |
| T4 | 20 x 20 km | 19.5 | 10 m | 4 |

### Table-top mountain sites

| Site | Source | Tiles | Note |
|---|---|---|---|
| Tepui: Roraima, Auyán, Venezuela highlands | Copernicus GLO-30 | 20 x 20 km only | 30 m data |
| Monument Valley (Navajo Tribal Park, not an NPS unit) | 3DEP about 10 m | 10 and 20 km only | No 1 m at the sampled point |
| Canyonlands mesas | 3DEP | All tiers where covered | Already in the park list |

Copernicus GLO-30 is public with no key: `https://copernicus-dem-30m.s3.amazonaws.com/` (credit required). Tiles over Roraima (`N05_00_W061_00`), Auyán (`N05_00_W063_00`) and near Cerro Autana (`N03_00_W066_00`) answered HTTP 200 on 2026-12-27; none were downloaded.

**Quality at 20 km:** good enough for the outline, height, size and spacing of tepui and the profile of their slopes. Not good enough for gullies, fissures or rock detail on tops and walls. It is radar data of the surface, so it includes forest canopy, and very steep cliffs may be smeared or filled in. Check this by eye at Gate A.

- Store 1024 px for consistency, with `source_resolution_m: 30`. **Measure these tiles at 512 px (39 m per pixel)**, and compare generators at the same size, so upsampling is not mistaken for smoothness.
- Use them only for large-scale mesa shape and placement, never for fine-detail targets.
- A large massif such as Auyán may not fit in one square; overlap is allowed up to the usual limit.
- Allow about 30 tepui tiles. Keep one massif out of training as the test.

### How many

| Stage | Tiles |
|---|---|
| Pilot | about 20 |
| Version 1 | at most about 2,300, roughly 3 to 4 GB of PNG |
| Only if a parameter-predicting CNN is built | 3,000 to 10,000 real, plus synthetic |

The search needs a few hundred tiles per landform group. These counts and sizes are estimates, checked at the pilot.

### Files

```
C:\WORK\terrain-data\tiles\<PARK>\<tier>\<tile_id>.png    16-bit height
C:\WORK\terrain-data\tiles\<PARK>\<tier>\<tile_id>.json   scale, height range, metrics, tags, split
```

`metres = elev_min_m + value / 65535 * (elev_max_m - elev_min_m)`

The JSON holds `park`, `tier`, `crs`, `bbox_m`, `m_per_px`, `source_resolution_m`, `elev_min_m`, `elev_max_m`, `nodata_fraction`, `water_fraction`, `metrics`, `tags`, `split`.

### Rules

- Local UTM projection per tile, bilinear or area resampling, never nearest-neighbour.
- At most 10 % overlap within a tier, sampled across flat to steep areas.
- Reject if nodata is over 0.5 %, water over 30 %, or the source is too coarse on over 2 % of the tile.
- Raw float downloads are a cache that can be deleted.

### Avoiding overfitting and false success

- Split **by park**: 70 % train, 15 % validation, 15 % test.
- Compare distributions (slopes, curvature, spectrum, drainage), never pixel by pixel.
- Rotate and flip only for direction-independent measures. Wind and sun-facing effects have a direction.
- Keep one or two measures out of the search, used only to detect cheating.
- Score each result on several seeds, so one lucky seed does not count.
- Check the score against your own eye (Gate B).

## 5. Tagging, without an API key

1. **Computed:** geomorphons (flat, peak, ridge, shoulder, spur, slope, hollow, footslope, valley, pit), relief, slope spread, drainage density, ridge direction.
2. **Looked up:** rock type, land cover, named features.
3. **Grouped:** simple rules on 1 and 2 give `canyon`, `mesa`, `badlands`, `dune_field`, `alpine`, `glacial_valley`, `volcanic`, `rounded_mountains`, `plain`, `other`. Clustering the measurements shows groups the rules miss.

Rules will make mistakes. Spot-check 100 tiles in a contact sheet. A local vision model (for example through LM Studio) is an optional later addition; its quality has not been tested.

## 6. Measuring and improving

**Fingerprint** (one Python implementation, used for both real and generated heights): slope and curvature distributions, hypsometric curve, radial power spectrum, relief at several window sizes, direction bias, drainage density and slope-area relationship, geomorphon proportions.

Two groups of measures capture **how things are connected and arranged**, which the current matcher misses:

- **River branching:** stream order counts, branching and length ratios, junction angles, meander and channel spacing.
- **Table-top mountains:** find flat tops bounded by steep walls, then measure their count, area, height, outline complexity and distance to the nearest neighbour. Start from the features already in `FeatureExtractor.js`.

**Render harness:** headless Chromium runs the actual shader GLSL (`genetic-shaders` read-only at first, `terrain-lab/app` from Wave 3), renders to float targets and saves raw heights for Python. No copy of the shader in another language.

**Vertical scale:** shader output has no metres, so height range and ground size are searched parameters.

**Compute budget:** first time the current shader, then require new versions to stay within **2 x per displayed frame**. Extra passes run **once when the terrain changes** and are cached in a float texture, so viewing costs no more. The genetic search pays for them on every candidate, so it runs them at 256 px.

**What to add to the shader**, in order of expected value, confirmed by WP5:

1. multi-pass erosion (flow accumulation, stream power, deposition)
2. thermal erosion with talus at the angle of repose
3. terraces and strata
4. Voronoi fault and block structure
5. asymmetric slopes and dunes

**Search:** CMA-ES per landform group, resumable, unattended. A small parameter-predicting CNN is a later option if search is too slow.

## 7. Work packages

All new work goes in `terrain-lab/`, so the existing apps keep working. Data stays outside the repo, in `C:\WORK\terrain-data`.

```
terrain-lab/
  contracts/  schema, config, command stubs, fixtures
  data/       sampling, download, convert, tags (Python)
  metrics/    terrain measurements (Python)
  harness/    renders shaders to height files
  search/     diagnosis and optimisation
  app/        copy of genetic-shaders, made at the start of Wave 3
```

**Rules for every session:**

- Edit only inside `terrain-lab/`. The only exceptions are setup entries in `.gitignore` and `pnpm-workspace.yaml`.
- Never edit `genetic-shaders/`, `src/` or the root apps. Reading them is fine.
- Do not run `pnpm lint` at the root, because it rewrites files across the whole repo. Lint only `terrain-lab/`.
- Python uses a 3.12 virtual environment inside `terrain-lab/`, which is not committed.

Fixes made to one copy of `genetic-shaders` do not reach the other. When the work succeeds, decide whether `app/` replaces the original or only the good parts move back.

### Wave 0

| WP | Owns | Builds | Done when |
|---|---|---|---|
| WP0 Contracts | `contracts/`, setup entries | JSON schema, config, folder layout, command stubs, test fixture | Fixture validates, stubs run |

### Wave 1

| WP | Owns | Builds | Done when |
|---|---|---|---|
| WP1 Sampling | `data/sampling/` | Parks, square placement, coverage check | Grand Canyon manifest is valid |
| WP2 Fetch and convert | `data/fetch/` | Download from 3DEP and Copernicus, retry, resume, 16-bit PNG, rejection rules | Round trip within one 16-bit step |
| WP3 Metrics | `metrics/` | Fingerprint, geomorphons, river branching, mesa size and spacing | Cone, plane, noise, branching-network and synthetic-mesa tests give expected values |
| WP4 Harness | `harness/` | GLSL to float height files, timing | Same genes and seed give the same output |

**Gate A (you):** fetch about 20 tiles from Grand Canyon, Zion and Great Smoky Mountains. Look at them. Check for upsampled or seamed data.

### Wave 2

| WP | Builds | Done when |
|---|---|---|
| WP5 Diagnosis (`search/`) | Can the matcher recover a target its own shader made? Same real targets in 8-bit and 16-bit. Where do the fingerprints differ? | A short report ranking the causes |
| WP6 Harvest | All parks, with a coverage and failure report | Every park harvested or listed with a reason |
| WP7 Tags (`data/tags/`) | Section 5 | Every tile has tags and their source |

**Gate B (you):** blind comparison of about 100 image pairs. The score must rank held-out real terrain above plain noise and broadly agree with you.

### Wave 3

| WP | Builds | Done when |
|---|---|---|
| WP8 Multi-pass erosion | First copy `genetic-shaders` to `app/` and add it to the workspace. Then items 1 and 2, on the masks prototype float targets | Connected drainage within the compute budget |
| WP9 New operators | Items 3 to 5 as genes | Each improves its landform group on test parks |
| WP10 Search | CMA-ES against landform groups | Beats current presets on test parks |

### Wave 4

| WP | Builds | Done when |
|---|---|---|
| WP11 Bring into the app | New presets, 16-bit target loading and scoring, multi-pass GLSL export, report | `pnpm -C terrain-lab/app build` passes and the smoke test from `genetic-shaders/AGENTS.md` works in `app/` |

## 8. How to run it on a Pro plan

- Commit or stash current changes first.
- Do **not** start with `/batch`. It runs many agents at once and can use up Pro limits quickly. Run one package per session.
- Run downloads and searches as ordinary background scripts. They use no Claude usage and must be resumable.
- Claude reads summary reports and a few sample images, not thousands of tiles.

Prompt to paste, changing the number each time:

> Read docs/terrain-dataset-plan.md and implement WP0 only. Run its tests, then stop.

If limits allow, WP1 to WP4 can run in parallel because they own separate folders. WP8, WP9 and WP11 all touch `terrain-lab/app` and must run one at a time.

## 9. Risks

| Risk | Response |
|---|---|
| Single passes cannot reach the target quality | WP5 shows this early; WP8 adds passes |
| Multi-pass is too slow for the search grid | Lower resolution in the grid, full quality in the hero view |
| Fake detail or seams in source data | Coverage check, Gate A |
| Search games the score | Held-back measures, Gate B |
| WebGL float texture support varies | Detect and fall back, as the masks prototype does |
| US parks do not cover all terrain | Tepui added; accept other gaps for version 1 |
| Tepui data is coarse, with canopy and cliff errors | Large-scale measures only, checked at Gate A |

Success is not guaranteed. Matching measurements makes terrain statistically closer to real terrain, which does not always look better. Gate B is there to catch that.
