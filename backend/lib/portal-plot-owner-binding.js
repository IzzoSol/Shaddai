'use strict';
/**
 * Portal-plot identity binding (G1(iii), 2026-11-26).
 *
 * POST /api/portal-plots/:id/rent and /buy persist who holds a
 * portal-world plot (the 3D signs, the Worlds hub "yours" chip, and
 * the platform bridge's my-plots list all read plot.owner), so the
 * acting account must be the VERIFIED session identity
 * (tokenVerified / isAuthenticated) — never the shared 'local'
 * anonymous sentinel softAuth leaves behind, never a guest identity,
 * and never a caller-named owner. The routes previously trusted
 * body.owner (defaulting to 'anonymous'), so an anonymous caller
 * could rent or buy the plot in anyone's name and squat it.
 * Anonymous -> 401; signed-in naming a foreign owner -> 403.
 * Pure and dependency-free so the pin test runs without express.
 */
function resolvePlotActor(req, named) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  if (!verified || !usable) {
    return { ok: false, status: 401, message: 'sign in to rent or buy a portal plot' };
  }
  const n = named == null ? '' : String(named).trim();
  if (n && n !== rawId) {
    return { ok: false, status: 403, message: 'you can only claim a plot for your own account' };
  }
  return { ok: true, userId: rawId };
}

module.exports = { resolvePlotActor };
