"""Regenerates the synthetic fixtures. Run: python -m contracts.fixtures.make_fixtures

64 px instead of 1024, so validate them with master=False (CLI: --fixture).
"""
import json
from pathlib import Path

import numpy as np

from contracts.config import CONFIG, split_for
from contracts.heights import encode, write_png
from contracts.tile_id import make_tile_id

HERE = Path(__file__).resolve().parent
SIZE = 64


def radius() -> np.ndarray:
    """Distance from the centre; 1.0 at the middle of each edge."""
    axis = (np.arange(SIZE) + 0.5) / SIZE * 2 - 1
    return np.hypot(*np.meshgrid(axis, axis))


def cone() -> np.ndarray:
    return 1000 + 400 * np.clip(1 - radius(), 0, None)


def mesa() -> np.ndarray:
    """Flat top 600 m above the plain, bounded by a steep wall."""
    return 900 + 600 * np.clip((0.55 - radius()) / 0.08, 0, 1)


# name: (heights, park, tier, source, resolution, epsg, xmin, ymin)
FIXTURES = {
    "cone_3dep": (cone, "GRCA", "T1", "3dep", 1, 32612, 398000, 3996000),
    "mesa_copernicus": (mesa, "TEPR", "T4", "copernicus_glo30", 30, 32620, 740000, 560000),
}


def main() -> None:
    for heights, park, tier, source, resolution, epsg, xmin, ymin in FIXTURES.values():
        values, low, high = encode(heights())
        ground = CONFIG["tiers"][tier]["ground_m"]
        tile_id = make_tile_id(park, tier, epsg, xmin, ymin)
        placement = {
            "tile_id": tile_id, "park": park, "tier": tier, "source": source,
            "crs": f"EPSG:{epsg}", "bbox_m": [xmin, ymin, xmin + ground, ymin + ground],
            "size_px": SIZE, "source_resolution_m": resolution,
            "coarse_fraction": 0.0, "split": split_for(park, [xmin, ymin, xmin + ground, ymin + ground]),
        }
        tile = {
            "schema_version": 1, **placement, "m_per_px": ground / SIZE,
            "elev_min_m": low, "elev_max_m": high,
            "nodata_fraction": 0.0, "water_fraction": 0.0, "metrics": {}, "tags": [],
        }
        write_png(HERE / f"{tile_id}.png", values)
        write_json(HERE / f"{tile_id}.json", tile)
        write_json(HERE / f"manifest_{park}.json",
                   {"schema_version": 1, "park": park, "tiles": [placement]})


def write_json(path: Path, document: dict) -> None:
    path.write_text(json.dumps(document, indent=4) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
