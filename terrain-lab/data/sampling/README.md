# data/sampling

Owned by WP1. Parks, square placement, coverage check.

Command entry point: `cli.py` here, `main(command, argv) -> int` (commands `sample`, `check-coverage`).

`python -m data.harvest` (WP6) samples, downloads and converts every park, and can be rerun.
Tepui squares are centred on the summits listed in `sites.py`, not taken from the grid.
