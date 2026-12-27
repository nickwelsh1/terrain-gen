from data.tags import lookup, rules

FLAT = {"relief_m": 20, "elev_max_m": 100, "slope_median_deg": 1, "slope_p95_deg": 4,
        "drainage_km_per_km2": 1.0, "hypsometric_integral": 0.5, "mesa_count": 0,
        "mesa_area_share": 0.0}


def test_rock_groups():
    group = lambda lith, name="": lookup.rock_group({"lith": lith, "name": name})
    assert group("Major:{metavolcanic}") == "metamorphic"
    assert group("basalt flows") == "volcanic"
    assert group("", "Great Sand Dunes") == "sand"
    assert group("Major:{unconsolidated silt,sand}", "Gypsiferous eolian deposits") == "sand"
    assert group("Major:{sandstone}") == "sedimentary"
    assert group("sand, silt") == "unconsolidated"
    assert group("") is None


def test_cover_colours():
    assert lookup.cover_name((71, 107, 160)) == "water"
    assert lookup.cover_name((28, 99, 48)) == "forest"
    assert lookup.cover_name((0, 0, 0)) is None


def test_groups():
    assert rules.groups(FLAT, {}, 36) == ["plain"]
    canyon = {**FLAT, "relief_m": 900, "slope_median_deg": 20, "slope_p95_deg": 55,
              "hypsometric_integral": 0.7}
    assert rules.groups(canyon, {}, 36) == ["canyon"]
    wooded = {**canyon, "slope_p95_deg": 38, "hypsometric_integral": 0.4}
    assert rules.groups(wooded, {"cover": {"forest": 0.95}}, 36) == ["rounded_mountains"]


def test_dunes_need_sand_and_slopes():
    sand = {"rocks": {"groups": {"sand": 1.0}}}
    assert rules.groups({**FLAT, "slope_p95_deg": 20, "slope_median_deg": 6}, sand, 33) == ["dune_field"]
    assert rules.groups(FLAT, sand, 33) == ["plain"]


def test_fallback_groups():
    hill = {**FLAT, "relief_m": 100, "slope_median_deg": 8, "slope_p95_deg": 20}
    assert rules.groups(hill, {}, 36) == ["hills"]
    assert rules.groups({**hill, "relief_m": 400}, {}, 36) == ["foothills"]
    assert rules.groups({**hill, "relief_m": 400, "slope_median_deg": 20}, {}, 36) == ["mountains"]
    assert rules.groups({**hill, "slope_p95_deg": 60}, {}, 36) == ["cliffs"]
    assert rules.groups({**hill, "slope_median_deg": 1}, {}, 36) == ["escarpment"]
