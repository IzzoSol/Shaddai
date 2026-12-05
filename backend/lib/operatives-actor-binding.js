'use strict';
/**
 * Operatives actor binding (G1(iii), 2026-11-26).
 *
 * POST /api/operatives stamped owner = req.userId || 'local', and
 * softAuth leaves anonymous callers as the shared 'local'
 * sentinel — so any anonymous caller created operatives owned by
 * 'local', triggered the server-key FLUX character render, and
 * PATCH/DELETE treated every anonymous caller as the owner of
 * every 'local' operative (user === op.owner). Operative writes
 * must act for the VERIFIED session identity only; the 'local'
 * sentinel, guest ids, and legacy sentinel-owned records
 * ('local'/'anon'/'demo'/ownerless) are never ownable — they fail
 * closed for everyone except the world-admin path. Anonymous ->
 * 401; foreign or sentinel-owned writes -> 403. Public reads stay
 * public (the world roster renders operatives), but owner fields
 * are stripped from every response. Pure and dependency-free so
 * the pin test runs without express.
 */
const { verifiedUserId } = require('./media-actor-binding');

const SENTINEL_OWNERS = new Set(['', 'local', 'anon', 'demo', 'guest', 'mcp-service']);

function isSentinelOwner(owner) {
  const o = String(owner == null ? '' : owner).trim();
  return SENTINEL_OWNERS.has(o) || o.startsWith('guest:') || o.startsWith('guest-');
}

function resolveOperativeActor(req, message) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: message || 'sign in to manage operatives' };
  }
  return { ok: true, userId };
}

// Owner check for PATCH/DELETE on an existing operative. The
// world-admin path is decided by the caller (admin token), not
// here; this answers only "is the verified actor the owner?".
function resolveOperativeOwner(req, op) {
  const actor = resolveOperativeActor(req);
  if (!actor.ok) return actor;
  const owner = op && !isSentinelOwner(op.owner) ? String(op.owner) : '';
  const creator = op && !isSentinelOwner(op.creator) ? String(op.creator) : '';
  if (actor.userId === owner || actor.userId === creator) {
    return { ok: true, userId: actor.userId };
  }
  return { ok: false, status: 403, message: 'only the agent owner or a world admin can modify this agent', userId: actor.userId };
}

// Public view: the world roster needs codename/look/brain/tools,
// never the owner's account id.
function publicOperative(op) {
  if (!op || typeof op !== 'object') return op;
  const view = { ...op };
  delete view.owner;
  delete view.creator;
  return view;
}

module.exports = { resolveOperativeActor, resolveOperativeOwner, publicOperative, isSentinelOwner };
