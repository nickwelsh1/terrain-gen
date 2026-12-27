"""Lon/lat boxes (west, south, east, north) for sites without an NPS polygon.

Approximate, hand-chosen. Check them by eye on the review page.
"""
BOXES = {
    "MOVA": (-110.25, 36.88, -109.95, 37.10),
}

# Tepui and overseas sites: squares are centred on chosen places instead of taken from a grid.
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
    # Overseas sites (copernicus_glo30). Coordinates are approximate.
    "NZFL": [
        (167.92, -44.66),     # Milford Sound
        (168.17, -44.78),     # Darran Mountains
        (167.05, -45.35),     # Doubtful Sound
        (166.85, -45.75),     # Dusky Sound
    ],
    "NZAL": [
        (170.14, -43.6),     # Aoraki
        (168.73, -44.38),     # Mount Aspiring
        (168.82, -45.05),     # Remarkables
    ],
    "NZMB": [
        (173.9, -41.15),     # Pelorus Sound
        (174.2, -41.2),     # Queen Charlotte Sound
    ],
    "AUBU": [
        (128.42, -17.45),     # Bungle Bungles
    ],
    "AUKL": [
        (125.75, -17.15),     # Mount Hart
        (125.2, -16.9),     # western ranges
    ],
    "AUKO": [
        (148.27, -36.45),     # Main Range
        (148.35, -36.1),     # northern Kosciuszko
    ],
    "AUGR": [
        (142.45, -37.18),     # northern Grampians
        (142.45, -37.4),     # southern Grampians
    ],
    "AUFL": [
        (138.57, -31.55),     # Wilpena Pound
        (138.4, -31.77),     # Elder Range
        (139.28, -30.3),     # Gammon Ranges
    ],
    "AURC": [
        (131.04, -25.34),     # Uluru
        (130.74, -25.3),     # Kata Tjuta
        (132.6, -23.65),     # West MacDonnells
    ],
    "AUBM": [
        (150.35, -33.68),     # Jamison valley
        (150.3, -33.45),     # Grose valley
    ],
    "AUTA": [
        (145.95, -41.68),     # Cradle Mountain
        (146.47, -43.25),     # Federation Peak
    ],
    "ISLD": [
        (-19.05, 63.98),     # Landmannalaugar
        (-16.8, 64.02),     # Oraefajokull
        (-16.75, 65.05),     # Askja
        (-23.2, 65.65),     # Westfjords
    ],
    "VNHL": [
        (107.1, 20.82),     # Ha Long
        (107.4, 20.95),     # Bai Tu Long
    ],
    "CNZJ": [
        (110.45, 29.35),     # Zhangjiajie pillars
    ],
    "CNGL": [
        (110.45, 25.0),     # Li River karst
    ],
    "CLPA": [
        (-73.0, -50.98),     # Torres del Paine
        (-73.04, -49.3),     # Fitz Roy
    ],
    "CLAT": [
        (-68.3, -22.95),     # Valle de la Luna
        (-67.88, -22.83),     # Licancabur
    ],
    "ARGN": [
        (-67.83, -29.79),     # Talampaya canyon
        (-70.01, -32.65),     # Aconcagua
    ],
    "PERU": [
        (-77.6, -9.1),     # Cordillera Blanca
        (-71.95, -15.6),     # Colca Canyon
        (-71.3, -13.87),     # Vinicunca
    ],
    "BOLV": [
        (-68.15, -16.05),     # Cordillera Real
        (-67.6, -22.0),     # Sur Lipez
    ],
    "ITDO": [
        (12.3, 46.62),     # Tre Cime
        (11.83, 46.52),     # Sella
        (11.85, 46.26),     # Pale di San Martino
    ],
    "NOFJ": [
        (7.15, 62.1),     # Geiranger
        (6.2, 59.02),     # Lysefjord
    ],
    "NAMB": [
        (15.35, -24.75),     # Sossusvlei
        (15.35, -24.45),     # northern dunes
    ],
}
