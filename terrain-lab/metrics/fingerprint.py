"""The one terrain fingerprint, used for both real and generated heights."""
import numpy as np

from contracts.heights import downsample

from . import drainage, geomorphons, mesas, surface

MEASURE_PX = 512


def fingerprint(heights_m: np.ndarray, m_per_px: float, size: int | None = MEASURE_PX) -> dict:
    """heights in metres. Arrays larger than size are area-averaged down first."""
    h = np.asarray(heights_m, dtype=np.float64)
    if size and h.shape[0] > size:
        m_per_px *= h.shape[0] / size
        h = downsample(h, size)
    out = {"measured_px": h.shape[0], "measured_m_per_px": m_per_px,
           "range_m": float(h.max() - h.min())}
    for part in (surface.slope_stats, surface.curvature_stats, surface.spectrum,
                 surface.relief, surface.direction):
        out.update(part(h, m_per_px))
    out.update(surface.hypsometry(h))
    out.update(geomorphons.proportions(geomorphons.classify(h, m_per_px)))
    out.update(drainage.analyse(h, m_per_px))
    out.update(mesas.stats(h, m_per_px))
    return out
