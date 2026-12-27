"""Point and texture statistics of a height array (metres, row 0 = north)."""
import numpy as np
from scipy import ndimage


def slope_degrees(h: np.ndarray, m: float) -> np.ndarray:
    dy, dx = np.gradient(h, m)
    return np.degrees(np.arctan(np.hypot(dx, dy)))


def slope_stats(h, m) -> dict:
    s = slope_degrees(h, m)
    hist = np.histogram(s, bins=18, range=(0, 90))[0] / s.size
    return {"slope_percentiles_deg": np.percentile(s, [5, 25, 50, 75, 95]).tolist(),
            "slope_hist": hist.tolist()}


def curvature_stats(h, m) -> dict:
    c = (ndimage.laplace(h, mode="nearest") / m ** 2)[1:-1, 1:-1]
    return {"curvature_percentiles": np.percentile(c, [1, 10, 50, 90, 99]).tolist()}


def hypsometry(h) -> dict:
    span = float(h.max() - h.min()) or 1.0
    z = (h - h.min()) / span
    return {"hypsometric_integral": float(z.mean()),
            "hypsometric_quantiles": np.quantile(z, np.linspace(0.05, 0.95, 19)).tolist()}


def spectrum(h, m, bins: int = 12) -> dict:
    """Radial power in log-spaced wavelength bands, after removing the tilt plane."""
    n = h.shape[0]
    y, x = np.mgrid[0:n, 0:n]
    a = np.column_stack([x.ravel(), y.ravel(), np.ones(h.size)])
    plane = a @ np.linalg.lstsq(a, h.ravel(), rcond=None)[0]
    window = np.outer(np.hanning(n), np.hanning(n))
    power = np.abs(np.fft.fft2((h - plane.reshape(h.shape)) * window)) ** 2 / window.sum() ** 2
    k = np.hypot(*np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n)))  # cycles per pixel
    edges = np.geomspace(2 / n, 0.5, bins + 1)
    band = np.digitize(k.ravel(), edges) - 1
    keep = (band >= 0) & (band < bins)
    total = np.bincount(band[keep], power.ravel()[keep], bins)
    count = np.bincount(band[keep], minlength=bins)
    mean = total / np.maximum(count, 1)
    wavelength = m / np.sqrt(edges[:-1] * edges[1:])
    used = (count > 0) & (mean > 1e-20)
    beta = -np.polyfit(np.log(1 / wavelength[used]), np.log(mean[used]), 1)[0] if used.sum() > 2 else 0.0
    return {"spectrum_wavelength_m": wavelength.tolist(),
            "spectrum_log_power": np.log10(mean + 1e-20).tolist(),
            "spectrum_beta": float(beta)}


def relief(h, m, windows_m=(100, 250, 500, 1000, 2500)) -> dict:
    out = {}
    for w in windows_m:
        px = int(round(w / m))
        if 3 <= px <= h.shape[0] // 2:
            local = ndimage.maximum_filter(h, px) - ndimage.minimum_filter(h, px)
            out[str(w)] = float(np.median(local))
    return {"relief_m": out}


def direction(h, m) -> dict:
    """Structure tensor of the gradient: 0 = no preferred direction, 1 = all parallel."""
    dy, dx = np.gradient(h, m)
    xx, yy, xy = float((dx * dx).mean()), float((dy * dy).mean()), float((dx * dy).mean())
    total = xx + yy
    coherence = np.hypot(xx - yy, 2 * xy) / total if total else 0.0
    return {"anisotropy": float(coherence),
            "gradient_angle_deg": float(np.degrees(0.5 * np.arctan2(2 * xy, xx - yy)) % 180)}
