'use strict';

/**
 * vault-key-owner-binding.js — owner binding for the vault's provider
 * key routes (G1(iii), 2026-11-26).
 *
 * The key routes (/mine, POST /key, POST /key/reveal, DELETE /key) took
 * the owner from req.userId with a 'local' fallback and never checked
 * that the session was verified. softAuth leaves anonymous callers as
 * 'local', so anyone could store, list, reveal, and delete keys in the
 * shared 'local' bucket — and POST /key additionally pushed the stored
 * key into process.env under the catalog envVar (STRIPE_SECRET_KEY,
 * TELEGRAM_BOT_TOKEN, OPENAI_API_KEY, …), letting an anonymous caller
 * overwrite the server's own provider keys for every user.
 *
 * Key-route identity is the verified session only, matching the
 * custom-bundle binding: anonymous or unverified callers are 401 (the
 * shared 'local'/'anon' buckets never own keys). Per-user keys never
 * mutate process.env; server-global keys go through the admin-gated
 * /api/keys/set only.
 */

function resolveVaultKeyOwner(req) {
  const userId = req && req.userId ? String(req.userId) : '';
  const verified = !!(
    req &&
    (req.isAuthenticated || req.tokenVerified) &&
    userId &&
    userId !== 'local' &&
    userId !== 'anon'
  );
  if (!verified) {
    return { ok: false, status: 401, error: 'authentication required' };
  }
  return { ok: true, owner: userId };
}

module.exports = { resolveVaultKeyOwner };
