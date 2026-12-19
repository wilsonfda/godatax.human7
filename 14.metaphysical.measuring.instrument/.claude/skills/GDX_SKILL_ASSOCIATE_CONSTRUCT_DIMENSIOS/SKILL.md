---
name: GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS
description: Interactively associates ONE psychometric or metaphysical variable (GDX_PSY_VARIABLE, any VARIABLE_TYPE, from 2.relational.model.psychometrics) -- OR, alternatively, ONE of the 7 Trivium/Quadrivium liberal arts (GDX_LIBERAL_ART_MAP, 14.metaphysical.measuring.instrument/artifacts/gdx_liberal_art.sql, via --liberal-art) -- to a Septenary Constitution level (GDX_PSY_SEPT_LEVEL_PSY_MAP), a Way of Thomas Aquinas (GDX_TA_WAY_SEPT_MAP), or a Kundalini Chakra (GDX_PSY_CHAKRA_VAR_MAP) -- asking the user for the recorded behavior, the correspondence justification, the confidence level, and (mandatory) who is confirming it and their institution, never inventing any of them. Also handles confirming an EXISTING association (adds a corroboration, +1 on NUMBER_CONFIRMATIONS, without touching its content). Use when the user wants to connect/map/link a specific variable or liberal art (e.g. an OT-7 metaphysical variable, any existing psychometric variable, or one of the 7 arts themselves) to one of these three frameworks, or wants to confirm/corroborate one that already exists -- one association at a time, not for onboarding a whole new study's variables in batch (that is GDX_SKILL_LOAD_SEPT_MAPS_DB's job).
---

# GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS

Writes **one interpretive correspondence at a time** between a variable
already in `GDX_PSY_VARIABLE` (psychometric or metaphysical -- see
`VARIABLE_TYPE`) and one of:

1. a **Septenary Constitution** level → `GDX_PSY_SEPT_LEVEL_PSY_MAP`
   (`3.septenary.constitution`)
2. a **Way of Thomas Aquinas** → `GDX_TA_WAY_SEPT_MAP`
   (`5.five.ways.tomas.aquino`, extended by
   `14.metaphysical.measuring.instrument/metaphysical_variable_way_map_firebird25.sql`)
3. a **Kundalini Chakra** → `GDX_PSY_CHAKRA_VAR_MAP`
   (`14.metaphysical.measuring.instrument/metaphysical_variable_chakra_map_firebird25.sql`
   — a **new table**; see "Prerequisite" below)

Until this skill existed, this kind of association could only be made by
hand-writing an `INSERT` (that is how the 7 OT-7 variables were linked to Way
5 in `ot7_way_map_dml_firebird25.sql`). This skill is the conversational
interface for doing the same thing safely, one variable at a time.

## How this differs from its two siblings in this project

- **`GDX_SKILL_LIST_ASSOCIATIONS`** (same folder) only **reads** and reports
  every association already made in the framework. This skill is its write
  counterpart.
- **`GDX_SKILL_LOAD_SEPT_MAPS_DB`** (`3.septenary.constitution`) writes too,
  but only in **batch**, scoped to one whole `--study <slug>` at a time, and
  only against `GDX_PSY_SEPT_LEVEL_PSY_MAP` — driven by a `knowledge.js`
  catalog that must be hand-edited *before* running (it never asks anything
  during execution). This skill is the opposite shape: **one variable, one
  target, asked interactively**, against any of the three target tables, for
  a variable from any study (or none, e.g. OT-7) already in the database.

Use this skill when the user wants to connect/map/link one specific variable
to the Septenary Constitution, a Way of Aquinas, or a Chakra. Use
`GDX_SKILL_LOAD_SEPT_MAPS_DB` instead when onboarding a brand-new study's
whole variable set to the Septenary Constitution in one pass.

## Prerequisite: the confirmation columns

All three target tables now carry `NUMBER_CONFIRMATIONS` (`INTEGER DEFAULT 0
NOT NULL`), `CONFIRMATION_BY` (nullable), and `NAME_INSTITUTION` (nullable),
added by
`14.metaphysical.measuring.instrument/confirmation_fields_association_maps_firebird25.sql`.
`NUMBER_CONFIRMATIONS` is a different concept from `CONFIDENCE_LEVEL`: it
counts how many times the correspondence has been **independently
corroborated**, not how confident the person who first recorded it was.
`CONFIRMATION_BY`/`NAME_INSTITUTION` only ever hold the **most recent**
confirmer -- they are overwritten, not appended, on every confirmation.

This skill never leaves these three columns unset:

- **Creating a new association** counts as its first confirmation. The
  script always inserts `NUMBER_CONFIRMATIONS = 1` plus the confirmer's name
  and institution -- both are **mandatory arguments** (`--confirmed-by`,
  `--institution`), asked in conversation, never guessed or defaulted.
- **Confirming an existing association** (the user has independently
  reviewed/validated a row that's already there) is a separate action,
  `--confirm <id_mapping>`: it increments `NUMBER_CONFIRMATIONS` by exactly
  `+1` and overwrites `CONFIRMATION_BY`/`NAME_INSTITUTION` with this
  confirmer. Same mandatory-argument rule applies. It never touches
  `RECORDED_BEHAVIOR`/`CORRESPONDENCE_JUSTIFICATION`/`CONFIDENCE_LEVEL` --
  that's `--update`'s job, kept deliberately separate because correcting the
  content of a correspondence and corroborating it are different actions.

## Prerequisite for `--target chakra`

`GDX_PSY_CHAKRA` (`4.kundalini.chakras/chakras_model_firebird25.sql`) is a
fixed 7-row catalog with no variable-mapping columns of its own — unlike the
Way table, it was never a relation table, so it cannot safely be extended in
place. `GDX_PSY_CHAKRA_VAR_MAP` is a **new** table (DDL in
`14.metaphysical.measuring.instrument/metaphysical_variable_chakra_map_firebird25.sql`,
mirroring `GDX_PSY_SEPT_LEVEL_PSY_MAP`'s column shape) that must be applied
to the database **once**, manually, before `--target chakra` can be used.
This skill never runs DDL itself — if the table doesn't exist yet,
`associate_variable.js` fails with a clear message pointing at that script
rather than trying to create it.

## Step 0 — ground the conversation in the real schema

Before asking the user anything, read:

1. `2.relational.model.psychometrics/psychometrics_model_firebird25.sql` —
   `GDX_PSY_VARIABLE`, `GDX_PSY_CONSTRUCT`, `GDX_PSY_INSTRUMENT`,
   `GDX_PSY_INSTRUMENT_CONSTRUCT`.
2. `3.septenary.constitution/septenary_constitution_model_firebird25.sql` —
   `GDX_PSY_SEPTENARY_LEVEL`, `GDX_PSY_SEPT_LEVEL_PSY_MAP`.
3. `5.five.ways.tomas.aquino/five_ways_model_firebird25.sql` and
   `five_ways_septenary_map_firebird25.sql` — `GDX_TA_WAY`,
   `GDX_TA_WAY_SEPT_MAP`.
4. `4.kundalini.chakras/chakras_model_firebird25.sql` and this folder's
   `metaphysical_variable_chakra_map_firebird25.sql` — `GDX_PSY_CHAKRA`,
   `GDX_PSY_CHAKRA_VAR_MAP`.

## Step 1 — resolve the variable

Ask the user which variable (by name, or by instrument/context if they don't
know the exact `GDX_PSY_VARIABLE.NAME`). Run the script with `--variable
"<text>"` (substring match against `NAME`) first:

```
cd 14.metaphysical.measuring.instrument/.claude/skills/GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS/scripts
npm install                 # once, installs node-firebird
# copy ../.env.example to ../.env and fill in GDX_HUMAN_FB_PASSWORD, or export the vars directly
node associate_variable.js --variable "purpose" --target septenary --level 6 --dry-run \
  --behavior x --justification x   # placeholder values just to get past validation and see the match list
```

If more than one variable matches, the script lists every `ID_VARIABLE` +
name + `VARIABLE_TYPE` + construct and stops — show that list to the user,
get a decision, then re-run with `--variable-id <id>` instead of `--variable`.

## Step 1b — alternative source: a liberal art instead of a variable

If the user wants to link one of the **7 Trivium/Quadrivium liberal arts**
themselves (Grammar, Logic, Rhetoric, Arithmetic, Geometry, Music, Astronomy
— `GDX_LIBERAL_ART_MAP`, `14.metaphysical.measuring.instrument/artifacts/
gdx_liberal_art.sql`) to a septenary level/way/chakra, instead of a
`GDX_PSY_VARIABLE`, use `--liberal-art <1-7>` (`GDX_LIBERAL_ART_MAP.ORDER_NUM`)
in place of `--variable`/`--variable-id` — never both at once, the script
rejects that as ambiguous. `ID_VARIABLE`/`ID_INSTRUMENT` stay `NULL` on the
written row; the art's own variable/instrument link (if any) already lives on
its own `GDX_LIBERAL_ART_MAP` row, not duplicated here. `VARIABLE_LABEL`
defaults to `"<art name> (Liberal Art)"` and `INSTRUMENT_LABEL` to
`"Liberal Arts (Trivium/Quadrivium)"` (both overridable) since septenary/chakra
require these NOT NULL. This is how each art gets its OWN correspondence
instead of all 7 collapsing onto one bulk, OT-7-construct-wide row (see
`OT7_Instrumento_Metafisico.md` §4 for why that collapse happened before this
extension existed).

## Step 2 — choose the target and confirm the catalog row

Ask: Septenary Constitution, Way of Aquinas, or Chakra? Then which one
(1–7, or 1–5 for Ways) — the script resolves the catalog row live
(`GDX_PSY_SEPTENARY_LEVEL`, `GDX_TA_WAY`, or `GDX_PSY_CHAKRA`) and echoes its
name back in the dry-run output; confirm that name with the user before
applying.

For `--target way`, **do not ask for a septenary level** — the script reads
it from that Way's existing conceptual row in `GDX_TA_WAY_SEPT_MAP`
(`VARIABLE_LABEL IS NULL`), so a variable's Way association can never
silently contradict the Way↔Level correspondence already on record.

## Step 3 — collect the judgment call (never invent it)

Ask the user for:

- **Recorded behavior** (`--behavior`) — what is actually observed/measured.
- **Correspondence justification** (`--justification`) — why this
  variable belongs at this level/way/chakra.
- **Confidence level** (`--confidence`) — `HIGH`/`MEDIUM`/`LOW`/`SPECULATIVE`,
  default `SPECULATIVE`. Same scale and same default as every other
  correspondence table in this framework.
- **Who is confirming it** (`--confirmed-by`) and **their institution**
  (`--institution`) — mandatory for every new association. Ask for both by
  name; never reuse a name from a previous run without asking again.

Never fill these in with a guess. If the user doesn't have an answer yet,
stop and ask — do not proceed with a placeholder.

## Step 4 — duplicate check, dry-run, confirm, commit

The script always checks first whether that variable already has **any** row
in the chosen target table (none of the three tables has a `UNIQUE` on
`ID_VARIABLE`, so nothing in the database itself would stop a duplicate):

- If one exists and `--allow-duplicate` was not passed, the script prints the
  existing row(s) (including its current `NUMBER_CONFIRMATIONS`) and writes
  nothing — tell the user, and ask whether they want to:
  - **`--confirm <id_mapping>`** — they're independently corroborating the
    row that's already there, no content changes. Ask for `--confirmed-by`
    and `--institution`, show the `--dry-run` (current → new
    `NUMBER_CONFIRMATIONS`), confirm, then re-run without `--dry-run`.
  - **`--update <id_mapping>`** — they want to correct the recorded
    behavior/justification/confidence instead. This does not touch
    `NUMBER_CONFIRMATIONS`.
  - **`--allow-duplicate`** — they really want a second, independent row.
- Otherwise (a genuinely new association), always run with `--dry-run`
  first, show the user the exact `INSERT` it would run (variable,
  instrument, target, confidence, confirmer, institution, starting
  `NUMBER_CONFIRMATIONS = 1`), and only re-run without `--dry-run` after they
  confirm.

## What it will never do

- **Never invents the level/way/chakra, the recorded behavior, the
  justification, the confirmer's name, or their institution.** Every one of
  these is a question to the user, never a model guess.
- **Never inserts or confirms an association without `--confirmed-by` and
  `--institution`.** Both are mandatory for `--confirm` and for every new
  insert — there is no default, no reuse of a stale value.
- **Never writes without a confirmed `--dry-run` first.**
- **Never silently overwrites an existing association.** A variable that
  already has a row in the target table blocks a plain insert; only
  `--update <id_mapping>`, `--confirm <id_mapping>`, or `--allow-duplicate`
  (all explicit) proceeds.
- **Never bumps `NUMBER_CONFIRMATIONS` from `--update`.** Correcting content
  and corroborating an association are different actions; only a new insert
  (`= 1`) or `--confirm` (`+= 1`) changes that column.
- **Never touches the fixed catalogs** (`GDX_PSY_SEPTENARY_LEVEL`,
  `GDX_TA_WAY`, `GDX_PSY_CHAKRA`) — only the three association tables.
- **Never runs DDL.** `GDX_PSY_CHAKRA_VAR_MAP` must already exist for
  `--target chakra` to work; the script fails with a clear message (pointing
  at `metaphysical_variable_chakra_map_firebird25.sql`) if it doesn't. Same for
  `--liberal-art`, which requires `GDX_LIBERAL_ART_MAP`
  (`artifacts/gdx_liberal_art.sql`) to already exist.
- **Never allows `--liberal-art` together with `--variable`/`--variable-id`.**
  A row is scoped by exactly one source; passing both is a startup error.
- **Never hardcodes Firebird credentials.** Same `.env`/`.env.example`
  pattern as every sibling skill.

Before doing any real work, this skill checks that the logged-in Claude account's email is registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and `GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) — not registered tells you to register at the GoDataX.Com portal, and `godatax.com` unreachable stops with a no-connection error.

## Running it

```
cd 14.metaphysical.measuring.instrument/.claude/skills/GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS/scripts
npm install
# copy ../.env.example to ../.env and fill in GDX_HUMAN_FB_PASSWORD, or export the vars directly

# Septenary Constitution
node associate_variable.js --variable-id <id> --target septenary --level <1-7> \
  --behavior "<text>" --justification "<text>" \
  --confirmed-by "<name>" --institution "<name>" \
  [--confidence HIGH|MEDIUM|LOW|SPECULATIVE] --dry-run

# Way of Aquinas (septenary level resolved automatically, not asked)
node associate_variable.js --variable-id <id> --target way --way <1-5> \
  --behavior "<text>" --justification "<text>" \
  --confirmed-by "<name>" --institution "<name>" --dry-run

# Chakra (requires metaphysical_variable_chakra_map_firebird25.sql applied first)
node associate_variable.js --variable-id <id> --target chakra --chakra <1-7> \
  --behavior "<text>" --justification "<text>" \
  --confirmed-by "<name>" --institution "<name>" --dry-run

# Liberal art as the source instead of a variable (requires artifacts/gdx_liberal_art.sql applied)
node associate_variable.js --liberal-art <1-7> --target chakra --chakra <1-7> \
  --behavior "<text>" --justification "<text>" \
  --confirmed-by "<name>" --institution "<name>" --dry-run

# drop --dry-run once confirmed, to actually write the row

# correcting an existing association's content (does NOT touch NUMBER_CONFIRMATIONS)
node associate_variable.js --update <id_mapping> --target <septenary|way|chakra> \
  --behavior "<text>" --justification "<text>" --confidence <level> --dry-run

# confirming/corroborating an existing association (NUMBER_CONFIRMATIONS += 1, content untouched)
node associate_variable.js --confirm <id_mapping> --target <septenary|way|chakra> \
  --confirmed-by "<name>" --institution "<name>" --dry-run
```

## Files in this skill

- `scripts/associate_variable.js` — resolves the variable + instrument +
  target catalog row live, checks for a duplicate, and inserts / updates /
  confirms the correspondence row (Node.js + `node-firebird`, no native
  client library required)
- `scripts/package.json`
- `.env.example` — connection variable template (no secrets)

## Related files outside this skill folder

- `14.metaphysical.measuring.instrument/metaphysical_variable_way_map_firebird25.sql`
  — the DDL that extended `GDX_TA_WAY_SEPT_MAP` to accept a variable (already
  applied).
- `14.metaphysical.measuring.instrument/metaphysical_variable_chakra_map_firebird25.sql`
  — the DDL for the new `GDX_PSY_CHAKRA_VAR_MAP` table (apply once before
  using `--target chakra`).
- `14.metaphysical.measuring.instrument/confirmation_fields_association_maps_firebird25.sql`
  — the DDL that added `NUMBER_CONFIRMATIONS`/`CONFIRMATION_BY`/
  `NAME_INSTITUTION` to all three target tables (already applied; required
  for `--confirmed-by`/`--institution`/`--confirm` to work).
- `14.metaphysical.measuring.instrument/plan_to_GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS.md`
  — the design plan this skill was built from (see its "Liberal Art source
  extension" addendum for the `--liberal-art` flag).
- `14.metaphysical.measuring.instrument/artifacts/gdx_liberal_art.sql` — the
  DDL for `GDX_LIBERAL_ART_MAP` (the 7 liberal arts) and the `ID_LIBERAL_ART`
  FK it added to this skill's three target tables. Apply once before using
  `--liberal-art`.
