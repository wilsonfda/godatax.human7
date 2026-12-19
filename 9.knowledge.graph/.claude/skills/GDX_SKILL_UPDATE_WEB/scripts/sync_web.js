/**
 * GDX_SKILL_UPDATE_WEB -- pushes EVERY local table (discovered live from the
 * local database's RDB$ catalog -- no allowlist, no denylist) from the LOCAL
 * GODATAX7HPH.GDB to the shared web database, including
 * participant-identifying and health data (GDX_PSY_PERSON, evaluations, item
 * responses, GDX_CC_* cardiac-coherence samples, DW_FACT_*, etc.) by
 * explicit instruction -- see tables.js.
 *
 * The web side is only ever reached through https://godatax.com/ead/api/sync.php
 * (web_client.js), with a personal revocable key -- never with a database
 * password. The row comparison and both upsert modes below run on the server.
 *
 * Two upsert modes, decided per table by column shape (tables.js
 * isConfirmationTable), not by name:
 *  - Plain tables: plain upsert. Local always wins on content; insert if
 *    the row doesn't exist on the web yet, update any column that differs.
 *  - Tables carrying NUMBER_CONFIRMATIONS + CONFIRMATION_BY: same content
 *    upsert, PLUS the confirmation pair follows a separate rule -- see
 *    upsert() in sync.php. NUMBER_CONFIRMATIONS only increments when this
 *    run's origin IP differs from the IP already recorded in
 *    CONFIRMATION_BY; the same origin confirming again leaves the count
 *    untouched (it still gets any content changes, just not +1).
 */

const Firebird = require('node-firebird');
const { describeTable, columnTypeDDL } = require('./introspect');
const { listTables, isConfirmationTable } = require('./tables');
const { resolveOriginIp } = require('./origin');
const { readToken, getWebColumns, createTable, addColumn, upsertRows } = require('./web_client');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

function requireEnv(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`Missing required environment variable ${name} -- copy .env.example to .env and fill it in`);
  }
  return v;
}

function connectionOptions(prefix) {
  return {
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
}

function attach(options) {
  return new Promise((resolve, reject) => {
    Firebird.attach(options, (err, db) => (err ? reject(err) : resolve(db)));
  });
}

function query(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.query(sql, params || [], (err, result) => (err ? reject(err) : resolve(result)));
  });
}

function detach(db) {
  return new Promise((resolve) => db.detach(() => resolve()));
}

// Quoted because some columns are Firebird reserved words (e.g. "VALUE").
function quoteIdentList(names) {
  return names.map((n) => `"${n}"`).join(', ');
}

// Raw-signal and fact tables (GDX_CC_ECG_SAMPLE, GDX_CC_RR_INTERVAL,
// DW_FACT_*, ...) can run into the hundreds of thousands of rows -- a plain
// `SELECT *` would hold the whole table in memory at once. Page through the
// local table by primary key instead, so peak memory stays bounded
// regardless of table size.
const SELECT_BATCH_SIZE = 5000;

async function selectBatch(db, table, columns, primaryKey, offset, limit) {
  return query(
    db,
    `SELECT FIRST ${limit} SKIP ${offset} ${quoteIdentList(columns.map((c) => c.name))} `
    + `FROM ${table} ORDER BY ${quoteIdentList(primaryKey)}`,
  );
}

/** If `table` doesn't exist on the web yet, creates it there mirroring LOCAL's
 * own columns + primary key + NOT NULL only -- never FKs, CHECKs, DEFAULTs,
 * sequences or triggers (a safety net, not a schema-migration tool). This is
 * what lets a brand-new local table get synced on its very first run. */
async function ensureTableOnWeb(table, columns, primaryKey, webColumns, dryRun) {
  if (webColumns.length > 0) return { created: false };
  if (dryRun) {
    console.log(`${table}: does not exist on web yet -- would CREATE TABLE (columns + PK only, no FKs/CHECKs/defaults).`);
    return { created: false, wouldCreate: true };
  }
  await createTable(table, columns.map((c) => ({ name: c.name, type: columnTypeDDL(c), notNull: c.notNull })), primaryKey);
  console.log(`${table}: created on web (columns + PK only -- add FKs/CHECKs/defaults separately if this table needs them there).`);
  return { created: true };
}

/** Adds, on the web, any column that exists on `table` locally but not there --
 * catches schema drift between the two databases. Only for a table that
 * already existed on the web before this run.
 *
 * Added columns are always nullable, even if NOT NULL locally -- an existing
 * web table can already have rows, and Firebird refuses to add a NOT NULL
 * column to a non-empty table without a DEFAULT. */
async function ensureColumnsOnWeb(table, localColumns, webColumns, dryRun) {
  const webNames = new Set(webColumns);
  const missing = localColumns.filter((c) => !webNames.has(c.name));
  for (const col of missing) {
    const type = columnTypeDDL(col);
    if (dryRun) {
      console.log(`  ${table}.${col.name}: missing on web -- would add ${type} (nullable, even if NOT NULL locally)`);
      continue;
    }
    await addColumn(table, col.name, type);
    console.log(`  ${table}.${col.name}: added on web (${type}, nullable -- add NOT NULL separately later if the column needs it, once existing web rows are backfilled)`);
  }
  return missing.map((c) => c.name);
}

async function syncTable(localDb, table, originIp, dryRun, structureOnly) {
  const { columns, primaryKey } = await describeTable(localDb, table);
  const webColumns = await getWebColumns(table);
  const { created, wouldCreate } = await ensureTableOnWeb(table, columns, primaryKey, webColumns, dryRun);
  const isConfirmation = isConfirmationTable(columns);

  // A brand-new table (created just now, or would be in a dry run) already
  // gets every local column at creation -- only an already-existing web
  // table can have missing columns to add.
  const addedColumns = (!created && !wouldCreate)
    ? await ensureColumnsOnWeb(table, columns, webColumns, dryRun)
    : [];

  if (wouldCreate || structureOnly) {
    // Dry-run and the table doesn't exist yet, or --structure-only was
    // passed -- either way, no row-level data sync happens this run.
    return {
      table, isConfirmation, rows: 0, inserted: 0, updated: 0, unchanged: 0, confirmed: 0, sameOrigin: 0,
      createdTable: !!created, wouldCreateTable: !!wouldCreate, addedColumns,
    };
  }

  const counters = {
    table, isConfirmation, rows: 0, inserted: 0, updated: 0, unchanged: 0, confirmed: 0, sameOrigin: 0,
    createdTable: !!created, wouldCreateTable: false, addedColumns,
  };
  // In a dry run the missing columns were not really added, so leave them out of the comparison.
  const syncColumns = dryRun ? columns.filter((c) => !addedColumns.includes(c.name)) : columns;
  for (let offset = 0; ; offset += SELECT_BATCH_SIZE) {
    const batch = await selectBatch(localDb, table, columns, primaryKey, offset, SELECT_BATCH_SIZE);
    if (batch.length === 0) break;
    counters.rows += batch.length;
    await upsertRows(table, syncColumns, primaryKey, batch, isConfirmation ? originIp : null, dryRun, counters);
    if (batch.length < SELECT_BATCH_SIZE) break;
  }
  return counters;
}

function parseArgs(argv) {
  const args = { dryRun: false, tables: null, structureOnly: false };
  for (const a of argv) {
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--structure-only') args.structureOnly = true;
    else if (a.startsWith('--tables=')) args.tables = a.slice('--tables='.length).split(',').map((s) => s.trim());
    else if (a === '--tables') throw new Error('Use --tables=T1,T2 (with =), not a separate argument');
  }
  return args;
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

  const args = parseArgs(process.argv.slice(2));

  readToken(); // fail now, not once per table, if this machine has no sync key

  const originIp = await resolveOriginIp();
  console.log(`Origin IP for this run: ${originIp}${args.dryRun ? '  (dry-run -- no writes will be made)' : ''}`);

  const localDb = await attach(connectionOptions('GDX_LOCAL_FB'));
  console.log('Connected to local Firebird database.');

  try {
    const discovered = await listTables(localDb);
    const targetTables = args.tables || discovered;
    for (const t of targetTables) {
      if (!discovered.includes(t)) {
        throw new Error(`${t} was not found among the local database's tables -- refusing to touch it`);
      }
    }
    console.log(
      `Syncing ${targetTables.length} table(s)${args.tables ? '' : ' (every local table, no allowlist)'}`
      + `${args.structureOnly ? ' -- structure only (tables/columns), no row data this run' : ''}.`,
    );

    let skipped = 0;
    const results = [];
    for (const table of targetTables) {
      let counters;
      try {
        counters = await syncTable(localDb, table, originIp, args.dryRun, args.structureOnly);
      } catch (err) {
        skipped++;
        console.log(`${table}: SKIPPED -- ${err.message}`);
        continue;
      }
      results.push(counters);
      const structureNote = counters.wouldCreateTable
        ? ' [would CREATE TABLE on web]'
        : counters.createdTable
          ? ' [CREATED on web]'
          : (counters.addedColumns.length > 0
            ? ` [${args.dryRun ? 'would add' : 'added'} column(s) on web: ${counters.addedColumns.join(', ')}]`
            : '');
      if (args.structureOnly) {
        console.log(`${table}: structure OK${structureNote}`);
        continue;
      }
      const extra = counters.isConfirmation
        ? `, +1 confirmation=${counters.confirmed}, same-origin-skip=${counters.sameOrigin}` : '';
      console.log(
        `${table}: ${counters.rows} local rows -> inserted=${counters.inserted} updated=${counters.updated} `
        + `unchanged=${counters.unchanged}${extra}${structureNote}`,
      );
    }

    const totals = results.reduce((acc, r) => {
      acc.rows += r.rows; acc.inserted += r.inserted; acc.updated += r.updated;
      acc.unchanged += r.unchanged; acc.confirmed += r.confirmed; acc.sameOrigin += r.sameOrigin;
      acc.createdTables += r.createdTable ? 1 : 0;
      acc.wouldCreateTables += r.wouldCreateTable ? 1 : 0;
      acc.addedColumns += r.addedColumns.length;
      return acc;
    }, {
      rows: 0, inserted: 0, updated: 0, unchanged: 0, confirmed: 0, sameOrigin: 0,
      createdTables: 0, wouldCreateTables: 0, addedColumns: 0,
    });
    console.log('---');
    if (args.structureOnly) {
      console.log(
        `TOTAL across ${results.length} tables: ${totals.createdTables} table(s) ${args.dryRun ? 'would be ' : ''}created on web, `
        + `${totals.wouldCreateTables} table(s) missing (dry-run, not created), ${totals.addedColumns} column(s) `
        + `${args.dryRun ? 'would be ' : ''}added on web.`,
      );
    } else {
      console.log(
        `TOTAL across ${results.length} tables: ${totals.rows} rows -> inserted=${totals.inserted} `
        + `updated=${totals.updated} unchanged=${totals.unchanged} confirmed(+1)=${totals.confirmed} `
        + `same-origin-skipped=${totals.sameOrigin}, ${totals.createdTables} table(s) created, `
        + `${totals.addedColumns} column(s) added`,
      );
    }
    if (skipped > 0) console.log(`${skipped} table(s) SKIPPED -- see the reasons above.`);
    if (!args.dryRun && results.length > 0) console.log('Web database updated.');
  } finally {
    await detach(localDb);
  }
}

main().catch((err) => {
  console.error('FAILED:', err.message);
  process.exitCode = 1;
});
