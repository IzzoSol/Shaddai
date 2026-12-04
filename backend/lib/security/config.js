'use strict';
/**
 * security/config.js — one place that decides the security posture.
 *
 * Production is SECURE BY DEFAULT:
 *   - auth is required unless REQUIRE_AUTH is explicitly "false" AND
 *     ALLOW_ANONYMOUS_PRODUCTION is explicitly "true" (two deliberate opt-outs,
 *     and a loud warning at boot).
 *   - the spoofable x-user-id header is never an identity.
 *   - there is no shared anonymous owner. An unauthenticated caller has
 *     req.userId === null and owns nothing.
 *
 * Dev/test keeps working without a login: x-user-id is honoured off-prod, and
 * DEV_USER_ID can name a single local developer identity.
 */

function isProd() {
  return process.env.NODE_ENV === 'production';
}

function authRequired() {
  const flag = String(process.env.REQUIRE_AUTH || '').toLowerCase();
  if (flag === 'true') return true;
  if (!isProd()) return false;
  // production: only an explicit double opt-out turns auth off
  return !(flag === 'false' && process.env.ALLOW_ANONYMOUS_PRODUCTION === 'true');
}

/** Non-prod only: a developer identity used when no token/header is sent. */
function devUserId() {
  if (isProd()) return null;
  const id = String(process.env.DEV_USER_ID || '').trim();
  return id && id.length <= 128 ? id : null;
}

/** Ids that must never be treated as a real, owning identity. */
const RESERVED_IDS = new Set(['', 'local', 'anon', 'anonymous', 'guest', 'me', 'null', 'undefined', 'system', 'admin']);

function isRealUserId(id) {
  if (typeof id !== 'string') return false;
  const v = id.trim();
  if (!v || v.length > 128 || RESERVED_IDS.has(v.toLowerCase())) return false;
  return /^[A-Za-z0-9:_\-.@]+$/.test(v);
}

let warned = false;
function bootWarnings(log = console) {
  if (warned) return;
  warned = true;
  if (isProd() && !authRequired()) {
    log.error('🔴 [security] Production is running WITHOUT required auth (REQUIRE_AUTH=false + ALLOW_ANONYMOUS_PRODUCTION=true). Do not run like this with real users.');
  }
  if (isProd() && !process.env.ADMIN_TOKEN && !process.env.ADMIN_EMAILS) {
    log.error('🔴 [security] No ADMIN_TOKEN / ADMIN_EMAILS set — admin routes will refuse every request.');
  }

}

module.exports = { isProd, authRequired, devUserId, isRealUserId, RESERVED_IDS, bootWarnings };
