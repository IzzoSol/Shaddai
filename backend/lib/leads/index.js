'use strict';
// Lead Desk buyer-intent sweep. Draft-first: this router only reads public
// posts and returns scored leads. It never posts, replies, DMs or emails.
const express = require('express');
const { buildQueries, scoreLead } = require('./score');
const { dedupeLeads, suppressHash } = require('./dedupe');

const ADAPTERS = [
  require('./sources/hn'),
  require('./sources/stackexchange'),
  require('./sources/mastodon'),
  require('./sources/websearch-reddit'),
  require('./sources/reddit-oauth'),
  require('./sources/bluesky'),
  require('./sources/manual'),
];
const SOURCE_NOTES = {
  hn: 'Hacker News public search',
  stackexchange: 'Stack Exchange public search',
  mastodon: 'Mastodon public search (opt-out)',
  'websearch-reddit': 'Reddit via search-engine discovery, link + snippet only',
  'reddit-oauth': 'off unless approved Reddit credentials are set in env',
  bluesky: 'off: public search returned 403 from our box',
  manual: 'posts you paste in yourself',
};
let activeSweeps = 0;

function rateLimiter() {
  try {
    const rateLimit = require('express-rate-limit');
    return rateLimit({ windowMs: 60 * 60 * 1000, max: 3, standardHeaders: true, legacyHeaders: false });
  } catch {
    const hits = new Map();
    return (req, res, next) => {
      const key = req.ip || 'local'; const now = Date.now();
      const recent = (hits.get(key) || []).filter((t) => now - t < 3600e3);
      if (recent.length >= 3) return res.status(429).json({ ok: false, error: 'rate limit: 3 sweeps per hour' });
      recent.push(now); hits.set(key, recent); return next();
    };
  }
}

function sourceStatus() {
  return ADAPTERS.map((a) => ({ name: a.name, enabled: a.enabled(), note: SOURCE_NOTES[a.name] || '' }));
}

async function runSweep(body, deps) {
  const brief = (body && body.brief) || {};
  const sinceDays = Math.max(1, Math.min(30, Number(body.sinceDays) || 30));
  const limit = Math.max(1, Math.min(50, Number(body.limit) || 25));
  let queries = Array.isArray(body.queries) && body.queries.length
    ? body.queries.map((q) => String(q).slice(0, 160)).filter(Boolean).slice(0, 12)
    : buildQueries(brief);
  const wanted = Array.isArray(body.sources) && body.sources.length ? body.sources : null;
  const adapters = ADAPTERS.filter((a) => a.enabled() && (!wanted || wanted.includes(a.name)));
  // Hard cap: 12 outbound requests per sweep.
  const perSource = Math.max(1, Math.floor(12 / Math.max(1, adapters.length)));
  queries = queries.slice(0, perSource);
  const suppress = new Set(Array.isArray(body.suppressHashes) ? body.suppressHashes : []);
  const sourcesTried = []; const raw = [];
  for (const adapter of adapters) {
    try {
      const hits = await adapter.search({
        queries, sinceDays, limit, manual: body.manual || [],
        signal: AbortSignal.timeout(20000), ...(deps || {}),
      });
      const valid = (hits || []).filter((h) => h && h.url && h.quote);
      raw.push(...valid);
      sourcesTried.push({ name: adapter.name, ok: true, count: valid.length });
    } catch (e) {
      sourcesTried.push({ name: adapter.name, ok: false, count: 0, error: String((e && e.message) || e).slice(0, 160) });
    }
  }
  const { kept, duplicates } = dedupeLeads(raw);
  const leads = []; const dropped = []; let suppressed = 0;
  for (const lead of kept) {
    if (suppress.has(suppressHash(lead.source, lead.author))) { suppressed += 1; continue; }
    const scored = { ...lead, ...scoreLead(lead, brief) };
    if (scored.hardDrop || scored.score < 35) dropped.push(scored);
    else leads.push(scored);
  }
  leads.sort((a, b) => b.score - a.score);
  return {
    ok: true,
    runId: 'run-' + Date.now().toString(36),
    queries, leads: leads.slice(0, limit), dropped,
    skipped: { weak: dropped.length, duplicate: duplicates, suppressed },
    sourcesTried,
  };
}

const router = express.Router();
router.get('/sources', (req, res) => res.json({ ok: true, sources: sourceStatus() }));
router.post('/sweep', rateLimiter(), async (req, res) => {
  if (activeSweeps >= 2) return res.status(429).json({ ok: false, error: 'two sweeps already running' });
  activeSweeps += 1;
  try { return res.json(await runSweep(req.body || {})); }
  catch (e) { return res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
  finally { activeSweeps -= 1; }
});
router.post('/communities', async (req, res) => {
  const topic = String((req.body && req.body.topic) || '').slice(0, 120);
  if (!topic) return res.status(400).json({ ok: false, error: 'topic required' });
  try {
    const hits = await require('./sources/websearch-reddit').search({ queries: [topic], limit: 10 });
    const counts = {};
    for (const h of hits) {
      const m = /reddit\.com\/r\/([^/]+)/i.exec(h.url);
      if (m) counts['r/' + m[1]] = (counts['r/' + m[1]] || 0) + 1;
    }
    const communities = Object.entries(counts).map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
    return res.json({ ok: true, topic, communities, hits: hits.length });
  } catch (e) { return res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

module.exports = { router, runSweep, sourceStatus, ADAPTERS };
