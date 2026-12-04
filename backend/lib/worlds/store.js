'use strict';
/**
 * store.js — durable storage for user worlds (SQLite or Postgres via lib/db).
 *
 * Tables (all prefixed worlds_):
 *   worlds          the world row; spec is validated JSON text (see spec.js)
 *   worlds_handles  unique, case-insensitive creator handles (no emails are ever shown)
 *   worlds_likes    one like per user per world
 *   worlds_members  who may enter a world (pending until payment settles)
 *   worlds_reports  one report per user per world; feeds the moderation queue
 *   worlds_receipts one row per join attempt: price, fee, creator share, status
 *
 * Money never lives here — prices are integer micro-Sparks and the actual
 * balances sit in the credit ledger (lib/credits/credit-ledger.js).
 */
const crypto = require('crypto');

const STATUS = ['draft', 'published', 'pending_review', 'removed'];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS worlds (
  id            TEXT PRIMARY KEY,
  owner_id      TEXT NOT NULL,
  title         TEXT NOT NULL,
  tagline       TEXT NOT NULL DEFAULT '',
  template      TEXT NOT NULL,
  spec          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft',
  entry_micros  BIGINT NOT NULL DEFAULT 0 CHECK (entry_micros >= 0),
  max_players   INTEGER NOT NULL DEFAULT 50,
  likes         INTEGER NOT NULL DEFAULT 0,
  joins         INTEGER NOT NULL DEFAULT 0,
  report_count  INTEGER NOT NULL DEFAULT 0,
  thumb_mime    TEXT,
  thumb_b64     TEXT,
  source        TEXT NOT NULL DEFAULT 'quick',
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  published_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_worlds_status ON worlds (status, published_at);
CREATE INDEX IF NOT EXISTS idx_worlds_owner ON worlds (owner_id);
CREATE TABLE IF NOT EXISTS worlds_handles (
  handle_lc TEXT PRIMARY KEY,
  handle    TEXT NOT NULL,
  user_id   TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS worlds_likes (
  world_id   TEXT NOT NULL,
  user_id    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (world_id, user_id)
);
CREATE TABLE IF NOT EXISTS worlds_members (
  world_id    TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  status      TEXT NOT NULL,
  paid_micros BIGINT NOT NULL DEFAULT 0,
  receipt_id  TEXT,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (world_id, user_id)
);
CREATE TABLE IF NOT EXISTS worlds_reports (
  id          TEXT PRIMARY KEY,
  world_id    TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  reason      TEXT NOT NULL,
  note        TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'open',
  created_at  TEXT NOT NULL,
  UNIQUE (world_id, reporter_id)
);
CREATE INDEX IF NOT EXISTS idx_worlds_reports_status ON worlds_reports (status, created_at);
CREATE TABLE IF NOT EXISTS worlds_receipts (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  world_id        TEXT NOT NULL,
  creator_id      TEXT NOT NULL,
  kind            TEXT NOT NULL,
  status          TEXT NOT NULL,
  price_micros    BIGINT NOT NULL,
  fee_micros      BIGINT NOT NULL DEFAULT 0,
  creator_micros  BIGINT NOT NULL DEFAULT 0,
  reservation_id  TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  day             TEXT NOT NULL,
  error           TEXT,
  created_at      TEXT NOT NULL,
  finished_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_worlds_receipts_user_day ON worlds_receipts (user_id, day);
CREATE INDEX IF NOT EXISTS idx_worlds_receipts_status ON worlds_receipts (status, created_at);
`;

const now = () => new Date().toISOString();
const n = (v) => Number(v) || 0;

function defaultHandle(uid) {
  return 'creator-' + crypto.createHash('sha256').update(String(uid)).digest('hex').slice(0, 8);
}

class WorldsStore {
  constructor(opts = {}) {
    this.db = opts.db || require('../db').getDefault();
    this._ready = null;
  }
  ready() { if (!this._ready) this._ready = this.db.exec(SCHEMA); return this._ready; }

  /* ── handles ─────────────────────────────────────────────────────────── */
  async handleFor(uid) {
    await this.ready();
    const row = await this.db.get('SELECT handle FROM worlds_handles WHERE user_id = ?', [uid]);
    if (row) return row.handle;
    const h = defaultHandle(uid);
    await this.db.run('INSERT INTO worlds_handles (handle_lc, handle, user_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [h.toLowerCase(), h, uid]);
    const again = await this.db.get('SELECT handle FROM worlds_handles WHERE user_id = ?', [uid]);
    return again ? again.handle : h;
  }
  async setHandle(uid, handle) {
    await this.ready();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(handle)) { const e = new Error('handle must be 3-20 letters, numbers or underscores'); e.status = 400; throw e; }
    const lc = handle.toLowerCase();
    return this.db.tx(async (t) => {
      const taken = await t.get('SELECT user_id FROM worlds_handles WHERE handle_lc = ?', [lc]);
      if (taken && taken.user_id !== uid) { const e = new Error('that handle is taken'); e.status = 409; throw e; }
      const mine = await t.get('SELECT handle_lc FROM worlds_handles WHERE user_id = ?', [uid]);
      if (mine) await t.run('UPDATE worlds_handles SET handle_lc = ?, handle = ? WHERE user_id = ?', [lc, handle, uid]);
      else await t.run('INSERT INTO worlds_handles (handle_lc, handle, user_id) VALUES (?, ?, ?)', [lc, handle, uid]);
      return handle;
    });
  }
  async handlesFor(uids) {
    await this.ready();
    const out = {};
    for (const u of [...new Set(uids)]) out[u] = (await this.db.get('SELECT handle FROM worlds_handles WHERE user_id = ?', [u]) || {}).handle || defaultHandle(u);
    return out;
  }

  /* ── worlds ──────────────────────────────────────────────────────────── */
  async create({ ownerId, spec, source = 'quick', entryMicros = 0, maxPlayers = 50 }) {
    await this.ready();
    const id = 'w_' + crypto.randomBytes(9).toString('base64url');
    const ts = now();
    await this.db.run('INSERT INTO worlds (id, owner_id, title, tagline, template, spec, status, entry_micros, max_players, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, ownerId, spec.title, spec.tagline, spec.template, JSON.stringify(spec), 'draft', entryMicros, maxPlayers, source, ts, ts]);
    return this.get(id);
  }
  async get(id) {
    await this.ready();
    if (typeof id !== 'string' || !/^w_[A-Za-z0-9_-]{6,24}$/.test(id)) return null;
    const r = await this.db.get('SELECT * FROM worlds WHERE id = ?', [id]);
    return r ? this._row(r) : null;
  }
  _row(r) {
    return {
      id: r.id, ownerId: r.owner_id, title: r.title, tagline: r.tagline, template: r.template, spec: JSON.parse(r.spec),
      status: r.status, entryMicros: n(r.entry_micros), maxPlayers: n(r.max_players), likes: n(r.likes), joins: n(r.joins), reportCount: n(r.report_count),
      hasThumb: !!r.thumb_b64, thumbMime: r.thumb_mime || null, thumbB64: r.thumb_b64 || null, source: r.source,
      createdAt: r.created_at, updatedAt: r.updated_at, publishedAt: r.published_at,
    };
  }
  async update(id, fields) {
    await this.ready();
    const sets = [], vals = [];
    const map = { title: 'title', tagline: 'tagline', template: 'template', spec: 'spec', status: 'status', entryMicros: 'entry_micros', maxPlayers: 'max_players', thumbMime: 'thumb_mime', thumbB64: 'thumb_b64', publishedAt: 'published_at', reportCount: 'report_count' };
    for (const k of Object.keys(fields)) {
      if (!map[k]) continue;
      sets.push(map[k] + ' = ?'); vals.push(k === 'spec' ? JSON.stringify(fields[k]) : fields[k]);
    }
    if (!sets.length) return this.get(id);
    sets.push('updated_at = ?'); vals.push(now()); vals.push(id);
    await this.db.run('UPDATE worlds SET ' + sets.join(', ') + ' WHERE id = ?', vals);
    return this.get(id);
  }
  async remove(id) {
    await this.ready();
    return this.db.tx(async (t) => {
      for (const tbl of ['worlds_likes', 'worlds_members', 'worlds_reports']) await t.run('DELETE FROM ' + tbl + ' WHERE world_id = ?', [id]);
      await t.run('DELETE FROM worlds WHERE id = ?', [id]);
      return true;
    });
  }
  async mine(uid) {
    await this.ready();
    return (await this.db.all('SELECT * FROM worlds WHERE owner_id = ? AND status <> ? ORDER BY updated_at DESC LIMIT 100', [uid, 'removed'])).map((r) => this._row(r));
  }
  /** Published worlds for the feed (newest first, bounded). */
  async published(limit = 300) {
    await this.ready();
    const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
    return (await this.db.all('SELECT * FROM worlds WHERE status = ? ORDER BY published_at DESC LIMIT ' + lim, ['published'])).map((r) => this._row(r));
  }
  async countByOwner(uid, statuses) {
    await this.ready();
    const ph = statuses.map(() => '?').join(',');
    const r = await this.db.get('SELECT COUNT(*) AS c FROM worlds WHERE owner_id = ? AND status IN (' + ph + ')', [uid, ...statuses]);
    return n(r && r.c);
  }

  /* ── likes ───────────────────────────────────────────────────────────── */
  async setLike(worldId, uid, on) {
    await this.ready();
    return this.db.tx(async (t) => {
      if (on) await t.run('INSERT INTO worlds_likes (world_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', [worldId, uid, now()]);
      else await t.run('DELETE FROM worlds_likes WHERE world_id = ? AND user_id = ?', [worldId, uid]);
      const c = n((await t.get('SELECT COUNT(*) AS c FROM worlds_likes WHERE world_id = ?', [worldId])).c);
      await t.run('UPDATE worlds SET likes = ? WHERE id = ?', [c, worldId]);
      return c;
    });
  }
  async likedSet(uid, worldIds) {
    await this.ready();
    if (!uid || !worldIds.length) return new Set();
    const ph = worldIds.map(() => '?').join(',');
    return new Set((await this.db.all('SELECT world_id FROM worlds_likes WHERE user_id = ? AND world_id IN (' + ph + ')', [uid, ...worldIds])).map((r) => r.world_id));
  }
  async recentLikes(sinceIso) {
    await this.ready();
    const out = {};
    for (const r of await this.db.all('SELECT world_id, COUNT(*) AS c FROM worlds_likes WHERE created_at >= ? GROUP BY world_id', [sinceIso])) out[r.world_id] = n(r.c);
    return out;
  }
  async recentJoins(sinceIso) {
    await this.ready();
    const out = {};
    for (const r of await this.db.all('SELECT world_id, COUNT(*) AS c FROM worlds_members WHERE status = ? AND created_at >= ? GROUP BY world_id', ['active', sinceIso])) out[r.world_id] = n(r.c);
    return out;
  }

  /* ── members ─────────────────────────────────────────────────────────── */
  async member(worldId, uid) {
    await this.ready();
    return (await this.db.get('SELECT * FROM worlds_members WHERE world_id = ? AND user_id = ?', [worldId, uid])) || null;
  }
  async memberSet(uid, worldIds) {
    await this.ready();
    if (!uid || !worldIds.length) return new Set();
    const ph = worldIds.map(() => '?').join(',');
    return new Set((await this.db.all('SELECT world_id FROM worlds_members WHERE user_id = ? AND status = ? AND world_id IN (' + ph + ')', [uid, 'active', ...worldIds])).map((r) => r.world_id));
  }

  /* ── reports ─────────────────────────────────────────────────────────── */
  async addReport({ worldId, reporterId, reason, note }) {
    await this.ready();
    return this.db.tx(async (t) => {
      const id = 'r_' + crypto.randomBytes(8).toString('base64url');
      const ins = await t.run('INSERT INTO worlds_reports (id, world_id, reporter_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', [id, worldId, reporterId, reason, note, now()]);
      const open = n((await t.get('SELECT COUNT(*) AS c FROM worlds_reports WHERE world_id = ? AND status = ?', [worldId, 'open'])).c);
      await t.run('UPDATE worlds SET report_count = ? WHERE id = ?', [open, worldId]);
      return { created: ins.changes > 0, openReports: open };
    });
  }
  async queue() {
    await this.ready();
    const worlds = await this.db.all("SELECT w.* FROM worlds w WHERE w.status = 'pending_review' OR (w.status = 'published' AND w.report_count > 0) ORDER BY w.report_count DESC, w.updated_at DESC LIMIT 100");
    const out = [];
    for (const w of worlds) {
      const reports = await this.db.all("SELECT id, reason, note, created_at FROM worlds_reports WHERE world_id = ? AND status = 'open' ORDER BY created_at DESC LIMIT 20", [w.id]);
      out.push({ world: this._row(w), reports });
    }
    return out;
  }
  async resolveReports(worldId, status) {
    await this.ready();
    await this.db.run('UPDATE worlds_reports SET status = ? WHERE world_id = ? AND status = ?', [status, worldId, 'open']);
    await this.db.run('UPDATE worlds SET report_count = 0 WHERE id = ?', [worldId]);
  }

  /* ── receipts ────────────────────────────────────────────────────────── */
  async receipt(id) { await this.ready(); return (await this.db.get('SELECT * FROM worlds_receipts WHERE id = ?', [id])) || null; }
  async receiptByKey(key) { await this.ready(); return (await this.db.get('SELECT * FROM worlds_receipts WHERE idempotency_key = ?', [key])) || null; }
  async receiptsFor(uid, limit = 50) {
    await this.ready();
    const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    return this.db.all('SELECT id, world_id, kind, status, price_micros, fee_micros, creator_micros, error, created_at, finished_at FROM worlds_receipts WHERE user_id = ? ORDER BY created_at DESC LIMIT ' + lim, [uid]);
  }
  async creatorReceipts(uid, limit = 50) {
    await this.ready();
    const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    return this.db.all("SELECT id, world_id, status, price_micros, fee_micros, creator_micros, created_at FROM worlds_receipts WHERE creator_id = ? AND status = 'settled' AND creator_micros > 0 ORDER BY created_at DESC LIMIT " + lim, [uid]);
  }
}

module.exports = { WorldsStore, STATUS, defaultHandle, SCHEMA };
