"""Download one square of raw float heights (row 0 = north) into the cache."""
import io
import os
import urllib.error
import urllib.parse
from pathlib import Path

import numpy as np
import tifffile
from pyproj import Transformer
from scipy import ndimage

from contracts.config import CONFIG, data_root
from data.net import get_bytes, get_json

from .finer import fetch_linz, fetch_nsw

SERVER = CONFIG["sources"]["3dep"]["image_server"]
BUCKET = CONFIG["sources"]["copernicus_glo30"]["bucket"]
NODATA = -9999.0


def cache_path(tile_id: str) -> Path:
    return data_root() / "cache" / f"{tile_id}.npy"


def _save(path: Path, save, value) -> None:
    """Write via a temporary file so an interrupted run never leaves a partial one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(path.name + ".part")
    with open(part, "wb") as handle:
        save(handle, value)
    os.replace(part, path)


def fetch_3dep(entry: dict) -> np.ndarray:
    epsg = entry["crs"].split(":")[1]
    size = entry["size_px"]
    reply = get_json(SERVER + "/exportImage", {
        "bbox": ",".join(map(str, entry["bbox_m"])), "bboxSR": epsg, "imageSR": epsg,
        "size": f"{size},{size}", "format": "tiff", "pixelType": "F32",
        "noData": NODATA, "interpolation": "RSP_BilinearInterpolation"})
    href = reply["href"]
    if urllib.parse.urlparse(href).hostname != urllib.parse.urlparse(SERVER).hostname:
        raise RuntimeError(f"unexpected download host in {href}")
    xmin, ymin, xmax, ymax = entry["bbox_m"]
    got = reply["extent"]
    if max(abs(got["xmin"] - xmin), abs(got["ymin"] - ymin),
           abs(got["xmax"] - xmax), abs(got["ymax"] - ymax)) > 1:
        raise RuntimeError(f"service returned a different extent: {got}")
    return tifffile.imread(io.BytesIO(get_bytes(href))).astype(np.float32)


def copernicus_name(lat: int, lon: int) -> str:
    """Tile named by its south-west corner in whole degrees."""
    ns, ew = "N" if lat >= 0 else "S", "E" if lon >= 0 else "W"
    return f"Copernicus_DSM_COG_10_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM"


def _degree_tile(lat: int, lon: int) -> tuple[np.ndarray, float, float, float, float]:
    """(heights, west, north, lon step, lat step) of one 1 x 1 degree tile."""
    name = copernicus_name(lat, lon)
    path = data_root() / "cache" / "copernicus" / f"{name}.tif"
    if not path.exists():
        try:
            blob = get_bytes(f"{BUCKET}{name}/{name}.tif", timeout=600)
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            # There is no file for a degree of open ocean: it is all sea level.
            return np.zeros((2, 2), np.float32), lon, lat + 1, 1.0, 1.0
        _save(path, lambda handle, data: handle.write(data), blob)
    with tifffile.TiffFile(path) as tif:
        page = tif.pages[0]
        step_x, step_y = page.tags["ModelPixelScaleTag"].value[:2]
        west, north = page.tags["ModelTiepointTag"].value[3:5]
        return page.asarray(), west, north, step_x, step_y


def fetch_copernicus(entry: dict) -> np.ndarray:
    """Bilinear sample of the 30 m degree tiles onto the square's UTM grid."""
    size = entry["size_px"]
    xmin, ymin, xmax, ymax = entry["bbox_m"]
    step = (xmax - xmin) / size
    x, y = np.meshgrid(xmin + (np.arange(size) + 0.5) * step, ymax - (np.arange(size) + 0.5) * step)
    to_degrees = Transformer.from_crs(int(entry["crs"].split(":")[1]), 4326, always_xy=True)
    lon, lat = to_degrees.transform(x, y)
    out = np.full((size, size), NODATA, dtype=np.float32)
    for south in range(int(np.floor(lat.min())), int(np.floor(lat.max())) + 1):
        for west in range(int(np.floor(lon.min())), int(np.floor(lon.max())) + 1):
            heights, left, top, step_x, step_y = _degree_tile(south, west)
            here = (np.floor(lat) == south) & (np.floor(lon) == west)
            rows = (top - lat[here]) / step_y
            cols = (lon[here] - left) / step_x
            # Tiepoint convention: sample (0, 0) sits at (left, top).
            out[here] = ndimage.map_coordinates(heights, [rows, cols], order=1, mode="nearest")
    return out


def fetch_raw(entry: dict) -> Path:
    """Cached: a second run downloads nothing."""
    path = cache_path(entry["tile_id"])
    if not path.exists():
        fetch = {"3dep": fetch_3dep, "copernicus_glo30": fetch_copernicus,
                 "linz_1m": fetch_linz, "nsw_5m": fetch_nsw}[entry["source"]]
        _save(path, np.save, fetch(entry))
    return path
