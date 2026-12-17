'use strict';

/**
 * Task marketplace complete-state law (G1 money/trust, 2026-11-27).
 *
 * Completion persisted 'completed' before writing its ledger
 * notes, so a note failure after the charge returned 500 with the
 * task already completed: a retry refused 409 and the
 * payment/earnings notes were lost while the charge stood.
 *
 * Law: a task that has not claimed payment completes fresh. A
 * 'completing' task whose charge transactionId is recorded may
 * resume — recording finishes from the recorded charge and never
 * charges again (the ledger notes are idempotent). A 'completing'
 * task with no recorded transactionId has an unknown charge
 * outcome and refuses: it is never auto-recharged and stays a
 * founder reconciliation. A completed task refuses. Pure and
 * dependency-free: callers surface the returned status/message
 * and move no money on refusal.
 */

function conflict(message) {
  return { ok: false, status: 409, message };
}

function resolveTaskCompleteState(task) {
  if (!task || typeof task !== 'object') {
    return conflict('Task cannot be completed');
  }
  if (task.status === 'completed') {
    return conflict('Task already completed');
  }
  if (task.status === 'completing') {
    if (typeof task.transactionId === 'string' && task.transactionId.length > 0) {
      return { ok: true, mode: 'resume', transactionId: task.transactionId };
    }
    return conflict('Task payment in progress; reconciliation required');
  }
  return { ok: true, mode: 'fresh' };
}

module.exports = { resolveTaskCompleteState };
