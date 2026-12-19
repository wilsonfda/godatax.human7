---
name: FINAL_DASHBOARD
description: Given a study slug, reads every real run this folder's own F1-F7 skills already wrote (GDX_HNF_FEATURE_SPACE_RUN, GDX_HNF_LATENT_RUN, GDX_HNF_DISTANCE_RUN, GDX_HNF_CDI_RUN/VALUE, GDX_HNF_VISDEPTH_RUN, GDX_HNF_TRAJECTORY_RUN/STEP, GDX_HNF_RELMODEL_RUN) and renders a single consolidated HTML panel: one stat card per layer (F1 Normalization, F2 Latent Representations, F3 Distance/Similarity, F4 Curvature Depth Index, F5 Geometric Curvature, F6 Temporal Dynamics, F7 Relationships Between Perspectives), a real perspectives strip (which data sources this study actually has), a real pipeline-status strip (which layers already have a run for this study), and a footer with the consolidated pipeline equation and symbol legend. Virtology (F8 in the wider framework) is intentionally out of scope. Use when the user asks for a final/consolidated/overview dashboard or panel of this folder's whole F1-F7 mathematical framework for a study. Never recomputes anything -- every number comes from each layer's own already-written tables; a layer with no real run yet shows an explicit "not available" card instead of a fabricated number.
---

# FINAL_DASHBOARD

Renders one consolidated panel over this folder's own F1-F7 layers, in the spirit of this
project's own "visual map of the functions, their layering and applications" summary figure --
but built from this study's own REAL data instead of a conceptual illustration. Virtology sits
one layer further out in the wider framework and is intentionally excluded from this panel (it is
not implemented in this folder).

## Why this reads seven already-run skills instead of computing anything

Every card is a real, already-frozen result some other skill in this folder wrote:

```
F1  GDX_HNF_FEATURE_SPACE_RUN / FEATURE_RUN_MEMBER      <- F1_GDX_SKILL_MULTIDIMENSIONAL_FEATURE_SPACE
F2  GDX_HNF_LATENT_RUN                                   <- F2_GDX_SKILL_LATENT_REPRESENTATIONS
F3  GDX_HNF_DISTANCE_RUN / DISTANCE_VALUE                 <- F3_GDX_SKILL_DISTANCE_SIMILARITY_PROFILES
F4  GDX_HNF_CDI_RUN / CDI_VALUE                           <- F4_CURV_DEPTH_KPI_ORIG_CHARACTERISTICS
F5  GDX_HNF_VISDEPTH_RUN                                  <- F5_GEOMETRIC_CURVATURE
F6  GDX_HNF_TRAJECTORY_RUN / TRAJECTORY_STEP               <- F6_TEMPORAL_DYNAMICS_PERSON_EVOLUTION
F7  GDX_HNF_RELMODEL_RUN (MODEL_KIND='ADDITIVE_LINEAR')   <- F7_RELATIONSHIPS_PERSPECTIVES
```

This skill only reads each layer's own latest run for the study (or an explicit absence) --
never re-normalizes a feature, re-fits a latent model, recomputes a distance, a CDI, a
visual-depth transform, a trajectory step, or a regression coefficient. Same posture every
GRAPH skill in this folder already takes toward its own upstream `*_RUN` table.

## What it reads -- and deliberately does NOT re-read

```
GDX_PSY_STUDY                                    -> resolves the study slug to ID_STUDY
GDX_HNF_PERSPECTIVE                               -> the perspectives catalog (for the strip)
GDX_HNF_FEATURE_SPACE_RUN / FEATURE_RUN_MEMBER /
  FEATURE_DICTIONARY                               -> F1's latest run + which perspectives it covers
GDX_HNF_LATENT_RUN                                -> F2's latest run
GDX_HNF_DISTANCE_RUN / DISTANCE_VALUE              -> F3's latest run + a real mean/min/max distance
GDX_HNF_CDI_RUN / CDI_VALUE                        -> F4's latest run + a real mean/min/max CDI
GDX_HNF_VISDEPTH_RUN                              -> F5's latest run (never GDX_HNF_DEPTHCURVE_RUN --
                                                      the gain-based linear rescale is this layer's
                                                      one persisted, non-illustrative transform)
GDX_HNF_TRAJECTORY_RUN / TRAJECTORY_STEP           -> F6's latest run + a real mean velocity
GDX_HNF_RELMODEL_RUN                              -> F7's latest fitted ADDITIVE_LINEAR run, plus
                                                      whether LINEAR_WITH_INTERACTION was also fit
```

Never reads `GDX_HNF_FEATURE_VALUE`, `GDX_HNF_LATENT_VALUE`, `GDX_HNF_CDI_VALUE_DETAIL`,
`GDX_HNF_REFPROF_*`, `GDX_HNF_DEPTHCURVE_*`, `GDX_HNF_RELMODEL_TERM/VALUE`, or any other
upstream/detail table directly, and never re-reads `2.relational.model.psychometrics`,
`6.cardiac.coherence`, `7.multidimensional.database` or `9.knowledge.graph` -- "reading the
relational/BI/graph sources" is satisfied *transitively*, through seven already-run upstream
skills, the same posture every GRAPH skill in this folder already takes one layer down.

## Running it

Before doing any real work, this skill checks that the logged-in Claude account's email is
registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and
`GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) -- not registered tells you to register at the GoDataX.Com
portal, and `godatax.com` unreachable stops with a no-connection error.

```bash
cd 16.hypotheses.non.fingo/.claude/skills/FINAL_DASHBOARD/scripts
npm install                                                # once, installs node-firebird
node generate_final_dashboard.js --sample                 # sanity check: embedded sample data, no DB, writes nothing
# copy ../.env.example to ../.env and fill in GDX_HUMAN_FB_PASSWORD, or export the vars directly

node generate_final_dashboard.js --study 1 --dry-run       # real run: logs every layer's own latest run (or its absence), writes no file
node generate_final_dashboard.js --study 1                 # real run: writes the HTML page
```

Options:

- `--study <slug>` required outside `--sample` -- the same slug every other skill in this folder
  uses.
- `--out-dir <path>` optional. Defaults to this folder's own `output/` subfolder
  (`16.hypotheses.non.fingo/output/`).
- `--intake-dir <path>` optional override of the default `new_study_intake/<slug>/` location.
- `--dry-run` resolves and logs every layer's own latest run (or its absence), writing no file.
- `--sample` renders from embedded, clearly-labeled illustrative numbers for all seven cards
  instead of connecting to Firebird -- lets the rendering logic be checked with no live database.

## Current status

Implemented; first real validation target is this project's own study 1 (423 cadets,
`ID_STUDY=1`), against whichever of F1-F7 already have a real run recorded for it -- any layer
without one yet renders its own explicit "not available" card naming the skill to run first,
never a fabricated number.

## What this skill will never do

- **Never recomputes anything.** Every statistic on every card is read back from that layer's
  own already-written `GDX_HNF_*` run (and, for F3/F4/F6, a real aggregate over that run's own
  already-written value/step rows) -- never a re-derivation.
- **Never fabricates a card.** A layer with no real run yet for the study shows an explicit
  "not available" note naming the upstream skill to run first.
- **Never computes or displays a true Riemannian scalar curvature.** F5's card states this
  permanent non-computation explicitly, reusing that run's own real `SCALAR_CURVATURE_SCOPE_NOTE`.
- **Never attributes an observed F6 change to a cause.** The card always shows that run's own
  real `CAUSAL_CAVEAT_NOTE`.
- **Never claims an F7 relationship is anything but a statistical association.**
- **Never writes to the database.** This is a pure read-and-render skill, like every other GRAPH
  skill in this folder.
- **Never includes Virtology (F8).** Out of scope for this panel.

## Files in this skill

- `scripts/panel_renderer.js` -- self-contained HTML/CSS renderer (house style shared with this
  folder's other GRAPH skills: validated categorical palette, light+dark theme) plus the
  stat-card/perspectives-strip/pipeline-strip layout specific to this panel
- `scripts/generate_final_dashboard.js` -- resolves each layer's own latest real run for the
  study and writes the consolidated HTML page (Node.js + `node-firebird`, no native client
  library required)
- `scripts/package.json`
- `.env.example` -- connection variable template (no secrets)
- `SKILL.md` -- this file
