"""Tags read straight from a tile's fingerprint."""


def summary(metrics: dict, tile: dict) -> dict:
    """The few numbers the grouping rules use."""
    slopes = metrics["slope_percentiles_deg"]  # 5, 25, 50, 75, 95 %
    shares = metrics["geomorphons"]
    return {
        "relief_m": tile["elev_max_m"] - tile["elev_min_m"],
        "elev_max_m": tile["elev_max_m"],
        "slope_median_deg": slopes[2],
        "slope_spread_deg": slopes[3] - slopes[1],
        "slope_p95_deg": slopes[4],
        "drainage_km_per_km2": metrics["drainage"]["density_km_per_km2"],
        "anisotropy": metrics["anisotropy"],
        "hypsometric_integral": metrics["hypsometric_integral"],
        "flat_share": shares.get("flat", 0.0),
        "ridge_share": shares.get("ridge", 0.0),
        "valley_share": shares.get("valley", 0.0),
        "mesa_count": metrics["mesas"]["count"],
        "mesa_area_share": metrics["mesas"]["area_fraction"],
    }


def tags(values: dict) -> list[dict]:
    return [{"name": name, "source": "computed", "value": round(float(value), 4)}
            for name, value in values.items()]
