'use strict';
/**
 * Task marketplace agent ownership binding (G1 money/trust,
 * 2026-11-27).
 *
 * The identity binding proved WHO is calling, but bid still trusted
 * a caller-named agentId: any verified user could bid with another
 * user's agent (or an agent that does not exist), the creator could
 * accept that bid, any verified user could execute the accepted
 * task, and completion credited earnings to the named agent. This
 * binding closes the agent half of the identity law:
 *
 *   - a bid is accepted only for a registered agent owned by the
 *     verified bidder (custom forged agents, imported bots, and
 *     operatives are the durable registries; house/council ids and
 *     ownerless legacy records have no verified owner and fail
 *     closed);
 *   - the bid stamps the verified bidder server-side, and accept
 *     revalidates that the bidder still owns the agent;
 *   - only the accepted agent's verified owner may execute, and a
 *     successful execution stamps that owner server-side;
 *   - completion pays only when the stamped executor is the
 *     accepted bid's verified bidder, so a result recorded under
 *     the old caller-named law can never charge or credit anyone.
 *
 * Unknown, foreign, and ownerless agents all answer the same 404
 * (existence is not leaked). A present-but-corrupt registry is a
 * 503 before anything is recorded. Conflicting registry rows for
 * one agent id fail closed. bidderId/executedBy are server-side
 * accountability fields; the routes strip them from responses.
 */
const fs = require('fs');
const path = require('path');
const { isSentinelOwner } = require('./operatives-actor-binding');

const DATA_DIR = path.join(__dirname, '..', 'data');

function cleanId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isSafeAgentId(agentId) {
  return typeof agentId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(agentId.trim());
}

function registryUnavailable() {
  return { ok: false, status: 503, message: 'agent registry unavailable' };
}

function readRegistryJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, data: null };
    return { ok: false };
  }
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch (e) {
    return { ok: false };
  }
}

function loadArrayRegistry(file) {
  const loaded = readRegistryJson(file);
  if (!loaded.ok) return loaded;
  if (loaded.data === null) return { ok: true, rows: [] };
  if (!Array.isArray(loaded.data)) return { ok: false };
  return { ok: true, rows: loaded.data };
}

function loadOperativeRegistry(file) {
  const loaded = readRegistryJson(file);
  if (!loaded.ok) return loaded;
  if (loaded.data === null) return { ok: true, rows: [] };
  const operatives = loaded.data && loaded.data.operatives;
  if (!operatives || typeof operatives !== 'object' || Array.isArray(operatives)) return { ok: false };
  return { ok: true, rows: Object.values(operatives) };
}

// SHADDAI_CUSTOM_AGENTS_FILE / SHADDAI_IMPORTED_BOTS_FILE are test
// seams; SHADDAI_OPERATIVES_FILE mirrors lib/operatives. Production
// keeps the backend/data defaults.
function loadTaskAgentRegistries() {
  const custom = loadArrayRegistry(process.env.SHADDAI_CUSTOM_AGENTS_FILE || path.join(DATA_DIR, 'custom_agents.json'));
  if (!custom.ok) return registryUnavailable();
  const imported = loadArrayRegistry(process.env.SHADDAI_IMPORTED_BOTS_FILE || path.join(DATA_DIR, 'imported-bots.json'));
  if (!imported.ok) return registryUnavailable();
  const operatives = loadOperativeRegistry(process.env.SHADDAI_OPERATIVES_FILE || path.join(DATA_DIR, 'operatives.json'));
  if (!operatives.ok) return registryUnavailable();
  return { ok: true, registries: { custom: custom.rows, imported: imported.rows, operatives: operatives.rows } };
}

function ownerSet(record, fields) {
  const owners = new Set();
  for (const field of fields) {
    const owner = cleanId(record && record[field]);
    if (owner && !isSentinelOwner(owner)) owners.add(owner);
  }
  return owners;
}

function collectAgentMatches(agentId, registries) {
  const wanted = cleanId(agentId);
  const matches = [];
  for (const record of registries.custom || []) {
    if (record && cleanId(record.id) === wanted) {
      matches.push({ agentId: wanted, owners: ownerSet(record, ['owner', 'ownerId']), source: 'custom' });
    }
  }
  for (const record of registries.imported || []) {
    if (record && cleanId(record.id) === wanted) {
      matches.push({ agentId: wanted, owners: ownerSet(record, ['ownerId', 'owner']), source: 'imported' });
    }
  }
  for (const record of registries.operatives || []) {
    if (!record) continue;
    const operativeId = cleanId(record.id);
    const linkedAgentId = cleanId(record.agentId);
    if (operativeId === wanted || linkedAgentId === wanted) {
      matches.push({
        agentId: isSafeAgentId(linkedAgentId) ? linkedAgentId : operativeId,
        owners: ownerSet(record, ['owner', 'creator']),
        source: 'operative',
      });
    }
  }
  return matches;
}

function agentNotFound() {
  return { ok: false, status: 404, message: 'agent not found' };
}

// Resolve a caller-named agentId to the verified user's own agent.
// Every registry row naming the id must agree the user owns it;
// a conflicting or ownerless row fails closed.
function resolveOwnedTaskAgent(userId, agentId, registries) {
  if (!userId || isSentinelOwner(userId)) {
    return { ok: false, status: 401, message: 'sign in to use the task marketplace' };
  }
  if (typeof agentId !== 'string' || !agentId.trim()) {
    return { ok: false, status: 400, message: 'agentId required' };
  }
  const wanted = agentId.trim();
  if (!isSafeAgentId(wanted)) return agentNotFound();

  let regs = registries;
  if (!regs) {
    const loaded = loadTaskAgentRegistries();
    if (!loaded.ok) return loaded;
    regs = loaded.registries;
  }

  const matches = collectAgentMatches(wanted, regs);
  if (!matches.length) return agentNotFound();
  const canonical = matches[0].agentId;
  if (!isSafeAgentId(canonical)) return agentNotFound();
  if (matches.some((m) => m.agentId !== canonical || !m.owners.has(userId))) return agentNotFound();
  return { ok: true, agentId: canonical, ownerId: userId };
}

function acceptedBid(task) {
  if (!task || !Array.isArray(task.bids)) return null;
  return task.bids.find((b) => b && b.bidId === task.acceptedBid) || null;
}

// Accept-time revalidation: the bid must carry the verified bidder
// stamped at bid time, and that bidder must still own the agent.
function resolveTaskBidForAccept(bid) {
  if (!bid) return { ok: false, status: 404, message: 'Bid not found' };
  const bidderId = cleanId(bid.bidderId);
  if (!bidderId || isSentinelOwner(bidderId)) {
    return { ok: false, status: 409, message: 'Bid agent ownership is not verified; a new bid is required' };
  }
  const owned = resolveOwnedTaskAgent(bidderId, bid.agentId);
  if (!owned.ok) {
    if (owned.status === 503) return owned;
    return { ok: false, status: 409, message: 'Bid agent ownership is no longer verified' };
  }
  if (owned.agentId !== bid.agentId) {
    return { ok: false, status: 409, message: 'Bid agent ownership is no longer verified' };
  }
  return { ok: true, bidderId, agentId: owned.agentId };
}

// Execute-time gate: the verified caller must be the accepted
// bid's bidder and still own the accepted agent.
function resolveTaskExecutor(task, userId) {
  const bid = acceptedBid(task);
  if (!bid) return { ok: false, status: 409, message: 'Accepted bid not found' };
  const bidderId = cleanId(bid.bidderId);
  if (!bidderId || bidderId !== userId) {
    return { ok: false, status: 403, message: 'Only the accepted agent owner can execute this task' };
  }
  const owned = resolveOwnedTaskAgent(userId, task.acceptedBy);
  if (!owned.ok) {
    if (owned.status === 503) return owned;
    return { ok: false, status: 403, message: 'Only the accepted agent owner can execute this task' };
  }
  if (owned.agentId !== task.acceptedBy || bid.agentId !== task.acceptedBy) {
    return { ok: false, status: 403, message: 'Only the accepted agent owner can execute this task' };
  }
  return { ok: true, userId, agentId: owned.agentId, bid };
}

// Payment-time snapshot gate: completion charges the creator and
// credits the agent only when the recorded executor is the
// accepted bid's verified bidder. Later registry changes do not
// strand work the owner already executed; a result with no
// verified executor (recorded under the old law) never pays.
function resolveTaskPaymentAgent(task) {
  const bid = acceptedBid(task);
  if (!bid) {
    return { ok: false, status: 409, message: 'Accepted bid not found; payment requires reconciliation' };
  }
  const bidderId = cleanId(bid.bidderId);
  const executedBy = cleanId(task.executedBy);
  if (!bidderId || isSentinelOwner(bidderId) || executedBy !== bidderId || bid.agentId !== task.acceptedBy) {
    return { ok: false, status: 409, message: 'Task execution ownership is not verified; payment requires reconciliation' };
  }
  return { ok: true, agentId: task.acceptedBy, ownerId: bidderId };
}

module.exports = {
  loadTaskAgentRegistries,
  resolveOwnedTaskAgent,
  resolveTaskBidForAccept,
  resolveTaskExecutor,
  resolveTaskPaymentAgent,
};
