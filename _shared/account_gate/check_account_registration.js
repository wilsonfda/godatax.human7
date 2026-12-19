/**
 * Shared account-registration gate for every skill in this repo (folders
 * 0.new.instrument .. 16.hypotheses.non.fingo). Before a skill does its real
 * work, it calls assertAccountRegistered() here to confirm the email of the
 * Claude Code account logged in on this machine has a row in
 * GDX_EAD_USERS.EMAIL on the GoDataX.Com portal.
 *
 * Centralized here instead of duplicated per skill -- see
 * GDX_HUMAN7_DEVELOPMENT_KIT.md, "Account registration gate", for why.
 *
 * Three outcomes:
 *  - email found in GDX_EAD_USERS      -> resolves, caller proceeds.
 *  - email not found in GDX_EAD_USERS  -> throws AccountNotRegisteredError
 *    (register at the GoDataX.Com portal).
 *  - godatax.com unreachable           -> throws NoInternetConnectionError.
 *  - local Claude account email can't be determined (missing/unparseable
 *    ~/.claude.json, or not logged in) -> throws AccountEmailUnknownError.
 *
 * The lookup goes through https://godatax.com/ead/api/check_account.php, NOT
 * straight to the database: this file runs on every person's machine, so it
 * must never need a database credential. No environment variables and no npm
 * packages are required (Node 18+, built-in fetch). GDX_ACCOUNT_GATE_URL can
 * point it at another address for testing.
 *
 * The same request also brings back GDX_EAD_USERS.ID_USER and stores it in
 * _shared/current_user.js (setCurrentUserId()) -- every skill in this repo
 * reads "who is running this" from that shared module (getCurrentUserId())
 * instead of re-querying GDX_EAD_USERS itself. assertAccountRegistered() also
 * resolves with that same id, for callers that don't need the extra require().
 *
 * Node-only, by design -- Python/PowerShell entry scripts in this repo
 * shell out to this file (`node check_account_registration.js`) rather than
 * reimplementing the lookup in a second language. CLI exit codes:
 *   0 registered / 2 not registered / 3 no connection / 4 email unknown / 1 other error.
 * On exit code 0, the resolved ID_USER is also printed to stdout (and nothing
 * else), so a shell-out caller in another language can capture it directly.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { setCurrentUserId, getCurrentUserId } = require('../current_user');

class AccountNotRegisteredError extends Error {}
class NoInternetConnectionError extends Error {}
class AccountEmailUnknownError extends Error {}

const GATE_URL = process.env.GDX_ACCOUNT_GATE_URL || 'https://godatax.com/ead/api/check_account.php';
const REQUEST_TIMEOUT_MS = 20000;

function readLocalAccountEmail() {
  const configPath = path.join(os.homedir(), '.claude.json');
  let raw;
  try {
    raw = fs.readFileSync(configPath, 'utf8');
  } catch (err) {
    throw new AccountEmailUnknownError(
      `Nao foi possivel ler ${configPath} para determinar o email da conta Claude logada (${err.code || err.message}).`
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new AccountEmailUnknownError(`Nao foi possivel interpretar ${configPath} como JSON: ${err.message}`);
  }
  const email = parsed && parsed.oauthAccount && parsed.oauthAccount.emailAddress;
  if (!email || !String(email).trim()) {
    throw new AccountEmailUnknownError(
      `${configPath} nao tem oauthAccount.emailAddress -- faca login no Claude Code ("claude /login") antes de rodar esta skill.`
    );
  }
  return String(email).trim();
}

async function assertAccountRegistered() {
  const email = readLocalAccountEmail();

  let status;
  let text;
  try {
    const res = await fetch(GATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (err) {
    const detail = (err.cause && (err.cause.code || err.cause.message)) || err.message;
    throw new NoInternetConnectionError(
      `Sem conexao com a internet (ou com godatax.com) -- nao foi possivel verificar o cadastro ` +
      `de "${email}". Verifique sua conexao e tente novamente. (${detail})`
    );
  }

  let data = null;
  try {
    data = JSON.parse(text);
  } catch (_) {
    // not JSON (e.g. an HTML error page) -- handled just below
  }
  if (status === 429) {
    throw new Error('Muitas verificacoes de cadastro a partir desta rede. Tente novamente mais tarde.');
  }
  if (!data || data.ok !== true || typeof data.registered !== 'boolean') {
    throw new Error(
      `O servico de verificacao de cadastro (${GATE_URL}) respondeu com erro: HTTP ${status}` +
      `${data && data.error ? ` (${data.error})` : ''}. Tente novamente mais tarde.`
    );
  }
  if (!data.registered) {
    throw new AccountNotRegisteredError(
      `O email "${email}" (conta Claude logada nesta maquina) nao possui cadastro em GDX_EAD_USERS. ` +
      `Faca o registro no portal GoDataX.Com antes de rodar esta skill.`
    );
  }
  if (!Number.isInteger(data.id_user)) {
    throw new Error('O servico de verificacao de cadastro nao devolveu o ID do usuario.');
  }
  setCurrentUserId(data.id_user);
  return data.id_user;
}

if (require.main === module) {
  // Sets process.exitCode instead of calling process.exit(): on Windows, exiting
  // while fetch() is still closing its socket can crash Node with a wrong exit code.
  assertAccountRegistered()
    .then((idUser) => {
      process.stdout.write(`${idUser}\n`);
    })
    .catch((err) => {
      process.stderr.write(`${err.message}\n`);
      if (err instanceof AccountNotRegisteredError) process.exitCode = 2;
      else if (err instanceof NoInternetConnectionError) process.exitCode = 3;
      else if (err instanceof AccountEmailUnknownError) process.exitCode = 4;
      else process.exitCode = 1;
    });
}

module.exports = {
  assertAccountRegistered,
  getCurrentUserId,
  AccountNotRegisteredError,
  NoInternetConnectionError,
  AccountEmailUnknownError,
};
