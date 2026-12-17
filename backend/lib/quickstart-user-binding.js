'use strict';
/**
 * Quickstart runner identity binding (G1(iii), 2026-11-26).
 *
 * POST /api/quickstart/run/:id spends LLM tokens and writes public
 * site files under public/sites/, so the acting account must be the
 * VERIFIED session identity (verifyFirebaseToken tokenVerified /
 * isAuthenticated) — never the shared 'local' anonymous sentinel the
 * dev fallback leaves behind, and never a guest identity. The
 * fallback header identity only exists outside production
 * (auth-guard never trusts x-user-id in production), so a production
 * anonymous caller resolves to 'local' and is refused here.
 * Pure and dependency-free so the pin test runs without express.
 */
function resolveQuickstartUser(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  if (verified && usable) return { ok: true, userId: rawId };
  return { ok: false, status: 401, message: 'sign in to run this' };
}

module.exports = { resolveQuickstartUser };
