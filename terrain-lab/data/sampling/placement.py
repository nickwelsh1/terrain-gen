"""Where squares can go, and which to pick. Pure geometry: no network."""
import numpy as np
import shapely

MIN_INSIDE = 0.95  # share of a square that must lie inside the park


def utm_epsg(lon: float, lat: float) -> int:
    zone = int((lon + 180) // 6) % 60 + 1
    return (32600 if lat >= 0 else 32700) + zone


def candidates(area, size_m: int) -> list[tuple[int, int]]:
    """Lower-left corners of grid squares (no overlap) that lie inside area (UTM)."""
    xmin, ymin, xmax, ymax = area.bounds
    xs = np.arange(np.floor(xmin / size_m), np.ceil(xmax / size_m)) * size_m
    ys = np.arange(np.floor(ymin / size_m), np.ceil(ymax / size_m)) * size_m
    if not len(xs) or not len(ys):
        return []
    gx, gy = (a.ravel() for a in np.meshgrid(xs, ys))
    boxes = shapely.box(gx, gy, gx + size_m, gy + size_m)
    shapely.prepare(area)
    near = shapely.intersects(area, boxes)
    inside = np.zeros(len(boxes))
    inside[near] = shapely.area(shapely.intersection(boxes[near], area)) / size_m ** 2
    return [(int(x), int(y)) for x, y, f in zip(gx, gy, inside) if f >= MIN_INSIDE]


def coarse_fraction(x: int, y: int, size_m: int, coverage) -> float:
    """Share of the square not covered by the source polygons."""
    if coverage is None or coverage.is_empty:
        return 1.0
    square = shapely.box(x, y, x + size_m, y + size_m)
    covered = shapely.intersection(square, coverage).area / size_m ** 2
    return float(min(1.0, max(0.0, 1.0 - covered)))


def stratified(items: list, relief: list[float], count: int) -> list:
    """count items spread evenly from the flattest to the steepest."""
    if count >= len(items):
        return list(items)
    order = np.argsort(relief, kind="stable")
    picks = ((np.arange(count) + 0.5) * len(items) / count).astype(int)
    return [items[i] for i in order[picks]]
