'use strict';
/**
 * session-store.js — hashed-at-rest session saving for dashboard sessions.
 *
 * Raw session tokens are returned once at create/rotate and are never
 * stored. The file and in-memory index key sessions by
 * SHA-256(domain || rawToken). Legacy sessions.json objects keyed by raw
 * token are migrated in memory on load; the next successful write persists
 * only hashes, so an anonymous rejected create does not rewrite the file.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { sha256Hex, redactSecrets } = require('./security-core');

const TOKEN_DOMAIN = 'shaddai:session-token:v1';
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function hashSessionToken(token) {
  return sha256Hex(Buffer.from(TOKEN_DOMAIN + '\0' + String(token || ''), 'utf8'));
}

function cleanText(value, max = 128) {
  return String(value == null ? '' : value).replace(/[\x00-\x1f\x7f]/g, '').slice(0, max);
}

function toMs(value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function publicSession(record) {
  if (!record) return null;
  return {
    id: record.id,
    userId: record.userId,
    displayName: record.displayName,
    walletAddress: record.walletAddress || null,
    tier: record.tier || 'free',
    preferences: record.preferences || {},
    skillCount: record.skillCount || 0,
    createdAt: new Date(record.createdAt).toISOString(),
    expiresAt: new Date(record.expiresAt).toISOString(),
    lastActive: new Date(record.lastActiveAt).toISOString(),
  };
}

function normalizeRecord(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  const tokenHash = String(raw.tokenHash || '');
  if (!/^[0-9a-f]{64}$/.test(tokenHash)) return null;
  const createdAt = toMs(raw.createdAt, now);
  const absoluteExpiresAt = toMs(raw.absoluteExpiresAt, createdAt + DEFAULT_ABSOLUTE_TTL_MS);
  const expiresAt = Math.min(toMs(raw.expiresAt, createdAt + DEFAULT_TTL_MS), absoluteExpiresAt);
  return {
    id: cleanText(raw.id || ('sess_' + tokenHash.slice(0, 18)), 64),
    tokenHash,
    userId: cleanText(raw.userId, 128),
    displayName: cleanText(raw.displayName || 'Anonymous', 80),
    walletAddress: raw.walletAddress ? cleanText(raw.walletAddress, 128) : null,
    tier: cleanText(raw.tier || 'free', 32) || 'free',
    preferences: redactSecrets(raw.preferences && typeof raw.preferences === 'object' ? raw.preferences : {}),
    skillCount: Number(raw.skillCount) || 0,
    createdAt,
    expiresAt,
    absoluteExpiresAt,
    lastActiveAt: toMs(raw.lastActiveAt || raw.lastActive, createdAt),
    revokedAt: raw.revokedAt ? toMs(raw.revokedAt, null) : null,
    revokedReason: raw.revokedReason ? cleanText(raw.revokedReason, 64) : null,
    rotatedFromHash: /^[0-9a-f]{64}$/.test(String(raw.rotatedFromHash || '')) ? raw.rotatedFromHash : null,
    version: 2,
  };
}

function migrateLegacySessions(parsed, now = Date.now()) {
  const records = [];
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return records;
  for (const [rawToken, sess] of Object.entries(parsed)) {
    if (!sess || typeof sess !== 'object') continue;
    const rec = normalizeRecord({
      ...sess,
      tokenHash: hashSessionToken(rawToken),
      createdAt: sess.createdAt,
      expiresAt: sess.expiresAt,
      lastActiveAt: sess.lastActive,
    }, now);
    if (rec && rec.userId) records.push(rec);
  }
  return records;
}

function loadRecords(file, now) {
  if (!file) return [];
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (_) { return []; }
  if (parsed && Array.isArray(parsed.sessions)) {
    return parsed.sessions.map((r) => normalizeRecord(r, now)).filter((r) => r && r.userId);
  }
  return migrateLegacySessions(parsed, now);
}

function createSessionStore(options = {}) {
  const file = options.file || null;
  const ttlMs = options.ttlMs || DEFAULT_TTL_MS;
  const absoluteTtlMs = options.absoluteTtlMs || DEFAULT_ABSOLUTE_TTL_MS;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const randomBytes = typeof options.randomBytes === 'function' ? options.randomBytes : crypto.randomBytes;
  const byHash = new Map();

  for (const rec of loadRecords(file, nowFn())) byHash.set(rec.tokenHash, rec);

  function isLive(rec, now = nowFn()) {
    return !!rec && !rec.revokedAt && rec.expiresAt > now && rec.absoluteExpiresAt > now;
  }

  function save() {
    if (!file) return true;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp-' + process.pid + '-' + Date.now().toString(36);
      fs.writeFileSync(tmp, JSON.stringify(serialize(), null, 2), 'utf8');
      fs.renameSync(tmp, file);
      return true;
    } catch (_) {
      return false;
    }
  }

  function serialize() {
    return { version: 2, sessions: [...byHash.values()].map((r) => ({ ...r })) };
  }

  function create(input = {}) {
    const now = nowFn();
    const token = randomBytes(32).toString('hex');
    const absoluteExpiresAt = now + absoluteTtlMs;
    const rec = normalizeRecord({
      id: 'sess_' + randomBytes(9).toString('hex'),
      tokenHash: hashSessionToken(token),
      userId: input.userId,
      displayName: input.displayName || 'Anonymous',
      walletAddress: input.walletAddress || null,
      tier: input.tier || 'free',
      preferences: input.preferences || {},
      skillCount: input.skillCount || 0,
      createdAt: now,
      expiresAt: Math.min(now + ttlMs, absoluteExpiresAt),
      absoluteExpiresAt,
      lastActiveAt: now,
    }, now);
    if (!rec || !rec.userId) return null;
    byHash.set(rec.tokenHash, rec);
    if (!save()) { byHash.delete(rec.tokenHash); return null; }
    return { token, session: publicSession(rec), record: rec };
  }

  function getRecordByToken(token, { touch = true } = {}) {
    const rec = byHash.get(hashSessionToken(token));
    const now = nowFn();
    if (!isLive(rec, now)) return null;
    if (touch) {
      rec.lastActiveAt = now;
      save();
    }
    return rec;
  }

  function getPublicByToken(token, opts) {
    return publicSession(getRecordByToken(token, opts));
  }

  function lookup(token) {
    const rec = byHash.get(hashSessionToken(token));
    if (!rec) return { status: 'missing', record: null };
    if (rec.revokedAt) return { status: 'revoked', record: rec };
    const now = nowFn();
    if (rec.expiresAt <= now || rec.absoluteExpiresAt <= now) return { status: 'expired', record: rec };
    return { status: 'live', record: rec };
  }

  function updateByToken(token, patch = {}) {
    const rec = getRecordByToken(token, { touch: false });
    if (!rec) return null;
    const before = { ...rec, preferences: { ...(rec.preferences || {}) } };
    if (patch.displayName) rec.displayName = cleanText(patch.displayName, 80);
    if (patch.walletAddress) rec.walletAddress = cleanText(patch.walletAddress, 128);
    if (patch.preferences && typeof patch.preferences === 'object') {
      rec.preferences = { ...(rec.preferences || {}), ...redactSecrets(patch.preferences) };
    }
    if (patch.skillCount != null) rec.skillCount = Number(patch.skillCount) || 0;
    if (patch.tier && patch.allowTier === true) rec.tier = cleanText(patch.tier, 32) || rec.tier;
    rec.lastActiveAt = nowFn();
    if (!save()) { Object.assign(rec, before); return null; }
    return publicSession(rec);
  }

  function rotate(token) {
    const old = getRecordByToken(token, { touch: false });
    if (!old) return null;
    const now = nowFn();
    const newToken = randomBytes(32).toString('hex');
    const rec = normalizeRecord({
      id: 'sess_' + randomBytes(9).toString('hex'),
      tokenHash: hashSessionToken(newToken),
      userId: old.userId,
      displayName: old.displayName,
      walletAddress: old.walletAddress,
      tier: old.tier,
      preferences: old.preferences,
      skillCount: old.skillCount,
      createdAt: now,
      expiresAt: Math.min(now + ttlMs, old.absoluteExpiresAt),
      absoluteExpiresAt: old.absoluteExpiresAt,
      lastActiveAt: now,
      rotatedFromHash: old.tokenHash,
    }, now);
    if (!rec || rec.expiresAt <= now) return null;
    old.revokedAt = now;
    old.revokedReason = 'rotated';
    byHash.set(rec.tokenHash, rec);
    if (!save()) {
      byHash.delete(rec.tokenHash);
      old.revokedAt = null;
      old.revokedReason = null;
      return null;
    }
    return { token: newToken, session: publicSession(rec), record: rec };
  }

  function revoke(token, reason = 'revoked') {
    const rec = byHash.get(hashSessionToken(token));
    if (!rec || rec.revokedAt) return false;
    rec.revokedAt = nowFn();
    rec.revokedReason = cleanText(reason, 64);
    if (!save()) {
      rec.revokedAt = null;
      rec.revokedReason = null;
      return false;
    }
    return true;
  }

  function revokeAll(userId, reason = 'revoked_all') {
    let count = 0;
    const now = nowFn();
    for (const rec of byHash.values()) {
      if (rec.userId === String(userId || '') && !rec.revokedAt) {
        rec.revokedAt = now;
        rec.revokedReason = cleanText(reason, 64);
        count++;
      }
    }
    if (count) save();
    return count;
  }

  function cleanup() {
    const now = nowFn();
    let changed = false;
    for (const [hash, rec] of byHash) {
      if (rec.expiresAt <= now || rec.absoluteExpiresAt <= now) {
        byHash.delete(hash);
        changed = true;
      }
    }
    if (changed) save();
    return changed;
  }

  function countActive() {
    const now = nowFn();
    return [...byHash.values()].filter((r) => isLive(r, now)).length;
  }

  function countTotal() { return byHash.size; }

  return {
    create,
    getRecordByToken,
    getPublicByToken,
    lookup,
    updateByToken,
    rotate,
    revoke,
    revokeAll,
    cleanup,
    countActive,
    countTotal,
    serialize,
    save,
    _byHash: byHash,
  };
}

module.exports = {
  TOKEN_DOMAIN,
  DEFAULT_TTL_MS,
  DEFAULT_ABSOLUTE_TTL_MS,
  hashSessionToken,
  publicSession,
  migrateLegacySessions,
  createSessionStore,
};
