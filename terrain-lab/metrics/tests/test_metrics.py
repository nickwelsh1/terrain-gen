import numpy as np

from metrics import drainage, geomorphons, mesas, surface
from metrics.fingerprint import fingerprint

Y, X = np.mgrid[0:129, 0:129].astype(float)


def noise(beta, n=256, seed=1):
    k = np.hypot(*np.meshgrid(np.fft.fftfreq(n), np.fft.fftfreq(n)))
    k[0, 0] = 1
    phase = np.exp(2j * np.pi * np.random.default_rng(seed).random((n, n)))
    h = np.fft.ifft2(k ** (-beta / 2) * phase).real
    return 100 * h / h.std()


def test_plane():
    h = X * 10.0  # 10 m per 10 m: 45 degrees
    assert np.allclose(surface.slope_stats(h, 10)["slope_percentiles_deg"], 45)
    assert geomorphons.proportions(geomorphons.classify(h, 10))["geomorphons"]["slope"] > 0.99
    assert surface.direction(h, 10)["anisotropy"] > 0.99


def test_cone():
    h = 1000 - 10 * np.hypot(X - 64, Y - 64)
    classes = geomorphons.classify(h, 10)
    assert classes[64, 64] == geomorphons.PK
    assert surface.direction(h, 10)["anisotropy"] < 0.05


def test_rougher_noise_has_lower_beta():
    assert surface.spectrum(noise(2.0), 10)["spectrum_beta"] < surface.spectrum(noise(3.5), 10)["spectrum_beta"]


def test_branching_network_has_orders():
    trunk = 4 * np.abs(X - 64) + (128 - Y)
    # side valleys every 24 rows, draining into the trunk
    side = 4 * np.abs((Y % 24) - 12) + 0.6 * np.abs(X - 64)
    d = drainage.analyse(trunk + side, 10, threshold_cells=60)["drainage"]
    assert d["max_order"] >= 2 and d["segments_by_order"][0] > d["segments_by_order"][-1]
    assert d["density_km_per_km2"] > 0


def test_flow_is_conserved_through_a_pit():
    h = np.hypot(X - 64, Y - 64)  # a closed bowl
    receiver, order, _ = drainage.route(h)
    area = drainage.accumulate(receiver, order)
    assert sum(a for a, r in zip(area, receiver) if r < 0) == h.size


def test_synthetic_mesas():
    h = np.zeros((256, 256))
    y, x = np.mgrid[0:256, 0:256]
    for cx in (60, 190):
        h[np.hypot(x - cx, y - 128) < 30] = 200
    found = mesas.stats(h, 10)["mesas"]
    assert found["count"] == 2
    assert abs(found["median_nearest_m"] - 1300) < 40
    assert abs(found["median_height_m"] - 200) < 10
    assert mesas.stats(noise(3.0) * 0 + np.mgrid[0:256, 0:256][0], 10)["mesas"]["count"] == 0


def test_fingerprint_is_repeatable():
    h = noise(3.0, 128)
    assert fingerprint(h, 10) == fingerprint(h, 10)
