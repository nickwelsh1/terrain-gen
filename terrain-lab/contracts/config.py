"""Loads config.json and derives paths and splits from it."""
import hashlib
import json
import os
from pathlib import Path

CONTRACTS_DIR = Path(__file__).resolve().parent
CONFIG = json.loads((CONTRACTS_DIR / "config.json").read_text(encoding="utf-8"))


def data_root() -> Path:
    return Path(os.environ.get(CONFIG["data_root_env"]) or CONFIG["data_root"])


def tile_dir(park: str, tier: str) -> Path:
    return data_root() / "tiles" / park / tier


def tile_paths(tile_id: str) -> tuple[Path, Path]:
    """(png, json) paths for a tile."""
    park, tier = tile_id.split("_")[:2]
    folder = tile_dir(park, tier)
    return folder / f"{tile_id}.png", folder / f"{tile_id}.json"


def manifest_path(park: str) -> Path:
    return data_root() / "manifests" / f"{park}.json"


def _area_split(rule: dict, bbox: list) -> str | None:
    """The band holding the whole square, or None if it is within the gap of an edge."""
    xmin, _, xmax, _ = bbox
    half = rule["gap_m"] / 2
    west = float("-inf")
    for band in rule["bands"]:
        east = band.get("east_below", float("inf"))
        if xmin >= west + half and xmax <= east - half:
            return band["split"]
        west = east
    return None


def rejection_limit(key: str, park: str) -> float:
    """A rejection rule; a site may raise it (fjords and island bays are mostly sea)."""
    return CONFIG["extra_sites"].get(park, {}).get(key, CONFIG["rejection"][key])


def split_for(park: str, bbox: list | None = None) -> str | None:
    """By area (needs bbox) for area_splits parks, otherwise by whole park.

    Returns None for a square too close to a held-back area to use at all.
    """
    rule = CONFIG["area_splits"].get(park)
    if rule:
        if bbox is None:
            raise ValueError(f"{park} is split by area, so the square's bbox is needed")
        return _area_split(rule, bbox)
    fixed = CONFIG["extra_sites"].get(park, {}).get("split") or CONFIG["park_splits"].get(park)
    if fixed:
        return fixed
    bucket = int(hashlib.sha256(park.encode("ascii")).hexdigest(), 16) % 100
    total = 0
    for name, percent in CONFIG["split_percent"].items():
        total += percent
        if bucket < total:
            return name
    raise ValueError("split_percent must add up to 100")
