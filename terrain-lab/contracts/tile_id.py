"""Tile ID: <PARK>_<tier>_<epsg>_<xmin>_<ymin>, e.g. GRCA_T1_32612_398000_3996000.

PARK is a 4-character NPS unit code or a key of extra_sites. epsg is a WGS 84
UTM code (326xx north, 327xx south). xmin and ymin are the lower-left corner in
whole metres.
"""
import re
from typing import NamedTuple

TILE_ID_PATTERN = r"^[A-Z0-9]{4}_T[1-4]_32[67](0[1-9]|[1-5][0-9]|60)_[0-9]{6}_[0-9]{1,8}$"


class TileId(NamedTuple):
    park: str
    tier: str
    epsg: int
    xmin: int
    ymin: int

    def __str__(self) -> str:
        return f"{self.park}_{self.tier}_{self.epsg}_{self.xmin}_{self.ymin}"


def make_tile_id(park: str, tier: str, epsg: int, xmin: int, ymin: int) -> str:
    text = str(TileId(park, tier, epsg, xmin, ymin))
    parse_tile_id(text)
    return text


def parse_tile_id(text: str) -> TileId:
    if not re.fullmatch(TILE_ID_PATTERN, text):
        raise ValueError(f"not a tile ID: {text!r}")
    park, tier, epsg, xmin, ymin = text.split("_")
    return TileId(park, tier, int(epsg), int(xmin), int(ymin))
