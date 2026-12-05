/* ══════════════════════════════════════════════════════════════════════════
   AGENT FORGE API — mounted at /api/agent-forge.

     GET    /kits          what an agent can be given, and what it costs
     GET    /traits        the character options
     GET    /mine          the agents you have forged
     POST   /              forge one, end to end
     DELETE /:id           remove one and everything it created

   OWNERSHIP: every route scopes to the caller's identity from auth-guard, and
   an agent belonging to someone else answers 404 rather than 403 — telling a
   stranger that an id exists is itself a leak.
   ══════════════════════════════════════════════════════════════════════════ */
'use strict';

const express = require('express');
const forge = require('./agent-forge');
const importPreview = require('./bot-import-preview');

const router = express.Router();

/* auth-guard.softAuth verifies a bearer token (Firebase ID token, then our own
   JWT) and puts the result on req.userId / req.isAuthenticated. It never throws
   and never 500s, so it is safe to run in front of every route here. Loaded
   defensively: if the module is missing, every caller is anonymous — the forge
   still works locally rather than the whole route disappearing. */
let softAuth = (req, _res, next) => { req.userId = req.userId || 'local'; next(); };
try { softAuth = require('../auth-guard').softAuth || softAuth; } catch (_) {}

router.use(softAuth);

// Forging, importing and removing agents all create or destroy things with
// tools and wallets attached, so they need a real signed-in identity. The
// read-only catalogue (/kits, /traits) stays public so the page can render.
function requireSignedIn(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local') return next();
  res.status(401).json({ ok: false, error: 'Sign in to forge or import agents.', signIn: '/' });
}

// 'local' is what softAuth uses for an unverified caller. Keeping that as the
// owner key means a single-user local install works with no sign-in at all,
// while a signed-in user gets their own namespace.
function ownerOf(req) {
  return String((req && req.userId) || 'local');
}

// The owner's entitled plan tier, resolved server-side from billing (never
// from the request body — a client-supplied tier would be self-granting).
// Loaded lazily and defensively like softAuth: if billing is unavailable,
// everyone resolves to Free rather than the forge route disappearing.
let _billing = undefined;
function entitledTierOf(req) {
  try {
    if (_billing === undefined) {
      try { _billing = require('../billing-service'); } catch (_) { _billing = null; }
    }
    if (_billing && typeof _billing.getUser === 'function' && typeof forge.resolveTier === 'function') {
      return forge.resolveTier(_billing.getUser(ownerOf(req)).tier);
    }
  } catch (_) {}
  return 'free';
}

// PayBox lists forged agents by uppercase codename. New records carry it
// explicitly; older records fall back to the same uppercase-name rule the
// PayBox route has always used.
function payboxCodenameOf(a) {
  return a.payboxCodename || String(a.name || '').toUpperCase() || null;
}

// WORLD LINK (2026-11-06): the 3D world's roster (server/agentBodies.js /agent/forge-roster), Rooms, Office and Marketplace read the
// unified Operative store, not custom_agents.json. Without this link a forged or imported agent "existed" on the dashboard but could
// never be stationed in the world. Best-effort + non-fatal (same rule as backend/forge/forge-routes.js): a store hiccup never fails
// the forge. create() upserts by owner+codename, so re-forging the same name updates in place instead of making a ghost duplicate.
let opStore = null; try { opStore = require('./operatives'); } catch (e) { console.warn('[agent-forge] operatives store unavailable:', e && e.message); }
const WORLD_MODELS = ['SHADDAI', 'NEXUS', 'ZEROX', 'ORACLE', 'TURTLE', 'QUILL', 'PIKADON'];
function lookForBody(body) {
  const b = String(body || 'glow-figure');
  if (b === 'glow-figure') return { bodyType: 'glow', form: 'figure' };
  if (b === 'glow-orb') return { bodyType: 'glow', form: 'orb' };
  if (b === 'glow-crystal') return { bodyType: 'glow', form: 'crystal' };
  if (b === 'full-body') return { bodyType: 'full', form: 'figure' };
  if (b === 'portrait') return { bodyType: 'portrait' };
  return { bodyType: 'later' };
}
function linkOperative({ owner, agentId, name, archetype, tools, model, source, body }) {
  if (!opStore || typeof opStore.create !== 'function' || !owner || !agentId) return null;
  try {
    const codename = String(name || agentId).toUpperCase().replace(/[^A-Z0-9 _-]/g, '').trim().slice(0, 32) || String(agentId).toUpperCase();
    const m = String(model || '').toUpperCase();
    const op = opStore.create({
      owner, codename, archetype: archetype || source || 'forged', rarity: 'common',
      model: WORLD_MODELS.includes(m) ? m : 'SHADDAI',
      look: lookForBody(body),
      tools: Array.isArray(tools) ? tools.filter((t) => typeof t === 'string').slice(0, 24) : [],
      brain: { tier: 'free', brainId: 'agent:' + agentId, persona: '' },   // the brain IS the forged agent (no persona copy, no keys)
    });
    if (op && (op.agentId !== agentId || op.source !== (source || 'forge'))) opStore.update(op.id, { agentId, source: source || 'forge' });
    return op ? { id: op.id, codename: op.codename, model: op.model } : null;
  } catch (e) { console.warn('[agent-forge] operative link failed (non-fatal):', e && e.message); return null; }
}
function unlinkOperative(owner, agentId) {
  if (!opStore || typeof opStore.all !== 'function') return 0;
  try { const mine = opStore.all().filter((o) => o && o.owner === owner && o.agentId === agentId); mine.forEach((o) => opStore.remove(o.id)); return mine.length; }
  catch (e) { console.warn('[agent-forge] operative unlink failed (non-fatal):', e && e.message); return 0; }
}

// Typed forge failures map to honest HTTP statuses the UI can act on:
// validation problems are the caller's to fix (400), a taken name is a
// conflict (409), a save failure is ours (500). Unknown codes stay 400.
const FORGE_STATUS = { validation: 400, invalid_skills: 400, tier_locked: 400, name_taken: 409, internal: 500 };
function forgeStatus(result) {
  return FORGE_STATUS[result && result.code] || 400;
}

// Malformed or oversized JSON gets a plain-words typed error, never an
// HTML stack page the wizard cannot show.
function jsonBody(limit) {
  return [
    express.json({ limit }),
    (err, _req, res, next) => {
      if (!err) return next();
      if (err.type === 'entity.too.large') {
        return res.status(413).json({ ok: false, code: 'validation', error: 'That request was too large. Shorten the text and try again.' });
      }
      return res.status(400).json({ ok: false, code: 'validation', error: 'That request was not valid. Check the fields and try again.' });
    },
  ];
}

router.get('/kits', (req, res) => {
  const entitledTier = entitledTierOf(req);
  res.json({
    ok: true,
    kits: forge.listKits(entitledTier),
    // Server-side cost quote from the same fixed table the UI shows, so the
    // price seen before charge and the receipt after it can be compared.
    quote: typeof forge.quoteForge === 'function' ? forge.quoteForge({ kits: [] }) : null,
    entitledTier,
    // Honest surface state: the skill→tier mapping is undecided (empty), so
    // no skill is tier-locked yet. The UI says so instead of implying a cap.
    tierMappingSet: !!(forge.FORGE_SKILL_TIERS && Object.keys(forge.FORGE_SKILL_TIERS).length),
  });
});

router.get('/traits', (_req, res) => {
  res.json({
    ok: true,
    traits: Object.keys(forge.TRAITS).map((id) => ({ id, effect: forge.TRAITS[id] })),
  });
});

router.get('/mine', requireSignedIn, (req, res) => {
  const mine = forge.listByOwner(ownerOf(req)).map((a) => ({
    id: a.id, name: a.name, emoji: a.emoji, role: a.role, color: a.color,
    description: a.description || '', tags: Array.isArray(a.tags) ? a.tags : [], body: a.body || 'glow-figure',
    kits: a.kits || [], skills: a.skills || [], walletKey: a.walletKey || null,
    payboxCodename: payboxCodenameOf(a),
    personaMode: a.personaMode, createdAt: a.createdAt,
  }));
  res.json({ ok: true, agents: mine, count: mine.length });
});

router.post('/', requireSignedIn, jsonBody('64kb'), (req, res) => {
  // entitledTier is overwritten server-side: a tier in the request body is
  // never trusted (it would let a caller grant itself paid skills).
  const spec = Object.assign({}, req.body || {}, { owner: ownerOf(req), entitledTier: entitledTierOf(req) });
  const result = forge.forgeAgent(spec);
  if (!result.ok) return res.status(forgeStatus(result)).json(result);

  const a = result.agent;
  const operative = linkOperative({ owner: ownerOf(req), agentId: a.id, name: a.name, archetype: a.role, tools: a.skills, model: spec.model, source: 'forge', body: a.body || spec.body });
  res.json({
    ok: true, operative,
    // Receipt: agent id, exact skills, body and the server-side quote, so
    // the UI can show what was granted and what it cost (0 Sparks) without
    // guessing. deduped=true means a retry returned the existing agent.
    receipt: result.receipt || null,
    deduped: !!result.deduped,
    agent: {
      id: a.id, name: a.name, emoji: a.emoji, role: a.role, color: a.color,
      description: a.description || '', tags: Array.isArray(a.tags) ? a.tags : [], body: a.body || 'glow-figure',
      kits: a.kits, skills: a.skills, walletKey: a.walletKey,
      payboxCodename: payboxCodenameOf(a),
      skillSelection: a.skillSelection || null,
      personaFile: a.personaFile, personaMode: a.personaMode, createdAt: a.createdAt,
    },
    // What the person can do with it right now, so the UI never has to guess.
    next: {
      hire: `/api/agents/${a.id}`,
      dashboard: '/dashboard?view=office',
      world: '/SHADDAI-WORLD-3D.html',
      wallet: a.walletKey ? `/api/agent-wallet/${a.walletKey}` : null,
      // PayBox surfacing: the Wallet view lists this agent's PayBox wallet
      // under its codename (balance read from the PayBox ledger; a forged
      // agent with no ledger entry shows 0, never an invented balance).
      paybox: `/api/paybox/agent-wallets?agents=${encodeURIComponent(payboxCodenameOf(a) || '')}`,
      walletView: '/dashboard?view=wallet',
      skills: '/dashboard?view=skills',
      sellSkill: '/marketplace-shop-v2.html',
      // Skill learning handoff (Israel, 2026-11-30): the Forge connects the
      // exact skills picked here; learning or buying more skills belongs to
      // the Atheneum (Academy/School: catalog, enroll, exams, receipts) or
      // the Bazaar (skills market). These are the live backend doors.
      learn: {
        atheneum: '/dashboard?view=skills',
        atheneumSkills: '/api/school/skills',
        atheneumProgress: '/api/school/progress',
        bazaar: '/dashboard?view=marketplace',
        skillsMarket: '/api/skills/market',
        note: 'Forge connected the exact skills picked. To learn more, use the Atheneum; to buy or sell skills, use the Bazaar.',
      },
      embedSnippet: '/api/agent-proof/embed-snippet',
      creations: '/agent-forge.html#mine',
      note: a.walletKey
        ? 'The spend wallet opens empty. Fund it before this agent can spend. Its PayBox wallet is listed in the Wallet view under its codename.'
        : 'This agent does not spend money, so it has no spend wallet. Its PayBox wallet is still listed in the Wallet view under its codename.',
    },
  });
});

router.delete('/:id', requireSignedIn, (req, res) => {
  const id = String(req.params.id || '');
  const r = forge.removeAgent(id, ownerOf(req));
  if (!r.ok) return res.status(404).json(r);
  res.json({ ok: true, operativesRemoved: unlinkOperative(ownerOf(req), id) });
});

function importContext(b) {
  const grok = require('../grok-connect');
  let engineTools = null;
  try { const eng = require('../agent-engine'); engineTools = eng && eng.TOOLS ? new Set(Object.keys(eng.TOOLS)) : null; } catch (_) {}
  const askedRaw = Array.isArray(b.tools) ? b.tools.slice(0, 24) : null;
  const toolsDefaulted = askedRaw === null;
  const preview = importPreview.buildImportPreview({
    source: b.source, name: b.name, persona: b.persona || b.instructions,
    tools: toolsDefaulted ? (grok.DEFAULT_TOOLS || []) : askedRaw,
    safeTools: grok.SAFE_TOOLS || null, engineTools,
    keyProvided: !!b.apiKey, personaCap: grok.PERSONA_CAP, toolsDefaulted,
  });
  const tools = askedRaw ? askedRaw.filter((t) => typeof t === 'string') : undefined;
  return { grok, tools, preview };
}

function importGate(b, res) {
  if (importPreview.containsKeyLooking(b.name) || importPreview.containsKeyLooking(b.persona || b.instructions)) {
    res.status(400).json({ ok: false, error: 'That paste contains what looks like an API key. Keys do not transfer — reconnect BYOK in your own key vault, then paste only the bot instructions here.' });
    return null;
  }
  const resolved = importPreview.resolveImportSource(b.source);
  if (!resolved.ok) {
    res.status(400).json({ ok: false, error: 'unknown source: ' + String(b.source), valid_sources: resolved.valid_sources });
    return null;
  }
  const ctx = importContext(b);
  if (!ctx.preview.name) { res.status(400).json({ ok: false, error: 'name is required', preview: ctx.preview }); return null; }
  if (ctx.preview.personaOverCap) { res.status(400).json({ ok: false, error: 'persona exceeds the import limit — trim it and try again', preview: ctx.preview }); return null; }
  return ctx;
}

// Draft review first: what you bring / Shaddai adds / granted vs dropped
// tools / BYOK reconnect — plain words, and nothing is registered.
router.post('/import/preview', requireSignedIn, jsonBody('64kb'), (req, res) => {
  try {
    const ctx = importGate(req.body || {}, res);
    if (!ctx) return;
    res.json({ ok: true, preview: ctx.preview });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

// Bring an existing bot/agent in (Grok, Muse, Claude, OpenAI-style, MCP, or
// custom). It becomes a dashboard agent with a verified owner, usable in
// chat, the office, and the realm. Keys do not transfer through import;
// BYOK reconnects in the owner's per-user vault.
router.post('/import', requireSignedIn, jsonBody('64kb'), (req, res) => {
  try {
    const b = req.body || {};
    const ctx = importGate(b, res);
    if (!ctx) return;
    const { grok, tools, preview } = ctx;
    const source = preview.source;
    const { bot, tools: usable } = grok.buildAndRegisterBot({
      name: preview.name, persona: b.persona || b.instructions, tools, ownerId: ownerOf(req),
    });
    const operative = linkOperative({ owner: ownerOf(req), agentId: bot.id, name: bot.name, archetype: source + '-import', tools: usable, source });
    const receipt = importPreview.buildImportReceipt({ preview, bot, usableTools: usable, operative, keyIgnored: !!b.apiKey });
    res.json({
      ok: true, operative, preview, receipt,
      agent: { id: bot.id, name: bot.name, source, tools: usable, hasKey: false },
      dropped: receipt.droppedTools.map((d) => d.name),
      droppedReasons: receipt.droppedTools,
      gains: receipt.gains,
      next: {
        dashboard: '/dashboard?view=office',
        world: '/SHADDAI-WORLD-3D.html',
        workflows: '/dashboard?view=workflows',
        learn: {
          atheneum: '/dashboard?view=skills',
          atheneumSkills: '/api/school/skills',
          bazaar: '/dashboard?view=marketplace',
          skillsMarket: '/api/skills/market',
          note: 'Import connected exact safe tools. Learn more skills in the Atheneum; buy or sell skills in the Bazaar.',
        },
        prompts: '/dashboard?view=prompts',
        voiceLab: '/dashboard?view=voice',
        paybox: `/api/paybox/agent-wallets?agents=${encodeURIComponent(String(bot.name || '').toUpperCase())}`,
        walletView: '/dashboard?view=wallet',
        note: 'Cost is quoted before charge. PayBox approval stays in PayBox; import never grants trading, signing, custody, or money-moving power.',
      },
    });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

module.exports = router;
