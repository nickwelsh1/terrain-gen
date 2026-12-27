import json

import numpy as np

from contracts.config import tile_paths
from contracts.heights import decode, read_png
from data.fetch.convert import convert_tile, fill_nodata, water_fraction
from data.fetch.sources import copernicus_name

ENTRY = {
    "tile_id": "GRCA_T1_32612_398000_3996000", "park": "GRCA", "tier": "T1", "source": "3dep",
    "crs": "EPSG:32612", "bbox_m": [398000, 3996000, 400000, 3998000], "size_px": 1024,
    "source_resolution_m": 1, "coarse_fraction": 0.0, "split": "train"}


def slope():
    y, x = np.mgrid[0:1024, 0:1024]
    return 1000 + 0.5 * x + 0.25 * y


def test_round_trip_within_one_step(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRAIN_DATA_ROOT", str(tmp_path))
    raw = slope().astype(np.float32)
    assert convert_tile(ENTRY, raw) == []
    png, sidecar = tile_paths(ENTRY["tile_id"])
    tile = json.loads(sidecar.read_text(encoding="utf-8"))
    back = decode(read_png(png), tile["elev_min_m"], tile["elev_max_m"])
    step = (tile["elev_max_m"] - tile["elev_min_m"]) / 65535
    assert np.abs(back - raw).max() <= step


def test_rejects_nodata_and_water(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRAIN_DATA_ROOT", str(tmp_path))
    holes = slope()
    holes[:100] = -9999
    assert convert_tile(ENTRY, holes)[0].startswith("nodata")
    lake = slope()
    lake[:512] = 900
    assert convert_tile(ENTRY, lake)[0].startswith("water")
    assert not tile_paths(ENTRY["tile_id"])[0].exists()


def test_fill_and_water_helpers():
    filled, fraction = fill_nodata(np.array([[1.0, np.nan], [1.0, 1.0]]))
    assert fraction == 0.25 and np.isfinite(filled).all()
    assert water_fraction(slope()) == 0.0


def test_copernicus_name():
    assert copernicus_name(5, -61) == "Copernicus_DSM_COG_10_N05_00_W061_00_DEM"
    assert copernicus_name(-15, 170) == "Copernicus_DSM_COG_10_S15_00_E170_00_DEM"
