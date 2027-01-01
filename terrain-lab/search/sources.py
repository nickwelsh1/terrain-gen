"""Check the real tiles: does each one belong to its landform group, and is it a good reference?

    python -m search.sources [group] [port]   open http://127.0.0.1:8770 (default group: canyon)

Verdicts go to <data root>/reviews/tiles.json. They are kept apart from the tile files because
`data/tags/cli.py` rewrites the tags there on every run.
"""
import collections
import datetime
import http.server
import json
import os
import re
import sys
import threading
import urllib.parse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

from contracts.config import CONFIG, data_root, tile_paths
from contracts.heights import decode, read_png

PORT = 8770
SIZES = (384, 1024)        # grid thumbnail, large view
LEVELS = (0, 100, 500)     # zoom out: detail below this many metres is smoothed away
WEB = Path(__file__).with_name("web")
PAGE = Path(__file__).with_name("sources.html")
# US National Park Service codes; other sites carry their name in config.json
PARK_NAMES = {
    "ACAD": "Acadia",
    "ARCH": "Arches",
    "BADL": "Badlands",
    "BIBE": "Big Bend",
    "BLCA": "Black Canyon of the Gunnison",
    "BRCA": "Bryce Canyon",
    "CANY": "Canyonlands",
    "CARE": "Capitol Reef",
    "CAVE": "Carlsbad Caverns",
    "CHIS": "Channel Islands",
    "CRLA": "Crater Lake",
    "DENA": "Denali",
    "DEVA": "Death Valley",
    "GLAC": "Glacier",
    "GLBA": "Glacier Bay",
    "GRBA": "Great Basin",
    "GRCA": "Grand Canyon",
    "GRSA": "Great Sand Dunes",
    "GRSM": "Great Smoky Mountains",
    "GRTE": "Grand Teton",
    "GUMO": "Guadalupe Mountains",
    "HALE": "Haleakala",
    "HAVO": "Hawaii Volcanoes",
    "INDU": "Indiana Dunes",
    "JOTR": "Joshua Tree",
    "KATM": "Katmai",
    "KEFJ": "Kenai Fjords",
    "KICA": "Kings Canyon",
    "KOVA": "Kobuk Valley",
    "LACL": "Lake Clark",
    "LAVO": "Lassen Volcanic",
    "MACA": "Mammoth Cave",
    "MEVE": "Mesa Verde",
    "MORA": "Mount Rainier",
    "NOCA": "North Cascades",
    "OLYM": "Olympic",
    "PEFO": "Petrified Forest",
    "PINN": "Pinnacles",
    "REDW": "Redwood",
    "ROMO": "Rocky Mountain",
    "SAGU": "Saguaro",
    "SEQU": "Sequoia",
    "SHEN": "Shenandoah",
    "THRO": "Theodore Roosevelt",
    "WHSA": "White Sands",
    "WICA": "Wind Cave",
    "WRST": "Wrangell-St. Elias",
    "YELL": "Yellowstone",
    "YOSE": "Yosemite",
    "ZION": "Zion",
}
IMAGE = re.compile(r"/img/([A-Za-z0-9_]+?)-([sh])-(\d+)-(\d+)\.png")


def load_tiles() -> dict:
    """{tile_id: what the page needs to know about it}, for every tile with a group."""
    out = {}
    for path in sorted((data_root() / "tiles").glob("*/*/*.json")):
        tile = json.loads(path.read_text(encoding="utf-8"))
        groups = [t["value"] for t in tile["tags"] if t["name"] == "group"]
        if not groups:
            continue
        out[tile["tile_id"]] = {
            "id": tile["tile_id"], "park": tile["park"], "tier": tile["tier"],
            "park_name": CONFIG["extra_sites"].get(tile["park"], {}).get(
                "name", PARK_NAMES.get(tile["park"], tile["park"])),
            "group": groups[0],     # the one that pair building uses
            "also": groups[1:],
            # some sites have their group set in config.json instead of by the rules
            "by_hand": "landform" in CONFIG["extra_sites"].get(tile["park"], {}),
            "km": round(tile["m_per_px"] * tile["size_px"] / 1000, 2),
            "low": tile["elev_min_m"], "high": tile["elev_max_m"],
            "source_m": tile["source_resolution_m"],
        }
    return out


def tiles_for(group: str, tiles: dict, review: dict) -> list[dict]:
    """Tiles tagged with the group or moved into it. 10 km squares first, parks taken in turn."""
    moved = {tile_id for tile_id, answers in review.items()
             if any(a.get("move_to") == group for a in answers.values())}
    members = [t for t in tiles.values() if t["group"] == group or t["id"] in moved]
    members.sort(key=lambda t: (t["tier"] != "T3", t["id"]))
    seen = collections.Counter()
    turn = {}
    for tile in members:
        key = (tile["tier"] != "T3", tile["park"])
        turn[tile["id"]] = (key[0], seen[key])
        seen[key] += 1
    return sorted(members, key=lambda t: (turn[t["id"]], t["park"]))


def review_path() -> Path:
    return data_root() / "reviews" / "tiles.json"


def load_review() -> dict:
    path = review_path()
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def apply(review: dict, tiles: dict, change: dict) -> dict:
    """Store (or with answer None, remove) one verdict: review[tile][group] = answer."""
    tile, group, answer = change.get("tile"), change.get("group"), change.get("answer")
    if tile not in tiles or group not in CONFIG["landform_groups"]:
        raise ValueError("unknown tile or group")
    if answer is None:
        review.get(tile, {}).pop(group, None)
        if not review.get(tile):
            review.pop(tile, None)
        return review
    if answer.get("fits") not in (True, False, None):
        raise ValueError("fits must be true, false or null")
    move_to = answer.get("move_to") or ""
    if move_to and move_to not in CONFIG["landform_groups"]:
        raise ValueError("unknown group to move to")
    review.setdefault(tile, {})[group] = {
        "fits": answer.get("fits"),
        "reference": answer.get("reference") is True and answer.get("fits") is True,
        "sub_tag": str(answer.get("sub_tag") or "")[:60],
        "reason": str(answer.get("reason") or "")[:60],
        "move_to": move_to,
        "note": str(answer.get("note") or "")[:500],
        "at": datetime.datetime.now().isoformat(timespec="seconds"),
    }
    return review


def write_atomic(path: Path, save) -> None:
    """Never leaves a half-written file, also when two requests make the same one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f"{path.name}.{threading.get_ident()}.part")
    save(part)
    os.replace(part, path)


def shade(metres: np.ndarray, m_per_px: float) -> np.ndarray:
    """The same light and 1.5 x vertical exaggeration as the mark-up page."""
    gy, gx = np.gradient(metres * 1.5 / m_per_px)
    light = (gx * 0.5 + gy * 0.5 + 0.707) / np.sqrt(gx ** 2 + gy ** 2 + 1)
    return (np.clip(light, 0, 1) * 255).astype(np.uint8)


def picture(tile_id: str, kind: str, level: int, size: int) -> Path:
    """The cached hillshade ("s") or heightmap ("h") of a tile, made on first use."""
    out = data_root() / "cache" / "sources" / f"{tile_id}-{kind}-{level}-{size}.png"
    if out.exists():
        return out
    png, sidecar = tile_paths(tile_id)
    tile = json.loads(sidecar.read_text(encoding="utf-8"))
    low, high = tile["elev_min_m"], tile["elev_max_m"]
    metres = decode(read_png(png), low, high)
    m_per_px = tile["m_per_px"]
    if level:
        metres = gaussian_filter(metres, level / 4 / m_per_px)
    if kind == "s":
        grey = shade(metres, m_per_px)
    else:   # the tile's own height range, so the ruler can turn grey back into metres
        grey = np.rint((metres - low) / ((high - low) or 1.0) * 255).clip(0, 255).astype(np.uint8)
    image = Image.fromarray(grey)
    if image.width != size:
        image = image.resize((size, size), Image.BOX if image.width > size else Image.BICUBIC)
    write_atomic(out, lambda part: image.save(part, format="PNG"))
    return out


def handler(tiles: dict, start: str):
    """Serves only the page, its script, the tile list, tile pictures and the verdicts."""
    lock = threading.Lock()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, body: bytes, kind: str = "application/json", status: int = 200) -> None:
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def data(self, value) -> None:
            self.reply(json.dumps(value).encode("utf-8"))

        def do_GET(self):
            url = urllib.parse.urlsplit(self.path)
            image = IMAGE.fullmatch(url.path)
            if url.path == "/":
                self.reply(PAGE.read_bytes(), "text/html; charset=utf-8")
            elif url.path in ("/viewer.js", "/colours.js"):
                self.reply((WEB / url.path[1:]).read_bytes(), "text/javascript; charset=utf-8")
            elif url.path == "/groups.json":
                counts = collections.Counter(t["group"] for t in tiles.values())
                self.data({"start": start, "groups": [[g, counts[g]]
                                                      for g in CONFIG["landform_groups"]]})
            elif url.path == "/tiles.json":
                group = urllib.parse.parse_qs(url.query).get("group", [start])[0]
                with lock:
                    review = load_review()
                self.data({"tiles": tiles_for(group, tiles, review), "review": review})
            elif (image and image[1] in tiles and int(image[3]) in LEVELS
                    and int(image[4]) in SIZES):
                path = picture(image[1], image[2], int(image[3]), int(image[4]))
                self.reply(path.read_bytes(), "image/png")
            else:
                self.reply(b"not found", "text/plain", 404)

        def do_POST(self):
            # JSON only and from this page only, so another site cannot write verdicts.
            if (self.path != "/review.json"
                    or self.headers.get("Content-Type") != "application/json"
                    or self.headers.get("Host") != f"127.0.0.1:{self.server.server_port}"):
                return self.reply(b"refused", "text/plain", 403)
            try:
                change = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                with lock:
                    review = apply(load_review(), tiles, change)
                    text = json.dumps(review, indent=1)
                    write_atomic(review_path(), lambda part: part.write_text(text, encoding="utf-8"))
            except (ValueError, AttributeError, TypeError) as error:
                return self.reply(str(error).encode("utf-8"), "text/plain", 400)
            self.data(review.get(change["tile"], {}))

    return Handler


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = False   # or Windows lets a second server share the port


def main(argv: list[str]) -> None:
    group = argv[0] if argv else "canyon"
    if group not in CONFIG["landform_groups"]:
        raise SystemExit(f"groups: {', '.join(CONFIG['landform_groups'])}")
    port = int(argv[1]) if len(argv) > 1 else PORT
    tiles = load_tiles()
    server = Server(("127.0.0.1", port), handler(tiles, group))
    print(f"open http://127.0.0.1:{port}  ({len(tiles)} tiles, Ctrl+C to stop)", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main(sys.argv[1:])
