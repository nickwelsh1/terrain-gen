from search.markup import summary


def test_summary_counts_marks_and_keeps_notes():
    pairs = [{"preset": "River Valleys"}]
    stroke = {"good": False, "label": "ridges too sharp", "points": [[0, 0], [1, 1]]}
    lines = summary(pairs, {"0": {"strokes": [stroke, stroke], "note": " too busy "}})
    assert "| River Valleys | bad | ridges too sharp | 2 |" in lines
    assert "- Pair 1 (River Valleys): too busy" in lines


def test_summary_lists_marks_on_the_real_picture_as_wanted():
    stroke = {"real": True, "good": True, "label": "talus or scree", "points": [[0, 0], [1, 1]]}
    lines = summary([{"preset": "River Valleys"}], {"0": {"strokes": [stroke], "note": ""}})
    assert "| River Valleys | wanted | talus or scree | 1 |" in lines
