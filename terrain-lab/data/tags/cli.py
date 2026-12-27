"""tag [PARK...]   fingerprint, look up and group every tile (all parks by default).

Writes metrics and tags into each tile JSON, reports/tags.md and a contact sheet
of up to 100 tiles for spot checking. Safe to rerun.
"""
import argparse
import json
import zlib
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
from scipy.cluster.vq import kmeans2

from contracts.config import CONFIG, data_root
from contracts.heights import decode, read_png
from contracts.validate import validate_tile
from metrics.fingerprint import fingerprint

from . import computed, lookup, rules

REPORTS = Path(__file__).resolve().parents[2] / "reports"
CLUSTER_ON = ("relief_m", "slope_median_deg", "slope_spread_deg", "drainage_km_per_km2",
              "hypsometric_integral", "flat_share", "ridge_share", "valley_share",
              "mesa_area_share")
CLUSTERS = 12


def measure(path: str) -> None:
    """Fill "metrics" if empty. Runs in a worker process."""
    sidecar = Path(path)
    tile = json.loads(sidecar.read_text(encoding="utf-8"))
    if tile["metrics"]:
        return
    metres = decode(read_png(sidecar.with_suffix(".png")), tile["elev_min_m"], tile["elev_max_m"])
    tile["metrics"] = fingerprint(metres, tile["m_per_px"])
    sidecar.write_text(json.dumps(tile, indent=1), encoding="utf-8")


def latitude(tile: dict) -> float:
    xmin, ymin = tile["bbox_m"][:2]
    to_degrees = Transformer.from_crs(int(tile["crs"].split(":")[1]), 4326, always_xy=True)
    return to_degrees.transform(xmin, ymin)[1]


def clusters(summaries: list[dict]) -> np.ndarray:
    """k-means on standardised numbers, to show groups the rules miss."""
    data = np.array([[s[k] for k in CLUSTER_ON] for s in summaries], dtype=float)
    data = (data - data.mean(0)) / np.where(data.std(0) > 0, data.std(0), 1)
    return kmeans2(data, min(CLUSTERS, len(data)), minit="++", seed=1)[1]


def sheet(rows: list[tuple[Path, dict, list[str]]]) -> None:
    """Up to 100 tiles, spread across the groups, each labelled with its groups."""
    order = sorted(rows, key=lambda r: (r[2][0], zlib.crc32(r[1]["tile_id"].encode())))
    picks = order[::max(1, len(order) // 100)][:100]
    cell, label = 192, 28
    page = Image.new("L", (cell * 10, (cell + label) * ((len(picks) + 9) // 10)), 255)
    draw = ImageDraw.Draw(page)
    for i, (sidecar, tile, names) in enumerate(picks):
        x, y = i % 10 * cell, i // 10 * (cell + label)
        values = read_png(sidecar.with_suffix(".png"))
        page.paste(Image.fromarray((values >> 8).astype(np.uint8)).resize((cell - 4, cell - 4)), (x, y))
        draw.text((x + 2, y + cell - 3), f"{tile['park']} {tile['tier']} {names[0]}", fill=0)
        draw.text((x + 2, y + cell + 9), ",".join(names[1:])[:30], fill=0)
    page.save(REPORTS / "tags-sheet.png")


def report(rows, failures: dict) -> None:
    splits = ("train", "validation", "test")
    lines = ["# Tag report", "", "A tile can be in more than one group.", "",
             "| Group | Tiles | " + " | ".join(splits) + " |", "|---|---|---|---|---|"]
    for group in CONFIG["landform_groups"]:
        mine = [tile for _, tile, names in rows if group in names]
        lines.append(f"| {group} | {len(mine)} | " + " | ".join(
            str(sum(t["split"] == s for t in mine)) for s in splits) + " |")
    lines += ["", f"Tiles tagged: {len(rows)}. Tiles with a lookup that failed: {len(failures)}."]
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / "tags.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(command: str, argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=command)
    parser.add_argument("parks", nargs="*")
    args = parser.parse_args(argv)
    paths = sorted(p for p in (data_root() / "tiles").glob("*/*/*.json")
                   if not args.parks or p.parts[-3] in args.parks)
    if not paths:
        print("no tiles to tag")
        return 1
    with ProcessPoolExecutor(8) as pool:
        for i, _ in enumerate(pool.map(measure, map(str, paths)), 1):
            if i % 200 == 0:
                print(f"measured {i} of {len(paths)}", flush=True)
    tiles = [json.loads(p.read_text(encoding="utf-8")) for p in paths]
    with ThreadPoolExecutor(4) as pool:  # politeness limit for the public services
        looked = []
        for i, result in enumerate(pool.map(lookup.lookup, tiles), 1):
            looked.append(result)
            if i % 200 == 0:
                print(f"looked up {i} of {len(tiles)}", flush=True)
    summaries = [computed.summary(t["metrics"], t) for t in tiles]
    labels = clusters(summaries)
    rows, failures = [], {}
    for path, tile, values, (found, failed), label in zip(paths, tiles, summaries, looked, labels):
        names = rules.groups(values, found, latitude(tile))
        declared = CONFIG["extra_sites"].get(tile["park"], {}).get("landform")
        if declared:  # set by hand where the lookups are too coarse to tell
            names = [declared]
        tile["tags"] = (computed.tags(values) + lookup.tags(found)
                        + [{"name": "group", "source": "grouped", "value": n} for n in names]
                        + [{"name": "cluster", "source": "computed", "value": int(label)}])
        errors = validate_tile(tile)
        if errors:
            print(f"{tile['tile_id']}: {errors[:2]}")
            continue
        path.write_text(json.dumps(tile, indent=1), encoding="utf-8")
        rows.append((path, tile, names))
        if failed:
            failures[tile["tile_id"]] = failed
    report(rows, failures)
    sheet(rows)
    print(f"{len(rows)} tiles tagged, {len(failures)} with failed lookups -> {REPORTS / 'tags.md'}")
    return 0
