'use strict';
/**
 * PIKADON audit gate — upload -> audit -> Library/Bazaar gate (SIM, 2026-11-27).
 *
 * SIM/local slice. NOT mounted in any live route yet: the dashboard port
 * (owner binding on real sessions, durable receipt storage, API routes,
 * upload hooks, Library/Gallery/Bazaar route wiring) is the integration
 * step after this. This module is the wiring unit those routes will call.
 *
 * Policy (from the PIKADON audit-tiers SIM): only PASS opens a gate.
 * FAIL and UNKNOWN both block. A failed audit call is UNKNOWN, never SAFE.
 * Every audit writes an owner-bound receipt; a receipt only opens a gate
 * for its own owner and only for the exact content hash it audited, so
 * swapping content after a PASS re-closes the gate.
 *
 * Hash-stamp / re-audit-on-edit slice (SIM refill, 2026-11-27): each
 * receipt stamps the audited content hash in `contentHash` (the receipt
 * shape carries no asset-version field, so the hash is the binding).
 * The stamp is covered by the receipt digest and the derived receiptId,
 * so editing the stamp breaks `receiptIntact` and fails closed 503.
 * At gate time the stamped hash is compared with the current content
 * hash: unchanged content keeps opening owner-only, while edited
 * content (hash mismatch on a PASS/FAIL receipt) is refused with the
 * distinct `STALE_AUDIT` code (403, re-audit required) until a fresh
 * audit stamps the new hash. Foreign owner stays 403 and UNKNOWN
 * evidence stays 503.
 *
 * Verdict mapping over lib/pikadon-scan:
 *   risk 'safe'    -> PASS
 *   risk 'suspect' -> FAIL  (gate stays closed; reasons say why)
 *   risk 'blocked' -> FAIL
 *   scan throws / unknown kind / malformed input -> UNKNOWN
 *
 * Pure and dependency-free (node built-ins + pikadon-scan) so the pin
 * test runs without express, a database, or a session layer. Receipt
 * storage is injected; createReceiptStore() is the in-memory SIM store.
 */

const crypto = require('crypto');
const { scanText, scanUrl } = require('./pikadon-scan');

const VERDICTS = ['PASS', 'FAIL', 'UNKNOWN'];
const SURFACES = ['library', 'bazaar'];
const STALE_AUDIT = 'STALE_AUDIT';

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value == null ? '' : value)).digest('hex');
}

function contentHashOf(content) {
  return sha256Hex(content);
}

function isUsableOwner(ownerId) {
  const id = ownerId == null ? '' : String(ownerId).trim();
  return !!id && id !== 'local' && id !== 'anon' && id !== 'guest'
    && !id.startsWith('guest:') && !id.startsWith('guest-');
}

/**
 * Verified session identity only, matching the owner-binding modules:
 * req.userId counts only when softAuth marked the token/session verified.
 * A caller-named id in a body is never read here.
 */
function verifiedRequesterId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  return verified && isUsableOwner(rawId) ? rawId : '';
}

/**
 * Run the audit for one upload. `kind` is 'text' | 'url'.
 * `scan` is injectable so tests can force a scanner failure.
 * Never throws: any failure is verdict UNKNOWN.
 */
function auditUpload({ ownerId, assetId, kind, content, tier, scan, now } = {}) {
  const issuedAt = (typeof now === 'function' ? now() : new Date()).toISOString();
  const base = {
    ownerId: ownerId == null ? '' : String(ownerId).trim(),
    assetId: assetId == null ? '' : String(assetId).trim(),
    kind: kind == null ? '' : String(kind).trim(),
    tier: tier == null ? 'free' : String(tier).trim().toLowerCase(),
    contentHash: contentHashOf(content),
    issuedAt,
  };

  let verdict;
  let reasons = [];
  try {
    if (!isUsableOwner(base.ownerId)) {
      verdict = 'UNKNOWN';
      reasons = ['audit requires a signed-in owner'];
    } else if (!base.assetId) {
      verdict = 'UNKNOWN';
      reasons = ['audit requires an asset id'];
    } else if (typeof content !== 'string' || !content) {
      verdict = 'UNKNOWN';
      reasons = ['audit requires string content'];
    } else {
      const run = typeof scan === 'function'
        ? scan
        : (k, v) => (k === 'url' ? scanUrl(v) : k === 'text' ? scanText(v) : null);
      const result = run(base.kind, content);
      if (!result || typeof result !== 'object' || !['safe', 'suspect', 'blocked'].includes(result.risk)) {
        verdict = 'UNKNOWN';
        reasons = ['scanner returned no usable verdict'];
      } else {
        reasons = Array.isArray(result.reasons) ? result.reasons.map(String) : [];
        verdict = result.risk === 'safe' ? 'PASS' : 'FAIL';
      }
    }
  } catch (_) {
    verdict = 'UNKNOWN';
    reasons = ['audit call failed'];
  }

  const receipt = { ...base, verdict, reasons };
  receipt.receiptId = 'pik_' + sha256Hex(
    [receipt.ownerId, receipt.assetId, receipt.contentHash, receipt.verdict, receipt.issuedAt].join('|')
  ).slice(0, 24);
  receipt.digest = sha256Hex(JSON.stringify({
    receiptId: receipt.receiptId,
    ownerId: receipt.ownerId,
    assetId: receipt.assetId,
    kind: receipt.kind,
    tier: receipt.tier,
    contentHash: receipt.contentHash,
    verdict: receipt.verdict,
    reasons: receipt.reasons,
    issuedAt: receipt.issuedAt,
  }));
  return receipt;
}

function expectedReceiptId(receipt) {
  return 'pik_' + sha256Hex(
    [receipt.ownerId, receipt.assetId, receipt.contentHash, receipt.verdict, receipt.issuedAt].join('|')
  ).slice(0, 24);
}

/**
 * Recompute the digest and the derived receiptId; a tampered or malformed
 * receipt is not evidence. The content-hash stamp is bound twice: it is
 * inside the digest payload and inside the receiptId derivation, so
 * rewriting `contentHash` (even with a recomputed digest over a stale
 * receiptId) breaks intactness and fails closed.
 */
function receiptIntact(receipt) {
  if (!receipt || typeof receipt !== 'object') return false;
  if (!VERDICTS.includes(receipt.verdict)) return false;
  if (!isUsableOwner(receipt.ownerId) || !receipt.assetId) return false;
  if (typeof receipt.contentHash !== 'string' || !/^[0-9a-f]{64}$/.test(receipt.contentHash)) return false;
  if (!receipt.issuedAt || receipt.receiptId !== expectedReceiptId(receipt)) return false;
  const expect = sha256Hex(JSON.stringify({
    receiptId: receipt.receiptId,
    ownerId: receipt.ownerId,
    assetId: receipt.assetId,
    kind: receipt.kind,
    tier: receipt.tier,
    contentHash: receipt.contentHash,
    verdict: receipt.verdict,
    reasons: receipt.reasons,
    issuedAt: receipt.issuedAt,
  }));
  return expect === receipt.digest;
}

/** The hash stamped on the receipt at audit time ('' when unstamped). */
function stampedContentHash(receipt) {
  return receipt && typeof receipt.contentHash === 'string' ? receipt.contentHash : '';
}

/**
 * True exactly when the gate refuses with STALE_AUDIT: an intact PASS/FAIL
 * receipt whose stamped hash no longer matches the current content hash.
 * UNKNOWN receipts stay UNKNOWN 503 at the gate, never STALE_AUDIT.
 */
function isStaleAudit(receipt, currentContentHash) {
  return receiptIntact(receipt) && receipt.verdict !== 'UNKNOWN'
    && currentContentHash !== receipt.contentHash;
}

/**
 * Decide whether `receipt` opens `surface` for `requesterId` over content
 * whose hash is `contentHash`. Only an intact PASS receipt owned by the
 * requester, whose stamped hash still matches the current content hash,
 * opens the gate. Edited content on a PASS/FAIL receipt is refused as
 * STALE_AUDIT (403, re-audit required); UNKNOWN evidence stays 503.
 */
function gateDecision(receipt, { requesterId, contentHash, surface } = {}) {
  const target = SURFACES.includes(surface) ? surface : '';
  if (!target) {
    return { ok: false, status: 503, verdict: 'UNKNOWN', code: 'UNKNOWN_SURFACE', message: 'unknown gate surface' };
  }
  if (!receiptIntact(receipt)) {
    return { ok: false, status: 503, verdict: 'UNKNOWN', code: 'NO_INTACT_RECEIPT', message: 'no intact audit receipt' };
  }
  const requester = requesterId == null ? '' : String(requesterId).trim();
  if (!isUsableOwner(requester)) {
    return { ok: false, status: 401, verdict: 'UNKNOWN', code: 'UNVERIFIED_REQUESTER', message: 'sign in to use an audited asset' };
  }
  if (requester !== receipt.ownerId) {
    return { ok: false, status: 403, verdict: 'UNKNOWN', code: 'FOREIGN_OWNER', message: 'audit receipt belongs to another owner' };
  }
  if (contentHash !== receipt.contentHash) {
    if (receipt.verdict === 'UNKNOWN') {
      return { ok: false, status: 503, verdict: 'UNKNOWN', code: 'UNKNOWN_AUDIT', message: 'PIKADON audit inconclusive', reasons: receipt.reasons, requiresReaudit: true, receiptId: receipt.receiptId };
    }
    return {
      ok: false, status: 403, verdict: 'UNKNOWN', code: STALE_AUDIT, reason: STALE_AUDIT,
      message: 'content changed since audit; re-audit required', requiresReaudit: true,
      receiptId: receipt.receiptId, auditedContentHash: receipt.contentHash,
      currentContentHash: contentHash == null ? '' : String(contentHash),
    };
  }
  if (receipt.verdict === 'PASS') {
    return { ok: true, status: 200, verdict: 'PASS', code: 'PASS', surface: target, receiptId: receipt.receiptId };
  }
  if (receipt.verdict === 'FAIL') {
    return { ok: false, status: 403, verdict: 'FAIL', code: 'FAIL', message: 'PIKADON audit failed', reasons: receipt.reasons };
  }
  return { ok: false, status: 503, verdict: 'UNKNOWN', code: 'UNKNOWN_AUDIT', message: 'PIKADON audit inconclusive', reasons: receipt.reasons };
}

/**
 * In-memory SIM receipt store. Owner-scoped reads: a foreign owner gets
 * null, never another owner's receipt. The dashboard port swaps this for
 * durable storage behind the same two calls.
 */
function createReceiptStore() {
  const byId = new Map();
  return {
    put(receipt) {
      if (!receiptIntact(receipt)) return false;
      byId.set(receipt.receiptId, receipt);
      return true;
    },
    getForOwner(receiptId, ownerId) {
      const receipt = byId.get(String(receiptId || ''));
      if (!receipt) return null;
      return receipt.ownerId === String(ownerId || '').trim() ? receipt : null;
    },
    size() { return byId.size; },
  };
}

/**
 * Express-shaped gate middleware. `lookupReceipt(req)` returns the receipt
 * for this request (or null); `hashContent(req)` returns the current
 * content hash. Any lookup failure is UNKNOWN and blocks (fail closed).
 * On PASS the receipt id is marked on req.pikadonReceiptId for the handler.
 */
function pikadonAuditGate({ surface, lookupReceipt, hashContent } = {}) {
  return (req, res, next) => {
    let receipt = null;
    let contentHash = '';
    try {
      receipt = typeof lookupReceipt === 'function' ? lookupReceipt(req) : null;
      contentHash = typeof hashContent === 'function' ? String(hashContent(req) || '') : '';
    } catch (_) {
      receipt = null;
      contentHash = '';
    }
    const requesterId = verifiedRequesterId(req);
    const decision = gateDecision(receipt, { requesterId, contentHash, surface });
    if (!decision.ok) {
      return res.status(decision.status).json({
        error: decision.message,
        pikadon: {
          verdict: decision.verdict, surface: surface || null,
          code: decision.code || null, reason: decision.reason || decision.code || null,
          requiresReaudit: !!decision.requiresReaudit,
        },
      });
    }
    req.pikadonReceiptId = decision.receiptId;
    req.pikadonVerdict = 'PASS';
    return next();
  };
}

module.exports = {
  auditUpload,
  gateDecision,
  receiptIntact,
  createReceiptStore,
  pikadonAuditGate,
  contentHashOf,
  stampedContentHash,
  isStaleAudit,
  STALE_AUDIT,
  VERDICTS,
  SURFACES,
};
