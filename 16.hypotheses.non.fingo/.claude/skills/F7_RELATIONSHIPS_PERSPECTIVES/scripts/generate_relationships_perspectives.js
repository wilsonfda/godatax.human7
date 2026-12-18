#!/usr/bin/env node
/**
 * F7_RELATIONSHIPS_PERSPECTIVES
 *
 * Implements this folder's F7 layer: three regression formulations combining real per-person
 * perspective composite scores into one real outcome, plus a permanent, schema-enforced
 * acknowledgment that the Knowledge Graph (folder 9) is already this project's own real
 * integration mechanism (section 11's own G=(V,E), A) -- this module never rebuilds that graph.
 *
 *   y = b0 + b1*Psi + b2*Phi + ... + e              ADDITIVE_LINEAR          (really fit)
 *   y = b0 + b1*Psi + b2*Phi + b12*(Psi*Phi) + e      LINEAR_WITH_INTERACTION  (fit iff >=2 real
 *                                                                              perspectives qualify)
 *   y(t) = f_theta[Psi,Phi,N,B,A,C,E,M,t]              GENERAL_NONLINEAR        (never fit -- see
 *                                                                              SKILL.md for why)
 *
 * A perspective's own composite score is the mean of its own real, already-frozen z(t) values for
 * a person (never the outcome's own features), across whichever of this run's candidate features
 * belong to that perspective. A perspective only becomes a predictor when more than
 * --min-persons (default 1, i.e. requires >=2) real, complete-case persons have it -- below that,
 * it is excluded and the exclusion is recorded in MODEL_SCOPE_NOTE, never padded or imputed.
 *
 * Writes GDX_HNF_RELMODEL_RUN/RUN_FEATURE(Y)/TERM/TERM_FEATURE/VALUE (see
 * ../../../hypotheses_non_fingo_relationships_perspectives_model_firebird25.sql). Every run's own
 * RELATION_KIND is schema-CHECKed to always be 'STATISTICAL_ASSOCIATION' -- never a cause, never a
 * philosophical interpretation.
 *
 * Usage:
 *   node generate_relationships_perspectives.js --study <slug> --outcome-feature <code,code,...>
 *     [--run-id <id>] [--feature <code-substring>] [--min-persons <n>]
 *     [--intake-dir <path>] [--dry-run] [--sample]
 *
 *   --study <slug>              REQUIRED outside --sample. Same slug F1/F4/F6/F7 use.
 *   --outcome-feature <codes>    REQUIRED outside --sample. Comma-separated, exact
 *                                GDX_HNF_FEATURE_DICTIONARY.FEATURE_CODE values composing the real
 *                                outcome y (its own mean of real z-scores). Never defaulted --
 *                                choosing the outcome is a substantive modeling decision.
 *   --run-id <id>                optional. A specific GDX_HNF_FEATURE_SPACE_RUN.ID_RUN (must be
 *                                ZSCORE) instead of the study's latest.
 *   --feature <text>             optional. Only candidate PREDICTOR features whose FEATURE_CODE
 *                                contains this text (case-insensitive) are considered -- the
 *                                outcome's own features are always excluded from the predictor
 *                                pool regardless of this filter.
 *   --min-persons <n>            optional, default 1 (a perspective qualifies as a predictor only
 *                                when MORE than this many real, complete-case persons have it --
 *                                the bare minimum is >=2, needed for a variance to be defined at
 *                                all; raising this is a legitimate, explicit, stricter choice).
 *   --intake-dir <path>          optional override of the default new_study_intake/<slug>/
 *                                location.
 *   --dry-run                     computes all three model variants and logs them, writing no row.
 *   --sample                      runs the worked numeric example below on small,
 *                                explicitly-labeled synthetic data -- never connects to Firebird,
 *                                never writes anything.
 *
 * Connection (real mode): entirely from environment variables (see ../.env.example). Never
 * hardcode credentials here.
 */

const fs = require('fs');
const path = require('path');
const Firebird = require('node-firebird');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

/** This layer's own permanent, fixed explanation for why GDX_HNF_RELMODEL_RUN never records a
 * real fit against MODEL_KIND='GENERAL_NONLINEAR'. */
const GENERAL_NONLINEAR_NOTE =
  'y(t) = f_theta[Psi,Phi,N,B,A,C,E,M,t] names a FAMILY of flexible functions (a neural network, ' +
  'a generalized additive model, ...), not a specific, already-defined formula -- the document ' +
  "itself states the function must still be defined, estimated and validated. Choosing a family, " +
  'fitting it and validating it is a separate, later decision this module does not make on this ' +
  "project's behalf; doing so here without that decision would be exactly the kind of fabricated " +
  'result this project\'s own "never invent missing data" rule forbids. This run therefore never ' +
  'records a fit against this model kind.';

function parseArgs(argv) {
  const args = { study: null, outcomeFeature: null, runId: null, feature: null, minPersons: 1, intakeDir: null, dryRun: false, sample: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--sample') args.sample = true;
    else if (a === '--study') args.study = argv[++i];
    else if (a === '--outcome-feature') args.outcomeFeature = argv[++i];
    else if (a === '--run-id') args.runId = parseInt(argv[++i], 10);
    else if (a === '--feature') args.feature = argv[++i];
    else if (a === '--min-persons') args.minPersons = parseInt(argv[++i], 10);
    else if (a === '--intake-dir') args.intakeDir = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.sample) {
    if (!args.study) throw new Error('--study <slug> is required (same slug F1/F4/F6/F7 use), unless --sample is passed.');
    if (!args.outcomeFeature) throw new Error('--outcome-feature <code,code,...> is required, unless --sample is passed -- this script never defaults the outcome.');
    if (!Number.isInteger(args.minPersons) || args.minPersons < 1) throw new Error('--min-persons must be a positive integer (a perspective qualifies when MORE than this many persons have it).');
  }
  return args;
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env, fill it in, and ` +
      `export the vars before running this script (or pass --sample to print the worked numeric ` +
      `example with no database connection).`
    );
  }
  return v;
}

function connect(options) {
  return new Promise((resolve, reject) => {
    Firebird.attach(options, (err, db) => (err ? reject(err) : resolve(db)));
  });
}
function query(db, sql, params) {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => (err ? reject(err) : resolve(result)));
  });
}
/** node-firebird returns an INSERT...RETURNING result as a plain object, not an array of rows the
 * way a SELECT does -- normalizes both shapes to one row object. */
function returningRow(result) {
  return Array.isArray(result) ? result[0] : result;
}

/** 0.new.instrument/new_study_intake/<slug>/intake.json, resolved relative to this script
 * (16.hypotheses.non.fingo/.claude/skills/F7_RELATIONSHIPS_PERSPECTIVES/scripts) -- same
 * depth/shape as this folder's other skills' resolveIntakePath(). */
function resolveIntakePath(args) {
  if (args.intakeDir) return path.join(args.intakeDir, 'intake.json');
  return path.join(__dirname, '..', '..', '..', '..', '..',
    '0.new.instrument', 'new_study_intake', args.study, 'intake.json');
}
function loadIntake(args) {
  if (!args.study && !args.intakeDir) return null;
  const intakePath = resolveIntakePath(args);
  if (!fs.existsSync(intakePath)) return null;
  return JSON.parse(fs.readFileSync(intakePath, 'utf8'));
}

async function resolveStudyId(db, studyTitle, studySlug) {
  const rows = await query(db, 'SELECT FIRST 1 ID_STUDY FROM GDX_PSY_STUDY WHERE TITLE = ?', [studyTitle]);
  if (rows.length === 0) {
    throw new Error(`Study "${studyTitle}" (slug "${studySlug}") not found in GDX_PSY_STUDY. Run GDX_SKILL_RECORD_NEW_STUDY first.`);
  }
  return rows[0].ID_STUDY;
}

/** Resolves which GDX_HNF_FEATURE_SPACE_RUN to evaluate: an explicit --run-id (validated to
 * belong to this study and be ZSCORE), or else the study's latest ZSCORE run. */
async function resolveRun(db, studyId, studyTitle, runId) {
  const selectSql = `SELECT ID_RUN, ID_STUDY, RUN_LABEL, NORMALIZATION_METHOD, GENERATED_AT FROM GDX_HNF_FEATURE_SPACE_RUN`;
  if (runId !== null && runId !== undefined && !Number.isNaN(runId)) {
    const rows = await query(db, `${selectSql} WHERE ID_RUN = ?`, [runId]);
    if (rows.length === 0) throw new Error(`No GDX_HNF_FEATURE_SPACE_RUN with ID_RUN=${runId}.`);
    const run = rows[0];
    if (run.ID_STUDY !== studyId) throw new Error(`GDX_HNF_FEATURE_SPACE_RUN ID_RUN=${runId} belongs to a different study (ID_STUDY=${run.ID_STUDY}), not "${studyTitle}".`);
    if (run.NORMALIZATION_METHOD !== 'ZSCORE') throw new Error(`GDX_HNF_FEATURE_SPACE_RUN ID_RUN=${runId} used NORMALIZATION_METHOD='${run.NORMALIZATION_METHOD}', not 'ZSCORE'.`);
    return run;
  }
  const rows = await query(db, `${selectSql} WHERE ID_STUDY = ? AND NORMALIZATION_METHOD = 'ZSCORE' ORDER BY GENERATED_AT DESC, ID_RUN DESC`, [studyId]);
  if (rows.length === 0) throw new Error(`No GDX_HNF_FEATURE_SPACE_RUN with NORMALIZATION_METHOD='ZSCORE' found for study "${studyTitle}". Run F1_GDX_SKILL_MULTIDIMENSIONAL_FEATURE_SPACE first.`);
  return rows[0];
}

async function loadRunFeatures(db, runId) {
  const rows = await query(db, `
    SELECT D.ID_FEATURE, D.FEATURE_CODE, D.NAME, D.ID_PERSPECTIVE, P.SYMBOL_CODE, P.NAME_EN AS PERSPECTIVE_NAME
    FROM GDX_HNF_FEATURE_RUN_MEMBER M
    JOIN GDX_HNF_FEATURE_DICTIONARY D ON D.ID_FEATURE = M.ID_FEATURE
    JOIN GDX_HNF_PERSPECTIVE P ON P.ID_PERSPECTIVE = D.ID_PERSPECTIVE
    WHERE M.ID_RUN = ?
    ORDER BY D.ID_FEATURE`, [runId]);
  return rows;
}

async function loadFeatureValues(db, runId) {
  const rows = await query(db, `
    SELECT ID_PERSON, ID_FEATURE, NORMALIZED_VALUE
    FROM GDX_HNF_FEATURE_VALUE
    WHERE ID_RUN = ? AND IS_MISSING = 0 AND NORMALIZED_VALUE IS NOT NULL`, [runId]);
  const byPerson = new Map();
  for (const r of rows) {
    if (!byPerson.has(r.ID_PERSON)) byPerson.set(r.ID_PERSON, new Map());
    byPerson.get(r.ID_PERSON).set(r.ID_FEATURE, Number(r.NORMALIZED_VALUE));
  }
  return byPerson;
}

function mean(values) { return values.reduce((a, b) => a + b, 0) / values.length; }

/** Builds, for one perspective's own candidate feature list, the per-person composite score
 * (mean of real z-scores) -- complete case WITHIN that perspective: a person without a real
 * value for every one of that perspective's own candidate features gets no composite at all. */
function buildPerspectiveComposites(valuesByPerson, featureIds) {
  const composites = new Map();
  for (const [personId, featureMap] of valuesByPerson.entries()) {
    const vals = featureIds.map((fid) => featureMap.get(fid));
    if (vals.some((v) => v === undefined)) continue;
    composites.set(personId, mean(vals));
  }
  return composites;
}

/** Gauss-Jordan solve of a real, small linear system Ax=b. Returns null (never throws) when the
 * system is singular (a zero pivot) -- the caller treats that as "this model variant cannot be
 * reliably fit", never as a crash and never as a fabricated result. */
function solveLinearSystem(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    if (Math.abs(M[pivotRow][col]) < 1e-10) return null;
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    const pivot = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

/** Ordinary least squares: X is an array of rows (each row: [1, predictor1, predictor2, ...]),
 * y is the real outcome vector. Returns { beta, fitted, residuals, residualStd, rSquared } or
 * null when the normal equations are singular (see solveLinearSystem). */
function fitOls(X, y) {
  const n = X.length, p = X[0].length;
  if (n <= p) return null; // not enough real complete cases to estimate every coefficient
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < p; k++) XtX[j][k] += X[i][j] * X[i][k];
    }
  }
  const beta = solveLinearSystem(XtX, Xty);
  if (!beta) return null;
  const fitted = X.map((row) => row.reduce((s, x, j) => s + x * beta[j], 0));
  const residuals = y.map((yi, i) => yi - fitted[i]);
  const ssRes = residuals.reduce((s, r) => s + r * r, 0);
  const yMean = mean(y);
  const ssTot = y.reduce((s, yi) => s + (yi - yMean) * (yi - yMean), 0);
  const residualStd = Math.sqrt(ssRes / (n - p));
  const rSquared = ssTot > 1e-12 ? 1 - ssRes / ssTot : null;
  return { beta, fitted, residuals, residualStd, rSquared };
}

function isoForLabel(d) {
  return d.toISOString().replace(/[:.]/g, '-');
}

async function insertRelModelRun(db, { studyId, idUserStudent, inputFeatureRunId, outcomeLabel, modelKind, predictorCount, interactionCount, fit, note }) {
  const runLabel = `${studyId}_RELMODEL_${modelKind}_${isoForLabel(new Date())}`;
  const row = returningRow(await query(db, `
    INSERT INTO GDX_HNF_RELMODEL_RUN
      (ID_STUDY, ID_USER_STUDENT, ID_INPUT_FEATURE_RUN, OUTCOME_LABEL, MODEL_KIND, PREDICTOR_COUNT, INTERACTION_COUNT,
       PERSON_COUNT, INTERCEPT, RESIDUAL_STD, R_SQUARED, MODEL_SCOPE_NOTE, RUN_LABEL, GENERATED_BY)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    RETURNING ID_RELMODEL_RUN`,
    // GDX_HNF_RELMODEL_RUN's FK to GDX_PSY_STUDY is composite (ID_STUDY, ID_USER_STUDENT)
    // -- see _shared/migrations/composite_pk_gdx_psy_study.
    [studyId, idUserStudent, inputFeatureRunId, outcomeLabel, modelKind, predictorCount, interactionCount,
      fit ? fit.personCount : null, fit ? fit.beta[0] : null, fit ? fit.residualStd : null, fit ? fit.rSquared : null,
      note, runLabel, 'F7_RELATIONSHIPS_PERSPECTIVES']));
  return { id: row.ID_RELMODEL_RUN, runLabel };
}

async function insertYFeatures(db, relmodelRunId, featureIds) {
  let order = 1;
  for (const fid of featureIds) {
    await query(db, `INSERT INTO GDX_HNF_RELMODEL_Y_FEATURE (ID_RELMODEL_RUN, FEATURE_ORDER, ID_FEATURE) VALUES (?, ?, ?)`, [relmodelRunId, order++, fid]);
  }
}

async function insertTerms(db, relmodelRunId, terms) {
  let order = 1;
  for (const t of terms) {
    await query(db, `
      INSERT INTO GDX_HNF_RELMODEL_TERM (ID_RELMODEL_RUN, TERM_ORDER, TERM_KIND, ID_PERSPECTIVE_1, ID_PERSPECTIVE_2, FEATURE_COUNT_1, FEATURE_COUNT_2, COEFFICIENT)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [relmodelRunId, order, t.kind, t.perspective1.id, t.perspective2 ? t.perspective2.id : null, t.perspective1.featureIds.length, t.perspective2 ? t.perspective2.featureIds.length : null, t.coefficient]);
    let fOrder = 1;
    for (const fid of t.perspective1.featureIds) {
      await query(db, `INSERT INTO GDX_HNF_RELMODEL_TERM_FEATURE (ID_RELMODEL_RUN, TERM_ORDER, PERSPECTIVE_SLOT, FEATURE_ORDER, ID_FEATURE) VALUES (?, ?, 1, ?, ?)`, [relmodelRunId, order, fOrder++, fid]);
    }
    if (t.perspective2) {
      fOrder = 1;
      for (const fid of t.perspective2.featureIds) {
        await query(db, `INSERT INTO GDX_HNF_RELMODEL_TERM_FEATURE (ID_RELMODEL_RUN, TERM_ORDER, PERSPECTIVE_SLOT, FEATURE_ORDER, ID_FEATURE) VALUES (?, ?, 2, ?, ?)`, [relmodelRunId, order, fOrder++, fid]);
      }
    }
    order++;
  }
}

async function insertValues(db, relmodelRunId, personIds, outcomes, fitted) {
  for (let i = 0; i < personIds.length; i++) {
    await query(db, `
      INSERT INTO GDX_HNF_RELMODEL_VALUE (ID_RELMODEL_RUN, ID_PERSON, OUTCOME_VALUE, FITTED_VALUE, RESIDUAL)
      VALUES (?, ?, ?, ?, ?)`, [relmodelRunId, personIds[i], outcomes[i], fitted[i], outcomes[i] - fitted[i]]);
  }
}

/** This layer's own worked numeric example: a small, explicitly-labeled synthetic dataset with
 * two perspectives (Psi, Phi), fit under ADDITIVE_LINEAR and LINEAR_WITH_INTERACTION, plus a
 * reminder that GENERAL_NONLINEAR is never fit. Printed only for --sample; never written
 * anywhere, never connects to the database. */
function printWorkedExample() {
  const psi = [0.2, -0.5, 1.1, 0.4, -0.8, 0.9, -0.2, 0.6];
  const phi = [0.5, -0.2, 0.8, -0.3, 0.1, 0.6, -0.6, 0.2];
  const y = [0.3, -0.4, 1.3, 0.1, -0.5, 1.0, -0.4, 0.5];
  console.log('[SAMPLE] Worked numeric example -- illustrative, not real study data:');
  console.log('  Psi  =', psi.join(', '));
  console.log('  Phi  =', phi.join(', '));
  console.log('  y    =', y.join(', '));

  const X1 = psi.map((p, i) => [1, p, phi[i]]);
  const fit1 = fitOls(X1, y);
  console.log('');
  console.log('[SAMPLE] ADDITIVE_LINEAR: y = b0 + b1*Psi + b2*Phi + e');
  if (fit1) console.log(`  b0=${fit1.beta[0].toFixed(4)} b1=${fit1.beta[1].toFixed(4)} b2=${fit1.beta[2].toFixed(4)}  R2=${fit1.rSquared.toFixed(4)}`);

  const X2 = psi.map((p, i) => [1, p, phi[i], p * phi[i]]);
  const fit2 = fitOls(X2, y);
  console.log('');
  console.log('[SAMPLE] LINEAR_WITH_INTERACTION: y = b0 + b1*Psi + b2*Phi + b12*(Psi*Phi) + e');
  if (fit2) console.log(`  b0=${fit2.beta[0].toFixed(4)} b1=${fit2.beta[1].toFixed(4)} b2=${fit2.beta[2].toFixed(4)} b12=${fit2.beta[3].toFixed(4)}  R2=${fit2.rSquared.toFixed(4)}`);

  console.log('');
  console.log('[SAMPLE] GENERAL_NONLINEAR: y(t) = f_theta[Psi,Phi,...] -- NEVER fit by this script.');
  console.log('  ' + GENERAL_NONLINEAR_NOTE);
  console.log('');
  console.log('  Every relationship above is a STATISTICAL ASSOCIATION only -- never a cause, never a');
  console.log('  philosophical interpretation. This is a sanity check only -- no database connection,');
  console.log('  nothing written. Run without --sample, with --study <slug> --outcome-feature <codes>,');
  console.log('  against a real run.');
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

  if (args.sample) {
    printWorkedExample();
    return;
  }

  const intake = loadIntake(args);
  if (!intake || !intake.study || !intake.study.title) {
    throw new Error(`intake.json not found or missing study.title for study slug "${args.study}". Run GDX_SKILL_NEW_STUDY first, or pass --intake-dir.`);
  }
  const studyTitle = intake.study.title;
  const outcomeCodes = args.outcomeFeature.split(',').map((s) => s.trim()).filter(Boolean);

  const options = {
    host: requireEnv('GDX_HUMAN_FB_HOST'),
    port: parseInt(requireEnv('GDX_HUMAN_FB_PORT'), 10),
    database: requireEnv('GDX_HUMAN_FB_DATABASE'),
    user: requireEnv('GDX_HUMAN_FB_USER'),
    password: requireEnv('GDX_HUMAN_FB_PASSWORD'),
    // See F5_GEOMETRIC_CURVATURE/scripts/generate_geometric_curvature.js and
    // _shared/account_gate/check_account_registration.js for why this is pinned rather than
    // auto-negotiated.
    pluginName: Firebird.AUTH_PLUGIN_LEGACY,
    lowercase_keys: false,
    role: null,
    pageSize: 4096,
  };

  console.log(`Connecting to ${options.host}:${options.port}${options.database} as ${options.user} ...`);
  const db = await connect(options);
  try {
    const studyId = await resolveStudyId(db, studyTitle, args.study);
    const idUserStudent = (await query(db, 'SELECT ID_USER_STUDENT FROM GDX_PSY_STUDY WHERE ID_STUDY = ?', [studyId]))[0].ID_USER_STUDENT;
    const run = await resolveRun(db, studyId, studyTitle, args.runId);
    console.log(`Study "${studyTitle}" (ID_STUDY=${studyId}). Run "${run.RUN_LABEL}" (ID_RUN=${run.ID_RUN}).`);

    const allFeatures = await loadRunFeatures(db, run.ID_RUN);
    const outcomeFeatures = outcomeCodes.map((code) => {
      const f = allFeatures.find((r) => r.FEATURE_CODE === code);
      if (!f) throw new Error(`--outcome-feature "${code}" was not found among run ID_RUN=${run.ID_RUN}'s own candidate features.`);
      return f;
    });
    const outcomeFeatureIds = new Set(outcomeFeatures.map((f) => f.ID_FEATURE));
    const outcomeLabel = `mean z(${outcomeFeatures.map((f) => f.FEATURE_CODE).join(', ')})`;

    let predictorCandidates = allFeatures.filter((f) => !outcomeFeatureIds.has(f.ID_FEATURE));
    if (args.feature) {
      const needle = args.feature.toLowerCase();
      predictorCandidates = predictorCandidates.filter((f) => f.FEATURE_CODE.toLowerCase().includes(needle));
    }

    const byPerspective = new Map(); // ID_PERSPECTIVE -> { id, code, name, featureIds: [] }
    for (const f of predictorCandidates) {
      if (!byPerspective.has(f.ID_PERSPECTIVE)) {
        byPerspective.set(f.ID_PERSPECTIVE, { id: f.ID_PERSPECTIVE, code: f.SYMBOL_CODE, name: f.PERSPECTIVE_NAME, featureIds: [] });
      }
      byPerspective.get(f.ID_PERSPECTIVE).featureIds.push(f.ID_FEATURE);
    }

    const valuesByPerson = await loadFeatureValues(db, run.ID_RUN);
    const outcomeByPerson = buildPerspectiveComposites(valuesByPerson, [...outcomeFeatureIds]);

    const perspectives = [...byPerspective.values()].map((p) => ({
      ...p, composites: buildPerspectiveComposites(valuesByPerson, p.featureIds),
    }));
    const qualifying = perspectives.filter((p) => p.composites.size > args.minPersons);
    const excluded = perspectives.filter((p) => p.composites.size <= args.minPersons);

    console.log(`Outcome: ${outcomeLabel}. Real complete-case outcome persons: ${outcomeByPerson.size}.`);
    console.log(`Candidate perspectives: ${perspectives.map((p) => `${p.code}(n=${p.composites.size})`).join(', ') || 'none'}.`);
    console.log(`Qualifying as predictors (coverage > ${args.minPersons}): ${qualifying.map((p) => p.code).join(', ') || 'none'}.`);
    if (excluded.length > 0) console.log(`Excluded (coverage <= ${args.minPersons}): ${excluded.map((p) => `${p.code} (n=${p.composites.size})`).join(', ')}.`);

    // Complete-case set for ADDITIVE_LINEAR/LINEAR_WITH_INTERACTION: real outcome AND every
    // qualifying perspective's own real composite.
    const completeCasePersons = [...outcomeByPerson.keys()].filter((pid) => qualifying.every((p) => p.composites.has(pid)));

    const runsToWrite = [];

    // ADDITIVE_LINEAR
    {
      let fit = null, terms = [];
      const scopeNotes = excluded.map((p) => `${p.code} excluded: only ${p.composites.size} real person(s) have it (needs more than ${args.minPersons}).`);
      if (qualifying.length > 0 && completeCasePersons.length > 0) {
        const X = completeCasePersons.map((pid) => [1, ...qualifying.map((p) => p.composites.get(pid))]);
        const y = completeCasePersons.map((pid) => outcomeByPerson.get(pid));
        const result = fitOls(X, y);
        if (result) {
          fit = { ...result, personCount: completeCasePersons.length, personIds: completeCasePersons, y };
          terms = qualifying.map((p, i) => ({ kind: 'MAIN_EFFECT', perspective1: p, perspective2: null, coefficient: result.beta[i + 1] }));
        } else {
          scopeNotes.push('The normal equations were singular (a qualifying perspective had no real variance, or too few complete cases) -- not fit.');
        }
      } else if (qualifying.length === 0) {
        scopeNotes.push('No perspective met the minimum coverage to be included as a predictor.');
      }
      const note = scopeNotes.length ? scopeNotes.join(' ') : 'Every candidate perspective qualified and was included.';
      runsToWrite.push({ modelKind: 'ADDITIVE_LINEAR', predictorCount: qualifying.length, interactionCount: 0, fit, terms, note });
    }

    // LINEAR_WITH_INTERACTION
    {
      let fit = null, terms = [];
      const pairs = [];
      for (let i = 0; i < qualifying.length; i++) for (let j = i + 1; j < qualifying.length; j++) pairs.push([qualifying[i], qualifying[j]]);
      let note;
      if (qualifying.length < 2) {
        note = `Needs at least two qualifying perspectives to form an interaction term; only ${qualifying.length} qualified (coverage > ${args.minPersons}). Not fit.`;
      } else if (completeCasePersons.length === 0) {
        note = 'No real, complete-case person has every qualifying perspective and the outcome. Not fit.';
      } else {
        const X = completeCasePersons.map((pid) => [
          1,
          ...qualifying.map((p) => p.composites.get(pid)),
          ...pairs.map(([a, b]) => a.composites.get(pid) * b.composites.get(pid)),
        ]);
        const y = completeCasePersons.map((pid) => outcomeByPerson.get(pid));
        const result = fitOls(X, y);
        if (result) {
          fit = { ...result, personCount: completeCasePersons.length, personIds: completeCasePersons, y };
          const mainTerms = qualifying.map((p, i) => ({ kind: 'MAIN_EFFECT', perspective1: p, perspective2: null, coefficient: result.beta[i + 1] }));
          const interactionTerms = pairs.map(([a, b], i) => ({ kind: 'INTERACTION', perspective1: a, perspective2: b, coefficient: result.beta[qualifying.length + 1 + i] }));
          terms = [...mainTerms, ...interactionTerms];
          note = `Fit with ${pairs.length} interaction term(s) among: ${qualifying.map((p) => p.code).join(', ')}.`;
        } else {
          note = 'The normal equations were singular -- not fit.';
        }
      }
      runsToWrite.push({ modelKind: 'LINEAR_WITH_INTERACTION', predictorCount: qualifying.length, interactionCount: pairs.length, fit, terms, note });
    }

    // GENERAL_NONLINEAR -- permanent non-computation.
    runsToWrite.push({ modelKind: 'GENERAL_NONLINEAR', predictorCount: 0, interactionCount: 0, fit: null, terms: [], note: GENERAL_NONLINEAR_NOTE });

    for (const r of runsToWrite) {
      console.log(`${r.modelKind}: ${r.fit ? `fit over ${r.fit.personCount} person(s), R2=${r.fit.rSquared !== null ? r.fit.rSquared.toFixed(4) : 'n/a'}` : 'NOT fit'} -- ${r.note}`);
    }

    if (args.dryRun) {
      console.log('[DRY RUN] Would insert 3 GDX_HNF_RELMODEL_RUN rows (one per model kind) plus their own terms/values. Writing nothing.');
      return;
    }

    for (const r of runsToWrite) {
      const { id: relmodelRunId, runLabel } = await insertRelModelRun(db, {
        studyId, idUserStudent, inputFeatureRunId: run.ID_RUN, outcomeLabel, modelKind: r.modelKind,
        predictorCount: r.predictorCount, interactionCount: r.interactionCount, fit: r.fit, note: r.note,
      });
      await insertYFeatures(db, relmodelRunId, [...outcomeFeatureIds]);
      if (r.terms.length > 0) await insertTerms(db, relmodelRunId, r.terms);
      if (r.fit) await insertValues(db, relmodelRunId, r.fit.personIds, r.fit.y, r.fit.fitted);
      console.log(`Wrote GDX_HNF_RELMODEL_RUN ID_RELMODEL_RUN=${relmodelRunId} ("${runLabel}", ${r.modelKind}).`);
    }
  } finally {
    db.detach();
  }
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
