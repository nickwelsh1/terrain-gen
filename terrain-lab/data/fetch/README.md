# data/fetch

Owned by WP2. Download, 16-bit PNG conversion, rejection rules.

Command entry point: `cli.py` here, `main(command, argv) -> int` (commands `fetch`, `convert`).

Finer overseas sources are in `finer.py`: New Zealand 1 m (LINZ, CC BY 4.0, needs `rasterio`) and
New South Wales 5 m (Spatial Services). Credits are in `contracts/config.json`.
