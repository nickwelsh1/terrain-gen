# data/tags

Owned by WP7. Computed, looked-up and grouped tags.

Command entry point: `cli.py` here, `main(command, argv) -> int` (command `tag`).

- `python -m contracts tag [PARK...]` writes tags into each tile JSON, `reports/tags.md` and a contact sheet.
- Lookups are cached per service in `<data_root>/cache/tags/`. Delete a key there to ask that service again.
- Land cover covers the lower 48 states only. Tepui (Copernicus) tiles get no looked-up tags.
- Group rules (`rules.py`) are unvalidated beyond a visual spot check.
- Outside the US only rock type is looked up, from coarse maps and with no forest cover, so groups are rougher there.
  A site's `landform` in `contracts/config.json` overrides the rules (used for the Namib dunes).
