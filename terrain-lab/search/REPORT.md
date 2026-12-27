# WP5: why matching fails

Run on 2026-12-27 on an RTX 4070 laptop. The `genetic-shaders` matcher was run unmodified, with
fixes applied from outside. 30 generations per run, two seeds each, analysis size 128.

Look at `reports/wp5/matches.png` first (real target left, best corrected match right).
No match has a branching valley network.

## Causes, most important first

| # | Cause | Evidence | Confidence |
|---|---|---|---|
| 1 | The score does not measure how terrain is connected or shaped | On a random target, a match scored 90 with no pixel correlation to it. Real matches differ most in flow direction, drainage and landform shares | High that the score misses structure; the images show it |
| 2 | The shader cannot produce some real shapes | Over 150 random settings at 6 targets, direction strength (anisotropy) was out of range 83 % of the time, relief 57 %, slopes 22 to 27 % | Medium: random sampling gives only a lower bound on what it can do |
| 3 | The search misses settings that exist | Two random shader-made targets were never recovered, though the true settings score 100 | Medium: 30 generations, the app allows 300 |
| 4 | Warp is locked by default | Unlocking recovered both preset targets exactly. On real targets it made little difference | High for shader-made targets |
| 5 | File targets are compared upside down | A flipped target matches the app's own render exactly; unflipped differs by 7 to 25 % of full brightness | Certain it is a bug; small measured effect |
| 6 | Targets are area averaged, candidates are not | The true settings score 65 to 77; with equal shrinking, 100 | Certain it is a bug; small measured effect |
| 7 | 8-bit rounding | No improvement when removed | No sign it matters here |

Cause 4 is **not** a reason to unlock warp: in the owner's experience more warp raises scores
but looks less realistic. See [../AGENTS.md](../AGENTS.md).

The plan suspected 8-bit measurement. These runs do not support that.

## Numbers

Distance is an independent judge: the mean gap between the terrain fingerprints of match and
target, in standard deviations of the real tiles. Lower is better. 0 is identical.

| Condition (each adds to the one above) | Shader targets: score, distance | Real targets: score, distance |
|---|---|---|
| A app as it is | 86.8, 0.97 | 72.3, 0.84 |
| B target upright | 88.3, 0.94 | 74.5, 0.78 |
| C no 8-bit rounding | 88.5, 0.90 | 72.6, 0.91 |
| D same shrinking | 89.6, 0.82 | 73.2, 0.81 |
| E warp unlocked | 95.1, 0.34 | 74.5, 0.77 |
| F layout matching | 92.2, 0.33 | not run |

Two seeds of the same run differ by about 0.15 in distance, so differences below about 0.1
between real-target rows mean nothing. Scores from different conditions are not strictly
comparable, because each condition scores differently.

## Limits

- Six real targets from three parks, from training and validation tiles only.
- Shader output has no metres. It is mapped to the target's height range and ground size.
- Each drainage measure on its own was almost always within the shader's range, yet the images
  plainly lack real drainage. The drainage measures do not yet capture what the eye sees.
- Anisotropy and flow direction depend on which way the terrain faces, which a matcher that
  ignores position cannot be expected to hit.

## What this means for the plan

1. **Multi-pass erosion (WP8) stays first.** The missing branching valleys are the plainest gap.
2. **Strengthen the drainage measures before the search (WP10),** and check them by eye at
   Gate B. A search against today's measures could succeed on paper and still look wrong.
3. **Fix the upside-down target and the shrinking mismatch** in `terrain-lab/app` when it is
   made (WP8), or in `genetic-shaders` sooner if wanted.

Repeat with `python -m contracts diagnose`. Finished matcher runs are cached in
`<data root>/diagnosis/runs`.
