"""python -m data.review PARK...   build reports/gate-a.html for checking tiles by eye."""
import html
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from contracts.config import data_root
from contracts.heights import decode, read_png

OUT = Path(__file__).resolve().parents[1] / "reports"

PAGE = """<!doctype html>
<meta charset="utf-8"><title>Gate A: pilot tiles</title><link rel="icon" href="data:,">
<style>
body{{margin:16px;font:14px system-ui,sans-serif;background:#16181c;color:#e6e6e6}}
main{{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:16px}}
figure{{margin:0}} img{{width:100%;aspect-ratio:1;display:block}}
.shade{{display:none}} body.lit .shade{{display:block}} body.lit .height{{display:none}}
button{{font:inherit;padding:6px 14px;margin-bottom:12px}} a{{color:#9cc8ff}}
</style>
<h1>Gate A: pilot tiles</h1>
<p>Look for: blurry or blocky patches (upsampled data), straight steps or seams, and places
that do not look like the park. Click an image to open it at full size (1024 px).</p>
<button onclick="document.body.classList.toggle('lit')">Switch height / hillshade</button>
<main>{cards}</main>
"""


def hillshade(h: np.ndarray, m: float) -> np.ndarray:
    """Sun from the north-west, 45 degrees up."""
    dy, dx = np.gradient(h, m)
    normal = np.dstack([-dx, dy, np.ones_like(h)])
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    return (np.clip(normal @ np.array([-0.5, 0.5, 0.707]), 0, 1) * 255).astype(np.uint8)


def main(parks: list[str]) -> int:
    (OUT / "gate-a").mkdir(parents=True, exist_ok=True)
    cards = []
    for park in parks:
        for sidecar in sorted((data_root() / "tiles" / park).glob("*/*.json")):
            tile = json.loads(sidecar.read_text(encoding="utf-8"))
            values = read_png(sidecar.with_suffix(".png"))
            metres = decode(values, tile["elev_min_m"], tile["elev_max_m"])
            name = tile["tile_id"]
            Image.fromarray((values >> 8).astype(np.uint8)).save(OUT / "gate-a" / f"{name}.png")
            Image.fromarray(hillshade(metres, tile["m_per_px"])).save(OUT / "gate-a" / f"{name}-shade.png")
            ground = (tile["bbox_m"][2] - tile["bbox_m"][0]) // 1000
            caption = (f"{park} {ground} x {ground} km, relief "
                       f"{tile['elev_max_m'] - tile['elev_min_m']:.0f} m, source "
                       f"{tile['source_resolution_m']} m<br><small>{name}</small>")
            images = "".join(
                f'<a class="{kind}" href="gate-a/{name}{suffix}.png" target="_blank">'
                f'<img loading="lazy" src="gate-a/{name}{suffix}.png" alt="{html.escape(name)} {kind}"></a>'
                for kind, suffix in (("height", ""), ("shade", "-shade")))
            cards.append(f"<figure>{images}<figcaption>{caption}</figcaption></figure>")
    (OUT / "gate-a.html").write_text(PAGE.format(cards="\n".join(cards)), encoding="utf-8")
    print(f"{len(cards)} tiles -> {OUT / 'gate-a.html'}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
