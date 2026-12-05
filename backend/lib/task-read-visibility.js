'use strict';

/**
 * Task marketplace read-visibility law (G1 money/trust,
 * 2026-11-27).
 *
 * Every write in the marketplace router acts for the
 * verified session, but the reads never got the same law:
 * the list returned every task in every state to anyone,
 * the detail route handed a completed task's result and
 * payment transactionId to anonymous callers, and the
 * per-user / per-agent lists enumerated any user's tasks
 * and any agent's paid work with no session at all.
 *
 * Law: open and bidding tasks are public marketplace
 * listings. Every other state (executing, completing,
 * completed, canceled, disputed) is readable only by its
 * participants — the creator and the accepted bid's
 * bidder — and refuses identically to a missing task, so
 * a private task's existence is never confirmed to an
 * outsider. The per-user list is self-only. The per-agent
 * list is gated in the router by agent ownership
 * (lib/task-agent-binding). Pure and dependency-free:
 * callers pass the verified viewer id ('' when there is
 * no verified session; x-user-id is never read).
 */

const PUBLIC_TASK_STATES = ['open', 'bidding'];

function isPublicTask(task) {
  return !!task && typeof task === 'object' && PUBLIC_TASK_STATES.includes(task.status);
}

function isTaskParticipant(task, userId) {
  if (!task || typeof task !== 'object') return false;
  if (typeof userId !== 'string' || userId.length === 0) return false;
  if (task.createdBy === userId) return true;
  if (!task.acceptedBid || !Array.isArray(task.bids)) return false;
  const accepted = task.bids.find((b) => b && b.bidId === task.acceptedBid);
  return !!accepted && accepted.bidderId === userId;
}

function canReadTask(task, userId) {
  if (!task || typeof task !== 'object') return false;
  return isPublicTask(task) || isTaskParticipant(task, userId);
}

// A private task refuses exactly like a missing one.
function resolveTaskRead(task, userId) {
  if (!canReadTask(task, userId)) {
    return { ok: false, status: 404, message: 'Task not found' };
  }
  return { ok: true };
}

function visibleTasks(tasks, userId) {
  if (!Array.isArray(tasks)) return [];
  return tasks.filter((t) => canReadTask(t, userId));
}

// The per-user list names its owner in the path, so it is
// self-only: anonymous is 401, another verified user 403.
function resolveUserTaskList(userId, paramUserId) {
  if (typeof userId !== 'string' || userId.length === 0) {
    return { ok: false, status: 401, message: 'sign in to use the task marketplace' };
  }
  if (userId !== paramUserId) {
    return { ok: false, status: 403, message: 'You can only view your own tasks' };
  }
  return { ok: true, userId };
}

module.exports = {
  PUBLIC_TASK_STATES,
  isPublicTask,
  isTaskParticipant,
  canReadTask,
  resolveTaskRead,
  visibleTasks,
  resolveUserTaskList,
};
