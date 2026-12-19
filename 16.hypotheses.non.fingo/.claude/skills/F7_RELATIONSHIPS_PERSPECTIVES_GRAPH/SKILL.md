---
name: F7_RELATIONSHIPS_PERSPECTIVES_GRAPH
description: Given a study slug, reads the real GDX_HNF_RELMODEL_RUN/TERM/VALUE rows F7_RELATIONSHIPS_PERSPECTIVES already wrote and renders a standalone, English-only HTML page using as its template this layer's own "linear model versus nonlinear alternative" figure (section 11.1) -- whose own caption explicitly names its figure a demonstration, never real data. Two cards are real: F7's own fitted ADDITIVE_LINEAR relationship (a scatter of real complete-case persons plus the real fitted line, x recovered algebraically from FITTED_VALUE for a single-predictor run, or a fitted-vs-actual scatter for more predictors) and, when it was actually fit, LINEAR_WITH_INTERACTION -- otherwise an explicit "not available" card naming the real reason. A third card is a deliberately illustrative "functions of different flexibility" demonstration (three curves of increasing flexibility over a generic input), kept exactly as illustrative as the document's own figure insists its version is -- never claimed to be fitted to any real data, for any study. Use when the user asks to plot, chart, or visualize the relationships-between-perspectives figure, a linear-vs-nonlinear comparison, or functional flexibility for a study. Never re-fits a coefficient and never claims the demonstration card is real.
---

# F7_RELATIONSHIPS_PERSPECTIVES_GRAPH

Renders this folder's own "linear model versus nonlinear alternative" figure -- with a twist this
figure's own caption makes necessary: the document's own version is **explicitly** a conceptual
demonstration, never real data. So this skill renders two kinds of card side by side, kept
deliberately, visibly different.

## Cards 1-2 -- real, already-fitted relationships

Every point is a real `GDX_HNF_RELMODEL_VALUE` row from `F7_RELATIONSHIPS_PERSPECTIVES`'s own
output; the line is a real, already-fitted coefficient -- never recomputed here. For a
single-predictor `ADDITIVE_LINEAR` run, the plotted x-coordinate (the real perspective composite)
is recovered **algebraically** from `FITTED_VALUE` and the run's own real intercept/coefficient
(`x = (fitted - intercept) / coefficient`) -- exact, since `FITTED_VALUE` is already a
deterministic linear function of `x` with both constants already real and frozen; no re-reading
of `GDX_HNF_FEATURE_VALUE` is needed. For a run with more than one real predictor (where no single
`x` exists to plot against), this skill falls back to a fitted-vs-actual scatter with the
45-degree "perfect fit" diagonal -- works for any predictor count. When `LINEAR_WITH_INTERACTION`
was not actually fit for a study (today: because fewer than two perspectives have enough real
coverage), card 2 shows an explicit "not available" note naming that run's own real
`MODEL_SCOPE_NOTE` -- never a fabricated curve.

## Card 3 -- deliberately illustrative, by design

"Functions of different flexibility" is a general mathematical idea, not a study-specific
empirical fact -- the document's own figure is explicit that its own version is a demonstration.
This skill's card 3 is therefore **never** computed from real data, for **any** study: three
curves (linear, polynomial, a more flexible shape) over a generic input, visibly marked with a
dashed card border and a "DEMONSTRATION -- NOT DATA" badge so the distinction from cards 1-2 is
unmistakable even without reading the caption.

## What it reads -- and deliberately does NOT re-read

```
GDX_HNF_RELMODEL_RUN / TERM / VALUE   -> the chosen ADDITIVE_LINEAR and LINEAR_WITH_INTERACTION
                                          runs (latest for the study, or --additive-run-id /
                                          --interaction-run-id)
GDX_HNF_PERSPECTIVE                    -> only to label a single-predictor run's own x-axis
```

Never reads `GDX_HNF_RELMODEL_Y_FEATURE`/`TERM_FEATURE`, `GDX_HNF_FEATURE_VALUE`, or any other
upstream table directly, and never re-reads `2.relational.model.psychometrics`,
`6.cardiac.coherence` or `7.multidimensional.database` -- "reading the relational/BI sources" is
satisfied *transitively*, through an already-run F7 fit, the same posture every other skill in
this folder already takes. Never re-fits a coefficient, never recomputes `R^2`.

## Running it

Before doing any real work, this skill checks that the logged-in Claude account's email is
registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and
`GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) -- not registered tells you to register at the GoDataX.Com
portal, and `godatax.com` unreachable stops with a no-connection error.

```bash
cd 16.hypotheses.non.fingo/.claude/skills/F7_RELATIONSHIPS_PERSPECTIVES_GRAPH/scripts
npm install                                                              # once, installs node-firebird
node generate_relationships_perspectives_graph.js --sample              # sanity check: embedded sample data (card 1 only), no DB, writes nothing
# copy ../.env.example to ../.env and fill in GDX_HUMAN_FB_PASSWORD, or export the vars directly

node generate_relationships_perspectives_graph.js --study 1 --dry-run   # real run: logs scope, writes no file
node generate_relationships_perspectives_graph.js --study 1            # real run: writes the HTML page
```

Options:

- `--study <slug>` required outside `--sample` -- the same slug F1/F4/F6/F7 use.
- `--additive-run-id <id>` optional. A specific `GDX_HNF_RELMODEL_RUN.ID_RELMODEL_RUN`
  (`MODEL_KIND='ADDITIVE_LINEAR'`) instead of the study's latest.
- `--interaction-run-id <id>` optional. A specific `GDX_HNF_RELMODEL_RUN.ID_RELMODEL_RUN`
  (`MODEL_KIND='LINEAR_WITH_INTERACTION'`) instead of the study's latest.
- `--out-dir <path>` optional. Defaults to this folder's own `output/` subfolder (`16.hypotheses.non.fingo/output/`).
- `--intake-dir <path>` optional override of the default `new_study_intake/<slug>/` location.
- `--dry-run` computes everything (runs, person/term counts) and logs it, writing no file.
- `--sample` renders from embedded, clearly-labeled sample data for card 1 instead of connecting
  to Firebird; card 2 is always "not available" and card 3 is always the same illustrative
  demonstration either way.

## Current status

Implemented and validated end-to-end against this project's own study 1 (423 cadets,
`ID_STUDY=1`): card 1 plotted 422 real complete-case persons from `ADDITIVE_LINEAR`'s own single
real predictor (`Psi`, the psychometric composite) against the real Career Adaptability outcome,
with the real fitted line; card 2 correctly showed "not available" with `LINEAR_WITH_
INTERACTION`'s own real reason (fewer than two qualifying perspectives); card 3 rendered its
fixed, illustrative demonstration.

A real bug was found and fixed during this validation: the Firebird connection was missing
`blobAsText: true`, so `MODEL_SCOPE_NOTE` (a `BLOB` column) came back as a lazy fetch-callback
function rather than its real text, and that function's own source code leaked into the rendered
page's meta line. Fixed by adding `blobAsText: true` to this script's own connection options
(the same option `_shared/account_gate/check_account_registration.js` already uses for its own
BLOB-free but otherwise identical connection) -- confirmed by re-rendering and checking the
meta line shows the real note text, not JavaScript source.

## What this skill will never do

- **Never claims card 3 is fitted to real data, for any study.** "Functions of different
  flexibility" is a general idea, not a study-specific fact -- the dashed border and badge make
  this visible even without reading the subtitle.
- **Never fabricates a point or a line for cards 1-2.** Every mark comes from a real `GDX_HNF_
  RELMODEL_VALUE`/`TERM` row; an unfit `LINEAR_WITH_INTERACTION` run shows its own real
  `MODEL_SCOPE_NOTE`, never an invented curve.
- **Never re-fits a coefficient or recomputes `R^2`.** Those stay
  `F7_RELATIONSHIPS_PERSPECTIVES`'s own job; this skill only reads its already-frozen rows back.
- **Never writes to the database.** This is a pure read-and-render skill, like every other GRAPH
  skill in this folder.

## Files in this skill

- `scripts/chart_renderer.js` -- self-contained SVG renderer (house style shared with this
  folder's other GRAPH skills: validated categorical palette, hover tooltips, table-view
  fallback, light+dark theme)
- `scripts/generate_relationships_perspectives_graph.js` -- resolves the real fitted runs,
  recovers the single-predictor x-axis algebraically (or falls back to fitted-vs-actual), and
  writes the HTML page with its always-illustrative third card (Node.js + `node-firebird`, no
  native client library required)
- `scripts/package.json`
- `.env.example` -- connection variable template (no secrets)
- `SKILL.md` -- this file
