/**
 * Table scope for this skill: EVERY local, non-system table (discovered live
 * from the local database's RDB$ catalog via introspect.js's listTables) --
 * no allowlist, no denylist. This includes participant-identifying tables
 * (GDX_PSY_PERSON, GDX_PSY_OBSERVATION, GDX_PSY_EVALUATION*, every
 * GDX_PSY_*_RESULT/ITEM_RESPONSE, all GDX_CC_* cardiac-coherence data,
 * DW_DIM_PERSON/SESSION, every DW_FACT_*) -- by explicit instruction, this
 * skill is allowed to push participant data to the shared web database.
 *
 * A table is treated as a confirmation/mapping table (NUMBER_CONFIRMATIONS
 * IP-diff bookkeeping -- see sync_web.js syncConfirmationRow) purely by
 * shape: if its columns include both NUMBER_CONFIRMATIONS and
 * CONFIRMATION_BY, not by name, so any such table -- present or future --
 * is handled correctly without needing to be listed here by hand.
 */

const { listTables } = require('./introspect');

/** True if `columns` (as returned by introspect.describeTable) carries the
 * confirmation pair, i.e. this table follows the IP-diff increment rule
 * instead of a plain upsert. */
function isConfirmationTable(columns) {
  const names = columns.map((c) => c.name);
  return names.includes('NUMBER_CONFIRMATIONS') && names.includes('CONFIRMATION_BY');
}

module.exports = { listTables, isConfirmationTable };
