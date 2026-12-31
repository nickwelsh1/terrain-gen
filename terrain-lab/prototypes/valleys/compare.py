"""python -m prototypes.valleys.compare   score, time and picture the three valley methods.

Writes reports/valleys.png (real tiles in the top row). Scores: lower is more like real land.
"""
import base64

import numpy as np
from PIL import Image, ImageDraw

from contracts.heights import decode, downsample, read_png
from harness.render import REPO, open_harness
from metrics.fingerprint import fingerprint
from search.gate_b import flat_metrics, load_weights, score, sidecars, spread

PAGE = "/terrain-lab/prototypes/valleys/index.html"
METHODS = ["network", "phacelle", "hybrid"]
GROUPS = {"alpine", "rounded_mountains", "mountains", "foothills"}
SIZE = 512


def shade(heights: np.ndarray, m_per_px: float) -> Image.Image:
    gy, gx = np.gradient(heights * 1.5 / m_per_px)
    light = (gx * 0.5 + gy * 0.5 + 0.707) / np.sqrt(gx ** 2 + gy ** 2 + 1)
    return Image.fromarray((np.clip(light, 0, 1) * 255).astype(np.uint8))


def main(count: int = 12) -> None:
    tiles = list(sidecars())
    reference = [flat_metrics(t["metrics"]) for _, t in tiles if t["split"] == "train"]
    scale, weights = spread(reference), load_weights()
    pool = [(p, t) for p, t in tiles
            if t["split"] == "train" and t["tier"] in ("T2", "T3") and t["water_fraction"] < 0.02
            and next(tag["value"] for tag in t["tags"] if tag["name"] == "group") in GROUPS]
    # Not the tiles used to tune the settings.
    chosen = [pool[i] for i in np.random.default_rng(99).choice(len(pool), count, replace=False)]
    real = [(downsample(decode(read_png(p.with_suffix(".png")), t["elev_min_m"], t["elev_max_m"]),
                        SIZE), t["m_per_px"] * t["size_px"] / SIZE) for p, t in chosen]
    rows = [("real", [shade(h, mpp) for h, mpp in real[:4]])]
    with open_harness(PAGE) as harness:
        for method, name in enumerate(METHODS):
            scores, images, times = [], [], []
            for i, (metres, m_per_px) in enumerate(real):
                options = {"method": method, "seed": 11 + 97 * (i + 50), "cells": 3 + (i + 50) % 3}
                reply = harness.page.evaluate("o => window.harness.heights(o)", options)
                times.append(reply["ms"])
                raw = np.frombuffer(base64.b64decode(reply["data"]), dtype="<f4")
                side = int(round(raw.size ** 0.5))
                h = np.asarray(Image.fromarray(raw.reshape(side, side)).resize(
                    (SIZE, SIZE), Image.BOX), dtype=np.float64)
                h = (h - h.min()) / max(float(np.ptp(h)), 1e-9) * float(np.ptp(metres))
                prints = flat_metrics(fingerprint(h, m_per_px))
                scores.append(score(prints, reference, scale, weights))
                images.append(shade(h, m_per_px))
            print(f"{name}: score {np.mean(scores):.3f}, {np.median(times):.0f} ms at {side} px")
            rows.append((name, images[:4]))
    sheet = Image.new("L", (4 * 384, len(rows) * 384))
    for y, (label, images) in enumerate(rows):
        for x, image in enumerate(images):
            cell = image.resize((384, 384))
            if x == 0:
                ImageDraw.Draw(cell).text((6, 6), label, fill=255)
            sheet.paste(cell, (x * 384, y * 384))
    out = REPO / "terrain-lab" / "reports" / "valleys.png"
    out.parent.mkdir(exist_ok=True)
    sheet.save(out)


if __name__ == "__main__":
    main()
