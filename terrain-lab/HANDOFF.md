# Handoff to a new session (written 2026-12-28)

Read this, then `AGENTS.md`, `PROGRESS.md`, `VISION.md` and the end of `search/REPORT.md`.
Plan: `../docs/terrain-dataset-plan.md`. Delete this file once WP9 is done.

## Rules from the plan and the owner
- Edit only inside `terrain-lab/` (plus `.gitignore`, `pnpm-workspace.yaml`). Never edit
  `genetic-shaders/`, `src/` or the root apps. No `pnpm lint` at the root.
- Commit locally per piece of work; push only when the owner asks.
- No warp as a way to gain score (see `AGENTS.md`).
- The owner likes plain, simple answers. No Claude API key; 8 GB VRAM; Pro plan.

## Where things stand
- WP8 done except the owner's review: `app/` has the River Network shape ("River Valleys" preset).
- Owner's choice: the hybrid valley method. Keep `prototypes/dendry/` (better canyon style).
- Mark-up page built: `python -m search.markup build|serve|report [rivers|wp9]`, port 8766.
  The owner is marking the `rivers` set. Marks are in `C:/WORK/terrain-data/markup/rivers/marks.json`;
  never rebuild over them. Do not `build wp9` until the WP9 presets are final.
- WP9 built and tested, not done: only Canyon Lands looks right (`search/REPORT.md`, WP9).

## Left to do for WP9
1. Rework mesas, fault blocks, lopsided ridges and dunes in
   `app/src/shaders/chunks/landforms.glsl.js`. Judge by eye against real tiles
   (`C:/WORK/terrain-data/wp9_compare.py`); a better score alone was misleading.
2. Then `python -m search.markup build wp9` for the owner to mark.

## After WP9
WP10 automated search (stronger drainage measures first), WP11 bring results into the app.
Ideas not yet planned are at the end of `PROGRESS.md`.
