"""Needs Edge or Chrome with a GPU, and genetic-shaders dependencies installed."""
import numpy as np
import pytest

from harness.render import REPO, open_harness

pytestmark = pytest.mark.skipif(
    not (REPO / "genetic-shaders" / "node_modules" / "three").exists(),
    reason="genetic-shaders dependencies not installed")


def test_same_genes_and_seed_give_the_same_heights():
    with open_harness() as harness:
        genes = harness.presets()["Runevision Eroded Peaks"]
        a, used = harness.render(genes, 128)
        b, _ = harness.render(genes, 128)
        other, _ = harness.render({**genes, "seed": used["seed"] + 11}, 128)
    assert np.array_equal(a, b)
    assert not np.array_equal(a, other)
    assert a.dtype == np.float32 and np.isfinite(a).all() and a.std() > 0.01
    # far more distinct levels than 8-bit output could hold
    assert len(np.unique(a)) > 1000
