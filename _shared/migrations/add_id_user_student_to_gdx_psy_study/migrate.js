#!/usr/bin/env node
/**
 * One-off migration: adds GDX_PSY_STUDY.ID_USER_STUDENT (BIGINT, no FK --
 * GDX_EAD_USERS lives on a different database) to the local
 * Firebird database, then backfills existing rows (ID_USER_STUDENT IS NULL)
 * with a fixed value. Idempotent: re-running after the column/backfill
 * already landed is a no-op (reported as such, nothing re-executed).
 *
 * This mirrors the column now in:
 *   - 2.relational.model.psychometrics/psychometrics_model_firebird25.sql
 *   - 13.onboarding.env/godatax_human_full_ddl_no_gdx_ead_firebird25.sql
 * those DDL files are the source of truth for a FUTURE from-scratch build;
 * this script is what brings an ALREADY-BUILT database (local or web) up to
 * date with them, the same way a hand-written backfill .sql under
 * 2.relational.model.psychometrics/artifacts/ documents a one-time data fix.
 *
 * Connection is read entirely from environment variables (local only):
 *   GDX_HUMAN_FB_HOST/PORT/DATABASE/USER/PASSWORD
 *
 * Usage:
 *   node migrate.js [--target=local] [--dry-run] [--backfill-value=3]
 *
 * --dry-run reports whether the column exists and how many rows would be
 * backfilled on each target, without altering or updating anything.
 */

const Firebird = require('node-firebird');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../account_gate/check_account_registration');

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

function requireEnv(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`Missing required environment variable ${name} -- export it (or load the matching .env) before running this script.`);
  }
  return v;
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

function query(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.query(sql, params || [], (err, result) => (err ? reject(err) : resolve(result)));
  });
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

async function columnExists(db) {
  const rows = await query(db,
    "SELECT 1 FROM RDB$RELATION_FIELDS WHERE RDB$RELATION_NAME = 'GDX_PSY_STUDY' AND RDB$FIELD_NAME = 'ID_USER_STUDENT'");
  return rows.length > 0;
}

async function countNullRows(db) {
  const rows = await query(db, 'SELECT COUNT(*) AS N FROM GDX_PSY_STUDY WHERE ID_USER_STUDENT IS NULL');
  return rows[0].N;
}

async function runTarget(label, options, { dryRun, backfillValue }) {
  console.log(`\n=== ${label} (${options.host}:${options.port}${options.database}) ===`);
  const db = await attach(options);
  try {
    const hasColumn = await columnExists(db);

    if (!hasColumn) {
      if (dryRun) {
        console.log('ID_USER_STUDENT does not exist yet -- would ALTER TABLE GDX_PSY_STUDY ADD ID_USER_STUDENT BIGINT.');
      } else {
        const tr = await startTransaction(db);
        try {
          await txQuery(tr, 'ALTER TABLE GDX_PSY_STUDY ADD ID_USER_STUDENT BIGINT');
          await commit(tr);
          console.log('Added GDX_PSY_STUDY.ID_USER_STUDENT (BIGINT).');
        } catch (err) {
          await rollback(tr);
          throw err;
        }
      }
    } else {
      console.log('GDX_PSY_STUDY.ID_USER_STUDENT already exists -- skipping ALTER TABLE.');
    }

    // Firebird needs the ALTER TABLE committed before the new column can be
    // referenced by DML in a later statement -- re-attach is not required
    // (same connection, new transaction), but the ALTER's own commit above
    // already covers that for the real run. In a --dry-run with no column
    // yet, skip the row count (the column doesn't exist to query).
    if (!hasColumn && dryRun) {
      console.log('(dry run) skipping row count -- column not created yet.');
      return;
    }

    const nullCount = await countNullRows(db);
    if (nullCount === 0) {
      console.log('No rows with ID_USER_STUDENT IS NULL -- nothing to backfill.');
      return;
    }

    if (dryRun) {
      console.log(`Would backfill ${nullCount} row(s): UPDATE GDX_PSY_STUDY SET ID_USER_STUDENT = ${backfillValue} WHERE ID_USER_STUDENT IS NULL.`);
      return;
    }

    const tr = await startTransaction(db);
    try {
      await txQuery(tr, 'UPDATE GDX_PSY_STUDY SET ID_USER_STUDENT = ? WHERE ID_USER_STUDENT IS NULL', [backfillValue]);
      await commit(tr);
      console.log(`Backfilled ${nullCount} row(s) with ID_USER_STUDENT = ${backfillValue}.`);
    } catch (err) {
      await rollback(tr);
      throw err;
    }
  } finally {
    await detach(db);
  }
}

async function main() {
  // account-registration gate -- see _shared/account_gate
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

  await runTarget('LOCAL', connectionOptions('GDX_HUMAN_FB'), args);

  console.log(args.dryRun ? '\nDry run complete -- nothing was changed.' : '\nDone.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('ERROR:', err.message);
    process.exit(1);
  });
}
