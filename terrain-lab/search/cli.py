"""diagnose [--generations N] [--shader-samples N] [--only orientation|recovery|real|reach]

Runs the WP5 experiments and writes reports/wp5/. Finished runs are cached in
data_root()/diagnosis/runs, so an interrupted run resumes where it stopped.
"""
import argparse

from .run import run


def main(command: str, argv: list[str]) -> int:
    if command == "search":
        raise SystemExit("search is WP10 and not built yet")
    parser = argparse.ArgumentParser(prog=command)
    parser.add_argument("--generations", type=int, default=30)
    parser.add_argument("--shader-samples", type=int, default=150)
    parser.add_argument("--only", choices=["orientation", "recovery", "real", "reach"])
    args = parser.parse_args(argv)
    return run(args.generations, args.shader_samples, args.only)
