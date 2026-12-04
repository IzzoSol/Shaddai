'use strict';
/**
 * /api/worlds — create, publish, discover and join user-made 3D worlds.
 *
 * Security model (user-generated content):
 *   - A world is validated DATA (lib/worlds/spec.js), never code. The fixed
 *     player renders it inside a sandboxed iframe (sandbox="allow-scripts", no
 *     allow-same-origin → opaque origin, no cookies/storage/DOM of the app) and
 *     the player page carries its own strict CSP (see staticGuards). A separate
 *     origin is supported with WORLDS_PLAYER_ORIGIN.
 *   - Every write needs a real (non-guest) account; edit/publish/delete are
 *     owner-only (non-owners get 404, so drafts cannot be probed); admins can
 *     remove. Per-user rate limits + size limits on every body and upload.
 *   - Report button + moderation queue; N distinct open reports auto-hide a
 *     world until an admin reviews it.
 *   - Paid joins: see lib/worlds/joins.js (server-side price, reserve→settle,
 *     idempotency, receipts, refunds, caps, kill switch). Payouts are disabled.
 *   - No secrets in the client: BYOK keys are used for one request and dropped.
 */
const express = require('express');
const { softAuth, requireRealUser, requireAdminUser, isAdminUser } = require('../auth-guard');
const spec = require('../lib/worlds/spec');
const { WorldsStore } = require('../lib/worlds/store');
const { Presence } = require('../lib/worlds/presence');
const { WorldJoins, JoinError, entryToMicros, config: joinConfig } = require('../lib/worlds/joins');
const creditConfig = require('../lib/credits/config');
const { LedgerError } = require('../lib/credits/credit-ledger');
const byok = require('../lib/security/byok');
const { callWithKey, ENDPOINTS } = require('../lib/worlds/byok-call');

const REPORT_REASONS = ['spam', 'sexual', 'hate', 'violence', 'scam', 'copyright', 'other'];
const intEnv = (v, d) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : d; };

/* tiny per-user sliding-window limiter (the shared rateLimit() is per IP) */
function userLimiter(name, windowMs, max) {
  const hits = new Map();
  return (req, res, next) => {
    const k = name + ':' + (req.userId || req.ip);
    const t = Date.now(), cut = t - windowMs;
    let a = hits.get(k);
    if (!a) { a = []; hits.set(k, a); }
    while (a.length && a[0] <= cut) a.shift();
    if (a.length >= max) return res.status(429).json({ ok: false, error: 'too many requests — slow down', code: 'RATE_LIMITED' });
    a.push(t);
    if (hits.size > 5000) for (const [kk, v] of hits) { while (v.length && v[0] <= cut) v.shift(); if (!v.length) hits.delete(kk); }
    next();
  };
}

/** Headers for the sandboxed player page + CORS for the files it loads. Mount BEFORE express.static. */
function staticGuards(env = process.env) {
  const playerOrigin = env.WORLDS_PLAYER_ORIGIN || '';
  return (req, res, next) => {
    const p = req.path || '';
    const url = req.originalUrl || '';
    if (/^\/worlds\/player(\.html)?$/.test(url.split('?')[0])) {
      // The sandbox directive also applies if someone opens this URL directly.
      res.setHeader('Content-Security-Policy', [
        "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'unsafe-inline'", "img-src data: blob:",
        "media-src blob: data:", "connect-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'" + (env.WORLDS_PARENT_ORIGINS ? ' ' + env.WORLDS_PARENT_ORIGINS : ''),
        'sandbox allow-scripts',
      ].join('; '));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cache-Control', 'no-cache');
    }
    // The sandboxed (opaque-origin) player must fetch its script/modules with CORS.
    if (/^\/worlds\/player\.js/.test(url) || /^\/vendor\/three\//.test(url) || /^\/worlds\/player\//.test(url)) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    void p; void playerOrigin;
    next();
  };
}

function createWorldsRouter(opts = {}) {
  const env = opts.env || process.env;
  const store = opts.store || new WorldsStore({ db: opts.db });
  const getLedger = () => opts.ledger || require('../lib/credits/credit-ledger').getDefault();
  const presence = opts.presence || new Presence();
  let _joins = null;
  const joins = () => _joins || (_joins = new WorldJoins({ store, ledger: getLedger(), earnings: opts.earnings, presence, env, hooks: opts.hooks }));
  const llm = opts.llm || {
    hosted: async (messages) => {
      const r = await require('../llm-client').callLLM(messages, { maxTokens: 1400, temperature: 0.8, json: true, agentName: 'WORLD_BUILDER' });
      return { content: r.content, provider: r.provider, model: r.model, inputTokens: r.tokens && r.tokens.input, outputTokens: r.tokens && r.tokens.output };
    },
    byok: (provider, key, messages) => callWithKey(provider, key, messages, { maxTokens: 1400 }),
  };
  const meter = opts.meter || require('../lib/credits/llm-meter').createLlmMeter({
    ledger: opts.ledger, route: 'world_generate', demo: opts.demo !== undefined ? opts.demo : undefined,
    detectByok: (req) => !!req._byokProvider,
  });
  const lim = {
    maxDrafts: intEnv(env.WORLDS_MAX_DRAFTS_PER_USER, 30),
    maxPublished: intEnv(env.WORLDS_MAX_PUBLISHED_PER_USER, 10),
    autoHideAt: Math.max(1, intEnv(env.WORLDS_REPORT_AUTOHIDE, 3)),
    thumbMaxBytes: 150 * 1024,
  };

  const router = express.Router();
  router.use(softAuth);
  // NOTE: auth-guard's rateLimit() shares ONE per-IP bucket across every router; use our own limiter so we neither starve nor inflate it.
  router.use(userLimiter('all', 60000, 300));
  router.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  const json = express.json({ limit: '40kb' });
  const jsonBig = express.json({ limit: '260kb' });

  const lWrite = userLimiter('w', 60000, 30);
  const lGen = userLimiter('gen', 3600000, intEnv(env.WORLDS_GENERATE_PER_HOUR, 12));
  const lReport = userLimiter('rep', 3600000, 10);
  const lLike = userLimiter('like', 60000, 60);
  const lJoin = userLimiter('join', 60000, 20);
  const lBeat = userLimiter('beat', 60000, 12);
  const lPublish = userLimiter('pub', 3600000, 20);

  const fail = (res, e) => {
    if (e instanceof JoinError) return res.status(e.status).json({ ok: false, error: e.message, code: e.code, ...e.extra });
    if (e instanceof spec.SpecError) return res.status(400).json({ ok: false, error: e.message, code: 'BAD_SPEC' });
    if (e instanceof LedgerError) return res.status(e.status || 400).json({ ok: false, error: e.message, code: e.code });
    if (e && e.status && e.status < 500) return res.status(e.status).json({ ok: false, error: e.message });
    console.error('[worlds] error:', e && e.message);
    return res.status(503).json({ ok: false, error: 'worlds service unavailable' });
  };
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => fail(res, e));
  const isAdmin = (req) => isAdminUser(req).catch(() => false);

  const centsOf = (m) => creditConfig.formatSparks(m);
  async function view(w, uid, extra = {}) {
    const handle = (await store.handlesFor([w.ownerId]))[w.ownerId];
    return {
      id: w.id, title: w.title, tagline: w.tagline, template: w.template, status: w.status,
      creator: { handle: '@' + handle },
      likes: w.likes, joins: w.joins, live: presence.count(w.id), maxPlayers: w.maxPlayers,
      entry: { free: w.entryMicros === 0, micros: w.entryMicros, sparks: centsOf(w.entryMicros), usd: creditConfig.usdForMicros(w.entryMicros) },
      thumbUrl: '/api/worlds/' + w.id + '/thumb', playUrl: '/worlds/play.html?id=' + w.id, shareUrl: '/worlds/play.html?id=' + w.id,
      publishedAt: w.publishedAt, createdAt: w.createdAt, updatedAt: w.updatedAt, source: w.source,
      mine: !!uid && uid === w.ownerId, ...extra,
    };
  }
  const idOf = (req) => String(req.params.id || '');
  async function ownedOr404(req, res) {
    const w = await store.get(idOf(req));
    if (!w || w.ownerId !== req.userId || w.status === 'removed') { res.status(404).json({ ok: false, error: 'world not found' }); return null; }
    return w;
  }

  /* ── config ──────────────────────────────────────────────────────────── */
  router.get('/config', wrap(async (req, res) => {
    const jc = joinConfig(env), g = creditConfig.guards(env);
    res.json({
      ok: true, unit: 'Spark', usdPerSpark: creditConfig.USD_PER_SPARK,
      templates: spec.TEMPLATE_IDS.map((id) => ({ id, label: spec.TEMPLATES[id].label, blurb: spec.TEMPLATES[id].blurb, sky: spec.TEMPLATES[id].sky, ground: spec.TEMPLATES[id].ground })),
      limits: { promptMax: spec.LIMITS.maxPrompt, titleMax: spec.LIMITS.maxTitle, minEntrySparks: centsOf(jc.minEntryMicros), maxEntrySparks: centsOf(jc.maxEntryMicros), joinDailyCapSparks: centsOf(jc.userDailyCapMicros), platformFeePct: jc.platformFeeBps / 100, maxPlayersMax: 200 },
      byokProviders: Object.keys(ENDPOINTS), hostedKillSwitch: g.killSwitch,
      playerOrigin: env.WORLDS_PLAYER_ORIGIN || null,
      payouts: { enabled: false },
    });
  }));

  /* ── handle ──────────────────────────────────────────────────────────── */
  router.get('/handle', requireRealUser, wrap(async (req, res) => res.json({ ok: true, handle: '@' + await store.handleFor(req.userId) })));
  router.put('/handle', json, requireRealUser, lWrite, wrap(async (req, res) => {
    const h = String((req.body && req.body.handle) || '').replace(/^@/, '');
    res.json({ ok: true, handle: '@' + await store.setHandle(req.userId, h) });
  }));

  /* ── feed ────────────────────────────────────────────────────────────── */
  router.get('/feed', wrap(async (req, res) => {
    const sort = ['new', 'trending', 'top'].includes(req.query.sort) ? req.query.sort : 'new';
    const entry = ['all', 'free', 'paid'].includes(req.query.entry) ? req.query.entry : 'all';
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 60);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 24, 1), 48);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    let list = await store.published(300);
    if (entry === 'free') list = list.filter((w) => w.entryMicros === 0);
    if (entry === 'paid') list = list.filter((w) => w.entryMicros > 0);
    if (q) list = list.filter((w) => (w.title + ' ' + w.tagline).toLowerCase().includes(q));
    if (sort === 'trending') {
      const since = new Date(Date.now() - 7 * 86400000).toISOString();
      const [rl, rj] = await Promise.all([store.recentLikes(since), store.recentJoins(since)]);
      const t = Date.now();
      const score = (w) => ((rl[w.id] || 0) * 3 + (rj[w.id] || 0) * 2 + presence.count(w.id) * 5 + 1) / Math.pow((t - Date.parse(w.publishedAt || w.createdAt)) / 3600000 + 2, 1.2);
      list.sort((a, b) => score(b) - score(a));
    } else if (sort === 'top') list.sort((a, b) => (b.likes - a.likes) || (b.joins - a.joins));
    const total = list.length;
    const page = list.slice(offset, offset + limit);
    const uid = req.userId && req.isAuthenticated ? req.userId : null;
    const [liked, member] = await Promise.all([store.likedSet(uid, page.map((w) => w.id)), store.memberSet(uid, page.map((w) => w.id))]);
    const items = [];
    for (const w of page) items.push(await view(w, uid, { liked: liked.has(w.id), joined: member.has(w.id) || (!!uid && uid === w.ownerId) }));
    res.json({ ok: true, sort, entry, total, offset, items, liveNote: 'Live = players currently in the world (counted from heartbeats on this server).' });
  }));

  router.get('/mine', requireRealUser, wrap(async (req, res) => {
    const list = await store.mine(req.userId);
    const items = [];
    for (const w of list) items.push(await view(w, req.userId, { hasThumb: w.hasThumb }));
    res.json({ ok: true, items, handle: '@' + await store.handleFor(req.userId) });
  }));

  /* ── generate (quote → run → draft) ──────────────────────────────────── */
  function prep(req, res, next) {
    const b = req.body || {};
    const prompt = spec.text(b.prompt, spec.LIMITS.maxPrompt);
    if (prompt.length < 3) return res.status(400).json({ ok: false, error: 'describe your world in a few words first' });
    const mode = ['quick', 'byok', 'credits'].includes(b.mode) ? b.mode : 'quick';
    const template = typeof b.template === 'string' && spec.TEMPLATES[b.template] ? b.template : '';
    req.worldReq = { prompt, mode, template };
    // the meter prices these messages; client-sent messages are replaced
    req.body = { prompt, mode, template, byokKey: b.byokKey, maxSparks: b.maxSparks, agent: 'world-builder', messages: spec.buildMessages(prompt, template), options: { maxTokens: 1400 } };
    next();
  }
  async function resolveByok(req, res, next) {
    try {
      if (req.worldReq.mode !== 'byok') { delete req.body.byokKey; return next(); }
      const prov = await byok.verifyKey(req.body.byokKey);
      if (!prov || !ENDPOINTS[prov]) return res.status(400).json({ ok: false, error: 'that API key was not recognised. Use an OpenRouter, OpenAI, Anthropic, Groq, xAI or Gemini key.', code: 'BAD_BYOK' });
      req._byokProvider = prov;
      next();
    } catch (e) { fail(res, e); }
  }

  router.post('/generate/quote', json, lWrite, prep, wrap(async (req, res) => {
    const { mode } = req.worldReq;
    const g = creditConfig.guards(env);
    if (mode === 'quick') return res.json({ ok: true, mode, modelCostSparks: '0.00', maxChargeSparks: '0.00', note: 'Quick build uses templates, no model. Free.' });
    if (mode === 'byok') {
      const fee = creditConfig.microsForUsd(g.byokPlatformUsd);
      return res.json({ ok: true, mode, modelCostSparks: '0.00', maxChargeSparks: centsOf(fee), note: 'Your own provider bills you for the model. Shaddai charges ' + (fee ? centsOf(fee) + ' Spark' : 'nothing') + '.' });
    }
    const q = require('../lib/credits/llm-meter').quote(req);
    res.json({ ok: true, mode, estimateSparks: centsOf(q.estimateMicros), maxChargeSparks: centsOf(q.holdMicros), estimateMicros: q.estimateMicros, maxChargeMicros: q.holdMicros, usdPerSpark: creditConfig.USD_PER_SPARK,
      note: 'Upper bound. You pay real token usage, never more than the max, and nothing if the run fails. Set maxSparks to cap it.' });
  }));

  router.post('/generate', json, requireRealUser, lGen, prep, wrap(async (req, res, next) => {
    // draft cap checked BEFORE any model run or hold
    if (await store.countByOwner(req.userId, ['draft', 'published', 'pending_review']) >= lim.maxDrafts + lim.maxPublished) {
      return res.status(429).json({ ok: false, error: 'You have reached the world limit. Delete a draft first.', code: 'WORLD_LIMIT' });
    }
    next();
  }), resolveByok, (req, res, next) => (req.worldReq.mode === 'quick' ? next() : meter(req, res, next)), wrap(async (req, res) => {
    const { prompt, mode, template } = req.worldReq;
    let s, usage = null;
    if (mode === 'quick') {
      s = spec.quickBuild(prompt, template);
    } else {
      let out;
      try {
        out = mode === 'byok' ? await llm.byok(req._byokProvider, req.body.byokKey, req.body.messages) : await llm.hosted(req.body.messages);
      } catch (e) {
        return res.status(502).json({ ok: false, error: mode === 'byok' ? 'Your provider rejected the request. Check the key and credit with them. Nothing was charged by Shaddai.' : 'The model could not build a world just now. You were not charged.', code: 'MODEL_FAILED' });
      }
      usage = { provider: out.provider, model: out.model, inputTokens: Number(out.inputTokens) || 0, outputTokens: Number(out.outputTokens) || 0 };
      try { s = spec.fromModelOutput(out.content, prompt, template); } catch (e) {
        return res.status(422).json({ ok: false, error: 'The model did not return a usable world. You were not charged.', code: 'BAD_MODEL_OUTPUT' });
      }
      if (usage.inputTokens + usage.outputTokens > 0) res.locals.llmUsage = usage;
    }
    const w = await store.create({ ownerId: req.userId, spec: s, source: mode });
    await store.handleFor(req.userId);
    const billing = req.llmBilling || { mode };
    res.status(201).json({ ok: true, world: await view(w, req.userId), spec: w.spec,
      billing: { mode: billing.mode || mode, heldSparks: billing.holdMicros ? centsOf(billing.holdMicros) : '0.00', modelCostSparks: mode === 'byok' || mode === 'quick' ? '0.00' : undefined, note: mode === 'credits' ? 'Charged at real usage, never above the hold.' : undefined } });
  }));

  /* ── drafts (manual create / edit / publish / delete) ───────────────── */
  router.post('/', json, requireRealUser, lWrite, wrap(async (req, res) => {
    const b = req.body || {};
    if (await store.countByOwner(req.userId, ['draft']) >= lim.maxDrafts) return res.status(429).json({ ok: false, error: 'draft limit reached', code: 'WORLD_LIMIT' });
    const s = b.spec ? spec.sanitizeSpec(b.spec) : spec.quickBuild(String(b.prompt || ''), b.template);
    const w = await store.create({ ownerId: req.userId, spec: s, source: 'manual' });
    await store.handleFor(req.userId);
    res.status(201).json({ ok: true, world: await view(w, req.userId), spec: w.spec });
  }));

  router.get('/receipts', requireRealUser, wrap(async (req, res) => {
    const rows = await store.receiptsFor(req.userId, req.query.limit);
    res.json({ ok: true, receipts: rows.map((r) => ({ id: r.id, worldId: r.world_id, kind: r.kind, status: r.status, priceSparks: centsOf(Number(r.price_micros)), chargedSparks: r.status === 'settled' ? centsOf(Number(r.price_micros)) : '0.00', error: r.error || null, createdAt: r.created_at, finishedAt: r.finished_at })) });
  }));

  router.get('/earnings', requireRealUser, wrap(async (req, res) => {
    const e = await joins().earningsFor(req.userId);
    const rows = await store.creatorReceipts(req.userId, 30);
    res.json({ ok: true, ...e, recent: rows.map((r) => ({ receiptId: r.id, worldId: r.world_id, earnedSparks: centsOf(Number(r.creator_micros)), feeSparks: centsOf(Number(r.fee_micros)), at: r.created_at })) });
  }));
  // Cash-out is intentionally OFF. Even with the flag on there is no payout rail wired.
  router.post('/earnings/cashout', requireRealUser, (req, res) => {
    if (!joinConfig(env).payoutsEnabled) return res.status(403).json({ ok: false, error: 'Creator cash-out is disabled until it is approved. Earnings are recorded and kept safe in the ledger.', code: 'PAYOUTS_DISABLED' });
    return res.status(501).json({ ok: false, error: 'No payout rail is connected.', code: 'NO_PAYOUT_RAIL' });
  });

  /* admin: moderation queue + paid-join kill switch */
  router.get('/admin/queue', requireAdminUser, wrap(async (req, res) => {
    const q = await store.queue();
    res.json({ ok: true, queue: q.map((x) => ({ world: { id: x.world.id, title: x.world.title, status: x.world.status, owner: x.world.ownerId, reportCount: x.world.reportCount, template: x.world.template }, reports: x.reports })) });
  }));
  router.post('/admin/:id/decision', json, requireAdminUser, wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    if (!w) return res.status(404).json({ ok: false, error: 'world not found' });
    const action = String((req.body && req.body.action) || '');
    if (action === 'approve') { await store.resolveReports(w.id, 'dismissed'); await store.update(w.id, { status: w.publishedAt ? 'published' : 'draft' }); }
    else if (action === 'remove') { await store.resolveReports(w.id, 'actioned'); await store.update(w.id, { status: 'removed' }); }
    else return res.status(400).json({ ok: false, error: 'action must be approve or remove' });
    console.warn('[worlds] moderation:', action, w.id);
    res.json({ ok: true, id: w.id, action });
  }));
  router.get('/admin/paid-joins', requireAdminUser, wrap(async (req, res) => res.json({ ok: true, paused: await joins().pausedPaid() })));
  router.post('/admin/paid-joins', json, requireAdminUser, wrap(async (req, res) => {
    await getLedger().setFlag('worlds_paid_joins', req.body && req.body.paused === true ? 'off' : 'on');
    res.json({ ok: true, paused: await joins().pausedPaid() });
  }));

  /* ── single world ────────────────────────────────────────────────────── */
  router.get('/:id', wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    const uid = req.userId && req.isAuthenticated ? req.userId : null;
    const own = w && uid && w.ownerId === uid;
    if (!w || w.status === 'removed' || (w.status !== 'published' && !own)) return res.status(404).json({ ok: false, error: 'world not found' });
    const m = uid ? await store.member(w.id, uid) : null;
    res.json({ ok: true, world: await view(w, uid, { joined: !!(m && m.status === 'active') || !!own, liked: uid ? (await store.likedSet(uid, [w.id])).has(w.id) : false }) });
  }));

  router.patch('/:id', json, requireRealUser, lWrite, wrap(async (req, res) => {
    const w = await ownedOr404(req, res); if (!w) return;
    const b = req.body || {}; const f = {};
    if (b.spec !== undefined) { const s = spec.sanitizeSpec(b.spec); f.spec = s; f.template = s.template; f.title = s.title; f.tagline = s.tagline; }
    if (b.title !== undefined) { const t = spec.text(b.title, spec.LIMITS.maxTitle); if (!t) return res.status(400).json({ ok: false, error: 'title required' }); f.title = t; f.spec = Object.assign({}, f.spec || w.spec, { title: t }); }
    if (b.tagline !== undefined) { f.tagline = spec.text(b.tagline, spec.LIMITS.maxTagline); f.spec = Object.assign({}, f.spec || w.spec, { tagline: f.tagline }); }
    if (b.entrySparks !== undefined) f.entryMicros = entryToMicros(b.entrySparks, joinConfig(env));
    if (b.maxPlayers !== undefined) { const n = Math.floor(Number(b.maxPlayers)); if (!Number.isFinite(n) || n < 1 || n > 200) return res.status(400).json({ ok: false, error: 'maxPlayers must be 1-200' }); f.maxPlayers = n; }
    const out = await store.update(w.id, f);
    res.json({ ok: true, world: await view(out, req.userId), spec: out.spec });
  }));

  router.post('/:id/publish', json, requireRealUser, lPublish, wrap(async (req, res) => {
    const w = await ownedOr404(req, res); if (!w) return;
    if (w.status === 'pending_review') return res.status(409).json({ ok: false, error: 'This world is waiting for review.', code: 'PENDING_REVIEW' });
    if (w.status !== 'published' && await store.countByOwner(req.userId, ['published']) >= lim.maxPublished) {
      return res.status(429).json({ ok: false, error: 'You can have ' + lim.maxPublished + ' published worlds. Unpublish one first.', code: 'PUBLISH_LIMIT' });
    }
    spec.sanitizeSpec(w.spec);
    const out = await store.update(w.id, { status: 'published', publishedAt: w.publishedAt || new Date().toISOString() });
    res.json({ ok: true, world: await view(out, req.userId) });
  }));
  router.post('/:id/unpublish', json, requireRealUser, lWrite, wrap(async (req, res) => {
    const w = await ownedOr404(req, res); if (!w) return;
    const out = await store.update(w.id, { status: 'draft' });
    res.json({ ok: true, world: await view(out, req.userId) });
  }));
  router.delete('/:id', requireRealUser, lWrite, wrap(async (req, res) => {
    let w = await store.get(idOf(req));
    const admin = w && w.ownerId !== req.userId ? await isAdmin(req) : false;
    if (!w || w.status === 'removed' || (w.ownerId !== req.userId && !admin)) return res.status(404).json({ ok: false, error: 'world not found' });
    // a world people paid to enter is soft-removed so receipts stay intact; drafts are deleted outright
    if (w.status === 'draft' && !(w.joins > 0)) await store.remove(w.id); else await store.update(w.id, { status: 'removed' });
    res.json({ ok: true, id: w.id });
  }));

  /* ── thumbnail ───────────────────────────────────────────────────────── */
  const MAGIC = [['image/png', (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
    ['image/jpeg', (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
    ['image/webp', (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP']];
  router.post('/:id/thumb', jsonBig, requireRealUser, lWrite, wrap(async (req, res) => {
    const w = await ownedOr404(req, res); if (!w) return;
    const b64 = String((req.body && req.body.dataBase64) || '');
    if (!b64) { await store.update(w.id, { thumbB64: null, thumbMime: null }); return res.json({ ok: true, cleared: true }); }
    if (b64.length > Math.ceil(lim.thumbMaxBytes * 4 / 3) + 8 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return res.status(400).json({ ok: false, error: 'image must be base64 and at most 150 KB' });
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length || buf.length > lim.thumbMaxBytes) return res.status(400).json({ ok: false, error: 'image must be at most 150 KB' });
    const hit = MAGIC.find(([, ok]) => ok(buf));
    if (!hit) return res.status(400).json({ ok: false, error: 'only PNG, JPEG or WebP images are accepted' });
    await store.update(w.id, { thumbB64: buf.toString('base64'), thumbMime: hit[0] });
    res.json({ ok: true, mime: hit[0], bytes: buf.length });
  }));
  router.get('/:id/thumb', wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    if (!w || w.status !== 'published') return res.status(404).end();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (w.thumbB64) { res.type(w.thumbMime); return res.send(Buffer.from(w.thumbB64, 'base64')); }
    res.type('image/svg+xml'); res.send(spec.thumbSvg(w.spec));
  }));

  /* ── likes / reports ─────────────────────────────────────────────────── */
  const likeSet = (on) => wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    if (!w || w.status !== 'published') return res.status(404).json({ ok: false, error: 'world not found' });
    const likes = await store.setLike(w.id, req.userId, on);
    res.json({ ok: true, liked: on, likes });
  });
  router.post('/:id/like', requireRealUser, lLike, likeSet(true));
  router.delete('/:id/like', requireRealUser, lLike, likeSet(false));

  router.post('/:id/report', json, requireRealUser, lReport, wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    if (!w || w.status !== 'published') return res.status(404).json({ ok: false, error: 'world not found' });
    if (w.ownerId === req.userId) return res.status(400).json({ ok: false, error: 'you cannot report your own world' });
    const reason = REPORT_REASONS.includes(req.body && req.body.reason) ? req.body.reason : 'other';
    const note = spec.text(req.body && req.body.note, 300);
    const r = await store.addReport({ worldId: w.id, reporterId: req.userId, reason, note });
    let hidden = false;
    if (r.openReports >= lim.autoHideAt) { await store.update(w.id, { status: 'pending_review' }); hidden = true; presence.worlds.delete(w.id); }
    res.json({ ok: true, reported: true, duplicate: !r.created, hiddenPendingReview: hidden });
  }));

  /* ── join / play / presence ──────────────────────────────────────────── */
  router.get('/:id/quote', wrap(async (req, res) => {
    const uid = req.userId && req.isAuthenticated ? req.userId : null;
    res.json({ ok: true, ...(await joins().quote(idOf(req), uid)) });
  }));
  router.post('/:id/join', json, requireRealUser, lJoin, wrap(async (req, res) => {
    const r = await joins().join({ worldId: idOf(req), uid: req.userId, idempotencyKey: String(req.headers['idempotency-key'] || '').trim(), expectedMicros: req.body && req.body.expectedMicros });
    res.json({ ok: true, ...r });
  }));
  router.get('/:id/play', requireRealUser, wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    if (!w || w.status === 'removed') return res.status(404).json({ ok: false, error: 'world not found' });
    const own = w.ownerId === req.userId;
    if (!own && w.status !== 'published') return res.status(404).json({ ok: false, error: 'world not found' });
    if (!own) {
      const m = await store.member(w.id, req.userId);
      if (!m || m.status !== 'active') return res.status(403).json({ ok: false, error: 'join this world first', code: 'NOT_JOINED' });
    }
    res.json({ ok: true, world: await view(w, req.userId), spec: w.spec });
  }));
  router.post('/:id/presence', json, requireRealUser, lBeat, wrap(async (req, res) => {
    const w = await store.get(idOf(req));
    if (!w || w.status === 'removed') return res.status(404).json({ ok: false });
    const own = w.ownerId === req.userId;
    const m = own ? { status: 'active' } : await store.member(w.id, req.userId);
    if (!m || m.status !== 'active' || (!own && w.status !== 'published')) return res.status(403).json({ ok: false, code: 'NOT_JOINED' });
    if (req.body && req.body.leave === true) presence.leave(w.id, req.userId);
    else {
      if (!presence.has(w.id, req.userId) && presence.count(w.id) >= w.maxPlayers) return res.status(409).json({ ok: false, error: 'this world is full right now', code: 'WORLD_FULL' });
      presence.beat(w.id, req.userId);
    }
    res.json({ ok: true, live: presence.count(w.id) });
  }));

  // body-parser / unexpected errors → generic JSON (never a stack trace)
  router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err && (err.status || err.statusCode);
    if (status === 413) return res.status(413).json({ ok: false, error: 'request too large' });
    if (status && status < 500) return res.status(status).json({ ok: false, error: 'bad request' });
    console.error('[worlds] unhandled:', err && err.message);
    return res.status(500).json({ ok: false, error: 'worlds service unavailable' });
  });

  router.joins = joins;
  router.store = store;
  router.presence = presence;
  return router;
}

/** Boot-time housekeeping: crash recovery for in-flight joins. */
function startHousekeeping(router) {
  const t = setInterval(() => { router.joins().reconcile().catch((e) => console.error('[worlds] reconcile failed:', e && e.message)); }, 60 * 1000);
  if (t.unref) t.unref();
  return t;
}

module.exports = createWorldsRouter;
module.exports.createWorldsRouter = createWorldsRouter;
module.exports.staticGuards = staticGuards;
module.exports.startHousekeeping = startHousekeeping;
module.exports.REPORT_REASONS = REPORT_REASONS;
