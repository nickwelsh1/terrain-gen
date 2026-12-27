"""Raw float heights -> 16-bit PNG + tile JSON, with rejection rules."""
import json

import numpy as np
from scipy import ndimage

from contracts.config import CONFIG, rejection_limit, tile_paths
from contracts.heights import encode, write_png
from contracts.validate import validate_tile

MIN_VALID_M, MAX_VALID_M = -500.0, 9000.0
MIN_WATER_PX = 2000  # smallest dead-flat patch treated as water, at 1024 px


def fill_nodata(heights: np.ndarray) -> tuple[np.ndarray, float]:
    """(filled copy, nodata fraction). Nodata takes the nearest valid value."""
    bad = ~(np.isfinite(heights) & (heights > MIN_VALID_M) & (heights < MAX_VALID_M))
    fraction = float(bad.mean())
    if bad.all():
        raise ValueError("no valid heights")
    if fraction:
        nearest = ndimage.distance_transform_edt(bad, return_distances=False, return_indices=True)
        heights = heights[tuple(nearest)]
    return heights, fraction


def water_fraction(heights: np.ndarray) -> float:
    """Heuristic: large dead-flat patches. Source DEMs flatten water bodies."""
    flat = ndimage.maximum_filter(heights, 3) - ndimage.minimum_filter(heights, 3) < 1e-3
    labels, count = ndimage.label(flat)
    if not count:
        return 0.0
    sizes = np.bincount(labels.ravel())[1:]
    threshold = MIN_WATER_PX * (heights.shape[0] / 1024) ** 2
    return float(sizes[sizes >= threshold].sum() / heights.size)


def rejection_reasons(nodata: float, water: float, park: str = "") -> list[str]:
    limits = CONFIG["rejection"]
    reasons = []
    if nodata > limits["max_nodata_fraction"]:
        reasons.append(f"nodata {nodata:.1%}")
    if water > rejection_limit("max_water_fraction", park):
        reasons.append(f"water {water:.1%}")
    return reasons


def convert_tile(entry: dict, raw: np.ndarray) -> list[str]:
    """Write one tile; returns rejection reasons ([] means written)."""
    size = entry["size_px"]
    if raw.shape != (size, size):
        return [f"raw array is {raw.shape}, expected {size} x {size}"]
    filled, nodata = fill_nodata(raw.astype(np.float64))
    water = water_fraction(filled)
    reasons = rejection_reasons(nodata, water, entry["park"])
    png, sidecar = tile_paths(entry["tile_id"])
    if reasons:
        png.unlink(missing_ok=True)
        sidecar.unlink(missing_ok=True)
        return reasons
    values, low, high = encode(filled)
    tile = {
        "schema_version": 1, **entry,
        "m_per_px": (entry["bbox_m"][2] - entry["bbox_m"][0]) / size,
        "elev_min_m": low, "elev_max_m": high,
        "nodata_fraction": round(nodata, 6), "water_fraction": round(water, 6),
        "metrics": {}, "tags": []}
    errors = validate_tile(tile)
    if errors:
        return errors
    png.parent.mkdir(parents=True, exist_ok=True)
    write_png(png, values)
    sidecar.write_text(json.dumps(tile, indent=1), encoding="utf-8")
    return []
