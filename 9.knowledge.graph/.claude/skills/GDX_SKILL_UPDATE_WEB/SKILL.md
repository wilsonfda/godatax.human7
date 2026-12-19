---
name: GDX_SKILL_UPDATE_WEB
description: Pushes EVERY table in the local GODATAX7HPH.GDB (13.onboarding.env) -- discovered live from the database's own catalog, no allowlist, no denylist -- to the shared firebird.godatax.com database. This includes the instrument/construct/variable/item catalog, the septenary-constitution levels, chakras, Thomas Aquinas's Five Ways, the 33 virtues, every mapping table between them, AND participant-identifying/health data (GDX_PSY_PERSON, GDX_PSY_OBSERVATION, GDX_PSY_EVALUATION*, every GDX_PSY_*_RESULT/ITEM_RESPONSE, all GDX_CC_* cardiac-coherence data, every DW_FACT_*, DW_DIM_PERSON/SESSION). For any table carrying NUMBER_CONFIRMATIONS/CONFIRMATION_BY columns, NUMBER_CONFIRMATIONS only increments when the push's origin IP differs from the IP already recorded in CONFIRMATION_BY -- the same origin confirming again does not inflate the count. Use when the user asks to publish/sync/update local data (including participant data) to the web database.
---

# GDX_SKILL_UPDATE_WEB

Before doing any real work, this skill checks that the logged-in Claude account's email is registered in `GDX_EAD_USERS` on GoDataX.Com (`check_account.php`) (see `_shared/account_gate/` and `GDX_HUMAN7_DEVELOPMENT_KIT.md` §11) — not registered tells you to register at the GoDataX.Com portal, and `godatax.com` unreachable stops with a no-connection error.

The project authors its data **locally**, in `13.onboarding.env/GODATAX7HPH.GDB`. This skill is
the one-way push that keeps the shared web database (`firebird.godatax.com`) in sync with that
local copy -- local is always the source of truth for content; the web database is the read
target everyone else's tooling points at.

## Scope -- every local table, discovered live

Unlike earlier versions of this skill, there is **no fixed allowlist and no denylist** in
`scripts/tables.js`. The table list is discovered at the start of every run by querying the local
database's own `RDB$RELATIONS` catalog (`scripts/introspect.js`'s `listTables`) for every
non-system table, the same live-introspection approach `GDX_SKILL_GODATAX_HUMAN7_BY_SPU` uses for
the Neo4j export. This means **participant-identifying and health data is pushed too** --
`GDX_PSY_STUDY*`, `GDX_PSY_PERSON`, `GDX_PSY_APPLICATION`, `GDX_PSY_OBSERVATION`,
`GDX_PSY_EVALUATION*`, every `GDX_PSY_*_RESULT` and `GDX_PSY_ITEM_RESPONSE`, all of `GDX_CC_*`
(cardiac-coherence sessions/samples, per person), `DW_DIM_PERSON`, `DW_DIM_SESSION`, and every
`DW_FACT_*` table -- by explicit instruction. A table without a primary key is skipped with a
logged reason (it cannot be upserted safely) rather than aborting the whole run; everything else
that exists locally is in scope.

`--tables=T1,T2,...` still scopes a run to specific tables, now validated against the live
discovery list instead of a fixed file -- naming a table that doesn't exist locally is a hard
error, not a silent skip.

## Catalog upsert vs. confirmation upsert

Which rule applies to a table is decided **by column shape**, not by name or by any list:
`scripts/tables.js`'s `isConfirmationTable()` checks whether the table's columns include both
`NUMBER_CONFIRMATIONS` and `CONFIRMATION_BY` (as `GDX_PSY_SEPT_LEVEL_PSY_MAP`,
`GDX_PSY_CHAKRA_VAR_MAP`, `GDX_TA_WAY_SEPT_MAP`, and `GDX_VT_VARIABLE_VIRTUE_MAP` do in
`13.onboarding.env/godatax_human_full_ddl_no_gdx_ead_firebird25.sql`) -- any table with that shape,
present or added later, is handled correctly without needing to be listed by hand.

- **Plain tables** (no confirmation pair): upsert by primary key, local always wins on content --
  insert if the row doesn't exist on the web yet, update any column that differs.
- **Confirmation-shaped tables**: same content upsert, plus the confirmation rule below.

## The confirmation rule (confirmation-shaped tables only)

Per row (matched by primary key):

1. Every content column (everything except the PK, `NUMBER_CONFIRMATIONS`, `CONFIRMATION_BY`)
   syncs local → web unconditionally when it differs -- local is always authoritative for content.
2. The row doesn't exist yet on the web → insert it, with `NUMBER_CONFIRMATIONS = 1` and
   `CONFIRMATION_BY` set to this run's origin IP (the association's first confirmation).
3. The row exists and `CONFIRMATION_BY` on the web differs from this run's origin IP →
   `NUMBER_CONFIRMATIONS` goes up by exactly 1 and `CONFIRMATION_BY` is overwritten with the new
   origin IP -- an independent source has now confirmed the same association.
4. The row exists and `CONFIRMATION_BY` already equals this run's origin IP → the confirmation
   pair is left untouched (no +1) -- the same origin re-running the sync is not a new
   confirmation, even if some unrelated content column changed and got updated under rule 1.

"Origin IP" is this machine's current public IP address, auto-detected at the start of every run
(`scripts/origin.js`, via `api.ipify.org` with `icanhazip.com` as fallback) unless
`GDX_SYNC_ORIGIN_IP` is set in `.env`. There is no silent fallback if neither IP-echo service is
reachable and no override is set -- the run fails outright rather than guessing an origin, since a
wrong guess would corrupt the confirmation count.

## Running it

```
cd 9.knowledge.graph/.claude/skills/GDX_SKILL_UPDATE_WEB/scripts
npm install                      # once: installs node-firebird
# copy ../.env.example to ../.env (GDX_LOCAL_FB_PASSWORD: only change it if this machine's local db isn't the default
# SYSDBA/masterkey from GDX_SKILL_UP_FIREBIRD_DB) -- never commit the real .env

node create_sync_token.js <your-name>   # once per person: saves your key in ~/.gdx/sync_token and
                                       # prints the line the administrator adds on the server

node sync_web.js --dry-run                              # counts only, writes nothing
node sync_web.js --tables=GDX_PSY_INSTRUMENT,GDX_PSY_VARIABLE   # scoped real run
node sync_web.js                                        # full push, every local table
```

Each run prints, per table: rows read locally, how many were inserted/updated/left unchanged on
the web, and -- for confirmation-shaped tables -- how many got a `+1` confirmation versus how many
were skipped because the same origin had already confirmed them. A table with no primary key is
printed as `SKIPPED` with the reason. A totals line follows the per-table breakdown.

## Files in this skill

- `scripts/tables.js` -- `listTables` (re-exported from `introspect.js`) and `isConfirmationTable`,
  the column-shape check that decides the upsert rule per table
- `scripts/introspect.js` -- `listTables` discovers every non-system table from the local
  connection's `RDB$RELATIONS` catalog; `describeTable` reads a table's columns (with BLOB
  detection) and primary key from the local `RDB$`
- `scripts/web_client.js` -- the only code that talks to the web side: HTTPS requests to
  `ead/api/sync.php`, in batches, with retries
- `scripts/create_sync_token.js` -- creates your personal sync key
- `scripts/origin.js` -- resolves the run's origin IP (`GDX_SYNC_ORIGIN_IP` override, or
  `api.ipify.org`/`icanhazip.com`)
- `scripts/sync_web.js` -- reads the local database, discovers tables, sends them to the server
  (which applies the per-table upsert rule), prints the summary; supports `--dry-run` and `--tables=T1,T2,...`
- `.env.example` -- connection variable template (no secrets)
- `.env` -- real credentials, gitignored, not committed

## What it will never do

- **Never holds the web database password.** It stays on the server. `sync.php` accepts no SQL,
  only upserts/new columns/new tables on `GDX_*` and `DW_*`, and refuses every `GDX_EAD_*` table.
- **Never hardcodes Firebird credentials.** The local connection comes from `.env` only (see
  `.env.example`), matching the convention already established by
  `GDX_SKILL_GODATAX_HUMAN7_BY_SPU/.env.example` for this repo's other cross-database skill.
- **Never pulls from the web back to local.** This is a one-way push; local authoring is the only
  source of truth this skill writes from.

## Why this differs from earlier versions

Earlier versions of this skill kept a fixed, explicit table allowlist plus a defense-in-depth
denylist (`assertNotParticipantTable`) specifically to keep participant-identifying and health
data out of the web push. That protection was removed by explicit user instruction (2026-12-16):
this skill now syncs every local table, participant data included. If that decision is ever
revisited, reintroducing the allowlist/denylist from `tables.js`'s prior revision (see git
history) is the way back.
