# Plan: GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS

Status: implemented. The sections below describe the original design and
are kept as the historical record of that build (the "Open points" section
at the end shows how each point was actually resolved). The "Confirmation
tracking extension" section, added 2026-10-15, documents a later extension
built on top of the original skill, after it was already in use.
Target location: `14.metaphysical.measuring.instrument/.claude/skills/GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS/`

## Goal

Let the user associate, conversationally and one association at a time, a
psychometric or metaphysicometric variable (`GDX_PSY_VARIABLE`, any
`VARIABLE_TYPE`) to:

1. a **Septenary Constitution** level (`GDX_PSY_SEPT_LEVEL_PSY_MAP`),
2. a **Way of Thomas Aquinas** (`GDX_TA_WAY_SEPT_MAP`), or
3. a **Kundalini Chakra** (new mapping table — see "Schema gap" below).

Today this association only exists if someone writes the `INSERT` by hand
(that is how the 7 OT-7 items were linked to Way 5 in
`ot7_way_map_dml_firebird25.sql`). This skill is the interactive interface
that is missing to do this without hand-writing SQL.

## What already exists in the project (context gathered before this plan)

- **`GDX_PSY_SEPT_LEVEL_PSY_MAP`** (`3.septenary.constitution/septenary_constitution_model_firebird25.sql`)
  — Variable ↔ Septenary Level association table. Relevant columns:
  `ID_MAPPING` (PK), `ID_SEPTENARY_LEVEL` (FK, NOT NULL), `ID_INSTRUMENT` (FK,
  nullable), `INSTRUMENT_LABEL` (NOT NULL), `ID_VARIABLE` (FK, nullable),
  `VARIABLE_LABEL` (NOT NULL), `RECORDED_BEHAVIOR` (NOT NULL),
  `CORRESPONDENCE_JUSTIFICATION` (NOT NULL), `CONFIDENCE_LEVEL` (default
  `'SPECULATIVE'`, CHECK IN `HIGH/MEDIUM/LOW/SPECULATIVE`). No UNIQUE on
  `ID_VARIABLE` — nothing in the database itself prevents a duplicate; the
  skill has to check on its own.

- **`GDX_TA_WAY_SEPT_MAP`** (`5.five.ways.tomas.aquino/five_ways_septenary_map_firebird25.sql`,
  extended by `14.metaphysical.measuring.instrument/metaphysical_variable_way_map_firebird25.sql`
  on 2026-10-09) — originally just `ID_WAY` + `ID_SEPTENARY_LEVEL` +
  justification (the conceptual Way↔Level correspondence, 5 fixed rows). The
  extension added `ID_INSTRUMENT`, `INSTRUMENT_LABEL`, `ID_VARIABLE`,
  `VARIABLE_LABEL`, `RECORDED_BEHAVIOR` — all nullable, precisely to allow
  attaching a variable to a Way without breaking the 5 original conceptual
  rows. The UNIQUE constraint was redefined from
  `(ID_WAY, ID_SEPTENARY_LEVEL)` to `(ID_WAY, ID_SEPTENARY_LEVEL, VARIABLE_LABEL)`
  — i.e. `VARIABLE_LABEL` needs to be a specific value per variable to avoid
  a collision.

- **`GDX_PSY_CHAKRA`** (`4.kundalini.chakras/chakras_model_firebird25.sql`) —
  a pure 7-row catalog (one row per chakra, `ID_SEPTENARY_LEVEL` FK, ascending
  correspondence), with **no variable/instrument mapping columns at all**
  today. Unlike `GDX_TA_WAY_SEPT_MAP`, there is no separate
  chakra↔variable association table yet — see "Schema gap" below.

- Metaphysical variables (e.g. the 7 from OT-7) are **not a new table** —
  they are ordinary rows in `GDX_PSY_VARIABLE` with
  `VARIABLE_TYPE = 'METAPHYSICS'` (a free `VARCHAR(40)` column, no CHECK
  constraint). The skill needs no special logic to tell psychometric and
  metaphysical variables apart beyond reading that field.

- **`GDX_SKILL_LIST_ASSOCIATIONS`** (same folder, already exists) — only
  **reads** and reports every association already made in the framework
  (septenary, ways, chakras, virtology). Writes nothing.

- **`GDX_SKILL_LOAD_SEPT_MAPS_DB`** (`3.septenary.constitution`, already
  exists) — **writes** to `GDX_PSY_SEPT_LEVEL_PSY_MAP`, but only in batch,
  per `--study <slug>`, using a `knowledge.js` catalog hand-edited *before*
  running (never asks the user anything during execution). Does not touch
  `GDX_TA_WAY_SEPT_MAP` or chakras.

The skill planned here is the missing counterpart: write **one association at
a time**, conversationally, for **any** variable already in the database
(from any study/instrument), against **any of the three** targets (Septenary,
Way of Aquinas, or Chakra) — without editing `knowledge.js` or running the
whole new-study pipeline.

## Schema gap: chakras need a new mapping table

`GDX_PSY_CHAKRA` is a catalog table (like `GDX_PSY_SEPTENARY_LEVEL` and
`GDX_TA_WAY` were before their mapping tables existed) — it is not itself a
relation table, so it cannot be extended in place the way `GDX_TA_WAY_SEPT_MAP`
was (that table was already a relation, one row per Way, so adding nullable
columns to it was safe; `GDX_PSY_CHAKRA` is one fixed row per chakra, with
`UNIQUE` constraints on `ORDER_NUM`/`SANSKRIT_NAME` — extending it in place
would break that).

The consistent move is a **new table**, mirroring `GDX_PSY_SEPT_LEVEL_PSY_MAP`'s
shape exactly:

```sql
CREATE TABLE GDX_PSY_CHAKRA_VAR_MAP (
  ID_MAPPING BIGINT NOT NULL,
  ID_CHAKRA BIGINT NOT NULL,
  ID_INSTRUMENT BIGINT,
  INSTRUMENT_LABEL VARCHAR(160) NOT NULL,
  ID_VARIABLE BIGINT,
  VARIABLE_LABEL VARCHAR(150) NOT NULL,
  RECORDED_BEHAVIOR BLOB SUB_TYPE TEXT NOT NULL,
  CORRESPONDENCE_JUSTIFICATION BLOB SUB_TYPE TEXT NOT NULL,
  CONFIDENCE_LEVEL VARCHAR(20) DEFAULT 'SPECULATIVE' NOT NULL,
  CONSTRAINT PK_GDX_PSY_CHAKRA_VM PRIMARY KEY (ID_MAPPING),
  CONSTRAINT FK_GDX_PSY_CHAKRA_VM_CHAKRA FOREIGN KEY (ID_CHAKRA)
    REFERENCES GDX_PSY_CHAKRA(ID_CHAKRA),
  CONSTRAINT FK_GDX_PSY_CHAKRA_VM_INSTRUMENT FOREIGN KEY (ID_INSTRUMENT)
    REFERENCES GDX_PSY_INSTRUMENT(ID_INSTRUMENT),
  CONSTRAINT FK_GDX_PSY_CHAKRA_VM_VARIABLE FOREIGN KEY (ID_VARIABLE)
    REFERENCES GDX_PSY_VARIABLE(ID_VARIABLE),
  CONSTRAINT CK_GDX_PSY_CHAKRA_VM_CONF CHECK (CONFIDENCE_LEVEL IN ('HIGH','MEDIUM','LOW','SPECULATIVE'))
);
```

This needs its own DDL script, following the same convention as
`metaphysical_variable_way_map_firebird25.sql` (which lives in
`14.metaphysical.measuring.instrument/` even though it alters a table defined
in `5.five.ways.tomas.aquino/`, because this folder is where the
OT-7-driven, cross-cutting schema extensions already live). Proposed name:
`metaphysical_variable_chakra_map_firebird25.sql`, same folder. This script
is a **prerequisite** — it must be applied to the database before the skill
can write any chakra association; the skill itself never runs DDL.

## Scope

Included: associating a variable to a septenary level, to a Way of Aquinas,
or to a chakra.

## Conversational flow

1. **Resolve the variable** — the user describes the variable by name (or
   partial name, or by instrument — e.g. "the OT-7 purpose variable"). The
   skill queries `GDX_PSY_VARIABLE` live against Firebird (+
   `GDX_PSY_CONSTRUCT`/`GDX_PSY_INSTRUMENT` for context), shows
   `VARIABLE_TYPE` (psychological vs. metaphysical), and asks for
   confirmation if more than one match is possible.

2. **Choose the target** — asks: Septenary Constitution, Way of Aquinas, or
   Chakra?
   - Septenary → shows the 7 levels read live from `GDX_PSY_SEPTENARY_LEVEL`
     (never hardcoded in the script).
   - Way of Aquinas → shows the 5 ways read live from `GDX_TA_WAY`; the
     septenary level for that way is **not** asked again — it is resolved
     automatically from the existing conceptual row in `GDX_TA_WAY_SEPT_MAP`
     (each way already has exactly one fixed level).
   - Chakra → shows the 7 chakras read live from `GDX_PSY_CHAKRA`; writes to
     the new `GDX_PSY_CHAKRA_VAR_MAP` table (see "Schema gap" above).

3. **Check for a duplicate** — looks for an existing association for that
   variable in the chosen target; if one exists, shows it and asks whether to
   **update** it (never silently overwrites, since none of the three tables
   has a UNIQUE constraint on `ID_VARIABLE`).

4. **Collect the interpretive judgment call** — asks, never invents: recorded
   behavior (`RECORDED_BEHAVIOR`), correspondence justification
   (`CORRESPONDENCE_JUSTIFICATION`), and confidence level
   (`HIGH`/`MEDIUM`/`LOW`/`SPECULATIVE`, default `SPECULATIVE`).

5. **Dry-run → confirmation → commit** — same pattern as the sibling skills:
   shows exactly the row that would be written, only writes after explicit
   user confirmation.

## Files to create

```
14.metaphysical.measuring.instrument/
  metaphysical_variable_chakra_map_firebird25.sql   (prerequisite DDL -- new GDX_PSY_CHAKRA_VAR_MAP table)
  .claude/skills/GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS/
    SKILL.md
    scripts/
      associate_variable.js   (Node + node-firebird, same stack as the sibling skills)
      package.json
    .env.example               (same standard project Firebird credentials; real .env stays gitignored)
```

One single script (no need for the 3-stage intake.json pattern of
`GDX_SKILL_NEW_STUDY` — this is one association at a time, not a whole
study), with flags resolved during the conversation:

```
node associate_variable.js --variable-id <id> --target septenary --level <1-7> \
  --behavior "..." --justification "..." --confidence SPECULATIVE --dry-run

node associate_variable.js --variable-id <id> --target way --way <1-5> \
  --behavior "..." --justification "..." --confidence MEDIUM --dry-run

node associate_variable.js --variable-id <id> --target chakra --chakra <1-7> \
  --behavior "..." --justification "..." --confidence SPECULATIVE --dry-run

# to correct an existing association:
node associate_variable.js --update <id_mapping> --behavior "..." --justification "..."
```

As actually implemented, every insert also requires `--confirmed-by` and
`--institution`, and a fourth flag, `--confirm <id_mapping>`, was added for
confirming an existing row without touching its content. See "Confirmation
tracking extension" below for the full, up-to-date command shapes.

## Safety rules (what the skill will never do)

- Never invents the level/way/chakra or the justification — that is always a
  question to the user, never a model guess.
- Never writes to the database without `--dry-run` having been shown and
  confirmed first.
- Never overwrites an existing association without an explicit `--update`.
- Never touches `GDX_PSY_SEPTENARY_LEVEL`, `GDX_TA_WAY`, or `GDX_PSY_CHAKRA`
  (the fixed catalogs) — only writes to the three association tables.
- Never runs DDL itself — `GDX_PSY_CHAKRA_VAR_MAP` must already exist in the
  database (applied once, manually, like every other schema script in this
  project) before the skill's chakra path can be used.
- Fills in both the FK (`ID_VARIABLE`/`ID_INSTRUMENT`) and the text columns
  (`VARIABLE_LABEL`/`INSTRUMENT_LABEL`), the same dual pattern already used
  by all three tables.
- Never uses hardcoded Firebird credentials in the script — same rule as the
  sibling skills (`.env` gitignored, `.env.example` only as a template).

## Confirmation tracking extension (2026-10-15)

After the skill above was built and in use, a separate schema change added
corroboration tracking to all three target tables — not part of the original
plan, so documented here as an addendum rather than rewritten into the
sections above.

### Schema change

`14.metaphysical.measuring.instrument/confirmation_fields_association_maps_firebird25.sql`
added three columns to `GDX_PSY_SEPT_LEVEL_PSY_MAP`, `GDX_PSY_CHAKRA_VAR_MAP`,
and `GDX_TA_WAY_SEPT_MAP` (the same three tables this skill writes to):

- `NUMBER_CONFIRMATIONS` — `INTEGER DEFAULT 0 NOT NULL`. Counts how many
  times the correspondence has been **independently corroborated** — a
  different concept from `CONFIDENCE_LEVEL`, which only reflects how
  confident the person who first recorded the row was.
- `CONFIRMATION_BY` — `VARCHAR(160)`, nullable. Name of the **most recent**
  confirmer only (overwritten, not appended, on every confirmation).
- `NAME_INSTITUTION` — `VARCHAR(160)`, nullable. Institution of that same
  most-recent confirmer.

A companion DML script
(`confirmation_fields_association_maps_dml_firebird25.sql`) set
`NUMBER_CONFIRMATIONS = 1`, `CONFIRMATION_BY = 'WFDA'`,
`NAME_INSTITUTION = 'Nova Acropole Lisboa'` on every row that already
existed in the three tables at the time — treating each as already
confirmed once, by the person who originally recorded it.

### Skill changes to `associate_variable.js`

- **`--confirmed-by "<name>"`** and **`--institution "<name>"`** — two new
  flags, both **mandatory**, never defaulted or invented:
  - Required on every new insert (the three `septenary`/`way`/`chakra`
    flows). Creating a new association counts as its first confirmation, so
    the `INSERT` now always sets `NUMBER_CONFIRMATIONS = 1` plus these two
    columns, alongside the behavior/justification/confidence already asked
    for.
  - Required on the new `--confirm` action below.
- **`--confirm <id_mapping>`** (new action, alongside the existing
  `--update <id_mapping>`) — records a new, independent corroboration of a
  row that already exists:
  - `UPDATE <table> SET NUMBER_CONFIRMATIONS = NUMBER_CONFIRMATIONS + 1, CONFIRMATION_BY = <name>, NAME_INSTITUTION = <institution> WHERE ID_MAPPING = <id>`
  - Never touches `RECORDED_BEHAVIOR`/`CORRESPONDENCE_JUSTIFICATION`/
    `CONFIDENCE_LEVEL` — correcting content (`--update`) and corroborating a
    correspondence (`--confirm`) are kept as deliberately separate actions.
  - Mutually exclusive with `--update` (passing both is a startup error).
  - `--update` itself was **not** changed to touch `NUMBER_CONFIRMATIONS` —
    it still only edits content, exactly as before this extension.

Updated command shapes:

```
# new association -- --confirmed-by and --institution are now mandatory
node associate_variable.js --variable-id <id> --target septenary --level <1-7> \
  --behavior "..." --justification "..." \
  --confirmed-by "<name>" --institution "<name>" \
  [--confidence HIGH|MEDIUM|LOW|SPECULATIVE] --dry-run

# correcting an existing association's content -- NUMBER_CONFIRMATIONS untouched
node associate_variable.js --update <id_mapping> --target <septenary|way|chakra> \
  --behavior "..." --justification "..." --confidence <level> --dry-run

# confirming/corroborating an existing association -- NUMBER_CONFIRMATIONS += 1
node associate_variable.js --confirm <id_mapping> --target <septenary|way|chakra> \
  --confirmed-by "<name>" --institution "<name>" --dry-run
```

### Safety rules added by this extension

- Never inserts or confirms an association without `--confirmed-by` and
  `--institution` — both mandatory, no default, no reuse of a value from an
  earlier run without asking again.
- Never lets `--update` and `--confirm` be combined — they are mutually
  exclusive, since one edits content and the other only corroborates.
- Never changes `NUMBER_CONFIRMATIONS` from `--update` — only a new insert
  (sets it to `1`) or `--confirm` (`+= 1`) touches that column.

## Liberal Art source extension (2026-12-01)

A later schema change let a row in any of this skill's three target tables
be scoped to one of the **7 Trivium/Quadrivium liberal arts** (Grammar,
Logic, Rhetoric, Arithmetic, Geometry, Music, Astronomy) directly, instead of
always going through a `GDX_PSY_VARIABLE`. Before this, the 7 OT-7 variables
that operationalize these arts could only be linked in bulk — one mapping row
covering the whole OT-7 construct, the same septenary level/way for all 7
arts at once (see `OT7_Instrumento_Metafisico.md` §4) — because nothing in
the schema let a row say "this is specifically the Grammar lens" without
going through a specific `GDX_PSY_VARIABLE` row tied to one instrument.

### Schema change

`14.metaphysical.measuring.instrument/artifacts/gdx_liberal_art.sql` added:

- **`GDX_LIBERAL_ART_MAP`** — a new table, NOT a plain 7-row catalog: shaped
  like this folder's other association ("_MAP") tables, carrying its own
  `ID_INSTRUMENT`/`INSTRUMENT_LABEL`/`ID_VARIABLE`/`VARIABLE_LABEL`/
  `RECORDED_BEHAVIOR`/`CORRESPONDENCE_JUSTIFICATION`/`CONFIDENCE_LEVEL`/
  `NUMBER_CONFIRMATIONS`/`CONFIRMATION_BY`/`NAME_INSTITUTION`, plus the art's
  own identity (`GROUP_NAME` TRIVIUM/QUADRIVIUM, `ORDER_NUM` 1-7, `NAME`).
  Seeded with the 7 base taxonomy rows (instrument/variable/behavior/
  justification all `NULL` — pure classical taxonomy, not yet a concrete
  correspondence). Its own `ID_MAPPING` is what the other tables below
  reference.
- A new, nullable **`ID_LIBERAL_ART`** FK on `GDX_PSY_SEPT_LEVEL_PSY_MAP`,
  `GDX_PSY_CHAKRA_VAR_MAP`, `GDX_TA_WAY_SEPT_MAP` (this skill's three target
  tables) referencing `GDX_LIBERAL_ART_MAP.ID_MAPPING` — and, outside this
  skill's own scope, on `GDX_VT_VARIABLE_VIRTUE_MAP` too (12.gdx.virtology's
  sibling skill, `GDX_SKILL_ASSOCIATES_VIRTUE_TO_CONSTRUCTOR`, got the same
  `--liberal-art` extension at the same time). Existing rows were left
  untouched — `ID_LIBERAL_ART` stays `NULL` on all of them, same "additive,
  never touch what's there" posture as every prior extension in this file.

### Skill changes to `associate_variable.js`

- **`--liberal-art <1-7>`** (`GDX_LIBERAL_ART_MAP.ORDER_NUM`) — a new,
  alternative source to `--variable`/`--variable-id`, mutually exclusive with
  both (passing `--liberal-art` together with either is a startup error: "a
  row is scoped by exactly one source"). Resolves the art's own `ID_MAPPING`
  live and writes it into the target row's new `ID_LIBERAL_ART` column.
  `ID_VARIABLE`/`ID_INSTRUMENT` stay `NULL` on that row — the art's own
  variable/instrument link, if any, already lives on its `GDX_LIBERAL_ART_MAP`
  row, never duplicated onto the target row too.
- `VARIABLE_LABEL`/`INSTRUMENT_LABEL` (`NOT NULL` on `GDX_PSY_SEPT_LEVEL_PSY_MAP`/
  `GDX_PSY_CHAKRA_VAR_MAP`) default to `"<art name> (Liberal Art)"` /
  `"Liberal Arts (Trivium/Quadrivium)"` in liberal-art mode, both still
  overridable via the existing `--variable-label`/`--instrument-label` flags.
- The duplicate check (previously always `WHERE ID_VARIABLE = ?`) is now
  parametrized by whichever column identifies the source (`ID_VARIABLE` or
  `ID_LIBERAL_ART`), so a liberal art that already has a row in a target table
  is caught the same way a variable's duplicate always was.
- `--target way`'s septenary-level auto-resolution (never asked, read from the
  Way's own conceptual row) is unchanged — it depends only on `--way`, not on
  which source flag was used.

Updated command shape (alongside the existing `--variable-id` ones):

```
node associate_variable.js --liberal-art <1-7> --target chakra --chakra <1-7> \
  --behavior "..." --justification "..." \
  --confirmed-by "<name>" --institution "<name>" --dry-run
```

### Safety rules added by this extension

- Never allows `--liberal-art` together with `--variable`/`--variable-id` —
  exactly one source, or the script refuses to proceed.
- Never runs the `gdx_liberal_art.sql` DDL itself — `GDX_LIBERAL_ART_MAP` and
  the four `ID_LIBERAL_ART` columns must already exist before `--liberal-art`
  can be used; same "never runs DDL" posture as the chakra prerequisite.
- Never fabricates which liberal art a row belongs to, or any of its
  behavior/justification/confidence — exactly the same never-invent rule that
  already governed the variable path, just resolved against a different
  catalog.

## Open points to confirm before implementation (resolved)

These were open questions at planning time; this section now records how
each was actually resolved once the skill was built.

- Final skill name: **`GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS`**, as used
  throughout this document — kept as the final name.
- Association level: kept at the **variable** level (`GDX_PSY_VARIABLE`),
  not the construct level — none of the three target tables gained an
  `ID_CONSTRUCT` column; the "CONSTRUCT_DIMENSIOS" in the skill name did not
  end up changing the association grain.
- Table/script names: built exactly as proposed —
  `GDX_PSY_CHAKRA_VAR_MAP` and
  `metaphysical_variable_chakra_map_firebird25.sql`, both in
  `14.metaphysical.measuring.instrument/`.
