// backend/aura-routes.js — AURA cost layer over HTTP, mounted at /api/aura.
// The dashboard's auraChat() calls /api/aura/chat before any paid provider; on a
// cache/compute HIT it returns instantly for $0. After a provider answers, the
// dashboard calls /api/aura/record so the next identical prompt is free.
// Backed by lib/aura.js (exact+fuzzy cache + safe local compute, zero deps).
const express = require('express');
const aura = require('./lib/aura');
const { softAuth } = require('./auth-guard');
const router = express.Router();
router.use(express.json({ limit: '512kb' }));
// PIKADON: /chat and /record used to scope AURA's cache entries by the raw,
// spoofable x-user-id header (auth-guard's own softAuth comments call that
// header untrustworthy in production) — letting any caller plant a poisoned
// cached answer under a victim's scope, or read back a victim's cached
// answers, just by sending their id. softAuth verifies the caller (Firebase/
// JWT bearer) and only falls back to the header off-prod; req.userId is the
// only trustworthy scope to key the cache by.
router.use(softAuth);
// Cache scope = the verified, signed-in user. Guests/anonymous get shared (deterministic) entries only.
function _scope(req) { return (req.userId && req.isAuthenticated && !req.isGuest) ? 'u:' + req.userId : null; }

// G1 SEV-5(b) (ii) — transplanted 2026-11-24: /chat and /task answered anon
// (200, cache scoped to the shared 'local' identity) and /record let anon
// plant entries under that shared scope. All three now require a verified
// session (anon 401); the dashboard calls them through the AUTH SHIM, which
// attaches the token when signed in, so signed-in flows keep working.
function _requireSignedIn(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local') return next();
  return res.status(401).json({ ok: false, error: 'sign in required' });
}

// Pull the last user message text out of an OpenAI-style messages array.
function lastUserPrompt(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m && m.role === 'user') return typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
  }
  return '';
}

// POST /api/aura/chat { messages, system?, prefer_free? }
// → { ok, cached:true, response, method, tokens_saved } on a hit, else { ok, cached:false }
router.post('/chat', _requireSignedIn, (req, res) => {
  try {
    const prompt = lastUserPrompt(req.body && req.body.messages);
    if (!prompt) return res.json({ ok: true, cached: false });
    const r = aura.route(prompt, { scope: _scope(req) });
    if (r.hit) {
      return res.json({ ok: true, cached: true, response: r.answer, method: r.method,
        tokens_saved: r.savedTokensEst, similarity: r.similarity });
    }
    return res.json({ ok: true, cached: false });
  } catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// POST /api/aura/record { prompt, answer } — store a provider answer for reuse.
// Adjacent fix (same file/class as /chat: anon could plant cache entries under
// the shared 'local' scope) — same signed-in gate.
router.post('/record', _requireSignedIn, (req, res) => {
  try {
    const { prompt, answer } = req.body || {};
    const sc = _scope(req);
    if (!sc) return res.status(401).json({ ok: false, error: 'sign in to save answers' });
    const ok = aura.recordAnswer(prompt, answer, { scope: sc });
    res.json({ ok });
  } catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// GET /api/aura/stats — savings summary for the Settings "Cost & AURA" panel.
// Includes the live tool-result cache (real API pulls avoided), if loaded.
router.get('/stats', (req, res) => {
  try {
    let toolCache = null;
    try { toolCache = require('./lib/tool-cache').getStats(); } catch (_) {}
    res.json({ ok: true, ...aura.stats(), toolCache });
  } catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// GET /api/aura/tools — live API-pull cache stats on their own (powers the monitor's cache panel).
router.get('/tools', (req, res) => {
  try { res.json(require('./lib/tool-cache').getStats()); }
  catch (e) { res.json({ enabled: false, error: String(e && e.message || e) }); }
});

// POST /api/aura/route { prompt } — raw cache/compute check (used by automation/sentiment).
router.post('/route', (req, res) => {
  try { res.json(aura.route((req.body && req.body.prompt) || '')); }
  catch (e) { res.json({ hit: false }); }
});

// GET /api/aura/bench — run the live self-test (COMPUTE/SAFETY/ROUTING) and report the success rate.
// Powers the "Verify" button on the AURA monitor — proves the deterministic layer is real, on demand.
router.get('/bench', (req, res) => {
  try { res.json(require('./lib/aura-selftest').selfTest()); }
  catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// GET /api/aura/health — the dashboard's AURA client pings this on load.
// POST /api/aura/warm { count } — TRAIN AURA: generate realistic prompts, answer each
// once via the shared pool, cache them so future users hit for free. Raises hit-rate.
// OWNER-ONLY (requireAdmin): training is for us, not a public button. AURA also
// self-warms in the background (see aura-warmer.startAutoWarm).
router.post('/warm', require('./auth-guard').requireAdmin, async (req, res) => {
  try {
    const n = (req.body && req.body.count) || 10;
    const out = await require('./aura-warmer').warm(n);
    res.json({ ok: true, ...out });
  } catch (e) { res.status(500).json({ ok: false, error: String(e && e.message || e) }); }
});

router.get('/health', (req, res) => res.json({ ok: true, status: 'online', layer: 'aura', source: 'lib/aura' }));

// POST /api/aura/task { task, agent?, context?, prefer_free? }
//   Try the free path (cache/compute) on the task text. HIT → cached answer for $0;
//   MISS → { ok:true, cached:false } so the dashboard runs its own LLM chain, then records.
router.post('/task', _requireSignedIn, (req, res) => {
  try {
    const prompt = (req.body && (req.body.task || req.body.prompt)) || '';
    if (!prompt) return res.json({ ok: true, cached: false });
    const r = aura.route(prompt);
    if (r.hit) return res.json({ ok: true, cached: true, response: r.answer, method: r.method, tokens_saved: r.savedTokensEst, similarity: r.similarity });
    return res.json({ ok: true, cached: false });
  } catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// GET /api/aura/skills — list the loaded (validated) declarative skills (A5.1).
// Returns names + action types only; invalid/duplicate skills were already skipped at load.
router.get('/skills', (req, res) => {
  try {
    const skills = (aura.loadSkills ? aura.loadSkills() : []).map(s => ({ name: s.name, type: s.action && s.action.type }));
    res.json({ ok: true, count: skills.length, skills });
  } catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// GET /api/aura/audit?limit=50 — tail the JSONL audit log (A5.3). Owner diagnostics.
router.get('/audit', require('./auth-guard').requireAdmin, (req, res) => {
  try {
    const fs = require('fs'); const path = require('path');
    const dir = aura.DATA_DIR || path.join(__dirname, 'data');
    const file = path.join(dir, 'aura-audit.jsonl');
    let lines = [];
    try {
      const raw = fs.readFileSync(file, 'utf8');
      lines = raw.split('\n').filter(Boolean);
    } catch (_) { /* no log yet */ }
    const limit = Math.min(500, Math.max(1, parseInt((req.query && req.query.limit) || '50', 10) || 50));
    const tail = lines.slice(-limit).map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean);
    res.json({ ok: true, total: lines.length, returned: tail.length, entries: tail });
  } catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// GET /api/aura/policy — show the active (env-derived) policy gates (A5.2). Introspection only.
router.get('/policy', (req, res) => {
  try { res.json({ ok: true, policy: aura.policy || {} }); }
  catch (e) { res.json({ ok: false, error: String(e && e.message || e) }); }
});

// POST /api/aura/tools/:name — local tools not available in this lightweight layer.
router.post('/tools/:name', (req, res) => res.json({ ok: false, error: 'tool not available in AURA layer' }));

module.exports = router;
