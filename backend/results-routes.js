// results-routes.js — persistent "Results Inbox" for SHADDAI.
//   Workflow / agent-chain runs POST their final result here so it survives reloads.
//   Data stored as backend/data/results.json (atomic write; newest ~500 per owner).
//   SECURITY (G1(iii), 2026-11-26): every route binds to the verified
//   session via lib/results-owner-binding. Anonymous/guest callers get
//   401 before any store work; reads/deletes are owner-only; legacy
//   ownerless records fail closed (never listed or deleted here).
//   POST   /api/results        {workflowId,title,agents,input,output,steps} -> {ok,id}
//   GET    /api/results[?limit] -> {ok, results:[...]}  (own results, newest first)
//   DELETE /api/results/:id     -> {ok, removed}       (own result only)
const express = require('express');
const fs = require('fs');
const path = require('path');
const {
  resolveResultsActor,
  planResultsCreate,
  visibleResults,
  applyOwnerCap,
  planResultsDelete,
} = require('./lib/results-owner-binding');
const router = express.Router();
const json = express.json({ limit: '2mb' });

const DATA_DIR = path.join(__dirname, 'data');
const STORE = path.join(DATA_DIR, 'results.json');
const CAP = 500;

// ── tiny local atomic JSON helpers (replicated, no cross-file imports) ──
function loadJSON() {
  try {
    var raw = fs.readFileSync(STORE, 'utf8');
    var d = JSON.parse(raw);
    return Array.isArray(d) ? d : (Array.isArray(d && d.results) ? d.results : []);
  } catch (e) { return []; }
}

function saveJSON(arr) {
  try {
    if (!fs.existsSync(DATA_DIR)) { try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {} }
    var tmp = STORE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(arr, null, 2));
    fs.renameSync(tmp, STORE);
    return true;
  } catch (e) { try { console.warn('[results] save failed', e && e.message); } catch (_) {} return false; }
}

function str(v, max) {
  var s = (v == null) ? '' : String(v);
  if (max && s.length > max) s = s.slice(0, max);
  return s;
}

// ── POST /api/results — append a saved result for the verified owner ──
router.post('/api/results', json, function (req, res) {
  try {
    var actor = resolveResultsActor(req);
    if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
    var b = req.body || {};
    var rec = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: Date.now(),
      workflowId: str(b.workflowId, 120),
      title: str(b.title, 300) || 'Untitled workflow',
      agents: Array.isArray(b.agents)
        ? b.agents.map(function (a) { return str(a, 40); }).slice(0, 20)
        : str(b.agents, 200),
      input: str(b.input, 20000),
      output: str(b.output, 200000),
      steps: Array.isArray(b.steps)
        ? b.steps.slice(0, 50).map(function (s) {
            s = s || {};
            return { agent: str(s.agent, 40), prompt: str(s.prompt, 20000), output: str(s.output, 200000) };
          })
        : []
    };
    var planned = planResultsCreate(actor, b, rec);
    if (!planned.ok) return res.status(planned.status).json({ ok: false, error: planned.message });
    var arr = loadJSON();
    arr.unshift(planned.record);
    arr = applyOwnerCap(actor, arr, CAP);
    if (!saveJSON(arr)) return res.status(500).json({ ok: false, error: 'save_failed' });
    res.json({ ok: true, id: planned.record.id });
  } catch (e) {
    try { console.warn('[results] POST failed', e && e.message); } catch (_) {}
    res.status(500).json({ ok: false, error: 'save_failed' });
  }
});

// ── GET /api/results — own results, newest first, optional ?limit ──
router.get('/api/results', function (req, res) {
  try {
    var actor = resolveResultsActor(req);
    if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
    var results = visibleResults(actor, loadJSON(), req.query.limit);
    res.json({ ok: true, count: results.length, results: results });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'load_failed' });
  }
});

// ── DELETE /api/results/:id — own result only; foreign/missing/legacy 404 ──
router.delete('/api/results/:id', function (req, res) {
  try {
    var actor = resolveResultsActor(req);
    if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
    var planned = planResultsDelete(actor, loadJSON(), req.params.id);
    if (!planned.ok) {
      return res.status(planned.status).json({ ok: false, error: planned.message, removed: 0 });
    }
    if (!saveJSON(planned.records)) return res.status(500).json({ ok: false, error: 'delete_failed' });
    res.json({ ok: true, removed: planned.removed });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'delete_failed' });
  }
});

module.exports = router;
