'use strict';
// DROP-IN PROPOSAL (reference only). Promote to backend/events/api-events.js in Sprint 6,
// or merge into backend/agent-event-bus.js as its persistence + world-event extension.
// POST /api/events → validate envelope → persist (events table) → publish (Redis) → {event_id}.
// GET  /api/events?since_id&zone&limit → cursor replay for reconnecting clients.
const express = require('express');
const router = express.Router();

const TYPES = new Set([
  'agent_forged', 'agent_spawn', 'agent_move', 'agent_paused',
  'job_started', 'job_progress', 'job_complete',
  'earn', 'wallet_update', 'teach', 'teaching_session_start', 'teaching_session_complete',
  'skill_published', 'match_created', 'match_start', 'match_update', 'match_complete',
  'race_start', 'checkpoint_crossed', 'race_complete',
  'signal', 'clip_rendered', 'world_effect', 'plot_assign', 'autonomy_change', 'budget_pause'
]);

function validateEnvelope(body) {
  if (!body || body.v !== 1) return 'envelope v must be 1';
  if (typeof body.id !== 'string' || !body.id) return 'id (uuid) required';
  if (!TYPES.has(body.type)) return `unknown type ${body.type}`;
  if (!body.actor || !body.actor.id) return 'actor.id required';
  if (typeof body.payload !== 'object' || body.payload === null) return 'payload object required';
  return null;
}

// In-memory stand-in: production writes Postgres events table + Redis Streams,
// returns the monotonic event_id, and enforces per-agent publish budgets + zone ACLs.
const _store = [];
router.post('/', (req, res) => {
  const err = validateEnvelope(req.body);
  if (err) return res.status(400).json({ error: err });
  const event_id = _store.length + 1;
  const row = { event_id, ts: new Date().toISOString(), ...req.body };
  _store.push(row);
  return res.json({ event_id, id: row.id });
});

router.get('/', (req, res) => {
  const since = parseInt(req.query.since_id || '0', 10);
  const limit = Math.min(parseInt(req.query.limit || '200', 10), 500);
  const zone = req.query.zone;
  let out = _store.filter((e) => e.event_id > since);
  if (zone) out = out.filter((e) => (e.payload && (e.payload.zone === zone || (e.payload.location && e.payload.location.zone === zone))) || !e.payload.zone);
  return res.json({ events: out.slice(0, limit), cursor: out.length ? out[out.length - 1].event_id : since });
});

module.exports = router;
