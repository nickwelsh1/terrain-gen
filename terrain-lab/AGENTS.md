# terrain-lab — notes for agents

## Domain warp: a higher score is not more realism

The project owner has experimented with warp at length: more warp can raise the match score while
taking the terrain further from real landscapes.

- Do not recommend unlocking `warpIntensity` or `warpFrequency`, or widening their ranges, to gain score.
- In the automated search (WP10), keep both locked or tightly bounded unless the owner says otherwise.
- The WP5 result (unlocking recovered shader-made targets) is about recovering the matcher's own
  output. On real targets it made little difference.
- When copying `genetic-shaders` to `app/` (WP8), carry this note into the copy's instructions.

## Progress file

Keep [PROGRESS.md](PROGRESS.md) current: tick steps, and update "Now", "Next" and the date, in the
same commit as the work.
