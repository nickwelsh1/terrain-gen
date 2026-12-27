from search.gate_b import compare

KEY = {"1": {"kind": "real", "score": 0.5}, "2": {"kind": "noise", "score": 0.9}}


def test_compare_counts_agreement():
    lines = compare([["2", "1"]], KEY, {"0": "1"})
    assert "| real v noise | 1 | 1 | 100% | 100% | 100% |" in lines


def test_compare_leaves_out_cant_tell():
    lines = compare([["1", "2"]], KEY, {"0": ""})
    assert "| real v noise | 1 | 0 | 0% | 100% | 0% |" in lines
