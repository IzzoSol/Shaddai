'use strict';
/**
 * economy-sqlite-store.js — durable default store for the in-game Sparks
 * ledger (economy-service.js), replacing the JSON file on ephemeral disk.
 *
 * Same async interface as DevFileStore / PostgresStore. Uses lib/db's SQLite
 * adapter (node:sqlite, WAL, synchronous=FULL), so every balance change and
 * its ledger row commit in ONE transaction. spark_transactions is append-only
 * (UPDATE/DELETE blocked by triggers) and idempotency_key is UNIQUE.
 *
 * On first boot, if the table is empty and a legacy economy.json exists, it
 * is imported once (idempotent — keys are preserved).
 */
const fs = require('fs');
const path = require('path');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS economy_accounts (
  user_id TEXT PRIMARY KEY,
  sparks_balance INTEGER NOT NULL DEFAULT 0 CHECK (sparks_balance >= 0),
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS spark_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  reason TEXT NOT NULL,
  ref_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_spark_tx_user ON spark_transactions (user_id, id);
CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  catalog_id TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  placed_where TEXT,
  acquired_at TEXT NOT NULL,
  idempotency_key TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_inventory_user ON inventory_items (user_id);
CREATE TABLE IF NOT EXISTS catalog_items (
  id TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS spark_tx_no_update BEFORE UPDATE ON spark_transactions
BEGIN SELECT RAISE(ABORT, 'spark_transactions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS spark_tx_no_delete BEFORE DELETE ON spark_transactions
BEGIN SELECT RAISE(ABORT, 'spark_transactions is append-only'); END;
`;

class SqliteEconomyStore {
  /**
   * @param {object} [opts]
   * @param {object} [opts.db]          a lib/db SqliteDb (defaults to the shared one)
   * @param {string} [opts.legacyFile]  economy.json to import once
   * @param {Function} [opts.InsufficientFundsError]
   */
  constructor(opts = {}) {
    this.db = opts.db || require('./db').getDefault();
    if (this.db.dialect !== 'sqlite') throw new Error('SqliteEconomyStore needs a SQLite db');
    this.legacyFile = opts.legacyFile === undefined ? path.join(__dirname, '..', 'data', 'economy.json') : opts.legacyFile;
    this.InsufficientFundsError = opts.InsufficientFundsError || Error;
    this._ready = null;
  }

  ready() {
    if (!this._ready) this._ready = this.db.exec(SCHEMA).then(() => this._importLegacy());
    return this._ready;
  }

  async _importLegacy() {
    if (!this.legacyFile) return;
    const row = await this.db.get('SELECT COUNT(*) AS n FROM spark_transactions');
    if (Number(row.n) > 0) return;
    let j;
    try { j = JSON.parse(fs.readFileSync(this.legacyFile, 'utf8')); } catch (_) { return; }
    if (!j || typeof j !== 'object') return;
    await this.db.tx(async (t) => {
      for (const tx of j.spark_transactions || []) {
        if (!tx || !tx.idempotency_key || !Number.isSafeInteger(tx.amount)) continue;
        await t.run('INSERT INTO spark_transactions (user_id, amount, reason, ref_id, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
          [String(tx.user_id), tx.amount, String(tx.reason || ''), tx.ref_id == null ? null : String(tx.ref_id), String(tx.idempotency_key), tx.created_at || new Date().toISOString()]);
      }
      for (const a of Object.values(j.economy_accounts || {})) {
        if (!a || !a.user_id || !Number.isSafeInteger(a.sparks_balance) || a.sparks_balance < 0) continue;
        await t.run('INSERT INTO economy_accounts (user_id, sparks_balance, updated_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
          [String(a.user_id), a.sparks_balance, a.updated_at || new Date().toISOString()]);
      }
      for (const it of j.inventory_items || []) {
        if (!it || !it.user_id || !it.catalog_id) continue;
        await t.run('INSERT INTO inventory_items (user_id, catalog_id, qty, placed_where, acquired_at, idempotency_key) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
          [String(it.user_id), String(it.catalog_id), Number(it.qty) || 1, it.placed_where == null ? null : String(it.placed_where), it.acquired_at || new Date().toISOString(), it.idempotency_key || null]);
      }
      for (const c of Object.values(j.catalog_items || {})) {
        if (!c || !c.id) continue;
        await t.run('INSERT INTO catalog_items (id, active, data) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [String(c.id), c.active === false ? 0 : 1, JSON.stringify(c)]);
      }
    });
  }

  async getBalance(userId) {
    await this.ready();
    const r = await this.db.get('SELECT sparks_balance FROM economy_accounts WHERE user_id = ?', [userId]);
    return r ? Number(r.sparks_balance) : 0;
  }

  async getInventory(userId) {
    await this.ready();
    const rows = await this.db.all('SELECT id, user_id, catalog_id, qty, placed_where, acquired_at FROM inventory_items WHERE user_id = ? ORDER BY id', [userId]);
    return rows.map((r) => ({ ...r, id: Number(r.id), qty: Number(r.qty) }));
  }

  async getTransactions(userId, limit) {
    await this.ready();
    const n = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 1000) : 50;
    const rows = await this.db.all('SELECT id, user_id, amount, reason, ref_id, idempotency_key, created_at FROM spark_transactions WHERE user_id = ? ORDER BY id DESC LIMIT ?', [userId, n]);
    return rows.map((r) => ({ ...r, id: Number(r.id), amount: Number(r.amount) }));
  }

  async getSummary() {
    await this.ready();
    const rows = await this.db.all(`SELECT reason, COUNT(*) AS count, COALESCE(SUM(amount),0) AS delta,
      COALESCE(SUM(CASE WHEN amount > 0 THEN amount ELSE 0 END),0) AS minted,
      COALESCE(SUM(CASE WHEN amount < 0 THEN -amount ELSE 0 END),0) AS burned
      FROM spark_transactions GROUP BY reason`);
    const out = { entries: 0, minted: 0, burned: 0, net: 0, byKind: {} };
    for (const r of rows) {
      const k = { count: Number(r.count), delta: Number(r.delta), minted: Number(r.minted), burned: Number(r.burned) };
      out.byKind[r.reason] = k; out.entries += k.count; out.minted += k.minted; out.burned += k.burned;
    }
    out.net = out.minted - out.burned;
    return out;
  }

  // Read-only: per-reason signed totals for one user (wallet pockets).
  async getReasonTotals(userId) {
    await this.ready();
    const rows = await this.db.all(
      'SELECT reason, COALESCE(SUM(amount),0) AS total FROM spark_transactions WHERE user_id = ? GROUP BY reason',
      [userId]
    );
    return rows.map((r) => ({ reason: r.reason, total: Number(r.total) }));
  }

  async applyTransaction({ userId, amount, reason, refId, idempotencyKey }) {
    await this.ready();
    return this.db.tx(async (t) => {
      const prior = await t.get('SELECT id, user_id, amount, reason, ref_id, idempotency_key, created_at FROM spark_transactions WHERE idempotency_key = ?', [idempotencyKey]);
      if (prior) {
        const b = await t.get('SELECT sparks_balance FROM economy_accounts WHERE user_id = ?', [userId]);
        return { replayed: true, transaction: { ...prior, id: Number(prior.id), amount: Number(prior.amount) }, balance: b ? Number(b.sparks_balance) : 0 };
      }
      const nowIso = new Date().toISOString();
      await t.run('INSERT INTO economy_accounts (user_id, sparks_balance, updated_at) VALUES (?, 0, ?) ON CONFLICT DO NOTHING', [userId, nowIso]);
      const cur = Number((await t.get('SELECT sparks_balance FROM economy_accounts WHERE user_id = ?', [userId])).sparks_balance);
      const next = cur + amount;
      if (next < 0) throw new this.InsufficientFundsError(`Insufficient Sparks: balance ${cur}, needed ${-amount}`);
      const ins = await t.run('INSERT INTO spark_transactions (user_id, amount, reason, ref_id, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, amount, reason || '', refId != null ? String(refId) : null, idempotencyKey, nowIso]);
      await t.run('UPDATE economy_accounts SET sparks_balance = ?, updated_at = ? WHERE user_id = ?', [next, nowIso, userId]);
      return { replayed: false, transaction: { id: ins.lastId, user_id: userId, amount, reason: reason || '', ref_id: refId != null ? refId : null, idempotency_key: idempotencyKey, created_at: nowIso }, balance: next };
    });
  }

  async addInventoryItem({ userId, catalogId, qty, idempotencyKey, placedWhere }) {
    await this.ready();
    return this.db.tx(async (t) => {
      const prior = await t.get('SELECT * FROM inventory_items WHERE idempotency_key = ?', [idempotencyKey]);
      if (prior) return { replayed: true, item: { ...prior, id: Number(prior.id), qty: Number(prior.qty) } };
      const nowIso = new Date().toISOString();
      const r = await t.run('INSERT INTO inventory_items (user_id, catalog_id, qty, placed_where, acquired_at, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, catalogId, qty, placedWhere != null ? placedWhere : null, nowIso, idempotencyKey]);
      return { replayed: false, item: { id: r.lastId, user_id: userId, catalog_id: catalogId, qty, placed_where: placedWhere != null ? placedWhere : null, acquired_at: nowIso, idempotency_key: idempotencyKey } };
    });
  }

  async getCatalogItem(catalogId) {
    await this.ready();
    const r = await this.db.get('SELECT data FROM catalog_items WHERE id = ?', [catalogId]);
    return r ? JSON.parse(r.data) : null;
  }

  async listCatalog() {
    await this.ready();
    const rows = await this.db.all('SELECT data FROM catalog_items WHERE active = 1 ORDER BY id');
    return rows.map((r) => JSON.parse(r.data));
  }

  async upsertCatalogItem(item) {
    await this.ready();
    await this.db.run('INSERT INTO catalog_items (id, active, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET active = excluded.active, data = excluded.data',
      [String(item.id), item.active === false ? 0 : 1, JSON.stringify(item)]);
    return { ...item };
  }

  async close() { /* shared db — closed by its owner */ }
}

module.exports = { SqliteEconomyStore, SCHEMA };
