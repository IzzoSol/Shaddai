'use strict';
/**
 * lib/db — tiny durable-storage adapter for the money ledgers.
 *
 *   DATABASE_URL set  → PostgreSQL via `pg` (pooled, real transactions,
 *                        SELECT … FOR UPDATE row locks).
 *   otherwise         → SQLite via Node's built-in `node:sqlite` (no native
 *                        build step), WAL mode, file at SHADDAI_DB_PATH
 *                        (default backend/data/shaddai.db).
 *
 * IMPORTANT: free PaaS disks (e.g. Render free) are EPHEMERAL. In production
 * set DATABASE_URL (any Postgres, e.g. a free Neon/Supabase tier) or point
 * SHADDAI_DB_PATH at a persistent disk. Boot warns loudly otherwise.
 *
 * API (all async):
 *   db.dialect                     'sqlite' | 'pg'
 *   db.all(sql, params)            → rows
 *   db.get(sql, params)            → first row | undefined
 *   db.run(sql, params)            → { changes }
 *   db.exec(sql)                   multi-statement DDL
 *   db.tx(async (t) => …)          t has all/get/run; commit on resolve,
 *                                  rollback on throw. Serialized on SQLite.
 * SQL uses `?` placeholders; they are rewritten to $1..$n for Postgres.
 */
const path = require('path');
const fs = require('fs');

function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + (++i));
}

class SqliteDb {
  constructor(file) {
    const { DatabaseSync } = require('node:sqlite');
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.file = file;
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    this.dialect = 'sqlite';
    this._lock = Promise.resolve();
    const self = this;
    this._ops = {
      all: async (sql, p = []) => self.raw.prepare(sql).all(...p),
      get: async (sql, p = []) => self.raw.prepare(sql).get(...p),
      run: async (sql, p = []) => { const r = self.raw.prepare(sql).run(...p); return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) }; },
    };
  }
  _serial(fn) {
    const next = this._lock.then(fn, fn);
    this._lock = next.then(() => undefined, () => undefined);
    return next;
  }
  all(sql, p) { return this._serial(() => this._ops.all(sql, p)); }
  get(sql, p) { return this._serial(() => this._ops.get(sql, p)); }
  run(sql, p) { return this._serial(() => this._ops.run(sql, p)); }
  exec(sql) { return this._serial(async () => { this.raw.exec(sql); }); }
  tx(fn) {
    return this._serial(async () => {
      this.raw.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn(this._ops);
        this.raw.exec('COMMIT');
        return out;
      } catch (e) {
        try { this.raw.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
        throw e;
      }
    });
  }
  async close() { try { this.raw.close(); } catch (_) { /* closed */ } }
}

class PgDb {
  constructor(url) {
    const { Pool } = require('pg');
    const ssl = /sslmode=disable/.test(url) || /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED !== 'false' };
    this.pool = new Pool({ connectionString: url, ssl, max: Number(process.env.PG_POOL_MAX) || 5 });
    this.dialect = 'pg';
  }
  _wrap(q) {
    return {
      all: async (sql, p = []) => (await q(toPg(sql), p)).rows,
      get: async (sql, p = []) => (await q(toPg(sql), p)).rows[0],
      run: async (sql, p = []) => { const r = await q(toPg(sql), p); return { changes: r.rowCount }; },
    };
  }
  all(sql, p) { return this._wrap((s, v) => this.pool.query(s, v)).all(sql, p); }
  get(sql, p) { return this._wrap((s, v) => this.pool.query(s, v)).get(sql, p); }
  run(sql, p) { return this._wrap((s, v) => this.pool.query(s, v)).run(sql, p); }
  async exec(sql) { await this.pool.query(sql); }
  async tx(fn) {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(this._wrap((s, v) => c.query(s, v)));
      await c.query('COMMIT');
      return out;
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch (_) { /* ignore */ }
      throw e;
    } finally { c.release(); }
  }
  async close() { await this.pool.end(); }
}

function open(opts = {}) {
  const url = opts.url !== undefined ? opts.url : process.env.DATABASE_URL;
  if (url) return new PgDb(url);
  const file = opts.file || process.env.SHADDAI_DB_PATH || path.join(__dirname, '..', '..', 'data', 'shaddai.db');
  return new SqliteDb(file);
}

let _default = null;
let _warned = false;
function getDefault() {
  if (!_default) {
    _default = open();
    if (!_warned && process.env.NODE_ENV === 'production' && _default.dialect === 'sqlite' && !process.env.SHADDAI_DB_PATH) {
      _warned = true;
      console.error('🔴 [db] Production ledger is on local SQLite in the app folder. On an ephemeral disk balances are LOST on redeploy. Set DATABASE_URL (Postgres) or SHADDAI_DB_PATH on a persistent disk.');
    }
  }
  return _default;
}

module.exports = { open, getDefault, toPg, SqliteDb, PgDb, _setDefaultForTests(db) { _default = db; } };
