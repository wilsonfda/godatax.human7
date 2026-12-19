---
name: F7_RELATIONSHIPS_PERSPECTIVES
description: Implements this folder's F7 layer on top of F1_GDX_SKILL_MULTIDIMENSIONAL_FEATURE_SPACE's own output -- for a given study, fits real regression relationships between real perspective composite scores (the mean of a perspective's own real z-scores for a person) and a real, explicit outcome. Two of three formulations are really fit: ADDITIVE_LINEAR (y = b0 + b1*Psi + b2*Phi + ... + e) and LINEAR_WITH_INTERACTION (adds a pairwise product term, only when at least two perspectives have enough real person coverage); the third, GENERAL_NONLINEAR (y(t) = f_theta[Psi,Phi,...]), is a permanent, schema-enforced non-computation -- the function family itself is undefined. Writes GDX_HNF_RELMODEL_RUN/Y_FEATURE/TERM/TERM_FEATURE/VALUE (hypotheses_non_fingo_relationships_perspectives_model_firebird25.sql, this folder) via scripts/generate_relationships_perspectives.js --study <slug> --outcome-feature <code,code,...>. Every run's RELATION_KIND is schema-CHECKed to always equal STATISTICAL_ASSOCIATION -- never a cause, never a philosophical interpretation, the same distinction the project's own Knowledge Graph (9.knowledge.graph, already a real, separate deliverable) must itself audit. Use when the user asks to relate two or more perspectives (psychometrics, physiology, ...), fit an additive/interaction regression across perspectives, or compute this layer's own relationships-between-perspectives figures for a study. Does NOT rebuild or duplicate the Knowledge Graph and does NOT fit a general nonlinear function.
---

# F7_RELATIONSHIPS_PERSPECTIVES

Implements this folder's **F7** layer: how real perspectives (Psychometrics, Physiology, ...)
relate to one another, split exactly as the design discussion itself splits it -- the Knowledge
Graph's own role as the integration mechanism (section 11), and three concrete regression
formulations that combine real per-person perspective scores into one real outcome (section
11.1).

## Section 11 -- the Knowledge Graph is already the real "A"

```
G = (V,E) ;  G_i(t) = A(h_i(t), G_i)
```

`9.knowledge.graph` is **already** this project's own real, working implementation of `A` -- a
graph built by live schema introspection, one node label per table and one relationship type per
foreign key (see `GDX_SKILL_GODATAX_HUMAN7_BY_SPU`'s own `SKILL.md`). This skill does not rebuild
or duplicate that graph. Its own, narrower contribution to section 11's point is this: **every**
relationship it fits is permanently tagged `RELATION_KIND = 'STATISTICAL_ASSOCIATION'` -- never a
cause, never a philosophical interpretation -- the exact distinction section 11 itself says a
Knowledge Graph must be able to audit ("associado estatisticamente a" vs. "causa" vs.
"interpretado filosoficamente como").

## Section 11.1 -- three formulas, two of them real

```
y = b0 + b1*Psi + b2*Phi + b3*N + ... + e            ADDITIVE_LINEAR            (really fit)
y = b0 + b1*Psi + b2*Phi + b12*(Psi*Phi) + e          LINEAR_WITH_INTERACTION     (fit iff >= 2
                                                                                  real perspectives
                                                                                  qualify)
y(t) = f_theta[Psi,Phi,N,B,A,C,E,M,t]                 GENERAL_NONLINEAR           (never fit)
```

A perspective's own `Psi`/`Phi` is never automatically one number (the document's own
"notacao de grupos") -- this skill builds it as the **mean of that perspective's own real,
already-frozen z(t) values** for a person, across whichever of the run's candidate features
belong to that perspective (never the outcome's own features). A perspective is only included as
a predictor when **more than** `--min-persons` (default 1, i.e. requires at least 2) real,
complete-case persons have it -- below that bar it is **excluded**, and the exclusion is recorded
in `MODEL_SCOPE_NOTE`, never padded or imputed.

### Why `GENERAL_NONLINEAR` is a permanent refusal, and the interaction model is not

`f_theta` names a **family** of flexible functions (a neural network, a generalized additive
model, ...) -- the document itself says the function still needs to be *defined, estimated and
validated*. Choosing, fitting and validating one is a separate, later decision this skill does not
make on this project's behalf; `GDX_HNF_RELMODEL_RUN` enforces this permanently (`CHECK`:
`MODEL_KIND <> 'GENERAL_NONLINEAR'` or every fit-output column is `NULL`). `LINEAR_WITH_
INTERACTION`'s own absence of a fit, by contrast, is **not** permanent -- it is a real,
per-run consequence of how many perspectives currently have enough real coverage (today: only
Psychometrics does), and a future study, or a future run once more perspectives carry
population-scale real data, could genuinely fit it.

## What it reads -- and deliberately does NOT re-read

```
GDX_HNF_FEATURE_SPACE_RUN / GDX_HNF_FEATURE_VALUE   -> the evaluated F1 run (must be ZSCORE)
GDX_HNF_FEATURE_DICTIONARY / GDX_HNF_PERSPECTIVE    -> which real feature belongs to which perspective
```

Never re-reads `2.relational.model.psychometrics`, `6.cardiac.coherence` or
`7.multidimensional.database` directly -- "reading the relational/BI sources" is satisfied
*transitively*, through an already-run F1 ZSCORE run, the same posture every other skill in this
folder already takes. "Reading the graph source" is satisfied by this skill's own explicit
acknowledgment that `9.knowledge.graph` is already the real integration mechanism -- this skill
never re-implements or re-exports a graph of its own, and never reads `GDX_HNF_CDI_*`,
`GDX_HNF_REFPROF_*`, `GDX_HNF_VISDEPTH_*`/`GDX_HNF_DEPTHCURVE_*` or `GDX_HNF_TRAJECTORY_*` from
this same folder's other layers.

## Database structure

`hypotheses_non_fingo_relationships_perspectives_model_firebird25.sql` (this folder) creates:

| Table | Grain | Purpose |
|---|---|---|
| `GDX_HNF_RELMODEL_RUN` | 1 row per (study, outcome, model kind) | Which model kind, how many predictors/interactions, the real fit (or permanent/conditional non-fit), and the permanent `STATISTICAL_ASSOCIATION` tag |
| `GDX_HNF_RELMODEL_Y_FEATURE` | 1 row per (run, outcome feature) | Which real features composed the outcome `y` |
| `GDX_HNF_RELMODEL_TERM` | 1 row per (run, fitted term) | Each real, fitted coefficient, and which perspective(s) it came from |
| `GDX_HNF_RELMODEL_TERM_FEATURE` | 1 row per (term, perspective slot, feature) | Which real features composed each term's own perspective composite(s) |
| `GDX_HNF_RELMODEL_VALUE` | 1 row per (run, complete-case person) | That person's own real outcome, fitted value and residual -- only for a run that was actually fit |

Apply this DDL once (after this folder's F1 DDL and at least one `GDX_HNF_FEATURE_SPACE_RUN` with
`NORMALIZATION_METHOD='ZSCORE'` already produced for the study) before this skill's first run.

## Running it

Before doing any real work, this skill checks that the logged-in Claude account's email is
registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and
`GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) -- not registered tells you to register at the GoDataX.Com
portal, and `godatax.com` unreachable stops with a no-connection error.

```bash
cd 16.hypotheses.non.fingo/.claude/skills/F7_RELATIONSHIPS_PERSPECTIVES/scripts
npm install                                                           # once, installs node-firebird
node generate_relationships_perspectives.js --sample                 # sanity check: worked numeric example, no DB, writes nothing
# copy ../.env.example to ../.env and fill in GDX_HUMAN_FB_PASSWORD, or export the vars directly

node generate_relationships_perspectives.js --study <slug> --outcome-feature "CODE1,CODE2" --dry-run
node generate_relationships_perspectives.js --study <slug> --outcome-feature "CODE1,CODE2"
```

Options:

- `--study <slug>` required outside `--sample` -- the same slug F1/F4/F6/F7 use.
- `--outcome-feature <codes>` required outside `--sample`. Comma-separated, exact
  `GDX_HNF_FEATURE_DICTIONARY.FEATURE_CODE` values composing the real outcome `y` -- never
  defaulted.
- `--run-id <id>` optional. A specific `GDX_HNF_FEATURE_SPACE_RUN.ID_RUN` (must be `ZSCORE`)
  instead of the study's latest.
- `--feature <text>` optional. Narrows the predictor candidate pool (same convention as this
  folder's other skills); the outcome's own features are always excluded regardless.
- `--min-persons <n>` optional, default `1`. A perspective qualifies as a predictor only when
  **more** than this many real, complete-case persons have it.
- `--intake-dir <path>` optional override of the default `new_study_intake/<slug>/` location.
- `--dry-run` computes all three model variants and logs them, writing no row.
- `--sample` runs the worked numeric example below on small, explicitly-labeled synthetic data --
  never connects to Firebird, never writes anything.

## Current status

**Implemented and validated end-to-end** against this project's own study 1 (423 cadets,
`ID_STUDY=1`), outcome `--outcome-feature "PSY.VAR.7,PSY.VAR.8,PSY.VAR.9,PSY.VAR.10"` (the study's
own Career Adaptability sub-scales -- Concern/Control/Curiosity/Confidence -- matching this
study's own title): `ADDITIVE_LINEAR` fit over 422 real complete-case persons (`Psi`'s own
18-feature composite, `R^2 ~= 0.236`); `LINEAR_WITH_INTERACTION` correctly not fit (`Phi`,
physiology, has only 1 real person -- below `--min-persons`); `GENERAL_NONLINEAR` correctly never
fit (permanent refusal).

## What this skill will never do

- **Never fits `GENERAL_NONLINEAR`.** `MODEL_KIND <> 'GENERAL_NONLINEAR'` or every fit-output
  column is `CHECK`-enforced `NULL`; this is a permanent, schema-level refusal, not a per-run
  choice.
- **Never rebuilds or duplicates the Knowledge Graph.** `9.knowledge.graph` is already this
  project's own real integration mechanism.
- **Never defaults the outcome.** `--outcome-feature` is always required and explicit.
- **Never pads or imputes a perspective's missing coverage.** A perspective below
  `--min-persons` is excluded and the exclusion is recorded, never silently worked around.
- **Never labels a fitted relationship anything but `STATISTICAL_ASSOCIATION`.** `RELATION_KIND`
  is `CHECK`-enforced to always equal that value.
- **Never updates an existing `GDX_HNF_RELMODEL_RUN` in place.** A new fit is always a new row,
  exactly like every other `*_RUN` table in this folder.
- **Never treats a fitted coefficient, an R², or a model comparison as evidence of a cause or a
  validated correspondence to a chakra, a Thomistic Way or a septenary level.**

## Files in this skill

- `../../hypotheses_non_fingo_relationships_perspectives_model_firebird25.sql` -- DDL for the five
  `GDX_HNF_RELMODEL_*` tables this skill writes (must already be applied, together with this
  folder's F1 DDL, before this skill's first run)
- `scripts/generate_relationships_perspectives.js` -- resolves the outcome/predictors, builds
  real per-perspective composites, fits the two real model variants via ordinary least squares
  (a small, self-contained Gauss-Jordan solver, no external numeric library), and writes the
  `GDX_HNF_RELMODEL_*` rows (Node.js + `node-firebird`, no native client library required)
- `scripts/package.json`
- `.env.example` -- connection variable template (no secrets)
- `SKILL.md` -- this file
