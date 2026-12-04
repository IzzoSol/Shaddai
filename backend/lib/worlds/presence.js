'use strict';
/**
 * presence.js — live player counts from player heartbeats.
 *
 * The sandboxed player has no credentials, so the dashboard page that hosts it
 * sends a heartbeat (POST /api/worlds/:id/presence) every ~20 s on its behalf,
 * and only for a signed-in member. A player counts as live for TTL ms after
 * its last beat. In-memory and per process: with several server instances the
 * number is a per-instance lower bound (swap in Redis if that matters). This is
 * a head-count, not a multiplayer sync — avatars are not shared between players.
 */
class Presence {
  constructor(opts = {}) {
    this.ttl = opts.ttlMs || 45 * 1000;
    this.clock = opts.clock || (() => Date.now());
    this.worlds = new Map(); // worldId -> Map(userId -> lastSeen)
  }
  beat(worldId, userId) {
    let m = this.worlds.get(worldId);
    if (!m) { m = new Map(); this.worlds.set(worldId, m); }
    m.set(userId, this.clock());
  }
  leave(worldId, userId) { const m = this.worlds.get(worldId); if (m) m.delete(userId); }
  count(worldId) {
    const m = this.worlds.get(worldId);
    if (!m) return 0;
    const cut = this.clock() - this.ttl;
    let c = 0;
    for (const [u, t] of m) { if (t < cut) m.delete(u); else c++; }
    if (!m.size) this.worlds.delete(worldId);
    return c;
  }
  has(worldId, userId) { const m = this.worlds.get(worldId); return !!(m && m.get(userId) >= this.clock() - this.ttl); }
}
module.exports = { Presence };
