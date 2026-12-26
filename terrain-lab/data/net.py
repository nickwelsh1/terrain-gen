"""Small HTTP helpers for the public elevation and boundary services."""
import json
import time
import urllib.error
import urllib.parse
import urllib.request

USER_AGENT = "terrain-lab/0.1"


def get_bytes(url: str, params: dict | None = None, *, tries: int = 4, timeout: int = 180) -> bytes:
    body = urllib.parse.urlencode(params).encode() if params else None  # POST: polygons are long
    for attempt in range(tries):
        try:
            request = urllib.request.Request(url, data=body, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as error:
            permanent = isinstance(error, urllib.error.HTTPError) and 400 <= error.code < 500
            if permanent or attempt == tries - 1:
                raise
            time.sleep(2 ** attempt)


def get_json(url: str, params: dict) -> dict:
    for attempt in range(3):
        document = json.loads(get_bytes(url, {**params, "f": params.get("f", "json")}))
        if "error" not in document:
            return document
        time.sleep(2 ** attempt)
    raise RuntimeError(f"{url}: {document['error']}")
