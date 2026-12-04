'use strict';
/**
 * user-key-store.js — per-user provider keys (BYOK), envelope-encrypted at rest.
 *
 *   - Scoped by user: a key saved by one user is only ever readable for that
 *     user's own requests. Nothing is copied into process.env (the old vault
 *     pushed every user's key into the shared process environment, so one
 *     user's OpenAI key silently paid for everybody).
 *   - Encrypted with lib/security/crypto envelopeEncrypt (AES-256-GCM DEK per
 *     record, KEK from DATA_ENCRYPTION_KEYS); the AAD binds each ciphertext to
 *     its user + slot so rows cannot be swapped between accounts.
 *   - rotate() re-wraps every record under the active KEK.
 *   - Values are never logged and never returned by list().
 */
const sc = require('./crypto');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS user_secrets (
  user_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  kid        TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, name)
);`;

const NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const ctx = (uid, name) => `user-secret:${uid}:${name}`;

class UserKeyStore {
  constructor(opts = {}) {
    this.db = opts.db || require('../db').getDefault();
    this._ready = null;
  }
  ready() { if (!this._ready) this._ready = this.db.exec(SCHEMA); return this._ready; }

  _check(uid, name) {
    const { isRealUserId } = require('./config');
    if (!isRealUserId(uid)) throw Object.assign(new Error('a signed-in user is required'), { status: 401 });
    if (!NAME_RE.test(String(name))) throw Object.assign(new Error('bad key name'), { status: 400 });
  }

  async set(uid, name, value) {
    this._check(uid, name);
    const v = String(value == null ? '' : value).trim();
    if (!v) return this.remove(uid, name);
    if (v.length > 4096) throw Object.assign(new Error('value too long'), { status: 400 });
    await this.ready();
    const ct = sc.envelopeEncrypt(v, ctx(uid, name));
    await this.db.run(
      'INSERT INTO user_secrets (user_id, name, ciphertext, kid, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, name) DO UPDATE SET ciphertext = excluded.ciphertext, kid = excluded.kid, updated_at = excluded.updated_at',
      [uid, name, ct, sc.envelopeKeyId(ct), new Date().toISOString()]);
    return { ok: true, name };
  }

  async get(uid, name) {
    this._check(uid, name);
    await this.ready();
    const row = await this.db.get('SELECT ciphertext FROM user_secrets WHERE user_id = ? AND name = ?', [uid, name]);
    if (!row) return null;
    return sc.envelopeDecrypt(row.ciphertext, ctx(uid, name));
  }

  async remove(uid, name) {
    this._check(uid, name);
    await this.ready();
    const r = await this.db.run('DELETE FROM user_secrets WHERE user_id = ? AND name = ?', [uid, name]);
    return { ok: true, removed: r.changes > 0 };
  }

  async list(uid) {
    const { isRealUserId } = require('./config');
    if (!isRealUserId(uid)) return [];
    await this.ready();
    const rows = await this.db.all('SELECT name, updated_at FROM user_secrets WHERE user_id = ? ORDER BY name', [uid]);
    return rows.map((r) => ({ name: r.name, updated_at: r.updated_at }));
  }

  /** Re-wrap every record under the active KEK. Returns how many changed. */
  async rotate() {
    await this.ready();
    const { activeKid } = sc.keyring();
    const rows = await this.db.all('SELECT user_id, name, ciphertext FROM user_secrets WHERE kid <> ?', [activeKid]);
    let n = 0;
    for (const r of rows) {
      const next = sc.envelopeRewrap(r.ciphertext, ctx(r.user_id, r.name));
      await this.db.run('UPDATE user_secrets SET ciphertext = ?, kid = ?, updated_at = ? WHERE user_id = ? AND name = ?',
        [next, activeKid, new Date().toISOString(), r.user_id, r.name]);
      n++;
    }
    return n;
  }
}

let _default = null;
function getDefault() { if (!_default) _default = new UserKeyStore(); return _default; }

module.exports = { UserKeyStore, getDefault, _setDefaultForTests(s) { _default = s; } };
