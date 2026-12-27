"""New Zealand 1 m (cloud-optimised GeoTIFF sheets) and New South Wales 5 m downloads."""
import io
import json
import math
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from functools import cache

import numpy as np
import rasterio
import tifffile
from pyproj import Transformer
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

from contracts.config import CONFIG, data_root
from data.net import get_bytes

NODATA = -9999.0


@cache
def linz_sheets() -> tuple:
    """((west, south, east, north), url) of every map sheet. Listed once, then cached."""
    base = CONFIG["sources"]["linz_1m"]["bucket"]
    path = data_root() / "cache" / "linz_sheets.json"
    if not path.exists():
        links = json.loads(get_bytes(base + "collection.json"))["links"]

        def sheet(href):
            item = json.loads(get_bytes(base + href.removeprefix("./")))
            asset = next(iter(item["assets"].values()))["href"]
            return item["bbox"], base + asset.removeprefix("./")

        with ThreadPoolExecutor(8) as pool:
            sheets = list(pool.map(sheet, [l["href"] for l in links if l["rel"] == "item"]))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(sheets), encoding="utf-8")
    return tuple(json.loads(path.read_text(encoding="utf-8")))


def fetch_linz(entry: dict) -> np.ndarray:
    size = entry["size_px"]
    xmin, ymin, xmax, ymax = entry["bbox_m"]
    to_degrees = Transformer.from_crs(int(entry["crs"].split(":")[1]), 4326, always_xy=True)
    west, south, east, north = to_degrees.transform_bounds(xmin, ymin, xmax, ymax)
    out = np.full((size, size), np.nan, dtype=np.float32)
    # The coarsest built-in overview that is still finer than a tile pixel.
    level = int(math.log2(max(1.0, (xmax - xmin) / size))) - 1
    options = {"overview_level": level} if level >= 0 else {}
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=4,
                      GDAL_HTTP_RETRY_DELAY=2):
        for (w, s, e, n), url in linz_sheets():
            if w >= east or e <= west or s >= north or n <= south:
                continue
            with rasterio.open("/vsicurl/" + url, **options) as sheet:
                reproject(rasterio.band(sheet, 1), out,
                          dst_transform=from_bounds(xmin, ymin, xmax, ymax, size, size),
                          dst_crs=entry["crs"], dst_nodata=np.nan, init_dest_nodata=False,
                          resampling=Resampling.bilinear)
    # Lidar returns nothing from the sea. Only where the square reaches the coast is a gap sea.
    if (CONFIG["extra_sites"][entry["park"]].get("sea_fill") and np.isfinite(out).any()
            and np.nanmin(out) < 5):
        out[np.isnan(out)] = 0.0
    out[np.isnan(out)] = NODATA
    return out


def fetch_nsw(entry: dict) -> np.ndarray:
    epsg = entry["crs"].split(":")[1]
    size = entry["size_px"]
    query = urllib.parse.urlencode({
        "bbox": ",".join(map(str, entry["bbox_m"])), "bboxSR": epsg, "imageSR": epsg,
        "size": f"{size},{size}", "format": "tiff", "pixelType": "F32", "noData": NODATA,
        "interpolation": "RSP_BilinearInterpolation", "f": "image"})
    server = CONFIG["sources"]["nsw_5m"]["image_server"]
    blob = get_bytes(f"{server}/exportImage?{query}")
    return tifffile.imread(io.BytesIO(blob)).astype(np.float32)
