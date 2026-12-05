'use strict';
/**
 * PIKADON durable receipt-store backing (SIM only, 2026-11-27).
 *
 * SIM/local slice proving MOUNT-PLAN.md prerequisite 3 (durable storage
 * backing) without mounting anything: MOUNT_STATUS stays SIM_NOT_MOUNTED,
 * no route file is edited, required, or mounted here.
 *
 * Backing: an append-only JSONL file (one JSON object per line) in a
 * caller-supplied directory. Each line is a chain entry
 * { seq, prevHash, entryHash, receipt } where entryHash is
 * sha256(prevHash | seq | stable receipt JSON), so any edited, reordered,
 * duplicated, or truncated line breaks verification on load.
 *
 * Behaviour (fail closed throughout):
 * - put rejects any receipt failing receiptIntact; FAIL and UNKNOWN
 *   receipts are stored as evidence, only PASS opens a gate.
 * - Load verifies the whole chain (sequence, prevHash links, entryHash,
 *   receipt digest, unique receiptId) before serving any read.
 * - A corrupted tail (or any corrupted entry) takes the store down with
 *   a recorded reason: put=false, reads=null, health 503 UNKNOWN. The
 *   store never serves a partial prefix as if the tail were fine.
 * - A store that cannot open its file (bad path, IO error) is down the
 *   same way; gate/hook callers surface that as UNKNOWN 503.
 * - Reads return clones; public reads are owner-scoped (foreign owner
 *   gets null); getForGate is the server-side lookup only.
 * - Restart persistence: a new instance over the same file re-verifies
 *   the chain and serves the same receipts.
 *
 * Single-writer SIM assumption: one store instance appends to a file at
 * a time. Production backing choice (Postgres/Firestore/atomic JSON)
 * remains a mount-step decision; this file proves the shape and the
 * fail-closed semantics only.
 */
const crypto = require('crypto');
const fsp = require('node:fs').promises;
const path = require('node:path');
const { receiptIntact } = require('./pikadon-audit-gate');

const MOUNT_STATUS = 'SIM_NOT_MOUNTED';
const RECEIPTS_FILENAME = 'pikadon_audit_receipts.jsonl';
const GENESIS_HASH = '0'.repeat(64);

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value == null ? '' : value)).digest('hex');
}
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value == null ? null : value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}
function entryHashOf(prevHash, seq, receipt) {
  return sha256Hex(prevHash + '|' + seq + '|' + stableStringify(receipt));
}
function cloneReceipt(receipt) { return receipt ? JSON.parse(JSON.stringify(receipt)) : null; }

function createFileReceiptStore({ dir, filePath } = {}) {
  const file = filePath ? String(filePath) : (dir ? path.join(String(dir), RECEIPTS_FILENAME) : '');
  let loaded = false;
  let downReason = file ? '' : 'durable store path not configured';
  let rows = []; // [{ seq, receipt }] in chain order
  let lastHash = GENESIS_HASH;

  function fail(reason) { downReason = reason; loaded = false; rows = []; lastHash = GENESIS_HASH; return false; }

  async function ensureLoaded() {
    if (loaded) return true;
    if (downReason) return false;
    let raw;
    try {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      raw = await fsp.readFile(file, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') { rows = []; lastHash = GENESIS_HASH; loaded = true; return true; }
      return fail('store unavailable: ' + ((err && err.code) || 'IO_ERROR'));
    }
    const lines = raw.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const seen = new Set();
    let prevHash = GENESIS_HASH;
    const parsed = [];
    for (let i = 0; i < lines.length; i++) {
      const where = i === lines.length - 1 ? 'corrupted tail' : 'corrupted entry';
      const at = where + ' at line ' + (i + 1) + ': ';
      if (!lines[i].trim()) return fail(at + 'blank line in receipt chain');
      let entry;
      try { entry = JSON.parse(lines[i]); } catch (_) { return fail(at + 'invalid JSON'); }
      if (!entry || typeof entry !== 'object') return fail(at + 'entry is not an object');
      if (entry.seq !== i + 1) return fail(at + 'hash chain mismatch (seq)');
      if (entry.prevHash !== prevHash) return fail(at + 'hash chain mismatch (prevHash)');
      if (!receiptIntact(entry.receipt)) return fail(at + 'receipt digest mismatch');
      if (seen.has(entry.receipt.receiptId)) return fail(at + 'duplicate receiptId');
      if (entry.entryHash !== entryHashOf(prevHash, entry.seq, entry.receipt)) return fail(at + 'hash chain mismatch (entryHash)');
      seen.add(entry.receipt.receiptId);
      parsed.push({ seq: entry.seq, receipt: cloneReceipt(entry.receipt) });
      prevHash = entry.entryHash;
    }
    rows = parsed; lastHash = prevHash; loaded = true;
    return true;
  }

  async function put(receipt) {
    if (!receiptIntact(receipt)) return false;
    if (!(await ensureLoaded())) return false;
    const existing = rows.find((r) => r.receipt.receiptId === receipt.receiptId);
    if (existing) return existing.receipt.digest === receipt.digest;
    const seq = rows.length + 1;
    const entry = { seq, prevHash: lastHash, entryHash: entryHashOf(lastHash, seq, receipt), receipt: cloneReceipt(receipt) };
    try {
      const handle = await fsp.open(file, 'a');
      try { await handle.appendFile(JSON.stringify(entry) + '\n', 'utf8'); await handle.sync(); }
      finally { await handle.close(); }
    } catch (err) {
      return fail('store unavailable: ' + ((err && err.code) || 'IO_ERROR'));
    }
    rows.push({ seq, receipt: cloneReceipt(receipt) });
    lastHash = entry.entryHash;
    return true;
  }

  async function getForGate(receiptId) {
    if (!(await ensureLoaded())) return null;
    const row = rows.find((r) => r.receipt.receiptId === String(receiptId || ''));
    return row ? cloneReceipt(row.receipt) : null;
  }
  async function getForOwner(receiptId, ownerId) {
    const receipt = await getForGate(receiptId);
    return receipt && receipt.ownerId === String(ownerId || '').trim() ? receipt : null;
  }
  async function getLatestForAsset(ownerId, assetId) {
    if (!(await ensureLoaded())) return null;
    const owner = String(ownerId || '').trim(); const asset = String(assetId || '').trim();
    const matches = rows.filter((r) => r.receipt.ownerId === owner && r.receipt.assetId === asset)
      .sort((a, b) => String(b.receipt.issuedAt).localeCompare(String(a.receipt.issuedAt)) || b.seq - a.seq);
    return matches[0] ? cloneReceipt(matches[0].receipt) : null;
  }
  async function listForOwner(ownerId) {
    if (!(await ensureLoaded())) return null;
    const owner = String(ownerId || '').trim();
    return rows.filter((r) => r.receipt.ownerId === owner)
      .sort((a, b) => String(b.receipt.issuedAt).localeCompare(String(a.receipt.issuedAt)) || b.seq - a.seq)
      .map((r) => cloneReceipt(r.receipt));
  }
  async function size() { return (await ensureLoaded()) ? rows.length : 0; }
  async function health() {
    if (await ensureLoaded()) return { ok: true, status: 200, verdict: 'OK', reason: null, entries: rows.length, lastHash, status_label: MOUNT_STATUS };
    return { ok: false, status: 503, verdict: 'UNKNOWN', reason: downReason || 'store unavailable', entries: 0, lastHash: null, status_label: MOUNT_STATUS };
  }

  return { put, getForOwner, getForGate, getLatestForAsset, listForOwner, size, health };
}

module.exports = { MOUNT_STATUS, RECEIPTS_FILENAME, GENESIS_HASH, createFileReceiptStore, entryHashOf };
