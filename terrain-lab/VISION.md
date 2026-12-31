# Long-term goal (owner's, recorded 2026-12-28)

Not part of the current plan. Keep it in mind when designing generators.

Whole continents or planets where any point can be zoomed into, with progressive level of detail:
continent or island, then mountain ranges with their valleys and rivers, then creeks, side valleys and
erosion, then boulders, scree and vegetation, then single trees and rocks, then the detail of one rock.
Each generator is switched on or off as its shapes become too broad or too small to matter.

Rough sizes across which a feature is seen (owner's figures):

| Feature | Size across |
|---|---|
| Earth-like planet | about 40,100 km around the equator |
| Continent | about 4,000 to 10,000 km |
| Mountain range | 20 to 16,000 km |
| Single boulder | about 1 m of detail |

Landscapes must also change from one type to another, like biomes. `genetic-shaders/prototypes/masks`
has a start on combining layers with masks.

What this asks of each generator:
- A stated range of scales where it applies, fading in and out.
- Zooming in adds detail without moving the coarse shape.
- The same place gives the same result, whatever tile or zoom level asks for it.
- Rivers stay connected across tiles and zoom levels.
