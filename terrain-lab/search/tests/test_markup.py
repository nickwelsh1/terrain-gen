from search.markup import summary


def test_summary_counts_marks_and_keeps_notes():
    pairs = [{"preset": "River Valleys"}]
    stroke = {"good": False, "label": "ridges too sharp", "points": [[0, 0], [1, 1]]}
    lines = summary(pairs, {"0": {"strokes": [stroke, stroke], "note": " too busy "}})
    assert "| River Valleys | bad | ridges too sharp | 2 |" in lines
    assert "- Pair 1 (River Valleys): too busy" in lines
