'use strict';

/**
 * vault-custom-owner-binding.js — owner binding for the vault's custom
 * API bundle routes (G1(iii), 2026-11-26).
 *
 * The vault's main key routes take the owner from the verified session
 * (owner(req) in api-vault.js). The custom-bundle routes did not: they
 * read `user` raw from the body/query, so an anonymous caller could
 * register a bundle under any named user, list every user's bundles,
 * read any user's tool schemas, and delete any bundle by id. Bundles
 * carry caller-supplied secrets and feed the agent tool registry, so a
 * planted bundle is an executable tool under someone else's name.
 *
 * Custom-bundle identity is the verified session only: anonymous or
 * unverified callers are 401 (the shared 'local'/'anon' buckets never
 * own bundles), and a signed-in caller naming another user is 403.
 */

function resolveVaultCustomUser(req, named) {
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
  const namedStr = named == null ? '' : String(named).trim();
  if (namedStr && namedStr !== userId) {
    return { ok: false, status: 403, error: 'cannot act for another user' };
  }
  return { ok: true, owner: userId };
}

module.exports = { resolveVaultCustomUser };
