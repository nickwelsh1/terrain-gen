"""An independent judge: distance between terrain fingerprints, not the matcher's own score."""
import numpy as np

SKIP = {"measured_px", "measured_m_per_px", "range_m", "spectrum_wavelength_m"}  # not shape
CAP = 5.0  # one wild measure must not decide the whole distance


def flat_metrics(fingerprint: dict) -> dict:
    """{"group" or "group.item": number} for every finite number that describes shape."""
    out = {}

    def add(name, value):
        if isinstance(value, dict):
            for key, item in value.items():
                add(f"{name}.{key}", item)
        elif isinstance(value, (list, tuple)):
            for index, item in enumerate(value):
                add(f"{name}.{index}", item)
        elif isinstance(value, (int, float)) and np.isfinite(value):
            out[name] = float(value)

    for key, value in fingerprint.items():
        if key not in SKIP:
            add(key, value)
    return out


def by_group(values: dict) -> dict:
    """Mean per group, so a 32-bin histogram weighs the same as a single number."""
    groups = {}
    for key, value in values.items():
        groups.setdefault(key.split(".")[0], []).append(value)
    return {name: float(np.mean(items)) for name, items in groups.items()}


def spread(prints: list[dict]) -> dict:
    """Standard deviation of each measure across the real tiles; constant ones are dropped."""
    out = {}
    for key in sorted(set().union(*prints)):
        values = [p[key] for p in prints if key in p]
        sd = float(np.std(values)) if len(values) > 1 else 0.0
        if sd > 1e-12:
            out[key] = sd
    return out


def gaps(found: dict, target: dict, scale: dict) -> dict:
    """Signed difference per measure, in real-tile standard deviations, capped."""
    return {k: float(np.clip((found[k] - target[k]) / s, -CAP, CAP))
            for k, s in scale.items() if k in found and k in target}


def group_gaps(found: dict, target: dict, scale: dict) -> dict:
    """Mean absolute gap per group."""
    return by_group({k: abs(v) for k, v in gaps(found, target, scale).items()})


def distance(found: dict, target: dict, scale: dict, weights: dict | None = None) -> float:
    """Mean of the group gaps. weights (per group) say how much each group counts."""
    found_gaps = group_gaps(found, target, scale)
    if not found_gaps:
        return float("nan")
    w = [weights.get(name, 0.0) for name in found_gaps] if weights else None
    return float(np.average(list(found_gaps.values()), weights=w))


def reach(targets: dict, samples: dict, scale: dict) -> dict:
    """For each measure, the targets lying outside the 1st..99th percentile of shader samples."""
    out = {}
    for key, sd in scale.items():
        outside, shift = [], []
        for name, target in targets.items():
            values = [p[key] for p in samples[name] if key in p]
            if key not in target or not values:
                continue
            low, high = np.percentile(values, [1, 99])
            miss = target[key] - min(max(target[key], low), high)
            outside.append(abs(miss) > 0.1 * sd)
            shift.append(miss / sd)
        if outside:
            out[key] = {"share_out_of_reach": float(np.mean(outside)),
                        "mean_miss_sd": float(np.mean(shift))}
    share = by_group({k: v["share_out_of_reach"] for k, v in out.items()})
    miss = by_group({k: abs(v["mean_miss_sd"]) for k, v in out.items()})
    return {k: {"share_out_of_reach": share[k], "mean_miss_sd": miss[k]}
            for k in sorted(share, key=lambda k: (-share[k], -miss[k]))}
