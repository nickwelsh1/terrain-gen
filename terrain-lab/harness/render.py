"""Drives page.html in a headless Edge or Chrome."""
import base64
import contextlib
import functools
import http.server
import threading
from pathlib import Path

import numpy as np
from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[2]
PAGE = "/terrain-lab/harness/page.html"


class _Quiet(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript"}

    def log_message(self, *args):
        pass


@contextlib.contextmanager
def _server():
    """Serves the repo to this machine only."""
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(_Quiet, directory=str(REPO)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_address[1]}"
    finally:
        server.shutdown()
        server.server_close()


class Harness:
    def __init__(self, page):
        self.page = page

    def presets(self) -> dict:
        return self.page.evaluate("window.harness.presets")

    def gpu(self) -> str:
        return self.page.evaluate("window.harness.gpu()")

    def render(self, genes: dict, size: int = 512) -> tuple[np.ndarray, dict]:
        """(float32 heights, row 0 = top; the genes after the app's validation)."""
        reply = self.page.evaluate("([g, s]) => window.harness.render(g, s)", [genes, size])
        heights = np.frombuffer(base64.b64decode(reply["data"]), dtype="<f4")
        return heights.reshape(size, size).copy(), reply["genes"]

    def time_ms(self, genes: dict, size: int = 512, frames: int = 20) -> float:
        return self.page.evaluate("([g, s, f]) => window.harness.time(g, s, f)", [genes, size, frames])


@contextlib.contextmanager
def open_harness(page_path: str = PAGE):
    with _server() as base, sync_playwright() as playwright:
        browser = None
        for channel in ("msedge", "chrome"):
            try:
                browser = playwright.chromium.launch(
                    channel=channel, args=["--use-angle=d3d11", "--ignore-gpu-blocklist"])
                break
            except Exception as error:
                last = error
        if browser is None:
            raise RuntimeError(f"no Edge or Chrome to launch: {last}")
        page = browser.new_page()
        problems = []
        page.on("pageerror", lambda e: problems.append(str(e)))
        page.on("console", lambda m: problems.append(m.text) if m.type == "error" else None)
        page.goto(base + page_path)
        try:
            page.wait_for_function("window.harness !== undefined", timeout=30000)
        except Exception as error:
            raise RuntimeError(f"harness page failed: {problems}") from error
        try:
            yield Harness(page)
        finally:
            browser.close()
        if problems:
            raise RuntimeError(f"shader or page errors: {problems[:3]}")
