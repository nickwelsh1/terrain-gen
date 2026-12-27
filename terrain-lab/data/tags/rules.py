"""Landform groups from simple rules. Rules make mistakes: check the contact sheet."""


def groups(v: dict, found: dict, lat: float) -> list[str]:
    """Every matching group, most specific first. v is computed.summary()."""
    cover = found.get("cover", {})
    rocks = found.get("rocks", {})
    rock = rocks.get("groups", {})
    named = found.get("names", {})
    high = min(4000.0, max(500.0, 3200.0 - 90.0 * (abs(lat) - 36.0)))  # roughly the treeline
    out = []
    dunes = (rock.get("sand", 0) >= 0.6 and v["relief_m"] < 300  # sand with real slopes,
             and 8 < v["slope_p95_deg"] < 36 and cover.get("forest", 0) < 0.2)  # not sand flats
    if dunes:
        out.append("dune_field")
    if v["slope_median_deg"] < 3 and v["slope_p95_deg"] < 12:
        out.append("plain")
    if rocks.get("young_volcanic", 0) >= 0.6 or (
            named.get("Crater", 0) + named.get("Lava", 0) >= 2 and rock.get("volcanic", 0) >= 0.4):
        out.append("volcanic")
    if cover.get("snow_ice", 0) >= 0.05 and v["relief_m"] > 300:
        out.append("glacial_valley")
    if v["elev_max_m"] > high and v["slope_median_deg"] > 18 and cover.get("forest", 0) < 0.6:
        out.append("alpine")
    if not dunes and v["mesa_count"] >= 1 and v["mesa_area_share"] >= 0.12 and v["slope_p95_deg"] > 25:
        out.append("mesa")
    if (cover.get("barren", 0) >= 0.4 and v["relief_m"] < 300 and v["slope_median_deg"] > 8
            and v["drainage_km_per_km2"] > 1.5):
        out.append("badlands")
    if (not dunes and v["hypsometric_integral"] > 0.5 and v["relief_m"] > 150 and v["slope_p95_deg"] > 32
            and cover.get("forest", 0) < 0.7):
        out.append("canyon")
    if v["relief_m"] > 150 and v["slope_p95_deg"] <= 45 and cover.get("forest", 0) >= 0.6:
        out.append("rounded_mountains")
    return out or [fallback(v)]


def fallback(v: dict) -> str:
    """A broad shape group, by measurement only, for tiles no specific rule claims."""
    if v["slope_median_deg"] < 3:
        return "escarpment"  # mostly flat, with steep edges (flatter ones are "plain")
    if v["slope_p95_deg"] > 45:
        return "cliffs"
    if v["relief_m"] < 150:
        return "hills"
    if v["slope_median_deg"] < 12:
        return "foothills"
    return "mountains"
