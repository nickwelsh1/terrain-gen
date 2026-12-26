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


def split_for(park: str) -> str:
    """Split by park: stable across runs, roughly 70/15/15 over many parks."""
    fixed = CONFIG["extra_sites"].get(park, {}).get("split")
    if fixed:
        return fixed
    bucket = int(hashlib.sha256(park.encode("ascii")).hexdigest(), 16) % 100
    total = 0
    for name, percent in CONFIG["split_percent"].items():
        total += percent
        if bucket < total:
            return name
    raise ValueError("split_percent must add up to 100")
