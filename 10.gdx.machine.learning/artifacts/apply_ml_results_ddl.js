#!/usr/bin/env node
/**
 * Applies ml_results_model_firebird25.sql (this same folder) to an
 * already-built LOCAL Firebird database -- idempotently, object by object. Mirrors the established pattern in
 * _shared/migrations/add_id_user_student_to_gdx_psy_study/migrate.js: the
 * .sql file in this folder is the documented source of truth for a FUTURE
 * from-scratch build (e.g. 13.onboarding.env's OnBoard script); this script
 * is what brings an ALREADY-BUILT database up to date with it.
 *
 * Firebird 2.5's wire protocol has no "SET TERM" concept (that is purely an
 * isql client convenience for switching the statement delimiter so a
 * trigger body's own semicolons aren't treated as statement terminators) --
 * each CREATE TABLE/INDEX/SEQUENCE/TRIGGER below is sent as one standalone
 * statement, which is exactly what node-firebird needs; the .sql file's
 * SET TERM blocks exist only for a human (or isql) applying it by hand.
 *
 * Usage:
 *   node apply_ml_results_ddl.js [--target=local] [--dry-run]
 *
 * Connection: GDX_HUMAN_FB_* (local) environment variables. The web database
 * is never reached from here -- see GDX_SKILL_UPDATE_WEB.
 * Never hardcode credentials here.
 */

const Firebird = require('node-firebird');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../_shared/account_gate/check_account_registration');

function parseArgs(argv) {
  const args = { target: 'local', dryRun: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a.startsWith('--target=')) args.target = a.slice('--target='.length);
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

/** Runs `sql` in its own transaction, committed immediately -- each DDL
 * object is applied and committed before the next one runs, since a later
 * object (e.g. a trigger) references an earlier one (its sequence) that must
 * already be visible. */
async function execDDL(db, sql) {
  const tr = await startTransaction(db);
  try {
    await txQuery(tr, sql);
    await commit(tr);
  } catch (err) {
    await rollback(tr);
    throw err;
  }
}

async function tableExists(db, name) {
  const rows = await query(db, 'SELECT 1 FROM RDB$RELATIONS WHERE RDB$RELATION_NAME = ?', [name]);
  return rows.length > 0;
}
async function indexExists(db, name) {
  const rows = await query(db, 'SELECT 1 FROM RDB$INDICES WHERE RDB$INDEX_NAME = ?', [name]);
  return rows.length > 0;
}
async function sequenceExists(db, name) {
  const rows = await query(db, 'SELECT 1 FROM RDB$GENERATORS WHERE RDB$GENERATOR_NAME = ?', [name]);
  return rows.length > 0;
}
async function triggerExists(db, name) {
  const rows = await query(db, 'SELECT 1 FROM RDB$TRIGGERS WHERE RDB$TRIGGER_NAME = ?', [name]);
  return rows.length > 0;
}

// --- The 6 tables, in FK-safe creation order. SQL text mirrors
// ml_results_model_firebird25.sql exactly -- keep both in sync by hand if
// either changes (a from-scratch isql apply and this idempotent apply must
// always produce the same schema). ---
const TABLES = [
  {
    name: 'GDX_ML_LINK_PRED_RUN',
    sql: `CREATE TABLE GDX_ML_LINK_PRED_RUN (
  ID_RUN BIGINT NOT NULL,
  ID_STUDY BIGINT,
  STUDY_SLUG VARCHAR(120) NOT NULL,
  STUDY_TITLE VARCHAR(200),
  GENERATED_AT TIMESTAMP NOT NULL,
  EMBEDDING_METHOD VARCHAR(40) DEFAULT 'FastRP' NOT NULL,
  EMBEDDING_DIMENSIONS SMALLINT DEFAULT 32 NOT NULL,
  VARIABLE_NODE_COUNT INTEGER,
  LEVEL_NODE_COUNT INTEGER,
  VIRTUE_NODE_COUNT INTEGER,
  TOP_N SMALLINT DEFAULT 3 NOT NULL,
  SOURCE_REPORT_FILE VARCHAR(260) NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT PK_GDX_ML_LPR PRIMARY KEY (ID_RUN),
  CONSTRAINT UQ_GDX_ML_LPR_FILE UNIQUE (SOURCE_REPORT_FILE),
  CONSTRAINT FK_GDX_ML_LPR_STUDY FOREIGN KEY (ID_STUDY) REFERENCES GDX_PSY_STUDY(ID_STUDY)
)`,
  },
  {
    name: 'GDX_ML_LINK_PRED_TARGET',
    sql: `CREATE TABLE GDX_ML_LINK_PRED_TARGET (
  ID_TARGET BIGINT NOT NULL,
  ID_RUN BIGINT NOT NULL,
  TARGET_TYPE VARCHAR(10) NOT NULL,
  POSITIVE_EXAMPLE_COUNT INTEGER NOT NULL,
  NEGATIVE_EXAMPLE_COUNT INTEGER NOT NULL,
  AUCPR_TEST NUMERIC(6,4),
  AUCPR_VALIDATION_AVG NUMERIC(6,4),
  UNMAPPED_VARIABLE_COUNT INTEGER NOT NULL,
  TRAINED SMALLINT DEFAULT 1 NOT NULL,
  CONSTRAINT PK_GDX_ML_LPT PRIMARY KEY (ID_TARGET),
  CONSTRAINT UQ_GDX_ML_LPT UNIQUE (ID_RUN, TARGET_TYPE),
  CONSTRAINT FK_GDX_ML_LPT_RUN FOREIGN KEY (ID_RUN) REFERENCES GDX_ML_LINK_PRED_RUN(ID_RUN),
  CONSTRAINT CK_GDX_ML_LPT_TYPE CHECK (TARGET_TYPE IN ('LEVEL','VIRTUE')),
  CONSTRAINT CK_GDX_ML_LPT_TRAINED CHECK (TRAINED IN (0,1))
)`,
  },
  {
    name: 'GDX_ML_LINK_PRED_SUGGESTION',
    sql: `CREATE TABLE GDX_ML_LINK_PRED_SUGGESTION (
  ID_SUGGESTION BIGINT NOT NULL,
  ID_TARGET BIGINT NOT NULL,
  ID_VARIABLE BIGINT,
  VARIABLE_LABEL VARCHAR(200) NOT NULL,
  RANK_NUM SMALLINT NOT NULL,
  ID_SEPTENARY_LEVEL BIGINT,
  ID_VIRTUE BIGINT,
  CANDIDATE_LABEL VARCHAR(200) NOT NULL,
  PROBABILITY NUMERIC(9,6) NOT NULL,
  CONSTRAINT PK_GDX_ML_LPS PRIMARY KEY (ID_SUGGESTION),
  CONSTRAINT UQ_GDX_ML_LPS UNIQUE (ID_TARGET, VARIABLE_LABEL, RANK_NUM),
  CONSTRAINT FK_GDX_ML_LPS_TARGET FOREIGN KEY (ID_TARGET) REFERENCES GDX_ML_LINK_PRED_TARGET(ID_TARGET),
  CONSTRAINT FK_GDX_ML_LPS_VARIABLE FOREIGN KEY (ID_VARIABLE) REFERENCES GDX_PSY_VARIABLE(ID_VARIABLE),
  CONSTRAINT FK_GDX_ML_LPS_LEVEL FOREIGN KEY (ID_SEPTENARY_LEVEL) REFERENCES GDX_PSY_SEPTENARY_LEVEL(ID_SEPTENARY_LEVEL),
  CONSTRAINT FK_GDX_ML_LPS_VIRTUE FOREIGN KEY (ID_VIRTUE) REFERENCES GDX_VT_VIRTUE(ID_VIRTUE),
  CONSTRAINT CK_GDX_ML_LPS_RANK CHECK (RANK_NUM >= 1)
)`,
  },
  {
    name: 'GDX_ML_COMMUNITY_RUN',
    sql: `CREATE TABLE GDX_ML_COMMUNITY_RUN (
  ID_RUN BIGINT NOT NULL,
  ID_STUDY BIGINT,
  STUDY_SLUG VARCHAR(120) NOT NULL,
  STUDY_TITLE VARCHAR(200),
  GENERATED_AT TIMESTAMP NOT NULL,
  ALGORITHM VARCHAR(40) DEFAULT 'Louvain' NOT NULL,
  CROSS_CHECK_ALGORITHM VARCHAR(40) DEFAULT 'LabelPropagation' NOT NULL,
  TOTAL_NODE_COUNT INTEGER,
  NON_TRIVIAL_COMMUNITY_COUNT INTEGER,
  MATCH_COUNT INTEGER,
  SPANS_COUNT INTEGER,
  NO_LEVEL_COUNT INTEGER,
  SOURCE_REPORT_FILE VARCHAR(260) NOT NULL,
  CREATED_AT TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
  CONSTRAINT PK_GDX_ML_CDR PRIMARY KEY (ID_RUN),
  CONSTRAINT UQ_GDX_ML_CDR_FILE UNIQUE (SOURCE_REPORT_FILE),
  CONSTRAINT FK_GDX_ML_CDR_STUDY FOREIGN KEY (ID_STUDY) REFERENCES GDX_PSY_STUDY(ID_STUDY)
)`,
  },
  {
    name: 'GDX_ML_COMMUNITY',
    sql: `CREATE TABLE GDX_ML_COMMUNITY (
  ID_COMMUNITY BIGINT NOT NULL,
  ID_RUN BIGINT NOT NULL,
  COMMUNITY_LOCAL_ID INTEGER NOT NULL,
  MEMBER_COUNT INTEGER NOT NULL,
  LPA_AGREEMENT_PCT NUMERIC(5,2),
  MATCH_TYPE VARCHAR(10) NOT NULL,
  ID_SEPTENARY_LEVEL BIGINT,
  MATCHED_LEVEL_LABELS VARCHAR(300),
  CONSTRAINT PK_GDX_ML_CD PRIMARY KEY (ID_COMMUNITY),
  CONSTRAINT UQ_GDX_ML_CD UNIQUE (ID_RUN, COMMUNITY_LOCAL_ID),
  CONSTRAINT FK_GDX_ML_CD_RUN FOREIGN KEY (ID_RUN) REFERENCES GDX_ML_COMMUNITY_RUN(ID_RUN),
  CONSTRAINT FK_GDX_ML_CD_LEVEL FOREIGN KEY (ID_SEPTENARY_LEVEL) REFERENCES GDX_PSY_SEPTENARY_LEVEL(ID_SEPTENARY_LEVEL),
  CONSTRAINT CK_GDX_ML_CD_MATCH CHECK (MATCH_TYPE IN ('MATCH','SPANS','NONE'))
)`,
  },
  {
    name: 'GDX_ML_COMMUNITY_MEMBER',
    sql: `CREATE TABLE GDX_ML_COMMUNITY_MEMBER (
  ID_MEMBER BIGINT NOT NULL,
  ID_COMMUNITY BIGINT NOT NULL,
  MEMBER_TYPE VARCHAR(20) NOT NULL,
  ID_INSTRUMENT BIGINT,
  ID_VARIABLE BIGINT,
  MEMBER_LABEL VARCHAR(200) NOT NULL,
  CONSTRAINT PK_GDX_ML_CDM PRIMARY KEY (ID_MEMBER),
  CONSTRAINT UQ_GDX_ML_CDM UNIQUE (ID_COMMUNITY, MEMBER_TYPE, MEMBER_LABEL),
  CONSTRAINT FK_GDX_ML_CDM_COMMUNITY FOREIGN KEY (ID_COMMUNITY) REFERENCES GDX_ML_COMMUNITY(ID_COMMUNITY),
  CONSTRAINT FK_GDX_ML_CDM_INSTRUMENT FOREIGN KEY (ID_INSTRUMENT) REFERENCES GDX_PSY_INSTRUMENT(ID_INSTRUMENT),
  CONSTRAINT FK_GDX_ML_CDM_VARIABLE FOREIGN KEY (ID_VARIABLE) REFERENCES GDX_PSY_VARIABLE(ID_VARIABLE),
  CONSTRAINT CK_GDX_ML_CDM_TYPE CHECK (MEMBER_TYPE IN ('INSTRUMENT','VARIABLE'))
)`,
  },
];

const INDEXES = [
  { name: 'IX_GDX_ML_LPR_STUDY', sql: 'CREATE INDEX IX_GDX_ML_LPR_STUDY ON GDX_ML_LINK_PRED_RUN(ID_STUDY)' },
  { name: 'IX_GDX_ML_LPS_TARGET', sql: 'CREATE INDEX IX_GDX_ML_LPS_TARGET ON GDX_ML_LINK_PRED_SUGGESTION(ID_TARGET)' },
  { name: 'IX_GDX_ML_LPS_VARIABLE', sql: 'CREATE INDEX IX_GDX_ML_LPS_VARIABLE ON GDX_ML_LINK_PRED_SUGGESTION(ID_VARIABLE)' },
  { name: 'IX_GDX_ML_LPS_LEVEL', sql: 'CREATE INDEX IX_GDX_ML_LPS_LEVEL ON GDX_ML_LINK_PRED_SUGGESTION(ID_SEPTENARY_LEVEL)' },
  { name: 'IX_GDX_ML_LPS_VIRTUE', sql: 'CREATE INDEX IX_GDX_ML_LPS_VIRTUE ON GDX_ML_LINK_PRED_SUGGESTION(ID_VIRTUE)' },
  { name: 'IX_GDX_ML_CDR_STUDY', sql: 'CREATE INDEX IX_GDX_ML_CDR_STUDY ON GDX_ML_COMMUNITY_RUN(ID_STUDY)' },
  { name: 'IX_GDX_ML_CD_RUN', sql: 'CREATE INDEX IX_GDX_ML_CD_RUN ON GDX_ML_COMMUNITY(ID_RUN)' },
  { name: 'IX_GDX_ML_CD_LEVEL', sql: 'CREATE INDEX IX_GDX_ML_CD_LEVEL ON GDX_ML_COMMUNITY(ID_SEPTENARY_LEVEL)' },
  { name: 'IX_GDX_ML_CDM_COMMUNITY', sql: 'CREATE INDEX IX_GDX_ML_CDM_COMMUNITY ON GDX_ML_COMMUNITY_MEMBER(ID_COMMUNITY)' },
  { name: 'IX_GDX_ML_CDM_INSTRUMENT', sql: 'CREATE INDEX IX_GDX_ML_CDM_INSTRUMENT ON GDX_ML_COMMUNITY_MEMBER(ID_INSTRUMENT)' },
  { name: 'IX_GDX_ML_CDM_VARIABLE', sql: 'CREATE INDEX IX_GDX_ML_CDM_VARIABLE ON GDX_ML_COMMUNITY_MEMBER(ID_VARIABLE)' },
];

const SEQUENCES = ['SEQ_GDX_ML_LPR', 'SEQ_GDX_ML_LPT', 'SEQ_GDX_ML_LPS', 'SEQ_GDX_ML_CDR', 'SEQ_GDX_ML_CD', 'SEQ_GDX_ML_CDM'];

const TRIGGERS = [
  {
    name: 'BI_GDX_ML_LPR',
    sql: `CREATE TRIGGER BI_GDX_ML_LPR FOR GDX_ML_LINK_PRED_RUN ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_RUN IS NULL) THEN
    NEW.ID_RUN = NEXT VALUE FOR SEQ_GDX_ML_LPR;
END`,
  },
  {
    name: 'BI_GDX_ML_LPT',
    sql: `CREATE TRIGGER BI_GDX_ML_LPT FOR GDX_ML_LINK_PRED_TARGET ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_TARGET IS NULL) THEN
    NEW.ID_TARGET = NEXT VALUE FOR SEQ_GDX_ML_LPT;
END`,
  },
  {
    name: 'BI_GDX_ML_LPS',
    sql: `CREATE TRIGGER BI_GDX_ML_LPS FOR GDX_ML_LINK_PRED_SUGGESTION ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_SUGGESTION IS NULL) THEN
    NEW.ID_SUGGESTION = NEXT VALUE FOR SEQ_GDX_ML_LPS;
END`,
  },
  {
    name: 'BI_GDX_ML_CDR',
    sql: `CREATE TRIGGER BI_GDX_ML_CDR FOR GDX_ML_COMMUNITY_RUN ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_RUN IS NULL) THEN
    NEW.ID_RUN = NEXT VALUE FOR SEQ_GDX_ML_CDR;
END`,
  },
  {
    name: 'BI_GDX_ML_CD',
    sql: `CREATE TRIGGER BI_GDX_ML_CD FOR GDX_ML_COMMUNITY ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_COMMUNITY IS NULL) THEN
    NEW.ID_COMMUNITY = NEXT VALUE FOR SEQ_GDX_ML_CD;
END`,
  },
  {
    name: 'BI_GDX_ML_CDM',
    sql: `CREATE TRIGGER BI_GDX_ML_CDM FOR GDX_ML_COMMUNITY_MEMBER ACTIVE BEFORE INSERT POSITION 0 AS
BEGIN
  IF (NEW.ID_MEMBER IS NULL) THEN
    NEW.ID_MEMBER = NEXT VALUE FOR SEQ_GDX_ML_CDM;
END`,
  },
];

async function runTarget(label, options, { dryRun }) {
  console.log(`\n=== ${label} (${options.host}:${options.port}${options.database}) ===`);
  const db = await attach(options);
  try {
    for (const t of TABLES) {
      if (await tableExists(db, t.name)) {
        console.log(`  [skip] table ${t.name} already exists`);
        continue;
      }
      if (dryRun) {
        console.log(`  [would create] table ${t.name}`);
        continue;
      }
      await execDDL(db, t.sql);
      console.log(`  [created] table ${t.name}`);
    }

    for (const ix of INDEXES) {
      if (await indexExists(db, ix.name)) {
        console.log(`  [skip] index ${ix.name} already exists`);
        continue;
      }
      if (dryRun) {
        console.log(`  [would create] index ${ix.name}`);
        continue;
      }
      await execDDL(db, ix.sql);
      console.log(`  [created] index ${ix.name}`);
    }

    for (const seqName of SEQUENCES) {
      if (await sequenceExists(db, seqName)) {
        console.log(`  [skip] sequence ${seqName} already exists`);
        continue;
      }
      if (dryRun) {
        console.log(`  [would create] sequence ${seqName}`);
        continue;
      }
      await execDDL(db, `CREATE SEQUENCE ${seqName}`);
      console.log(`  [created] sequence ${seqName}`);
    }

    for (const t of TRIGGERS) {
      if (await triggerExists(db, t.name)) {
        console.log(`  [skip] trigger ${t.name} already exists`);
        continue;
      }
      if (dryRun) {
        console.log(`  [would create] trigger ${t.name}`);
        continue;
      }
      await execDDL(db, t.sql);
      console.log(`  [created] trigger ${t.name}`);
    }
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

  await runTarget('LOCAL', connectionOptions('GDX_HUMAN_FB'), args);

  console.log(args.dryRun ? '\nDry run complete -- nothing was changed.' : '\nDone.');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('ERROR:', err.message);
    process.exit(1);
  });
}
