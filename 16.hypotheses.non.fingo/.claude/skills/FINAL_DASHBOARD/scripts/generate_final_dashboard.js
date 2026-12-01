#!/usr/bin/env node
/**
 * FINAL_DASHBOARD
 *
 * Renders this folder's own consolidated "visual map of the seven functions, their layering and
 * applications" panel for one study, as a single standalone HTML page: one stat card per layer
 * (F1 Normalization, F2 Latent Representations, F3 Distance/Similarity, F4 Curvature Depth Index,
 * F5 Geometric Curvature, F6 Temporal Dynamics, F7 Relationships Between Perspectives), a
 * perspectives strip (which real data sources this study actually has), a pipeline-status strip
 * (which layers already have a real run for this study), and a footer with the consolidated
 * pipeline equation and symbol legend. Virtology (F8 in the wider framework) is intentionally out
 * of scope for this panel.
 *
 * Every number on every card is read back from that layer's own already-written tables --
 * this skill NEVER recomputes a normalization, a latent fit, a distance, a CDI, a visual-depth
 * transform, a trajectory step or a regression coefficient. A layer with no real run yet for the
 * study shows an explicit "not available" card naming which upstream skill to run first, never a
 * fabricated number. Same posture as every other skill in this folder (F4_REFERENCE_PROFILES_
 * GRAPH, F6_TEMPORAL_DYNAMICS_PERSON_EVOLUTION_GRAPH, F7_RELATIONSHIPS_PERSPECTIVES_GRAPH, ...):
 * "reading the relational/BI/graph sources" is satisfied transitively, through each layer's own
 * already-run skill.
 *
 * Usage:
 *   node generate_final_dashboard.js --study <slug> [--out-dir <path>] [--intake-dir <path>]
 *     [--dry-run] [--sample]
 *
 *   --study <slug>       REQUIRED outside --sample. Same slug every other skill in this folder uses.
 *   --out-dir <path>     optional. Defaults to this folder's own output/ subfolder
 *                        (16.hypotheses.non.fingo/output/).
 *   --intake-dir <path>  optional override of the default new_study_intake/<slug>/ location.
 *   --dry-run            resolves and logs every layer's own latest run (or its absence), writes
 *                        no file.
 *   --sample             renders from embedded, clearly-labeled illustrative numbers for all
 *                        seven cards instead of connecting to Firebird -- lets the rendering logic
 *                        be checked with no live database.
 *
 * Connection (real mode): entirely from environment variables (see ../.env.example). Never
 * hardcode credentials here.
 */

const fs = require('fs');
const path = require('path');
const Firebird = require('node-firebird');
const { pageShell, renderFunctionCard, renderPerspectivesRow, renderPipelineStrip, fmt } = require('./panel_renderer');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

function parseArgs(argv) {
  const args = { study: null, outDir: null, intakeDir: null, dryRun: false, sample: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--sample') args.sample = true;
    else if (a === '--study') args.study = argv[++i];
    else if (a === '--out-dir') args.outDir = argv[++i];
    else if (a === '--intake-dir') args.intakeDir = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.sample && !args.study) {
    throw new Error('--study <slug> is required (same slug every other skill in this folder uses), unless --sample is passed.');
  }
  return args;
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env, fill it in, and ` +
      `export the vars before running this script (or pass --sample to render from embedded sample ` +
      `data with no database connection).`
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

function slugifyForFilename(str) {
  return String(str)
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'untitled';
}
function timestampForFilename(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
function buildFilename(studySlug, studyTitle, timestamp) {
  return `final_dashboard__${studySlug}__${slugifyForFilename(studyTitle)}__${timestamp}.html`;
}

async function resolveStudyId(db, studyTitle, studySlug) {
  const rows = await query(db, 'SELECT FIRST 1 ID_STUDY FROM GDX_PSY_STUDY WHERE TITLE = ?', [studyTitle]);
  if (rows.length === 0) {
    throw new Error(`Study "${studyTitle}" (slug "${studySlug}") not found in GDX_PSY_STUDY. Run GDX_SKILL_RECORD_NEW_STUDY first.`);
  }
  return rows[0].ID_STUDY;
}

const PALETTE_SEQ = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7'];

/* ---------------------------------------------------------------------------------------------
   One resolver per layer: latest real run for the study (or null). Every query reads an
   already-frozen *_RUN row this folder's own F1-F7 skills already wrote -- nothing here computes
   anything new.
   ------------------------------------------------------------------------------------------- */

async function loadF1(db, studyId) {
  const rows = await query(db, `
    SELECT FIRST 1 ID_RUN, RUN_LABEL, OBSERVATION_GRAIN, NORMALIZATION_METHOD, FEATURE_COUNT, PERSON_COUNT, SOURCES_USED, GENERATED_AT
    FROM GDX_HNF_FEATURE_SPACE_RUN WHERE ID_STUDY = ? ORDER BY GENERATED_AT DESC, ID_RUN DESC`, [studyId]);
  return rows[0] || null;
}

async function loadPerspectivesPresent(db, runId) {
  if (!runId) return [];
  const rows = await query(db, `
    SELECT P.SYMBOL_CODE, P.NAME_EN, COUNT(*) AS FEATC
    FROM GDX_HNF_FEATURE_RUN_MEMBER M
    JOIN GDX_HNF_FEATURE_DICTIONARY D ON D.ID_FEATURE = M.ID_FEATURE
    JOIN GDX_HNF_PERSPECTIVE P ON P.ID_PERSPECTIVE = D.ID_PERSPECTIVE
    WHERE M.ID_RUN = ?
    GROUP BY P.SYMBOL_CODE, P.NAME_EN
    ORDER BY P.SYMBOL_CODE`, [runId]);
  return rows.map((r) => ({ symbol: r.SYMBOL_CODE, nameEn: r.NAME_EN, featureCount: Number(r.FEATC) }));
}

async function loadAllPerspectives(db) {
  const rows = await query(db, `SELECT SYMBOL_CODE, NAME_EN FROM GDX_HNF_PERSPECTIVE ORDER BY SYMBOL_CODE`);
  return rows.map((r) => ({ symbol: r.SYMBOL_CODE, nameEn: r.NAME_EN }));
}

async function loadF2(db, studyId) {
  const rows = await query(db, `
    SELECT FIRST 1 ID_LATENT_RUN, METHOD, LATENT_DIMENSION_COUNT, INPUT_FEATURE_COUNT, PERSON_COUNT, RECONSTRUCTION_LOSS, GENERATED_AT
    FROM GDX_HNF_LATENT_RUN WHERE ID_STUDY = ? ORDER BY GENERATED_AT DESC, ID_LATENT_RUN DESC`, [studyId]);
  return rows[0] || null;
}

async function loadF3(db, studyId) {
  const rows = await query(db, `
    SELECT FIRST 1 ID_DISTANCE_RUN, SPACE_KIND, METRIC, DIMENSION_COUNT, PERSON_COUNT, PAIR_COUNT, GENERATED_AT
    FROM GDX_HNF_DISTANCE_RUN WHERE ID_STUDY = ? ORDER BY GENERATED_AT DESC, ID_DISTANCE_RUN DESC`, [studyId]);
  const run = rows[0] || null;
  if (!run) return null;
  const agg = await query(db, `SELECT AVG(DISTANCE_VALUE) AS AVGD, MIN(DISTANCE_VALUE) AS MIND, MAX(DISTANCE_VALUE) AS MAXD FROM GDX_HNF_DISTANCE_VALUE WHERE ID_DISTANCE_RUN = ?`, [run.ID_DISTANCE_RUN]);
  run.AVGD = agg[0] ? agg[0].AVGD : null;
  run.MIND = agg[0] ? agg[0].MIND : null;
  run.MAXD = agg[0] ? agg[0].MAXD : null;
  return run;
}

async function loadF4(db, studyId) {
  // Ordered by PERSON_COUNT DESC first (not just GENERATED_AT DESC): this folder's own F5/F6
  // skills each build their own small, cardiac-session-scoped GDX_HNF_CDI_RUN purely to feed
  // their own later work (e.g. a 1-person reference-set run), and such a run can be more recent
  // than the study's own representative, population-wide CDI run. The headline F4 card on this
  // panel should show the latter -- found during --study 1 validation, where the literal latest
  // run by timestamp covered only 1 of 423 persons.
  const rows = await query(db, `
    SELECT FIRST 1 ID_CDI_RUN, FEATURE_COUNT, PERSON_COUNT, WEIGHTING, GENERATED_AT
    FROM GDX_HNF_CDI_RUN WHERE ID_STUDY = ? ORDER BY PERSON_COUNT DESC, GENERATED_AT DESC, ID_CDI_RUN DESC`, [studyId]);
  const run = rows[0] || null;
  if (!run) return null;
  const agg = await query(db, `SELECT AVG(CDI_VALUE) AS AVGC, MIN(CDI_VALUE) AS MINC, MAX(CDI_VALUE) AS MAXC FROM GDX_HNF_CDI_VALUE WHERE ID_CDI_RUN = ?`, [run.ID_CDI_RUN]);
  run.AVGC = agg[0] ? agg[0].AVGC : null;
  run.MINC = agg[0] ? agg[0].MINC : null;
  run.MAXC = agg[0] ? agg[0].MAXC : null;
  return run;
}

async function loadF5(db, studyId) {
  const rows = await query(db, `
    SELECT FIRST 1 ID_VISDEPTH_RUN, SOURCE_KIND, VISUAL_GAIN, PERSON_COUNT, SCALAR_CURVATURE_SCOPE_NOTE, GENERATED_AT
    FROM GDX_HNF_VISDEPTH_RUN WHERE ID_STUDY = ? ORDER BY GENERATED_AT DESC, ID_VISDEPTH_RUN DESC`, [studyId]);
  return rows[0] || null;
}

async function loadF6(db, studyId) {
  const rows = await query(db, `
    SELECT FIRST 1 ID_TRAJECTORY_RUN, ID_SUBJECT, SESSION_COUNT, FEATURE_COUNT, CAUSAL_CAVEAT_NOTE, GENERATED_AT
    FROM GDX_HNF_TRAJECTORY_RUN WHERE ID_STUDY = ? ORDER BY GENERATED_AT DESC, ID_TRAJECTORY_RUN DESC`, [studyId]);
  const run = rows[0] || null;
  if (!run) return null;
  const agg = await query(db, `SELECT AVG(VELOCITY) AS AVGV FROM GDX_HNF_TRAJECTORY_STEP WHERE ID_TRAJECTORY_RUN = ? AND VELOCITY IS NOT NULL`, [run.ID_TRAJECTORY_RUN]);
  run.AVGV = agg[0] ? agg[0].AVGV : null;
  return run;
}

async function loadF7(db, studyId) {
  const rows = await query(db, `
    SELECT FIRST 1 ID_RELMODEL_RUN, OUTCOME_LABEL, PREDICTOR_COUNT, PERSON_COUNT, R_SQUARED, GENERATED_AT
    FROM GDX_HNF_RELMODEL_RUN WHERE ID_STUDY = ? AND MODEL_KIND = 'ADDITIVE_LINEAR' AND PERSON_COUNT IS NOT NULL
    ORDER BY GENERATED_AT DESC, ID_RELMODEL_RUN DESC`, [studyId]);
  const run = rows[0] || null;
  if (!run) return null;
  const interactionRows = await query(db, `
    SELECT FIRST 1 PERSON_COUNT FROM GDX_HNF_RELMODEL_RUN
    WHERE ID_STUDY = ? AND MODEL_KIND = 'LINEAR_WITH_INTERACTION' ORDER BY GENERATED_AT DESC, ID_RELMODEL_RUN DESC`, [studyId]);
  run.INTERACTION_FIT = interactionRows.length > 0 && interactionRows[0].PERSON_COUNT !== null;
  return run;
}

/* ---------------------------------------------------------------------------------------------
   Card builders -- each turns one layer's already-real run (or null) into a renderFunctionCard()
   call. Formulas/descriptions match this folder's own already-established SKILL.md notation for
   each layer, never re-derived from any source document.
   ------------------------------------------------------------------------------------------- */

function cardF1(run) {
  const common = {
    code: 'F1', color: PALETTE_SEQ[0], title: 'Normalization & comparability',
    formula: 'z<sub>ij</sub>(t) = (x<sub>ij</sub>(t) &minus; &mu;<sub>j</sub>) / &sigma;<sub>j</sub>',
    description: 'Harmonizes every raw characteristic onto a common scale so distances and indices below are comparable across features.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no GDX_HNF_FEATURE_SPACE_RUN yet. Run F1_GDX_SKILL_MULTIDIMENSIONAL_FEATURE_SPACE first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'method', value: run.NORMALIZATION_METHOD },
      { label: 'features', value: run.FEATURE_COUNT },
      { label: 'persons', value: run.PERSON_COUNT },
      { label: 'grain', value: run.OBSERVATION_GRAIN },
    ],
    note: `Sources: ${run.SOURCES_USED}`,
  });
}

function cardF2(run) {
  const common = {
    code: 'F2', color: PALETTE_SEQ[1], title: 'Latent representations',
    formula: 'h(t) = f<sub>&theta;</sub>(z(t))',
    description: 'Maps the normalized feature vector into a smaller learned space (PCA, an autoencoder, or UMAP) -- an optional alternative view, not evidence of a hidden dimension.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no GDX_HNF_LATENT_RUN yet. Run F2_GDX_SKILL_LATENT_REPRESENTATIONS first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'method', value: run.METHOD },
      { label: 'dims', value: `${run.INPUT_FEATURE_COUNT}→${run.LATENT_DIMENSION_COUNT}` },
      { label: 'persons', value: run.PERSON_COUNT },
      { label: 'recon. loss', value: run.RECONSTRUCTION_LOSS === null ? '—' : fmt(run.RECONSTRUCTION_LOSS, 4) },
    ],
  });
}

function cardF3(run) {
  const common = {
    code: 'F3', color: PALETTE_SEQ[2], title: 'Distance & similarity between profiles',
    formula: 'd<sub>M</sub>(h<sub>i</sub>,h<sub>j</sub>) = &radic;[(h<sub>i</sub>&minus;h<sub>j</sub>)<sup>T</sup> &Sigma;<sup>&minus;1</sup> (h<sub>i</sub>&minus;h<sub>j</sub>)]',
    description: 'Pairwise distance between every two persons’ own profile vectors -- Euclidean, RMS, or covariance-aware Mahalanobis.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no GDX_HNF_DISTANCE_RUN yet. Run F3_GDX_SKILL_DISTANCE_SIMILARITY_PROFILES first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'metric', value: run.METRIC },
      { label: 'space', value: run.SPACE_KIND },
      { label: 'pairs', value: run.PAIR_COUNT },
      { label: 'mean dist.', value: fmt(run.AVGD, 3) },
    ],
    note: run.MIND !== null ? `Range across ${run.PAIR_COUNT} real pairs: ${fmt(run.MIND, 3)} – ${fmt(run.MAXD, 3)}.` : null,
  });
}

function cardF4(run) {
  const common = {
    code: 'F4', color: PALETTE_SEQ[3], title: 'Curvature Depth Index (CDI)',
    formula: 'CDI<sub>i</sub>(t) = &radic;[(1/n) &sum;<sub>j</sub> (z<sub>ij</sub>(t) &minus; z<sub>j</sub><sup>ref</sup>)<sup>2</sup>]',
    description: 'RMS displacement of a person’s real profile from an explicit, frozen reference (personal baseline, cohort, population, or instrument norm) -- a deviation index, not a physical curvature.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no GDX_HNF_CDI_RUN yet. Run F4_CURV_DEPTH_KPI_ORIG_CHARACTERISTICS first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'weighting', value: run.WEIGHTING },
      { label: 'features', value: run.FEATURE_COUNT },
      { label: 'persons', value: run.PERSON_COUNT },
      { label: 'mean CDI', value: fmt(run.AVGC, 4) },
    ],
    note: run.MINC !== null ? `Range across ${run.PERSON_COUNT} real complete-case persons: ${fmt(run.MINC, 4)} – ${fmt(run.MAXC, 4)}.` : null,
  });
}

function cardF5(run) {
  const common = {
    code: 'F5', color: PALETTE_SEQ[4], title: 'Geometric curvature -- why it is NOT the CDI',
    formula: 'R(h) = g<sup>ab</sup>R<sub>ab</sub>(h) &mdash; <i>never computed</i>',
    description: 'No manifold, metric or connection is defined anywhere in this pipeline, so a true Riemannian scalar curvature is permanently out of scope. What this layer DOES compute: a real linear visual-depth rescaling of an already-real CDI.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no GDX_HNF_VISDEPTH_RUN yet. Run F5_GEOMETRIC_CURVATURE first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'source', value: run.SOURCE_KIND },
      { label: 'visual gain a', value: fmt(run.VISUAL_GAIN, 2) },
      { label: 'persons', value: run.PERSON_COUNT },
    ],
    note: typeof run.SCALAR_CURVATURE_SCOPE_NOTE === 'string' ? run.SCALAR_CURVATURE_SCOPE_NOTE : null,
  });
}

function cardF6(run) {
  const common = {
    code: 'F6', color: PALETTE_SEQ[5], title: 'Temporal dynamics & person evolution',
    formula: 'y<sub>i</sub>(t) = h<sub>i</sub>(t);&nbsp; v<sub>i</sub>(t) = |&Delta;CDI| / &Delta;t',
    description: 'A real subject’s own CDIx evaluated once per real session, turning a sequence of points into a trajectory with a discrete velocity between consecutive sessions.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no GDX_HNF_TRAJECTORY_RUN yet. Run F6_TEMPORAL_DYNAMICS_PERSON_EVOLUTION first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'subject', value: `#${run.ID_SUBJECT}` },
      { label: 'sessions', value: run.SESSION_COUNT },
      { label: 'features', value: run.FEATURE_COUNT },
      { label: 'mean velocity', value: run.AVGV === null ? '—' : fmt(run.AVGV, 5) },
    ],
    note: typeof run.CAUSAL_CAVEAT_NOTE === 'string' ? run.CAUSAL_CAVEAT_NOTE : null,
  });
}

function cardF7(run) {
  const common = {
    code: 'F7', color: PALETTE_SEQ[6], title: 'Relationships between perspectives',
    formula: 'y = b<sub>0</sub> + b<sub>1</sub>&Psi; + b<sub>2</sub>&Phi; + &hellip; + e',
    description: 'Real fitted regression between perspective composite scores and a real outcome -- a statistical association only, never a cause. GENERAL_NONLINEAR is a permanent, schema-enforced non-computation.',
  };
  if (!run) return renderFunctionCard({ ...common, unavailableReason: 'no fitted ADDITIVE_LINEAR GDX_HNF_RELMODEL_RUN yet. Run F7_RELATIONSHIPS_PERSPECTIVES first.' });
  return renderFunctionCard({
    ...common,
    stats: [
      { label: 'outcome', value: run.OUTCOME_LABEL },
      { label: 'predictors', value: run.PREDICTOR_COUNT },
      { label: 'persons', value: run.PERSON_COUNT },
      { label: 'R²', value: fmt(run.R_SQUARED, 4) },
    ],
    note: run.INTERACTION_FIT ? 'LINEAR_WITH_INTERACTION was also fit for this study.' : 'LINEAR_WITH_INTERACTION was not fit for this study (fewer than two qualifying perspectives).',
  });
}

/* --------------------------------------------------------------------------------------------- */

function buildSamplePage(studyTitle, study, timestamp) {
  const bodyHtml = `
    <h2>Perspectives (illustrative)</h2>
    <div class="perspectives-row">
      <span class="perspective-chip"><b>Psi</b> Psychometrics — 12 feature(s)</span>
      <span class="perspective-chip"><b>Phi</b> Physiology — 4 feature(s)</span>
    </div>
    <h2>Mathematical functions of the framework (F1–F7)</h2>
    <div class="function-grid">
      ${cardF1({ NORMALIZATION_METHOD: 'ZSCORE', FEATURE_COUNT: 16, PERSON_COUNT: 423, OBSERVATION_GRAIN: 'APPLICATION', SOURCES_USED: 'illustrative' })}
      ${cardF2({ METHOD: 'PCA', INPUT_FEATURE_COUNT: 16, LATENT_DIMENSION_COUNT: 3, PERSON_COUNT: 423, RECONSTRUCTION_LOSS: 0.1842 })}
      ${cardF3({ METRIC: 'EUCLIDEAN', SPACE_KIND: 'FEATURE_SPACE', PAIR_COUNT: 89_000, AVGD: 3.21, MIND: 0.08, MAXD: 9.77 })}
      ${cardF4({ WEIGHTING: 'UNWEIGHTED', FEATURE_COUNT: 16, PERSON_COUNT: 422, AVGC: 0.712, MINC: 0.02, MAXC: 2.44 })}
      ${cardF5({ SOURCE_KIND: 'CDIX', VISUAL_GAIN: 2, PERSON_COUNT: 422, SCALAR_CURVATURE_SCOPE_NOTE: 'Illustrative scope note: no manifold/metric/connection is defined in this pipeline.' })}
      ${cardF6({ ID_SUBJECT: 784, SESSION_COUNT: 5, FEATURE_COUNT: 4, AVGV: 0.0031, CAUSAL_CAVEAT_NOTE: 'Illustrative caution: an observed change is never attributed to a cause.' })}
      ${cardF7({ OUTCOME_LABEL: 'Career Adaptability (illustrative)', PREDICTOR_COUNT: 1, PERSON_COUNT: 422, R_SQUARED: 0.183, INTERACTION_FIT: false })}
    </div>
    <h2>Pipeline status (illustrative)</h2>
    ${renderPipelineStrip([
      { code: 'F1', label: 'Normalization', done: true },
      { code: 'F2', label: 'Latent reps.', done: true },
      { code: 'F3', label: 'Distance', done: true },
      { code: 'F4', label: 'CDI', done: true },
      { code: 'F5', label: 'Curvature', done: true },
      { code: 'F6', label: 'Temporal', done: true },
      { code: 'F7', label: 'Relationships', done: true },
    ])}
    <div class="footer-grid" style="margin-top:22px">
      <div class="footer-card">
        <p class="card-title">Consolidated pipeline equation</p>
        <p class="equation-line">z(t) = P[x(t)]</p>
        <p class="equation-line">h(t) = f<sub>&theta;</sub>[z(t)]</p>
        <p class="equation-line">G(t) = A[h(t), G]</p>
        <p class="equation-line">I(t) = J<sub>&eta;</sub>[G(t), K]</p>
      </div>
      <div class="footer-card">
        <p class="card-title">Notation</p>
        <table class="legend-table">
          <tr><td>x(t)</td><td>raw per-person feature vector</td></tr>
          <tr><td>z(t)</td><td>F1-normalized feature vector</td></tr>
          <tr><td>h(t)</td><td>F2 latent representation</td></tr>
          <tr><td>CDI<sub>i</sub>(t)</td><td>F4 Curvature Depth Index</td></tr>
          <tr><td>G(t)</td><td>F7 relational/graph integration</td></tr>
          <tr><td>n</td><td>number of features</td></tr>
        </table>
      </div>
    </div>
    <p class="scope-note">SAMPLE DATA — every number on this page is embedded and illustrative, not from any real study or database. Re-run without --sample against a real study. Every index above is a statistical/visual construct: never a cause, never a physical curvature, never a metaphysical measurement.</p>`;

  return pageShell({
    title: `F1–F7 Mathematical Framework Dashboard — ${studyTitle}`,
    description: 'One consolidated panel over this folder’s own F1–F7 layers: normalization, latent representations, distance/similarity, the Curvature Depth Index, geometric curvature (why it is not the CDI), temporal dynamics and relationships between perspectives.',
    metaLines: ['SAMPLE DATA — embedded illustrative values, not from any real study.', `Study: ${studyTitle} (slug "${study}")`],
    bodyHtml,
  });
}

function buildPageHtml({ studyTitle, study, studyId, perspectivesPresent, allPerspectives, f1, f2, f3, f4, f5, f6, f7 }) {
  const bodyHtml = `
    <h2>Perspectives (real data sources for this study)</h2>
    ${renderPerspectivesRow(perspectivesPresent, allPerspectives)}
    <h2>Mathematical functions of the framework (F1–F7)</h2>
    <div class="function-grid">
      ${cardF1(f1)}
      ${cardF2(f2)}
      ${cardF3(f3)}
      ${cardF4(f4)}
      ${cardF5(f5)}
      ${cardF6(f6)}
      ${cardF7(f7)}
    </div>
    <h2>Pipeline status for this study (real)</h2>
    ${renderPipelineStrip([
      { code: 'F1', label: 'Normalization', done: !!f1 },
      { code: 'F2', label: 'Latent reps.', done: !!f2 },
      { code: 'F3', label: 'Distance', done: !!f3 },
      { code: 'F4', label: 'CDI', done: !!f4 },
      { code: 'F5', label: 'Curvature', done: !!f5 },
      { code: 'F6', label: 'Temporal', done: !!f6 },
      { code: 'F7', label: 'Relationships', done: !!f7 },
    ])}
    <div class="footer-grid" style="margin-top:22px">
      <div class="footer-card">
        <p class="card-title">Consolidated pipeline equation</p>
        <p class="equation-line">z(t) = P[x(t)]</p>
        <p class="equation-line">h(t) = f<sub>&theta;</sub>[z(t)]</p>
        <p class="equation-line">G(t) = A[h(t), G]</p>
        <p class="equation-line">I(t) = J<sub>&eta;</sub>[G(t), K]</p>
      </div>
      <div class="footer-card">
        <p class="card-title">Notation</p>
        <table class="legend-table">
          <tr><td>x(t)</td><td>raw per-person feature vector</td></tr>
          <tr><td>z(t)</td><td>F1-normalized feature vector</td></tr>
          <tr><td>h(t)</td><td>F2 latent representation</td></tr>
          <tr><td>CDI<sub>i</sub>(t)</td><td>F4 Curvature Depth Index</td></tr>
          <tr><td>G(t)</td><td>F7 relational/graph integration</td></tr>
          <tr><td>n</td><td>number of features</td></tr>
        </table>
      </div>
    </div>
    <p class="scope-note">Every number on every card above is read back from that layer’s own already-written GDX_HNF_* tables (F1–F7 of this folder) -- this panel never recomputes a normalization, a latent fit, a distance, a CDI, a visual-depth transform, a trajectory step or a regression coefficient. A card marked "not available" names the upstream skill to run first. Every index shown is a statistical/visual construct: never a cause, never a physical curvature, never a metaphysical measurement. Virtology (F8 in the wider framework) is intentionally out of scope for this panel.</p>`;

  return pageShell({
    title: `F1–F7 Mathematical Framework Dashboard — ${studyTitle}`,
    description: 'One consolidated panel over this folder’s own F1–F7 layers: normalization, latent representations, distance/similarity, the Curvature Depth Index, geometric curvature (why it is not the CDI), temporal dynamics and relationships between perspectives.',
    metaLines: [`Study: ${studyTitle} (slug "${study}", ID_STUDY=${studyId})`, 'Every index shown is a statistical/visual construct -- never a cause, never a physical curvature, never a metaphysical measurement.'],
    bodyHtml,
  });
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
  const outDir = args.outDir || path.join(__dirname, '..', '..', '..', '..', 'output');
  const timestamp = timestampForFilename(new Date());

  if (args.sample) {
    const intake = loadIntake(args);
    const studyTitle = (intake && intake.study && intake.study.title) || 'Sample Study (illustrative, not a real GDX_HUMAN study)';
    const html = buildSamplePage(studyTitle, args.study || 'sample', timestamp);
    const filename = buildFilename(args.study || 'sample', studyTitle, timestamp);
    console.log('[SAMPLE] All seven cards rendered from embedded illustrative data.');
    if (args.dryRun) { console.log(`[DRY RUN] Would write ${path.join(outDir, filename)}`); return; }
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, filename);
    fs.writeFileSync(outPath, html, 'utf8');
    console.log(`Wrote ${outPath}`);
    return;
  }

  const intake = loadIntake(args);
  if (!intake || !intake.study || !intake.study.title) {
    throw new Error(`intake.json not found or missing study.title for study slug "${args.study}". Run GDX_SKILL_NEW_STUDY first, or pass --intake-dir.`);
  }
  const studyTitle = intake.study.title;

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
    // Without this, node-firebird hands back a lazy blob-fetch callback function instead of the
    // real text for any BLOB column read in a SELECT (here, GDX_HNF_VISDEPTH_RUN.SCALAR_
    // CURVATURE_SCOPE_NOTE and GDX_HNF_TRAJECTORY_RUN.CAUSAL_CAVEAT_NOTE) -- this script displays
    // both notes directly, so it needs the real strings, not callbacks whose own source code
    // would otherwise leak into the rendered page (the exact bug found and fixed in this folder's
    // F6_TEMPORAL_DYNAMICS_PERSON_EVOLUTION_GRAPH and F7_RELATIONSHIPS_PERSPECTIVES_GRAPH).
    blobAsText: true,
    lowercase_keys: false,
    role: null,
    pageSize: 4096,
  };

  console.log(`Connecting to ${options.host}:${options.port}${options.database} as ${options.user} ...`);
  const db = await connect(options);
  try {
    const studyId = await resolveStudyId(db, studyTitle, args.study);

    const f1 = await loadF1(db, studyId);
    const perspectivesPresent = await loadPerspectivesPresent(db, f1 ? f1.ID_RUN : null);
    const allPerspectives = await loadAllPerspectives(db);
    const f2 = await loadF2(db, studyId);
    const f3 = await loadF3(db, studyId);
    const f4 = await loadF4(db, studyId);
    const f5 = await loadF5(db, studyId);
    const f6 = await loadF6(db, studyId);
    const f7 = await loadF7(db, studyId);

    console.log(`Study "${studyTitle}" (ID_STUDY=${studyId}).`);
    console.log(`F1: ${f1 ? 'real run ID_RUN=' + f1.ID_RUN : 'not available'}`);
    console.log(`F2: ${f2 ? 'real run ID_LATENT_RUN=' + f2.ID_LATENT_RUN : 'not available'}`);
    console.log(`F3: ${f3 ? 'real run ID_DISTANCE_RUN=' + f3.ID_DISTANCE_RUN : 'not available'}`);
    console.log(`F4: ${f4 ? 'real run ID_CDI_RUN=' + f4.ID_CDI_RUN : 'not available'}`);
    console.log(`F5: ${f5 ? 'real run ID_VISDEPTH_RUN=' + f5.ID_VISDEPTH_RUN : 'not available'}`);
    console.log(`F6: ${f6 ? 'real run ID_TRAJECTORY_RUN=' + f6.ID_TRAJECTORY_RUN : 'not available'}`);
    console.log(`F7: ${f7 ? 'real run ID_RELMODEL_RUN=' + f7.ID_RELMODEL_RUN : 'not available'}`);

    const html = buildPageHtml({ studyTitle, study: args.study, studyId, perspectivesPresent, allPerspectives, f1, f2, f3, f4, f5, f6, f7 });
    const filename = buildFilename(args.study, studyTitle, timestamp);
    const outPath = path.join(outDir, filename);

    if (args.dryRun) {
      console.log(`[DRY RUN] Would write ${outPath}`);
      return;
    }
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
    console.log(`Wrote ${outPath}`);
  } finally {
    db.detach();
  }
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
