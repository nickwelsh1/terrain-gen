"""sample PARK... [--limit T1=3,T2=2]   write manifests/<PARK>.json
check-coverage PARK...             re-check the squares in existing manifests
"""
import argparse
import io
import json

import numpy as np
import shapely
import tifffile
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform

from contracts.config import CONFIG, manifest_path, split_for
from contracts.tile_id import make_tile_id
from contracts.validate import validate_manifest
from data.net import get_bytes, get_json

from .finer import sample_finer
from .placement import candidates, coarse_fraction, stratified, utm_epsg
from .sites import BOXES, SUMMITS

THREEDEP = CONFIG["sources"]["3dep"]


def to_utm(geometry, epsg: int):
    project = Transformer.from_crs(4326, epsg, always_xy=True).transform
    return transform(project, geometry)


def park_area(park: str):
    """(UTM polygon, epsg) for an NPS unit or a hand-drawn site."""
    if park in SUMMITS:
        geographic = shapely.MultiPoint(SUMMITS[park])
    elif park in BOXES:
        geographic = shapely.box(*BOXES[park])
    else:
        reply = get_json(CONFIG["park_boundaries"] + "/query", {
            "where": f"UNIT_CODE='{park}'", "outFields": "UNIT_CODE", "outSR": 4326,
            "geometryPrecision": 5, "maxAllowableOffset": 0.0005, "f": "geojson"})
        if not reply.get("features"):
            raise SystemExit(f"no boundary found for {park}")
        geographic = shapely.union_all([shapely.make_valid(shape(f["geometry"])) for f in reply["features"]])
    centre = geographic.centroid
    epsg = utm_epsg(centre.x, centre.y)
    return shapely.make_valid(to_utm(geographic, epsg)), epsg


def coverage(area, epsg: int, resolution: int):
    """Union of 3DEP project footprints at this resolution over the park (UTM)."""
    bounds = ",".join(f"{v:.0f}" for v in area.bounds)
    shapes, offset = [], 0
    while True:
        layer = THREEDEP["index_layers"][str(resolution)]
        reply = get_json(f"{THREEDEP['index_server']}/{layer}/query", {
            "geometry": bounds, "geometryType": "esriGeometryEnvelope", "inSR": epsg,
            "spatialRel": "esriSpatialRelIntersects", "outSR": epsg, "outFields": "project",
            "maxAllowableOffset": 30, "resultOffset": offset, "f": "geojson"})
        features = reply.get("features", [])
        shapes += [shapely.make_valid(shape(f["geometry"])) for f in features if f.get("geometry")]
        offset += len(features)
        if not (reply.get("exceededTransferLimit")
                or reply.get("properties", {}).get("exceededTransferLimit")) or not features:
            return shapely.union_all(shapes) if shapes else None


def overview(area, epsg: int):
    """Coarse elevation of the whole park, used only to rank squares by relief."""
    for pixels in (2000, 1000):
        try:
            return _overview(area, epsg, pixels)
        except Exception as error:
            print(f"overview at {pixels} px failed: {error}")
    return _overview(area, epsg, 500)


def _overview(area, epsg: int, pixels: int):
    xmin, ymin, xmax, ymax = area.bounds
    step = max(xmax - xmin, ymax - ymin) / pixels
    step = max(step, 100.0)
    width, height = int(np.ceil((xmax - xmin) / step)), int(np.ceil((ymax - ymin) / step))
    xmax, ymin = xmin + width * step, ymax - height * step
    reply = get_json(THREEDEP["image_server"] + "/exportImage", {
        "bbox": f"{xmin},{ymin},{xmax},{ymax}", "bboxSR": epsg, "imageSR": epsg,
        "size": f"{width},{height}", "format": "tiff", "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation"})
    heights = tifffile.imread(io.BytesIO(get_bytes(reply["href"]))).astype(np.float64)
    heights[~((heights > -500) & (heights < 9000))] = np.nan
    return heights, xmin, ymax, step


def relief(view, x: int, y: int, size_m: int) -> float:
    if view is None:
        return 0.0
    heights, left, top, step = view
    window = heights[max(0, int((top - y - size_m) / step)):int((top - y) / step) + 1,
                     max(0, int((x - left) / step)):int((x + size_m - left) / step) + 1]
    window = window[np.isfinite(window)]
    return float(window.std()) if window.size else 0.0


def entry(park, tier, source, epsg, x, y, resolution, coarse) -> dict:
    size = CONFIG["tiers"][tier]["ground_m"]
    return {
        "tile_id": make_tile_id(park, tier, epsg, x, y), "park": park, "tier": tier,
        "source": source, "crs": f"EPSG:{epsg}", "bbox_m": [x, y, x + size, y + size],
        "size_px": CONFIG["master_size_px"], "source_resolution_m": resolution,
        "coarse_fraction": round(coarse, 4), "split": split_for(park, [x, y, x + size, y + size])}


def centred(points, size_m: int) -> list[tuple[int, int]]:
    """Lower-left corners of squares centred on UTM points, snapped to 1 km."""
    return [(round((p.x - size_m / 2) / 1000) * 1000, round((p.y - size_m / 2) / 1000) * 1000)
            for p in points.geoms]


def sample(park: str, limits: dict | None) -> dict:
    site = CONFIG["extra_sites"].get(park, {})
    if "parent" in site:
        return sample_finer(park)
    source = site.get("source", "3dep")
    area, epsg = park_area(park)
    view = overview(area, epsg) if source == "3dep" else None
    footprints = {}
    if source == "3dep":
        footprints = {r: coverage(area, epsg, r) for r in THREEDEP["resolutions_m"]}
    tiles = []
    for tier, spec in CONFIG["tiers"].items():
        if tier not in site.get("tiers", list(CONFIG["tiers"])) or (
                source != "3dep" and tier not in CONFIG["sources"][source]["tiers"]):
            continue
        size = spec["ground_m"]
        wanted = spec["per_park"] if limits is None else limits.get(tier, 0)
        if not wanted:
            continue
        usable = []  # (x, y, resolution, coarse)
        for x, y in centred(area, size) if park in SUMMITS else candidates(area, size):
            if split_for(park, [x, y, x + size, y + size]) is None:
                continue  # too close to a held-back area
            if source != "3dep":
                usable.append((x, y, 30, 0.0))
                continue
            for r in THREEDEP["resolutions_m"]:
                if r > spec["max_source_m"]:
                    break
                missing = coarse_fraction(x, y, size, footprints[r])
                if missing <= CONFIG["rejection"]["max_coarse_fraction"]:
                    usable.append((x, y, r, missing))
                    break
        if park in SUMMITS:
            wanted = len(usable)  # every listed summit
        picked = stratified(usable, [relief(view, u[0], u[1], size) for u in usable], wanted)
        tiles += [entry(park, tier, source, epsg, *u) for u in picked]
        print(f"{park} {tier}: {len(picked)} of {len(usable)} usable squares")
    return {"schema_version": 1, "park": park, "tiles": tiles}


def check(park: str) -> int:
    path = manifest_path(park)
    manifest = json.loads(path.read_text(encoding="utf-8"))
    area, epsg = park_area(park)
    footprints = {}
    bad = 0
    for tile in manifest["tiles"]:
        if tile["source"] != "3dep":
            continue
        r = tile["source_resolution_m"]
        if r not in footprints:
            footprints[r] = coverage(area, epsg, r)
        x, y, xmax, _ = tile["bbox_m"]
        missing = coarse_fraction(x, y, xmax - x, footprints[r])
        if missing > CONFIG["rejection"]["max_coarse_fraction"]:
            bad += 1
            print(f"{tile['tile_id']}: {missing:.1%} not covered at {r} m")
    print(f"{park}: {bad} squares fail coverage")
    return int(bad > 0)


def main(command: str, argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=command)
    parser.add_argument("parks", nargs="+")
    parser.add_argument("--limit", help="squares per tier, e.g. T1=3,T2=2 (others 0)")
    args = parser.parse_args(argv)
    if command == "check-coverage":
        return max(check(p) for p in args.parks)
    limits = None
    if args.limit:
        limits = {k: int(v) for k, v in (pair.split("=") for pair in args.limit.split(","))}
    failed = 0
    for park in args.parks:
        manifest = sample(park, limits)
        errors = validate_manifest(manifest)
        if errors:
            print("\n".join(errors[:10]))
            failed = 1
            continue
        path = manifest_path(park)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")
        print(f"{park}: {len(manifest['tiles'])} squares -> {path}")
    return failed
