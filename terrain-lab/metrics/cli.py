"""metrics PARK...   fill the "metrics" field of every tile of these parks."""
import argparse
import json
import time

from contracts.config import data_root
from contracts.heights import decode, read_png

from .fingerprint import fingerprint


def main(command: str, argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=command)
    parser.add_argument("parks", nargs="+")
    args = parser.parse_args(argv)
    for park in args.parks:
        for sidecar in sorted((data_root() / "tiles" / park).glob("*/*.json")):
            started = time.time()
            tile = json.loads(sidecar.read_text(encoding="utf-8"))
            metres = decode(read_png(sidecar.with_suffix(".png")),
                            tile["elev_min_m"], tile["elev_max_m"])
            tile["metrics"] = fingerprint(metres, tile["m_per_px"])
            sidecar.write_text(json.dumps(tile, indent=1), encoding="utf-8")
            d = tile["metrics"]["drainage"]
            print(f"{tile['tile_id']}: slope {tile['metrics']['slope_percentiles_deg'][2]:.0f} deg, "
                  f"order {d['max_order']}, mesas {tile['metrics']['mesas']['count']}, "
                  f"{time.time() - started:.1f} s")
    return 0
