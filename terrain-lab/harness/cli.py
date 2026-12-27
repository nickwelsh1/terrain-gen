"""render [--preset NAME | --genes FILE.json | --all] [--seed N] [--size 512]

Writes heights/<name>.npy (float32, shader units) and <name>.json (genes, timing).
"""
import argparse
import json
import re
from pathlib import Path

import numpy as np

from contracts.config import data_root

from .render import open_harness


def main(command: str, argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog=command)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--preset")
    group.add_argument("--genes", type=Path)
    group.add_argument("--all", action="store_true", help="every preset")
    parser.add_argument("--seed", type=float)
    parser.add_argument("--size", type=int, default=512)
    args = parser.parse_args(argv)
    out = data_root() / "heights"
    out.mkdir(parents=True, exist_ok=True)
    with open_harness() as harness:
        print(f"GPU: {harness.gpu()}")
        if args.genes:
            jobs = {args.genes.stem: json.loads(args.genes.read_text(encoding="utf-8"))}
        else:
            presets = harness.presets()
            if args.preset and args.preset not in presets:
                raise SystemExit(f"unknown preset; choose from {', '.join(presets)}")
            jobs = presets if args.all else {args.preset: presets[args.preset]}
        for name, genes in jobs.items():
            if args.seed is not None:
                genes = {**genes, "seed": args.seed}
            heights, used = harness.render(genes, args.size)
            ms = harness.time_ms(genes, args.size)
            slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
            np.save(out / f"{slug}.npy", heights)
            (out / f"{slug}.json").write_text(json.dumps(
                {"name": name, "size_px": args.size, "ms_per_frame": ms, "genes": used},
                indent=1), encoding="utf-8")
            print(f"{slug}: {ms:.1f} ms per {args.size} px frame, "
                  f"height {heights.min():.3f} to {heights.max():.3f}")
    return 0
