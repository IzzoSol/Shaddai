'use strict';
// tokens.js — one place that signs/verifies session JWTs, so the algorithm can
// change without touching callers (crypto agility).
//
//   JWT_ALG          signing algorithm. Default HS256 (HMAC-SHA-256 with a >=256-bit
//                    secret is already fine against known quantum attacks: Grover
//                    only halves it to ~128-bit). HS384 / HS512 also supported.
//   JWT_ACCEPT_ALGS  comma list accepted on verify (default: JWT_ALG + HS256 during
//                    migration). "none" and mixed symmetric/asymmetric are refused.
//
// Asymmetric (ES384 / EdDSA, and later ML-DSA when a maintained free Node library
// exists) would plug in here behind the same sign()/verify() interface.
const jwt = require('jsonwebtoken');

const SYMMETRIC = new Set(['HS256', 'HS384', 'HS512']);

function signAlg() {
  const a = String(process.env.JWT_ALG || 'HS256').toUpperCase();
  if (!SYMMETRIC.has(a)) throw new Error('JWT_ALG must be one of ' + [...SYMMETRIC].join(', '));
  return a;
}

function acceptAlgs() {
  const raw = String(process.env.JWT_ACCEPT_ALGS || '').toUpperCase();
  const list = raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : [signAlg(), 'HS256'];
  const ok = [...new Set(list)].filter(a => SYMMETRIC.has(a));
  return ok.length ? ok : ['HS256'];
}

function sign(payload, secret, opts = {}) {
  return jwt.sign(payload, secret, { ...opts, algorithm: signAlg() });
}

function verify(token, secret, opts = {}) {
  return jwt.verify(token, secret, { ...opts, algorithms: acceptAlgs() });
}

module.exports = { sign, verify, signAlg, acceptAlgs };
