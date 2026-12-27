"""Rock type (Macrostrat), land cover (NLCD) and named landforms (GNIS) for one tile.

Rock type is worldwide (coarser outside the US). Land cover and names are US only,
and NLCD here is the lower 48 states, so Alaska, Hawaii and the islands get none.
"""
import io
import json
import logging
import urllib.parse

import numpy as np
import tifffile
from pyproj import Transformer

from contracts.config import data_root
from data.net import get_bytes, get_json

MACROSTRAT = "https://macrostrat.org/api/v2/geologic_units/map"
NLCD_LAYER = "NLCD_2021_Land_Cover_L48"
NLCD = f"https://www.mrlc.gov/geoserver/mrlc_display/{NLCD_LAYER}/wms"
GNIS = "https://carto.nationalmap.gov/arcgis/rest/services/geonames/MapServer/5/query"

logging.getLogger("tifffile").setLevel(logging.CRITICAL)  # harmless GDAL_NODATA warning

# code: (name, legend colour)
CLASSES = {
    11: ("water", (70, 107, 159)), 12: ("snow_ice", (209, 222, 248)),
    21: ("developed", (222, 197, 197)), 22: ("developed", (217, 146, 130)),
    23: ("developed", (235, 0, 0)), 24: ("developed", (171, 0, 0)),
    31: ("barren", (179, 172, 159)), 41: ("forest", (104, 171, 95)),
    42: ("forest", (28, 95, 44)), 43: ("forest", (181, 197, 143)),
    52: ("shrub", (204, 184, 121)), 71: ("grass", (223, 223, 194)),
    81: ("farm", (220, 217, 57)), 82: ("farm", (171, 108, 40)),
    90: ("wetland", (184, 217, 235)), 95: ("wetland", (108, 159, 184)),
}

# First match wins: metamorphic before volcanic, so "metavolcanic" is not a volcano.
ROCKS = (("metamorphic", ("meta", "gneiss", "schist", "quartzite", "marble", "slate")),
         ("volcanic", ("basalt", "andesite", "rhyolite", "volcanic", "tuff", "lava", "dacite")),
         ("plutonic", ("granit", "diorite", "gabbro", "plutonic", "intrusive", "monzonite")),
         ("sand", ("eolian", "dune")),
         ("unconsolidated", ("alluv", "glacial", "till", "colluv", "unconsolidated", "gravel")),
         ("sedimentary", ("sedimentary", "sandstone", "limestone", "shale", "siltstone",
                          "dolostone", "dolomite", "conglomerate", "evaporite", "mudstone")),
         ("unconsolidated", ("sand", "silt", "clay")))  # loose, after sandstone and friends


def rock_group(unit: dict) -> str | None:
    """From a Macrostrat map unit. "lith" is often empty, so the unit's name counts too."""
    text = " ".join(str(unit.get(k) or "") for k in ("name", "strat_name", "lith")).lower()
    return next((name for name, words in ROCKS if any(w in text for w in words)), None)


def cover_name(colour) -> str | None:
    """Legend class nearest this colour; None for background."""
    code = min(CLASSES, key=lambda c: sum((a - b) ** 2 for a, b in zip(CLASSES[c][1], colour)))
    name, legend = CLASSES[code]
    return name if max(abs(a - b) for a, b in zip(legend, colour)) <= 8 else None


def land_cover(tile: dict) -> dict:
    """{class: share of the square}."""
    query = urllib.parse.urlencode({
        "service": "WMS", "version": "1.1.1", "request": "GetMap", "layers": NLCD_LAYER,
        "styles": "", "bbox": ",".join(map(str, tile["bbox_m"])), "srs": tile["crs"],
        "width": 64, "height": 64, "format": "image/geotiff"})
    with tifffile.TiffFile(io.BytesIO(get_bytes(f"{NLCD}?{query}", timeout=90))) as tif:
        page = tif.pages[0]
        pixels, palette = page.asarray(), page.colormap
    if palette is None:  # blank image: outside the lower 48
        return {}
    shares = {}
    for index, count in zip(*np.unique(pixels, return_counts=True)):
        name = cover_name([int(v) >> 8 for v in palette[:, index]])
        if name:
            shares[name] = shares.get(name, 0.0) + float(count) / pixels.size
    return shares


def rocks(tile: dict) -> dict:
    """{"groups": {rock group: share of 5 points}, "young_volcanic": share}."""
    xmin, ymin, xmax, ymax = tile["bbox_m"]
    to_degrees = Transformer.from_crs(int(tile["crs"].split(":")[1]), 4326, always_xy=True)
    groups, young = {}, 0
    points = [(0.5, 0.5), (0.25, 0.25), (0.25, 0.75), (0.75, 0.25), (0.75, 0.75)]
    for u, v in points:
        lon, lat = to_degrees.transform(xmin + u * (xmax - xmin), ymin + v * (ymax - ymin))
        reply = json.loads(get_bytes(f"{MACROSTRAT}?lat={lat:.5f}&lng={lon:.5f}", timeout=60))
        for unit in reply["success"]["data"]:
            group = rock_group(unit)
            if group:
                groups[group] = groups.get(group, 0.0) + 1 / len(points)
                age = unit.get("b_age")
                young += group == "volcanic" and age is not None and float(age) <= 66
                break
    return {"groups": groups, "young_volcanic": young / len(points)}


def names(tile: dict) -> dict:
    """{feature class: count} of named landforms inside the square."""
    reply = get_json(GNIS, {
        "geometry": ",".join(map(str, tile["bbox_m"])), "geometryType": "esriGeometryEnvelope",
        "inSR": tile["crs"].split(":")[1], "spatialRel": "esriSpatialRelIntersects",
        "outFields": "gaz_featureclass", "returnGeometry": "false"})
    counts = {}
    for feature in reply.get("features", []):
        kind = feature["attributes"]["gaz_featureclass"]
        counts[kind] = counts.get(kind, 0) + 1
    return counts


def lookup(tile: dict) -> tuple[dict, list[str]]:
    """(found, names of the services that failed). Answers are cached one by one."""
    path = data_root() / "cache" / "tags" / f"{tile['tile_id']}.json"
    found = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    failed = []
    asks = [("rocks", rocks)]  # worldwide
    if tile["source"] == "3dep":  # US only
        asks += [("cover", land_cover), ("names", names)]
    for key, ask in asks:
        if key in found:
            continue
        try:
            found[key] = ask(tile)
        except Exception as error:  # a later run asks again
            failed.append(f"{key}: {type(error).__name__}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(found), encoding="utf-8")
    return found, failed


def tags(found: dict) -> list[dict]:
    out = [{"name": f"cover_{k}", "source": "looked_up", "value": round(v, 3)}
           for k, v in sorted(found.get("cover", {}).items()) if v >= 0.05]
    rock = found.get("rocks", {}).get("groups", {})
    out += [{"name": f"rock_{k}", "source": "looked_up", "value": round(v, 2)}
            for k, v in sorted(rock.items())]
    out += [{"name": f"named_{k.lower().replace(' ', '_')}", "source": "looked_up", "value": v}
            for k, v in sorted(found.get("names", {}).items())]
    return out
