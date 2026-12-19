#!/usr/bin/env node
/**
 * GDX_SKILL_LIST_ASSOCIATIONS
 *
 * Framework-wide, NOT study-scoped: lists every conceptual/interpretive
 * correspondence GDX_HUMAN currently claims between its different
 * perspectives -- e.g. "chakra N corresponds to septenary level N", "the
 * Five Ways run from septenary level 4 to 6", "psychometric variable X sits
 * at septenary level Y", "variable X's high score reads as virtue Z".
 *
 * These are NOT participant results -- they are catalog/reference rows that
 * exist once for the whole framework, independent of any --study. This is
 * the deliberate difference from GDX_SKILL_IDENTIFY_VIRTUES /
 * GDX_SKILL_LINK_SUGGESTIONS, which score one study's participants; this
 * skill inventories the fixed judgment calls those (and other) skills
 * read from.
 *
 * Every source this skill reads is a real row in Firebird -- GDX_PSY_CHAKRA,
 * GDX_PSY_CHAKRA_VAR_MAP, GDX_TA_WAY_SEPT_MAP, GDX_PSY_SEPT_LEVEL_PSY_MAP, and
 * GDX_VT_VARIABLE_VIRTUE_MAP x GDX_VT_VIRTUE for Virtology -- most with a
 * CONFIDENCE_LEVEL column (HIGH/MEDIUM/LOW/SPECULATIVE) and a
 * NUMBER_CONFIRMATIONS column. The one exception is GDX_PSY_CHAKRA, a fixed
 * 7-row catalog with neither column (see Section 1's own note).
 *
 * GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS writes exactly these rows, scoped
 * by EITHER a GDX_PSY_VARIABLE (--variable/--variable-id) OR one of the 7
 * Trivium/Quadrivium liberal arts (--liberal-art, ID_LIBERAL_ART --
 * gdx_liberal_art.sql) into GDX_PSY_SEPT_LEVEL_PSY_MAP, GDX_TA_WAY_SEPT_MAP
 * or GDX_PSY_CHAKRA_VAR_MAP. Sections 1b/2b/3 below report both sources side
 * by side with a "Source" column (sourceCell()), and the conceptual Section 2
 * (the original 5 Way<->Level rows) explicitly excludes liberal-art rows
 * (ID_LIBERAL_ART IS NULL) alongside variable rows (ID_VARIABLE IS NULL), so
 * a --liberal-art association never silently inflates that 5-row catalog.
 *
 * 2026-10-15: the Virtology section used to read two hand-written
 * virtue_knowledge.js copies (code, never touching Firebird) instead of a
 * database table -- GDX_SKILL_LINK_SUGGESTIONS and GDX_SKILL_IDENTIFY_VIRTUES
 * made the same switch at the same time, to GDX_VT_VARIABLE_VIRTUE_MAP /
 * GDX_VT_VIRTUE (12.gdx.virtology/virtology_model_firebird25.sql). Those two
 * virtue_knowledge.js files still exist but are no longer read by anything
 * in the project.
 *
 * Read-only: never writes to Firebird or Neo4j. Writes one timestamped
 * Markdown report to 14.metaphysical.measuring.instrument/ AND prints it to
 * the screen.
 *
 * Usage:
 *   node list_associations.js [--sample] [--detail] [--out <path>]
 *
 *   --sample  use embedded synthetic data for every section (no DB
 *             connection) -- including Virtology, now that it is DB-backed
 *             too.
 *   --detail  add two columns -- "Confirmed By" and "Institution" -- to
 *             every section that has a NUMBER_CONFIRMATIONS column
 *             (1b, 2, 2b, 3, 4), sourced from that same table's
 *             CONFIRMATION_BY/NAME_INSTITUTION columns. Those two columns
 *             hold only the most recent confirmer, same as
 *             NUMBER_CONFIRMATIONS' own semantics; unconfirmed rows show
 *             "—". Without this flag the report is unchanged -- origin of
 *             each confirmation is the only thing this flag adds, since
 *             justification/confidence/confirmation-count are already
 *             printed by default.
 *   --out     override the default output path (14.metaphysical.measuring.instrument/
 *             Framework_Associations_<timestamp>.md)
 */

const fs = require('fs');
const path = require('path');
const Firebird = require('node-firebird');
const { assertAccountRegistered, AccountNotRegisteredError, NoInternetConnectionError, AccountEmailUnknownError } = require('../../../../../_shared/account_gate/check_account_registration');

const OUTPUT_DIR = path.join(__dirname, '..', '..', '..', '..');

function parseArgs(argv) {
  const args = { sample: false, detail: false, out: null };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--sample') args.sample = true;
    else if (argv[i] === '--detail') args.detail = true;
    else if (argv[i] === '--out') args.out = argv[++i];
    else throw new Error(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

function requireEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}. Copy .env.example to .env, fill it in, and export the vars first.`);
  return v;
}

function fbConnect(options) {
  return new Promise((resolve, reject) => Firebird.attach(options, (err, db) => (err ? reject(err) : resolve(db))));
}
function fbQuery(db, sql, params = []) {
  return new Promise((resolve, reject) => db.query(sql, params, (err, result) => (err ? reject(err) : resolve(result))));
}

// ----------------------------------------------------------------------
// Embedded --sample data -- illustrative only, shaped like the real tables.
// ----------------------------------------------------------------------
const SAMPLE_CHAKRA_ROWS = [
  { ORDER_NUM: 1, SANSKRIT_NAME: 'Muladhara', COMMON_NAME: 'Root Chakra', LEVEL_ORDER: 1, LEVEL_NAME: 'Physical Body', SEPTENARY_LEVEL_JUSTIFICATION: 'Corresponds to the Physical Body (level 1) -- both govern the material/instinctive base of existence' },
  { ORDER_NUM: 7, SANSKRIT_NAME: 'Sahasrara', COMMON_NAME: 'Crown Chakra', LEVEL_ORDER: 7, LEVEL_NAME: 'Atmic Body/Spirit', SEPTENARY_LEVEL_JUSTIFICATION: 'Corresponds to the Atmic Body/Spirit (level 7) -- both represent the top of the ladder of consciousness' },
];
const SAMPLE_WAY_ROWS = [
  { ORDER_NUM: 1, LATIN_NAME: 'Prima Via', ENGLISH_NAME: 'Argument from Motion', LEVEL_ORDER: 4, LEVEL_NAME: 'Lower Mental Body', CORRESPONDENCE_JUSTIFICATION: 'Reasons about concrete, observable change -- practical, this-worldly causal reasoning', CONFIDENCE_LEVEL: 'MEDIUM', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Maria Oliveira', NAME_INSTITUTION: 'Escola de Comando e Estado-Maior do Exército' },
  { ORDER_NUM: 5, LATIN_NAME: 'Quinta Via', ENGLISH_NAME: 'Argument from the Governance of the World', LEVEL_ORDER: 6, LEVEL_NAME: 'Buddhic Body', CORRESPONDENCE_JUSTIFICATION: 'Recognizing purpose/design in nature is an act of grasping meaning beyond mechanical description', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 0, CONFIRMATION_BY: null, NAME_INSTITUTION: null },
];
const SAMPLE_CHAKRA_VAR_ROWS = [
  { ORDER_NUM: 2, SANSKRIT_NAME: 'Svadhisthana', COMMON_NAME: 'Sacral Chakra', INSTRUMENT_LABEL: 'Engagement Scale', VARIABLE_LABEL: 'Vigor -> ENGAGvigor', ID_LIBERAL_ART: null, LIBERAL_ART_NAME: null, LIBERAL_ART_GROUP: null, RECORDED_BEHAVIOR: 'Vital energy invested in an activity', CORRESPONDENCE_JUSTIFICATION: 'Sacral chakra governs vital/creative energy, matching Vigor', CONFIDENCE_LEVEL: 'MEDIUM', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'João Pereira', NAME_INSTITUTION: 'Instituto Militar de Engenharia' },
  { ORDER_NUM: 6, SANSKRIT_NAME: 'Ajna', COMMON_NAME: 'Third Eye Chakra', INSTRUMENT_LABEL: 'Liberal Arts (Trivium/Quadrivium)', VARIABLE_LABEL: 'Geometry (Liberal Art)', ID_LIBERAL_ART: 5, LIBERAL_ART_NAME: 'Geometry', LIBERAL_ART_GROUP: 'QUADRIVIUM', RECORDED_BEHAVIOR: 'Perceiving ideal/abstract spatial form behind concrete figures', CORRESPONDENCE_JUSTIFICATION: 'Ajna governs insight/intuitive perception, matching Geometry\'s grasp of ideal form', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Paulo Nascimento', NAME_INSTITUTION: 'Instituto Militar de Engenharia' },
];
const SAMPLE_WAY_VAR_ROWS = [
  { ORDER_NUM: 5, LATIN_NAME: 'Quinta Via', ENGLISH_NAME: 'Argument from the Governance of the World', LEVEL_ORDER: 6, LEVEL_NAME: 'Buddhic Body', INSTRUMENT_LABEL: 'OT-7 Purpose Orientation', VARIABLE_LABEL: 'Teleological Reasoning -> OT7_teleo', ID_LIBERAL_ART: null, LIBERAL_ART_NAME: null, LIBERAL_ART_GROUP: null, RECORDED_BEHAVIOR: 'Attributing purpose/design to natural processes', CORRESPONDENCE_JUSTIFICATION: 'Direct operationalization of the Fifth Way\'s argument from governance/design', CONFIDENCE_LEVEL: 'MEDIUM', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Rita Fonseca', NAME_INSTITUTION: 'Escola de Comando e Estado-Maior do Exército' },
  { ORDER_NUM: 2, LATIN_NAME: 'Secunda Via', ENGLISH_NAME: 'Argument from Efficient Cause', LEVEL_ORDER: 4, LEVEL_NAME: 'Lower Mental Body', INSTRUMENT_LABEL: 'Liberal Arts (Trivium/Quadrivium)', VARIABLE_LABEL: 'Logic (Liberal Art)', ID_LIBERAL_ART: 2, LIBERAL_ART_NAME: 'Logic', LIBERAL_ART_GROUP: 'TRIVIUM', RECORDED_BEHAVIOR: 'Tracing a chain of causes to a first, uncaused cause', CORRESPONDENCE_JUSTIFICATION: 'Logic is the discipline of valid inference from cause to effect, matching the Second Way\'s causal-chain reasoning', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 0, CONFIRMATION_BY: null, NAME_INSTITUTION: null },
];
const SAMPLE_PSY_SEPT_ROWS = [
  { LEVEL_ORDER: 2, LEVEL_NAME: 'Vital/Etheric Body', INSTRUMENT_LABEL: 'Engagement Scale', VARIABLE_LABEL: 'Vigor -> ENGAGvigor', ID_LIBERAL_ART: null, LIBERAL_ART_NAME: null, LIBERAL_ART_GROUP: null, SAV_COLUMN: 'ENGAGvigor', VARIABLE_TYPE: 'PSYCHOMETRIC', RECORDED_BEHAVIOR: 'Disposition, energy, willingness to invest effort in studying', CORRESPONDENCE_JUSTIFICATION: 'Vigor is by definition vital energy applied to an activity -- a direct mapping', CONFIDENCE_LEVEL: 'HIGH', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Ana Souza', NAME_INSTITUTION: 'Academia Militar das Agulhas Negras' },
  { LEVEL_ORDER: 7, LEVEL_NAME: 'Atmic Body/Spirit', INSTRUMENT_LABEL: 'Block an1-an11 (undocumented, hypothesis)', VARIABLE_LABEL: 'Personal Fulfillment -> RealizPess', ID_LIBERAL_ART: null, LIBERAL_ART_NAME: null, LIBERAL_ART_GROUP: null, SAV_COLUMN: 'RealizPess', VARIABLE_TYPE: 'PSYCHOMETRIC', RECORDED_BEHAVIOR: 'Sense of ultimate fulfillment, purpose achieved', CORRESPONDENCE_JUSTIFICATION: 'The name and semantics suggest the highest level of meaning, beyond the abstract mind', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 0, CONFIRMATION_BY: null, NAME_INSTITUTION: null },
  { LEVEL_ORDER: 3, LEVEL_NAME: 'Astral/Emotional Body', INSTRUMENT_LABEL: 'Liberal Arts (Trivium/Quadrivium)', VARIABLE_LABEL: 'Rhetoric (Liberal Art)', ID_LIBERAL_ART: 3, LIBERAL_ART_NAME: 'Rhetoric', LIBERAL_ART_GROUP: 'TRIVIUM', SAV_COLUMN: null, VARIABLE_TYPE: null, RECORDED_BEHAVIOR: 'Persuading/moving an audience through emotionally resonant argument', CORRESPONDENCE_JUSTIFICATION: 'Rhetoric works on desire/emotion, matching the Astral/Emotional Body\'s domain', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Diego Araújo', NAME_INSTITUTION: 'Pontifícia Universidade Católica' },
];
const SAMPLE_VIRTUE_ROWS = [
  { SAV_COLUMN: 'ENGAGvigor', RECORDED_BEHAVIOR: 'Disposition and energy to invest effort in studying', JUSTIFICATION_DEFICIT: 'Low vigor is depletion of sustained energy -- Perseverance is the practice of maintaining effort despite wear, a direct antidote for the drop in disposition', JUSTIFICATION_STRENGTH: 'High vigor is sustained energy already in action -- a sign that Perseverance, the practice of maintaining effort despite wear, is already a resource present in this population', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Carlos Lima', NAME_INSTITUTION: 'Universidade Federal Fluminense', VIRTUE_NAME_PT: 'Perseverança', VIRTUE_NAME_EN: 'Perseverance', VIRTUE_ORDER_NUM: 10 },
  { SAV_COLUMN: 'RealizPess', RECORDED_BEHAVIOR: 'Sense of ultimate fulfillment, purpose achieved', JUSTIFICATION_DEFICIT: 'Maximal personal fulfillment is the direct psychological correlate of the Jungian process of individuation -- becoming a fully integrated Self', JUSTIFICATION_STRENGTH: 'An already-high sense of personal fulfillment is the direct psychological correlate of an Individuation process already underway -- the Self already on its way to integration', CONFIDENCE_LEVEL: 'SPECULATIVE', NUMBER_CONFIRMATIONS: 1, CONFIRMATION_BY: 'Beatriz Castro', NAME_INSTITUTION: 'Pontifícia Universidade Católica', VIRTUE_NAME_PT: 'Individuação', VIRTUE_NAME_EN: 'Individuation', VIRTUE_ORDER_NUM: 2 },
];

async function fetchVirtueLinks(fbDb) {
  const rows = await fbQuery(fbDb, `
    SELECT M.SAV_COLUMN AS SAV_COLUMN, M.RECORDED_BEHAVIOR AS RECORDED_BEHAVIOR,
           M.JUSTIFICATION_DEFICIT AS JUSTIFICATION_DEFICIT, M.JUSTIFICATION_STRENGTH AS JUSTIFICATION_STRENGTH,
           M.CONFIDENCE_LEVEL AS CONFIDENCE_LEVEL, M.NUMBER_CONFIRMATIONS AS NUMBER_CONFIRMATIONS,
           M.CONFIRMATION_BY AS CONFIRMATION_BY, M.NAME_INSTITUTION AS NAME_INSTITUTION,
           V.NAME_PT AS VIRTUE_NAME_PT, V.NAME_EN AS VIRTUE_NAME_EN, V.ORDER_NUM AS VIRTUE_ORDER_NUM
    FROM GDX_VT_VARIABLE_VIRTUE_MAP M
    JOIN GDX_VT_VIRTUE V ON V.ID_VIRTUE = M.ID_VIRTUE
    ORDER BY V.ORDER_NUM, M.ID_MAPPING`);
  return rows;
}

// ----------------------------------------------------------------------
// Firebird-backed sources
// ----------------------------------------------------------------------
async function fetchChakraLinks(fbDb) {
  const rows = await fbQuery(fbDb, `
    SELECT C.ORDER_NUM AS ORDER_NUM, C.SANSKRIT_NAME AS SANSKRIT_NAME, C.COMMON_NAME AS COMMON_NAME,
           L.ORDER_NUM AS LEVEL_ORDER, L.NAME AS LEVEL_NAME, C.SEPTENARY_LEVEL_JUSTIFICATION AS SEPTENARY_LEVEL_JUSTIFICATION
    FROM GDX_PSY_CHAKRA C
    JOIN GDX_PSY_SEPTENARY_LEVEL L ON L.ID_SEPTENARY_LEVEL = C.ID_SEPTENARY_LEVEL
    ORDER BY C.ORDER_NUM`);
  return rows;
}

async function fetchFiveWaysLinks(fbDb) {
  // Conceptual Way<->Level rows only (the original 5, with NEITHER a
  // variable NOR a liberal art attached). Rows where a concrete variable
  // OR a liberal art (GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS' --variable/
  // --variable-id or --liberal-art) was attached live in
  // fetchFiveWaysVariableLinks instead (see GDX_SKILL_RECORD_NEW_STUDY-independent
  // ot7_way_map_dml_firebird25.sql, 14.metaphysical.measuring.instrument). A
  // liberal-art-sourced row also has ID_VARIABLE IS NULL, so ID_LIBERAL_ART
  // must be checked too or it would silently pollute this conceptual section.
  const rows = await fbQuery(fbDb, `
    SELECT W.ORDER_NUM AS ORDER_NUM, W.LATIN_NAME AS LATIN_NAME, W.ENGLISH_NAME AS ENGLISH_NAME,
           L.ORDER_NUM AS LEVEL_ORDER, L.NAME AS LEVEL_NAME,
           M.CORRESPONDENCE_JUSTIFICATION AS CORRESPONDENCE_JUSTIFICATION, M.CONFIDENCE_LEVEL AS CONFIDENCE_LEVEL,
           M.NUMBER_CONFIRMATIONS AS NUMBER_CONFIRMATIONS,
           M.CONFIRMATION_BY AS CONFIRMATION_BY, M.NAME_INSTITUTION AS NAME_INSTITUTION
    FROM GDX_TA_WAY_SEPT_MAP M
    JOIN GDX_TA_WAY W ON W.ID_WAY = M.ID_WAY
    JOIN GDX_PSY_SEPTENARY_LEVEL L ON L.ID_SEPTENARY_LEVEL = M.ID_SEPTENARY_LEVEL
    WHERE M.ID_VARIABLE IS NULL AND M.ID_LIBERAL_ART IS NULL
    ORDER BY W.ORDER_NUM`);
  return rows;
}

async function fetchFiveWaysVariableLinks(fbDb) {
  // Concrete rows attached to GDX_TA_WAY_SEPT_MAP by
  // GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS -- either a psychometric/
  // metaphysical variable (metaphysical_variable_way_map_firebird25.sql
  // extension, e.g. OT-7) OR one of the 7 liberal arts (--liberal-art,
  // gdx_liberal_art.sql's ID_LIBERAL_ART extension). Both sources write
  // VARIABLE_LABEL/INSTRUMENT_LABEL, so they are reported in one table with
  // a Source column rather than two separate ones.
  const rows = await fbQuery(fbDb, `
    SELECT W.ORDER_NUM AS ORDER_NUM, W.LATIN_NAME AS LATIN_NAME, W.ENGLISH_NAME AS ENGLISH_NAME,
           L.ORDER_NUM AS LEVEL_ORDER, L.NAME AS LEVEL_NAME,
           M.INSTRUMENT_LABEL AS INSTRUMENT_LABEL, M.VARIABLE_LABEL AS VARIABLE_LABEL,
           M.ID_LIBERAL_ART AS ID_LIBERAL_ART, LAM.NAME AS LIBERAL_ART_NAME, LAM.GROUP_NAME AS LIBERAL_ART_GROUP,
           M.RECORDED_BEHAVIOR AS RECORDED_BEHAVIOR, M.CORRESPONDENCE_JUSTIFICATION AS CORRESPONDENCE_JUSTIFICATION,
           M.CONFIDENCE_LEVEL AS CONFIDENCE_LEVEL, M.NUMBER_CONFIRMATIONS AS NUMBER_CONFIRMATIONS,
           M.CONFIRMATION_BY AS CONFIRMATION_BY, M.NAME_INSTITUTION AS NAME_INSTITUTION
    FROM GDX_TA_WAY_SEPT_MAP M
    JOIN GDX_TA_WAY W ON W.ID_WAY = M.ID_WAY
    JOIN GDX_PSY_SEPTENARY_LEVEL L ON L.ID_SEPTENARY_LEVEL = M.ID_SEPTENARY_LEVEL
    LEFT JOIN GDX_LIBERAL_ART_MAP LAM ON LAM.ID_MAPPING = M.ID_LIBERAL_ART
    WHERE M.ID_VARIABLE IS NOT NULL OR M.ID_LIBERAL_ART IS NOT NULL
    ORDER BY W.ORDER_NUM, M.ID_MAPPING`);
  return rows;
}

async function fetchChakraVarLinks(fbDb) {
  // Concrete rows linking a Kundalini Chakra to a psychometric/metaphysical
  // variable OR one of the 7 liberal arts (metaphysical_variable_chakra_map_firebird25.sql
  // + gdx_liberal_art.sql's ID_LIBERAL_ART extension, both written by
  // GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS via --variable/--variable-id or
  // --liberal-art). Distinct from fetchChakraLinks: that one is the
  // conceptual chakra<->septenary-level table (GDX_PSY_CHAKRA), which has no
  // NUMBER_CONFIRMATIONS column; this one does.
  const rows = await fbQuery(fbDb, `
    SELECT C.ORDER_NUM AS ORDER_NUM, C.SANSKRIT_NAME AS SANSKRIT_NAME, C.COMMON_NAME AS COMMON_NAME,
           M.INSTRUMENT_LABEL AS INSTRUMENT_LABEL, M.VARIABLE_LABEL AS VARIABLE_LABEL,
           M.ID_LIBERAL_ART AS ID_LIBERAL_ART, LAM.NAME AS LIBERAL_ART_NAME, LAM.GROUP_NAME AS LIBERAL_ART_GROUP,
           M.RECORDED_BEHAVIOR AS RECORDED_BEHAVIOR, M.CORRESPONDENCE_JUSTIFICATION AS CORRESPONDENCE_JUSTIFICATION,
           M.CONFIDENCE_LEVEL AS CONFIDENCE_LEVEL, M.NUMBER_CONFIRMATIONS AS NUMBER_CONFIRMATIONS,
           M.CONFIRMATION_BY AS CONFIRMATION_BY, M.NAME_INSTITUTION AS NAME_INSTITUTION
    FROM GDX_PSY_CHAKRA_VAR_MAP M
    JOIN GDX_PSY_CHAKRA C ON C.ID_CHAKRA = M.ID_CHAKRA
    LEFT JOIN GDX_LIBERAL_ART_MAP LAM ON LAM.ID_MAPPING = M.ID_LIBERAL_ART
    ORDER BY C.ORDER_NUM, M.ID_MAPPING`);
  return rows;
}

async function fetchPsySeptenaryLinks(fbDb) {
  // Rows sourced from a psychometric/metaphysical variable OR a liberal art
  // (same --variable/--variable-id vs. --liberal-art distinction as the Way
  // and Chakra fetches above). ID_VARIABLE is NULL for a liberal-art row, so
  // the SAV_COLUMN/VARIABLE_TYPE lookup below correctly comes back NULL for
  // those -- the report builder uses ID_LIBERAL_ART to label them instead of
  // misreporting them as "not yet reconciled with the catalog".
  const rows = await fbQuery(fbDb, `
    SELECT L.ORDER_NUM AS LEVEL_ORDER, L.NAME AS LEVEL_NAME,
           M.INSTRUMENT_LABEL AS INSTRUMENT_LABEL, M.VARIABLE_LABEL AS VARIABLE_LABEL,
           M.ID_LIBERAL_ART AS ID_LIBERAL_ART, LAM.NAME AS LIBERAL_ART_NAME, LAM.GROUP_NAME AS LIBERAL_ART_GROUP,
           DV.SAV_COLUMN AS SAV_COLUMN, V.VARIABLE_TYPE AS VARIABLE_TYPE,
           M.RECORDED_BEHAVIOR AS RECORDED_BEHAVIOR, M.CORRESPONDENCE_JUSTIFICATION AS CORRESPONDENCE_JUSTIFICATION,
           M.CONFIDENCE_LEVEL AS CONFIDENCE_LEVEL, M.NUMBER_CONFIRMATIONS AS NUMBER_CONFIRMATIONS,
           M.CONFIRMATION_BY AS CONFIRMATION_BY, M.NAME_INSTITUTION AS NAME_INSTITUTION
    FROM GDX_PSY_SEPT_LEVEL_PSY_MAP M
    JOIN GDX_PSY_SEPTENARY_LEVEL L ON L.ID_SEPTENARY_LEVEL = M.ID_SEPTENARY_LEVEL
    LEFT JOIN DW_DIM_VARIABLE DV ON DV.ID_VARIABLE = M.ID_VARIABLE
    LEFT JOIN GDX_PSY_VARIABLE V ON V.ID_VARIABLE = M.ID_VARIABLE
    LEFT JOIN GDX_LIBERAL_ART_MAP LAM ON LAM.ID_MAPPING = M.ID_LIBERAL_ART
    ORDER BY L.ORDER_NUM, M.ID_MAPPING`);
  return rows;
}

// ----------------------------------------------------------------------
// Report
// ----------------------------------------------------------------------
function confidenceCounts(rows, field) {
  const counts = { HIGH: 0, MEDIUM: 0, LOW: 0, SPECULATIVE: 0, '(sem campo)': 0 };
  for (const r of rows) {
    const c = r[field];
    if (c && counts[c] !== undefined) counts[c]++;
    else counts['(sem campo)']++;
  }
  return counts;
}

function sumConfirmations(rows) {
  return rows.reduce((total, r) => total + (Number(r.NUMBER_CONFIRMATIONS) || 0), 0);
}

function confirmedByCell(r) {
  return r.CONFIRMATION_BY || '—';
}

function institutionCell(r) {
  return r.CONFIRMATION_BY ? (r.NAME_INSTITUTION || '—') : '—';
}

/** Every row in sections 1b/2b/3 is written by GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS
 * from exactly one of two sources -- a GDX_PSY_VARIABLE (--variable/--variable-id)
 * or one of the 7 Trivium/Quadrivium liberal arts (--liberal-art, ID_LIBERAL_ART).
 * This cell makes that source explicit instead of leaving it to be inferred
 * from the VARIABLE_LABEL text. */
function sourceCell(r) {
  return r.ID_LIBERAL_ART
    ? `Liberal Art: ${r.LIBERAL_ART_NAME || '?'} (${r.LIBERAL_ART_GROUP || '?'})`
    : 'Variable';
}

function buildReport({ chakraRows, chakraVarRows, wayRows, wayVarRows, psyRows, virtueRows, sample, detail, host, timestamp }) {
  const lines = [];

  lines.push('# GDX_HUMAN — Conceptual Associations Between Perspectives');
  lines.push('');
  lines.push(`> Generated ${timestamp} by \`GDX_SKILL_LIST_ASSOCIATIONS\`${detail ? ' (--detail: every section below includes who confirmed each row and their institution)' : ''}.`);
  lines.push('> Scope: the whole framework — **not** per study. Every row below is catalog/reference data, the same for any study.');
  lines.push(`> Source: DDL from \`3.septenary.constitution\`, \`4.kundalini.chakras\`, \`5.five.ways.tomas.aquino\`, \`2.relational.model.psychometrics\`, \`7.multidimensional.database\`, \`12.gdx.virtology\`${sample ? ' — **SAMPLE DATA, not a real read**' : ` — live read from ${host}`}.`);
  lines.push('>');
  lines.push('> **Every association below is a real row in Firebird**, most with a `CONFIDENCE_LEVEL` column (`HIGH`/`MEDIUM`/`LOW`/`SPECULATIVE`) and a `NUMBER_CONFIRMATIONS` column (independent corroborations, separate from confidence). The one exception is `GDX_PSY_CHAKRA` (Section 1), a 7-row catalog that predates both columns and has neither — flagged explicitly in its own section, not silently treated as confirmed or graded.');
  lines.push('> This command does not judge whether a correspondence is "correct" — it only lists what has already been decided somewhere in the framework, with the justification that already existed, and flags where a decision has no recorded confidence or confirmation.');
  if (detail) {
    lines.push('>');
    lines.push('> **`--detail` mode:** each section with a `NUMBER_CONFIRMATIONS` column also shows two extra columns, **Confirmed By** (`CONFIRMATION_BY`) and **Institution** (`NAME_INSTITUTION`) — who gave the most recent independent confirmation, and their institution. Like `NUMBER_CONFIRMATIONS` itself, these two columns hold only the most recent confirmer, not a full history; an unconfirmed row (`NUMBER_CONFIRMATIONS = 0`) shows `—` in both.');
  }
  lines.push('');

  // Section 1: Chakras
  lines.push('## 1. Kundalini Chakras ↔ Septenary Constitution');
  lines.push('');
  lines.push(`Source: \`GDX_PSY_CHAKRA\` (4.kundalini.chakras) × \`GDX_PSY_SEPTENARY_LEVEL\` (3.septenary.constitution) — **DATABASE**, ${chakraRows.length} of 7 chakras.`);
  lines.push('');
  lines.push('**Note:** this table has no `CONFIDENCE_LEVEL` column (unlike the following two) — the load script\'s header (`chakras_model_firebird25.sql`) treats the whole correspondence as "symbolic/interpretive, not an empirical finding," with no per-row grade.');
  lines.push('');
  lines.push('| Order | Chakra | Septenary Level | Justification |');
  lines.push('|---|---|---|---|');
  for (const r of chakraRows) {
    lines.push(`| ${r.ORDER_NUM} | ${r.SANSKRIT_NAME} (${r.COMMON_NAME}) | #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${(r.SEPTENARY_LEVEL_JUSTIFICATION || '').trim()} |`);
  }
  lines.push('');

  // Section 1b: Metaphysical Variables & Liberal Arts <-> Chakras (GDX_PSY_CHAKRA_VAR_MAP)
  if (chakraVarRows.length > 0) {
    const chakraLibArtCount = chakraVarRows.filter((r) => r.ID_LIBERAL_ART).length;
    lines.push('## 1b. Variables & Liberal Arts ↔ Kundalini Chakras');
    lines.push('');
    lines.push(`Source: \`GDX_PSY_CHAKRA_VAR_MAP\` (14.metaphysical.measuring.instrument/metaphysical_variable_chakra_map_firebird25.sql, extended by \`gdx_liberal_art.sql\`'s \`ID_LIBERAL_ART\`) — **DATABASE**, ${chakraVarRows.length} concrete correspondence(s), written one at a time by \`GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS\`${chakraLibArtCount > 0 ? ` (${chakraLibArtCount} sourced from a liberal art via \`--liberal-art\`, ${chakraVarRows.length - chakraLibArtCount} from a \`GDX_PSY_VARIABLE\` via \`--variable\`/\`--variable-id\`)` : ''}.`);
    lines.push('');
    if (detail) {
      lines.push('| Chakra | Source | Instrument | Variable | What it measures | Confidence | Confirmations | Confirmed By | Institution | Justification |');
      lines.push('|---|---|---|---|---|---|---|---|---|---|');
      for (const r of chakraVarRows) {
        lines.push(`| ${r.SANSKRIT_NAME} (${r.COMMON_NAME}) | ${sourceCell(r)} | ${(r.INSTRUMENT_LABEL || '').trim()} | ${(r.VARIABLE_LABEL || '').trim()} | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${confirmedByCell(r)} | ${institutionCell(r)} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
      }
    } else {
      lines.push('| Chakra | Source | Instrument | Variable | What it measures | Confidence | Confirmations | Justification |');
      lines.push('|---|---|---|---|---|---|---|---|');
      for (const r of chakraVarRows) {
        lines.push(`| ${r.SANSKRIT_NAME} (${r.COMMON_NAME}) | ${sourceCell(r)} | ${(r.INSTRUMENT_LABEL || '').trim()} | ${(r.VARIABLE_LABEL || '').trim()} | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
      }
    }
    lines.push('');
    lines.push(`Confirmations total: ${sumConfirmations(chakraVarRows)} (sum of \`NUMBER_CONFIRMATIONS\` across ${chakraVarRows.length} row(s)).`);
    lines.push('');
  }

  // Section 2: Five Ways
  lines.push('## 2. The Five Ways (Aquinas) ↔ Septenary Constitution');
  lines.push('');
  lines.push(`Source: \`GDX_TA_WAY_SEPT_MAP\` (5.five.ways.tomas.aquino) × \`GDX_PSY_SEPTENARY_LEVEL\` — **DATABASE**, ${wayRows.length} of 5 ways.`);
  lines.push('');
  if (detail) {
    lines.push('| Way | Septenary Level | Confidence | Confirmations | Confirmed By | Institution | Justification |');
    lines.push('|---|---|---|---|---|---|---|');
    for (const r of wayRows) {
      lines.push(`| ${r.ORDER_NUM}. ${r.LATIN_NAME} (${r.ENGLISH_NAME}) | #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${confirmedByCell(r)} | ${institutionCell(r)} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
    }
  } else {
    lines.push('| Way | Septenary Level | Confidence | Confirmations | Justification |');
    lines.push('|---|---|---|---|---|');
    for (const r of wayRows) {
      lines.push(`| ${r.ORDER_NUM}. ${r.LATIN_NAME} (${r.ENGLISH_NAME}) | #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
    }
  }
  lines.push('');
  lines.push('**Note:** level 7 (Atmic Body/Spirit) was deliberately left without an associated way — the 5 ways converge on the same conclusion ("this all men call God"), so mapping any way to level 7 would make the relation trivial/uninformative (see the comment in `five_ways_septenary_map_firebird25.sql`).');
  lines.push('');

  const wayConf = confidenceCounts(wayRows, 'CONFIDENCE_LEVEL');
  lines.push(`Confidence distribution: HIGH=${wayConf.HIGH}, MEDIUM=${wayConf.MEDIUM}, LOW=${wayConf.LOW}, SPECULATIVE=${wayConf.SPECULATIVE}. Confirmations total: ${sumConfirmations(wayRows)} (sum of \`NUMBER_CONFIRMATIONS\` across ${wayRows.length} row(s)).`);
  lines.push('');

  // Section 2b: Five Ways <-> concrete variable/liberal-art rows
  if (wayVarRows.length > 0) {
    const wayLibArtCount = wayVarRows.filter((r) => r.ID_LIBERAL_ART).length;
    lines.push('## 2b. Variables & Liberal Arts ↔ The Five Ways (Aquinas)');
    lines.push('');
    lines.push(`Source: \`GDX_TA_WAY_SEPT_MAP\` (same table as Section 2, extended by \`metaphysical_variable_way_map_firebird25.sql\` and \`gdx_liberal_art.sql\`'s \`ID_LIBERAL_ART\`) — **DATABASE**, ${wayVarRows.length} concrete correspondence(s), in addition to Section 2's 5 conceptual rows, written one at a time by \`GDX_SKILL_ASSOCIATE_CONSTRUCT_DIMENSIOS\`${wayLibArtCount > 0 ? ` (${wayLibArtCount} sourced from a liberal art via \`--liberal-art\`, ${wayVarRows.length - wayLibArtCount} from a \`GDX_PSY_VARIABLE\` via \`--variable\`/\`--variable-id\`)` : ''}.`);
    lines.push('');
    if (detail) {
      lines.push('| Way | Septenary Level | Source | Instrument | Variable | What it measures | Confidence | Confirmations | Confirmed By | Institution | Justification |');
      lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
      for (const r of wayVarRows) {
        lines.push(`| ${r.ORDER_NUM}. ${r.LATIN_NAME} (${r.ENGLISH_NAME}) | #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${sourceCell(r)} | ${(r.INSTRUMENT_LABEL || '').trim()} | ${(r.VARIABLE_LABEL || '').trim()} | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${confirmedByCell(r)} | ${institutionCell(r)} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
      }
    } else {
      lines.push('| Way | Septenary Level | Source | Instrument | Variable | What it measures | Confidence | Confirmations | Justification |');
      lines.push('|---|---|---|---|---|---|---|---|---|');
      for (const r of wayVarRows) {
        lines.push(`| ${r.ORDER_NUM}. ${r.LATIN_NAME} (${r.ENGLISH_NAME}) | #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${sourceCell(r)} | ${(r.INSTRUMENT_LABEL || '').trim()} | ${(r.VARIABLE_LABEL || '').trim()} | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
      }
    }
    lines.push('');
    lines.push(`Confirmations total: ${sumConfirmations(wayVarRows)} (sum of \`NUMBER_CONFIRMATIONS\` across ${wayVarRows.length} row(s)).`);
    lines.push('');
  }

  // Section 3: Psychometrics & Liberal Arts <-> Septenary
  const sepLibArtCount = psyRows.filter((r) => r.ID_LIBERAL_ART).length;
  lines.push('## 3. Variables & Liberal Arts ↔ Septenary Constitution');
  lines.push('');
  lines.push(`Source: \`GDX_PSY_SEPT_LEVEL_PSY_MAP\` (3.septenary.constitution) × \`GDX_PSY_SEPTENARY_LEVEL\`, cross-referenced with \`DW_DIM_VARIABLE\` (7.multidimensional.database) for the real \`SAV_COLUMN\` and with \`GDX_LIBERAL_ART_MAP\` (\`gdx_liberal_art.sql\`'s \`ID_LIBERAL_ART\`) for liberal-art-sourced rows — **DATABASE**, ${psyRows.length} cataloged correspondences${sepLibArtCount > 0 ? ` (${sepLibArtCount} sourced from a liberal art via \`--liberal-art\`)` : ''}.`);
  lines.push('');
  const savCell = (r) => {
    if (r.SAV_COLUMN) return `\`${r.SAV_COLUMN}\``;
    if (r.ID_LIBERAL_ART) return '— (Liberal Art, no .sav)';
    if (r.VARIABLE_TYPE === 'METAPHYSICS') return '— (metaphysical instrument, no .sav)';
    return '— (not yet reconciled with the catalog)';
  };
  if (detail) {
    lines.push('| Septenary Level | Source | Instrument | Variable (.sav) | What it measures | Confidence | Confirmations | Confirmed By | Institution | Justification |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const r of psyRows) {
      lines.push(`| #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${sourceCell(r)} | ${(r.INSTRUMENT_LABEL || '').trim()} | ${savCell(r)} | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${confirmedByCell(r)} | ${institutionCell(r)} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
    }
  } else {
    lines.push('| Septenary Level | Source | Instrument | Variable (.sav) | What it measures | Confidence | Confirmations | Justification |');
    lines.push('|---|---|---|---|---|---|---|---|');
    for (const r of psyRows) {
      lines.push(`| #${r.LEVEL_ORDER} ${r.LEVEL_NAME} | ${sourceCell(r)} | ${(r.INSTRUMENT_LABEL || '').trim()} | ${savCell(r)} | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${(r.CORRESPONDENCE_JUSTIFICATION || '').trim()} |`);
    }
  }
  lines.push('');
  const psyConf = confidenceCounts(psyRows, 'CONFIDENCE_LEVEL');
  lines.push(`Confidence distribution: HIGH=${psyConf.HIGH}, MEDIUM=${psyConf.MEDIUM}, LOW=${psyConf.LOW}, SPECULATIVE=${psyConf.SPECULATIVE}. Confirmations total: ${sumConfirmations(psyRows)} (sum of \`NUMBER_CONFIRMATIONS\` across ${psyRows.length} row(s)).`);
  lines.push('');

  // Section 4: Psychometrics <-> Virtology
  lines.push('## 4. Psychometric Variables ↔ Virtues (Virtology)');
  lines.push('');
  lines.push(`Source: \`GDX_VT_VARIABLE_VIRTUE_MAP\` × \`GDX_VT_VIRTUE\` (12.gdx.virtology/virtology_model_firebird25.sql) — **DATABASE**, ${virtueRows.length} cataloged correspondence(s).`);
  lines.push('');
  lines.push('This table carries **two** justification columns side by side, by design: `JUSTIFICATION_DEFICIT` (low score → antidote, read by `GDX_SKILL_LINK_SUGGESTIONS`) and `JUSTIFICATION_STRENGTH` (high score → already present, read by `GDX_SKILL_IDENTIFY_VIRTUES`) — the same virtue, two framings of the same correspondence, not two different claims. When the same variable also appears in Section 3, its septenary level is shown — the only point in the framework where all three perspectives (Septenary, Psychometrics, Virtology) meet on the same row.');
  lines.push('');
  const psyBySav = new Map(psyRows.filter((r) => r.SAV_COLUMN).map((r) => [r.SAV_COLUMN, r]));
  if (detail) {
    lines.push('| Variable (.sav) | What it measures | Septenary Level (Section 3) | Virtue | Confidence | Confirmations | Confirmed By | Institution | Justification (deficit → antidote) | Justification (strength → already present) |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|');
    for (const r of virtueRows) {
      const linked = psyBySav.get(r.SAV_COLUMN);
      const levelCell = linked ? `#${linked.LEVEL_ORDER} ${linked.LEVEL_NAME}` : '— (no matching row in Section 3)';
      lines.push(`| \`${r.SAV_COLUMN}\` | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${levelCell} | **${r.VIRTUE_NAME_PT}** (${r.VIRTUE_NAME_EN}, #${r.VIRTUE_ORDER_NUM}) | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${confirmedByCell(r)} | ${institutionCell(r)} | ${(r.JUSTIFICATION_DEFICIT || '').trim()} | ${(r.JUSTIFICATION_STRENGTH || '').trim()} |`);
    }
  } else {
    lines.push('| Variable (.sav) | What it measures | Septenary Level (Section 3) | Virtue | Confidence | Confirmations | Justification (deficit → antidote) | Justification (strength → already present) |');
    lines.push('|---|---|---|---|---|---|---|---|');
    for (const r of virtueRows) {
      const linked = psyBySav.get(r.SAV_COLUMN);
      const levelCell = linked ? `#${linked.LEVEL_ORDER} ${linked.LEVEL_NAME}` : '— (no matching row in Section 3)';
      lines.push(`| \`${r.SAV_COLUMN}\` | ${(r.RECORDED_BEHAVIOR || '').trim()} | ${levelCell} | **${r.VIRTUE_NAME_PT}** (${r.VIRTUE_NAME_EN}, #${r.VIRTUE_ORDER_NUM}) | ${r.CONFIDENCE_LEVEL} | ${r.NUMBER_CONFIRMATIONS} | ${(r.JUSTIFICATION_DEFICIT || '').trim()} | ${(r.JUSTIFICATION_STRENGTH || '').trim()} |`);
    }
  }
  lines.push('');
  const virtueConf = confidenceCounts(virtueRows, 'CONFIDENCE_LEVEL');
  lines.push(`Confidence distribution: HIGH=${virtueConf.HIGH}, MEDIUM=${virtueConf.MEDIUM}, LOW=${virtueConf.LOW}, SPECULATIVE=${virtueConf.SPECULATIVE}. Confirmations total: ${sumConfirmations(virtueRows)} (sum of \`NUMBER_CONFIRMATIONS\` across ${virtueRows.length} row(s)).`);
  lines.push('');

  // Section 5: gaps
  lines.push('## 5. Perspectives With No Conceptual Association Recorded Yet');
  lines.push('');
  lines.push('- **6.cardiac.coherence:** no table or column links `GDX_CC_*` to `GDX_PSY_SEPTENARY_LEVEL`, `GDX_PSY_CHAKRA`, `GDX_TA_WAY`, or to the virtues. The only existing link (`GDX_CC_PERSON.ID_PERSON -> DW_DIM_PERSON.ID_PERSON`) is person identity across modules, not a conceptual correspondence between perspectives.');
  lines.push('- **Virtology (12.gdx.virtology) ↔ Septenary Constitution / Chakras / Five Ways:** there is no direct association between a virtue and a septenary level/chakra/way — the only bridge today runs through the psychometric variable (Section 4), and only when that same variable is also in Section 3.');
  lines.push('- **Psychometric variables with no virtue:** any `SAV_COLUMN` that appears in Section 3 but not in `GDX_VT_VARIABLE_VIRTUE_MAP` has no virtue associated — this is reported by `GDX_SKILL_IDENTIFY_VIRTUES`/`GDX_SKILL_LINK_SUGGESTIONS` as "no virtue identified (review)" when that variable\'s score lands in the top/bottom of the ranking, not listed here row by row.');
  lines.push('');

  // Summary
  const totalDb = chakraRows.length + chakraVarRows.length + wayRows.length + wayVarRows.length + psyRows.length + virtueRows.length;
  const totalConfirmations = sumConfirmations(chakraVarRows) + sumConfirmations(wayRows) + sumConfirmations(wayVarRows) + sumConfirmations(psyRows) + sumConfirmations(virtueRows);
  lines.push('## Summary');
  lines.push('');
  lines.push('| Perspective pair | # of associations | Confirmations | Where it lives |');
  lines.push('|---|---|---|---|');
  lines.push(`| Chakras ↔ Septenary Constitution | ${chakraRows.length} | — (no \`NUMBER_CONFIRMATIONS\` column) | Firebird — \`GDX_PSY_CHAKRA\` |`);
  if (chakraVarRows.length > 0) {
    lines.push(`| Variables & Liberal Arts ↔ Chakras | ${chakraVarRows.length} | ${sumConfirmations(chakraVarRows)} | Firebird — \`GDX_PSY_CHAKRA_VAR_MAP\` |`);
  }
  lines.push(`| Five Ways ↔ Septenary Constitution | ${wayRows.length} | ${sumConfirmations(wayRows)} | Firebird — \`GDX_TA_WAY_SEPT_MAP\` |`);
  if (wayVarRows.length > 0) {
    lines.push(`| Variables & Liberal Arts ↔ Five Ways | ${wayVarRows.length} | ${sumConfirmations(wayVarRows)} | Firebird — \`GDX_TA_WAY_SEPT_MAP\` |`);
  }
  lines.push(`| Variables & Liberal Arts ↔ Septenary Constitution | ${psyRows.length} | ${sumConfirmations(psyRows)} | Firebird — \`GDX_PSY_SEPT_LEVEL_PSY_MAP\` |`);
  lines.push(`| Psychometrics ↔ Virtues (Virtology) | ${virtueRows.length} | ${sumConfirmations(virtueRows)} | Firebird — \`GDX_VT_VARIABLE_VIRTUE_MAP\` |`);
  lines.push(`| **Total cataloged associations** | **${totalDb}** | **${totalConfirmations}** | all in the database |`);
  lines.push('');

  lines.push('## Caveats');
  lines.push('');
  lines.push('1. None of the associations here is a statistical or empirical finding — all are interpretive judgments recorded by whoever wrote the load, with the same methodological honesty standard as `SPSS_Septenary_Constitution_Mapping.md`.');
  lines.push('2. Only `GDX_PSY_CHAKRA` (Section 1) lacks a `CONFIDENCE_LEVEL` column — every other table read by this skill (`GDX_PSY_CHAKRA_VAR_MAP`, `GDX_TA_WAY_SEPT_MAP`, `GDX_PSY_SEPT_LEVEL_PSY_MAP`, `GDX_VT_VARIABLE_VIRTUE_MAP`) has one.');
  lines.push('3. This command is read-only: it never writes to Firebird or Neo4j. The generated `.md` file is the only side effect.');
  lines.push('4. `NUMBER_CONFIRMATIONS` counts independent corroborations of a correspondence, separate from `CONFIDENCE_LEVEL` (a self-assessed label). Every table this skill reads has it except `GDX_PSY_CHAKRA`.');

  return lines.join('\n') + '\n';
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
  const now = new Date();
  const timestamp = now.toISOString();

  let chakraRows;
  let chakraVarRows;
  let wayRows;
  let wayVarRows;
  let psyRows;
  let virtueRows;
  let host = null;

  if (args.sample) {
    console.log('[SAMPLE] using embedded synthetic data for every section -- no DB connection.');
    chakraRows = SAMPLE_CHAKRA_ROWS;
    chakraVarRows = SAMPLE_CHAKRA_VAR_ROWS;
    wayRows = SAMPLE_WAY_ROWS;
    wayVarRows = SAMPLE_WAY_VAR_ROWS;
    psyRows = SAMPLE_PSY_SEPT_ROWS;
    virtueRows = SAMPLE_VIRTUE_ROWS;
  } else {
    const fbOptions = {
      host: requireEnv('GDX_HUMAN_FB_HOST'),
      port: parseInt(requireEnv('GDX_HUMAN_FB_PORT'), 10),
      database: requireEnv('GDX_HUMAN_FB_DATABASE'),
      user: requireEnv('GDX_HUMAN_FB_USER'),
      password: requireEnv('GDX_HUMAN_FB_PASSWORD'),
      lowercase_keys: false,
      blobAsText: true,
    };
    host = fbOptions.host;
    console.log(`Connecting to Firebird ${fbOptions.host}:${fbOptions.port}${fbOptions.database} ...`);
    const fbDb = await fbConnect(fbOptions);
    try {
      chakraRows = await fetchChakraLinks(fbDb);
      chakraVarRows = await fetchChakraVarLinks(fbDb);
      wayRows = await fetchFiveWaysLinks(fbDb);
      wayVarRows = await fetchFiveWaysVariableLinks(fbDb);
      psyRows = await fetchPsySeptenaryLinks(fbDb);
      virtueRows = await fetchVirtueLinks(fbDb);
    } finally {
      fbDb.detach();
    }
  }

  const report = buildReport({ chakraRows, chakraVarRows, wayRows, wayVarRows, psyRows, virtueRows, sample: args.sample, detail: args.detail, host, timestamp });

  const outPath = args.out
    ? path.resolve(args.out)
    : path.join(OUTPUT_DIR, `Framework_Associations_${timestamp.replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '_')}.md`);
  fs.writeFileSync(outPath, report, 'utf8');

  console.log('\n' + report);
  console.log(`\nReport written to ${outPath}`);
}

main().catch((err) => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
