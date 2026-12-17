/* agentServer.js – agent labor board (agents as citizens/workers)
   – endpoints:
     * GET  /agent/roster?characterId=<id>   – your hired agents (base roles + stationed Forge agents; signed-in owner only, SEV-4)
     * GET  /agent/forge-roster              – served by server/agentBodies.js (owner-scoped Operative store), NOT this file
     * POST /agent/hire                      – hire a base role (Spark cost) OR station a real forged agent (free, id-based)
     * POST /agent/shift/{key}               – send agent on a work shift (energy cost)
     * POST /agent/collect/{key}             – collect finished shift yield (scales with level)
   – base role types: gatherer, merchant, scout, crafter
   – a "key" is either one of those role names, or a forgedAgentId when
     the agent is a real one created in the dashboard Forge
   – leveling: level = 1 + floor(shifts / 3); yield quantities scale by
     level, so repeatedly working an agent visibly levels it up
   – persistence: server/data/agents.json + server/data/characters.json
     (base roles/config) and backend/data/custom_agents.json (read-only,
     the real dashboard Forge roster -- lives in the main app, not this
     standalone server)
*/
const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const sparksCore = require('./sparksCore');
// FORGE-AGENT-WIRING 1-9: body grants (identity from the server, ownership, idempotent collect, presence, release) - mounted FIRST so grant routes win; base-role keys fall through to the legacy routes below
router.use(require('./agentBodies'));

const DATA_DIR = process.env.SHADDAI_MMO_DATA || path.join(__dirname, 'data'); // env override = test isolation
const AGENTS_FILE = path.join(DATA_DIR, 'agents.json');
const CHARS_FILE = path.join(DATA_DIR, 'characters.json');
const FORGE_AGENTS_FILE = path.join(__dirname, '..', 'backend', 'data', 'custom_agents.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(AGENTS_FILE)) fs.writeFileSync(AGENTS_FILE, '{}', 'utf8');

function loadFile(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function saveFile(file, obj) { fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8'); }
function loadForgeAgents() {
  if (!fs.existsSync(FORGE_AGENTS_FILE)) return [];
  try { return JSON.parse(fs.readFileSync(FORGE_AGENTS_FILE, 'utf8')); } catch (e) { return []; }
}

const AGENT_ROLES = {
  gatherer: { name: 'Gatherer', cost: 50, energy: 10, durationMs: 5 * 60 * 1000, yield: { ore: 3 } },
  merchant: { name: 'Merchant', cost: 80, energy: 15, durationMs: 5 * 60 * 1000, yield: { sparks: 20 } },
  scout:    { name: 'Scout',    cost: 60, energy: 12, durationMs: 5 * 60 * 1000, yield: { fiber: 2 } },
  crafter:  { name: 'Crafter',  cost: 100, energy: 20, durationMs: 5 * 60 * 1000, yield: { sword: 1 } }
};

function levelFromShifts(shifts) { return 1 + Math.floor((shifts || 0) / 3); }

// SEV-4 BAND-EXTERNAL FIX 2026-11-24 (#5): the legacy shift/collect
// handlers trusted the body characterId with no identity check — and
// character ids are SEQUENTIAL (characterServer genId: c1, c2, c3...), so
// anyone could enumerate them and spend a victim's energy / collect their
// Sparks. Mirror server/agentBodies.js uidOf: verified session uid only in
// production ('local' = anonymous); the x-user-id header is accepted in
// non-prod only, so the dev standalone server (localhost:3001) keeps
// working with the client's shd_uid header. Spawn already binds the owner
// (characterServer /spawn records userId); these handlers now verify it.
// Characters spawned anonymously (no userId) cannot be driven here —
// there is no owner to verify and the id alone is not a credential.
function uidOf(req) {
  const fromAuth = String(req.userId || '').trim();
  const isProd = process.env.NODE_ENV === 'production';
  const h = isProd ? '' : String((req.headers && req.headers['x-user-id']) || '').trim();
  const u = fromAuth || h;
  return (!u || u.length > 128 || u === 'local') ? '' : u;
}

// SEV-4 SLICE 1 (2026-11-22, branch 711ab33 — transplanted 2026-11-24):
// session-identity gate for legacy mutations. Anon -> 401; body
// characterId that is not the caller's own (incl. ownerless chars) -> 403.
// Returns the character object, or null after sending the error response.
function ownChar(req, res, characterId, chars) {
  const uid = uidOf(req);
  if (!uid) { res.status(401).json({ success: false, error: 'sign in first' }); return null; }
  if (!characterId) { res.status(400).json({ success: false, error: 'Missing characterId' }); return null; }
  const char = chars[characterId];
  if (!char) { res.status(404).json({ success: false, error: 'Character not found' }); return null; }
  if (char.userId !== uid) { res.status(403).json({ success: false, error: 'that character is not yours' }); return null; }
  return char;
}

/* GET /agent/forge-roster – real dashboard-forged agents available to station */
/* NOTE (2026-11-23, SEV-4 left-open #3): the roster is served by
   server/agentBodies.js, mounted FIRST above (owner-scoped via the
   Operative store, 401 anon). This file used to carry its own unscoped
   GET /forge-roster reading custom_agents.json raw; it was unreachable
   (shadowed) and has been removed — cleanup only, no behaviour change. */
router.get('/roster', (req, res) => {
  try {
    // G1 SEV-4 FIX 2026-11-22 (6cc2445 — transplanted 2026-11-24): align with
    // /forge-roster + /bodies — a character's roster is per-character data;
    // anon callers used to read ANY characterId. Identity comes from the
    // session only (same uidOf rule as agentBodies.js); a characterId that
    // is not the caller's own — including a character with no recorded
    // owner, which cannot be proven yours — is a 403. An unknown
    // characterId still returns an empty roster (no data exists to leak).
    // Caller inventory: exactly one caller (mmo-client.js Agents tab),
    // already broken by the existing forge-roster 401 in the same
    // Promise.all — no new breakage, no public-roles split.
    const uid = uidOf(req);
    if (!uid) return res.status(401).json({ success: false, error: 'sign in first' });
    const { characterId } = req.query;
    if (!characterId) return res.status(400).json({ success: false, error: 'Missing characterId' });
    const chars = fs.existsSync(CHARS_FILE) ? loadFile(CHARS_FILE) : {};
    const char = chars[characterId];
    if (char && char.userId !== uid) return res.status(403).json({ success: false, error: 'that character is not yours' });
    const db = loadFile(AGENTS_FILE);
    const roster = db[characterId] || {};
    // surface computed level alongside stored fields, without mutating storage
    const withLevels = {};
    Object.entries(roster).forEach(([key, a]) => { withLevels[key] = { ...a, level: levelFromShifts(a.shifts) }; });
    res.json({ success: true, roster: withLevels, roles: AGENT_ROLES });
  } catch (e) { console.error(e); res.status(500).json({ success: false, error: e.message }); }
});

router.post('/hire', (req, res) => {
  try {
    const { characterId, role, forgedAgentId } = req.body;
    if (!characterId || (!role && !forgedAgentId)) return res.status(400).json({ success: false, error: 'Missing role or forgedAgentId' });

    const chars = loadFile(CHARS_FILE);
    // SEV-4 SLICE 1 (711ab33 — transplanted 2026-11-24): session identity
    // only — covers the forgedAgentId station branch too (free stationing
    // is still a roster mutation, and it used to spend the victim's Sparks
    // on base-role hires). Ownerless/anonymous characters cannot be proven
    // anyone's — 403, same rule as shift/collect.
    const char = ownChar(req, res, characterId, chars);
    if (!char) return;

    const db = loadFile(AGENTS_FILE);
    const roster = db[characterId] || {};

    let key, def;
    if (forgedAgentId) {
      const forged = loadForgeAgents().find(a => a.id === forgedAgentId);
      if (!forged) return res.status(404).json({ success: false, error: 'Forged agent not found in the dashboard roster' });
      // G1 SEV-4 RESIDUAL 2026-11-22 (c9f70b1 — transplanted 2026-11-24):
      // a forged agent belongs to its forger. Existence alone let any
      // signed-in player station anyone else's agent on their own roster
      // for free and work it for Sparks yield. Owner comes from the Forge
      // record (forgeAgent() writes owner; the Forge API and removeAgent
      // already enforce it). A record with no owner (pre-Forge legacy,
      // e.g. the TEST agent) cannot be proven anyone's — 403, the same
      // rule ownChar applies to ownerless chars.
      if (String(forged.owner || '') !== uidOf(req)) return res.status(403).json({ success: false, error: 'that forged agent is not yours' });
      key = forgedAgentId;
      // Stationing your own already-forged agent is free -- the value is
      // putting it to work in the 2D realm, not creating it again.
      def = { name: forged.name, emoji: forged.emoji, cost: 0, energy: 15, durationMs: 5 * 60 * 1000, yield: { sparks: 12 }, isForged: true };
    } else {
      def = AGENT_ROLES[role];
      if (!def) return res.status(404).json({ success: false, error: 'Unknown role' });
      key = role;
    }

    if (roster[key]) return res.status(409).json({ success: false, error: 'Already hired/stationed' });
    if (Object.keys(roster).length >= 4) return res.status(400).json({ success: false, error: 'Max 4 agents working at once' });

    char.currency = char.currency || { sparks: 0 };
    if ((char.currency.sparks || 0) < def.cost) return res.status(400).json({ success: false, error: 'Insufficient Sparks' });
    char.currency.sparks -= def.cost;
    saveFile(CHARS_FILE, chars);
    if (def.cost > 0) sparksCore.recordSink(char, def.cost, 'agent-hire', { ref: key });

    roster[key] = { key, name: def.name, emoji: def.emoji || null, isForged: !!def.isForged, energy: def.energy, durationMs: def.durationMs, yield: def.yield, hiredAt: Date.now(), shiftEndAt: 0, shifts: 0 };
    db[characterId] = roster;
    saveFile(AGENTS_FILE, db);
    res.json({ success: true, agent: { ...roster[key], level: 1 } });
  } catch (e) { console.error(e); res.status(500).json({ success: false, error: e.message }); }
});

router.post('/shift/:key', (req, res) => {
  try {
    const { characterId } = req.body;
    const { key } = req.params;
    if (!characterId || !key) return res.status(400).json({ success: false, error: 'Missing fields' });
    // SEV-4 #5 REORDER 2026-11-24 (same shape as the /collect reorder this
    // morning): the owner gate runs FIRST. The old order ran the agent
    // existence + 'still working' (409) checks before the owner check, so
    // a forged shift on a running shift leaked 409 'Agent still working'
    // instead of 403 and revealed shift state to a non-owner. Matches
    // /collect + /hire + 711ab33 ordering.
    const chars = loadFile(CHARS_FILE);
    const char = ownChar(req, res, characterId, chars);
    if (!char) return;

    const db = loadFile(AGENTS_FILE);
    const agent = (db[characterId] || {})[key];
    if (!agent) return res.status(404).json({ success: false, error: 'Hire/station this agent first' });
    if (Date.now() < agent.shiftEndAt) return res.status(409).json({ success: false, error: 'Agent still working' });

    // Same energy pool the character sheet and /venture use (char.stats.energy) --
    // this used to read/write a separate, never-initialized char.energy field
    // that had no connection to the character's actual stats.
    char.stats = char.stats || { energy: 100, maxEnergy: 100 };
    if (char.stats.energy < agent.energy) return res.status(400).json({ success: false, error: 'Not enough energy' });
    char.stats.energy -= agent.energy;
    saveFile(CHARS_FILE, chars);

    agent.shiftEndAt = Date.now() + agent.durationMs;
    db[characterId][key] = agent;
    saveFile(AGENTS_FILE, db);
    res.json({ success: true, agent, endsAt: agent.shiftEndAt });
  } catch (e) { console.error(e); res.status(500).json({ success: false, error: e.message }); }
});

router.post('/collect/:key', (req, res) => {
  try {
    const { characterId } = req.body;
    const { key } = req.params;
    if (!characterId || !key) return res.status(400).json({ success: false, error: 'Missing fields' });
    // SEV-4 #5 REORDER 2026-11-24 (follow-up to the 2026-11-24 transplant):
    // the owner gate runs FIRST. The old order ran the shift-state checks
    // before the owner check, so a forged collect on a working agent leaked
    // 'Shift not finished' (400) instead of 403 and revealed shift state
    // to a non-owner. Matches /hire + 711ab33 ordering.
    const chars = loadFile(CHARS_FILE);
    const char = ownChar(req, res, characterId, chars);
    if (!char) return;

    const db = loadFile(AGENTS_FILE);
    const agent = (db[characterId] || {})[key];
    if (!agent) return res.status(404).json({ success: false, error: 'Hire/station this agent first' });
    if (!agent.shiftEndAt) return res.status(400).json({ success: false, error: 'Agent not working' });
    if (Date.now() < agent.shiftEndAt) return res.status(400).json({ success: false, error: 'Shift not finished' });

    char.inventory = char.inventory || {};
    char.currency = char.currency || { sparks: 0 };

    // Completing a shift levels the agent up (level = 1 + floor(shifts/3));
    // yield scales with the level the agent had going INTO this shift.
    const level = levelFromShifts(agent.shifts);
    const gained = {};
    for (const [item, qty] of Object.entries(agent.yield)) {
      const total = qty * level;
      gained[item] = total;
      if (item === 'sparks') char.currency.sparks = (char.currency.sparks || 0) + total;
      else char.inventory[item] = (char.inventory[item] || 0) + total;
    }
    saveFile(CHARS_FILE, chars);
    if (gained.sparks) sparksCore.recordChange(char, gained.sparks, 'agent-yield', { ref: key });

    agent.shiftEndAt = 0;
    agent.shifts = (agent.shifts || 0) + 1;
    db[characterId][key] = agent;
    saveFile(AGENTS_FILE, db);
    res.json({ success: true, gained, level, newLevel: levelFromShifts(agent.shifts), inventory: char.inventory, sparks: char.currency.sparks });
  } catch (e) { console.error(e); res.status(500).json({ success: false, error: e.message }); }
});

module.exports = router;
