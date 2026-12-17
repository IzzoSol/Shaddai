'use strict';
/**
 * x402/shop money-write binding (G1(iii), 2026-11-26).
 *
 * Two public money writes still trusted caller-named identities:
 * POST /api/x402/charge resolved the payer as req.userId with a
 * body.user fallback, so a verified guest session (guest:<uuid>,
 * auto-funded 100 demo credits) could pay arbitrary payees with
 * minted credits, repeatable with fresh guest sessions; and
 * POST /api/shop/demo-credit carried no auth at all and reset any
 * named spent-down account back to START_CREDITS — an unauthenticated
 * credit mint for arbitrary users.
 *
 * Money writes act for the VERIFIED session identity only
 * (tokenVerified / isAuthenticated); 'local', 'anon', and guest ids
 * are never payers. A body.user naming someone else is a mismatch
 * (403), never a fallback. Demo credit is initial funding only: it
 * may persist START_CREDITS for an account that does not exist yet,
 * and it never raises an existing balance (a spent-down account
 * stays spent down — resets are what made it a mint). Pure and
 * dependency-light so the pin test runs without express.
 */
const { verifiedUserId } = require('./media-actor-binding');

function isMoneyActorId(userId) {
  const rawId = String(userId == null ? '' : userId).trim();
  return !!rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
}

function resolveMoneyActor(req, namedUser, action) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to ' + action };
  }
  const named = String(namedUser == null ? '' : namedUser).trim();
  if (named && named !== userId) {
    return { ok: false, status: 403, message: 'money actor does not match the signed-in session' };
  }
  return { ok: true, userId };
}

function resolveChargeActor(req, namedUser) {
  return resolveMoneyActor(req, namedUser, 'charge SHAD-Credits');
}

function resolveDemoCreditActor(req, namedUser) {
  return resolveMoneyActor(req, namedUser, 'claim demo credits');
}

// Initial-funding-only demo credit: a missing account is funded once
// at START_CREDITS; an existing account is never raised, whatever its
// balance. Returns the plan the route executes.
function planDemoCredit({ exists, balance, startCredits }) {
  const start = Number(startCredits) || 0;
  if (!exists) return { topup: true, granted: start, balance: start };
  const current = Number(balance) || 0;
  return { topup: false, granted: 0, balance: current };
}

module.exports = { resolveChargeActor, resolveDemoCreditActor, planDemoCredit, isMoneyActorId };
