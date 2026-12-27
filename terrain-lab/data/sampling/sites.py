"""Lon/lat boxes (west, south, east, north) for sites without an NPS polygon.

Approximate, hand-chosen. Check them by eye on the review page.
"""
BOXES = {
    "MOVA": (-110.25, 36.88, -109.95, 37.10),
}

# Tepui are sparse, so their squares are centred on summits instead of taken from a grid.
# (lon, lat), approximate; squares must not overlap. A site's summits must fit one UTM zone,
# so TEPV holds only the far western ones.
SUMMITS = {
    "TEPR": [(-60.76, 5.16),     # Roraima and Kukenan
             (-60.99, 5.42)],    # Ilu and Tramen
    "TEPA": [(-62.53, 5.95),     # Auyan north
             (-62.53, 5.74),     # Auyan south
             (-62.25, 5.30),     # Chimanta west
             (-62.03, 5.30),     # Chimanta east
             (-61.78, 5.77),     # Ptari
             (-64.23, 4.68),     # Sarisarinama
             (-64.52, 4.85),     # Jaua
             (-63.62, 5.85),     # Guaiquinima
             ],
    "TEPV": [(-67.45, 4.85),     # Autana
             (-65.57, 3.42),     # Duida
             (-65.42, 3.68),     # Marahuaka
             (-65.90, 5.65)],    # Yavi
}
