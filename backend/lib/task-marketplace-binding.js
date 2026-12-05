'use strict';
/**
 * Task marketplace identity binding (G1 money/trust, 2026-11-27).
 *
 * task-marketplace-routes.js resolved the acting user as
 * `req.user?.id || req.headers['x-user-id'] || 'anon'` on create and
 * `req.user?.id || req.headers['x-user-id']` on accept/complete/
 * delete, then compared that caller-named id against task.createdBy.
 * Any anonymous caller could name any user in a raw header and act
 * as them: post tasks against their tier, accept bids (escrow
 * ledger entries), complete tasks (paymentRegistry.charge against
 * the named user), and cancel their tasks. Bid and execute had no
 * identity check at all. The router is currently unmounted in every
 * tree (mount hazard): binding it now means a future mount cannot
 * resurrect the spoof.
 *
 * Law: every write acts for the VERIFIED session identity only
 * (softAuth tokenVerified/isAuthenticated; the 'local' sentinel,
 * 'anon', and guest ids are never actors; x-user-id is never read).
 * Creator-only actions compare against the verified id. Public
 * listings stay public; private task states are participant-only
 * (lib/task-read-visibility). Pure and dependency-free so the
 * pin test runs without express.
 */
const { verifiedUserId } = require('./media-actor-binding');

function resolveTaskUser(req) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to use the task marketplace' };
  }
  return { ok: true, userId };
}

// Creator gate for accept/complete/delete: the verified session must
// be the user who created the task. `action` keeps each route's
// existing refusal wording ('accept bids', 'mark complete', 'cancel').
function resolveTaskCreator(req, task, action) {
  const actor = resolveTaskUser(req);
  if (!actor.ok) return actor;
  if (!task || task.createdBy !== actor.userId) {
    return { ok: false, status: 403, message: `Only task creator can ${action}` };
  }
  return actor;
}

module.exports = { resolveTaskUser, resolveTaskCreator };
