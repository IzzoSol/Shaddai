'use strict';

/**
 * Task marketplace charge-settlement law (G1 money/trust,
 * 2026-11-27).
 *
 * Completion treated any non-throwing provider charge as paid:
 * it wrote the payment + earnings ledger notes and marked the
 * task completed. Every real provider returns a non-final
 * status first (PayBox 'pending' with a redirect, Robinhood
 * 'pending_authorization', Cash App 'pending' unless COMPLETED),
 * so an unapproved charge still completed the task and credited
 * earnings.
 *
 * Law: a charge is settled only with a settled status AND a
 * recorded transactionId — anything else never writes notes or
 * completes. A failed status releases the payment claim. A
 * pending/unknown outcome keeps the 'completing' claim; a later
 * complete resumes recording only when the recorded (or
 * provider-refreshed) status is settled, and never charges
 * again. Pure and dependency-free: callers surface the returned
 * kind/status and move no money on refusal.
 */

const SETTLED = new Set([
  'succeeded', 'success', 'completed', 'complete', 'confirmed',
  'paid', 'captured', 'settled',
]);
const FAILED = new Set([
  'failed', 'failure', 'declined', 'canceled', 'cancelled',
  'error', 'refunded', 'voided',
]);

function normalizeStatus(status) {
  return typeof status === 'string' ? status.trim().toLowerCase() : '';
}

function classifyChargeResult(result) {
  if (!result || typeof result !== 'object') {
    return { kind: 'pending', status: '', transactionId: null };
  }
  const status = normalizeStatus(result.status);
  const transactionId = typeof result.transactionId === 'string' && result.transactionId.length > 0
    ? result.transactionId
    : null;
  if (FAILED.has(status)) {
    return { kind: 'failed', status, transactionId };
  }
  if (SETTLED.has(status) && transactionId) {
    return { kind: 'settled', status, transactionId };
  }
  return { kind: 'pending', status, transactionId };
}

function resolveResumeCharge(task) {
  const status = normalizeStatus(task && task.chargeStatus);
  if (SETTLED.has(status)) {
    return { ok: true, kind: 'settled', status };
  }
  if (FAILED.has(status)) {
    return {
      ok: false, status: 409, kind: 'failed',
      message: 'Task payment failed at the provider; reconciliation required',
    };
  }
  return {
    ok: false, status: 409, kind: 'pending',
    message: 'Task payment pending provider confirmation; completion not recorded',
  };
}

module.exports = { classifyChargeResult, resolveResumeCharge };
