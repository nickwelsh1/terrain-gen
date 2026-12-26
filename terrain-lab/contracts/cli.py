"""Command dispatcher: python -m contracts <command> [args...]

A work package implements a command by adding the module named below, inside its
own folder, with main(command, argv) -> int. Until then the command is a stub.
"""
import importlib
import json
import sys
from pathlib import Path

from .validate import validate_manifest, validate_tile

EXIT_NOT_IMPLEMENTED = 3

# command: (module, owner, description)
COMMANDS = {
    "sample": ("data.sampling.cli", "WP1", "place squares and write park manifests"),
    "check-coverage": ("data.sampling.cli", "WP1", "check real source resolution per square"),
    "fetch": ("data.fetch.cli", "WP2", "download raw elevation into the cache"),
    "convert": ("data.fetch.cli", "WP2", "make 16-bit PNG tiles and apply rejection rules"),
    "metrics": ("metrics.cli", "WP3", "compute terrain fingerprints"),
    "render": ("harness.cli", "WP4", "render shader genes to float height files"),
    "diagnose": ("search.cli", "WP5", "find why matching fails"),
    "tag": ("data.tags.cli", "WP7", "tag tiles"),
    "search": ("search.cli", "WP10", "optimise against landform groups"),
}


def validate_files(argv: list[str]) -> int:
    """validate [--fixture] FILE...  Tile or manifest JSON."""
    master = "--fixture" not in argv
    paths = [a for a in argv if a != "--fixture"]
    if not paths:
        print(validate_files.__doc__, file=sys.stderr)
        return 2
    failed = False
    for path in paths:
        document = json.loads(Path(path).read_text(encoding="utf-8"))
        check = validate_manifest if "tiles" in document else validate_tile
        errors = check(document, master=master)
        failed |= bool(errors)
        print(f"{path}: {'FAIL' if errors else 'ok'}")
        for error in errors:
            print(f"  {error}")
    return int(failed)


def usage() -> str:
    lines = ["usage: python -m contracts <command> [args...]", "",
             f"  {'validate':<16}check tile or manifest JSON"]
    lines += [f"  {name:<16}{text} ({owner})" for name, (_, owner, text) in COMMANDS.items()]
    return "\n".join(lines)


def run(command: str, argv: list[str]) -> int:
    module_name, owner, _ = COMMANDS[command]
    try:
        module = importlib.import_module(module_name)
    except ModuleNotFoundError as error:
        # Only the entry module (or a parent) being absent means "stub".
        if not (module_name + ".").startswith(f"{error.name}."):
            raise
        print(f"{command}: not implemented yet ({owner}, add {module_name})")
        return EXIT_NOT_IMPLEMENTED
    return module.main(command, argv)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if not argv or argv[0] in ("-h", "--help"):
        print(usage())
        return 0
    command, rest = argv[0], argv[1:]
    if command == "validate":
        return validate_files(rest)
    if command not in COMMANDS:
        print(f"unknown command: {command}\n{usage()}", file=sys.stderr)
        return 2
    return run(command, rest)
