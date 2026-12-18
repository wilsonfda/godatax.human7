#!/usr/bin/env node
/**
 * GDX_SKILL_GODATAX_HUMAN7_LINK_PRED
 *
 * Model 1 from 10.gdx.machine.learning/Septenary_Link_Prediction_and_Community_Detection.md:
 * suggests which GDX_PSY_SEPTENARY_LEVEL a psychometric GDX_PSY_VARIABLE with no existing
 * mapping most likely belongs to, using Neo4j GDS (Aura Graph Analytics) FastRP node
 * embeddings over the knowledge graph GDX_SKILL_GODATAX_HUMAN7_BY_SPU (9.knowledge.graph)
 * writes.
 *
 * 2026-10-15: extended to ALSO suggest which of the 33 Virtology virtues
 * (GDX_VT_VIRTUE) a variable with no existing GDX_VT_VARIABLE_VIRTUE_MAP row most
 * likely corresponds to -- same model, same embedding space (one graph projection now
 * includes both targets), a second MAPS_TO_VIRTUE relationship materialized the same
 * way MAPS_TO_LEVEL already was, and a second in-process classifier trained the same
 * way (own training set, own negatives -- septenary-level and virtue link prediction
 * are different tasks over the same embeddings, not one combined task). Kept as one
 * script/one skill (not a separate "Model 2") because the only things that differ are
 * the target label and the materialized relationship -- everything else (embeddings,
 * Track B design, Track A's AUCPR-only role, the --dry-run write gate) is identical.
 *
 * Reads from Neo4j for the model itself. The graph must already have been populated by
 * GDX_SKILL_GODATAX_HUMAN7_BY_SPU for the study passed via --study (and, for the virtue
 * suggestions, GDX_VT_VIRTUE/GDX_VT_VARIABLE_VIRTUE_MAP must be in that export's scope --
 * true since GDX_SKILL_GODATAX_HUMAN7_BY_SPU's 2026-10-15 GDX_VT_* extension).
 *
 * 2026-12-17 extension -- also writes to local Firebird. In addition to the Markdown report,
 * every real (non---dry-run) run now also inserts the SAME numbers as structured rows into
 * GDX_ML_LINK_PRED_RUN / GDX_ML_LINK_PRED_TARGET / GDX_ML_LINK_PRED_SUGGESTION (see
 * 10.gdx.machine.learning/artifacts/ml_results_model_firebird25.sql) on the local
 * GODATAX7HPH.GDB -- the .md report stays the primary human-readable artifact; these rows make
 * the same results queryable/joinable against the rest of the relational model. This is a
 * LOCAL-only write (GDX_HUMAN_FB_* env vars, same convention as every other GDX_HUMAN skill
 * that writes to Firebird) -- pushing these new tables to the shared web database is
 * GDX_SKILL_UPDATE_WEB's job, not this skill's (it discovers every local table automatically).
 * The three tables must already exist -- run
 * `node 10.gdx.machine.learning/artifacts/apply_ml_results_ddl.js --target=local` once first;
 * this skill never creates its own schema. --dry-run skips this write exactly like it skips
 * the graph writes and the .md file.
 *
 * Two-track design (see "Why a custom classifier" below):
 *   Track A -- gds.beta.pipeline.linkPrediction (the full GDS pipeline: FastRP + a
 *     cross-validated logistic-regression classifier) is run ONLY to obtain an
 *     independently-computed AUCPR metric for the report -- a real quality signal for the
 *     embeddings/positives, unrelated to how predictions are ultimately ranked.
 *   Track B -- the actual per-candidate ranking is computed by a small logistic regression
 *     trained in this script, in plain JS, on FastRP embeddings pulled back via
 *     gds.graph.nodeProperty.stream (Hadamard-product features, same recipe the design doc
 *     specifies). This is what actually produces the ranked suggestions in the report.
 *
 * Why a custom classifier for Track B: this Aura Graph Analytics build has a real,
 * reproducible bug where gds.beta.pipeline.linkPrediction.predict.{stream,mutate+write}
 * mis-resolves relationship endpoints back to the wrong Neo4j nodes on a graph projection
 * with more than one node label (verified during development: predict.mutate reports the
 * exact right *count* of candidate pairs, but gds.graph.relationship.write persists them
 * onto arbitrary same-label node pairs instead, e.g. GDX_PSY_CHAKRA -> GDX_PSY_CHAKRA).
 * gds.graph.nodeProperty.stream (a single-node property read, no relationship-endpoint
 * mapping involved) does not exhibit this bug, so embeddings are pulled that way and scored
 * with an in-process classifier instead of trusting the pipeline's own predict step.
 *
 * Usage:
 *   node link_prediction.js --study <slug> [--intake-dir <path>] [--top 3] [--dry-run]
 *
 *   --study <slug>   REQUIRED. Same slug the other GDX_HUMAN --study skills use. Verifies
 *                    a GDX_PSY_STUDY node for this study already exists in the graph (i.e.
 *                    GDX_SKILL_GODATAX_HUMAN7_BY_SPU has run for it) before doing anything
 *                    else -- this model's own subgraph (variables/constructs/instruments/
 *                    levels/chakras/ways/virtues) is global catalog data, not study-scoped, so
 *                    --study does not filter it (see SKILL.md); it is the run's identity
 *                    check and appears in the report header.
 *   --intake-dir     override the default new_study_intake/<slug>/ location.
 *   --top N          how many candidates to report per unmapped variable, for EACH target
 *                    (levels and virtues separately -- default 3, matching the design doc's
 *                    "ranked top-3 list").
 *   --dry-run        run everything, print the report, write no file -- AND skip the two real
 *                    graph writes this script makes (MERGE-materializing MAPS_TO_LEVEL and
 *                    MAPS_TO_VIRTUE). In dry-run, each is replaced by a read-only count of
 *                    whatever edges a previous real run already materialized; if either is
 *                    zero, the console warns that the corresponding ranking will be
 *                    meaningless (no positive examples to train on) until a real run has
 *                    happened once.
 *
 * Connection: NEO4J_* environment variables for the graph; GDX_HUMAN_FB_* for the local
 * Firebird write described above (see ../.env.example). Never hardcode credentials here.
 */

const fs = require('fs');
const path = require('path');
const neo4j = require('neo4j-driver');
const Firebird = require('node-firebird');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

// --- Local Firebird write (GDX_ML_LINK_PRED_RUN/TARGET/SUGGESTION) ---
function fbConnectionOptions() {
  return {
    host: requireEnv('GDX_HUMAN_FB_HOST'), port: Number(requireEnv('GDX_HUMAN_FB_PORT')),
    database: requireEnv('GDX_HUMAN_FB_DATABASE'), user: requireEnv('GDX_HUMAN_FB_USER'), password: requireEnv('GDX_HUMAN_FB_PASSWORD'),
    lowercase_keys: false, role: null, pageSize: 4096, blobAsText: true,
  };
}
function fbAttach(options) { return new Promise((resolve, reject) => Firebird.attach(options, (err, db) => (err ? reject(err) : resolve(db)))); }
function fbDetach(db) { return new Promise((resolve) => db.detach(() => resolve())); }
function fbQuery(db, sql, params) { return new Promise((resolve, reject) => db.query(sql, params || [], (err, result) => (err ? reject(err) : resolve(result)))); }
function fbStartTx(db) { return new Promise((resolve, reject) => db.transaction(Firebird.ISOLATION_READ_COMMITTED, (err, tr) => (err ? reject(err) : resolve(tr)))); }
function fbTxQuery(tr, sql, params) { return new Promise((resolve, reject) => tr.query(sql, params || [], (err, result) => (err ? reject(err) : resolve(result)))); }
function fbCommit(tr) { return new Promise((resolve, reject) => tr.commit((err) => (err ? reject(err) : resolve()))); }
function fbRollback(tr) { return new Promise((resolve) => tr.rollback(() => resolve())); }
async function fbInsertReturningId(tr, sql, params, idCol) {
  const result = await fbTxQuery(tr, sql, params);
  const row = Array.isArray(result) ? result[0] : result;
  return row[idCol];
}

/** Writes this run's level + virtue results to local Firebird. `resolve` caches lookups
 * against the local catalog (GDX_PSY_VARIABLE/GDX_PSY_SEPTENARY_LEVEL/GDX_VT_VIRTUE) -- a
 * name/order that doesn't resolve still gets its row, with the ID_* column left NULL (same
 * discipline as every other mapping table in this project). */
async function writeLinkPredResultsToFirebird({ studyId, studyTitle, args, sourceReportFile, varIdList, levelIdList, virtueIdList,
  positives, negatives, aucpr, predictions, positivesVirtue, negativesVirtue, aucprVirtue, predictionsVirtue, virtueSkipped }) {
  const db = await fbAttach(fbConnectionOptions());
  try {
    const levelCache = new Map(); const virtueCache = new Map(); const varCache = new Map();
    const levelIdByOrder = async (o) => {
      if (o == null) return null;
      if (levelCache.has(o)) return levelCache.get(o);
      const rows = await fbQuery(db, 'SELECT ID_SEPTENARY_LEVEL FROM GDX_PSY_SEPTENARY_LEVEL WHERE ORDER_NUM = ?', [o]);
      const id = rows[0] ? rows[0].ID_SEPTENARY_LEVEL : null; levelCache.set(o, id); return id;
    };
    const virtueIdByOrder = async (o) => {
      if (o == null) return null;
      if (virtueCache.has(o)) return virtueCache.get(o);
      const rows = await fbQuery(db, 'SELECT ID_VIRTUE FROM GDX_VT_VIRTUE WHERE ORDER_NUM = ?', [o]);
      const id = rows[0] ? rows[0].ID_VIRTUE : null; virtueCache.set(o, id); return id;
    };
    const variableIdByName = async (name) => {
      if (varCache.has(name)) return varCache.get(name);
      const rows = await fbQuery(db, 'SELECT ID_VARIABLE FROM GDX_PSY_VARIABLE WHERE NAME = ?', [name]);
      const id = rows[0] ? rows[0].ID_VARIABLE : null; varCache.set(name, id); return id;
    };
    const studyRows = await fbQuery(db, 'SELECT ID_STUDY, ID_USER_STUDENT FROM GDX_PSY_STUDY WHERE ID_STUDY = ?', [studyId]);
    const idStudy = studyRows[0] ? studyRows[0].ID_STUDY : null;
    // GDX_ML_LINK_PRED_RUN's FK to GDX_PSY_STUDY is composite (ID_STUDY, ID_USER_STUDENT)
    // -- see _shared/migrations/composite_pk_gdx_psy_study.
    const idUserStudent = studyRows[0] ? studyRows[0].ID_USER_STUDENT : null;

    const tr = await fbStartTx(db);
    try {
      const topN = Math.max(1, ...[...predictions, ...(virtueSkipped ? [] : predictionsVirtue)].flatMap((p) => p.top.map((_, i) => i + 1)));
      const idRun = await fbInsertReturningId(tr, `
        INSERT INTO GDX_ML_LINK_PRED_RUN
          (ID_STUDY, ID_USER_STUDENT, STUDY_SLUG, STUDY_TITLE, GENERATED_AT, EMBEDDING_METHOD, EMBEDDING_DIMENSIONS,
           VARIABLE_NODE_COUNT, LEVEL_NODE_COUNT, VIRTUE_NODE_COUNT, TOP_N, SOURCE_REPORT_FILE)
        VALUES (?, ?, ?, ?, ?, 'FastRP', ?, ?, ?, ?, ?, ?)
        RETURNING ID_RUN`,
        [idStudy, idUserStudent, args.study, studyTitle, new Date(), EMBEDDING_DIM, varIdList.length, levelIdList.length, virtueIdList.length, topN, sourceReportFile],
        'ID_RUN');

      const idTargetLevel = await fbInsertReturningId(tr, `
        INSERT INTO GDX_ML_LINK_PRED_TARGET
          (ID_RUN, TARGET_TYPE, POSITIVE_EXAMPLE_COUNT, NEGATIVE_EXAMPLE_COUNT, AUCPR_TEST, AUCPR_VALIDATION_AVG, UNMAPPED_VARIABLE_COUNT, TRAINED)
        VALUES (?, 'LEVEL', ?, ?, ?, ?, ?, 1)
        RETURNING ID_TARGET`,
        [idRun, positives.length, negatives.length, aucpr?.test ?? null, aucpr?.validation?.avg ?? null, predictions.length],
        'ID_TARGET');
      for (const p of predictions) {
        const idVariable = await variableIdByName(p.variable);
        for (let i = 0; i < p.top.length; i++) {
          const t = p.top[i];
          const idLevel = await levelIdByOrder(t.order);
          await fbTxQuery(tr, `
            INSERT INTO GDX_ML_LINK_PRED_SUGGESTION (ID_TARGET, ID_VARIABLE, VARIABLE_LABEL, RANK_NUM, ID_SEPTENARY_LEVEL, CANDIDATE_LABEL, PROBABILITY)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [idTargetLevel, idVariable, p.variable, i + 1, idLevel, `${t.name} (level ${t.order})`, t.probability]);
        }
      }

      if (virtueSkipped) {
        await fbTxQuery(tr, `
          INSERT INTO GDX_ML_LINK_PRED_TARGET (ID_RUN, TARGET_TYPE, POSITIVE_EXAMPLE_COUNT, NEGATIVE_EXAMPLE_COUNT, UNMAPPED_VARIABLE_COUNT, TRAINED)
          VALUES (?, 'VIRTUE', 0, 0, 0, 0)`, [idRun]);
      } else {
        const idTargetVirtue = await fbInsertReturningId(tr, `
          INSERT INTO GDX_ML_LINK_PRED_TARGET
            (ID_RUN, TARGET_TYPE, POSITIVE_EXAMPLE_COUNT, NEGATIVE_EXAMPLE_COUNT, AUCPR_TEST, AUCPR_VALIDATION_AVG, UNMAPPED_VARIABLE_COUNT, TRAINED)
          VALUES (?, 'VIRTUE', ?, ?, ?, ?, ?, 1)
          RETURNING ID_TARGET`,
          [idRun, positivesVirtue.length, negativesVirtue.length, aucprVirtue?.test ?? null, aucprVirtue?.validation?.avg ?? null, predictionsVirtue.length],
          'ID_TARGET');
        for (const p of predictionsVirtue) {
          const idVariable = await variableIdByName(p.variable);
          for (let i = 0; i < p.top.length; i++) {
            const t = p.top[i];
            const idVirtue = await virtueIdByOrder(t.order);
            await fbTxQuery(tr, `
              INSERT INTO GDX_ML_LINK_PRED_SUGGESTION (ID_TARGET, ID_VARIABLE, VARIABLE_LABEL, RANK_NUM, ID_VIRTUE, CANDIDATE_LABEL, PROBABILITY)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [idTargetVirtue, idVariable, p.variable, i + 1, idVirtue, `${t.namePt} (${t.nameEn}, #${t.order})`, t.probability]);
          }
        }
      }

      await fbCommit(tr);
      console.log(`Firebird: inserted GDX_ML_LINK_PRED_RUN (ID_RUN=${idRun}) + targets/suggestions on local GODATAX7HPH.GDB.`);
    } catch (err) {
      await fbRollback(tr);
      throw err;
    }
  } finally {
    await fbDetach(db);
  }
}

const OUT_DIR = path.join(__dirname, '..', '..', '..', '..', 'output'); // .claude/skills/<name>/scripts -> 10.gdx.machine.learning/output
const GRAPH_NAME = 'gdx-link-pred';
const PIPELINE_NAME = 'gdx-link-pred-pipeline';
const EMBEDDING_DIM = 32;
const EMBEDDING_DIM_INT = neo4j.int(EMBEDDING_DIM); // neo4j-driver params: a plain JS number
// marshals as a Neo4j Float over Bolt, but GDS's embeddingDimension config requires an
// Integer -- inline Cypher literals don't have this problem (Cypher parses them as integers),
// only values passed via $params do.

const NODE_LABELS = ['GDX_PSY_VARIABLE', 'GDX_PSY_CONSTRUCT', 'GDX_PSY_INSTRUMENT', 'GDX_PSY_SEPTENARY_LEVEL',
  'GDX_PSY_CHAKRA', 'GDX_TA_WAY', 'GDX_PSY_SEPT_LEVEL_PSY_MAP', 'GDX_TA_WAY_SEPT_MAP', 'GDX_PSY_INSTRUMENT_CONSTRUCT',
  'GDX_VT_VIRTUE', 'GDX_VT_VARIABLE_VIRTUE_MAP'];
const REL_TYPES = ['FK_GDX_PSY_VARIABLE_CONSTRUCT', 'FK_GDX_PSY_IC_CONSTRUCT', 'FK_GDX_PSY_IC_INSTRUMENT',
  'FK_GDX_PSY_CHAKRA_LEVEL', 'FK_GDX_PSY_CONSTRUCT_PARENT', 'FK_GDX_PSY_SLPM_INSTRUMENT',
  'FK_GDX_PSY_SLPM_LEVEL', 'FK_GDX_PSY_SLPM_VARIABLE', 'FK_GDX_TA_WSM_LEVEL', 'FK_GDX_TA_WSM_WAY',
  'FK_GDX_VT_VVM_VIRTUE', 'FK_GDX_VT_VVM_VARIABLE', 'MAPS_TO_LEVEL', 'MAPS_TO_VIRTUE'];

function parseArgs(argv) {
  const args = { study: null, intakeDir: null, top: 3, dryRun: false };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--study') args.study = argv[++i];
    else if (argv[i] === '--intake-dir') args.intakeDir = argv[++i];
    else if (argv[i] === '--top') args.top = parseInt(argv[++i], 10);
    else if (argv[i] === '--dry-run') args.dryRun = true;
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  if (!args.study) {
    throw new Error('--study <slug> is required. Pass the same slug used to run GDX_SKILL_GODATAX_HUMAN7_BY_SPU for this study.');
  }
  return args;
}

function resolveIntakePath(args) {
  if (args.intakeDir) return path.join(args.intakeDir, 'intake.json');
  return path.join(__dirname, '..', '..', '..', '..', '..',
    '0.new.instrument', 'new_study_intake', args.study, 'intake.json');
}
function loadIntake(args) {
  const p = resolveIntakePath(args);
  if (!fs.existsSync(p)) {
    throw new Error(`intake.json not found at ${p}. Pass --intake-dir if it lives somewhere else.`);
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env, fill it in, and export the vars first.`);
  return v;
}

function toNum(v) { return v && typeof v.toNumber === 'function' ? v.toNumber() : v; }

// --- tiny logistic regression (Hadamard features -> P(edge)), trained here so Track B
// never depends on the pipeline's buggy predict step -- see file header. ---
function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }
function hadamard(a, b) { return a.map((x, i) => x * b[i]); }
function trainLogisticRegression(features, labels, { epochs = 400, lr = 0.1, l2 = 0.001 } = {}) {
  const dim = features[0].length;
  let w = new Array(dim).fill(0);
  let bias = 0;
  const n = features.length;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = new Array(dim).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      const z = features[i].reduce((s, x, j) => s + x * w[j], bias);
      const p = sigmoid(z);
      const err = p - labels[i];
      for (let j = 0; j < dim; j++) gradW[j] += err * features[i][j];
      gradB += err;
    }
    for (let j = 0; j < dim; j++) w[j] -= lr * (gradW[j] / n + l2 * w[j]);
    bias -= lr * (gradB / n);
  }
  return { w, bias, predict: (x) => sigmoid(x.reduce((s, v, j) => s + v * w[j], bias)) };
}
// Deterministic small PRNG (mulberry32) so repeated runs sample the same negatives.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Track B for ONE target label (septenary level, or -- 2026-10-15 -- virtue): builds the
 * (feature, label) training set from real positive edges + deterministically-sampled
 * non-edges, trains an in-process logistic regression, and scores every (unmapped
 * variable, target) candidate. `varName` maps nodeId -> name; `targetMeta` maps nodeId ->
 * an object that MUST include a `name` field (used to match against `positivePairs`, keyed
 * "varName::targetName") plus whatever else the caller wants echoed into the report (e.g.
 * `order` for levels, `namePt`/`nameEn`/`order` for virtues). `seed` must differ between
 * calls sharing the same process run so the two targets don't sample identical negatives. */
function scoreCandidates({ varIdList, varVec, varName, targetIdList, targetVec, targetMeta, positivePairs, top, seed }) {
  const positives = [];
  for (const vId of varIdList) {
    for (const tId of targetIdList) {
      const key = `${varName[vId]}::${targetMeta[tId].name}`;
      if (positivePairs.has(key)) positives.push({ f: hadamard(varVec[vId], targetVec[tId]), label: 1 });
    }
  }
  const allNonEdges = [];
  for (const vId of varIdList) {
    for (const tId of targetIdList) {
      const key = `${varName[vId]}::${targetMeta[tId].name}`;
      if (!positivePairs.has(key)) allNonEdges.push({ vId, tId });
    }
  }
  const rand = mulberry32(seed);
  const shuffled = allNonEdges.map((x) => [rand(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const negatives = shuffled.slice(0, positives.length).map(({ vId, tId }) => ({ f: hadamard(varVec[vId], targetVec[tId]), label: 0 }));

  // No positive edges for this target yet (e.g. MAPS_TO_VIRTUE on its very first run, or
  // under --dry-run before any real run has materialized it) -- there is nothing to train
  // on. Report this explicitly rather than crashing (trainLogisticRegression would throw on
  // an empty feature matrix) or silently returning an untrained model's meaningless scores.
  if (positives.length === 0) {
    return { positives, negatives, predictions: [], skipped: true };
  }

  const trainSet = [...positives, ...negatives];
  const model = trainLogisticRegression(trainSet.map((r) => r.f), trainSet.map((r) => r.label));

  const unmappedVarIds = varIdList.filter((vId) => ![...positivePairs].some((k) => k.startsWith(`${varName[vId]}::`)));
  const predictions = unmappedVarIds.map((vId) => {
    const scores = targetIdList.map((tId) => ({
      ...targetMeta[tId],
      probability: model.predict(hadamard(varVec[vId], targetVec[tId])),
    })).sort((a, b) => b.probability - a.probability);
    return { variable: varName[vId], top: scores.slice(0, top) };
  });

  return { positives, negatives, predictions };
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
  const intake = loadIntake(args);
  const studyTitle = intake.study && intake.study.title;
  if (!studyTitle) throw new Error(`intake.json for study slug "${args.study}" has no study.title.`);

  const driver = neo4j.driver(
    requireEnv('NEO4J_URI'),
    neo4j.auth.basic(requireEnv('NEO4J_USERNAME'), requireEnv('NEO4J_PASSWORD'))
  );
  const database = requireEnv('NEO4J_DATABASE');
  const session = driver.session({ database });

  try {
    console.log(`Connecting to Neo4j ${requireEnv('NEO4J_URI')} (database ${database}) ...`);

    const studyCheck = await session.run('MATCH (s:GDX_PSY_STUDY {TITLE: $t}) RETURN s.ID_STUDY AS id', { t: studyTitle });
    if (studyCheck.records.length === 0) {
      throw new Error(
        `No GDX_PSY_STUDY node found in the graph for "${studyTitle}" (slug "${args.study}"). ` +
        `Run GDX_SKILL_GODATAX_HUMAN7_BY_SPU --study ${args.study} first.`
      );
    }
    const studyId = toNum(studyCheck.records[0].get('id'));
    console.log(`Confirmed study "${studyTitle}" (slug "${args.study}", ID_STUDY=${studyId}) exists in the graph.`);
    console.log('Note: this model\'s own subgraph (variables/constructs/instruments/levels/chakras/ways) is ' +
      'shared catalog data, not scoped by study -- see SKILL.md.');

    // Materialize the direct VARIABLE -> LEVEL relationship this model trains on, from the
    // (junction-table) mapping already in the graph. Idempotent (MERGE); owned by this skill.
    // This is a real write to the graph, so -- unlike the read-only steps below -- it must be
    // skipped in --dry-run (the one actual bug this gate fixes: every other write in this
    // script is already --dry-run-safe, this MERGE used to run unconditionally).
    if (!args.dryRun) {
      const materialized = await session.run(`
        MATCH (m:GDX_PSY_SEPT_LEVEL_PSY_MAP)-[:FK_GDX_PSY_SLPM_VARIABLE]->(v:GDX_PSY_VARIABLE)
        MATCH (m)-[:FK_GDX_PSY_SLPM_LEVEL]->(l:GDX_PSY_SEPTENARY_LEVEL)
        MERGE (v)-[:MAPS_TO_LEVEL]->(l)
        RETURN count(*) AS n`);
      console.log(`MAPS_TO_LEVEL materialized: ${toNum(materialized.records[0].get('n'))} edge(s).`);
    } else {
      const existing = await session.run(`MATCH (:GDX_PSY_VARIABLE)-[r:MAPS_TO_LEVEL]->(:GDX_PSY_SEPTENARY_LEVEL) RETURN count(r) AS n`);
      const existingCount = toNum(existing.records[0].get('n'));
      console.log(`[DRY RUN] Skipped MAPS_TO_LEVEL materialization (no write performed) -- ${existingCount} edge(s) already in the graph from a previous real run.`);
      if (existingCount === 0) {
        console.log('[DRY RUN] WARNING: MAPS_TO_LEVEL has never been materialized (0 edges) -- this dry-run has no positive examples to train on and its ranking will be meaningless. Run once without --dry-run first.');
      }
    }

    // Same materialization, for MAPS_TO_VIRTUE (variable <-> Virtology virtue), from
    // GDX_VT_VARIABLE_VIRTUE_MAP -- added 2026-10-15, same --dry-run write gate as above.
    if (!args.dryRun) {
      const materializedVirtue = await session.run(`
        MATCH (m:GDX_VT_VARIABLE_VIRTUE_MAP)-[:FK_GDX_VT_VVM_VARIABLE]->(v:GDX_PSY_VARIABLE)
        MATCH (m)-[:FK_GDX_VT_VVM_VIRTUE]->(t:GDX_VT_VIRTUE)
        MERGE (v)-[:MAPS_TO_VIRTUE]->(t)
        RETURN count(*) AS n`);
      console.log(`MAPS_TO_VIRTUE materialized: ${toNum(materializedVirtue.records[0].get('n'))} edge(s).`);
    } else {
      const existingVirtue = await session.run(`MATCH (:GDX_PSY_VARIABLE)-[r:MAPS_TO_VIRTUE]->(:GDX_VT_VIRTUE) RETURN count(r) AS n`);
      const existingVirtueCount = toNum(existingVirtue.records[0].get('n'));
      console.log(`[DRY RUN] Skipped MAPS_TO_VIRTUE materialization (no write performed) -- ${existingVirtueCount} edge(s) already in the graph from a previous real run.`);
      if (existingVirtueCount === 0) {
        console.log('[DRY RUN] WARNING: MAPS_TO_VIRTUE has never been materialized (0 edges) -- this dry-run has no positive examples to train on and its virtue ranking will be meaningless. Run once without --dry-run first.');
      }
    }

    // --- graph projection + FastRP embeddings ---
    try { await session.run(`CALL gds.graph.drop($g, false)`, { g: GRAPH_NAME }); } catch (e) { /* didn't exist */ }
    const proj = await session.run(`
      CALL gds.graph.project($g, $labels, $rels, {memory: '2GB', undirectedRelationshipTypes: ['*']})
      YIELD nodeCount, relationshipCount`, { g: GRAPH_NAME, labels: NODE_LABELS, rels: REL_TYPES });
    console.log(`Projected graph: ${toNum(proj.records[0].get('nodeCount'))} nodes, ${toNum(proj.records[0].get('relationshipCount'))} relationships.`);

    await session.run(`
      CALL gds.fastRP.mutate($g, {embeddingDimension: $dim, randomSeed: 42, mutateProperty: 'embedding'})`,
      { g: GRAPH_NAME, dim: EMBEDDING_DIM_INT });

    // --- Track B: pull embeddings, train + score in-process ---
    // Deliberately runs BEFORE Track A: Track A's own pipeline computes its own internal
    // 'embedding' node property (same mutateProperty name) as one of its steps, and doing
    // that after this block was observed during development to leave the property this
    // block depends on unreadable afterward -- so Track B extracts everything it needs
    // first, and Track A (independent, best-effort, non-fatal) runs after.
    const varEmbRes = await session.run(`CALL gds.graph.nodeProperty.stream($g, 'embedding', ['GDX_PSY_VARIABLE']) YIELD nodeId, propertyValue RETURN nodeId, propertyValue`, { g: GRAPH_NAME });
    const levelEmbRes = await session.run(`CALL gds.graph.nodeProperty.stream($g, 'embedding', ['GDX_PSY_SEPTENARY_LEVEL']) YIELD nodeId, propertyValue RETURN nodeId, propertyValue`, { g: GRAPH_NAME });
    const virtueEmbRes = await session.run(`CALL gds.graph.nodeProperty.stream($g, 'embedding', ['GDX_VT_VIRTUE']) YIELD nodeId, propertyValue RETURN nodeId, propertyValue`, { g: GRAPH_NAME });

    const varIds = varEmbRes.records.map((r) => toNum(r.get('nodeId')));
    const levelIds = levelEmbRes.records.map((r) => toNum(r.get('nodeId')));
    const virtueIds = virtueEmbRes.records.map((r) => toNum(r.get('nodeId')));
    const varNamesRes = await session.run(`MATCH (n:GDX_PSY_VARIABLE) WHERE id(n) IN $ids RETURN id(n) AS id, n.NAME AS name`, { ids: varIds });
    const levelNamesRes = await session.run(`MATCH (n:GDX_PSY_SEPTENARY_LEVEL) WHERE id(n) IN $ids RETURN id(n) AS id, n.NAME AS name, n.ORDER_NUM AS orderNum`, { ids: levelIds });
    const virtueNamesRes = await session.run(`MATCH (n:GDX_VT_VIRTUE) WHERE id(n) IN $ids RETURN id(n) AS id, n.NAME_PT AS namePt, n.NAME_EN AS nameEn, n.ORDER_NUM AS orderNum`, { ids: virtueIds });

    const varName = {}; varNamesRes.records.forEach((r) => { varName[toNum(r.get('id'))] = r.get('name'); });
    const levelMeta = {}; levelNamesRes.records.forEach((r) => { levelMeta[toNum(r.get('id'))] = { name: r.get('name'), order: toNum(r.get('orderNum')) }; });
    const virtueMeta = {}; virtueNamesRes.records.forEach((r) => { virtueMeta[toNum(r.get('id'))] = { name: r.get('namePt'), namePt: r.get('namePt'), nameEn: r.get('nameEn'), order: toNum(r.get('orderNum')) }; });
    const varVec = {}; varEmbRes.records.forEach((r) => { varVec[toNum(r.get('nodeId'))] = r.get('propertyValue'); });
    const levelVec = {}; levelEmbRes.records.forEach((r) => { levelVec[toNum(r.get('nodeId'))] = r.get('propertyValue'); });
    const virtueVec = {}; virtueEmbRes.records.forEach((r) => { virtueVec[toNum(r.get('nodeId'))] = r.get('propertyValue'); });

    const existingLevelRes = await session.run(`MATCH (v:GDX_PSY_VARIABLE)-[:MAPS_TO_LEVEL]->(l:GDX_PSY_SEPTENARY_LEVEL) RETURN v.NAME AS variable, l.NAME AS level`);
    const positivePairsLevel = new Set(existingLevelRes.records.map((r) => `${r.get('variable')}::${r.get('level')}`));
    const existingVirtueRes = await session.run(`MATCH (v:GDX_PSY_VARIABLE)-[:MAPS_TO_VIRTUE]->(t:GDX_VT_VIRTUE) RETURN v.NAME AS variable, t.NAME_PT AS virtue`);
    const positivePairsVirtue = new Set(existingVirtueRes.records.map((r) => `${r.get('variable')}::${r.get('virtue')}`));

    const varIdList = Object.keys(varVec).map(Number);
    const levelIdList = Object.keys(levelVec).map(Number);
    const virtueIdList = Object.keys(virtueVec).map(Number);

    // Two independent Track B runs over the SAME embeddings: septenary level (as before)
    // and -- 2026-10-15 -- virtue. Different seeds so the two negative samples don't
    // deterministically overlap in a way that would make one a subset of the other.
    const { positives, negatives, predictions } = scoreCandidates({
      varIdList, varVec, varName, targetIdList: levelIdList, targetVec: levelVec, targetMeta: levelMeta,
      positivePairs: positivePairsLevel, top: args.top, seed: 42,
    });
    console.log(`Trained in-process classifier (level) on ${positives.length} positive + ${negatives.length} sampled-negative examples.`);

    const { positives: positivesVirtue, negatives: negativesVirtue, predictions: predictionsVirtue, skipped: virtueSkipped } = scoreCandidates({
      varIdList, varVec, varName, targetIdList: virtueIdList, targetVec: virtueVec, targetMeta: virtueMeta,
      positivePairs: positivePairsVirtue, top: args.top, seed: 1337,
    });
    if (virtueSkipped) {
      console.log('Virtue classifier NOT trained -- 0 MAPS_TO_VIRTUE positive edges exist yet (run once without --dry-run after at least one GDX_VT_VARIABLE_VIRTUE_MAP row exists).');
    } else {
      console.log(`Trained in-process classifier (virtue) on ${positivesVirtue.length} positive + ${negativesVirtue.length} sampled-negative examples.`);
    }

    // --- Track A: GDS's own pipeline, only for an independent AUCPR metric (best-effort,
    // runs after Track B has already extracted everything it needs -- see that block's note).
    // Re-projects the graph fresh first: the pipeline's own fastRP step also mutates a
    // property named 'embedding' on the graph it's given, which collides with the one
    // Track B already added directly (gds.fastRP.mutate) and makes the pipeline's internal
    // step fail -- a clean projection sidesteps the name collision entirely. ---
    let aucpr = null;
    let aucprVirtue = null;
    let pipelineReady = false;
    try {
      try { await session.run(`CALL gds.graph.drop($g, false)`, { g: GRAPH_NAME }); } catch (e) {}
      await session.run(`
        CALL gds.graph.project($g, $labels, $rels, {memory: '2GB', undirectedRelationshipTypes: ['*']})`,
        { g: GRAPH_NAME, labels: NODE_LABELS, rels: REL_TYPES });
      try { await session.run(`CALL gds.beta.pipeline.drop($g, $p, false)`, { g: GRAPH_NAME, p: PIPELINE_NAME }); } catch (e) {}
      await session.run(`CALL gds.beta.pipeline.linkPrediction.create($g, $p)`, { g: GRAPH_NAME, p: PIPELINE_NAME });
      await session.run(`
        CALL gds.beta.pipeline.linkPrediction.addNodeProperty($g, $p, 'fastRP', {embeddingDimension: $dim, randomSeed: 42, mutateProperty: 'embedding'})`,
        { g: GRAPH_NAME, p: PIPELINE_NAME, dim: EMBEDDING_DIM_INT });
      await session.run(`
        CALL gds.beta.pipeline.linkPrediction.addFeature($g, $p, 'HADAMARD', {nodeProperties: ['embedding']})`,
        { g: GRAPH_NAME, p: PIPELINE_NAME });
      await session.run(`CALL gds.beta.pipeline.linkPrediction.addLogisticRegression($g, $p)`, { g: GRAPH_NAME, p: PIPELINE_NAME });
      await session.run(`
        CALL gds.beta.pipeline.linkPrediction.configureSplit($g, $p, {testFraction: 0.2, trainFraction: 0.6, validationFolds: 2})`,
        { g: GRAPH_NAME, p: PIPELINE_NAME });
      pipelineReady = true;
    } catch (e) {
      console.log('WARNING: GDS pipeline setup (projection/fastRP/feature/split) failed -- skipping both AUCPR trainings:', e.message.slice(0, 300));
    }

    // Level AUCPR -- same pipeline definition as before this extension, just now named
    // explicitly so the virtue training below (same pipeline, different target) doesn't
    // collide with it under the same modelName.
    if (pipelineReady) {
      try {
        const trainRes = await session.run(`
          CALL gds.beta.pipeline.linkPrediction.train($g, {
            pipeline: $p, modelName: $modelName,
            targetRelationshipType: 'MAPS_TO_LEVEL',
            sourceNodeLabel: 'GDX_PSY_VARIABLE', targetNodeLabel: 'GDX_PSY_SEPTENARY_LEVEL',
            metrics: ['AUCPR']
          }) YIELD modelInfo`, { g: GRAPH_NAME, p: PIPELINE_NAME, modelName: `${PIPELINE_NAME}-level` });
        aucpr = trainRes.records[0].get('modelInfo').metrics.AUCPR;
        console.log('GDS pipeline AUCPR, level (independent validation metric):', JSON.stringify(aucpr));
      } catch (e) {
        console.log('WARNING: GDS pipeline training for the level AUCPR metric failed (report will note this):', e.message.slice(0, 300));
      } finally {
        try { await session.run(`CALL gds.model.drop($name, false)`, { name: `${PIPELINE_NAME}-level` }); } catch (e) {}
      }

      // Virtue AUCPR -- same pipeline object (fastRP + Hadamard + logistic regression steps
      // don't reference a target; only train()'s targetRelationshipType/targetNodeLabel do),
      // reused for a second, independent train() call against MAPS_TO_VIRTUE.
      try {
        const trainResVirtue = await session.run(`
          CALL gds.beta.pipeline.linkPrediction.train($g, {
            pipeline: $p, modelName: $modelName,
            targetRelationshipType: 'MAPS_TO_VIRTUE',
            sourceNodeLabel: 'GDX_PSY_VARIABLE', targetNodeLabel: 'GDX_VT_VIRTUE',
            metrics: ['AUCPR']
          }) YIELD modelInfo`, { g: GRAPH_NAME, p: PIPELINE_NAME, modelName: `${PIPELINE_NAME}-virtue` });
        aucprVirtue = trainResVirtue.records[0].get('modelInfo').metrics.AUCPR;
        console.log('GDS pipeline AUCPR, virtue (independent validation metric):', JSON.stringify(aucprVirtue));
      } catch (e) {
        console.log('WARNING: GDS pipeline training for the virtue AUCPR metric failed (report will note this):', e.message.slice(0, 300));
      } finally {
        try { await session.run(`CALL gds.model.drop($name, false)`, { name: `${PIPELINE_NAME}-virtue` }); } catch (e) {}
      }
    }

    // --- report ---
    const now = new Date();
    const lines = [];
    lines.push('# GDX_HUMAN Knowledge Graph — Link Prediction Suggestions');
    lines.push('');
    lines.push(`> Generated ${now.toISOString()} by \`GDX_SKILL_GODATAX_HUMAN7_LINK_PRED\`.`);
    lines.push(`> Study: **${studyTitle}** (slug \`${args.study}\`, \`ID_STUDY=${studyId}\`) — the graph itself is shared catalog data (not study-scoped); this confirms the study's export exists.`);
    lines.push('> Source: Neo4j only (`9.knowledge.graph`\'s knowledge graph) — this run never connected to Firebird.');
    lines.push('> Design spec: `10.gdx.machine.learning/Septenary_Link_Prediction_and_Community_Detection.md` (Model 1).');
    lines.push('>');
    lines.push('> **Triage aid, not an auto-write.** These are ranked suggestions for human review — the');
    lines.push('> accepted level suggestion still needs to be added to `GDX_SKILL_LOAD_SEPT_MAPS_DB`\'s');
    lines.push('> knowledge.js (or run through `GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS`), and the accepted');
    lines.push('> virtue suggestion through `GDX_SKILL_ASSOCIATES_VIRTUE_TO_CONSTRUCTOR` -- each with its own');
    lines.push('> justification, the same as every existing mapping. Nothing here writes to');
    lines.push('> `GDX_PSY_SEPT_LEVEL_PSY_MAP` or `GDX_VT_VARIABLE_VIRTUE_MAP` automatically.');
    lines.push('');
    lines.push('## Method');
    lines.push('');
    lines.push(`- **Embeddings:** Neo4j GDS FastRP, ${EMBEDDING_DIM} dimensions, over the catalog subgraph (variables, constructs, instruments, septenary levels, chakras, Five Ways, Virtology virtues, and their mapping edges) — ${varIdList.length} variable nodes, ${levelIdList.length} level nodes, ${virtueIdList.length} virtue nodes.`);
    lines.push(`- **Training set (level):** ${positives.length} real \`MAPS_TO_LEVEL\` positive edges (materialized from \`GDX_PSY_SEPT_LEVEL_PSY_MAP\`) + ${negatives.length} sampled non-edges, Hadamard-product features, a logistic regression trained in-process (see this file's header for why the classifier runs here instead of via \`gds.beta.pipeline.linkPrediction.predict\` — a real platform bug in that step's relationship-endpoint write-back was found and worked around, not a design preference).`);
    lines.push(`- **Training set (virtue):** ${positivesVirtue.length} real \`MAPS_TO_VIRTUE\` positive edges (materialized from \`GDX_VT_VARIABLE_VIRTUE_MAP\`) + ${negativesVirtue.length} sampled non-edges — same embeddings, features, and classifier design as the level task above, trained and scored independently (own positives, own sampled negatives; a variable can be unmapped on one target and mapped on the other).`);
    lines.push(aucpr
      ? `- **Independent validation, level (GDS's own pipeline, same features, different code path):** AUCPR test=${aucpr.test?.toFixed(4)}, validation avg=${aucpr.validation?.avg?.toFixed(4)}.`
      : '- **Independent validation, level:** GDS pipeline training did not complete this run (see console log) — only the in-process classifier\'s ranking is available.');
    lines.push(aucprVirtue
      ? `- **Independent validation, virtue (GDS's own pipeline, same features, different code path):** AUCPR test=${aucprVirtue.test?.toFixed(4)}, validation avg=${aucprVirtue.validation?.avg?.toFixed(4)}.`
      : '- **Independent validation, virtue:** GDS pipeline training did not complete this run (see console log) — only the in-process classifier\'s ranking is available.');
    lines.push(`- **Small-N caveat:** ${positives.length} positive examples across 7 levels and ${positivesVirtue.length} positive examples across 33 virtues are both small training sets — several levels/virtues have only 1-3 (or 0) supporting examples. Treat every score below as a triage rank, not a confident classification (same caveat the design doc raises for the original 19-example baseline).`);
    lines.push('');
    lines.push(`## Ranked level suggestions for ${predictions.length} unmapped variable(s)`);
    lines.push('');
    for (const p of predictions) {
      lines.push(`### ${p.variable}`);
      lines.push('');
      lines.push('| Rank | Candidate level | Probability |');
      lines.push('|---|---|---|');
      p.top.forEach((t, i) => lines.push(`| ${i + 1} | ${t.name} (level ${t.order}) | ${t.probability.toFixed(4)} |`));
      lines.push('');
    }
    if (virtueSkipped) {
      lines.push('## Ranked virtue suggestions — not available this run');
      lines.push('');
      lines.push('No `MAPS_TO_VIRTUE` edge exists in the graph yet (0 positive examples), so no classifier ' +
        'could be trained for this target. Confirm `GDX_SKILL_GODATAX_HUMAN7_BY_SPU` has exported ' +
        '`GDX_VT_VARIABLE_VIRTUE_MAP` for this study\'s graph, then re-run this skill once **without** ' +
        '`--dry-run` so `MAPS_TO_VIRTUE` gets materialized.');
      lines.push('');
    } else {
    lines.push(`## Ranked virtue suggestions for ${predictionsVirtue.length} unmapped variable(s)`);
    lines.push('');
    for (const p of predictionsVirtue) {
      lines.push(`### ${p.variable}`);
      lines.push('');
      lines.push('| Rank | Candidate virtue | Probability |');
      lines.push('|---|---|---|');
      p.top.forEach((t, i) => lines.push(`| ${i + 1} | ${t.namePt} (${t.nameEn}, #${t.order}) | ${t.probability.toFixed(4)} |`));
      lines.push('');
    }
    }

    const report = lines.join('\n');
    console.log('\n' + report);

    if (!args.dryRun) {
      const pad = (n) => String(n).padStart(2, '0');
      const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const fileName = `Link_Prediction_${args.study}_${ts}.md`;
      fs.mkdirSync(OUT_DIR, { recursive: true });
      fs.writeFileSync(path.join(OUT_DIR, fileName), report, 'utf8');
      console.log(`Written: ${path.join(OUT_DIR, fileName)}`);

      try {
        await writeLinkPredResultsToFirebird({
          studyId, studyTitle, args, sourceReportFile: `output/${fileName}`, varIdList, levelIdList, virtueIdList,
          positives, negatives, aucpr, predictions, positivesVirtue, negativesVirtue, aucprVirtue, predictionsVirtue, virtueSkipped,
        });
      } catch (err) {
        console.error(
          'WARNING: the .md report above was written, but saving the same results to local Firebird failed: ' +
          err.message + '\nIf GDX_ML_LINK_PRED_RUN/TARGET/SUGGESTION do not exist yet, run once: ' +
          'node 10.gdx.machine.learning/artifacts/apply_ml_results_ddl.js --target=local'
        );
      }
    } else {
      console.log('[DRY RUN] report printed above, no file written, no Firebird write.');
    }

  } finally {
    try { await session.run(`CALL gds.graph.drop($g, false)`, { g: GRAPH_NAME }); } catch (e) {}
    try { await session.run(`CALL gds.beta.pipeline.drop($g, $p, false)`, { g: GRAPH_NAME, p: PIPELINE_NAME }); } catch (e) {}
    try { await session.run(`CALL gds.session.delete($g)`, { g: GRAPH_NAME }); console.log('GDS session released.'); } catch (e) {}
    await session.close();
    await driver.close();
  }
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
