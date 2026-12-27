"""Geomorphons (Jasiewicz & Stepinski 2013): ten landform classes per pixel."""
import numpy as np

NAMES = ["flat", "peak", "ridge", "shoulder", "spur", "slope", "hollow", "footslope",
         "valley", "pit"]
FL, PK, RI, SH, SP, SL, HL, FS, VL, PT = range(10)
X = FL  # impossible combinations
# rows: neighbours lower (0..8); columns: neighbours higher (0..8)
TABLE = np.array([
    [FL, FL, FL, FS, FS, VL, VL, VL, PT],
    [FL, FL, FS, FS, FS, VL, VL, VL, X],
    [FL, SH, SL, SL, HL, HL, VL, X, X],
    [SH, SH, SL, SL, SL, HL, X, X, X],
    [SH, SH, SP, SL, SL, X, X, X, X],
    [RI, RI, SP, SP, X, X, X, X, X],
    [RI, RI, RI, X, X, X, X, X, X],
    [RI, RI, X, X, X, X, X, X, X],
    [PK, X, X, X, X, X, X, X, X]])


def classify(h: np.ndarray, m: float, lookup: int = 20, flat_deg: float = 1.0) -> np.ndarray:
    """Class index per pixel. lookup is the search distance in pixels."""
    n = h.shape[0]
    pad = np.pad(h, lookup, mode="reflect", reflect_type="odd")  # keeps slopes going at edges
    higher = np.zeros(h.shape, int)
    lower = np.zeros(h.shape, int)
    for dy, dx in ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)):
        up = np.full(h.shape, -np.inf)
        down = np.full(h.shape, np.inf)
        for k in range(1, lookup + 1):
            other = pad[lookup + dy * k:lookup + dy * k + n, lookup + dx * k:lookup + dx * k + n]
            angle = (other - h) / (k * m * np.hypot(dy, dx))
            np.maximum(up, angle, out=up)
            np.minimum(down, angle, out=down)
        balance = np.degrees(np.arctan(up) + np.arctan(down))
        higher += balance > flat_deg
        lower += balance < -flat_deg
    return TABLE[lower, higher]


def proportions(classes: np.ndarray) -> dict:
    share = np.bincount(classes.ravel(), minlength=10) / classes.size
    return {"geomorphons": dict(zip(NAMES, share.tolist()))}
