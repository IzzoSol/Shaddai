'use strict';
/**
 * Security report binding (G1(iii), 2026-11-27).
 *
 * POST /api/security/report accepted anonymous reports with a
 * caller-named `by` reporter and enforced its 500-item cap by
 * dropping the OLDEST items — so anyone could impersonate a
 * reporter and flood the moderation queue until real pending
 * reports were evicted unreviewed. Reporting stays open to
 * guests (abuse reports must not need an account), but:
 *   - the stored reporter is stamped from the verified session
 *     when one exists, else the honest label 'guest'; a body
 *     `by` is never an identity;
 *   - pending reports are NEVER evicted: when pending count
 *     reaches the cap, new reports are refused 503 until an
 *     admin reviews the queue; cap trimming removes only
 *     resolved (allowed/blocked) items, oldest first.
 * Pure and dependency-free.
 */

function verifiedReporterId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

/** Reporter stamp for a stored report. Body fields are never read. */
function resolveSecurityReporter(req) {
  const id = verifiedReporterId(req);
  return id ? { by: id, verified: true } : { by: 'guest', verified: false };
}

function isPending(item) {
  return !item || (item.status !== 'allowed' && item.status !== 'blocked');
}

function countPending(queue) {
  return (Array.isArray(queue) ? queue : []).filter(isPending).length;
}

/**
 * Admit one report without ever evicting a pending item.
 * Returns { ok:true, queue } with resolved-only trimming applied,
 * or { ok:false, status:503, error } when pending is at cap.
 */
function admitSecurityReport(queue, item, maxQueue) {
  const max = Math.max(1, (maxQueue | 0) || 500);
  const current = Array.isArray(queue) ? queue : [];
  if (countPending(current) >= max) {
    return {
      ok: false,
      status: 503,
      error: 'security review queue is full — pending reports must be reviewed before new reports are accepted',
    };
  }
  const next = [...current, item];
  while (next.length > max) {
    const idx = next.findIndex((i) => !isPending(i));
    if (idx === -1) break; // unreachable while pending < max, fail safe
    next.splice(idx, 1);
  }
  return { ok: true, queue: next };
}

module.exports = {
  verifiedReporterId,
  resolveSecurityReporter,
  countPending,
  admitSecurityReport,
};
