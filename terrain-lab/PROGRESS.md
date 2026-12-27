# terrain-lab progress

**Goal:** measure what makes real landscapes look real, then improve `genetic-shaders` so its terrain
looks much more like them without becoming much slower. Full plan: `../docs/terrain-dataset-plan.md`.

**Last updated:** 2026-12-28
**Now:** Gate B, waiting for the owner to judge the 100 pairs.
**Next:** compare the picks with the score.

`[x]` done, `[ ]` to do.

## Setup and tools

- [x] WP0 Contracts
  - [x] Data formats, settings, folder layout, test fixtures
- [x] WP1 Sampling
  - [x] Park boundaries, square placement, data coverage check
- [x] WP2 Download and convert
  - [x] 16-bit PNG tiles, retry and resume, rejection rules
- [x] WP3 Measurements
  - [x] Slopes, ridges and valleys, drainage, table-top mountains
- [x] WP4 Shader test rig
  - [x] Run the real shader code and save heights, time it
- [x] Gate A (owner): sample tiles checked by eye

## Data

- [x] WP5 Diagnosis: why matching struggled (`search/REPORT.md`)
- [x] WP6 Harvest
  - [x] US National Parks and extra US sites
  - [x] South American tepui (14 squares; the target was 30)
  - [x] Overseas sites at 30 m
  - [x] New Zealand 1 m and New South Wales 5 m squares
- [x] WP7 Tags
  - [x] Measured, looked-up and grouped tags
  - [x] Split the `other` group
  - [ ] Test tiles for `badlands`, `glacial_valley` and `plain` (none yet)
  - [ ] Per-pixel channel, ridge and cliff maps (optional)

## Check the score

- [ ] Gate B: does the score agree with the owner's eye?
  - [x] Build the comparison page (100 pairs): `python -m search.gate_b serve`, then http://127.0.0.1:8765
  - [ ] Improve the score: on its own it ranks real above plain noise in only 75% of pairs
  - [ ] Owner picks the more realistic image in each pair
  - [ ] Compare the picks with the score; change the score if they disagree

## Better terrain

- [ ] WP8 Better erosion and valleys
  - [ ] Copy `genetic-shaders` to `app/`
  - [ ] Choose how to make branching valleys
    - [x] Prototype without water simulation (`prototypes/dendry/`)
    - [ ] Owner reviews the prototype
    - [ ] Compare with Runevision Phacelle and with multi-pass erosion, for looks and speed
  - [ ] Thermal erosion (scree at a natural angle)
- [ ] WP9 New shader operations
  - [ ] Terraces and rock layers
  - [ ] Fault and block structure
  - [ ] Lopsided slopes and dunes
- [ ] WP10 Automated search
  - [ ] Stronger drainage measures first
  - [ ] Search for each landform group; keep warp locked (`AGENTS.md`)
- [ ] WP11 Bring the results into the app
  - [ ] New presets, 16-bit target loading and scoring, shader export, report
