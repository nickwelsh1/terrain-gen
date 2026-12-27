import numpy as np

from search.gate_b import compare, separation
from search.score import distance

KEY = {"1": {"kind": "real", "score": 0.5}, "2": {"kind": "noise", "score": 0.9}}


def test_compare_counts_agreement():
    lines = compare([["2", "1"]], KEY, {"0": "1"})
    assert "| real v noise | 1 | 1 | 100% | 100% | 100% |" in lines


def test_compare_leaves_out_cant_tell():
    lines = compare([["1", "2"]], KEY, {"0": ""})
    assert "| real v noise | 1 | 0 | 0% | 100% | 0% |" in lines


def test_separation_is_zero_at_chance_and_half_when_complete():
    real = np.array([1.0, 2.0])
    assert separation(real, np.array([3.0, 4.0])) == 0.5
    assert separation(real, np.array([0.0, 0.5])) == 0.0


def test_weights_change_which_group_counts():
    found, target, scale = {"a": 1.0, "b": 0.0}, {"a": 0.0, "b": 0.0}, {"a": 1.0, "b": 1.0}
    assert distance(found, target, scale) == 0.5
    assert distance(found, target, scale, {"a": 1.0, "b": 0.0}) == 1.0
