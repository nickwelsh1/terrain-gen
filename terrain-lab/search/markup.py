"""Draw on generated terrain to say what is right and wrong with it.

    python -m search.markup build [name]   make a set of real / generated pairs (default: rivers)
    python -m search.markup serve [name] [port]  draw on them at http://127.0.0.1:8766
    python -m search.markup report [name]  list the marks and save the marked pictures
"""
import collections
import http.server
import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from contracts.config import data_root
from contracts.heights import decode, downsample, read_png
from harness.render import open_harness

from .gate_b import sidecars

PORT = 8766
SIZE = 1024   # the tiles' own resolution, so zooming in shows real detail
APP = "/terrain-lab/harness/page.html?app"
PAGE = Path(__file__).with_name("markup.html")
COLOURS = Path(__file__).with_name("web") / "colours.js"
REPORTS = Path(__file__).resolve().parents[1] / "reports"
# name: list of (app preset, real landform groups to show beside it, number of pairs)
SETS = {
    "rivers": [("River Valleys", ["alpine", "mountains", "rounded_mountains", "foothills"], 8)],
    # the same tiles and seeds as the first six pairs of wp9
    "drain": [("Canyon Lands", ["canyon"], 3), ("Mesa Country", ["mesa"], 3)],
    "drain2": [("Canyon Lands", ["canyon"], 3), ("Mesa Country", ["mesa"], 3)],   # after fine gullies
    "wp9": [("Canyon Lands", ["canyon"], 3), ("Mesa Country", ["mesa"], 3),
            ("Fault Blocks", ["cliffs", "escarpment"], 3), ("Lopsided Ridges", ["escarpment"], 2),
            ("Dune Sea", ["dune_field"], 3)],
}


def group_of(tile: dict) -> str:
    return next(t["value"] for t in tile["tags"] if t["name"] == "group")


def folder(name: str) -> Path:
    return data_root() / "markup" / name


def shade(metres: np.ndarray, m_per_px: float) -> Image.Image:
    gy, gx = np.gradient(metres * 1.5 / m_per_px)
    light = (gx * 0.5 + gy * 0.5 + 0.707) / np.sqrt(gx ** 2 + gy ** 2 + 1)
    return Image.fromarray((np.clip(light, 0, 1) * 255).astype(np.uint8))


def build(name: str = "rivers", seed: int = 1) -> None:
    if (folder(name) / "marks.json").exists():
        raise SystemExit(f"{folder(name) / 'marks.json'} holds your marks; move it away first")
    rng = random.Random(seed)
    tiles = list(sidecars())
    (folder(name) / "img").mkdir(parents=True, exist_ok=True)
    pairs = []
    with open_harness(APP) as harness:
        presets = harness.presets()
        for preset, groups, count in SETS[name]:
            # 10 km squares first, to match the scale of the pictures; then test tiles.
            pool = [(p, t) for p, t in tiles if group_of(t) in groups and t["water_fraction"] < 0.02]
            rng.shuffle(pool)
            pool.sort(key=lambda item: (item[1]["tier"] != "T3", item[1]["split"] != "test"))
            for path, tile in pool[:count]:
                number = len(pairs)
                metres = downsample(decode(read_png(path.with_suffix(".png")),
                                           tile["elev_min_m"], tile["elev_max_m"]), SIZE)
                m_per_px = tile["m_per_px"] * tile["size_px"] / SIZE
                genes = {**presets[preset], "seed": round(rng.uniform(1, 999), 1)}
                raw = np.asarray(harness.render(genes, SIZE)[0], dtype=np.float64)
                # The generated shape gets the real tile's height range, as in the score.
                made = (raw - raw.min()) / max(float(np.ptp(raw)), 1e-9) * float(np.ptp(metres))
                for kind, heights in (("real", metres), ("made", made)):
                    shade(heights, m_per_px).resize((SIZE, SIZE), Image.BICUBIC).save(
                        folder(name) / "img" / f"{number}_{kind}_s.png")
                    grey = (heights - heights.min()) / max(float(np.ptp(heights)), 1e-9) * 255
                    Image.fromarray(grey.astype(np.uint8)).resize((SIZE, SIZE), Image.BICUBIC).save(
                        folder(name) / "img" / f"{number}_{kind}_h.png")
                pairs.append({"preset": preset, "genes": genes, "tile": tile["tile_id"],
                              "group": group_of(tile),
                              "km": round(tile["m_per_px"] * tile["size_px"] / 1000, 1)})
    (folder(name) / "pairs.json").write_text(json.dumps(pairs), encoding="utf-8")
    print(f"{len(pairs)} pairs in {folder(name)}")


def summary(pairs: list, marks: dict) -> list[str]:
    """Report lines. marks maps pair number to {"strokes": [...], "note": str}."""
    counts = collections.Counter()
    notes = []
    written = []
    for key, entry in sorted(marks.items(), key=lambda item: int(item[0])):
        preset = pairs[int(key)]["preset"]
        for stroke in entry.get("strokes", []):
            verdict = "wanted" if stroke.get("real") else "good" if stroke["good"] else "bad"
            counts[(preset, verdict, stroke["label"])] += 1
            if stroke.get("text", "").strip():
                written.append(f"- Pair {int(key) + 1} mark {stroke.get('id', '?')} "
                               f"({preset}, {stroke['label']}): {stroke['text'].strip()}")
        if entry.get("note", "").strip():
            notes.append(f"- Pair {int(key) + 1} ({preset}): {entry['note'].strip()}")
    lines = ["# Marks", "", "| Preset | Verdict | Label | Marks |", "|---|---|---|---|"]
    lines += [f"| {preset} | {verdict} | {label} | {count} |"
              for (preset, verdict, label), count in counts.most_common()]
    lines += ["", "## Notes", ""] + (notes or ["None."])
    return lines + (["", "## Notes on single marks", ""] + written if written else [])


def report(name: str = "rivers") -> None:
    pairs = json.loads((folder(name) / "pairs.json").read_text(encoding="utf-8"))
    marks = json.loads((folder(name) / "marks.json").read_text(encoding="utf-8"))
    out = REPORTS / f"markup_{name}"
    out.mkdir(parents=True, exist_ok=True)
    for key, entry in marks.items():
        if not entry.get("strokes"):
            continue
        for kind, real in (("made", False), ("real", True)):
            strokes = [s for s in entry["strokes"] if bool(s.get("real")) == real]
            if not strokes:
                continue
            image = Image.open(folder(name) / "img" / f"{int(key)}_{kind}_s.png").convert("RGB")
            draw = ImageDraw.Draw(image)
            for stroke in strokes:
                points = [(x * SIZE, y * SIZE) for x, y in stroke["points"]]
                colour = (255, 210, 60) if real else (60, 220, 90) if stroke["good"] else (255, 70, 60)
                draw.line(points, fill=colour, width=4, joint="curve")
                name = f"{stroke.get('id', '')} {stroke['label']}".strip()
                draw.text((points[0][0] + 4, points[0][1] + 4), name, fill=colour)
            image.save(out / f"pair_{int(key) + 1}{'_real' if real else ''}.png")
    text = "\n".join(summary(pairs, marks)) + "\n"
    (out / "marks.md").write_text(text, encoding="utf-8")
    print(text)


def handler(name: str):
    """Serves only the page, the pair list, the images and the marks of one set."""

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, body: bytes, kind: str, status: int = 200) -> None:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            image = folder(name) / "img" / Path(path).name
            if path == "/":
                self.reply(PAGE.read_bytes(), "text/html; charset=utf-8")
            elif path == "/colours.js":
                self.reply(COLOURS.read_bytes(), "text/javascript; charset=utf-8")
            elif path == "/check.json":
                self.reply(json.dumps({"id": f"markup/{name}"}).encode(), "application/json")
            elif path == "/pairs.json":
                self.reply((folder(name) / "pairs.json").read_bytes(), "application/json")
            elif path == "/marks.json":
                saved = folder(name) / "marks.json"
                self.reply(saved.read_bytes() if saved.exists() else b"{}", "application/json")
            elif path.startswith("/img/") and image.suffix == ".png" and image.is_file():
                self.reply(image.read_bytes(), "image/png")
            else:
                self.reply(b"not found", "text/plain", 404)

        def do_POST(self):
            # JSON only and from this page only, so another site cannot write marks.
            if (self.path != "/marks.json"
                    or self.headers.get("Content-Type") != "application/json"
                    or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"):
                return self.reply(b"refused", "text/plain", 403)
            marks = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            (folder(name) / "marks.json").write_text(json.dumps(marks), encoding="utf-8")
            self.reply(b"{}", "application/json")

    return Handler


class Server(http.server.ThreadingHTTPServer):
    # Windows would otherwise let a second set share the port, and either one might answer.
    allow_reuse_address = False


def serve(name: str = "rivers", port: int = PORT) -> None:
    print(f"open http://127.0.0.1:{port}  (set '{name}', Ctrl+C to stop)", flush=True)
    Server(("127.0.0.1", int(port)), handler(name)).serve_forever()


if __name__ == "__main__":
    commands = {"build": build, "serve": serve, "report": report}
    if len(sys.argv) < 2 or sys.argv[1] not in commands or (sys.argv[2:] and sys.argv[2] not in SETS):
        raise SystemExit(__doc__)
    commands[sys.argv[1]](*sys.argv[2:4])
