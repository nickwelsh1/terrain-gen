# Plan: Automated Real-Terrain Dataset and Shader Realism Scoring

Written 2026-12-27. Status: ready to run, starting with Wave 0.

## 1. Answer

Yes, this can be automated end to end: finding the parks, choosing squares, downloading elevation, converting to images, tagging landforms, and scoring procedural generators against the real data.

Two changes to the original idea make it work much better.

**Do not train an LLM.** A language model is the wrong tool for measuring terrain, and training one needs far more data and hardware than this project has. The goal ("which algorithm makes the most realistic terrain?") is answered by:

1. measuring terrain statistics on real and generated heightmaps,
2. adding a small vision model as a second opinion, and
3. letting an optimiser tune each generator until it is as close to the real data as it can get.

An existing LLM (Claude) is still useful for writing the code, tagging images and proposing shader changes.

**Do not store heights as JPG.** JPG is 8-bit and lossy. It creates terraces and block artefacts that corrupt slope measurements. The master files are **16-bit PNG**. JPG or 8-bit PNG is used only for previews that people look at.

## 2. Data sources

Neither web portal needs to be used by hand.

| Need | Source | Notes |
|---|---|---|
| Elevation (main) | USGS 3DEP ImageServer, `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage` | No key. Any bounding box, up to 8000 x 8000 px, 32-bit float. Public domain. |
| Real resolution at a location | `https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer` (layer 18 = 1 m, 20 = 5 m Alaska, 21 = 1/3 arc-second or about 10 m) | Required, see warning below. |
| Park boundaries | NPS Land Resources Division `FeatureServer/2` | GeoJSON output. |
| Land cover (for tags) | NLCD (MRLC) | Vegetation, water, ice, barren. |
| Rock type (for tags) | Macrostrat API or USGS State Geologic Map Compilation | Macrostrat is CC-BY, so credit it. |
| Named features (for tags) | USGS GNIS | Summits, valleys, cliffs, arroyos and so on. |

Full `FeatureServer` address:
`https://services1.arcgis.com/fBc8EJBxQRMcHlei/ArcGIS/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2`

**OpenTopography is not used.** Its free non-academic key allows 50 calls a day, and its USGS 1 m data is restricted to academic users.

**Warning:** the ImageServer mixes resolutions. Where 1 m data is missing it can return upsampled 10 m data that looks smooth and fake. Every square must be checked against the index before it is accepted.

### Checked on 2026-12-27

- An `exportImage` request for a 2 x 2 km Grand Canyon square (200 px test size) returned HTTP 200 with a link to a GeoTIFF in about 3 seconds. The file itself was not downloaded, and full-size timing is not yet measured.
- At one sample point each, 1 m coverage exists for Grand Canyon, Yosemite, Zion, Yellowstone, Rocky Mountain, Great Smoky Mountains, Badlands and Haleakala. Denali has 5 m. A single point does not prove the whole park is covered.
- The boundary service returns 62 units typed `National Parks`. New River Gorge is not among them, so add it to the park list by hand, and have the code report any other official park that is missing.

## 3. Dataset specification

### Tile tiers

Every tile is 2000 x 2000 px, so only the ground size changes.

| Tier | Ground size | Metres per pixel | Real data needed | Target per park |
|---|---|---|---|---|
| T1 | 2 x 2 km | 1 | 1 m | 40 |
| T2 | 5 x 5 km | 2.5 | 1 m | 20 |
| T3 | 10 x 10 km | 5 | 1 m, or 5 m in Alaska | 10 |
| T4 | 20 x 20 km | 10 | 10 m or better | 6 |

The maximum is about 4,800 tiles. Small or poorly covered parks yield fewer. Expect about 30 to 40 GB of PNG plus about 75 GB of raw float cache, which can be deleted later. These sizes are estimates; the pilot measures them.

### Files per tile

```
<data root>/tiles/<PARK>/<tier>/<tile_id>/
    height16.png      16-bit grayscale, the master
    preview.jpg       hillshade, for people and for vision tagging
    geomorphon.png    one landform class per pixel
    meta.json         location, scale, metrics, tags
```

`meta.json` must include: `tile_id`, `park`, `tier`, `crs`, `bbox_m`, `m_per_px`, `source_resolution_m`, `elev_min_m`, `elev_max_m`, `nodata_fraction`, `water_fraction`, `metrics`, `tags` (each with `source` and `confidence`), `split`.

Height is recovered exactly as: `metres = elev_min_m + value / 65535 * (elev_max_m - elev_min_m)`.

### Rules

- Project each tile to its local UTM zone, so that squares are square in metres.
- Place tiles inside the park boundary with at most 10 % overlap within a tier.
- Sample across elevation and relief bands, so the set is not all flat ground or all cliffs.
- Reject a tile if nodata is over 0.5 %, open water is over 30 %, or the source is coarser than the tier needs on more than 2 % of its area.
- Split **by park**, not by tile: about 70 % train, 15 % validation, 15 % test. Neighbouring tiles look alike and would otherwise leak between splits.
- Data lives outside the repo (default `C:\WORK\terrain-data`). Only code and the small manifest are committed.

## 4. Automatic tagging

Three layers, from most to least reliable. No hand labelling is required.

1. **Computed.** Geomorphons classify every pixel as flat, peak, ridge, shoulder, spur, slope, hollow, footslope, valley or pit.
2. **Looked up.** Rock type, land cover and named features are attached from the map services above.
3. **Judged.** Claude looks at the hillshade preview plus the computed numbers and picks tile-level tags from a fixed list: `canyon`, `mesa_butte`, `badlands`, `dune_field`, `glacial_valley`, `cirque`, `arete`, `volcanic_cone`, `lava_field`, `karst`, `alluvial_fan`, `folded_ridges`, `dissected_plateau`, `rounded_mountains`, `coastal`, `floodplain`, `other`.

Each tag records its source and confidence. Where layer 3 disagrees with layers 1 and 2 (for example `dune_field` on solid granite), the tile is flagged and left out of per-landform targets.

Layer 3 uses the Claude API, which needs your API key in an environment variable and costs money. Allow roughly 2,000 input and 300 output tokens per tile, about 10 million input and 1.5 million output tokens for 4,800 tiles. Check current prices before the full run. Without a key, layers 1 and 2 still work.

Optional but recommended: spend 30 minutes checking 100 random tags, to know how far to trust them.

## 5. Scoring procedural generators

### 5.1 Terrain fingerprint

Computed the same way, at the same metres per pixel, on real and generated tiles:

- slope and curvature distributions
- hypsometric curve (how much area sits at each height)
- power spectrum slope (roughness at each scale)
- relief inside windows of several sizes
- direction bias (are ridges aligned?)
- drainage density and the slope-area relationship of channels
- geomorphon class proportions

The realism distance is the weighted difference between two fingerprint distributions.

### 5.2 Learned score

Start with a pretrained image encoder (for example DINOv2 small), which needs no training, and compare real and generated images in its feature space. Only if that proves too weak, train a small real-versus-generated classifier on 256 to 512 px crops. That fits on the RTX 4070 laptop GPU (8 GB).

### 5.3 Trusting the score

Before any optimisation, the score must:

- rate held-out real parks as closer to real than plain fBm, ridged fBm, or any current generator, and
- broadly agree with you in a blind comparison of about 100 image pairs.

One or two fingerprint measures are kept out of the optimiser and used only to check for cheating.

### 5.4 Generators to test

| Generator | How it is run |
|---|---|
| `src/fastnoise-terrain.js` | Directly in Node through `generateTerrain(width, height, settings)` |
| `src/terrain.js` (legacy) | Node, with a `Noise` instance |
| `src/webgpu/dunes/` | Headless browser, reading back `pipeline.baseBuffer` |
| New algorithms (domain-warped fBm, stream power erosion, Phacelle variants) | Added as adapters |

Each adapter takes `(params, seed, size, m_per_px)` and returns heights in metres. The generators work in pixels and arbitrary height units, so vertical scale and feature size are tuned parameters. Settings such as `thermalTalus` and `riverAreaThreshold` change meaning with resolution, so tune per tier.

### 5.5 Optimisation

For each generator and each landform tag, CMA-ES searches the parameters to reduce the distance to real tiles with that tag. Run at 512 px first and confirm the best results at full size.

The output is a report: a ranking of generators per landform, the best parameters for each, side-by-side images, and the fingerprint measures each generator still gets wrong. That last list says which shader feature to build next.

## 6. Work packages

Code goes in `tools/terrain-dataset/`. The data pipeline is Python, in its own virtual environment (use Python 3.12, because some libraries may lag behind the installed 3.14). Generator adapters are JavaScript, matching the repo conventions.

Each package owns its own files, so packages in the same wave can run in parallel.

### Wave 0: foundation (one agent, first)

**WP0 Contracts.** Owns `tools/terrain-dataset/{pyproject.toml,schema/,config.yaml,cli.py,README.md}` and the `.gitignore` entry.
Define the `meta.json` schema, folder layout, tile ID format, config (tiers, limits, data root), command names, and a small synthetic test fixture.
**Done when:** the fixture passes schema validation and every command runs as a stub.

### Wave 1: independent parts (parallel)

| WP | Owns | Builds | Done when |
|---|---|---|---|
| WP1 Parks and sampling | `sampling/` | Park list, boundaries, UTM tile placement, coverage check | A manifest for Grand Canyon has valid squares in every tier that has coverage |
| WP2 Downloader | `fetch/` | Export requests, retry and backoff, at most 4 at once, resume, checksums | Interrupted run resumes without downloading again |
| WP3 Converter | `convert/` | Float GeoTIFF to 16-bit PNG, hillshade preview, rejection rules | Round trip error is within one 16-bit step |
| WP4 Metrics | `metrics/` | Fingerprint and geomorphons | Tests on a cone, a plane and fractal noise give the expected values |
| WP5 Generator adapters | `generators/` | Node runners for the three current generators | Same seed and params give the same heights in metres |

WP5 note: `src/terrain.js` uses unseeded randomness, so its adapter must inject a seeded random source, or be marked as non-repeatable and averaged over several runs.

### Gate A: pilot (stop and check)

Run WP1 to WP4 on Grand Canyon, Zion and Great Smoky Mountains, about 20 tiles in total. Look at the previews. Confirm no upsampled or seamed tiles. Record real download time and file size, then update the estimates. **Continue only if the tiles look right.**

### Wave 2: scale and tag (parallel)

| WP | Owns | Builds | Done when |
|---|---|---|---|
| WP6 Full harvest | `run/harvest.py` | Runs all parks, writes a coverage and failure report | Every park is either harvested or listed with a reason |
| WP7 Tagging | `tagging/` | The three tag layers and conflict flags | Every accepted tile has tags with source and confidence |
| WP8 Learned score | `scoring/` | Encoder features and combined realism distance | Meets the first test in 5.3 |

WP6 and WP7 can be written in parallel, but the tagging **run** waits for the harvest.

### Gate B: trust the score (needs you)

Do the blind comparison of about 100 pairs. Adjust metric weights until the score broadly matches your eye.

### Wave 3: optimise and report

| WP | Owns | Builds | Done when |
|---|---|---|---|
| WP9 Optimiser | `optimize/` | CMA-ES per generator and landform, resumable | Tuned settings beat defaults on test parks |
| WP10 Report | `report/` | HTML report with rankings, images and gaps | Opens locally and answers "which algorithm, for which landform" |

## 7. How to run it

**Before starting:** commit or stash the current uncommitted changes. Parallel agents usually work from separate copies of the last commit and would not see them.

Run **one wave at a time**, because later waves depend on earlier ones. Prompts to paste:

Wave 0:

> Read docs/terrain-dataset-plan.md and implement WP0 only.

Wave 1 (after WP0 is merged):

> /batch Implement WP1 to WP5 from docs/terrain-dataset-plan.md, one unit per work package. Each unit edits only the files its package owns, and tests offline with fixtures.

Then ask for Gate A. After you approve it, repeat the same pattern for Wave 2 (WP6 to WP8) and, after Gate B, Wave 3 (WP9 and WP10).

Long downloads and optimisation runs should run as background jobs on your machine, not inside a batch unit. All of them must be resumable.

## 8. Risks

| Risk | Response |
|---|---|
| Fake detail from upsampled data | Coverage check per tile, and inspect the power spectrum for a missing fine-scale band |
| Seams or artefacts between survey projects | Flag sharp straight steps, and review at Gate A |
| Service slow or changed | Cache, retry, resume. The TNM product downloads are the fallback |
| Optimiser games the score | Held-back measures and the human check |
| Parks in Alaska, Hawaii, American Samoa, Virgin Islands | Different coverage and UTM zones. Handle missing data by reporting, not guessing |
| Heights include human structures or water surfaces | Land cover filter |
| National parks are not representative of all terrain | Accept for version 1, add other public lands later |

## 9. Decisions you can change

These have defaults, so nothing blocks Wave 0.

1. All US national parks (default), or start with a shortlist.
2. Claude vision tagging on (needs an API key), or computed and looked-up tags only.
3. Data location: `C:\WORK\terrain-data` (default). The disk had 545 GB free.
