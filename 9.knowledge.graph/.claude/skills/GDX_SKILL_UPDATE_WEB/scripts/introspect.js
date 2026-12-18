/**
 * Firebird RDB$ catalog reader for sync_web.js: discovers every local,
 * non-system table (no prefix filter, no allowlist -- this skill syncs ALL
 * local data, including participant tables, by explicit instruction) and
 * reads a table's columns (in declared order, with BLOB detection) and its
 * primary key.
 */

const FB_BLOB_TYPE = 261; // RDB$FIELD_TYPE code for BLOB columns

function query(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => (err ? reject(err) : resolve(result)));
  });
}

/** Every non-system table name in the database (views excluded via
 * RDB$VIEW_BLR IS NULL) -- the full sync scope when no --tables= is given. */
async function listTables(db) {
  const rows = await query(db, `
    SELECT RDB$RELATION_NAME AS NAME
    FROM RDB$RELATIONS
    WHERE RDB$SYSTEM_FLAG = 0 AND RDB$VIEW_BLR IS NULL
    ORDER BY 1`);
  return rows.map((r) => r.NAME.trim());
}

async function getColumns(db, tableName) {
  const rows = await query(db, `
    SELECT RF.RDB$FIELD_NAME AS NAME, F.RDB$FIELD_TYPE AS TYPE_CODE, F.RDB$FIELD_SUB_TYPE AS SUB_TYPE,
      F.RDB$FIELD_LENGTH AS FIELD_LENGTH, F.RDB$CHARACTER_LENGTH AS CHARLEN,
      F.RDB$FIELD_PRECISION AS "PRECISION", F.RDB$FIELD_SCALE AS "SCALE", RF.RDB$NULL_FLAG AS NULL_FLAG
    FROM RDB$RELATION_FIELDS RF
    JOIN RDB$FIELDS F ON F.RDB$FIELD_NAME = RF.RDB$FIELD_SOURCE
    WHERE RF.RDB$RELATION_NAME = ?
    ORDER BY RF.RDB$FIELD_POSITION`, [tableName]);
  return rows.map((r) => ({
    name: r.NAME.trim(),
    isBlob: r.TYPE_CODE === FB_BLOB_TYPE,
    typeCode: r.TYPE_CODE,
    subType: r.SUB_TYPE,
    length: r.FIELD_LENGTH,
    charLength: r.CHARLEN,
    precision: r.PRECISION,
    scale: r.SCALE,
    notNull: r.NULL_FLAG === 1,
  }));
}

/** Renders one column's Firebird DDL type (e.g. 'VARCHAR(160)', 'NUMERIC(9,4)',
 * 'BLOB SUB_TYPE TEXT') from the type info getColumns() returns. Covers every
 * type actually used across this project's DDL files (BIGINT/INTEGER/SMALLINT,
 * NUMERIC/DECIMAL on top of those, VARCHAR/CHAR, TIMESTAMP/DATE/TIME, BLOB
 * SUB_TYPE TEXT) -- throws rather than silently guessing on anything else. */
function columnTypeDDL(col) {
  if (col.typeCode === FB_BLOB_TYPE) return col.subType === 1 ? 'BLOB SUB_TYPE TEXT' : 'BLOB';
  // NUMERIC(p,s)/DECIMAL(p,s) are stored on top of SMALLINT/INTEGER/BIGINT with a
  // negative RDB$FIELD_SCALE -- a plain integer column always has SCALE = 0.
  const isScaled = col.scale != null && col.scale < 0 && [7, 8, 16].includes(col.typeCode);
  if (isScaled) return `NUMERIC(${col.precision},${-col.scale})`;
  switch (col.typeCode) {
    case 7: return 'SMALLINT';
    case 8: return 'INTEGER';
    case 16: return 'BIGINT';
    case 10: return 'FLOAT';
    case 27: return 'DOUBLE PRECISION';
    case 12: return 'DATE';
    case 13: return 'TIME';
    case 35: return 'TIMESTAMP';
    case 14: return `CHAR(${col.charLength || col.length})`;
    case 37: return `VARCHAR(${col.charLength || col.length})`;
    default: throw new Error(`columnTypeDDL: unsupported Firebird RDB$FIELD_TYPE ${col.typeCode} for column ${col.name}`);
  }
}

async function getPrimaryKey(db, tableName) {
  const rows = await query(db, `
    SELECT ISG.RDB$FIELD_NAME AS NAME
    FROM RDB$RELATION_CONSTRAINTS RC
    JOIN RDB$INDEX_SEGMENTS ISG ON ISG.RDB$INDEX_NAME = RC.RDB$INDEX_NAME
    WHERE RC.RDB$RELATION_NAME = ? AND RC.RDB$CONSTRAINT_TYPE = 'PRIMARY KEY'
    ORDER BY ISG.RDB$FIELD_POSITION`, [tableName]);
  return rows.map((r) => r.NAME.trim());
}

/** Columns + primary key for one table, read from whichever connection is
 * passed in -- call once against the LOCAL db; the web db is assumed to
 * share the same schema (both are built from the same DDL script). */
async function describeTable(db, tableName) {
  const [columns, primaryKey] = await Promise.all([getColumns(db, tableName), getPrimaryKey(db, tableName)]);
  if (columns.length === 0) throw new Error(`Table ${tableName} not found (or has no columns) on this connection`);
  if (primaryKey.length === 0) throw new Error(`Table ${tableName} has no primary key -- cannot upsert safely`);
  return { name: tableName, columns, primaryKey };
}

async function tableExists(db, tableName) {
  const rows = await query(db, 'SELECT 1 FROM RDB$RELATIONS WHERE RDB$RELATION_NAME = ?', [tableName]);
  return rows.length > 0;
}

/** Builds (never executes) the CREATE TABLE statement that would mirror
 * `tableName` on another connection, from LOCAL's own columns + primary key
 * -- same live-introspection spirit as GDX_SKILL_GODATAX_HUMAN7_BY_SPU's
 * Neo4j export ("never hand-map a table"), applied here to DDL instead of a
 * graph write. Deliberately mirrors columns + PK + NOT NULL only -- never
 * FKs, CHECK constraints, DEFAULTs, sequences or triggers: those can
 * reference other tables/objects in an order this single-table helper has
 * no way to get right, and a plain upsert never needs a DEFAULT or trigger
 * to behave correctly (every column is always sent explicitly). A table
 * that genuinely needs its full constraint set on the web side should get
 * it from a real migration/DDL artifact instead (see
 * 10.gdx.machine.learning/artifacts/apply_ml_results_ddl.js for that
 * pattern) -- this is a safety-net for an otherwise-missing plain table, not
 * a schema-migration tool. */
function buildCreateTableSQL(tableName, columns, primaryKey) {
  const colDefs = columns.map((c) => `${c.name} ${columnTypeDDL(c)}${c.notNull ? ' NOT NULL' : ''}`);
  // Unnamed PRIMARY KEY (Firebird auto-names the constraint) -- a hand-built
  // "PK_<table>" name can exceed Firebird 2.5's 31-byte identifier limit for
  // a long table name (e.g. PK_GDX_HNF_RELMODEL_TERM_FEATURE is 33 bytes).
  colDefs.push(`PRIMARY KEY (${primaryKey.join(', ')})`);
  return `CREATE TABLE ${tableName} (\n  ${colDefs.join(',\n  ')}\n)`;
}

module.exports = { query, listTables, describeTable, columnTypeDDL, tableExists, buildCreateTableSQL };
