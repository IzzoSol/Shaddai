// portal-admin-binding.js — pure admin gate for portal-admin writes (G1(iii)).
//
// Portal-admin CRUD mutates the curated native-portal registry the world
// reads, so writes are operator-only: they require header
// x-admin-token === ADMIN_TOKEN, compared timing-safe. ADMIN_TOKEN unset
// fails CLOSED (503) in every mode — the old "open for testing"
// pass-through let anonymous callers create, edit, and delete curated
// portals (pin RED 2026-11-27: anon POST 201 persisted, anon PUT renamed
// a seed portal, anon DELETE removed it). Reads stay open by design:
// the registry is public world content (GET /api/grid/portals serves it).
const crypto = require('crypto');

function tokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// portalAdminDecision(req, env) -> { ok:true } | { ok:false, status, error }
// env is read per call (defaults to process.env) so configuration changes
// and tests take effect without a module reload.
function portalAdminDecision(req, env) {
  const e = env || process.env;
  const expected = e.ADMIN_TOKEN;
  if (!expected) return { ok: false, status: 503, error: 'admin not configured' };
  const provided = req && typeof req.get === 'function'
    ? req.get('x-admin-token')
    : (req && req.headers && req.headers['x-admin-token']);
  if (!tokenMatch(provided, expected)) return { ok: false, status: 403, error: 'admin token required' };
  return { ok: true };
}

module.exports = { portalAdminDecision };
