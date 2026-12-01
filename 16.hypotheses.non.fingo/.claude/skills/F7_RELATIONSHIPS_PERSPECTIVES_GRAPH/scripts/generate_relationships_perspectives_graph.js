#!/usr/bin/env node
/**
 * F7_RELATIONSHIPS_PERSPECTIVES_GRAPH
 *
 * Renders this folder's own "linear model versus nonlinear alternative" figure (this layer's own
 * mathematical foundation, section 11.1 -- right above its own caption, which explicitly names
 * ITS OWN figure a demonstration, never real data) for one study, as a standalone HTML page with
 * two deliberately different cards:
 *
 *   Card 1 (real) -- F7_RELATIONSHIPS_PERSPECTIVES's own real, fitted ADDITIVE_LINEAR
 *   relationship (and, when available, LINEAR_WITH_INTERACTION) for this study: every point a
 *   real GDX_HNF_RELMODEL_VALUE row, the line a real, already-fitted coefficient -- never
 *   recomputed here.
 *
 *   Card 2 (demonstration) -- three illustrative curves of increasing flexibility, kept exactly
 *   as illustrative as the document's own figure insists its own version is. "Different
 *   functional flexibility" is a general mathematical idea, not a study-specific empirical fact,
 *   so this card is never claimed to be fitted to any real data, for any study.
 *
 * Reads the already-written GDX_HNF_RELMODEL_RUN/TERM/VALUE rows
 * (F7_RELATIONSHIPS_PERSPECTIVES's own output) -- a fitted model is a real compute result worth
 * freezing once, the same posture this folder's F4/F6 GRAPH skills already take toward their own
 * upstream *_RUN tables; this script never recomputes a coefficient or re-fits anything.
 *
 * For a single-predictor ADDITIVE_LINEAR run, the plotted x-coordinate (the real perspective
 * composite) is recovered algebraically from FITTED_VALUE and the run's own real
 * intercept/coefficient (x = (fitted - intercept) / coefficient) -- exact, since FITTED_VALUE is
 * already a deterministic linear function of x with both constants already real and frozen; no
 * re-reading of GDX_HNF_FEATURE_VALUE is needed. For a run with more than one real predictor
 * (where no single x exists to plot against), this script falls back to a fitted-vs-actual
 * scatter with the 45-degree "perfect fit" diagonal -- works for any predictor count.
 *
 * Usage:
 *   node generate_relationships_perspectives_graph.js --study <slug>
 *     [--additive-run-id <id>] [--interaction-run-id <id>]
 *     [--out-dir <path>] [--intake-dir <path>] [--dry-run] [--sample]
 *
 *   --study <slug>               REQUIRED outside --sample. Same slug F1/F4/F6/F7 use.
 *   --additive-run-id <id>        optional. A specific GDX_HNF_RELMODEL_RUN.ID_RELMODEL_RUN
 *                                 (MODEL_KIND='ADDITIVE_LINEAR', must already be fit) instead of
 *                                 the study's latest such run.
 *   --interaction-run-id <id>     optional. A specific GDX_HNF_RELMODEL_RUN.ID_RELMODEL_RUN
 *                                 (MODEL_KIND='LINEAR_WITH_INTERACTION') instead of the study's
 *                                 latest -- shown as "not available" with its own real reason
 *                                 when it was not actually fit.
 *   --out-dir <path>              optional. Defaults to this folder (16.hypotheses.non.fingo/).
 *   --intake-dir <path>           optional override of the default new_study_intake/<slug>/
 *                                 location.
 *   --dry-run                      computes and logs everything (runs, person/term counts),
 *                                 writes no file.
 *   --sample                       renders from embedded, clearly-labeled sample data for card 1
 *                                 instead of connecting to Firebird; card 2 is always the same
 *                                 illustrative demonstration either way.
 *
 * Connection (real mode): entirely from environment variables (see ../.env.example). Never
 * hardcode credentials here.
 */

const fs = require('fs');
const path = require('path');
const Firebird = require('node-firebird');
const { pageShell, renderRealFitCard, emptyRealCard, renderFlexibilityDemoCard, hookTooltips } = require('./chart_renderer');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

function parseArgs(argv) {
  const args = { study: null, additiveRunId: null, interactionRunId: null, outDir: null, intakeDir: null, dryRun: false, sample: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--sample') args.sample = true;
    else if (a === '--study') args.study = argv[++i];
    else if (a === '--additive-run-id') args.additiveRunId = parseInt(argv[++i], 10);
    else if (a === '--interaction-run-id') args.interactionRunId = parseInt(argv[++i], 10);
    else if (a === '--out-dir') args.outDir = argv[++i];
    else if (a === '--intake-dir') args.intakeDir = argv[++i];
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.sample && !args.study) {
    throw new Error('--study <slug> is required (same slug F1/F4/F6/F7 use), unless --sample is passed.');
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

/** 0.new.instrument/new_study_intake/<slug>/intake.json, resolved relative to this script
 * (16.hypotheses.non.fingo/.claude/skills/F7_RELATIONSHIPS_PERSPECTIVES_GRAPH/scripts) -- same
 * depth/shape as this folder's other GRAPH skills' resolveIntakePath(). */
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
  return `f7_relationships_perspectives_graph__${studySlug}__${slugifyForFilename(studyTitle)}__${timestamp}.html`;
}

async function resolveStudyId(db, studyTitle, studySlug) {
  const rows = await query(db, 'SELECT FIRST 1 ID_STUDY FROM GDX_PSY_STUDY WHERE TITLE = ?', [studyTitle]);
  if (rows.length === 0) {
    throw new Error(`Study "${studyTitle}" (slug "${studySlug}") not found in GDX_PSY_STUDY. Run GDX_SKILL_RECORD_NEW_STUDY first.`);
  }
  return rows[0].ID_STUDY;
}

/** Resolves a GDX_HNF_RELMODEL_RUN by (study, model kind): an explicit id (validated to belong
 * to this study and to this model kind), or else the study's latest of that kind. Returns null
 * when none exists at all (never an error -- the caller renders an explicit "not available"
 * card instead). */
async function resolveRelModelRun(db, studyId, studyTitle, modelKind, explicitId) {
  const selectSql = `SELECT ID_RELMODEL_RUN, ID_STUDY, MODEL_KIND, OUTCOME_LABEL, PREDICTOR_COUNT, PERSON_COUNT, INTERCEPT, R_SQUARED, MODEL_SCOPE_NOTE, RUN_LABEL FROM GDX_HNF_RELMODEL_RUN`;
  if (explicitId !== null && explicitId !== undefined && !Number.isNaN(explicitId)) {
    const rows = await query(db, `${selectSql} WHERE ID_RELMODEL_RUN = ?`, [explicitId]);
    if (rows.length === 0) throw new Error(`No GDX_HNF_RELMODEL_RUN with ID_RELMODEL_RUN=${explicitId}.`);
    const run = rows[0];
    if (run.ID_STUDY !== studyId) throw new Error(`GDX_HNF_RELMODEL_RUN ID_RELMODEL_RUN=${explicitId} belongs to a different study (ID_STUDY=${run.ID_STUDY}), not "${studyTitle}".`);
    if (run.MODEL_KIND !== modelKind) throw new Error(`GDX_HNF_RELMODEL_RUN ID_RELMODEL_RUN=${explicitId} is MODEL_KIND='${run.MODEL_KIND}', not '${modelKind}'.`);
    return run;
  }
  const rows = await query(db, `${selectSql} WHERE ID_STUDY = ? AND MODEL_KIND = ? ORDER BY GENERATED_AT DESC, ID_RELMODEL_RUN DESC`, [studyId, modelKind]);
  return rows.length ? rows[0] : null;
}

async function loadTerms(db, relmodelRunId) {
  const rows = await query(db, `
    SELECT T.TERM_ORDER, T.TERM_KIND, T.ID_PERSPECTIVE_1, T.ID_PERSPECTIVE_2, T.COEFFICIENT, P1.SYMBOL_CODE AS SYMBOL_1, P2.SYMBOL_CODE AS SYMBOL_2
    FROM GDX_HNF_RELMODEL_TERM T
    JOIN GDX_HNF_PERSPECTIVE P1 ON P1.ID_PERSPECTIVE = T.ID_PERSPECTIVE_1
    LEFT JOIN GDX_HNF_PERSPECTIVE P2 ON P2.ID_PERSPECTIVE = T.ID_PERSPECTIVE_2
    WHERE T.ID_RELMODEL_RUN = ? ORDER BY T.TERM_ORDER`, [relmodelRunId]);
  return rows;
}

async function loadValues(db, relmodelRunId) {
  const rows = await query(db, `SELECT ID_PERSON, OUTCOME_VALUE, FITTED_VALUE FROM GDX_HNF_RELMODEL_VALUE WHERE ID_RELMODEL_RUN = ? ORDER BY ID_PERSON`, [relmodelRunId]);
  return rows.map((r) => ({ personId: r.ID_PERSON, outcome: Number(r.OUTCOME_VALUE), fitted: Number(r.FITTED_VALUE) }));
}

/** Builds the real-fit card's own data, choosing the plotting mode by real predictor count --
 * see file header. Returns null when the run has no real fit (not yet computed, or
 * MODEL_KIND='GENERAL_NONLINEAR', which never has one). */
function buildRealCardData(run, terms, values) {
  if (!run || run.PERSON_COUNT === null || run.PERSON_COUNT === undefined) return null;
  if (run.PREDICTOR_COUNT === 1 && terms.length === 1 && terms[0].TERM_KIND === 'MAIN_EFFECT') {
    const slope = Number(terms[0].COEFFICIENT);
    const intercept = Number(run.INTERCEPT);
    const xLabel = terms[0].SYMBOL_1;
    const points = values.map((v) => ({ personId: v.personId, x: (v.fitted - intercept) / slope, y: v.outcome }));
    return { points, line: { slope, intercept }, lineLabel: `Fitted line: y = ${intercept.toFixed(3)} + ${slope.toFixed(3)}×${xLabel}`, xLabel, yLabel: 'Outcome (real)', mode: 'single-predictor' };
  }
  const points = values.map((v) => ({ personId: v.personId, x: v.fitted, y: v.outcome }));
  return { points, line: { slope: 1, intercept: 0 }, lineLabel: 'y = x (perfect fit)', xLabel: 'Fitted outcome (model)', yLabel: 'Outcome (real)', mode: 'fitted-vs-actual' };
}

/** Embedded, explicitly-labeled sample data for --sample card 1 -- NOT from any real study.
 * Twelve synthetic (Psi, y) pairs, enough to exercise the single-predictor plotting mode. */
function buildSampleRealCard() {
  const psi = [-1.2, -0.8, -0.5, -0.3, -0.1, 0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.3];
  const y = psi.map((p, i) => 0.05 + 0.5 * p + (i % 3 === 0 ? 0.15 : -0.1));
  const points = psi.map((x, i) => ({ personId: `SAMPLE-${i + 1}`, x, y: y[i] }));
  return { points, line: { slope: 0.5, intercept: 0.05 }, lineLabel: 'Fitted line: y = 0.050 + 0.500×Psi (illustrative)', xLabel: 'Psi (illustrative)', yLabel: 'Outcome (illustrative)', mode: 'single-predictor' };
}

function buildPageHtml({ studyTitle, study, additiveCard, additiveMeta, interactionCard, interactionMeta, sample }) {
  const card1 = additiveCard
    ? renderRealFitCard({ titleLine: `ADDITIVE_LINEAR -- ${additiveMeta.outcomeLabel || 'real outcome'}`, subtitle: additiveMeta.subtitle, xLabel: additiveCard.xLabel, yLabel: additiveCard.yLabel, points: additiveCard.points, line: additiveCard.line, lineLabel: additiveCard.lineLabel, r2: additiveMeta.r2, cardId: 'additive' })
    : emptyRealCard({ titleLine: 'ADDITIVE_LINEAR', reason: additiveMeta.reason });

  const card2 = interactionCard
    ? renderRealFitCard({ titleLine: `LINEAR_WITH_INTERACTION -- ${interactionMeta.outcomeLabel || 'real outcome'}`, subtitle: interactionMeta.subtitle, xLabel: interactionCard.xLabel, yLabel: interactionCard.yLabel, points: interactionCard.points, line: interactionCard.line, lineLabel: interactionCard.lineLabel, r2: interactionMeta.r2, cardId: 'interaction' })
    : emptyRealCard({ titleLine: 'LINEAR_WITH_INTERACTION', reason: interactionMeta.reason });

  const card3 = renderFlexibilityDemoCard({ cardId: 'flex-demo' });

  const title = `Linear model vs. nonlinear alternative -- ${studyTitle}`;
  const description =
    'The first two cards are this study\'s own REAL, already-fitted relationships between real ' +
    'perspective scores and a real outcome -- never recomputed here. The third card is a ' +
    'DEMONSTRATION of functional flexibility, kept exactly as illustrative as this layer\'s own ' +
    'figure insists its version is -- never fitted to any real data, for any study.';

  const metaLines = [
    sample ? 'SAMPLE DATA (card 1 only) -- embedded illustrative values, not from any real study or database. Re-run without --sample against a real study.' : null,
    `Study: ${studyTitle} (slug "${study}")`,
    'Every fitted relationship shown is a STATISTICAL ASSOCIATION only -- never a cause, never a philosophical interpretation.',
  ].filter(Boolean);

  return pageShell({
    title,
    description,
    metaLines,
    bodyHtml: card1 + card2 + card3,
    script: hookTooltips(),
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
    const additiveCard = buildSampleRealCard();
    const html = buildPageHtml({
      studyTitle, study: args.study || 'sample',
      additiveCard, additiveMeta: { outcomeLabel: 'illustrative outcome', subtitle: 'SAMPLE DATA -- not a real study.', r2: null },
      interactionCard: null, interactionMeta: { reason: 'not generated for --sample (card 1 alone demonstrates the single-predictor plotting mode).' },
      sample: true,
    });
    const filename = buildFilename(args.study || 'sample', studyTitle, timestamp);
    console.log(`[SAMPLE] ${additiveCard.points.length} point(s) for card 1; card 3 is always the same illustrative demonstration.`);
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
    // real text for any BLOB column read in a SELECT (here, GDX_HNF_RELMODEL_RUN.MODEL_SCOPE_
    // NOTE) -- this script displays that note directly, so it needs the real string, not a
    // callback whose own source code would otherwise leak into the rendered page.
    blobAsText: true,
    lowercase_keys: false,
    role: null,
    pageSize: 4096,
  };

  console.log(`Connecting to ${options.host}:${options.port}${options.database} as ${options.user} ...`);
  const db = await connect(options);
  try {
    const studyId = await resolveStudyId(db, studyTitle, args.study);

    const additiveRun = await resolveRelModelRun(db, studyId, studyTitle, 'ADDITIVE_LINEAR', args.additiveRunId);
    let additiveCard = null;
    const additiveMeta = { outcomeLabel: additiveRun ? additiveRun.OUTCOME_LABEL : null, r2: additiveRun ? (additiveRun.R_SQUARED === null ? null : Number(additiveRun.R_SQUARED)) : null, subtitle: additiveRun ? additiveRun.RUN_LABEL : '', reason: null };
    if (!additiveRun) {
      additiveMeta.reason = `No ADDITIVE_LINEAR GDX_HNF_RELMODEL_RUN found for study "${studyTitle}". Run F7_RELATIONSHIPS_PERSPECTIVES --study ${JSON.stringify(studyTitle)} --outcome-feature <codes> first.`;
    } else if (additiveRun.PERSON_COUNT === null) {
      additiveMeta.reason = additiveRun.MODEL_SCOPE_NOTE || 'This run was not actually fit.';
    } else {
      const terms = await loadTerms(db, additiveRun.ID_RELMODEL_RUN);
      const values = await loadValues(db, additiveRun.ID_RELMODEL_RUN);
      additiveCard = buildRealCardData(additiveRun, terms, values);
    }

    const interactionRun = await resolveRelModelRun(db, studyId, studyTitle, 'LINEAR_WITH_INTERACTION', args.interactionRunId);
    let interactionCard = null;
    const interactionMeta = { outcomeLabel: interactionRun ? interactionRun.OUTCOME_LABEL : null, r2: interactionRun ? (interactionRun.R_SQUARED === null ? null : Number(interactionRun.R_SQUARED)) : null, subtitle: interactionRun ? interactionRun.RUN_LABEL : '', reason: null };
    if (!interactionRun) {
      interactionMeta.reason = `No LINEAR_WITH_INTERACTION GDX_HNF_RELMODEL_RUN found for study "${studyTitle}".`;
    } else if (interactionRun.PERSON_COUNT === null) {
      interactionMeta.reason = interactionRun.MODEL_SCOPE_NOTE || 'This run was not actually fit.';
    } else {
      const terms = await loadTerms(db, interactionRun.ID_RELMODEL_RUN);
      const values = await loadValues(db, interactionRun.ID_RELMODEL_RUN);
      interactionCard = buildRealCardData(interactionRun, terms, values);
    }

    console.log(`Study "${studyTitle}" (ID_STUDY=${studyId}).`);
    console.log(additiveCard ? `ADDITIVE_LINEAR: ${additiveCard.points.length} real point(s), mode=${additiveCard.mode}.` : `ADDITIVE_LINEAR: not available -- ${additiveMeta.reason}`);
    console.log(interactionCard ? `LINEAR_WITH_INTERACTION: ${interactionCard.points.length} real point(s), mode=${interactionCard.mode}.` : `LINEAR_WITH_INTERACTION: not available -- ${interactionMeta.reason}`);

    if (!additiveCard && !interactionCard) {
      throw new Error('Neither ADDITIVE_LINEAR nor LINEAR_WITH_INTERACTION has a real fit for this study -- nothing real to plot in card 1/2.');
    }

    const html = buildPageHtml({ studyTitle, study: args.study, additiveCard, additiveMeta, interactionCard, interactionMeta, sample: false });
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
