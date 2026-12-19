---
name: GDX_SKILL_GODATAX_HUMAN7_LINK_PRED
description: Runs Model 1 (link prediction) from 10.gdx.machine.learning/Septenary_Link_Prediction_and_Community_Detection.md against the GDX_HUMAN knowledge graph in Neo4j -- FastRP node embeddings + two independently-trained classifiers suggest, for every GDX_PSY_VARIABLE with no existing mapping, a ranked top-3 list of candidate GDX_PSY_SEPTENARY_LEVEL targets AND (2026-10-15) a ranked top-3 list of candidate GDX_VT_VIRTUE (Virtology) targets. Writes a timestamped Markdown report to 10.gdx.machine.learning/ AND (2026-12-17) the same results as rows in GDX_ML_LINK_PRED_RUN/TARGET/SUGGESTION on the local Firebird database (never the shared web one). Use when the user asks which level or which virtue an unmapped psychometric variable most likely belongs to, or to refresh those suggestions after the graph changes.
---

# GDX_SKILL_GODATAX_HUMAN7_LINK_PRED

Runs **Model 1** exactly as scoped in
`10.gdx.machine.learning/Septenary_Link_Prediction_and_Community_Detection.md` and
`Data_Science_Workflow_Canvas.md`: for every `GDX_PSY_VARIABLE` node with no existing
`MAPS_TO_LEVEL` edge, rank the 7 `GDX_PSY_SEPTENARY_LEVEL` nodes by predicted probability of
being the right one, using FastRP graph embeddings as features. Output is a ranked
**triage aid for human review** — see "What this will never do" below.

**2026-10-15 extension — virtue prediction.** The same model now also ranks, for every
`GDX_PSY_VARIABLE` node with no existing `MAPS_TO_VIRTUE` edge, the 33 `GDX_VT_VIRTUE`
(Virtology) nodes by predicted probability. Same embedding space (one graph projection
covers both targets now), same Track A/Track B design, but a **separate classifier** per
target — level and virtue are different link-prediction tasks with their own positive/negative
sets, not one combined task. Kept inside this one skill rather than split into a "Model 2",
since the only things that actually differ between the two targets are the target node label
and the materialized relationship name; everything else (embeddings, Track B's design, Track
A's AUCPR-only role, the `--dry-run` write gate) is identical code, now parameterized once.

## Reads the graph from Neo4j; writes its own results to local Firebird

The model itself runs against the Neo4j graph `GDX_SKILL_GODATAX_HUMAN7_BY_SPU`
(`9.knowledge.graph`) already populated. If the graph hasn't been populated for the study
you're targeting yet, this skill's own `GDX_PSY_STUDY` check fails with a clear message telling
you to run `GDX_SKILL_GODATAX_HUMAN7_BY_SPU --study <slug>` first.

**2026-12-17 extension:** every real (non-`--dry-run`) run now ALSO inserts the same numbers as
structured rows into `GDX_ML_LINK_PRED_RUN` / `GDX_ML_LINK_PRED_TARGET` /
`GDX_ML_LINK_PRED_SUGGESTION` on the **local** `GODATAX7HPH.GDB` (`GDX_HUMAN_FB_*` env vars,
same convention as every other Firebird-writing `GDX_HUMAN` skill) -- see
`10.gdx.machine.learning/artifacts/ml_results_model_firebird25.sql`. The `.md` report stays the
primary artifact; these rows make the same results queryable against the rest of the relational
model. The three tables must already exist -- run
`node 10.gdx.machine.learning/artifacts/apply_ml_results_ddl.js --target=local` once first; this
skill never creates its own schema, and a run proceeds with a loud warning (report still
written) rather than failing outright if that Firebird write errors. This is a **local-only**
write -- pushing `GDX_ML_*` to the shared web database is `GDX_SKILL_UPDATE_WEB`'s job (it
discovers every local table automatically, no extra configuration needed there). `--dry-run`
skips this write exactly like it skips the two graph writes and the `.md` file.

## Scoped to one study — but only as an identity check

Every run requires `--study <slug>` (same slug/intake.json resolution as the other
`--study`-scoped `GDX_HUMAN` skills), and the run confirms a `GDX_PSY_STUDY` node for that
study exists in the graph before doing anything else. **This does not filter the model's own
subgraph** — `GDX_PSY_VARIABLE`, `GDX_PSY_CONSTRUCT`, `GDX_PSY_INSTRUMENT`,
`GDX_PSY_SEPTENARY_LEVEL`, `GDX_PSY_CHAKRA`, `GDX_TA_WAY`, `GDX_VT_VIRTUE` and their mapping
edges are shared catalog data across every study (see `GDX_SKILL_GODATAX_HUMAN7_BY_SPU/SKILL.md`'s
scoped-vs-global table), so `--study` here is an identity/sanity check and a label on the
report, not a data filter. (Virtue suggestions specifically also require
`GDX_SKILL_GODATAX_HUMAN7_BY_SPU` to have exported `GDX_VT_VIRTUE`/`GDX_VT_VARIABLE_VIRTUE_MAP`
at least once — true for any export run from 2026-10-15 onward.)

## Method

1. **Materialize two relationships** — `(:GDX_PSY_VARIABLE)-[:MAPS_TO_LEVEL]->(:GDX_PSY_SEPTENARY_LEVEL)`,
   `MERGE`d from `GDX_PSY_SEPT_LEVEL_PSY_MAP`, and (2026-10-15)
   `(:GDX_PSY_VARIABLE)-[:MAPS_TO_VIRTUE]->(:GDX_VT_VIRTUE)`, `MERGE`d from
   `GDX_VT_VARIABLE_VIRTUE_MAP` — both idempotent, both owned by this skill
   (`GDX_SKILL_GODATAX_HUMAN7_BY_SPU` creates neither).
2. **Project ONE graph** (`gds.graph.project`, Aura Graph Analytics) over the catalog subgraph
   plus both `MAPS_TO_LEVEL` and `MAPS_TO_VIRTUE`, undirected — shared across both targets, so
   the virtue nodes' graph position (e.g. which variables already point at them) also informs
   the level embeddings and vice versa.
3. **FastRP embeddings** (`gds.fastRP.mutate`, 32 dimensions) for every node, level and virtue
   nodes included.
4. **Two tracks, run once per target (level, then virtue)** — see "Why a custom classifier"
   below for why both tracks exist:
   - **Track A** (metric only): the real `gds.beta.pipeline.linkPrediction` pipeline —
     FastRP + a cross-validated logistic regression — trained once per target
     (`targetRelationshipType: 'MAPS_TO_LEVEL'`, then again with `'MAPS_TO_VIRTUE'`, each its
     own `modelName` so they don't collide), reported as two independent AUCPR figures.
   - **Track B** (the actual ranking): embeddings pulled back via
     `gds.graph.nodeProperty.stream`, Hadamard-product features, a small logistic regression
     trained **in this script** (`scoreCandidates()`, shared by both targets) on that target's
     own positive edges plus an equal number of deterministically-sampled non-edges (different
     random seed per target, so the two negative samples don't overlap). A target with **zero**
     positive edges yet (virtue, on this skill's very first run before `MAPS_TO_VIRTUE` has ever
     been materialized) trains nothing and the report says so explicitly, rather than crashing
     or showing a meaningless untrained score.
5. **Report** — ranked top-N (default 3) candidate levels **and** candidate virtues per
   unmapped variable, with probabilities, both AUCPR figures, and the small-N caveat for each.

### Why a custom classifier (Track B) instead of trusting the pipeline's own predict step

This was not a design preference — it is a workaround for a real, reproducible bug found
while building this skill: `gds.beta.pipeline.linkPrediction.predict.stream` and
`.predict.mutate` + `gds.graph.relationship.write` **mis-resolve relationship endpoints** on
a graph projection with more than one node label. Verified symptoms:

- `predict.stream` returns `node1`/`node2` as `0` for every single row (a real Neo4j-driver
  Integer, always zero, regardless of which candidate pair was actually scored).
- `predict.mutate` reports the **exactly correct candidate count** (136 for this graph — the
  true number of non-existing `(GDX_PSY_VARIABLE, GDX_PSY_SEPTENARY_LEVEL)` pairs), proving
  the *scoring* is scoped correctly internally — but `gds.graph.relationship.write`
  (the only way to get `.mutate`'s results back into Neo4j as real relationships) then
  persists all of them onto arbitrary same-label node pairs instead (observed:
  `GDX_PSY_CHAKRA -> GDX_PSY_CHAKRA`, never touching the intended variable/level nodes).

`gds.graph.nodeProperty.stream` (a single-node property read, no relationship-endpoint
mapping involved) does **not** exhibit this bug — ids resolve correctly every time it was
tested — which is why Track B pulls embeddings that way and scores them itself rather than
trusting `predict.*`. Track A is kept anyway because its AUCPR metric (a genuine
cross-validated number from a completely different, GDS-native code path) is a real,
independent quality signal for the report even though its raw predictions can't be trusted.
If a future Aura Graph Analytics release fixes this, Track B could be retired in favor of
`predict.stream` directly — leave this note until that's verified.

## What this will never do

- **Never auto-writes to `GDX_PSY_SEPT_LEVEL_PSY_MAP` or `GDX_VT_VARIABLE_VIRTUE_MAP`.** The
  output is a ranked suggestion list for a human to review — same discipline as
  `GDX_SKILL_LOAD_SEPT_MAPS_DB`'s own `knowledge.js`: accepting a level suggestion still means
  writing it by hand (or via `GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS`), and accepting a virtue
  suggestion means writing it via `GDX_SKILL_ASSOCIATES_VIRTUE_TO_CONSTRUCTOR` — each with its
  own justification.
- **`--dry-run` performs no graph write at all, for either target.** The two real writes this
  script makes — `MERGE`-materializing `MAPS_TO_LEVEL` (from `GDX_PSY_SEPT_LEVEL_PSY_MAP`) and
  `MAPS_TO_VIRTUE` (from `GDX_VT_VARIABLE_VIRTUE_MAP`) — are both skipped under `--dry-run`;
  each falls back to a read-only count of whatever a previous real run already materialized
  (2026-10-15 fix: the `MAPS_TO_LEVEL` `MERGE` used to run unconditionally even under
  `--dry-run`, the one gap in an otherwise consistent dry-run contract across this project's
  write-skills; `MAPS_TO_VIRTUE` was built with the gate from day one).
- **Never crashes, and never shows a meaningless score, when a target has zero positive
  examples.** True for virtue the very first time this skill runs after
  `GDX_VT_VARIABLE_VIRTUE_MAP` first gets rows — the report says training was skipped for that
  target instead of guessing.
- **Never claims a confident classification.** The report states the exact positive-example
  count every run for both targets (18 `MAPS_TO_LEVEL` / 17 `MAPS_TO_VIRTUE` as of 2026-10-15)
  and repeats the design doc's small-N caveat for each: several levels/virtues have only 1-3
  (or 0) supporting examples, so every score is a triage rank, not a confident label.
- **Never pushes to the shared web database.** The Firebird write above is local-only;
  `GDX_SKILL_UPDATE_WEB` is the one skill that pushes local tables to `firebird.godatax.com`.
- **Never fabricates an ID_VARIABLE/ID_SEPTENARY_LEVEL/ID_VIRTUE FK on the Firebird rows.** A
  variable/level/virtue name that doesn't resolve against the local catalog is stored with that
  FK column NULL and the raw label text kept in the matching `*_LABEL`/`CANDIDATE_LABEL` column
  instead -- same discipline as `GDX_PSY_SEPT_LEVEL_PSY_MAP` and every other mapping table.

Before doing any real work, this skill checks that the logged-in Claude account's email is registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and `GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) — not registered tells you to register at the GoDataX.Com portal, and `godatax.com` unreachable stops with a no-connection error.

## Running it

```
cd 10.gdx.machine.learning/.claude/skills/GDX_SKILL_GODATAX_HUMAN7_LINK_PRED/scripts
npm install                          # once, installs neo4j-driver
# copy ../.env.example to ../.env and fill in the NEO4J_* values, or export the vars directly
node link_prediction.js --study <slug> --dry-run     # print the report, write no file
node link_prediction.js --study <slug>                # real run, writes the report
node link_prediction.js --study <slug> --top 5        # top 5 candidates per variable, per target (level AND virtue), instead of 3
```

Output: `10.gdx.machine.learning/output/Link_Prediction_<study-slug>_<YYYYMMDD_HHMMSS>.md` (one file
per run, old runs never overwritten) — now with a "Ranked level suggestions" section and a
"Ranked virtue suggestions" section.

## Files in this skill

- `scripts/link_prediction.js` — projects the graph (now including `GDX_VT_VIRTUE`), computes
  embeddings, runs both tracks for both targets (level and virtue), writes the report, and
  (2026-12-17) inserts the same results into local Firebird (`neo4j-driver` + `node-firebird`)
- `scripts/package.json`
- `.env.example` — `NEO4J_*` (the graph) and `GDX_HUMAN_FB_*` (the local Firebird write)
  connection variable template (no secrets)
