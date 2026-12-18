/**
 * GDX_SKILL_UPDATE_WEB -- pushes EVERY local table (discovered live from the
 * local database's RDB$ catalog -- no allowlist, no denylist) from the LOCAL
 * GODATAX7HPH.GDB to the shared firebird.godatax.com database, including
 * participant-identifying and health data (GDX_PSY_PERSON, evaluations, item
 * responses, GDX_CC_* cardiac-coherence samples, DW_FACT_*, etc.) by
 * explicit instruction -- see tables.js.
 *
 * Two upsert modes, decided per table by column shape (tables.js
 * isConfirmationTable), not by name:
 *  - Plain tables: plain upsert. Local always wins on content; insert if
 *    the row doesn't exist on the web yet, update any column that differs.
 *  - Tables carrying NUMBER_CONFIRMATIONS + CONFIRMATION_BY: same content
 *    upsert, PLUS the confirmation pair follows a separate rule -- see
 *    syncConfirmationRow(). NUMBER_CONFIRMATIONS only increments when this
 *    run's origin IP differs from the IP already recorded in
 *    CONFIRMATION_BY; the same origin confirming again leaves the count
 *    untouched (it still gets any content changes, just not +1).
 */

const Firebird = require('node-firebird');
const { describeTable, tableExists, buildCreateTableSQL } = require('./introspect');
const { listTables, isConfirmationTable } = require('./tables');
const { resolveOriginIp } = require('./origin');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

function requireEnv(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(`Missing required environment variable ${name} -- copy .env.example to .env and fill it in`);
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
  if (prefix === 'GDX_WEB_FB') {
    // firebird.godatax.com (firebird45-farm1.kinghost.net) only offers Legacy_Auth for this
    // account -- without pinning this, node-firebird's default SRP/SRP256 auto-negotiation
    // fails against it. Same fix already applied in
    // _shared/account_gate/check_account_registration.js and in every
    // 16.hypotheses.non.fingo Firebird-connecting script. GDX_LOCAL_FB_* is deliberately left
    // alone -- this account's auth requirement is specific to the web target.
    options.pluginName = Firebird.AUTH_PLUGIN_LEGACY;
  }
  return options;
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

function looseEqual(a, b) {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  if (typeof a === 'string' || typeof b === 'string') return String(a).trim() === String(b).trim();
  return a === b;
}

function quoteIdentList(names) {
  return names.join(', ');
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

async function selectByPk(db, table, columns, primaryKey, pkValues) {
  const where = primaryKey.map((c) => `${c} = ?`).join(' AND ');
  const rows = await query(
    db,
    `SELECT ${quoteIdentList(columns.map((c) => c.name))} FROM ${table} WHERE ${where}`,
    primaryKey.map((c) => pkValues[c]),
  );
  return rows[0] || null;
}

async function insertRow(db, table, row, columnNames) {
  const cols = columnNames.filter((c) => row[c] !== undefined);
  const placeholders = cols.map(() => '?').join(', ');
  await query(
    db,
    `INSERT INTO ${table} (${quoteIdentList(cols)}) VALUES (${placeholders})`,
    cols.map((c) => row[c]),
  );
}

async function updateRow(db, table, setValues, primaryKey, pkValues) {
  const setCols = Object.keys(setValues);
  if (setCols.length === 0) return;
  const setClause = setCols.map((c) => `${c} = ?`).join(', ');
  const whereClause = primaryKey.map((c) => `${c} = ?`).join(' AND ');
  await query(
    db,
    `UPDATE ${table} SET ${setClause} WHERE ${whereClause}`,
    [...setCols.map((c) => setValues[c]), ...primaryKey.map((c) => pkValues[c])],
  );
}

function pkValuesOf(row, primaryKey) {
  const out = {};
  for (const c of primaryKey) out[c] = row[c];
  return out;
}

/** Plain catalog upsert: local wins on every non-PK column. */
async function syncCatalogRow(webDb, table, columns, primaryKey, localRow, dryRun, counters) {
  const pk = pkValuesOf(localRow, primaryKey);
  const webRow = await selectByPk(webDb, table, columns, primaryKey, pk);
  const contentCols = columns.map((c) => c.name).filter((n) => !primaryKey.includes(n));

  if (!webRow) {
    counters.inserted++;
    if (!dryRun) await insertRow(webDb, table, localRow, columns.map((c) => c.name));
    return;
  }

  const setValues = {};
  for (const c of contentCols) {
    if (!looseEqual(localRow[c], webRow[c])) setValues[c] = localRow[c];
  }
  if (Object.keys(setValues).length === 0) {
    counters.unchanged++;
    return;
  }
  counters.updated++;
  if (!dryRun) await updateRow(webDb, table, setValues, primaryKey, pk);
}

/** Mapping-table upsert: content columns sync like a catalog table, but
 * NUMBER_CONFIRMATIONS/CONFIRMATION_BY follow the IP-diff rule. */
async function syncConfirmationRow(webDb, table, columns, primaryKey, localRow, originIp, dryRun, counters) {
  const pk = pkValuesOf(localRow, primaryKey);
  const webRow = await selectByPk(webDb, table, columns, primaryKey, pk);
  const allNames = columns.map((c) => c.name);
  const contentCols = allNames.filter(
    (n) => !primaryKey.includes(n) && n !== 'NUMBER_CONFIRMATIONS' && n !== 'CONFIRMATION_BY',
  );

  if (!webRow) {
    // First time this association reaches the web db: it counts as this
    // origin's first confirmation.
    const row = { ...localRow, NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: originIp };
    counters.inserted++;
    counters.confirmed++;
    if (!dryRun) await insertRow(webDb, table, row, allNames);
    return;
  }

  const setValues = {};
  for (const c of contentCols) {
    if (!looseEqual(localRow[c], webRow[c])) setValues[c] = localRow[c];
  }

  const sameOrigin = webRow.CONFIRMATION_BY != null && String(webRow.CONFIRMATION_BY).trim() === String(originIp).trim();
  if (!sameOrigin) {
    setValues.NUMBER_CONFIRMATIONS = (webRow.NUMBER_CONFIRMATIONS || 0) + 1;
    setValues.CONFIRMATION_BY = originIp;
    counters.confirmed++;
  } else {
    counters.sameOrigin++;
  }

  if (Object.keys(setValues).length === 0) {
    counters.unchanged++;
    return;
  }
  counters.updated++;
  if (!dryRun) await updateRow(webDb, table, setValues, primaryKey, pk);
}

/** If `table` doesn't exist on webDb yet, creates it there mirroring LOCAL's
 * own columns + primary key (see introspect.js's buildCreateTableSQL for
 * exactly what is and isn't mirrored). This is what lets a brand-new local
 * table -- one never pushed before, like 16.hypotheses.non.fingo's
 * GDX_HNF_RELMODEL_* tables -- get synced on its very first run instead of
 * failing with "table unknown", without anyone having to apply a DDL
 * migration to the web database by hand first. */
async function ensureTableOnWeb(localDb, webDb, table, columns, primaryKey, dryRun) {
  if (await tableExists(webDb, table)) return { created: false };
  const sql = buildCreateTableSQL(table, columns, primaryKey);
  if (dryRun) {
    console.log(`${table}: does not exist on web yet -- would CREATE TABLE (columns + PK only, no FKs/CHECKs/defaults).`);
    return { created: false, wouldCreate: true };
  }
  await query(webDb, sql);
  console.log(`${table}: created on web (columns + PK only -- add FKs/CHECKs/defaults separately if this table needs them there).`);
  return { created: true };
}

async function syncTable(localDb, webDb, table, originIp, dryRun) {
  const { columns, primaryKey } = await describeTable(localDb, table);
  const { wouldCreate } = await ensureTableOnWeb(localDb, webDb, table, columns, primaryKey, dryRun);
  if (wouldCreate) {
    // Dry-run and the table doesn't exist yet -- nothing to count rows against.
    return { table, isConfirmation: isConfirmationTable(columns), rows: 0, inserted: 0, updated: 0, unchanged: 0, confirmed: 0, sameOrigin: 0 };
  }
  const isConfirmation = isConfirmationTable(columns);

  const counters = {
    table, isConfirmation, rows: 0, inserted: 0, updated: 0, unchanged: 0, confirmed: 0, sameOrigin: 0,
  };
  for (let offset = 0; ; offset += SELECT_BATCH_SIZE) {
    const batch = await selectBatch(localDb, table, columns, primaryKey, offset, SELECT_BATCH_SIZE);
    if (batch.length === 0) break;
    counters.rows += batch.length;
    for (const localRow of batch) {
      if (isConfirmation) {
        await syncConfirmationRow(webDb, table, columns, primaryKey, localRow, originIp, dryRun, counters);
      } else {
        await syncCatalogRow(webDb, table, columns, primaryKey, localRow, dryRun, counters);
      }
    }
    if (batch.length < SELECT_BATCH_SIZE) break;
  }
  return counters;
}

function parseArgs(argv) {
  const args = { dryRun: false, tables: null };
  for (const a of argv) {
    if (a === '--dry-run') args.dryRun = true;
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
      `Syncing ${targetTables.length} table(s)${args.tables ? '' : ' (every local table, no allowlist)'}.`,
    );

    // The shared web host (firebird.godatax.com) has been observed dropping a
    // single connection partway through a long multi-table run (ECONNRESET /
    // "Connection is closed"), which would otherwise cascade-fail every
    // remaining table. Open a fresh web connection per table instead of one
    // long-lived connection for the whole run, with one reconnect-and-retry
    // on failure before giving up on that table.
    const results = [];
    for (const table of targetTables) {
      let counters;
      try {
        counters = await withWebConnectionRetry(
          (webDb) => syncTable(localDb, webDb, table, originIp, args.dryRun),
          table,
        );
      } catch (err) {
        console.log(`${table}: SKIPPED -- ${err.message}`);
        continue;
      }
      results.push(counters);
      const extra = counters.isConfirmation
        ? `, +1 confirmation=${counters.confirmed}, same-origin-skip=${counters.sameOrigin}` : '';
      console.log(
        `${table}: ${counters.rows} local rows -> inserted=${counters.inserted} updated=${counters.updated} `
        + `unchanged=${counters.unchanged}${extra}`,
      );
    }

    const totals = results.reduce((acc, r) => {
      acc.rows += r.rows; acc.inserted += r.inserted; acc.updated += r.updated;
      acc.unchanged += r.unchanged; acc.confirmed += r.confirmed; acc.sameOrigin += r.sameOrigin;
      return acc;
    }, { rows: 0, inserted: 0, updated: 0, unchanged: 0, confirmed: 0, sameOrigin: 0 });
    console.log('---');
    console.log(
      `TOTAL across ${results.length} tables: ${totals.rows} rows -> inserted=${totals.inserted} `
      + `updated=${totals.updated} unchanged=${totals.unchanged} confirmed(+1)=${totals.confirmed} `
      + `same-origin-skipped=${totals.sameOrigin}`,
    );
    if (!args.dryRun) console.log('Web database updated.');
  } finally {
    await detach(localDb);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const WEB_CONNECTION_ATTEMPTS = 4;
const WEB_CONNECTION_RETRY_DELAY_MS = 3000;
const WEB_ATTACH_TIMEOUT_MS = 20000;
// Generous on purpose: each row costs 2 round-trips (SELECT-by-PK, then
// INSERT/UPDATE) against a remote host several hundred ms away, so a
// legitimately slow-but-working table (thousands of rows) still needs
// minutes, not seconds -- this only exists to catch a true stall (zero
// progress, observed in practice), not to cap a working transfer.
const WEB_TABLE_SYNC_TIMEOUT_MS = 300000;

/** Races `promise` against a timer -- Firebird.attach() and db.query() have
 * no built-in timeout (a network stall just leaves the callback pending
 * forever, observed in practice against the shared web host), so without
 * this a stuck attempt never rejects and withWebConnectionRetry's own retry
 * loop never gets a chance to run. Racing it away does not stop whatever is
 * still in flight on that connection -- the caller must still detach() it. */
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
  ]);
}

/** Runs `fn(webDb)` against a fresh web-database connection, retrying (each
 * time with a fresh connection, after a short delay) if an attempt fails or
 * hangs past its own timeout -- covers a connection dropped by the host
 * between tables, a brief network/DNS outage (observed: ECONNRESET followed
 * by getaddrinfo ENOTFOUND for the remote host, which clears up after a few
 * seconds), and a silent stall (observed: a table's sync simply stops
 * progressing, with the process still alive and no error -- the timeout
 * above is what turns that into a retryable failure instead of a hang). */
async function withWebConnectionRetry(fn, label) {
  for (let attempt = 1; attempt <= WEB_CONNECTION_ATTEMPTS; attempt++) {
    let webDb;
    try {
      webDb = await withTimeout(attach(connectionOptions('GDX_WEB_FB')), WEB_ATTACH_TIMEOUT_MS, `${label}: web attach`);
      return await withTimeout(fn(webDb), WEB_TABLE_SYNC_TIMEOUT_MS, `${label}: sync`);
    } catch (err) {
      if (attempt === WEB_CONNECTION_ATTEMPTS) throw err;
      console.log(`  [retry ${attempt}/${WEB_CONNECTION_ATTEMPTS - 1}] ${label}: ${err.message} -- reconnecting in ${WEB_CONNECTION_RETRY_DELAY_MS}ms`);
      await sleep(WEB_CONNECTION_RETRY_DELAY_MS);
    } finally {
      if (webDb) await detach(webDb).catch(() => {});
    }
  }
}

main().catch((err) => {
  console.error('FAILED:', err.message);
  process.exitCode = 1;
});
