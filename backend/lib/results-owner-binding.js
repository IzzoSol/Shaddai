'use strict';
/**
 * Results Inbox owner binding (G1(iii), 2026-11-26).
 *
 * /api/results stored every workflow result in one global list: an
 * anonymous caller could append results, read every saved prompt and
 * output, and delete any record by id (pin-verified before this fix).
 *
 * Results now bind to the VERIFIED session identity only
 * (tokenVerified / isAuthenticated, set by softAuth). The 'local'
 * sentinel, 'anon', and guest ids are never owners. New records are
 * stamped from the session; caller-named owner fields are never
 * trusted. Reads return only the caller's records with ownerId
 * stripped. Deletes are owner-only: foreign, missing, and legacy
 * ownerless records all read as the same 404. Pure and
 * dependency-free so the pin test runs without express.
 */
function verifiedUserId(req) {
  const rawId = req && req.userId ? String(req.userId).trim() : '';
  const verified = !!(req && (req.tokenVerified || req.isAuthenticated));
  const usable = rawId && rawId !== 'local' && rawId !== 'anon' && rawId !== 'guest'
    && !rawId.startsWith('guest:') && !rawId.startsWith('guest-');
  return verified && usable ? rawId : '';
}

function resolveResultsActor(req) {
  const userId = verifiedUserId(req);
  if (!userId) {
    return { ok: false, status: 401, message: 'sign in to use your Results Inbox' };
  }
  return { ok: true, userId };
}

function namedOwner(body) {
  if (!body || typeof body !== 'object') return '';
  const raw = body.ownerId || body.owner || body.userId || body.uid;
  return raw == null ? '' : String(raw).trim();
}

/** Decide a create: reject a foreign named owner, stamp the session owner. */
function planResultsCreate(actor, body, record) {
  const named = namedOwner(body);
  if (named && named !== actor.userId) {
    return { ok: false, status: 403, message: 'result belongs to another user' };
  }
  const stamped = Object.assign({}, record, { ownerId: actor.userId });
  delete stamped.owner;
  delete stamped.userId;
  delete stamped.uid;
  return { ok: true, record: stamped };
}

/**
 * Receipt chips for the inbox surface (2026-11-27 polish): server-derived
 * proof metadata rendered on each card. Counts and ids only — never the
 * owner identity, so chips cannot leak who saved a result.
 */
function receiptChips(record) {
  const r = record || {};
  const at = Number(r.at);
  return {
    ownerBound: true,
    savedAt: Number.isFinite(at) && at > 0 ? at : null,
    workflowId: r.workflowId == null ? '' : String(r.workflowId).slice(0, 120),
    steps: Array.isArray(r.steps) ? r.steps.length : 0,
    agents: Array.isArray(r.agents) ? r.agents.length : (r.agents ? 1 : 0),
  };
}

function publicResult(record) {
  const out = Object.assign({}, record);
  delete out.ownerId;
  delete out.owner;
  delete out.userId;
  delete out.uid;
  out.receipt = receiptChips(record);
  return out;
}

/** Owner-only newest-first list. Limit applies after the owner filter. */
function visibleResults(actor, records, limit) {
  const own = (Array.isArray(records) ? records : [])
    .filter((r) => r && r.ownerId && String(r.ownerId) === actor.userId)
    .map(publicResult);
  const n = Number(limit);
  if (Number.isFinite(n) && n > 0) return own.slice(0, Math.min(Math.floor(n), 500));
  return own;
}

/**
 * Keep at most `cap` newest records for this owner without letting one
 * user's writes evict another user's (or a legacy record's) history.
 */
function applyOwnerCap(actor, records, cap) {
  const max = Number.isFinite(Number(cap)) && Number(cap) > 0 ? Math.floor(Number(cap)) : 500;
  let keptForOwner = 0;
  return (Array.isArray(records) ? records : []).filter((r) => {
    if (!r || !r.ownerId || String(r.ownerId) !== actor.userId) return true;
    keptForOwner += 1;
    return keptForOwner <= max;
  });
}

/** Owner-only delete: foreign/missing/legacy all fail as one 404. */
function planResultsDelete(actor, records, id) {
  const wanted = id == null ? '' : String(id);
  const arr = Array.isArray(records) ? records : [];
  const found = arr.find((r) => r && String(r.id) === wanted);
  if (!found || !found.ownerId || String(found.ownerId) !== actor.userId) {
    return { ok: false, status: 404, message: 'result not found', removed: 0 };
  }
  return {
    ok: true,
    removed: 1,
    records: arr.filter((r) => !(r && String(r.id) === wanted)),
  };
}

module.exports = {
  resolveResultsActor,
  verifiedUserId,
  planResultsCreate,
  receiptChips,
  visibleResults,
  applyOwnerCap,
  planResultsDelete,
};
