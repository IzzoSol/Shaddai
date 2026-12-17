'use strict';
/**
 * Academy lesson/pay-lab binding (G1(iii), 2026-11-27).
 *
 * Lesson01 and the pay-lab merchant route used a caller-named
 * `sessionId` as the key for receipts and badges, and pay-lab treated
 * body flags (`paid:true`, `mockPaid`) or bare payment headers as
 * payment proof. That let a caller write badge/receipt state under a
 * session name they chose and unlock the merchant lesson without a
 * verified settlement. The binding law is now:
 *   - lesson session ids are server-generated; body session ids are
 *     never read for lesson state;
 *   - `mockPaid:true` unlocks only in PAY_SANDBOX mode and stays
 *     labelled sandbox;
 *   - body `paid` flags and bare `x-payment` / `x-paybox` headers are
 *     not proof; a real payment must pass an injected verifier;
 *   - a badge is granted only after a successful spend and a closed
 *     receipt exist.
 * Pure and dependency-free apart from Node crypto for session ids.
 */
const crypto = require('crypto');

function newLessonSessionId() {
  return 'lesson_' + crypto.randomBytes(12).toString('hex');
}

/** Server-generated lesson session. Request body fields are never read. */
function resolveLessonSession(_req) {
  return newLessonSessionId();
}

function hasHeader(req, name) {
  const value = req && req.headers ? req.headers[name] : undefined;
  if (Array.isArray(value)) return value.some((v) => String(v || '').trim());
  return !!(value && String(value).trim());
}

/**
 * Payment state for POST /x402/academy/pay-lab.
 * Returns { paid, rail, sandbox, reason? }. `sandbox` must be passed
 * explicitly by the route (engine.PAY_SANDBOX); omission fails closed.
 */
function payLabPaymentState(req, opts = {}) {
  const sandbox = !!opts.sandbox;
  const body = req && req.body && typeof req.body === 'object' ? req.body : {};

  if (sandbox && body.mockPaid === true) {
    return { paid: true, rail: 'sandbox-mock', sandbox: true };
  }

  const verify = typeof opts.verifyPaymentProof === 'function' ? opts.verifyPaymentProof : null;
  if (verify) {
    try {
      const verdict = verify(req);
      if (verdict === true) return { paid: true, rail: 'verified-payment', sandbox };
      if (verdict && verdict.paid === true) {
        return { paid: true, rail: verdict.rail || 'verified-payment', sandbox };
      }
    } catch (_) {
      return { paid: false, rail: null, sandbox, reason: 'payment proof verification failed' };
    }
  }

  if (!sandbox && body.mockPaid === true) {
    return { paid: false, rail: null, sandbox, reason: 'mockPaid is sandbox-only' };
  }
  if (body.paid === true) {
    return { paid: false, rail: null, sandbox, reason: 'body paid flag is not payment proof' };
  }
  if (hasHeader(req, 'x-payment') || hasHeader(req, 'x-paybox')) {
    return { paid: false, rail: null, sandbox, reason: 'payment proof not verified' };
  }
  return { paid: false, rail: null, sandbox, reason: 'payment required' };
}

/** A lesson badge requires a successful spend and a settled receipt. */
function lessonBadgeAllowed(result) {
  const spend = result && result.spend;
  const closed = result && result.closed;
  return !!(
    spend && spend.success === true &&
    closed && closed.receipt && !closed.error
  );
}

module.exports = {
  newLessonSessionId,
  resolveLessonSession,
  payLabPaymentState,
  lessonBadgeAllowed,
};
