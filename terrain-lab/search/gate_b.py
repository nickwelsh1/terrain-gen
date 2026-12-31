"""Gate B: does the score agree with the owner's eye?

    python -m search.gate_b weights  learn how much each measure group counts in the score
    python -m search.gate_b build    make about 100 image pairs
    python -m search.gate_b serve    show them at http://127.0.0.1:8765
    python -m search.gate_b report   compare the picks with the score
"""
import base64
import http.server
import json
import random
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from contracts.config import data_root
from contracts.heights import decode, downsample, read_png
from harness.render import open_harness
from metrics.fingerprint import fingerprint

from .score import distance, flat_metrics, group_gaps, spread

PORT = 8765
SIZE = 512
NEIGHBOURS = 10
DENDRY = "/terrain-lab/prototypes/dendry/index.html"
PAGE = Path(__file__).with_name("gate_b.html")
WEIGHTS = Path(__file__).with_name("score_weights.json")
NOISE_SAMPLES = 150
REPORT = Path(__file__).resolve().parents[1] / "reports" / "gate_b.md"
# (first kind, second kind, number of pairs)
PLAN = [("real", "noise", 20), ("real", "shaders", 35), ("real", "branching", 25),
        ("shaders", "branching", 10), ("shaders", "noise", 5), ("branching", "noise", 5)]


def folder() -> Path:
    return data_root() / "gate_b"


def sidecars():
    for path in sorted((data_root() / "tiles").glob("*/*/*.json")):
        yield path, json.loads(path.read_text(encoding="utf-8"))


def score(prints: dict, reference: list[dict], scale: dict, weights: dict | None = None) -> float:
    """Mean distance to the closest real training tiles. Lower means more like real land."""
    nearest = sorted(distance(prints, other, scale, weights) for other in reference)[:NEIGHBOURS]
    return float(np.mean(nearest))


def load_weights() -> dict:
    return json.loads(WEIGHTS.read_text(encoding="utf-8"))


def separation(real: np.ndarray, fake: np.ndarray) -> float:
    """Weight of one group: how reliably its distance is larger for fake than for real.

    0 when no better than chance, 0.5 when every fake is further from real land than every real.
    """
    return max(float((fake[:, None] > real[None]).mean()) - 0.5, 0.0)


def weights(seed: int = 1000) -> None:
    """Learn the group weights from real training tiles and fresh plain noise, not from picks."""
    rng = random.Random(seed)
    train = [(p, t) for p, t in sidecars() if t["split"] == "train"]
    reference = [flat_metrics(t["metrics"]) for _, t in train]
    scale = spread(reference)

    def nearest(prints: dict, skip: int = -1) -> dict:
        """Mean of the NEIGHBOURS smallest gaps to real tiles, separately per group."""
        rows = [group_gaps(prints, other, scale)
                for i, other in enumerate(reference) if i != skip]
        return {name: float(np.mean(sorted(r[name] for r in rows if name in r)[:NEIGHBOURS]))
                for name in rows[0]}

    real = [nearest(reference[i], skip=i) for i in range(0, len(reference), 4)]
    fake = []
    for i in range(NOISE_SAMPLES):
        path, tile = rng.choice(train)
        metres = downsample(decode(read_png(path.with_suffix(".png")),
                                   tile["elev_min_m"], tile["elev_max_m"]), SIZE)
        raw = fbm(np.random.default_rng(seed + i))
        heights = (raw - raw.min()) / float(np.ptp(raw)) * float(np.ptp(metres))
        m_per_px = tile["m_per_px"] * tile["size_px"] / SIZE
        fake.append(nearest(flat_metrics(fingerprint(heights, m_per_px))))
        if (i + 1) % 25 == 0:
            print(f"{i + 1} noise samples", flush=True)
    out = {name: round(separation(np.array([r[name] for r in real if name in r]),
                                  np.array([f[name] for f in fake if name in f])), 3)
           for name in sorted(real[0])}
    WEIGHTS.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(out)


def pick_real(tiles: list, count: int, rng: random.Random) -> list:
    """Held-out tiles, taken in turn from each landform group so no group dominates."""
    groups = {}
    for path, tile in tiles:
        if tile["split"] != "test" or tile["water_fraction"] > 0.02:
            continue  # flat water would give the real picture away
        name = next(t["value"] for t in tile["tags"] if t["name"] == "group")
        groups.setdefault(name, []).append((path, tile))
    for members in groups.values():
        rng.shuffle(members)
    out = []
    while len(out) < count and any(groups.values()):
        out += [groups[name].pop() for name in sorted(groups) if groups[name]]
    rng.shuffle(out)
    return out[:count]


def fbm(rng: np.random.Generator) -> np.ndarray:
    """Plain fractal noise with a random roughness."""
    fx = np.fft.fftfreq(SIZE)
    radius = np.hypot(*np.meshgrid(fx, fx))
    radius[0, 0] = 1.0
    wave = np.fft.fft2(rng.standard_normal((SIZE, SIZE))) * radius ** -rng.uniform(1.7, 2.4)
    wave[0, 0] = 0
    wave[radius < 1.5 / SIZE] = 0
    return np.fft.ifft2(wave).real


def shader_heights(count: int, rng: random.Random) -> list[np.ndarray]:
    """genetic-shaders presets, each with new seeds."""
    with open_harness() as harness:
        presets = harness.presets()
        names = sorted(presets)
        return [harness.render({**presets[names[i % len(names)]], "seed": rng.uniform(1, 999)},
                               SIZE)[0] for i in range(count)]


def branching_heights(count: int, rng: random.Random) -> list[np.ndarray]:
    out = []
    with open_harness(DENDRY) as harness:
        for i in range(count):
            options = {"style": i % 2, "levels": 3, "cells": rng.randint(3, 6), "bend": 0.06,
                       "seed": rng.randint(1, 9999), "shade": False}
            raw = base64.b64decode(harness.page.evaluate("o => window.harness.heights(o)", options))
            side = int(round((len(raw) / 4) ** 0.5))
            heights = np.frombuffer(raw, dtype="<f4").reshape(side, side)
            out.append(np.asarray(Image.fromarray(heights).resize((SIZE, SIZE), Image.BOX)))
    return out


def save_views(name: str, metres: np.ndarray, m_per_px: float) -> None:
    """The same hillshade and heightmap rendering for every kind of image."""
    out = folder() / "img"
    gy, gx = np.gradient(metres * 1.5 / m_per_px)  # 1.5 x vertical exaggeration
    light = (gx * 0.5 + gy * 0.5 + 0.707) / np.sqrt(gx ** 2 + gy ** 2 + 1)  # from north-west
    Image.fromarray((np.clip(light, 0, 1) * 255).astype(np.uint8)).save(out / f"{name}_s.png")
    grey = (metres - metres.min()) / max(float(np.ptp(metres)), 1e-9) * 255
    Image.fromarray(grey.astype(np.uint8)).save(out / f"{name}_h.png")


def build(seed: int = 1) -> None:
    rng = random.Random(seed)
    tiles = list(sidecars())
    reference = [flat_metrics(t["metrics"]) for _, t in tiles if t["split"] == "train"]
    scale = spread(reference)
    group_weights = load_weights()

    needed = {kind: sum(n for a, b, n in PLAN for k in (a, b) if k == kind)
              for kind in ("real", "noise", "shaders", "branching")}
    real = pick_real(tiles, needed["real"], rng)
    if len(real) < needed["real"]:
        raise SystemExit(f"only {len(real)} held-out tiles, need {needed['real']}")
    noise_rng = np.random.default_rng(seed)
    made = {"noise": [fbm(noise_rng) for _ in range(needed["noise"])],
            "shaders": shader_heights(needed["shaders"], rng),
            "branching": branching_heights(needed["branching"], rng)}
    for items in made.values():
        rng.shuffle(items)

    if folder().exists():
        if (folder() / "picks.json").exists():
            raise SystemExit(f"{folder() / 'picks.json'} holds your picks; move it away first")
        shutil.rmtree(folder())
    (folder() / "img").mkdir(parents=True)

    names = rng.sample(range(10000, 99999), sum(n for _, _, n in PLAN) * 2)
    pairs, key = [], {}
    for kind_a, kind_b, count in PLAN:
        for _ in range(count):
            # Generated images have no metres: both sides of a pair share one real tile's
            # scale, so vertical exaggeration cannot give either away.
            partner = real.pop() if kind_a == "real" else rng.choice(tiles)
            path, tile = partner
            metres = downsample(decode(read_png(path.with_suffix(".png")),
                                       tile["elev_min_m"], tile["elev_max_m"]), SIZE)
            m_per_px = tile["m_per_px"] * tile["size_px"] / SIZE
            relief = float(np.ptp(metres))
            sides = []
            for kind in (kind_a, kind_b):
                name = str(names.pop())
                if kind == "real":
                    heights, source = metres, tile["tile_id"]
                else:
                    raw = np.asarray(made[kind].pop(), dtype=np.float64)
                    heights = (raw - raw.min()) / max(float(np.ptp(raw)), 1e-9) * relief
                    source = kind
                save_views(name, heights, m_per_px)
                prints = flat_metrics(fingerprint(heights, m_per_px))
                key[name] = {"kind": kind, "source": source, "metrics": prints,
                             "score": score(prints, reference, scale, group_weights)}
                sides.append(name)
            rng.shuffle(sides)
            pairs.append(sides)
            if len(pairs) % 10 == 0:
                print(f"{len(pairs)} pairs", flush=True)
    rng.shuffle(pairs)
    (folder() / "pairs.json").write_text(json.dumps(pairs), encoding="utf-8")
    (folder() / "key.json").write_text(json.dumps(key), encoding="utf-8")
    print(f"{len(pairs)} pairs in {folder()}")


def compare(pairs: list, key: dict, picks: dict) -> list[str]:
    """Report lines. picks maps pair number to the chosen image name, or "" for can't tell."""
    rows = {}
    for number, (a, b) in enumerate(pairs):
        kinds = tuple(sorted((key[a]["kind"], key[b]["kind"]), key=lambda k: (k != "real", k)))
        row = rows.setdefault(kinds, {"pairs": 0, "judged": 0, "you": 0, "score": 0, "agree": 0})
        row["pairs"] += 1
        chosen = picks.get(str(number))
        best = a if key[a]["score"] < key[b]["score"] else b
        row["score"] += key[best]["kind"] == kinds[0]
        if chosen:
            row["judged"] += 1
            row["you"] += key[chosen]["kind"] == kinds[0]
            row["agree"] += chosen == best
    lines = ["# Gate B", "",
             "Each row: how often the first kind was preferred over the second.", "",
             "| Pairs | Count | Judged | You preferred the first | Score preferred the first "
             "| You and the score agree |", "|---|---|---|---|---|---|"]
    for kinds, r in sorted(rows.items()):
        judged = r["judged"] or 1
        lines.append(f"| {kinds[0]} v {kinds[1]} | {r['pairs']} | {r['judged']} "
                     f"| {r['you'] / judged:.0%} | {r['score'] / r['pairs']:.0%} "
                     f"| {r['agree'] / judged:.0%} |")
    judged = sum(r["judged"] for r in rows.values())
    agree = sum(r["agree"] for r in rows.values())
    lines += ["", f"Judged {judged} of {len(pairs)}. You and the score agreed on "
              f"{agree / (judged or 1):.0%} (50% would be chance)."]
    return lines


def report() -> None:
    pairs, key, picks = (json.loads((folder() / f"{name}.json").read_text(encoding="utf-8"))
                         for name in ("pairs", "key", "picks"))
    # Score again from the stored measurements, so a changed score can be checked on old picks.
    reference = [flat_metrics(t["metrics"]) for _, t in sidecars() if t["split"] == "train"]
    scale, group_weights = spread(reference), load_weights()
    for entry in key.values():
        entry["score"] = score(entry["metrics"], reference, scale, group_weights)
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text("\n".join(compare(pairs, key, picks)) + "\n", encoding="utf-8")
    print(REPORT.read_text(encoding="utf-8"))


class Handler(http.server.BaseHTTPRequestHandler):
    """Serves only the page, the pair list, the images and the picks. Never the answer key."""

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
        name = self.path.split("?")[0]
        image = folder() / "img" / Path(name).name
        if name == "/":
            self.reply(PAGE.read_bytes(), "text/html; charset=utf-8")
        elif name == "/pairs.json":
            self.reply((folder() / "pairs.json").read_bytes(), "application/json")
        elif name == "/picks.json":
            path = folder() / "picks.json"
            self.reply(path.read_bytes() if path.exists() else b"{}", "application/json")
        elif name.startswith("/img/") and image.suffix == ".png" and image.is_file():
            self.reply(image.read_bytes(), "image/png")
        else:
            self.reply(b"not found", "text/plain", 404)

    def do_POST(self):
        # JSON only and from this page only, so another site cannot write picks.
        if (self.path != "/picks.json"
                or self.headers.get("Content-Type") != "application/json"
                or self.headers.get("Host") != f"127.0.0.1:{PORT}"):
            return self.reply(b"refused", "text/plain", 403)
        picks = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        (folder() / "picks.json").write_text(json.dumps(picks), encoding="utf-8")
        self.reply(b"{}", "application/json")


def serve() -> None:
    print(f"open http://127.0.0.1:{PORT}  (Ctrl+C to stop)", flush=True)
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    commands = {"weights": weights, "build": build, "serve": serve, "report": report}
    if command not in commands:
        raise SystemExit(__doc__)
    commands[command]()
