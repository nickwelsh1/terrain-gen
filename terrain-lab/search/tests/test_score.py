from search.score import distance, flat_metrics, reach, spread


def test_distance_is_zero_for_identical_and_capped():
    scale = spread([{"a": 0.0, "b": 5.0}, {"a": 2.0, "b": 5.0}])
    assert list(scale) == ["a"]  # a constant measure says nothing
    assert distance({"a": 1.0}, {"a": 1.0}, scale) == 0.0
    assert distance({"a": 100.0}, {"a": 0.0}, scale) == 5.0


def test_flat_metrics_flattens_groups_and_drops_bad_values():
    print_ = {"a": 1, "range_m": 3.0, "list": [1, 2], "d": {"x": 3}, "bad": float("nan")}
    assert flat_metrics(print_) == {"a": 1.0, "list.0": 1.0, "list.1": 2.0, "d.x": 3.0}


def test_each_group_weighs_the_same():
    scale = {"h.0": 1.0, "h.1": 1.0, "h.2": 1.0, "n": 1.0}
    target = dict.fromkeys(scale, 0.0)
    assert distance({"h.0": 1.0, "h.1": 1.0, "h.2": 1.0, "n": 3.0}, target, scale) == 2.0


def test_reach_flags_values_the_shader_never_produces():
    samples = {"t": [{"a": v} for v in (0.0, 0.5, 1.0)]}
    assert reach({"t": {"a": 4.0}}, samples, {"a": 1.0})["a"]["share_out_of_reach"] == 1.0
    assert reach({"t": {"a": 0.5}}, samples, {"a": 1.0})["a"]["share_out_of_reach"] == 0.0
