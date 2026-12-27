"""Height encoding shared by all packages.

Arrays are square, row 0 is north (top of the image), column 0 is west, and each
pixel is an area, not a point. PNGs are 16-bit grayscale.
"""
from pathlib import Path

import numpy as np
from PIL import Image

MAX_VALUE = 65535


def encode(metres: np.ndarray) -> tuple[np.ndarray, float, float]:
    """(uint16 values, elev_min_m, elev_max_m). Fill nodata before calling."""
    if not np.isfinite(metres).all():
        raise ValueError("heights contain NaN or infinity")
    low, high = float(metres.min()), float(metres.max())
    span = (high - low) or 1.0
    return np.rint((metres - low) / span * MAX_VALUE).astype(np.uint16), low, high


def decode(values: np.ndarray, elev_min_m: float, elev_max_m: float) -> np.ndarray:
    return elev_min_m + values.astype(np.float64) / MAX_VALUE * (elev_max_m - elev_min_m)


def write_png(path: Path, values: np.ndarray) -> None:
    if values.dtype != np.uint16 or values.ndim != 2:
        raise ValueError("expected a 2-D uint16 array")
    Image.fromarray(values).save(path, format="PNG")


def read_png(path: Path) -> np.ndarray:
    with Image.open(path) as image:
        if not image.mode.startswith("I"):
            raise ValueError(f"{path} is not a 16-bit grayscale PNG (mode {image.mode})")
        return np.asarray(image).astype(np.uint16)


def downsample(heights: np.ndarray, size: int) -> np.ndarray:
    """Area average to size x size; the factor must be a whole number."""
    factor, rest = divmod(heights.shape[0], size)
    if rest or factor < 1 or heights.shape[0] != heights.shape[1]:
        raise ValueError(f"cannot area-average {heights.shape} to {size}")
    return heights.reshape(size, factor, size, factor).mean(axis=(1, 3))
