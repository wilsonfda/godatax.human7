---
name: GDX_SKILL_GODATAX_HUMAN7_COMMUNITY_DETECT
description: Runs Model 2 (community detection) from 10.gdx.machine.learning/Septenary_Link_Prediction_and_Community_Detection.md against the GDX_HUMAN knowledge graph in Neo4j -- unsupervised Louvain clustering (cross-checked with Label Propagation) over the catalog subgraph, compared against the existing septenary-level/chakra labels to see which structural clusters match, span, or fall outside the philosophical mapping. Writes a timestamped Markdown report to 10.gdx.machine.learning/ AND (2026-12-17) the same results as rows in GDX_ML_COMMUNITY_RUN/COMMUNITY/MEMBER on the local Firebird database (never the shared web one). Use when the user asks whether the graph's own structure supports the septenary/chakra mapping, or wants a fresh read after the graph changes.
---

# GDX_SKILL_GODATAX_HUMAN7_COMMUNITY_DETECT

Runs **Model 2** exactly as scoped in
`10.gdx.machine.learning/Septenary_Link_Prediction_and_Community_Detection.md` and
`Data_Science_Workflow_Canvas.md`: unsupervised community detection over the same catalog
subgraph Model 1 uses, with **no labels used as input** — then reads the resulting clusters
against the existing septenary-level/chakra labels to see whether the philosophical framework's
groupings agree with the graph's own connectivity, or diverge from it in a way worth a second
look.

## Reads the graph from Neo4j; writes its own results to local Firebird

The model itself connects only to the Neo4j graph `GDX_SKILL_GODATAX_HUMAN7_BY_SPU` already
populated.

**2026-12-17 extension:** every real (non-`--dry-run`) run now ALSO inserts the same numbers as
structured rows into `GDX_ML_COMMUNITY_RUN` / `GDX_ML_COMMUNITY` / `GDX_ML_COMMUNITY_MEMBER` on
the **local** `GODATAX7HPH.GDB` (`GDX_HUMAN_FB_*` env vars, same convention as every other
Firebird-writing `GDX_HUMAN` skill) -- see
`10.gdx.machine.learning/artifacts/ml_results_model_firebird25.sql`. The `.md` report stays the
primary artifact. The three tables must already exist -- run
`node 10.gdx.machine.learning/artifacts/apply_ml_results_ddl.js --target=local` once first; this
skill never creates its own schema, and a run proceeds with a loud warning (report still
written) rather than failing outright if that Firebird write errors. This is a **local-only**
write -- pushing `GDX_ML_*` to the shared web database is `GDX_SKILL_UPDATE_WEB`'s job (it
discovers every local table automatically). `--dry-run` skips this write exactly like it skips
the `.md` file.

## Scoped to one study — but only as an identity check

Same treatment as `GDX_SKILL_GODATAX_HUMAN7_LINK_PRED`: `--study <slug>` is required, resolves
via `new_study_intake/<slug>/intake.json`, and the run confirms a `GDX_PSY_STUDY` node for that
study exists in the graph before proceeding. The model's own subgraph (variables, constructs,
instruments, levels, chakras, Five Ways, and their real mapping edges) is shared catalog data
across every study, so `--study` does not filter it — it is the run's identity check and a
label on the report.

## Method

1. **Project the graph** (`gds.graph.project`, Aura Graph Analytics) over the catalog subgraph
   — variables, constructs, instruments, septenary levels, chakras, Five Ways, and their real
   `GDX_PSY_SEPT_LEVEL_PSY_MAP`/`GDX_TA_WAY_SEPT_MAP` mapping edges, undirected. **Deliberately
   no synthetic shortcut edge** (unlike `GDX_SKILL_GODATAX_HUMAN7_LINK_PRED`'s materialized
   `MAPS_TO_LEVEL`) — handing the algorithm a label-derived edge would defeat the point of
   asking whether the *unlabeled* structure agrees with the labels.
2. **Louvain** (`gds.louvain.stream`) — modularity-based, unsupervised, no training data.
3. **Label Propagation** (`gds.labelPropagation.stream`) — run independently as a
   cross-check; for each Louvain community, the fraction of its members that also share one
   common Label Propagation community is reported as an agreement score.
4. **Read against the labels** — for each non-trivial Louvain community (size > 1;
   singletons carry no clustering signal and are omitted), which `GDX_PSY_SEPTENARY_LEVEL`
   and `GDX_PSY_CHAKRA` nodes appear in it: exactly one (**match** — structural evidence for
   that part of the mapping), several (**spans levels** — worth investigating whether those
   levels are more related than the model treats them as being, or the instrument/construct
   entangles them structurally), or none (an instrument/construct never mapped, grouped by
   its own structure alone).

Both `.stream()` calls here return real, directly-resolvable node ids (verified during
development) — unlike the link-prediction pipeline's `predict.*` procedures, this model hit no
platform bug worth working around; see `GDX_SKILL_GODATAX_HUMAN7_LINK_PRED/SKILL.md` if
curious why that skill's method section reads very differently.

## What this will never do

- **Never treats a mismatch as a refutation.** Per the design doc's own caveat: a community
  spanning two levels is a prompt to investigate the actual construct definitions, not proof
  the septenary framework is wrong. The report states this every run.
- **Never writes anything back to the graph**, nor to `GDX_PSY_SEPT_LEVEL_PSY_MAP` or any other
  source table -- fully read-only on the Neo4j/Firebird catalog side.
- **Never pushes to the shared web database.** The local Firebird write above is local-only;
  `GDX_SKILL_UPDATE_WEB` is the one skill that pushes local tables to `firebird.godatax.com`.
- **Never fabricates an ID_SEPTENARY_LEVEL/ID_INSTRUMENT/ID_VARIABLE FK on the Firebird rows.**
  A level/instrument/variable name that doesn't resolve against the local catalog is stored
  with that FK column NULL and the raw label text kept in `MATCHED_LEVEL_LABELS`/
  `MEMBER_LABEL` instead.

Before doing any real work, this skill checks that the logged-in Claude account's email is registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and `GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) — not registered tells you to register at the GoDataX.Com portal, and `godatax.com` unreachable stops with a no-connection error.

## Running it

```
cd 10.gdx.machine.learning/.claude/skills/GDX_SKILL_GODATAX_HUMAN7_COMMUNITY_DETECT/scripts
npm install                          # once, installs neo4j-driver
# copy ../.env.example to ../.env and fill in the NEO4J_* values, or export the vars directly
node community_detect.js --study <slug> --dry-run     # print the report, write no file
node community_detect.js --study <slug>                # real run, writes the report
```

Output: `10.gdx.machine.learning/output/Community_Detection_<study-slug>_<YYYYMMDD_HHMMSS>.md` (one
file per run, old runs never overwritten).

## Files in this skill

- `scripts/community_detect.js` — projects the graph, runs Louvain + Label Propagation, reads
  the result against the septenary/chakra labels, writes the report, and (2026-12-17) inserts
  the same results into local Firebird (`neo4j-driver` + `node-firebird`)
- `scripts/package.json`
- `.env.example` — `NEO4J_*` (the graph) and `GDX_HUMAN_FB_*` (the local Firebird write)
  connection variable template (no secrets)
