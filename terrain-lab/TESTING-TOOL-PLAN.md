# Testing tool plan

The tool is called **Eye Check**. Every check shows its ID (`sources/canyon`, `markup/drain2`,
`pick/gate_b`) and works by touch and on narrow screens. The servers listen on this computer only.

Written 2027-01-01. Built so far: the Sort check (`search/sources.py`), the Mark check
(`search/markup.py`), one Pick check (`search/gate_b.py`) and the start of the shared viewer
(`search/web/viewer.js`: linked zoom and pan, scale bar, ruler, zoom buttons). Zoom out levels work in
the Sort check. The rest is still a plan.

**Aim:** get useful feedback quickly on terrain (and later other images or UI screenshots), check and
tag the real source images, and turn the answers into a fix list.

## Why pairs do not match now

| Cause | Evidence (1,391 tiles checked) |
|---|---|
| Tags mix unlike land | Two `canyon` tiles differ almost as much as two random tiles (0.87 against 0.91, lower is more alike). `cliffs` is 0.98. |
| Wrong examples get picked | All three canyon tiles in `wp9`, `drain` and `drain2` are Yosemite (glacier-cut granite), beside a generated river canyon. The picker favours large test-split squares. |
| Scale is ignored | The generator draws the same layout for a 2, 10 or 20 km tile. Dune pair 14 is a nearly flat 2 km patch beside large dunes. |
| The score misses direction | "Directional ridges" is the most common mark; `anisotropy` has zero weight in the score. |
| Real generator gaps | Flat mesa tops, no main river. This is the feedback wanted. |
| Area too large? | Possible (one 10 km square can hold plateau, cliff and valley). Not tested. |

Do not mark `drain2` as it is: it reuses the Yosemite tiles.

## Check types

Every page shows its type beside the name, then the set being checked. A new feature is added to a
type, or to the shared viewer if more than one type needs it.

| Type | Question | Screen | Answer | State |
|---|---|---|---|---|
| **Sort** | Does this belong here? | Grid, or one at a time | Fits, doesn't, reference | Built (`sources/…`) |
| **Pick** | Which is better? | 2 pictures; or 1 real reference and 3 or 4 attempts | Choice, with why | Two-way built (`pick/gate_b`) |
| **Mark** | Where is it right or wrong? | Real beside generated | Strokes, labels, notes | Built (`markup/…`) |
| **Locate** | Where is this feature? | One real tile | Pin, line or outline with a feature name | Not built |
| **Confirm** | Is the computer's find right? | One tile with ghost outlines | Accept, nudge, reject | Not built |
| **Rank** | How do these order? | Several pictures | Best and worst, or tiers | Not built |
| **Group** | Which are alike? | Thumbnails | Piles, or the odd one out | Not built |

What each needs:

| Part | Sort | Pick | Mark | Locate | Confirm | Rank | Group |
|---|---|---|---|---|---|---|---|
| Zoom, pan, scale bar, views 1/2/3, zoom out | all types |||||||
| Draw or pin | | | yes | yes | yes | | |
| Feature name list | | | | yes | yes | | |
| Reason chips and note | yes | yes | yes | | yes | yes | |
| Blind order | | yes | | | | yes | yes |

Shared by all: header (name, type, set ID, progress, help), colours, buttons, toast with undo, saving,
keys. Today the three pages are styled separately; moving them onto one style sheet is a build step.

A **set file** lists the images (ground size, height range, source), the labels, the instructions and
the type, so the tool also works for other image sets.

Rules for all types:

- In Pick and Rank, shuffle positions and hide which version is which.
- "None of these", "can't tell" and "not comparable" (with a reason) are always available.

## Finding features in real tiles

The aim is for auto-tagging to learn whether, and where, a feature appears (canyon, river, ridge,
mesa, cliff, dune, and so on).

- A **Locate** answer is: tile ID, feature name, shape (point, line or area) in picture fractions and
  metres. "Not in this tile" is an answer too.
- **Confirm** shows what the computer found as a ghost outline, one feature at a time, with a switch
  per feature. Accept, nudge (drag to correct) or reject. Confirming is quicker than drawing.
- Start with finds made by rules, which need no training: rivers from water flow, cliffs from slope,
  mesa tops from flat high ground. Check how often each is accepted before building anything cleverer.
- **Loop:** find, confirm a handful, adjust, find again. Show first the finds closest to the rule's
  limit or where methods disagree, and spot check a few confident ones, since those can be wrong too.
  Whether a handful of answers can train a finder for landforms is untested here.

## Real against generated

- Broad shapes (zoomed out): are ridges, valleys and spacing right?
- Feature by feature: mark the river in the real picture and the river in the generated one, link the
  two by name, then say whether the generated one looks right and why not. The two are different
  places, so compare character, not position.
- The rest of the picture: what else is wrong or missing?
- One real tile and several attempts: which is best, and why (reason chips and a note).

## Other checks to consider

- **Before and after:** same seeds, old version against new, to catch things getting worse.
- **Spot the generated one:** several real tiles and one generated. If it is hard to find, that is good.
- **Variety:** four seeds side by side. Do they look like four places or one?
- **Flaw hunt:** zoomed in, on generated only: seams, square patches, repeats.
- **Scale:** the same preset at 2, 10 and 20 km beside real tiles of those sizes.
- **Repeat items:** a few asked twice, to see how steady the answers are.

## Viewing aids

- **Scale bar** in km on every picture, following the zoom. Real tiles have a true scale. Generated
  pictures do not: theirs is the assumed one (stretched to the real tile's size) and is labelled
  "assumed".
- **Ruler:** drag between two points to get distance, height difference and average slope. Needs each
  picture's height range in the set file. The 8-bit heightmaps give steps of relief / 255 (about 7 m
  on 1,800 m of relief); use 16-bit if that is too coarse.
- **Zoom and pan, linked or separate:** linked and separate exist now for two pictures. Extend to any
  number, with a lock per picture and a shared crosshair. Link by ground distance when tiles differ in
  size.
- Hillshade, colour hillshade and heightmap views (exist now). Add a sun direction control, because one
  direction hides ridges that run along it.

## Checking and tagging source images

- Grid of tiles for one tag: keep, reject, move to another tag, add a sub-tag (river canyon, glacial
  canyon), mark as a **reference** for a preset, give a reason.
- Choose a part of a tile (a 2.5 or 5 km window) when only part of it fits the tag.
- Save verdicts in their own file (`<data root>/reviews/tiles.json`, keyed by tile ID).
  `data/tags/cli.py` rewrites the tags in each tile JSON, so edits made there would be lost.
- Pair building reads the verdicts: rejected tiles are skipped, reference tiles come first.

## Saved answers

One record per answer: set and version, mode, image IDs (not pair numbers), positions shown, answer,
rater, time, time taken. Marks keep positions as fractions of the picture, as now. Old `marks.json`
files are kept and read, never rewritten.

## Scoring the answers

- A Bradley-Terry model turns picks into one score per version; Plackett-Luce covers best-of-four and
  ranked answers. One 1 v 4 pick counts as the winner beating three others, but those three results
  are not independent.
- About 30 judgements tell a 75/25 preference from a coin flip; about 47 for 70/30.
- [ASAP](https://arxiv.org/pdf/2004.05691) can choose which pair to ask next.
  [Analysis guide](https://arxiv.org/pdf/1712.03686).
- [DreamSim](https://github.com/carpedm20/dreamsim) may serve as an automatic second judge and
  suggest tag splits. Untested on terrain: test it against the 100 Gate B picks first.

## Method list and priority

All fit one tool, because each is only a layout, an input and a kind of answer on top of the same
viewer. Building them all at once would not be wise: add one when there is a question for it.

| Method | Priority | Notes |
|---|---|---|
| Pair comparison | First | Includes 1 real against 2 (triplet) |
| 1 v 4, best and worst (MaxDiff) | First | Same grid layout, different answer |
| Source check (closed card sort) | First | Sort tiles into the tags that exist |
| Pin drop, freehand stroke | First | Strokes exist; add single-click pins |
| Two-stage funnel | First | A rule: shortlist by choice, then pin only the winner and surprises |
| Zoom out (broad shapes) | First | See below |
| A/B flicker and wipe slider | Second | Only for pictures that line up, such as two versions with the same seed. Real against generated are different places, so flicker shows little |
| Box and lasso | Second | A closed lasso gives an area; boxes suit UI screenshots |
| Odd one out | Second | Finds what you see as alike, so helps split tags |
| Open card sort, tier list (buckets) | Second | One drag-into-piles screen covers both |
| 4 v 4 | Second | Variety check |
| First click | Later | A UI/UX test (where someone clicks first, and how soon). Little use for terrain |

"Triplet loss" is a way of training a model. The judging task that feeds it is the triplet or odd one
out, and those answers could later tune an automatic judge.

## Zoom out mode

Removes fine detail so only the broad pattern is compared: ridge direction, valley layout, spacing.
Shrinking the picture on screen is not enough. Smooth the **heights** below a chosen size in metres,
then shade them, for both pictures alike. Offer two or three levels (for example full, 100 m, 500 m),
made when the set is built, on one key. Generated pictures use their assumed scale.

## Keeping it quick to use

- One question per screen, shown in plain words, with the pictures as large as they fit and no
  scrolling.
- The same keys in every type: 1, 2, 3 hillshade, colour hillshade, heightmap; + and − zoom at the
  mouse; 0 whole picture; Z undo; space "can't tell"; N "not comparable"; Q zoom out; F flicker.
  Picks use the arrows or A to D, not number keys.
- Micro-batches of 10 to 20 with a progress bar. Save every answer; stopping and resuming is free.
- Load the next pictures in advance, so there is no wait.
- Labels and notes are optional. A choice is one key; a pin is one click.
- Mix in a few repeated items to see how consistent the answers are.
- Record the time per answer, to see which modes are slow or tiring.

## How it stays flexible

Three parts, in plain JavaScript with the existing Python server:

1. **Viewer:** pictures, linked zoom and pan, scale bar, ruler, zoom out levels.
2. **Modes:** one small file each, giving layout, input and answer. A new method is a new file.
3. **Set file and answer log:** the same format for every mode, so reports work across them.

## Build order

1. **Shared viewer and set format**, as simple as possible.
2. **Source check mode**, then pick about 10 reference tiles per preset. Fix pair building to use
   them and to match ground size and relief.
3. **Shared style and header** for the pages that exist.
4. **Pick and Rank:** 1 v 3 or 4 with why, best and worst, with zoom out levels.
5. **Mark** moved onto the shared viewer, with single-click pins and linked feature marks.
6. **Locate and Confirm** with rule-based finds, starting with one feature (rivers).
7. **Report:** scores per version and faults by label and preset, compared between versions.
8. **Second-priority methods**, one at a time, as questions come up.

## Open questions

- One rater only, or should others be able to judge?
- Is 16-bit height needed for the ruler?
