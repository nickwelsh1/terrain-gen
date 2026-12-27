"""WP5: can the genetic-shaders matcher recover targets, and where does it fall short?"""
import base64
import hashlib
import json
from pathlib import Path

import numpy as np
from PIL import Image

from contracts.config import data_root
from contracts.heights import decode, downsample, read_png
from harness.render import open_harness
from metrics.fingerprint import fingerprint

from .score import distance, flat_metrics, group_gaps, reach, spread

PAGE = "/terrain-lab/search/page.html"
OUT = Path(__file__).resolve().parents[1] / "reports" / "wp5"
SEEDS = (1, 2)
# Nominal scale for shader-made targets, which have no metres of their own.
NOMINAL_RANGE_M, NOMINAL_M_PER_PX = 800.0, 5000 / 512

# Each condition changes one thing from the one before it.
CONDITIONS = {
    "A app as it is": {},
    "B target upright": {"upright": True},
    "C no 8-bit rounding": {"upright": True, "float": True},
    "D same shrinking": {"upright": True, "float": True, "averaged": True},
    "E warp unlocked": {"upright": True, "float": True, "averaged": True, "unlocked": True},
    "F layout matching": {"upright": True, "float": True, "averaged": True, "unlocked": True,
                          "layout": True},
}
REAL_PICKS = {"GRCA": ["T1", "T3"], "ZION": ["T1", "T3"], "GRSM": ["T1", "T3"]}


def b64(array: np.ndarray) -> str:
    return base64.b64encode(np.ascontiguousarray(array, dtype="<f4").tobytes()).decode()


def cached(name: str, make):
    path = data_root() / "diagnosis" / "runs" / f"{name}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    result = make()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result), encoding="utf-8")
    return result


def real_tiles() -> list[dict]:
    """Every converted tile, with metres at 512 px and its fingerprint."""
    out = []
    for sidecar in sorted((data_root() / "tiles").glob("*/*/*.json")):
        tile = json.loads(sidecar.read_text(encoding="utf-8"))
        metres = downsample(decode(read_png(sidecar.with_suffix(".png")),
                                   tile["elev_min_m"], tile["elev_max_m"]), 512)
        tile["metres"] = metres
        tile["m_per_px_512"] = tile["m_per_px"] * 2
        tile["print"] = flat_metrics(fingerprint(metres, tile["m_per_px_512"]))
        out.append(tile)
    return out


def measure(harness, genes: dict, low: float, high: float, m_per_px: float) -> dict:
    """Fingerprint of a shader result, its 0..1 output mapped to low..high metres."""
    heights, _ = harness.render(genes, 512)
    return flat_metrics(fingerprint(low + heights * (high - low), m_per_px))


def match(harness, name: str, options: dict) -> dict:
    return cached(name, lambda: harness.page.evaluate("o => window.diag.match(o)", options))


def recovery(harness, generations: int, scale: dict) -> list[dict]:
    presets = harness.presets()
    targets = {"Jagged Ridges": presets["Jagged Ridges"],
               "Warped Continents": presets["Warped Continents"]}
    for seed in (11, 12):
        targets[f"random {seed}"] = harness.page.evaluate("s => window.diag.randomGenes(s)", seed)
    rows = []
    for index, (label, genes) in enumerate(targets.items()):
        heights, _ = harness.render(genes, 256)
        heights_full, _ = harness.render(genes, 512)
        true_print = measure(harness, genes, 0.0, NOMINAL_RANGE_M, NOMINAL_M_PER_PX)
        png = harness.page.evaluate("g => window.diag.exportPng(g)", genes)
        for condition, flags in CONDITIONS.items():
            for seed in SEEDS:
                source = {"lum": b64(heights)} if flags.get("float") else {"png": png}
                result = match(harness, f"recovery-{index}-{condition[0]}-{seed}-g{generations}",
                               {**source, **flags, "truth": genes,
                                "generations": generations, "seed": seed})
                best, _ = harness.render(result["genes"], 512)
                found = measure(harness, result["genes"], 0.0, NOMINAL_RANGE_M, NOMINAL_M_PER_PX)
                rows.append({
                    "target": label, "condition": condition, "seed": seed,
                    "score": result["score"], "truth_score": result["truthScore"],
                    "pixel_correlation": float(np.corrcoef(best.ravel(), heights_full.ravel())[0, 1]),
                    "distance": distance(found, true_print, scale),
                    "same_noise_type": result["genes"]["noiseType"] == genes["noiseType"],
                    "seconds": result["seconds"]})
                print(f"recovery {label} | {condition} | seed {seed}: score {rows[-1]['score']:.1f}, "
                      f"true genes {rows[-1]['truth_score']:.1f}", flush=True)
    return rows


def picked(tiles: list[dict]) -> list[dict]:
    """One tile per park and tier in REAL_PICKS, never from the test split."""
    out = []
    for park, tiers in REAL_PICKS.items():
        for tier in tiers:
            found = [t for t in tiles if t["park"] == park and t["tier"] == tier and t["split"] != "test"]
            out += found[:1]
    return out


def real(harness, generations: int, tiles: list[dict], scale: dict) -> list[dict]:
    rows = []
    for tile in picked(tiles):
        png_path = data_root() / "tiles" / tile["park"] / tile["tier"] / f"{tile['tile_id']}.png"
        values = read_png(png_path)
        png = base64.b64encode(png_path.read_bytes()).decode()
        lum = downsample(values / 65535.0, 256)
        low, high = tile["elev_min_m"], tile["elev_max_m"]
        for condition, flags in list(CONDITIONS.items())[:5]:
            for seed in SEEDS:
                source = {"lum": b64(lum)} if flags.get("float") else {"png": png}
                result = match(harness, f"real-{tile['tile_id']}-{condition[0]}-{seed}-g{generations}",
                               {**source, **flags, "generations": generations, "seed": seed})
                found = measure(harness, result["genes"], low, high, tile["m_per_px_512"])
                rows.append({
                    "target": tile["tile_id"], "condition": condition, "seed": seed,
                    "score": result["score"], "distance": distance(found, tile["print"], scale),
                    "gaps": group_gaps(found, tile["print"], scale), "genes": result["genes"],
                    "seconds": result["seconds"]})
                print(f"real {tile['tile_id']} | {condition} | seed {seed}: score {rows[-1]['score']:.1f}, "
                      f"distance {rows[-1]['distance']:.2f}", flush=True)
    return rows


def reachability(harness, samples: int, tiles: list[dict], scale: dict) -> dict:
    """Which real values no random shader setting produces, at each target's own scale."""
    targets = picked(tiles)
    prints = {t["tile_id"]: [] for t in targets}
    for seed in range(samples):
        def make(seed=seed):
            genes = harness.page.evaluate("s => window.diag.randomGenes(s)", 1000 + seed)
            heights, _ = harness.render(genes, 512)
            span = float(heights.max() - heights.min()) or 1.0
            unit = (heights - heights.min()) / span  # a free height range: stretch to the target's
            return {t["tile_id"]: flat_metrics(fingerprint(
                t["elev_min_m"] + unit * (t["elev_max_m"] - t["elev_min_m"]), t["m_per_px_512"]))
                for t in targets}
        key = "-".join(t["tile_id"] for t in targets)
        result = cached(f"reach2-{hashlib.sha256(key.encode()).hexdigest()[:8]}-{seed}", make)
        for tile_id, values in result.items():
            prints[tile_id].append(values)
        if (seed + 1) % 25 == 0:
            print(f"reach: {seed + 1} of {samples} shader settings measured", flush=True)
    return reach({t["tile_id"]: t["print"] for t in targets}, prints, scale)


def run(generations: int, samples: int, only: str | None) -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    tiles = real_tiles()
    scale = spread([t["print"] for t in tiles])

    def save(name, data):
        (OUT / f"{name}.json").write_text(json.dumps(data, indent=1), encoding="utf-8")

    with open_harness(PAGE) as harness:
        print(f"GPU: {harness.gpu()}", flush=True)
        if only in (None, "orientation"):
            presets = harness.presets()
            save("orientation", {name: harness.page.evaluate("g => window.diag.orientation(g)", genes)
                                 for name, genes in list(presets.items())[:4]})
        if only in (None, "recovery"):
            save("recovery", recovery(harness, generations, scale))
        if only in (None, "real"):
            rows = real(harness, generations, tiles, scale)
            save("real", rows)
            sheet(harness, rows, tiles)
        if only in (None, "reach"):
            save("reach", reachability(harness, samples, tiles, scale))
    print(f"results in {OUT}")
    return 0


def sheet(harness, rows: list[dict], tiles: list[dict]) -> None:
    """reports/wp5/matches.png: each real target (left) beside its best corrected match (right)."""
    pairs = []
    for tile in picked(tiles):
        mine = [r for r in rows if r["target"] == tile["tile_id"] and r["condition"].startswith("E")]
        best, _ = harness.render(max(mine, key=lambda r: r["score"])["genes"], 512)
        low, high = tile["elev_min_m"], tile["elev_max_m"]
        pairs.append(np.hstack([(tile["metres"] - low) / (high - low), np.ones((512, 8)), best]))
    gap = np.ones((8, pairs[0].shape[1]))
    stacked = np.vstack([part for pair in pairs for part in (pair, gap)][:-1])
    Image.fromarray((np.clip(stacked, 0, 1) * 255).astype(np.uint8)).save(OUT / "matches.png")
