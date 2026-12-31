"""Schema validation plus the cross-field rules JSON Schema cannot express."""
import json
from functools import cache

from jsonschema import Draft202012Validator

from .config import CONFIG, CONTRACTS_DIR, rejection_limit, split_for
from .tile_id import TileId, parse_tile_id


@cache
def _validator(name: str) -> Draft202012Validator:
    schema = json.loads((CONTRACTS_DIR / f"{name}.schema.json").read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(schema)
    return Draft202012Validator(schema)


def _schema_errors(name: str, document) -> list[str]:
    return [f"{e.json_path}: {e.message}" for e in _validator(name).iter_errors(document)]


def _placement_errors(tile: dict, master: bool) -> list[str]:
    """Rules shared by tile JSON and manifest entries."""
    errors = []
    tier = CONFIG["tiers"][tile["tier"]]
    xmin, ymin, xmax, ymax = tile["bbox_m"]
    if (xmax - xmin, ymax - ymin) != (tier["ground_m"], tier["ground_m"]):
        errors.append(f"bbox_m must be {tier['ground_m']} m square for {tile['tier']}")
    expected = TileId(tile["park"], tile["tier"], int(tile["crs"].split(":")[1]), xmin, ymin)
    if parse_tile_id(tile["tile_id"]) != expected:
        errors.append(f"tile_id does not match the other fields, expected {expected}")
    if master and tile["size_px"] != CONFIG["master_size_px"]:
        errors.append(f"size_px must be {CONFIG['master_size_px']}")
    if tile["source"] != "copernicus_glo30" and tile["source_resolution_m"] > tier["max_source_m"]:
        errors.append(f"source_resolution_m is too coarse for {tile['tier']}")
    area = CONFIG["area_splits"].get(tile["park"])
    if area and tile["crs"] != area["crs"]:
        errors.append(f"crs must be {area['crs']} for {tile['park']}")
    site = CONFIG["extra_sites"].get(tile["park"])
    if site and (tile["source"] != site["source"] or tile["tier"] not in site["tiers"]):
        errors.append(f"{tile['park']} only allows {site['source']} at {site['tiers']}")
    split = split_for(tile["park"], tile["bbox_m"])
    if split is None:
        errors.append(f"square is inside the gap between {tile['park']} split areas")
    elif tile["split"] != split:
        errors.append(f"split must be {split} for {tile['park']}")
    if tile["coarse_fraction"] > CONFIG["rejection"]["max_coarse_fraction"]:
        errors.append("coarse_fraction is over the rejection limit")
    return errors


def validate_tile(tile: dict, *, master: bool = True) -> list[str]:
    """Errors for one tile JSON; [] means valid. master=False allows small fixtures."""
    errors = _schema_errors("tile", tile)
    if errors:
        return errors
    errors = _placement_errors(tile, master)
    if abs(tile["m_per_px"] * tile["size_px"] - (tile["bbox_m"][2] - tile["bbox_m"][0])) > 1e-6:
        errors.append("m_per_px * size_px must equal the bbox width")
    if tile["elev_max_m"] < tile["elev_min_m"]:
        errors.append("elev_max_m is below elev_min_m")
    for key in ("nodata_fraction", "water_fraction"):
        if tile[key] > rejection_limit(f"max_{key}", tile["park"]):
            errors.append(f"{key} is over the rejection limit")
    return errors


def validate_manifest(manifest: dict, *, master: bool = True) -> list[str]:
    errors = _schema_errors("manifest", manifest)
    if errors:
        return errors
    seen = []
    limit = CONFIG["rejection"]["max_overlap_fraction"]
    for tile in manifest["tiles"]:
        name = tile["tile_id"]
        errors += [f"{name}: {e}" for e in _placement_errors(tile, master)]
        if tile["park"] != manifest["park"]:
            errors.append(f"{name}: park differs from the manifest")
        for other in seen:
            if other["tile_id"] == name:
                errors.append(f"{name}: duplicate")
            elif (other["tier"], other["crs"]) == (tile["tier"], tile["crs"]):
                a, b = tile["bbox_m"], other["bbox_m"]
                width = max(0, min(a[2], b[2]) - max(a[0], b[0]))
                height = max(0, min(a[3], b[3]) - max(a[1], b[1]))
                if width * height > limit * (a[2] - a[0]) * (a[3] - a[1]):
                    errors.append(f"{name}: overlaps {other['tile_id']} by more than {limit:.0%}")
        seen.append(tile)
    return errors
