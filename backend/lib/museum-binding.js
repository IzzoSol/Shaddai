'use strict';
/**
 * Museum binding (G1(iii), 2026-11-26).
 *
 * backend/museum-routes.js was mounted without softAuth: POST
 * /api/museum/item stored a caller-named creator for anyone
 * (pin-verified: anonymous upload as "victim" returned 200), and
 * POST /api/museum/mint gated its Pro/Alpha premium hook on a
 * caller-asserted body.tier, so an anonymous caller minted any
 * item by sending tier:"pro" (pin-verified 200, minted:true).
 * Gallery writes must act for the VERIFIED session identity only
 * (tokenVerified / isAuthenticated, set by softAuth); the shared
 * 'local' sentinel and guest ids are never creators. Mint tier is
 * read from the caller's server-side entitlement (billing tier /
 * founder register via lib/entitlements), never from the request,
 * and only an item's signed-in creator may mint it — legacy items
 * with no signed-in creator fail closed. Anonymous -> 401;
 * signed-in naming a foreign creator -> 403; signed-in non-Pro
 * mint -> 402. GET /api/museum/list stays a public browse read.
 * Pure and dependency-free (entitlement is injected) so the pin
 * test runs without express or billing.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

// Server-side tiers that may mint. 'alpha' is the retired Max plan
// (its link grants elite, and elite keeps everything Pro has);
// a founder carries Pro. Anything else — including a billing
// lookup failure, which reads free — may not mint.
const MINT_TIERS = ['pro', 'alpha', 'elite'];

function resolveMuseumCreator(req, namedCreator) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to add a gallery item' };
  }
  const named = namedCreator == null ? '' : String(namedCreator).trim();
  if (named && named !== 'guest' && named !== 'local' && named !== userId) {
    return { ok: false, status: 403, message: 'you can only add gallery items as yourself', userId };
  }
  return { ok: true, userId };
}

function entitlementOf(entitlement, userId) {
  let e = entitlement;
  if (typeof entitlement === 'function') {
    try { e = entitlement(userId); } catch (_) { e = null; }
  }
  if (typeof e === 'string') return { tier: e.toLowerCase(), founder: false };
  if (!e || typeof e !== 'object') return { tier: 'free', founder: false };
  return { tier: String(e.tier || 'free').toLowerCase(), founder: e.founder === true };
}

function mintTierOf(entitlement, userId) {
  const e = entitlementOf(entitlement, userId);
  if (e.founder) return 'pro';
  return MINT_TIERS.includes(e.tier) ? e.tier : '';
}

function resolveMuseumMintActor(req, entitlement) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to mint gallery items' };
  }
  const tier = mintTierOf(entitlement, userId);
  if (!tier) {
    return {
      ok: false,
      status: 402,
      code: 'PRO_REQUIRED',
      gated: true,
      message: 'Minting NFTs is a Pro/Alpha feature. Upgrade to mint your gallery items on-chain.',
      userId,
    };
  }
  return { ok: true, userId, tier };
}

function isSentinelCreator(creator) {
  return !creator || creator === 'guest' || creator === 'local' || creator === 'anon'
    || creator.startsWith('guest:') || creator.startsWith('guest-');
}

function resolveMuseumMintOwner(actor, item) {
  if (!item) {
    return { ok: false, status: 404, message: 'item not found', userId: actor.userId };
  }
  const creator = item.creator == null ? '' : String(item.creator).trim();
  if (isSentinelCreator(creator) || creator !== actor.userId) {
    return { ok: false, status: 403, message: 'you can only mint your own gallery items', userId: actor.userId };
  }
  return { ok: true, userId: actor.userId, tier: actor.tier };
}

module.exports = {
  resolveMuseumCreator,
  resolveMuseumMintActor,
  resolveMuseumMintOwner,
  mintTierOf,
  MINT_TIERS,
};
