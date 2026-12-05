'use strict';
/* prod-boot-assertion — pure production-posture decisions.
 * Law (Release Gate G1 + golden-path audit 2026-11-27, spec item 5):
 * production must prove its auth posture before money/secret routes
 * serve. softAuth only hard-blocks when REQUIRE_AUTH==='true', and
 * render.yaml ships NODE_ENV=production with REQUIRE_AUTH="false" —
 * so a deployed paid/vault route could serve under a dev-permissive
 * posture. This module names what is missing (NAMES ONLY, never
 * values) and the gate refuses paid/vault prefixes with 503 until
 * the posture is complete. Health and public routes keep serving so
 * the founder can diagnose. Local dev (no production posture) is
 * inert. Signature-verified payment webhooks are exempt: they carry
 * no session auth by design and verify their own signatures.
 */
const PAID_VAULT_PREFIXES = [
  '/api/vault', '/api/keys', '/api/billing', '/api/sub-billing',
  '/api/stripe', '/api/paybox', '/api/x402', '/api/economy',
  '/api/llm', '/api/brains', '/api/clipper', '/api/moonpay',
  '/api/market', '/api/market-3d', '/api/cosmetics', '/api/services',
  '/api/lens', '/api/home-deeds', '/api/city-deeds', '/api/portal-plots',
];
const WEBHOOK_EXEMPT = ['/api/stripe/webhook', '/api/sub-billing/webhook'];

function isProductionPosture(env) {
  const e = env || process.env;
  return String(e.NODE_ENV || '') === 'production' || !!e.RENDER;
}
// Mirrors lib/jwt-secret.js: unset, short, or placeholder secrets are
// not a production signing secret. Value is never returned or logged.
function jwtSecretOk(v) {
  return typeof v === 'string' && v.length >= 16 && !/change[-_]?me|secret-key|current-secret/i.test(v);
}
function firebaseOk(e) {
  if (e.GOOGLE_APPLICATION_CREDENTIALS) return true;
  const j = e.FIREBASE_SERVICE_ACCOUNT;
  if (!j) return false;
  try { const o = JSON.parse(j); return !!o && typeof o === 'object'; } catch (_) { return false; }
}
function nodeMajor(v) {
  const m = String(v || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}
function evaluateProductionPosture(env, nodeVersion) {
  const e = env || process.env;
  if (!isProductionPosture(e)) return { production: false, ok: true, missing: [] };
  const missing = [];
  if (String(e.NODE_ENV || '') !== 'production') missing.push('NODE_ENV');
  if (String(e.REQUIRE_AUTH || '') !== 'true') missing.push('REQUIRE_AUTH');
  if (!jwtSecretOk(e.JWT_SECRET)) missing.push('JWT_SECRET');
  if (!firebaseOk(e)) missing.push('FIREBASE_SERVICE_ACCOUNT');
  if (!e.ADMIN_TOKEN) missing.push('ADMIN_TOKEN');
  if (nodeMajor(nodeVersion || process.versions.node) < 20) missing.push('NODE_VERSION');
  return { production: true, ok: missing.length === 0, missing };
}
function isPaidVaultPath(p) {
  const path = String(p || '').split('?')[0];
  if (WEBHOOK_EXEMPT.includes(path)) return false;
  return PAID_VAULT_PREFIXES.some((pre) => path === pre || path.startsWith(pre + '/'));
}
function prodGateDecision(env, nodeVersion, path) {
  const posture = evaluateProductionPosture(env, nodeVersion);
  if (!posture.production || posture.ok) return { allow: true, posture };
  if (!isPaidVaultPath(path)) return { allow: true, posture };
  return {
    allow: false,
    status: 503,
    posture,
    error: 'production configuration incomplete — paid/vault routes refused until posture is complete',
    missing: posture.missing,
  };
}
function makeProdGate(env, nodeVersion) {
  return function prodBootGate(req, res, next) {
    const d = prodGateDecision(env || process.env, nodeVersion, req.originalUrl || req.url || '');
    if (d.allow) return next();
    return res.status(503).json({ ok: false, error: d.error, missing: d.missing });
  };
}
module.exports = {
  PAID_VAULT_PREFIXES,
  WEBHOOK_EXEMPT,
  isProductionPosture,
  evaluateProductionPosture,
  isPaidVaultPath,
  prodGateDecision,
  makeProdGate,
};
