'use strict';
/**
 * Auction store durability (Release Gate G1 money/trust, 2026-11-27).
 *
 * The dashboard auction (dashboard-patches.js) persisted bids with a
 * plain writeFileSync whose errors were swallowed, and loaded with a
 * catch-all fallback to seeded defaults. Two money holes followed:
 * a corrupt/unreadable auctions.json silently reseeded — every
 * recorded Sparks hold was forgotten while the ledger debits stood,
 * so the forgotten holder was never refunded — and a failed write
 * after a debit+refund still returned 200, stranding the new hold.
 * Concurrent bids also raced load-modify-write, so two debits could
 * land while only one hold persisted.
 *
 * This store fails closed instead: a missing file seeds (first
 * boot), a present-but-unreadable or non-array file is an error the
 * caller must surface as 503 before any money moves, writes are
 * atomic temp-file + rename and report failure to the caller (which
 * compensates the ledger, see auction-bid-binding
 * planPersistRollback), and runExclusive serializes bids per slot
 * within the process. Settlement semantics (plot transfer,
 * burn/stake splits) remain a founder decision and are deliberately
 * not implemented here. Pure and dependency-light (fs/path only).
 */
const fs = require('fs');
const path = require('path');

function loadAuctions(file, seedFactory) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      return { ok: true, auctions: seedFactory(), seeded: true };
    }
    return { ok: false, error: 'auction store unavailable' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: 'auction store unavailable' };
  }
  if (!Array.isArray(parsed)) return { ok: false, error: 'auction store unavailable' };
  return { ok: true, auctions: parsed, seeded: false };
}

function persistAuctions(file, auctions) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(auctions, null, 2), 'utf8');
    fs.renameSync(tmp, file); // atomic: a crash can't truncate the real store
    return true;
  } catch (e) {
    return false;
  }
}

// Per-key promise chain: bids on one slot run one at a time, so the
// load -> debit -> refund -> persist sequence cannot interleave
// with another bid on the same slot in this process.
const chains = new Map();
function runExclusive(key, fn) {
  const prev = chains.get(key) || Promise.resolve();
  const run = prev.then(() => fn(), () => fn());
  chains.set(key, run.then(() => undefined, () => undefined));
  return run;
}

module.exports = { loadAuctions, persistAuctions, runExclusive };
