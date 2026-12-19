---
name: GDX_SKILL_IDENTIFY_VIRTUES
description: Identifies the 3 strongest psychometric indicators of ONE study (via --study <slug>) in GDX_HUMAN (7.multidimensional.database) -- polarity-aware, so a NEGATIVE-polarity variable's LOW score (not its high one) counts as the strength -- and points, from the 33 Virtology virtues (12.gdx.virtology/Virtology_Knowledge_Base.md), which ones are potentially already present as strengths in that population. Prints the result to the screen only -- writes no file. Use when the user asks which virtues a specific GDX_HUMAN study's participants already show potential for, based on their strongest psychometric scores.
---

# GDX_SKILL_IDENTIFY_VIRTUES

The mirror image of [`GDX_SKILL_LINK_SUGGESTIONS`](../GDX_SKILL_LINK_SUGGESTIONS/SKILL.md):
instead of ranking the **neediest** (usually lowest-scoring) psychometric
indicators of a study to suggest a virtue as a *treatment target* for a
deficit, this skill ranks the **3 strongest** (usually highest-scoring)
indicators and points to the virtue each one corresponds to as a
**potential strength already present** in that study's population. Same
33-virtue catalog, same variable → virtue judgment call, opposite direction,
opposite output: a report suggests a treatment target that gets written to
a file; this skill's whole deliverable is what it prints to the screen.

**Polarity-aware since 2026-10-18.** "Strongest" is not always "highest raw
score": most variables are `POSITIVE` polarity (a high score is the
strength), but a `NEGATIVE`-polarity one (e.g. Negative Emotions) has it
backwards -- a *low* score is the strength. Which is which is recorded per
variable in `GDX_VT_VARIABLE_VIRTUE_MAP.SCALE_POLARITY`
(`12.gdx.virtology/variable_virtue_map_polarity_firebird25.sql`), set by
`GDX_SKILL_ASSOCIATES_VIRTUE_TO_CONSTRUCTOR` when the correspondence is
first recorded -- never guessed by this skill. A variable with no
correspondence recorded yet has no polarity recorded either and defaults to
`POSITIVE`. The console report's Polaridade column shows which reading
applied to each row.

## Scoped to one study

Every run requires `--study <slug>` — the same slug `GDX_SKILL_NEW_STUDY` /
`GDX_SKILL_MAKE_DASHBOARS_DW` / `GDX_SKILL_LOAD_NEW_STUDY_DW` /
`GDX_SKILL_LINK_SUGGESTIONS` use for `new_study_intake/<slug>/intake.json`.
The slug resolves to the study's title (from its `intake.json`), the title
resolves to `GDX_PSY_STUDY.ID_STUDY`, and the ranking query joins
`DW_DIM_PERSON` on `ID_STUDY = ?` so the "highest scores" are always this
one study's own participants — never blended with another study's people.
Running the skill again for a different study produces a completely
separate console read; it never mixes two studies' scores into one ranking.

## What it reads

`7.multidimensional.database`'s `DW_FACT_PSY_VARIABLE_RESULT` joined to
`DW_DIM_VARIABLE`, `DW_DIM_SEPTENARY_LEVEL`, and `DW_DIM_PERSON` (for the
`ID_STUDY` filter) — the exact same source `GDX_SKILL_LINK_SUGGESTIONS`
reads. Ranking is polarity-aware (see above), not a plain `DESC` sort. The
virtue itself comes from `GDX_VT_VARIABLE_VIRTUE_MAP` joined to
`GDX_VT_VIRTUE` (`12.gdx.virtology/virtology_model_firebird25.sql`), keyed
by `SAV_COLUMN` and reading its `JUSTIFICATION_STRENGTH` and
`SCALE_POLARITY` columns (the latter added by
`variable_virtue_map_polarity_firebird25.sql`) — the same table
`GDX_SKILL_LINK_SUGGESTIONS` reads, just a different justification column.
This skill is **read-only**: it never writes to Firebird or Neo4j, and
(unlike `GDX_SKILL_LINK_SUGGESTIONS`) it never writes a Markdown report
either — its output lives only in the terminal.

**2026-10-15:** this used to read a hand-written `scripts/virtue_knowledge.js`
file instead of the database (see "Keeping this in sync" below for why that
file still exists).

## What it will never do

- **Never guesses a virtue.** Which of the 33 virtues corresponds to a given
  psychometric variable is the same fixed interpretive judgment call as
  `GDX_SKILL_LINK_SUGGESTIONS` reads, recorded in `GDX_VT_VARIABLE_VIRTUE_MAP`
  (Firebird), keyed by `SAV_COLUMN`. A variable with no row there is
  reported as **"sem virtude identificada (revisar)"**, not silently
  skipped and not auto-assigned.
- **Never claims clinical validity.** The console output repeats the same
  methodological caveat as `GDX_SKILL_LINK_SUGGESTIONS` and
  `SPSS_Septenary_Constitution_Mapping.md`: a high score is a real number
  from the DW, but "this virtue is already a strength" is a qualitative,
  interpretive correspondence — not a statistical or clinical finding.
- **Never writes a file.** The result is only printed to the screen. If a
  persistent record is ever needed, redirect the command's stdout yourself
  (e.g. `node identify_virtues.js --study <slug> > my_notes.md`) — the skill
  itself takes no `--out` flag on purpose, to stay the deliberate opposite
  of `GDX_SKILL_LINK_SUGGESTIONS`'s file-writing behavior.

Before doing any real work, this skill checks that the logged-in Claude account's email is registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and `GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) — not registered tells you to register at the GoDataX.Com portal, and `godatax.com` unreachable stops with a no-connection error.

## Running it

```
cd 12.gdx.virtology/.claude/skills/GDX_SKILL_IDENTIFY_VIRTUES/scripts
npm install                                # once, installs node-firebird
node identify_virtues.js --study <slug> --sample   # sanity check: embedded sample data, no DB connection
# copy ../.env.example to ../.env and fill in GDX_HUMAN_FB_PASSWORD, or export the vars directly
node identify_virtues.js --study <slug>            # real run against the live DW, top 3 highest indicators
node identify_virtues.js --study <slug> --top 5    # override how many of the highest indicators to show
```

`--study <slug>` is **required** — the same slug `GDX_SKILL_NEW_STUDY` used
for `new_study_intake/<slug>/intake.json` (resolved automatically from this
script's location; pass `--intake-dir <path>` if that intake lives somewhere
else). In real mode, the slug's `intake.json` must already exist and its
`study.title` must already be a row in `GDX_PSY_STUDY` — the skill errors
out with a clear message otherwise. In `--sample` mode, a missing
`intake.json` is not an error: the report just falls back to a generic
"Sample Study" title.

Output: printed straight to the terminal — there is no `--dry-run` flag
because there is nothing to hold back; every run's only effect is what it
prints.

## Keeping this in sync

Both this skill and `GDX_SKILL_LINK_SUGGESTIONS` now read the **same**
Firebird table (`GDX_VT_VARIABLE_VIRTUE_MAP` × `GDX_VT_VIRTUE`), so there is
no longer a cross-file sync problem for the `behavior`/virtue pairing — a
new row is visible to both skills immediately, only the justification
column differs by which one is read
(`JUSTIFICATION_STRENGTH` here, `JUSTIFICATION_DEFICIT` in the sibling).

`scripts/virtue_knowledge.js` here is **no longer read by this script.** It
still exists (a separate copy of
`GDX_SKILL_LINK_SUGGESTIONS/scripts/virtue_knowledge.js`'s `VIRTUES` list
and `VARIABLE_VIRTUE_MAP`) only because `GDX_SKILL_LIST_ASSOCIATIONS`'s
code-vs-database sync check still reads both copies directly, to flag drift
between them as a historical/code-only data point distinct from the
database. If that sync check is ever retired too, these two files become
fully dead and can be deleted.

## Files in this skill

- `scripts/virtue_knowledge.js` — **no longer read by this script.** Kept
  only for `GDX_SKILL_LIST_ASSOCIATIONS`'s code-vs-database sync check (see
  "Keeping this in sync" above).
- `scripts/identify_virtues.js` — reads the DW and
  `GDX_VT_VARIABLE_VIRTUE_MAP`/`GDX_VT_VIRTUE`, ranks by strength
  (polarity-aware, see `rankByStrength()`), looks up potential virtues,
  prints the result (Node.js + `node-firebird`, no native client library
  required)
- `scripts/package.json`
- `../../../variable_virtue_map_polarity_firebird25.sql` (i.e.
  `12.gdx.virtology/variable_virtue_map_polarity_firebird25.sql`) — the
  one-time migration adding `SCALE_POLARITY` this skill's ranking depends on
- `.env.example` — connection variable template (no secrets)
