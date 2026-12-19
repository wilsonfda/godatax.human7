/**
 * Creates this person's own sync key for GDX_SKILL_UPDATE_WEB.
 *   node create_sync_token.js <name>           first time
 *   node create_sync_token.js <name> --replace  replaces a lost/exposed key
 *
 * The key is saved in <home>/.gdx/sync_token -- outside the repository, never
 * printed. What is printed is only its SHA-256, which whoever administers
 * godatax.com adds to ead/api/config.local.php. Removing that line revokes it.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { TOKEN_FILE } = require('./web_client');

const [name, flag] = process.argv.slice(2);
if (!/^[a-z0-9][a-z0-9._-]{0,39}$/.test(name || '') || (flag && flag !== '--replace')) {
  console.error('Usage: node create_sync_token.js <name> [--replace]   (name: lowercase letters, digits, . _ -)');
  process.exit(1);
}
if (fs.existsSync(TOKEN_FILE) && !flag) {
  console.error(`${TOKEN_FILE} already exists. Use --replace to create a new key (the old one stops being used here).`);
  process.exit(1);
}

const token = crypto.randomBytes(32).toString('hex');
fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
fs.writeFileSync(TOKEN_FILE, `${token}\n`, { mode: 0o600 });

console.log(`Key saved in ${TOKEN_FILE} (do not share or commit it).\n`);
console.log("Add this line inside 'sync_tokens' => [ ... ] in ead/api/config.local.php on the server:\n");
console.log(`    '${name}' => '${crypto.createHash('sha256').update(token).digest('hex')}',`);
