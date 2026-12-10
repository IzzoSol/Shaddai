'use strict';
// Lead Desk slice 2 — buyer-intent sweep engine.
// Draft-first: this router only reads public posts and returns leads.
// It never posts, replies, DMs, emails, or texts anyone.
const crypto = require('crypto');
const { buildQueries, scoreLead, clipQuote } = require('./score');
const { dedupeLeads, sha1 } = require('./dedupe');

const ADAPTERS = {
  hn: require('./sources/hn'),
  stackexchange: require('./sources/stackexchange'),
  mastodon: require('./sources/mastodon'),
  'websearch-reddit': require('./sources/websearch-reddit'),
  'reddit-oauth': require('./sources/reddit-oauth'),
  bluesky: require('./sources/bluesky'),
  manual: require('./sources/manual'),
};
const DEFAULT_SOURCES = ['hn', 'stackexchange', 'mastodon', 'websearch-reddit'];
let activeSweeps = 0;
const MAX_CONCURRENT = 2;
const MAX_OUTBOUND = 12;

function sourceStatus(env) {
  const reddit = ADAPTERS['reddit-oauth'].enabled(env);
  return [
    { name: 'hn', enabled: true, note: 'Hacker News public search' },
    { name: 'stackexchange', enabled: true, note: 'Stack Exchange public API' },
    { name: 'mastodon', enabled: true, note: 'Mastodon public search (degrades silently if an instance needs a token)' },
    { name: 'websearch-reddit', enabled: true, note: 'Reddit via search-engine discovery: link + snippet, date unknown unless the source gives one' },
    { name: 'reddit-oauth', enabled: reddit, note: reddit ? 'Reddit OAuth read-only (credentials supplied in env)' : 'Off: needs Reddit credentials in env' },
    { name: 'bluesky', enabled: false, note: 'Off: public search returned 403 from our box; verify before enabling' },
    { name: 'manual', enabled: true, note: 'Paste a post URL + quote yourself' },
  ];
}

async function runSweep(input, deps) {
  const d = deps || {};
  const adapters = d.adapters || ADAPTERS;
  const body = input || {};
  const brief = body.brief || {};
  const queries = (Array.isArray(body.queries) && body.queries.length
    ? body.queries.map((q) => String(q).slice(0, 200)).slice(0, 12)
    : buildQueries(brief));
  const sinceDays = Math.max(1, Math.min(Number(body.sinceDays) || 14, 30));
  const limit = Math.max(1, Math.min(Number(body.limit) || 25, 50));
  const wanted = (Array.isArray(body.sources) && body.sources.length ? body.sources : DEFAULT_SOURCES)
    .filter((n) => adapters[n]);
  // Hard cap outbound requests: each adapter gets a query slice.
  const perAdapter = Math.max(1, Math.floor(MAX_OUTBOUND / Math.max(1, wanted.length)));
  const suppress = new Set(Array.isArray(body.suppressHashes) ? body.suppressHashes : []);
  const retrievedAt = new Date().toISOString();
  const sourcesTried = [];
  let raw = [];
  for (const name of wanted) {
    try {
      const hits = await adapters[name].search({
        queries: queries.slice(0, perAdapter), sinceDays, limit,
        manualLeads: body.manualLeads, fetchImpl: d.fetchImpl, webSearchImpl: d.webSearchImpl,
      });
      const clean = (hits || []).filter((h) => h && h.url && h.quote);
      sourcesTried.push({ name, ok: true, count: clean.length });
      raw = raw.concat(clean);
    } catch (e) {
      sourcesTried.push({ name, ok: false, count: 0, error: String((e && e.message) || e).slice(0, 200) });
    }
  }
  const { leads: deduped, duplicate } = dedupeLeads(raw);
  const leads = []; const dropped = []; let weak = 0; let suppressed = 0;
  for (const lead of deduped) {
    if (suppress.has(sha1(lead.source + ':' + String(lead.author || '').toLowerCase()))) { suppressed++; continue; }
    const scored = scoreLead(lead, brief);
    const out = {
      id: lead.id, source: lead.source, url: lead.url, author: lead.author || '',
      title: lead.title || '', quote: clipQuote(lead.quote),
      postedAt: lead.postedAt || null, retrievedAt,
      score: scored.score, intent: scored.intent, reasons: scored.reasons,
      problemTag: scored.problemTag,
      community: (lead.raw && lead.raw.community) || null,
    };
    if (scored.hardDrop || scored.score < 35) { weak++; dropped.push(out); } else leads.push(out);
  }
  leads.sort((a, b) => b.score - a.score);
  return {
    runId: 'run-' + crypto.randomBytes(6).toString('hex'),
    queries, leads: leads.slice(0, limit), dropped,
    skipped: { weak, duplicate, suppressed }, sourcesTried,
  };
}

function communitiesFrom(leads) {
  const counts = new Map();
  for (const l of leads || []) {
    const key = l.community || l.source;
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}

function makeRouter(deps) {
  const express = (deps && deps.express) || require('express');
  const router = express.Router();
  let limiter = null;
  try {
    const rateLimit = require('express-rate-limit');
    limiter = rateLimit({ windowMs: 3600000, max: 3, standardHeaders: true, legacyHeaders: false,
      message: { ok: false, error: 'sweep rate limit: 3 per hour' } });
  } catch { limiter = null; }
  const guard = limiter || ((req, res, next) => next());

  router.get('/sources', (req, res) => res.json({ ok: true, sources: sourceStatus() }));
  router.post('/sweep', guard, async (req, res) => {
    if (activeSweeps >= MAX_CONCURRENT) return res.status(429).json({ ok: false, error: 'too many sweeps running' });
    activeSweeps++;
    try {
      const result = await runSweep(req.body || {}, deps);
      res.json({ ok: true, ...result });
    } catch (e) {
      res.status(500).json({ ok: false, error: String((e && e.message) || e) });
    } finally { activeSweeps--; }
  });
  router.post('/communities', guard, async (req, res) => {
    try {
      const result = await runSweep({ ...(req.body || {}), brief: { sell: (req.body || {}).topic || '' } }, deps);
      res.json({ ok: true, communities: communitiesFrom(result.leads.concat(result.dropped)), sourcesTried: result.sourcesTried });
    } catch (e) {
      res.status(500).json({ ok: false, error: String((e && e.message) || e) });
    }
  });
  return router;
}

let router;
try { router = makeRouter(); } catch { router = null; }
module.exports = { router, makeRouter, runSweep, sourceStatus, communitiesFrom, ADAPTERS };
