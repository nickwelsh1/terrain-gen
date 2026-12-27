import copy
import json

import numpy as np
import pytest

from contracts import cli, config, heights, validate
from contracts.tile_id import make_tile_id, parse_tile_id

FIXTURES = config.CONTRACTS_DIR / "fixtures"
TILES = sorted(FIXTURES.glob("*_T[1-4]_*.json"))
MANIFESTS = sorted(FIXTURES.glob("manifest_*.json"))


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def test_fixtures_cover_both_sources():
    # The finer sources (linz_1m, nsw_5m) write the same tile format, so need no fixtures.
    assert {load(p)["source"] for p in TILES} == {"3dep", "copernicus_glo30"}


@pytest.mark.parametrize("path", TILES, ids=lambda p: p.stem)
def test_fixture_tile_is_valid(path):
    tile = load(path)
    assert validate.validate_tile(tile, master=False) == []
    values = heights.read_png(path.with_suffix(".png"))
    assert values.shape == (tile["size_px"],) * 2
    assert (values.min(), values.max()) == (0, heights.MAX_VALUE)
    # A small fixture is not a master.
    assert validate.validate_tile(tile) == ["size_px must be 1024"]


@pytest.mark.parametrize("path", MANIFESTS, ids=lambda p: p.stem)
def test_fixture_manifest_is_valid(path):
    assert validate.validate_manifest(load(path), master=False) == []


@pytest.mark.parametrize("change", [
    {"source_resolution_m": 30},
    {"source_resolution_m": 10},
    {"water_fraction": 0.31},
    {"nodata_fraction": 0.006},
    {"coarse_fraction": 0.03},
    {"m_per_px": 2.0},
    {"elev_max_m": 0},
    {"tile_id": "GRCA_T1_32612_1_1"},
    {"bbox_m": [398000, 3996000, 399000, 3997000]},
    {"surprise": 1},
])
def test_bad_tiles_are_rejected(change):
    tile = load(next(p for p in TILES if p.stem.startswith("GRCA")))
    tile.update(change)
    assert validate.validate_tile(tile, master=False)


def test_copernicus_is_t4_only():
    tile = load(next(p for p in TILES if p.stem.startswith("TEPR")))
    tile["tier"] = "T3"
    assert validate.validate_tile(tile, master=False)


def test_manifest_overlap_and_duplicates():
    manifest = load(next(p for p in MANIFESTS if p.stem.endswith("GRCA")))
    first = manifest["tiles"][0]

    def shifted(dx):
        tile = copy.deepcopy(first)
        x, y = 398000 + dx, 3996000
        tile["bbox_m"] = [x, y, x + 2000, y + 2000]
        tile["tile_id"] = make_tile_id("GRCA", "T1", 32612, x, y)
        return tile

    for dx, ok in ((1800, True), (1700, False), (0, False)):
        manifest["tiles"] = [first, shifted(dx)]
        assert (validate.validate_manifest(manifest, master=False) == []) is ok


def test_tile_id_round_trip():
    text = "GRCA_T1_32612_398000_3996000"
    assert str(parse_tile_id(text)) == text
    with pytest.raises(ValueError):
        parse_tile_id("grca_T1_32612_398000_3996000")


def test_split_is_stable_and_tepui_holdout():
    assert config.split_for("TEPR") == "test"
    assert config.split_for("ZION") == config.split_for("ZION")


def test_data_root_override(monkeypatch, tmp_path):
    monkeypatch.setenv("TERRAIN_DATA_ROOT", str(tmp_path))
    png, meta = config.tile_paths("GRCA_T1_32612_398000_3996000")
    assert png.parent == meta.parent == tmp_path / "tiles" / "GRCA" / "T1"


def test_height_round_trip_within_one_step(tmp_path):
    metres = np.random.default_rng(1).uniform(-50, 2500, (32, 32))
    values, low, high = heights.encode(metres)
    heights.write_png(tmp_path / "t.png", values)
    back = heights.decode(heights.read_png(tmp_path / "t.png"), low, high)
    assert np.abs(back - metres).max() <= (high - low) / heights.MAX_VALUE


def test_downsample_is_area_average():
    grid = np.arange(16.0).reshape(4, 4)
    assert heights.downsample(grid, 2).tolist() == [[2.5, 4.5], [10.5, 12.5]]


@pytest.mark.parametrize("command", cli.COMMANDS)
def test_command_runs(command, capsys):
    module = cli.COMMANDS[command][0]
    try:
        __import__(module)
    except ModuleNotFoundError:
        assert cli.main([command]) == cli.EXIT_NOT_IMPLEMENTED
        assert "not implemented" in capsys.readouterr().out
    else:
        pytest.skip(f"{module} is implemented; its package tests it")


def test_validate_command():
    assert cli.main(["validate", "--fixture", *map(str, TILES + MANIFESTS)]) == 0
    assert cli.main(["validate", str(TILES[0])]) == 1
    assert cli.main(["nonsense"]) == 2


def test_area_split_bands_and_gap():
    def square(x, size=2000):
        return config.split_for("GRCA", [x, 4000000, x + size, 4000000 + size])

    assert square(240000) == "test"
    assert square(290000) == "validation"
    assert square(398000) == "train"
    assert square(278000) is None  # touches the test/validation edge
    assert square(320000) is None  # inside the gap
    assert square(310000, 20000) is None  # a large square straddling two areas
    assert config.split_for("CANY") == "test"
    with pytest.raises(ValueError):
        config.split_for("GRCA")
