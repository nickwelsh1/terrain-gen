# Handoff to a new session (written 2026-12-28)

Read this, then `AGENTS.md`, `PROGRESS.md`, `VISION.md` and the end of `search/REPORT.md`.
Plan: `../docs/terrain-dataset-plan.md`. Delete this file once WP9 is recorded.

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
- WP9 in progress: terraces, fault blocks, lopsided ridges and dunes are in `app/`
  (`src/shaders/chunks/landforms.glsl.js`, five new presets), build passes, first pictures seen.

## Left to do for WP9
1. Tuning against real tiles of each group: script `C:/WORK/terrain-data/wp9_tune.py`, results
   `C:/WORK/terrain-data/wp9_tuned.json` (one entry per preset as each finishes). Run with
   `PYTHONPATH=".;C:/WORK/terrain-data" .venv/Scripts/python -u C:/WORK/terrain-data/wp9_tune.py`.
   It compares each preset with and without its shape. "Done when" = the shape improves its group.
2. Look at the pictures (the score has been fooled by broken terrain before).
3. Put the tuned settings in `app/src/config/presets.js`; run `pnpm -C app build` and
   `node --test app/test-rivers.mjs`, `.venv/Scripts/python -m pytest -q`.
4. Record in `search/REPORT.md` and `PROGRESS.md`, commit, then `python -m search.markup build wp9`.

Known limits: the weighted score gives spectrum and direction zero weight, so judge dunes and fault
blocks by the unweighted score and by eye. `dune_field` has few tiles. River Network cannot be
exported as GLSL yet.

## After WP9
WP10 automated search (stronger drainage measures first), WP11 bring results into the app.
Ideas not yet planned are at the end of `PROGRESS.md`.
