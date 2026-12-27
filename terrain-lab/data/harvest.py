"""python -m data.harvest [PARK...]   sample, download and convert every park (WP6).

Resumable: finished parks are skipped, failed ones are retried on the next run.
Writes data_root/reports/harvest.json and reports/harvest.md.
"""
import json
import shutil
import sys
import time
from pathlib import Path

import numpy as np

from contracts.config import CONFIG, data_root, manifest_path
from contracts.validate import validate_manifest
from data.fetch.cli import fetch
from data.fetch.convert import convert_tile
from data.fetch.sources import cache_path
from data.net import get_json
from data.sampling.cli import sample

REPORT = Path(__file__).resolve().parents[1] / "reports" / "harvest.md"


def all_parks() -> list[str]:
    """Every unit typed National Parks, then the hand-added sites."""
    reply = get_json(CONFIG["park_boundaries"] + "/query", {
        "where": "UNIT_TYPE='National Parks'", "outFields": "UNIT_CODE",
        "returnGeometry": "false", "returnDistinctValues": "true"})
    parks = sorted({f["attributes"]["UNIT_CODE"] for f in reply["features"]})
    return parks + [p for p in CONFIG["extra_sites"] if p not in parks]


def set_aside(park: str, keep: set[str]) -> int:
    """Move tiles that are no longer in the manifest out of tiles/."""
    moved = 0
    for path in (data_root() / "tiles" / park).glob("*/*"):
        if path.stem not in keep:
            target = data_root() / "superseded" / park
            target.mkdir(parents=True, exist_ok=True)
            shutil.move(str(path), str(target / path.name))
            moved += path.suffix == ".json"
    return moved


def harvest(park: str, record: dict) -> None:
    if not record.get("sampled"):
        manifest = sample(park, None)
        errors = validate_manifest(manifest) if manifest["tiles"] else []
        if errors:
            raise RuntimeError(f"invalid manifest: {errors[:3]}")
        path = manifest_path(park)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")
        record["sampled"] = True
    tiles = json.loads(manifest_path(park).read_text(encoding="utf-8"))["tiles"]
    if tiles:
        fetch(tiles)
    written, rejected, missing = 0, {}, []
    for tile in tiles:
        raw = cache_path(tile["tile_id"])
        if not raw.exists():
            missing.append(tile["tile_id"])
            continue
        reasons = convert_tile(tile, np.load(raw))
        if reasons:
            rejected[tile["tile_id"]] = reasons
        else:
            written += 1
    set_aside(park, {t["tile_id"] for t in tiles})
    record.update(squares=len(tiles), written=written, rejected=rejected, missing=missing,
                  per_tier={tier: sum(t["tier"] == tier for t in tiles) for tier in CONFIG["tiers"]},
                  done=not missing)


def write_report(state: dict, parks: list[str]) -> None:
    lines = ["# Harvest report", "",
             "| Park | T1 | T2 | T3 | T4 | Tiles written | Rejected | Note |",
             "|---|---|---|---|---|---|---|---|"]
    total = 0
    for park in parks:
        r = state.get(park, {})
        tiers = r.get("per_tier", {})
        total += r.get("written", 0)
        note = r.get("error", "")
        if r.get("missing"):
            note = f"{len(r['missing'])} not downloaded"
        elif r.get("done") and not r.get("squares"):
            note = "no squares: park too small, or source data too coarse"
        reasons = sorted({reason.split()[0] for v in r.get("rejected", {}).values() for reason in v})
        rejected = f"{len(r.get('rejected', {}))} ({', '.join(reasons)})" if reasons else "0"
        counts = " | ".join(str(tiers.get(t, "-")) for t in CONFIG["tiers"])
        lines.append(f"| {park} | {counts} | {r.get('written', 0)} | {rejected} | {note} |")
    lines += ["", f"Total tiles written: {total}"]
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv: list[str]) -> int:
    parks = argv or all_parks()
    state_path = data_root() / "reports" / "harvest.json"
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}
    for number, park in enumerate(parks, 1):
        record = state.setdefault(park, {})
        if record.get("done"):
            continue
        started = time.time()
        try:
            record.pop("error", None)
            harvest(park, record)
        except (Exception, SystemExit) as error:  # record it and carry on
            record["error"] = f"{type(error).__name__}: {error}"[:200]
        state_path.write_text(json.dumps(state, indent=1), encoding="utf-8")
        write_report(state, parks)
        print(f"== {number}/{len(parks)} {park}: {record.get('written', 0)} tiles, "
              f"{record.get('error', 'ok')}, {time.time() - started:.0f} s", flush=True)
    write_report(state, parks)
    unfinished = [p for p in parks if not state.get(p, {}).get("done")]
    print(f"unfinished: {unfinished}")
    return int(bool(unfinished))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
