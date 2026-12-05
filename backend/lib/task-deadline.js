'use strict';

/**
 * Task marketplace deadline law (G1 money/trust, 2026-11-27).
 *
 * Create recorded any deadline it was handed — past, garbage,
 * or string — and no later step ever read it: an expired task
 * could still be bid on, accepted with an escrow note,
 * executed, and paid long after the moment the creator said
 * the work was due.
 *
 * Law: a stated deadline must be a future epoch-ms number or
 * nothing is recorded; an omitted deadline keeps the 7-day
 * default. Bid, fresh accept, and execute refuse once the
 * recorded deadline has passed, recording nothing. A fresh
 * completion pays only work executed before the deadline —
 * timely work completed late still pays, late work never
 * does. Resuming an already-charged completion is exempt:
 * that money already moved, and recording must finish. A
 * stored task with no finite recorded deadline cannot prove
 * it is still timely and refuses the same way; its creator
 * can cancel and repost. Pure and dependency-free: callers
 * surface the returned status/message and record nothing on
 * refusal.
 */

const DEFAULT_DEADLINE_MS = 7 * 24 * 3600 * 1000;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateTaskDeadline(deadline, now) {
  const at = isFiniteNumber(now) ? now : Date.now();
  if (deadline === undefined || deadline === null) {
    return { ok: true, deadline: at + DEFAULT_DEADLINE_MS };
  }
  if (!isFiniteNumber(deadline) || deadline <= at) {
    return { ok: false, status: 400, message: 'deadline must be a future time in milliseconds since epoch' };
  }
  return { ok: true, deadline };
}

function resolveTaskDeadline(task, now) {
  const at = isFiniteNumber(now) ? now : Date.now();
  if (!task || typeof task !== 'object' || !isFiniteNumber(task.deadline)) {
    return { ok: false, status: 409, message: 'Task deadline is not recorded' };
  }
  if (at >= task.deadline) {
    return { ok: false, status: 409, message: 'Task deadline has passed' };
  }
  return { ok: true };
}

// Fresh completion pays only timely work: the recorded
// execution time must precede the recorded deadline. Missing
// either fact cannot prove timeliness and refuses before any
// money moves.
function resolveTaskCompletionTimeliness(task) {
  if (!task || typeof task !== 'object' || !isFiniteNumber(task.deadline)) {
    return { ok: false, status: 409, message: 'Task deadline is not recorded' };
  }
  const timestamp = task.result && task.result.timestamp;
  if (!isFiniteNumber(timestamp)) {
    return { ok: false, status: 409, message: 'Task execution time is not recorded' };
  }
  if (timestamp >= task.deadline) {
    return { ok: false, status: 409, message: 'Task was executed after its deadline' };
  }
  return { ok: true };
}

module.exports = {
  DEFAULT_DEADLINE_MS,
  validateTaskDeadline,
  resolveTaskDeadline,
  resolveTaskCompletionTimeliness,
};
