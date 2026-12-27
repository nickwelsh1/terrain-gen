# terrain-lab

Real-terrain data and search tooling for `genetic-shaders`. Plan: `../docs/terrain-dataset-plan.md`.

## Setup (from this folder)

```powershell
uv venv --python 3.12 .venv
```
```powershell
uv pip install --python .venv -r requirements.txt
```
```powershell
.venv\Scripts\python -m pytest
```

## Layout

| Folder | Owner | Contents |
|---|---|---|
| `contracts/` | WP0 | schemas, config, command dispatcher, fixtures |
| `data/sampling/` | WP1 | parks, square placement, coverage |
| `data/fetch/` | WP2 | download, convert, reject |
| `data/tags/` | WP7 | tags |
| `metrics/` | WP3 | terrain measurements |
| `harness/` | WP4 | shader to height files |
| `search/` | WP5, WP10 | diagnosis, optimisation |
| `app/` | WP8 | copy of `genetic-shaders` (does not exist yet) |

Data lives outside the repo, in `C:\WORK\terrain-data` (override: `TERRAIN_DATA_ROOT`):

```
tiles/<PARK>/<tier>/<tile_id>.png   16-bit height
tiles/<PARK>/<tier>/<tile_id>.json  contracts/tile.schema.json
manifests/<PARK>.json               contracts/manifest.schema.json
cache/                              raw float downloads, safe to delete
heights/                            harness output
reports/
```

## Commands

`python -m contracts --help` lists them. `validate` works now; the rest are stubs
that exit with code 3. To implement one, add the module named in
`contracts/cli.py` with `main(command, argv) -> int`; `contracts/` needs no edit.

## Contracts

- **Tile ID:** `<PARK>_<tier>_<epsg>_<xmin>_<ymin>`, e.g. `GRCA_T1_32612_398000_3996000` (`tile_id.py`).
- **CRS:** WGS 84 UTM (`EPSG:326xx` / `327xx`); `bbox_m` is whole metres. 3DEP requests must ask for this CRS.
- **Heights:** row 0 is north, pixels are areas. `metres = elev_min_m + value / 65535 * (elev_max_m - elev_min_m)` (`heights.py`).
- **Nodata:** fill it before encoding; `nodata_fraction` records the share before filling.
- **Resampling:** bilinear or area, never nearest. 512 and 256 are area averages of the 1024 master.
- **Resolution:** `source_resolution_m` is nominal (1, 5, 10 or 30).
- **Split:** by park, from `config.split_for`. Roraima (`TEPR`) is the held-out tepui massif.
- **Harness output:** `.npy`, float32, 2-D square, row 0 = top of the view, in shader units (no metres).
  Ground size and height range are search parameters.
- **Validation:** `validate.validate_tile` / `validate_manifest` return a list of errors.
  Fixtures are 64 px, so pass `master=False` (CLI: `--fixture`).

Changing a contract affects every later package: bump `schema_version` for incompatible changes.

Progress: `PROGRESS.md`. Branching-valley prototype: `prototypes/dendry/` (`python -m prototypes.dendry.render`).
