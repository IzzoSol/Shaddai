'use strict';
/**
 * Hire settlement durability (Release Gate G1, lane03 P11, 2026-11-27).
 *
 * Hire settlements used to live in a bare in-memory Map in
 * hire-routes.js, and the failure-refund ledger reason carried no
 * task id. Exactly-once settlement therefore held only within one
 * process lifetime: if engine tasks survived a restart, a
 * post-restart poll could refund the same deposit twice; if they
 * did not, the settlement receipt was simply gone.
 *
 * Settlements now persist to backend/data/hire-settlements.json
 * (taskId -> { finalCost, refunded, settledAt }) through the same
 * atomic temp-file + rename pattern as api-proxy-routes' saveJSON,
 * are loaded at module load (before any poll is served), and the
 * refund reason carries the task id so the ledger entry itself is
 * dedupeable. Recording is first-wins: an existing settlement is
 * never overwritten, so a repeated poll can never re-settle.
 * Pure and dependency-light (fs/path only) so the test suite runs
 * without express or the ledger.
 */
const fs = require('fs');
const path = require('path');

function normalizeSettlement(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const finalCost = Number(raw.finalCost);
  const refunded = Number(raw.refunded);
  if (!Number.isFinite(finalCost) || !Number.isFinite(refunded)) return null;
  return {
    finalCost: Math.round(finalCost * 100) / 100,
    refunded: Math.round(refunded * 100) / 100,
    settledAt: typeof raw.settledAt === 'string' && raw.settledAt
      ? raw.settledAt
      : new Date().toISOString(),
  };
}

function loadSettlements(file) {
  const map = new Map();
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return map; // missing or unreadable file: no settlements yet
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return map;
  for (const [taskId, raw] of Object.entries(parsed)) {
    const id = String(taskId || '').trim();
    const st = normalizeSettlement(raw);
    if (id && st) map.set(id, st);
  }
  return map;
}

function persistSettlements(file, map) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(map), null, 2), 'utf8');
    fs.renameSync(tmp, file); // atomic: a crash can't truncate the real store
    return true;
  } catch (e) {
    return false;
  }
}

// First-wins: returns the stored settlement, or null for a bad id.
// The returned copy carries `persisted` so the caller can log a
// failed write; the in-memory entry is kept either way so the same
// process can never settle (or refund) the task twice.
function recordSettlement(map, file, taskId, settlement) {
  const id = String(taskId == null ? '' : taskId).trim();
  if (!id) return null;
  if (map.has(id)) return Object.assign({}, map.get(id), { persisted: true });
  const st = normalizeSettlement(settlement);
  if (!st) return null;
  map.set(id, st);
  const persisted = persistSettlements(file, map);
  return Object.assign({}, st, { persisted });
}

function refundReason(agent, taskId) {
  return 'hire refund (job failed): '
    + String(agent || 'SHADDAI').toUpperCase()
    + ' task ' + String(taskId == null ? '' : taskId);
}

module.exports = {
  loadSettlements,
  persistSettlements,
  recordSettlement,
  refundReason,
  normalizeSettlement,
};
