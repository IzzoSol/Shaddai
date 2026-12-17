'use strict';
/* byok-plaintext-binding — pure decisions for BYOK at-rest safety.
 * Law (golden-path audit 2026-11-27, spec item 4): a provider/custom
 * secret is never persisted or served from plaintext storage in
 * production. Local dev keeps its labelled fallback so nothing breaks
 * offline; production fails closed with a 503-class refusal instead
 * of a silent plaintext write or a fake ok.
 */
function isProduction(env) {
  return String((env || process.env).NODE_ENV || '') === 'production';
}
// Server key store (keys-routes): writing without an encryption secret
// would persist plaintext. Production refuses; dev is allowed.
function keyStoreWriteDecision(secret, env) {
  if (secret) return { ok: true, encrypted: true };
  if (isProduction(env)) {
    return { ok: false, status: 503, error: 'key store secret not configured — set DATA_ENCRYPTION_KEYS (or KEY_STORE_SECRET, 32+ chars); keys are never stored unencrypted in production' };
  }
  return { ok: true, encrypted: false };
}
// Legacy plaintext custom-bundle secrets (pre-guard rows): served only
// outside production. In production they are refused (empty), never
// handed to a live call — re-register with a password to migrate.
function legacyPlaintextSecretsAllowed(env) {
  return !isProduction(env);
}
module.exports = { isProduction, keyStoreWriteDecision, legacyPlaintextSecretsAllowed };
