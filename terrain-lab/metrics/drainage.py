"""River network measures: depression filling, D8 flow, stream orders."""
import heapq

import numpy as np

NEIGHBOURS = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))


def route(h: np.ndarray):
    """Priority flood. Returns (receiver per cell or -1 at edges, cells from outlet up).

    Every cell drains towards the cell that flooded it unless a steeper lower
    neighbour exists, so flats and pits still drain.
    """
    rows, cols = h.shape
    z = h.ravel().tolist()
    seen = bytearray(rows * cols)
    receiver = [-1] * (rows * cols)
    filled = z[:]
    heap, order = [], []
    for r in range(rows):
        for c in range(cols):
            if r in (0, rows - 1) or c in (0, cols - 1):
                seen[r * cols + c] = 1
                heap.append((z[r * cols + c], r * cols + c))
    heapq.heapify(heap)
    while heap:
        level, i = heapq.heappop(heap)
        order.append(i)
        r, c = divmod(i, cols)
        for dr, dc in NEIGHBOURS:
            rr, cc = r + dr, c + dc
            if 0 <= rr < rows and 0 <= cc < cols and not seen[rr * cols + cc]:
                j = rr * cols + cc
                seen[j] = 1
                receiver[j] = i
                filled[j] = max(z[j], level)
                heapq.heappush(heap, (filled[j], j))
    # Prefer the steepest strictly lower neighbour (true D8) where there is one.
    f = np.array(filled).reshape(h.shape)
    pad = np.pad(f, 1, mode="edge")
    best = np.zeros(h.shape)
    target = np.array(receiver).reshape(h.shape)
    index = np.arange(h.size).reshape(h.shape)
    inner = np.zeros(h.shape, bool)
    inner[1:-1, 1:-1] = True
    for dr, dc in NEIGHBOURS:
        drop = (f - pad[1 + dr:1 + dr + rows, 1 + dc:1 + dc + cols]) / np.hypot(dr, dc)
        better = inner & (drop > best)
        best[better] = drop[better]
        target[better] = index[better] + dr * cols + dc
    return target.ravel().tolist(), order, f


def accumulate(receiver: list, order: list) -> list:
    area = [1] * len(receiver)
    for i in reversed(order):  # highest first; receivers are always flooded earlier
        j = receiver[i]
        if j >= 0:
            area[j] += area[i]
    return area


def _angle(a, b) -> float:
    cos = (a[0] * b[0] + a[1] * b[1]) / (np.hypot(*a) * np.hypot(*b))
    return float(np.degrees(np.arccos(np.clip(cos, -1, 1))))


def analyse(h: np.ndarray, m: float, threshold_cells: int = 200) -> dict:
    rows, cols = h.shape
    receiver, order, filled = route(h)
    area = accumulate(receiver, order)
    channel = [a >= threshold_cells for a in area]
    donors: dict[int, list] = {}
    for i in order:
        j = receiver[i]
        if channel[i] and j >= 0:
            donors.setdefault(j, []).append(i)
    # Strahler order, highest cells first.
    strahler = [0] * len(area)
    for i in reversed(order):
        if not channel[i]:
            continue
        above = sorted((strahler[d] for d in donors.get(i, [])), reverse=True)
        if not above:
            strahler[i] = 1
        else:
            strahler[i] = above[0] + (len(above) > 1 and above[0] == above[1])

    def step(i, j):
        return m * np.hypot(i // cols - j // cols, i % cols - j % cols)

    segments: dict[int, list] = {}  # order -> [(length, straight distance)]
    length_total = 0.0
    for i in order:
        if not channel[i]:
            continue
        j = receiver[i]
        if j >= 0:
            length_total += step(i, j)
        above = donors.get(i, [])
        if any(strahler[d] == strahler[i] for d in above) and len(above) == 1:
            continue  # not the head of a segment
        cur, length = i, 0.0
        while True:
            nxt = receiver[cur]
            if nxt < 0:
                break
            length += step(cur, nxt)
            cur = nxt
            if strahler[cur] != strahler[i] or len(donors.get(cur, [])) > 1:
                break
        if length:
            segments.setdefault(strahler[i], []).append((length, step(i, cur)))

    def upstream(i, steps=6):
        start = i
        for _ in range(steps):
            above = donors.get(start)
            if not above:
                break
            start = max(above, key=area.__getitem__)
        return (start // cols - i // cols, start % cols - i % cols)

    angles = []
    for junction, above in donors.items():
        if len(above) < 2 or not channel[junction]:
            continue
        a, b = sorted(above, key=area.__getitem__, reverse=True)[:2]
        va, vb = upstream(a), upstream(b)
        va = (va[0] + a // cols - junction // cols, va[1] + a % cols - junction % cols)
        vb = (vb[0] + b // cols - junction // cols, vb[1] + b % cols - junction % cols)
        if any(va) and any(vb):
            angles.append(_angle(va, vb))

    orders = sorted(segments)
    counts = [len(segments[o]) for o in orders]
    lengths = [float(np.mean([s[0] for s in segments[o]])) for o in orders]
    ratios = [counts[k] / counts[k + 1] for k in range(len(counts) - 1)]
    grows = [lengths[k + 1] / lengths[k] for k in range(len(lengths) - 1)]
    sinuous = [s[0] / s[1] for seg in segments.values() for s in seg if s[1] >= 5 * m]
    # Slope-area: S ~ A^-theta along channels.
    gy, gx = np.gradient(filled, m)
    slope = np.hypot(gx, gy).ravel()
    at = np.flatnonzero(np.array(channel) & (slope > 1e-4))
    theta = float(-np.polyfit(np.log(np.array(area)[at]), np.log(slope[at]), 1)[0]) if len(at) > 20 else 0.0
    return {"drainage": {
        "density_km_per_km2": float(length_total / 1000 / (rows * cols * m * m / 1e6)),
        "max_order": int(orders[-1]) if orders else 0,
        "segments_by_order": counts,
        "bifurcation_ratio": float(np.median(ratios)) if ratios else 0.0,
        "length_ratio": float(np.median(grows)) if grows else 0.0,
        "junction_angle_deg": float(np.median(angles)) if angles else 0.0,
        "sinuosity": float(np.median(sinuous)) if sinuous else 1.0,
        "slope_area_theta": theta}}
