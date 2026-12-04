'use strict';
/**
 * boot-check.js — refuse to boot an insecure production server.
 *
 * The 2026-12 sweep found several paths that FAILED OPEN when a secret was
 * missing (terminal RCE when SHADDAI_ADMIN_ID was unset, ephemeral JWT secret,
 * plaintext key store without KEY_STORE_SECRET, a committed arena secret).
 * In production we now stop at boot instead of running half-protected.
 */
const REQUIRED = [
  { name: 'SHADDAI_ADMIN_ID', test: (v) => /^-?\d{3,20}$/.test(v), hint: 'your numeric Telegram user id' },
  { name: 'ADMIN_TOKEN', test: (v) => v.length >= 32, hint: 'random, >= 32 chars (openssl rand -base64 48)' },
  { name: 'JWT_SECRET', test: (v) => v.length >= 32 && !/change[-_]?me|secret-key|current-secret/i.test(v), hint: 'random, >= 32 chars' },
  { name: 'KEY_STORE_SECRET', test: (v) => v.length >= 32, hint: 'random, >= 32 chars; derives the envelope KEK' },
  { name: 'ARENA_SECRET', test: (v) => v.length >= 32, hint: 'random, >= 32 chars; replaces the committed arena-secret.txt' },
];

function check(env = process.env) {
  const problems = [];
  for (const r of REQUIRED) {
    const v = String(env[r.name] || '');
    if (!v) problems.push(`${r.name} is missing (${r.hint})`);
    else if (!r.test(v)) problems.push(`${r.name} is too weak or malformed (${r.hint})`);
  }
  if (env.DATA_ENCRYPTION_KEYS) {
    try { require('./crypto').keyring(); } catch (e) { problems.push('DATA_ENCRYPTION_KEYS: ' + e.message); }
  }
  return problems;
}

/** Call at the very top of the server. Exits(1) in production on any problem. */
function enforce({ env = process.env, exit = (c) => process.exit(c), log = console } = {}) {
  if (env.NODE_ENV !== 'production') return [];
  const problems = check(env);
  if (problems.length) {
    log.error('🔴 [boot] Refusing to start in production — fix these environment variables:\n  - ' + problems.join('\n  - '));
    exit(1);
  }
  return problems;
}

module.exports = { check, enforce, REQUIRED };
