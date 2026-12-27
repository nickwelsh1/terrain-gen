"""Table-top mountains: flat tops whose surroundings drop away steeply."""
import numpy as np
from scipy import ndimage

from .surface import slope_degrees

FLAT_DEG = 10.0
WALL_DEG = 25.0      # radar data smears cliffs, so keep this modest
RIM_M = 250.0        # how far outside the top to look for the drop
MIN_DROP_M = 40.0
MIN_AREA_M2 = 40_000.0
MIN_WALLED = 0.5     # share of the surroundings that must drop away


def find(h: np.ndarray, m: float) -> list[dict]:
    slope = slope_degrees(h, m)
    flat = ndimage.binary_opening(slope < FLAT_DEG)
    labels, _ = ndimage.label(flat, np.ones((3, 3)))
    rim = max(3, int(round(RIM_M / m)))
    lowest = ndimage.minimum_filter(h, 2 * rim + 1)
    steepest = ndimage.maximum_filter(slope, 2 * rim + 1)
    tops = []
    for index, box in enumerate(ndimage.find_objects(labels), start=1):
        grown = tuple(slice(max(0, s.start - 1), min(h.shape[0], s.stop + 1)) for s in box)
        region = labels[grown] == index
        area = region.sum() * m * m
        if area < MIN_AREA_M2:
            continue
        edge = region & ~ndimage.binary_erosion(region)
        height = float(np.median(h[grown][region]))
        walled = ((height - lowest[grown][edge] > MIN_DROP_M) & (steepest[grown][edge] > WALL_DEG))
        if walled.mean() < MIN_WALLED:
            continue
        perimeter = edge.sum() * m
        rows, cols = np.nonzero(region)
        tops.append({
            "area_m2": float(area),
            "height_m": float(height - np.median(lowest[grown][edge])),
            "compactness": float(min(1.0, 4 * np.pi * area / perimeter ** 2)),
            "centre_m": ((rows.mean() + grown[0].start) * m, (cols.mean() + grown[1].start) * m)})
    return tops


def stats(h: np.ndarray, m: float) -> dict:
    tops = find(h, m)
    nearest = []
    for i, a in enumerate(tops):
        others = [np.hypot(a["centre_m"][0] - b["centre_m"][0], a["centre_m"][1] - b["centre_m"][1])
                  for j, b in enumerate(tops) if j != i]
        if others:
            nearest.append(min(others))

    def median(values):
        return float(np.median(values)) if len(values) else 0.0

    return {"mesas": {
        "count": len(tops),
        "area_fraction": float(sum(t["area_m2"] for t in tops) / (h.size * m * m)),
        "median_area_m2": median([t["area_m2"] for t in tops]),
        "median_height_m": median([t["height_m"] for t in tops]),
        "median_compactness": median([t["compactness"] for t in tops]),
        "median_nearest_m": median(nearest)}}
