import shapely

from data.sampling.placement import candidates, coarse_fraction, stratified, utm_epsg


def test_utm_epsg():
    assert utm_epsg(-112.1, 36.1) == 32612
    assert utm_epsg(-60.7, 5.1) == 32620
    assert utm_epsg(-170.7, -14.3) == 32702


def test_candidates_are_inside_and_do_not_overlap():
    area = shapely.box(1000, 1000, 9000, 7000)
    squares = candidates(area, 2000)
    assert squares == sorted(squares, key=lambda s: (s[1], s[0]))
    assert set(squares) == {(x, y) for x in (2000, 4000, 6000) for y in (2000, 4000)}
    assert candidates(area, 20000) == []


def test_coarse_fraction():
    assert coarse_fraction(0, 0, 100, shapely.box(0, 0, 100, 100)) == 0.0
    assert coarse_fraction(0, 0, 100, shapely.box(0, 0, 50, 100)) == 0.5
    assert coarse_fraction(0, 0, 100, None) == 1.0


def test_stratified_spans_flat_to_steep():
    assert stratified(list("abcdef"), [5, 0, 1, 2, 3, 4], 3) == ["c", "e", "a"]
