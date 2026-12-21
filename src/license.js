// Licence / redeem-code check.
// The master key is NOT stored here, only a salted scrypt hash of it, so reading this file does not reveal the key.
// For development, start the app with `npm run dev` (adds --dev-unlock) to skip the lock.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEV_UNLOCK = process.argv.includes('--dev-unlock');
const BUY_URL = '';   // TODO: where people buy a licence key (opens from "Get a license key")

const MASTER_SALT = 'b09d6873ec6385335bf886241c5fd055';
const MASTER_HASH = 'fca0330d05493c82b2c2840ffc0341735dcdeb042cb1e10d2130b014a0404fff';
const normalize = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashKey = (key) => crypto.scryptSync(normalize(key), Buffer.from(MASTER_SALT, 'hex'), 32, { N: 16384, r: 8, p: 1 });
const proof = () => crypto.createHash('sha256').update(MASTER_HASH + ':lyrelight').digest('hex');

const file = () => path.join(require('electron').app.getPath('userData'), 'license.json');
let unlocked = null;   // null = not loaded yet

function load() {
  try { unlocked = JSON.parse(fs.readFileSync(file(), 'utf8')).proof === proof(); } catch { unlocked = false; }
}
const isUnlocked = () => {
  if (DEV_UNLOCK) return true;
  if (unlocked === null) load();
  return unlocked;
};

async function redeem(code) {
  if (!normalize(code)) return { ok: false, error: 'Enter your code first.' };
  const a = hashKey(code), b = Buffer.from(MASTER_HASH, 'hex');
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    unlocked = true;
    try { fs.writeFileSync(file(), JSON.stringify({ proof: proof(), kind: 'master', at: new Date().toISOString() })); } catch {}
    return { ok: true };
  }
  await new Promise((r) => setTimeout(r, 600));   // slow down guessing
  return { ok: false, error: 'That key isn’t valid.' };
}

module.exports = { isUnlocked, redeem, BUY_URL };
