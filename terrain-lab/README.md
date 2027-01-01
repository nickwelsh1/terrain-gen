# terrain-lab

Real-terrain data, checking and experiments for `genetic-shaders`.

The aim: measure what makes real landscapes look real, then improve the shader app so its terrain
looks more like them. Work runs in numbered steps WP0 to WP11 (`PROGRESS.md` has the checklist;
`../docs/terrain-dataset-plan.md` has the full plan; `VISION.md` has the long-term goal).

## Setup

In this folder:

```powershell
uv venv --python 3.12 .venv
uv pip install --python .venv -r requirements.txt
.venv\Scripts\python -m playwright install chromium
```

`app/` is part of the repo's pnpm workspace, so `pnpm install` in the repo root installs it.

## Commands

Run them from `terrain-lab` with `pnpm <name>`. Extra arguments pass straight through, for example
`pnpm mark drain2 8768`. `pnpm run` on its own lists them.

### Commands you will use most

| Command | What it does |
|---|---|
| `pnpm sources [group] [port]` | Open the source check page: say whether each real tile belongs to its group, and pick reference tiles. Default group `canyon`, port 8770. Verdicts go to `<data root>/reviews/tiles.json`. |
| `pnpm mark [set] [port]` | Open the drawing page in the browser. You draw on real and generated pairs to say what is right or wrong. Sets: `rivers` (default), `drain`, `drain2`, `wp9`. Default port 8766. |
| `pnpm mark:make [set]` | Make a new set of pairs for the drawing page. Never rebuild over existing marks. |
| `pnpm mark:read [set]` | Write out the marks and the marked pictures to `reports/`. |
| `pnpm check:eye` | Open the two-at-a-time comparison page (Gate B): pick the more realistic picture of each pair. Port 8765. |
| `pnpm terrain:dev` | Open the shader app in the browser for trying presets by hand. |
| `pnpm terrain:test` | Test the river and erosion code of the app. |
| `pnpm terrain:build` | Build the app for deployment. |

### Test and check

| Command | What it does |
|---|---|
| `pnpm test` | Run the Python tests. |
| `pnpm validate` | Check tile or manifest JSON files against their format. Pass `--fixture` for the 64-pixel fixtures. |

### The data steps, in order

Each command is one step of the plan. They write outside the repo, into `C:\WORK\terrain-data`.

| Command | Step | What it does |
|---|---|---|
| `pnpm squares:choose` | WP1 | Choose the squares in each park and write the park lists. |
| `pnpm squares:check` | WP1 | Check what resolution the sources really have for each square. |
| `pnpm data:download` | WP2 | Download raw elevation into the cache. Can be stopped and rerun. |
| `pnpm data:convert` | WP2 | Make the 16-bit height tiles and apply the rejection rules. |
| `pnpm data:measure` | WP3 | Measure the tiles: slopes, ridges and valleys, drainage, table-top mountains. |
| `pnpm data:label` | WP7 | Label the tiles: land cover, rock type, landform group. |
| `pnpm render` | WP4 | Run shader genes through the real shader code and save heights. |
| `pnpm search:test` | WP5 | Test the search: why did matching struggle? Writes `reports/wp5/`, resumes after interruption. |
| `pnpm search:run` | WP10 | Run the automated search. Not built yet. |

`python -m data.harvest` (WP6) runs the four data steps for every park in one go and can be rerun.

## Folder layout

| Folder | Step | What is in it |
|---|---|---|
| `contracts/` | WP0 | The shared formats and rules: tile and manifest schemas, `config.json`, heights encoding, validation, command dispatcher, test fixtures |
| `data/sampling/` | WP1 | Park boundaries, square placement, coverage check |
| `data/fetch/` | WP2 | Download, 16-bit conversion, rejection rules; the WP6 harvest script |
| `data/tags/` | WP7 | Tile labels: measured, looked up, grouped |
| `metrics/` | WP3 | The terrain measurements |
| `harness/` | WP4 | Runs the real shader code in a browser and saves heights |
| `search/` | WP5, WP10 | Search testing (`REPORT.md`), the score, Gate B page, drawing page |
| `app/` | WP8, WP9 | Copy of `genetic-shaders` being improved: river network and canyon mode in `src/hybrid/`, the WP9 landform shapes, `prototypes/masks/` experiments |
| `prototypes/` | — | Standalone experiments: `dendry/` (`python -m prototypes.dendry.render`) and `valleys/` |
| `reports/` | — | Written reports and exported pictures |

## Data outside the repo

Tiles and results live in `C:\WORK\terrain-data` (override with the environment variable
`TERRAIN_DATA_ROOT`):

```
tiles/<PARK>/<tier>/<tile_id>.png   16-bit height
tiles/<PARK>/<tier>/<tile_id>.json  tile metadata, format in contracts/tile.schema.json
manifests/<PARK>.json               park lists, format in contracts/manifest.schema.json
cache/                              raw downloads, safe to delete
heights/                            harness output
diagnosis/                          cached WP5 runs
reviews/tiles.json                  your verdicts on real tiles (source check page)
markup/<set>/                       drawing-page pairs and marks.json — never rebuild over them
reports/
```

## The shared rules (contracts)

These rules hold across every step. Changing one affects everything downstream, so bump
`schema_version` in `contracts/config.json` for incompatible changes.

- **Tile ID:** `<PARK>_<tier>_<epsg>_<xmin>_<ymin>`, for example `GRCA_T1_32612_398000_3996000` (`tile_id.py`).
- **Map projection:** WGS 84 UTM (`EPSG:326xx` / `327xx`); `bbox_m` is whole metres.
- **Heights:** row 0 is north. `metres = elev_min_m + value / 65535 * (elev_max_m - elev_min_m)` (`heights.py`).
- **Missing data:** fill before encoding; `nodata_fraction` records how much there was.
- **Resampling:** bilinear or area, never nearest. 512 and 256 are area averages of the 1024 master.
- **Resolution:** `source_resolution_m` is nominal (1, 5, 10 or 30).
- **Train/test split:** most sites are split as a whole; the Grand Canyon (`GRCA`) is split into east–west bands with a 2 km gap. Roraima (`TEPR`) is the held-out tepui massif.
- **Harness output:** `.npy`, float32, 2-D square, row 0 = top of the view, in shader units (not metres).
- **Validation:** `validate.validate_tile` / `validate_manifest` return a list of errors.
  The fixtures are 64 pixels, so pass `master=False` (`--fixture` on the command line).

## More documentation

- `AGENTS.md` — rules for agents: keep domain warp locked or tightly bounded
- `PROGRESS.md` — the step checklist, what is done, what is next, the owner's observations
- `VISION.md` — the long-term goal: zoom from planets down to single rocks
- `search/REPORT.md` — WP5 test results and WP9 results
