# terrain-lab progress

**Goal:** measure what makes real landscapes look real, then improve `genetic-shaders` so its terrain
looks much more like them without becoming much slower. Full plan: `../docs/terrain-dataset-plan.md`.
Long-term goal (planets, zoom to any detail): [VISION.md](VISION.md).

**Last updated:** 2027-01-01
**Now:** the Eye Check Sort page is built (`pnpm sources`); ready for the owner to check the canyon tiles and pick references. Canyon mode (winding rivers, branching gullies) is in Canyon Lands and Mesa Country, ready for the owner to mark (`serve drain 8768`).
**Next:** make pair building use the references, fix what the marks show, then direction and rougher surfaces (fix list below).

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

- [x] Gate B: does the score agree with the owner's eye?
  - [x] Build the comparison page (100 pairs): `python -m search.gate_b serve`, then http://127.0.0.1:8765
  - [x] Owner picks the more realistic image in each pair
  - [x] Compare the picks with the score: agreed on 87%
  - [x] Weight the score towards what separates real land from noise: agrees on 94%

## Better terrain

- [ ] WP8 Better erosion and valleys
  - [x] Copy `genetic-shaders` to `app/`
  - [x] Choose how to make branching valleys: the hybrid (keep `prototypes/dendry/`, its canyon style is better)
  - [x] Add the hybrid to `app/` and make it fast enough
  - [x] Rivers drain to the edge of the map; none end at a point
  - [x] Loose rock slide (on the base shape; the effect is small)
  - [ ] Owner reviews the River Valleys preset
  - [ ] Compare with multi-pass water erosion (not built)
- [ ] WP9 New shader operations
  - [x] Build the four shapes and tune them on real tiles (`search/REPORT.md`)
  - [x] Terraces and rock layers in canyons
  - [x] Mesas: flat tops with cliffs
  - [x] Fault and block structure
  - [x] Lopsided slopes and dunes
- [ ] WP10 Automated search
  - [ ] Stronger drainage measures first
  - [ ] Search for each landform group; keep warp locked (`AGENTS.md`)
- [ ] WP11 Bring the results into the app
  - [ ] GLSL export of River Network (not possible yet: the river tree is built outside the shader)
  - [ ] New presets, 16-bit target loading and scoring, shader export, report

## Testing tools

Plan: [TESTING-TOOL-PLAN.md](TESTING-TOOL-PLAN.md).

- [x] Source check page with a shared viewer (`pnpm sources`)
- [ ] Owner checks the canyon tiles and picks about 10 references
- [ ] Pair building skips rejected tiles and uses references first

## Mark-up page

- [x] Draw on generated terrain: `python -m search.markup serve`, then http://127.0.0.1:8766
- [ ] Owner marks the River Valleys pairs
- [x] Owner marks the WP9 pairs (`python -m search.markup serve wp9`)
- [x] Turn the marks into a fix list

## Owner's observations (not yet in the plan)

- The hybrid lost the canyon-style erosion of `prototypes/dendry/`.
- Rivers must not end at a point: they fill with sediment, or cut through and flow on, mostly to the sea.
- Rivers wind and change course; valleys are too straight. Likely needs its own generator.
- River deltas likely need their own generator.
- Idea: show a real target beside a generated attempt, and let the owner draw on the attempt to mark
  strengths and faults (ridges too sharp, missing cliffs or rock lines, valleys too straight).

### From the River Valleys against alpine pairs (2026-12-29)

- Direction: the generated terrain is a base layer. Detail generators are blended on top through masks
  (height, slope, ridge lines, direction, rock type); `app/prototypes/masks` has a start.
- Alpine tiles are shaped by ice and have wide valley floors, so they are a poor match for River Valleys.
  The generated picture also has no true scale, so valley widths cannot be compared exactly.
- Generated slopes are smooth and gentle: no boulders, mounds or rugged ridge tops.
- Ridge tops and valley lines look pinched. `erosionRounding` 0.1, 0.5 and 1.0 look nearly the same, so
  it is not the cause.
- Wanted: mostly directional ridges with striations (folding, rifting); uneven ridges with one dip side
  and one scarp side; rock-type patterns (smooth slabs, grid fractures, blocky stepped cliffs, talus
  aprons with sizes sorted downslope).
- The mark-up page now takes marks on the real picture (yellow) and has a height-colour view.

### Fix list from the WP9 marks (2026-12-29)

1. Drainage (all shapes; worst in mesa and canyon): branching gullies that feed a main river with a flat
   floor. Now gullies stop at a point or a round hollow. The owner likes the canyon style of
   `prototypes/dendry/` for this.
2. Direction (canyon, fault, dune, lopsided): ridges and valleys run mostly one way in the real tiles.
3. Ridges and surfaces: sharper, steeper toward the crest, rugged tops, boulders and mounds. Mesa tops
   are perfectly flat; canyon has some cone-like peaks.
4. Dunes: crests too smooth; more than one kind of dune field is needed.
5. Liked: some canyon valleys, the fault scarp's slopes, some lopsided ridges.

### Canyon mode (2026-12-29)

- Built in `app/src/hybrid/` (genes `gorge`, `meander`, `gorgeWidth`; off by default, River Valleys unchanged).
  About 0.1 s to build a map, then 1-2 ms a frame. Not exportable to GLSL, like River Network.
- The automatic score got worse (lower is better): Canyon Lands 0.59 to 0.96, Mesa Country 1.05 to 1.25.
  The previous presets are in commit d7fca0a. The owner's eye decides which to keep.
- Mark-up page: marks have IDs and editable labels; a middle-half (5 km) zoom. 40 km needs new downloads
  and a way to pan and zoom out in the generator.

## Fine gullies in canyon mode (2026-12-30)

From the owner's `drain` marks (Canyon Lands, Mesa Country).

- `app/src/hybrid/erode.js`: water-flow gullies on the baked 1024 texture, run once per map in
  JavaScript. Every gully joins a larger one. River floors are left alone.
- Canyon baker: rock layers baked in before the gullies (so gullies cross the steps), bumps at
  three small sizes, bars along the river floor in place of terrace lines across it, two ledges
  in the cliff, irregular and rounded side-gully notches. Phacelle filter off in both presets.
- Cost: a new canyon map now takes about 1.3 s (was 0.25 s). Canyon mode is still not exportable.
- wp9 score (lower is better) is slightly worse: Canyon Lands 0.96 -> 1.03, Mesa 1.25 -> 1.34.
  The owner's eye decides here.
- New mark-up set `drain2`: same tiles and seeds as `drain`. Not yet marked.
- Still open: small kinks in river banks; stepped or undercut banks are only partly done
  (a heightmap cannot undercut).

## Mark-up page zoom (2026-12-30)

- Wheel zoom at the pointer up to 12x, pan with right or middle drag or Space and drag, linked or
  separate pictures, overview map, 0 for the whole picture. Replaces the fixed middle-half view.
- Next, proposed to the owner: fair canyon pairs (river canyons with visible rivers, plus a dry
  canyon preset), then detail-level steps, then a terrain library with tags.
