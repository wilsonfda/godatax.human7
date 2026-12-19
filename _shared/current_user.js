/**
 * Process-wide holder for the current GDX_EAD_USERS.ID_USER, resolved once by
 * _shared/account_gate/check_account_registration.js (assertAccountRegistered())
 * through godatax.com/ead/api/check_account.php, from the logged-in Claude
 * Code account's email.
 *
 * Every skill that needs "who is running this" (e.g. GDX_SKILL_NEW_STUDY
 * stamping GDX_PSY_STUDY.ID_USER_STUDENT) reads it from here instead of
 * re-querying GDX_EAD_USERS itself -- one lookup per process, reused by
 * whatever else that same process does afterward.
 *
 * In-memory only: it lives for the lifetime of the current Node process and
 * is not shared across separate `node` invocations (each skill script that
 * calls assertAccountRegistered() repopulates it for its own run).
 */

let currentUserId = null;

function setCurrentUserId(id) {
  currentUserId = id;
}

function getCurrentUserId() {
  return currentUserId;
}

module.exports = { setCurrentUserId, getCurrentUserId };
