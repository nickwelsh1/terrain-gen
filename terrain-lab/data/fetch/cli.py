"""fetch PARK...     download the squares of each manifest into the cache
convert PARK...   write 16-bit tiles from the cache and report rejections
"""
import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import numpy as np

from contracts.config import data_root, manifest_path

from .convert import convert_tile
from .sources import cache_path, fetch_raw

WORKERS = 4  # politeness limit for the public services


def entries(parks: list[str]) -> list[dict]:
    return [tile for park in parks
            for tile in json.loads(manifest_path(park).read_text(encoding="utf-8"))["tiles"]]


def fetch(tiles: list[dict]) -> int:
    failed, started = 0, time.time()
    # Copernicus squares share large degree tiles, so they run one at a time.
    groups = [([t for t in tiles if t["source"] == "3dep"], WORKERS),
              ([t for t in tiles if t["source"] != "3dep"], 1)]
    for group, workers in groups:
        with ThreadPoolExecutor(workers) as pool:
            jobs = {pool.submit(fetch_raw, tile): tile["tile_id"] for tile in group}
            for job in as_completed(jobs):
                try:
                    print(f"{jobs[job]}: {job.result().stat().st_size / 1e6:.1f} MB")
                except Exception as error:  # report and carry on; rerun to retry
                    failed += 1
                    print(f"{jobs[job]}: FAILED {error}")
    print(f"{len(tiles) - failed} of {len(tiles)} in cache, {time.time() - started:.0f} s")
    return int(failed > 0)


def convert(tiles: list[dict]) -> int:
    report = {}
    for tile in tiles:
        path = cache_path(tile["tile_id"])
        reasons = convert_tile(tile, np.load(path)) if path.exists() else ["not downloaded"]
        if reasons:
            report[tile["tile_id"]] = reasons
            print(f"{tile['tile_id']}: rejected, {'; '.join(reasons)}")
    out = data_root() / "reports" / "convert.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"{len(tiles) - len(report)} tiles written, {len(report)} rejected")
    return 0


def main(command: str, argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=command)
    parser.add_argument("parks", nargs="+")
    args = parser.parse_args(argv)
    return {"fetch": fetch, "convert": convert}[command](entries(args.parks))
