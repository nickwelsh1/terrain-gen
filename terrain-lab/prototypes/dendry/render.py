"""python -m prototypes.dendry.render   sample sheet and timings in reports/dendry.png."""
import base64
import io

from PIL import Image, ImageDraw

from harness.render import REPO, open_harness

PAGE = "/terrain-lab/prototypes/dendry/index.html"
BASE = {"cells": 4, "bend": 0.06, "seed": 7}


def main() -> None:
    sheet = Image.new("L", (1536, 1536), 0)
    with open_harness(PAGE) as harness:
        shots = [("mountains, 1 level", 0, 1, True), ("mountains, 3 levels", 0, 3, True),
                 ("canyon, 3 levels", 1, 3, True), ("canyon heightmap", 1, 3, False)]
        for i, (label, style, levels, shade) in enumerate(shots):
            options = {**BASE, "style": style, "levels": levels, "shade": shade}
            harness.page.evaluate("o => window.harness.render(o)", options)  # warm up
            reply = harness.page.evaluate("o => window.harness.render(o)", options)
            image = Image.open(io.BytesIO(base64.b64decode(reply["png"].split(",")[1]))).convert("L")
            ImageDraw.Draw(image).text((8, 8), f"{label}: {reply['ms']:.0f} ms", fill=255)
            print(label, f"{reply['ms']:.0f} ms")
            sheet.paste(image, (i % 2 * 768, i // 2 * 768))
    sheet.save(REPO / "terrain-lab" / "reports" / "dendry.png")


if __name__ == "__main__":
    main()
