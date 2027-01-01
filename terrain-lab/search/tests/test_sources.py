import json

import numpy as np
import pytest
from PIL import Image

from contracts.config import tile_paths
from contracts.heights import encode, write_png
from search.sources import apply, load_tiles, picture, tiles_for

A, B, C = "AAAA_T3_32612_0_0", "AAAA_T3_32612_1_0", "BBBB_T1_32612_0_0"



def tile(tile_id, group, park="AAAA", tier="T3"):
    return {"id": tile_id, "park": park, "tier": tier, "group": group, "also": []}


def test_tiles_for_puts_10km_first_and_takes_parks_in_turn():
    tiles = {t["id"]: t for t in [
        tile(C, "canyon", "BBBB", "T1"), tile(A, "canyon"), tile(B, "canyon"),
        tile("CCCC_T3_32612_0_0", "canyon", "CCCC"), tile("DDDD_T3_32612_0_0", "mesa", "DDDD")]}
    assert [t["id"] for t in tiles_for("canyon", tiles, {})] == [A, "CCCC_T3_32612_0_0", B, C]


def test_tiles_for_includes_tiles_moved_into_the_group():
    tiles = {A: tile(A, "mesa")}
    assert tiles_for("canyon", tiles, {}) == []
    review = apply({}, tiles, {"tile": A, "group": "mesa",
                               "answer": {"fits": False, "move_to": "canyon"}})
    assert [t["id"] for t in tiles_for("canyon", tiles, review)] == [A]


def test_apply_stores_and_clears_one_verdict_per_tile_and_group():
    tiles = {A: tile(A, "canyon")}
    review = apply({}, tiles, {"tile": A, "group": "canyon",
                               "answer": {"fits": True, "reference": True}})
    assert review[A]["canyon"]["reference"] is True
    apply(review, tiles, {"tile": A, "group": "canyon",
                          "answer": {"fits": False, "reference": True}})
    assert review[A]["canyon"]["reference"] is False   # a tile that does not fit is no reference
    assert apply(review, tiles, {"tile": A, "group": "canyon", "answer": None}) == {}


@pytest.mark.parametrize("change", [
    {"tile": "nope", "group": "canyon", "answer": None},
    {"tile": A, "group": "nope", "answer": None},
    {"tile": A, "group": "canyon", "answer": {"fits": "yes"}},
    {"tile": A, "group": "canyon", "answer": {"fits": False, "move_to": "nope"}},
])
def test_apply_refuses_bad_changes(change):
    with pytest.raises(ValueError):
        apply({}, {A: tile(A, "canyon")}, change)


def test_pictures_keep_the_height_range_and_smoothing_removes_detail(tmp_path, monkeypatch):
    monkeypatch.setenv("TERRAIN_DATA_ROOT", str(tmp_path))
    metres = np.random.default_rng(1).uniform(100, 300, (1024, 1024))
    values, low, high = encode(metres)
    png, sidecar = tile_paths(A)
    png.parent.mkdir(parents=True)
    write_png(png, values)
    sidecar.write_text(json.dumps({
        "tile_id": A, "park": "AAAA", "tier": "T3", "m_per_px": 10.0, "size_px": 1024,
        "elev_min_m": low, "elev_max_m": high, "source_resolution_m": 10,
        "tags": [{"name": "group", "value": "canyon"}]}), encoding="utf-8")

    assert load_tiles()[A]["km"] == 10.24
    sharp = np.asarray(Image.open(picture(A, "h", 0, 1024)), dtype=float)
    smooth = np.asarray(Image.open(picture(A, "h", 500, 1024)), dtype=float)
    assert (sharp.min(), sharp.max()) == (0, 255)
    assert smooth.std() < sharp.std() / 5
    assert Image.open(picture(A, "s", 100, 384)).size == (384, 384)
