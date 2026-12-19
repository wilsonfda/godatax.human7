/**
 * Talks to https://godatax.com/ead/api/sync.php -- the ONLY way this skill
 * reaches the shared web database. The database password never leaves the
 * server; each person authenticates with their own revocable sync key
 * (create_sync_token.js), which can only run the operations below, only on
 * GDX_* / DW_* tables, and never on the GDX_EAD_* (accounts/payments) ones.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const SYNC_URL = process.env.GDX_SYNC_URL || 'https://godatax.com/ead/api/sync.php';
const TOKEN_FILE = path.join(os.homedir(), '.gdx', 'sync_token');
const REQUEST_TIMEOUT_MS = 120000;

const ATTEMPTS = 4;
const RETRY_DELAY_MS = 3000;

function readToken() {
  const fromEnv = (process.env.GDX_SYNC_TOKEN || '').trim();
  if (fromEnv) return fromEnv;
  let token = '';
  try {
    token = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (!token) {
    throw new Error(`No sync key found at ${TOKEN_FILE} -- create one with: node create_sync_token.js <your-name>`);
  }
  return token;
}

/** One request, retried on network failures and 5xx. Safe to repeat: every
 * upsert batch is all-or-nothing, and a batch that did land is seen as
 * unchanged / same-origin the second time. Any 4xx is final (bad key, table
 * not allowed, or the database refusing the data). */
async function call(payload) {
  const token = readToken();
  for (let attempt = 1; ; attempt++) {
    let message;
    try {
      const res = await fetch(SYNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-GDX-Sync-Token': token },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch (_) { /* HTML error page */ }
      if (data && data.ok === true) return data;
      message = `sync.php HTTP ${res.status}${data && data.error ? `: ${data.error}` : ''}`;
      if (res.status === 403 && data && data.error === 'forbidden') {
        message += ' -- this sync key is not registered on the server (see create_sync_token.js)';
      }
      if (res.status >= 400 && res.status < 500) throw Object.assign(new Error(message), { final: true });
    } catch (err) {
      if (err.final) throw err;
      message = message || (err.cause && (err.cause.code || err.cause.message)) || err.message;
    }
    if (attempt === ATTEMPTS) throw new Error(message);
    console.log(`  [retry ${attempt}/${ATTEMPTS - 1}] ${message} -- trying again in ${RETRY_DELAY_MS}ms`);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

const FB_DATE = 12, FB_TIME = 13, FB_TIMESTAMP = 35;

/** A value read by node-firebird -> what Firebird can parse back exactly.
 * Dates are written in local time, the same way node-firebird builds them. */
function encodeValue(col, v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) {
    const p = (n, w = 2) => String(n).padStart(w, '0');
    const date = `${p(v.getFullYear(), 4)}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
    const time = `${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}.${p(v.getMilliseconds(), 3)}`;
    if (col.typeCode === FB_DATE) return date;
    if (col.typeCode === FB_TIME) return time;
    if (col.typeCode === FB_TIMESTAMP) return `${date} ${time}`;
    throw new Error(`Unexpected date value in column ${col.name}`);
  }
  if (typeof v === 'bigint') return v.toString();
  if (typeof v === 'number' && Number.isFinite(v)) {
    // NUMERIC(p,s): exactly the column's own decimals, as text, so that no
    // float formatting on the server can add digits the column refuses.
    return col.scale < 0 ? v.toFixed(-col.scale) : v;
  }
  if (typeof v === 'string') return v;
  throw new Error(`Cannot send the value of column ${col.name} (${typeof v})`);
}

const getWebColumns = async (table) => (await call({ op: 'columns', table })).columns;
const createTable = (table, columns, pk) => call({ op: 'create_table', table, columns, pk });
const addColumn = (table, name, type) => call({ op: 'add_column', table, name, type });

const BATCH_ROWS = 200;
const BATCH_BYTES = 1024 * 1024;

/** Sends rows in batches bounded by count and size; adds the server's counts into `counters`. */
async function upsertRows(table, columns, primaryKey, rows, originIp, dryRun, counters) {
  const base = {
    op: 'upsert',
    table,
    columns: columns.map((c) => c.name),
    blobs: columns.filter((c) => c.isBlob).map((c) => c.name),
    pk: primaryKey,
    origin: originIp,
    dry: dryRun,
  };
  let batch = [];
  let bytes = 0;
  const flush = async () => {
    if (batch.length === 0) return;
    const r = await call({ ...base, rows: batch });
    for (const k of ['inserted', 'updated', 'unchanged', 'confirmed', 'sameOrigin']) counters[k] += r[k];
    batch = [];
    bytes = 0;
  };
  for (const row of rows) {
    const encoded = columns.map((c) => encodeValue(c, row[c.name]));
    const size = Buffer.byteLength(JSON.stringify(encoded));
    if (batch.length >= BATCH_ROWS || bytes + size > BATCH_BYTES) await flush();
    batch.push(encoded);
    bytes += size;
  }
  await flush();
}

module.exports = { TOKEN_FILE, readToken, getWebColumns, createTable, addColumn, upsertRows, encodeValue };
