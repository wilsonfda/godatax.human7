#!/usr/bin/env node
/**
 * One-off migration: turns GDX_PSY_STUDY's primary key from a plain
 * ID_STUDY surrogate key into a composite (ID_STUDY, ID_USER_STUDENT) key,
 * and cascades the same composite into every table that has a foreign key
 * pointing at GDX_PSY_STUDY.
 *
 * WHY: each student's local database is created independently, so two
 * different students' first-ever study can both land on local ID_STUDY = 1.
 * GDX_SKILL_UPDATE_WEB's sync_web.js upserts "by primary key, local always
 * wins on content" -- with ID_STUDY alone as the key, the second student's
 * sync silently overwrites the first student's unrelated study on the web
 * database. Making the key (ID_STUDY, ID_USER_STUDENT) makes the two rows
 * distinct instead of colliding.
 *
 * Which child tables get the treatment is NOT a hardcoded list -- it is
 * discovered from the Firebird system catalog (RDB$RELATION_CONSTRAINTS /
 * RDB$REF_CONSTRAINTS / RDB$INDEX_SEGMENTS), the same catalog-driven approach
 * GDX_SKILL_UPDATE_WEB/scripts/sync_web.js already uses for table discovery.
 * This keeps the migration correct even if local and web have slightly
 * different constraint names, and avoids a 16-entry table list to maintain
 * by hand.
 *
 * For each discovered child table (any table with a FOREIGN KEY whose
 * referenced unique constraint is GDX_PSY_STUDY's primary key):
 *   1. add ID_USER_STUDENT BIGINT if missing
 *   2. backfill it from the parent via the existing ID_STUDY FK
 *   3. drop the old single-column FK
 * Then on GDX_PSY_STUDY itself:
 *   4. backfill any remaining ID_USER_STUDENT IS NULL rows (fixed value)
 *   5. drop the old single-column primary key
 *   6. set ID_USER_STUDENT NOT NULL (Firebird 2.5 has no ALTER COLUMN SET
 *      NOT NULL -- this flips RDB$RELATION_FIELDS.RDB$NULL_FLAG directly,
 *      the standard FB 2.5 technique)
 *   7. add the new composite primary key
 * Then back on each child table:
 *   8. set ID_USER_STUDENT NOT NULL (same RDB$NULL_FLAG technique)
 *   9. add the new composite FK, reusing the original constraint name
 *
 * Every step checks current catalog state first, so re-running after a
 * partial run (or a full prior run) is a no-op for whatever already landed.
 *
 * Connection is read from environment variables (local only). The local prefix is inconsistent across this repo's own
 * skills -- GDX_SKILL_UPDATE_WEB/.env uses GDX_LOCAL_FB_*, while
 * GDX_SKILL_NEW_STUDY/.env and others use GDX_HUMAN_FB_* for the same
 * physical database (this machine's GODATAX7HPH.GDB). This script accepts
 * either and uses whichever is fully populated (GDX_LOCAL_FB_* first).
 *
 * Usage:
 *   node migrate.js [--target=local] [--dry-run] [--backfill-value=3]
 *
 * --dry-run reports current catalog state and what would change, without
 * altering or updating anything.
 */

const Firebird = require('node-firebird');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../account_gate/check_account_registration');

const PARENT_TABLE = 'GDX_PSY_STUDY';
const PARENT_KEY_OLD = 'ID_STUDY';
const PARENT_KEY_NEW = 'ID_USER_STUDENT';
const LOCAL_PREFIX_CANDIDATES = ['GDX_LOCAL_FB', 'GDX_HUMAN_FB'];

// Authoritative list of every table with a foreign key to GDX_PSY_STUDY,
// confirmed by grepping 2.relational.model.psychometrics/,
// 10.gdx.machine.learning/artifacts/ and 16.hypotheses.non.fingo/artifacts/
// for "REFERENCES GDX_PSY_STUDY(ID_STUDY)", and independently re-confirmed
// by a full-repo audit. Used as the authoritative set instead of pure live
// catalog discovery because the web database can drift from local (one
// table, GDX_HNF_RELMODEL_RUN, was found on web with the column but NO FK
// constraint at all -- a pre-existing gap unrelated to this migration).
// Each entry is still verified against the live catalog before anything is
// done: this list says what SHOULD exist, not what already does.
const KNOWN_CHILD_TABLES = [
  { table: 'GDX_PSY_STUDY_PARTICIPANT', fkName: 'FK_GDX_PSY_SP_STUDY' },
  { table: 'GDX_ML_LINK_PRED_RUN', fkName: 'FK_GDX_ML_LPR_STUDY' },
  { table: 'GDX_ML_COMMUNITY_RUN', fkName: 'FK_GDX_ML_CDR_STUDY' },
  { table: 'GDX_HNF_FEATURE_SPACE_RUN', fkName: 'FK_GDX_HNF_FRUN_STUDY' },
  { table: 'GDX_HNF_LATENT_RUN', fkName: 'FK_GDX_HNF_LRUN_STUDY' },
  { table: 'GDX_HNF_DISTANCE_RUN', fkName: 'FK_GDX_HNF_DRUN_STUDY' },
  { table: 'GDX_HNF_CDI_REFERENCE_SET', fkName: 'FK_GDX_HNF_RSET_STUDY' },
  { table: 'GDX_HNF_CDI_RUN', fkName: 'FK_GDX_HNF_CRUN_STUDY' },
  { table: 'GDX_HNF_CDIH_REFERENCE_SET', fkName: 'FK_GDX_HNF_HRSET_STUDY' },
  { table: 'GDX_HNF_CDIH_RUN', fkName: 'FK_GDX_HNF_HCRUN_STUDY' },
  { table: 'GDX_HNF_CDI_COMPARE_RUN', fkName: 'FK_GDX_HNF_CCRUN_STUDY' },
  { table: 'GDX_HNF_REFPROF_DUAL_RUN', fkName: 'FK_GDX_HNF_RPDRUN_STUDY' },
  { table: 'GDX_HNF_VISDEPTH_RUN', fkName: 'FK_GDX_HNF_VDRUN_STUDY' },
  { table: 'GDX_HNF_DEPTHCURVE_RUN', fkName: 'FK_GDX_HNF_DCRUN_STUDY' },
  { table: 'GDX_HNF_TRAJECTORY_RUN', fkName: 'FK_GDX_HNF_TRUN_STUDY' },
  { table: 'GDX_HNF_RELMODEL_RUN', fkName: 'FK_GDX_HNF_RMRUN_STUDY' },
];

function parseArgs(argv) {
  const args = { target: 'local', dryRun: false, backfillValue: 3 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a.startsWith('--target=')) args.target = a.slice('--target='.length);
    else if (a.startsWith('--backfill-value=')) args.backfillValue = parseInt(a.slice('--backfill-value='.length), 10);
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (args.target !== 'local') {
    throw new Error('This script only runs against the LOCAL database. The web database is updated by ' +
      'GDX_SKILL_UPDATE_WEB (no database password), or by ead/api/migrate.php on the server for keys and constraints.');
  }
  return args;
}

function envPresent(name) {
  const v = process.env[name];
  return !!(v && v.trim());
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`Missing required environment variable ${name} -- export it (or load the matching .env) before running this script.`);
  }
  return v;
}

function resolvePrefix(candidates) {
  for (const prefix of candidates) {
    if (['HOST', 'PORT', 'DATABASE', 'USER', 'PASSWORD'].every((field) => envPresent(`${prefix}_${field}`))) {
      return prefix;
    }
  }
  throw new Error(`None of these env var prefixes are fully populated: ${candidates.join(', ')} (need _HOST/_PORT/_DATABASE/_USER/_PASSWORD for one of them).`);
}

function connectionOptions(prefix) {
  const options = {
    host: requireEnv(`${prefix}_HOST`),
    port: Number(requireEnv(`${prefix}_PORT`)),
    database: requireEnv(`${prefix}_DATABASE`),
    user: requireEnv(`${prefix}_USER`),
    password: requireEnv(`${prefix}_PASSWORD`),
    lowercase_keys: false,
    role: null,
    pageSize: 4096,
    blobAsText: true,
  };
  return options;
}

function attach(options) {
  return new Promise((resolve, reject) => {
    Firebird.attach(options, (err, db) => (err ? reject(err) : resolve(db)));
  });
}

function detach(db) {
  return new Promise((resolve) => db.detach(() => resolve()));
}

function startTransaction(db) {
  return new Promise((resolve, reject) => {
    db.transaction(Firebird.ISOLATION_READ_COMMITTED, (err, tr) => (err ? reject(err) : resolve(tr)));
  });
}

function txQuery(tr, sql, params) {
  return new Promise((resolve, reject) => {
    tr.query(sql, params || [], (err, result) => (err ? reject(err) : resolve(result)));
  });
}

function commit(tr) {
  return new Promise((resolve, reject) => {
    tr.commit((err) => (err ? reject(err) : resolve()));
  });
}

function rollback(tr) {
  return new Promise((resolve) => {
    tr.rollback(() => resolve());
  });
}

// Runs one statement in its own transaction and commits. Firebird 2.5 wants
// DDL committed before later DML/DDL depends on it, so every mutating step
// in this script is its own single-statement transaction.
async function exec(db, sql, params) {
  const tr = await startTransaction(db);
  try {
    const result = await txQuery(tr, sql, params);
    await commit(tr);
    return result;
  } catch (err) {
    await rollback(tr);
    throw err;
  }
}

async function readOnly(db, sql, params) {
  const tr = await startTransaction(db);
  try {
    const result = await txQuery(tr, sql, params);
    await commit(tr);
    return result;
  } catch (err) {
    await rollback(tr);
    throw err;
  }
}

function trim(v) {
  return typeof v === 'string' ? v.trim() : v;
}

// Firebird 2.5 identifiers are capped at 31 characters. Every table name in
// KNOWN_CHILD_TABLES plus GDX_PSY_STUDY fits "NN_<table>" within that limit
// (checked by hand), so no truncation/hash fallback is needed in practice --
// kept anyway so this never silently produces an invalid identifier if a
// table is ever added to the list.
function notNullCheckName(table) {
  const base = `NN_${table}`;
  if (base.length <= 31) return base;
  return `NN_${table.slice(0, 20)}_${table.length}`;
}

async function columnExists(db, table, column) {
  const rows = await readOnly(db,
    'SELECT 1 AS X FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME = ? AND RDB$FIELD_NAME = ?',
    [table, column]);
  return rows.length > 0;
}

async function constraintExists(db, table, constraintName) {
  const rows = await readOnly(db,
    'SELECT 1 AS X FROM RDB$RELATION_CONSTRAINTS WHERE RDB$RELATION_NAME = ? AND RDB$CONSTRAINT_NAME = ?',
    [table, constraintName]);
  return rows.length > 0;
}

// True only if the native RDB$NULL_FLAG is set. This is what Firebird's own
// ADD CONSTRAINT PRIMARY KEY validation checks -- a CHECK constraint does
// NOT satisfy it (confirmed against the web database: "Column: ... not
// defined as NOT NULL -- cannot be used in PRIMARY KEY constraint
// definition" even with an equivalent CHECK constraint already in place).
async function nativeNotNull(db, table, column) {
  const rows = await readOnly(db,
    'SELECT RDB$NULL_FLAG AS NF FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME = ? AND RDB$FIELD_NAME = ?',
    [table, column]);
  return rows.length > 0 && rows[0].NF === 1;
}

// NOT NULL is considered enforced (for FOREIGN KEY purposes, which does not
// require the native flag) if EITHER the native flag is set OR the
// CHECK-constraint fallback is already in place.
async function columnIsNotNull(db, table, column) {
  if (await nativeNotNull(db, table, column)) return true;
  return constraintExists(db, table, notNullCheckName(table));
}

async function ensureColumn(db, table, column, type, dryRun) {
  if (await columnExists(db, table, column)) {
    return { changed: false };
  }
  console.log(`  [${table}] ${dryRun ? 'would add' : 'adding'} column ${column} ${type}`);
  if (!dryRun) {
    await exec(db, `ALTER TABLE ${table} ADD ${column} ${type}`);
  }
  return { changed: true };
}

// requireNative: true means this column is about to join a PRIMARY KEY, so
// only the native RDB$NULL_FLAG will do -- a CHECK constraint is rejected by
// Firebird's own PK validation. false (default, used for FK columns, which
// Firebird does not require to be NOT NULL at all) accepts the CHECK
// constraint as a good-enough fallback.
async function setNotNull(db, table, column, dryRun, requireNative = false) {
  if (requireNative ? await nativeNotNull(db, table, column) : await columnIsNotNull(db, table, column)) {
    return { changed: false };
  }
  console.log(`  [${table}] ${dryRun ? 'would set' : 'setting'} ${column} NOT NULL`);
  if (dryRun) return { changed: true };

  // Firebird 2.5 has no ALTER TABLE ... ALTER COLUMN ... SET NOT NULL;
  // flipping the system catalog flag directly is the standard FB 2.5
  // technique. Caller must guarantee no NULLs remain in this column first.
  try {
    await exec(db,
      "UPDATE RDB$RELATION_FIELDS SET RDB$NULL_FLAG = 1 WHERE RDB$RELATION_NAME = ? AND RDB$FIELD_NAME = ?",
      [table, column]);
    return { changed: true };
  } catch (err) {
    console.log(`  [${table}] RDB$NULL_FLAG update not permitted on this account (${err.message}).`);
  }

  if (!requireNative) {
    console.log(`  [${table}] using a CHECK constraint instead (sufficient for a FOREIGN KEY column).`);
    await exec(db, `ALTER TABLE ${table} ADD CONSTRAINT ${notNullCheckName(table)} CHECK (${column} IS NOT NULL)`);
    return { changed: true };
  }

  // This column must become part of a PRIMARY KEY, which Firebird will only
  // accept for a column it recognizes internally as NOT NULL -- rebuild it
  // via a temp-column swap instead: ADD a new column AS NOT NULL (legal at
  // creation time with a DEFAULT -- ordinary DDL, no RDB$ write needed),
  // copy the existing correct per-row values into it, drop the old nullable
  // column, then rename the temp column back to the original name.
  console.log(`  [${table}] ${column} must be a genuine NOT NULL column for the primary key -- rebuilding it via a temp-column swap.`);
  if (await constraintExists(db, table, notNullCheckName(table))) {
    await exec(db, `ALTER TABLE ${table} DROP CONSTRAINT ${notNullCheckName(table)}`);
  }
  const tempName = `${column}_NNTMP`;
  await exec(db, `ALTER TABLE ${table} ADD ${tempName} BIGINT DEFAULT 0 NOT NULL`);
  await exec(db, `UPDATE ${table} SET ${tempName} = ${column}`);
  await exec(db, `ALTER TABLE ${table} DROP ${column}`);
  await exec(db, `ALTER TABLE ${table} ALTER COLUMN ${tempName} TO ${column}`);
  return { changed: true };
}

async function getPrimaryKey(db, table) {
  const rows = await readOnly(db, `
    SELECT rc.RDB$CONSTRAINT_NAME AS PK_NAME, seg.RDB$FIELD_NAME AS COL, seg.RDB$FIELD_POSITION AS POS
    FROM RDB$RELATION_CONSTRAINTS rc
    JOIN RDB$INDEX_SEGMENTS seg ON seg.RDB$INDEX_NAME = rc.RDB$INDEX_NAME
    WHERE rc.RDB$CONSTRAINT_TYPE = 'PRIMARY KEY' AND rc.RDB$RELATION_NAME = ?
    ORDER BY seg.RDB$FIELD_POSITION
  `, [table]);
  if (rows.length === 0) return null;
  return {
    name: trim(rows[0].PK_NAME),
    columns: rows.map((r) => trim(r.COL)),
  };
}

// Discovers every FOREIGN KEY constraint (repo-wide, catalog-driven -- no
// hardcoded table list) whose referenced unique constraint is parentTable's
// primary key.
async function discoverChildForeignKeys(db, parentTable) {
  const rows = await readOnly(db, `
    SELECT rc.RDB$CONSTRAINT_NAME AS FK_NAME, rc.RDB$RELATION_NAME AS CHILD_TABLE,
           seg.RDB$FIELD_NAME AS COL, seg.RDB$FIELD_POSITION AS POS
    FROM RDB$RELATION_CONSTRAINTS rc
    JOIN RDB$REF_CONSTRAINTS refc ON refc.RDB$CONSTRAINT_NAME = rc.RDB$CONSTRAINT_NAME
    JOIN RDB$RELATION_CONSTRAINTS pk ON pk.RDB$CONSTRAINT_NAME = refc.RDB$CONST_NAME_UQ
    JOIN RDB$INDEX_SEGMENTS seg ON seg.RDB$INDEX_NAME = rc.RDB$INDEX_NAME
    WHERE rc.RDB$CONSTRAINT_TYPE = 'FOREIGN KEY' AND pk.RDB$RELATION_NAME = ?
    ORDER BY rc.RDB$RELATION_NAME, rc.RDB$CONSTRAINT_NAME, seg.RDB$FIELD_POSITION
  `, [parentTable]);

  const byFk = new Map();
  for (const row of rows) {
    const fkName = trim(row.FK_NAME);
    const key = `${trim(row.CHILD_TABLE)}::${fkName}`;
    if (!byFk.has(key)) {
      byFk.set(key, { fkName, childTable: trim(row.CHILD_TABLE), columns: [] });
    }
    byFk.get(key).columns.push(trim(row.COL));
  }
  return Array.from(byFk.values());
}

// Looks up one specific named FK constraint's current column list (null if
// no constraint by that name exists on that table right now).
async function getForeignKeyColumns(db, childTable, fkName) {
  const rows = await readOnly(db, `
    SELECT seg.RDB$FIELD_NAME AS COL, seg.RDB$FIELD_POSITION AS POS
    FROM RDB$RELATION_CONSTRAINTS rc
    JOIN RDB$INDEX_SEGMENTS seg ON seg.RDB$INDEX_NAME = rc.RDB$INDEX_NAME
    WHERE rc.RDB$CONSTRAINT_TYPE = 'FOREIGN KEY' AND rc.RDB$RELATION_NAME = ? AND rc.RDB$CONSTRAINT_NAME = ?
    ORDER BY seg.RDB$FIELD_POSITION
  `, [childTable, fkName]);
  if (rows.length === 0) return null;
  return rows.map((r) => trim(r.COL));
}

async function dropConstraint(db, table, constraintName, dryRun) {
  console.log(`  [${table}] ${dryRun ? 'would drop' : 'dropping'} constraint ${constraintName}`);
  if (!dryRun) {
    await exec(db, `ALTER TABLE ${table} DROP CONSTRAINT ${constraintName}`);
  }
}

async function countOrphans(db, childTable) {
  const rows = await readOnly(db, `
    SELECT COUNT(*) AS N FROM ${childTable} c
    WHERE c.${PARENT_KEY_OLD} IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM ${PARENT_TABLE} p WHERE p.${PARENT_KEY_OLD} = c.${PARENT_KEY_OLD})
  `);
  return rows[0].N;
}

async function backfillChild(db, childTable, dryRun) {
  if (dryRun && !(await columnExists(db, childTable, PARENT_KEY_NEW))) {
    console.log(`  [${childTable}] (dry run) column not added yet -- skipping backfill preview.`);
    return { backfilled: 0 };
  }
  const rows = await readOnly(db, `SELECT COUNT(*) AS N FROM ${childTable} WHERE ${PARENT_KEY_NEW} IS NULL`);
  const nullCount = rows[0].N;
  if (nullCount === 0) {
    return { backfilled: 0 };
  }
  const orphanCount = await countOrphans(db, childTable);
  if (orphanCount > 0) {
    throw new Error(`[${childTable}] has ${orphanCount} row(s) whose ${PARENT_KEY_OLD} does not exist in ${PARENT_TABLE} -- cannot backfill ${PARENT_KEY_NEW} for those rows. Investigate before re-running (this should be impossible if the existing FK was enforced).`);
  }
  console.log(`  [${childTable}] ${dryRun ? 'would backfill' : 'backfilling'} ${nullCount} row(s) of ${PARENT_KEY_NEW} from ${PARENT_TABLE}`);
  if (!dryRun) {
    await exec(db, `
      UPDATE ${childTable}
      SET ${PARENT_KEY_NEW} = (SELECT p.${PARENT_KEY_NEW} FROM ${PARENT_TABLE} p WHERE p.${PARENT_KEY_OLD} = ${childTable}.${PARENT_KEY_OLD})
      WHERE ${PARENT_KEY_NEW} IS NULL
    `);
  }
  return { backfilled: nullCount };
}

async function addCompositePrimaryKey(db, table, columns, dryRun) {
  console.log(`  [${table}] ${dryRun ? 'would add' : 'adding'} composite PRIMARY KEY (${columns.join(', ')})`);
  if (!dryRun) {
    await exec(db, `ALTER TABLE ${table} ADD CONSTRAINT PK_${table} PRIMARY KEY (${columns.join(', ')})`);
  }
}

async function addCompositeForeignKey(db, childTable, fkName, childColumns, parentTable, parentColumns, dryRun) {
  console.log(`  [${childTable}] ${dryRun ? 'would add' : 'adding'} composite FK ${fkName} (${childColumns.join(', ')}) -> ${parentTable}(${parentColumns.join(', ')})`);
  if (!dryRun) {
    await exec(db, `
      ALTER TABLE ${childTable} ADD CONSTRAINT ${fkName}
      FOREIGN KEY (${childColumns.join(', ')}) REFERENCES ${parentTable}(${parentColumns.join(', ')})
    `);
  }
}

async function migrateTarget(label, options, { dryRun, backfillValue }) {
  console.log(`\n=== ${label} (${options.host}:${options.port}${options.database}) ===`);
  const db = await attach(options);
  try {
    // Classify each known child table by its CURRENT state on this target.
    const toMigrate = [];     // old single-column FK present -- needs the full cascade
    const alreadyDone = [];   // composite FK already present -- nothing to do
    const driftMissing = [];  // table/column exist but the FK itself is missing (pre-existing gap)
    const unexpected = [];    // FK present with a shape that's neither of the above

    for (const entry of KNOWN_CHILD_TABLES) {
      const cols = await getForeignKeyColumns(db, entry.table, entry.fkName);
      if (cols === null) {
        driftMissing.push(entry);
      } else if (cols.length === 1 && cols[0] === PARENT_KEY_OLD) {
        toMigrate.push({ ...entry, hasOldFk: true });
      } else if (cols.length === 2 && cols.includes(PARENT_KEY_OLD) && cols.includes(PARENT_KEY_NEW)) {
        alreadyDone.push(entry);
      } else {
        unexpected.push({ ...entry, columns: cols });
      }
    }

    console.log(`Checked ${KNOWN_CHILD_TABLES.length} known child table(s) against ${PARENT_TABLE}:`);
    console.log(`  ${toMigrate.length} with the old single-column FK -- will be migrated: ${toMigrate.map((e) => e.table).join(', ') || '(none)'}`);
    console.log(`  ${alreadyDone.length} already composite -- skipping: ${alreadyDone.map((e) => e.table).join(', ') || '(none)'}`);
    if (driftMissing.length > 0) {
      console.log(`  ${driftMissing.length} with NO FK by that name at all (pre-existing drift on this target) -- will create it fresh: ${driftMissing.map((e) => e.table).join(', ')}`);
    }
    if (unexpected.length > 0) {
      console.log(`  WARNING: ${unexpected.length} FK(s) with an unexpected column shape -- NOT touched, needs manual review: ${unexpected.map((e) => `${e.table}(${e.columns.join(',')})`).join(', ')}`);
    }

    // Cross-check: anything the live catalog sees pointing at the parent's
    // PK that ISN'T in our known list at all (new/renamed FK we don't know about).
    const liveFks = await discoverChildForeignKeys(db, PARENT_TABLE);
    const knownNames = new Set(KNOWN_CHILD_TABLES.map((e) => `${e.table}::${e.fkName}`));
    const unknownLive = liveFks.filter((fk) => !knownNames.has(`${fk.childTable}::${fk.fkName}`));
    if (unknownLive.length > 0) {
      console.log(`  WARNING: ${unknownLive.length} FK(s) pointing at ${PARENT_TABLE} exist on this target but are not in this script's known list -- NOT touched, needs manual review: ${unknownLive.map((fk) => `${fk.childTable}.${fk.fkName}(${fk.columns.join(',')})`).join(', ')}`);
    }

    const toProcess = [...toMigrate, ...driftMissing.map((e) => ({ ...e, hasOldFk: false }))];

    // Phase 1: add the new column on every child table that still needs it.
    console.log('\n-- Phase 1: ensure ID_USER_STUDENT column on child tables --');
    for (const entry of toProcess) {
      await ensureColumn(db, entry.table, PARENT_KEY_NEW, 'BIGINT', dryRun);
    }

    // Phase 2: backfill the parent itself (new rows created since the prior
    // ID_USER_STUDENT-add migration may still be NULL).
    console.log('\n-- Phase 2: backfill parent NULLs --');
    const parentNulls = await readOnly(db, `SELECT COUNT(*) AS N FROM ${PARENT_TABLE} WHERE ${PARENT_KEY_NEW} IS NULL`);
    if (parentNulls[0].N === 0) {
      console.log(`  [${PARENT_TABLE}] no NULL ${PARENT_KEY_NEW} rows -- nothing to backfill.`);
    } else {
      console.log(`  [${PARENT_TABLE}] ${dryRun ? 'would backfill' : 'backfilling'} ${parentNulls[0].N} row(s) with ${PARENT_KEY_NEW} = ${backfillValue}`);
      if (!dryRun) {
        await exec(db, `UPDATE ${PARENT_TABLE} SET ${PARENT_KEY_NEW} = ? WHERE ${PARENT_KEY_NEW} IS NULL`, [backfillValue]);
      }
    }

    // Phase 3: backfill every child table's new column from the parent.
    console.log('\n-- Phase 3: backfill child tables --');
    for (const entry of toProcess) {
      await backfillChild(db, entry.table, dryRun);
    }

    // Phase 4: drop the old single-column FK on every child table that has
    // one (drift-missing tables have no old FK to drop).
    console.log('\n-- Phase 4: drop old single-column FKs --');
    for (const entry of toMigrate) {
      await dropConstraint(db, entry.table, entry.fkName, dryRun);
    }

    // Phase 5: rebuild the parent's primary key as composite.
    console.log('\n-- Phase 5: rebuild parent primary key --');
    const currentPk = await getPrimaryKey(db, PARENT_TABLE);
    const pkAlreadyComposite = currentPk && currentPk.columns.length === 2 &&
      currentPk.columns.includes(PARENT_KEY_OLD) && currentPk.columns.includes(PARENT_KEY_NEW);
    if (pkAlreadyComposite) {
      console.log(`  [${PARENT_TABLE}] primary key is already composite (${currentPk.name}) -- skipping.`);
    } else {
      if (currentPk) {
        await dropConstraint(db, PARENT_TABLE, currentPk.name, dryRun);
      } else {
        // No PK at all right now -- either a first run about to drop it
        // below was never reached, or (as happened on WEB) a prior run
        // already dropped the old PK and then failed on the NOT NULL step.
        // Either way there is nothing left to drop; proceed straight to
        // adding the composite PK.
        console.log(`  [${PARENT_TABLE}] no primary key currently exists (nothing to drop -- likely resuming a prior partial run).`);
      }
      await setNotNull(db, PARENT_TABLE, PARENT_KEY_NEW, dryRun, true);
      await addCompositePrimaryKey(db, PARENT_TABLE, [PARENT_KEY_OLD, PARENT_KEY_NEW], dryRun);
    }

    // Phase 6: finish each child table -- NOT NULL + new composite FK.
    console.log('\n-- Phase 6: rebuild child FKs as composite --');
    for (const entry of toProcess) {
      await setNotNull(db, entry.table, PARENT_KEY_NEW, dryRun);
      await addCompositeForeignKey(db, entry.table, entry.fkName, [PARENT_KEY_OLD, PARENT_KEY_NEW], PARENT_TABLE, [PARENT_KEY_OLD, PARENT_KEY_NEW], dryRun);
    }

    console.log(`\n${label}: ${dryRun ? 'dry run complete' : 'migration complete'} (${toProcess.length} child table(s) processed [${toMigrate.length} migrated, ${driftMissing.length} created fresh], ${alreadyDone.length} already done).`);
  } finally {
    await detach(db);
  }
}

async function main() {
  try {
    await assertAccountRegistered();
  } catch (err) {
    console.error(err.message);
    process.exit(
      err instanceof AccountNotRegisteredError ? 2 :
      err instanceof NoInternetConnectionError ? 3 :
      err instanceof AccountEmailUnknownError ? 4 : 1
    );
  }

  const args = parseArgs(process.argv);

  await migrateTarget('LOCAL', connectionOptions(resolvePrefix(LOCAL_PREFIX_CANDIDATES)), args);

  console.log(args.dryRun ? '\nDry run complete -- nothing was changed.' : '\nDone.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('ERROR:', err.message);
    process.exit(1);
  });
}
