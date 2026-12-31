"""Squares of finer data inside the 30 m squares of a parent site (NZ 1 m, NSW 5 m)."""
import json

import numpy as np
import shapely
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform

from contracts.config import CONFIG, manifest_path, split_for, tile_paths
from contracts.heights import decode, read_png
from data.net import get_bytes

from .placement import candidates, coarse_fraction, stratified


def parent_tiles(parent: str) -> list[tuple[list, np.ndarray]]:
    """(bbox, heights in metres) of each converted tile of the parent site."""
    out = []
    for entry in json.loads(manifest_path(parent).read_text(encoding="utf-8"))["tiles"]:
        png, sidecar = tile_paths(entry["tile_id"])
        if not png.exists():
            continue
        tile = json.loads(sidecar.read_text(encoding="utf-8"))
        metres = decode(read_png(png), tile["elev_min_m"], tile["elev_max_m"])
        out.append((tile["bbox_m"], metres, tile["crs"]))
    return out


def window(parents, x: int, y: int, size: int):
    """Parent heights under a square, or None if no single parent holds it."""
    for (left, bottom, right, top), metres, _ in parents:
        if left <= x and bottom <= y and x + size <= right and y + size <= top:
            step = (right - left) / metres.shape[0]
            return metres[int((top - y - size) / step):int((top - y) / step),
                          int((x - left) / step):int((x + size - left) / step)]
    return None


def capture_area(source: str, epsg: int):
    """Where the source has data, in UTM; None means everywhere (NSW is statewide)."""
    if source != "linz_1m":
        return None
    reply = json.loads(get_bytes(CONFIG["sources"][source]["bucket"] + "capture-area.geojson"))
    features = reply.get("features", [reply])
    geographic = shapely.union_all(
        [shapely.make_valid(shape(f.get("geometry", f))) for f in features])
    project = Transformer.from_crs(4326, epsg, always_xy=True).transform
    return shapely.make_valid(transform(project, geographic))


def sample_finer(park: str) -> dict:
    site = CONFIG["extra_sites"][park]
    source = site["source"]
    parents = parent_tiles(site["parent"])
    epsg = int(parents[0][2].split(":")[1])
    area = shapely.union_all([shapely.box(*bbox) for bbox, _, crs in parents if crs == parents[0][2]])
    covered = capture_area(source, epsg)
    tiles = []
    for tier in site["tiers"]:
        size = CONFIG["tiers"][tier]["ground_m"]
        usable, relief = [], []
        for x, y in candidates(area, size):
            heights = window(parents, x, y, size)
            if heights is None or np.mean(heights <= 0.5) > 0.5:  # outside, or mostly sea
                continue
            missing = 0.0
            if covered is not None:
                missing = coarse_fraction(x, y, size, covered)
                if site.get("sea_fill"):  # sea is never surveyed, so only land counts
                    missing = max(0.0, missing - float(np.mean(heights <= 0.5)))
                if missing > CONFIG["rejection"]["max_coarse_fraction"]:
                    continue
            usable.append((x, y, missing))
            relief.append(float(heights.std()))
        picked = stratified(usable, relief, site["per_park"][tier])
        print(f"{park} {tier}: {len(picked)} of {len(usable)} usable squares")
        for x, y, missing in picked:
            bbox = [x, y, x + size, y + size]
            tiles.append({
                "tile_id": f"{park}_{tier}_{epsg}_{x}_{y}", "park": park, "tier": tier,
                "source": source, "crs": f"EPSG:{epsg}", "bbox_m": bbox,
                "size_px": CONFIG["master_size_px"],
                "source_resolution_m": CONFIG["sources"][source]["resolutions_m"][0],
                "coarse_fraction": round(missing, 4), "split": split_for(park, bbox)})
    return {"schema_version": 1, "park": park, "tiles": tiles}
