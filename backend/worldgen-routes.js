'use strict';
/**
 * worldgen-routes.js — WORLD FORGE: generate a 3D room / office / realm with the
 * World Labs Marble world model, from inside the dashboard Forge.
 * Approved by Israel on the 2026-11-22 voice call ("Get to work on implementing
 * that in the dashboard for the Forge"). Mounted at /api/worldgen.
 *
 *   GET   /api/worldgen/pricing        -> { ok, mode, tiers, perks }        (public: lets the panel render prices + SIM/LIVE state)
 *   POST  /api/worldgen/generate       -> { ok, world }                     (signed in; metered in Sparks; 402 = not enough Sparks)
 *   GET   /api/worldgen/mine           -> { ok, worlds: [...] }             (signed in)
 *   GET   /api/worldgen/worlds         -> { ok, worlds: [...] }             (signed in; open/paid worlds + caller's own)
 *   GET   /api/worldgen/:id            -> { ok, world }                     (owner / allowed / open / ticket holder; private stranger -> 404)
 *   PATCH /api/worldgen/:id/settings   -> { ok, world }                     (owner only; visit + allowed list + access price)
 *   POST  /api/worldgen/:id/ticket     -> { ok, worldId, price, replayed? } (signed in; Sparks via economy-service, 80% to owner / 20% platform)
 *
 * HONESTY LABELS (Undeniable Gate):
 *   - LIVE path exists ONLY when env WORLDLABS_API_KEY is set: the route then
 *     calls the World Labs World API (base https://api.worldlabs.ai, paths
 *     under /marble/v1, header WLT-Api-Key; async generate + operation poll,
 *     then GET worlds/{id} for the authoritative record; models
 *     marble-1.0-draft / marble-1.1 / marble-1.1-plus). Coded against
 *     ~/workspace/worldforge-2026-11-22/MARBLE_API_SPEC.md (researched
 *     2026-11-22 from official docs). That path is UNTESTED until Israel
 *     creates the World Labs account and adds the key via secure entry; any
 *     API failure lands as status:'failed' with the error recorded — a
 *     world is never faked into existence.
 *   - With NO key, generation produces a SIM demo world: a small procedural
 *     placeholder scene record, labelled mode:'SIM' on the record and "SIM"
 *     everywhere the dashboard surfaces it.
 *   - LEGAL VERDICT (2026-11-22, from World Labs' own TOS, Nov 10 2026
 *     version; full report: ~/workspace/gap-research-2026-11-22/
 *     BENCHMARKS_AND_TERMS.md): charging for generation and for end-user
 *     access to Marble-generated worlds is ALLOWED UNDER CONDITIONS, and
 *     this build is shaped by them:
 *       (1) Generation ONLY through paid API credits ("Eligible Paid
 *           Access", TOS §2.3(b)/§9.23) — outputs of free/Standard APP
 *           tiers are World Labs' property, non-commercial only (§2.3(a)).
 *           This route only ever calls the API; never wire an app
 *           subscription into generation.
 *       (2) We own paid-API outputs and may sublicense/distribute them
 *           commercially; charging end users for access is expressly
 *           contemplated (§9.10, §2.3(b)). No revenue share is owed to
 *           World Labs — only per-operation API credits.
 *       (3) Generation stays SERVER-SIDE: the API key lives only in the
 *           server env; end users never receive it or direct API access
 *           (§1.10(c)(iii), §1.8). /pricing exposes only a boolean.
 *       (4) We do NOT white-label/rebrand the generator itself (that needs
 *           an Order Form, §9.10) and never claim the worlds were made by
 *           our own model (§2.7): the panel labels the engine honestly.
 *       (5) Our worlds default to PRIVATE (stricter than the §2.9 caution
 *           that sharing may default public) and are served through our
 *           own renderer, not World Labs' viewer (§2.2 caution).
 *     Account-setup + launch items (training opt-out §2.6, end-user
 *     flow-down terms §1.12(b), Order Form recommendation) are listed in
 *     the build receipt, WORLDFORGE_RECEIPT.md.
 *
 * PRICES ARE PROPOSED, not settled (Israel's pricing call, 2026-11-22):
 *   Draft 0.25 Sp / Standard 2 Sp / Plus 3 Sp. The canonical cost lives in
 *   backend/data/credit-costs.json as worldgen_draft / worldgen_standard /
 *   worldgen_plus (25 / 200 / 300 credits; that file's own topup table prices
 *   100 credits = 1 Spark = $1, so credits/100 = Sparks). Real API cost basis
 *   (official pricing page via MARBLE_API_SPEC.md, 2026-11-22; $1 = 1,250 API
 *   credits; a text prompt also pays the 80cr pano event): Draft 230cr =
 *   $0.184, Standard 1,580cr = $1.264, Plus 1,580–3,080cr = up to $2.48 —
 *   the proposed prices hold margin at worst case (usage-coverage law).
 *   HQ mesh export (3,500cr = $2.80) is covered by NO tier price and is
 *   EXCLUDED from v1 (splats + collider GLB + pano are included in
 *   generation); it may return later as a separately-priced add-on.
 *
 * MONEY PATH (no double-charge — billing-service.js's own rule): the credit
 * meter (credit-meter.js getActionCost) is consulted for the canonical cost
 * BEFORE anything runs; the single actual charge is in Sparks through
 * economy-service (spendSparks / grantSparks — the ledger the dashboard
 * header reads, same writer as home-deed-routes). debitForAction is
 * deliberately NOT also called: that would debit a second ledger for the
 * same action. Balance is checked first and economy spend is atomic, so a
 * balance can never go negative; insufficient Sparks -> 402, nothing stored.
 *
 * AUTH: softAuth (auth-guard) runs in front (mounted in server-production.js
 * and defensively here, same pattern as lib/agent-forge-routes.js). Writes
 * require a real signed-in identity — anonymous callers get 401, and another
 * user's private world answers 404 rather than leaking that it exists.
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const { JsonStore } = require('./lib/json-store');

const UID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const WORLD_TYPES = ['room', 'office', 'realm'];
// PROPOSED tier prices (Sparks) — fallbacks if credit-costs.json is unreadable.
// The live price is read from credit-costs.json via the credit meter (credits / 100).
const TIERS = {
  draft:    { model: 'marble-1.0-draft', action: 'worldgen_draft',    fallbackCredits: 25,  realCostUsd: 0.184, label: 'Draft' },
  standard: { model: 'marble-1.1',       action: 'worldgen_standard', fallbackCredits: 200, realCostUsd: 1.264, label: 'Standard' },
  plus:     { model: 'marble-1.1-plus',  action: 'worldgen_plus',     fallbackCredits: 300, realCostUsd: 2.48, label: 'Plus' },
};
const VISIT_MODES = ['private', 'open', 'paid'];
const PLATFORM_CUT = 0.20; // ticket sales: 20% platform / 80% owner — the flywheel split already proven in this codebase
// Tier entitlement copy — plan names/prices as approved by Israel (2026-11-22):
// $9 Build / $19 Builder / $49 Pro, each with its generated-space perk.
const PERKS = [
  { plan: 'Build',   priceUsd: 9,  includes: 'A generated room, customized from your prompt' },
  { plan: 'Builder', priceUsd: 19, includes: 'A generated room + a generated office' },
  { plan: 'Pro',     priceUsd: 49, includes: 'A larger custom world (room, office or full realm)' },
];

let softAuth = (req, _res, next) => next();
try { softAuth = require('./auth-guard').softAuth || softAuth; } catch (_) {}

function requireSignedIn(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local' && UID_RE.test(String(req.userId))) return next();
  return res.status(401).json({ ok: false, error: 'Sign in to use the World Forge.' });
}
const uidOf = (req) => String(req.userId);

/* ── SIM demo world ──────────────────────────────────────────────────────────
   A small procedural placeholder scene, deterministic from the prompt so a
   re-read shows the same world. This is a stand-in record ONLY — it is not a
   Marble output and is labelled SIM on the record itself. */
function simScene(prompt, type, tier) {
  const h = crypto.createHash('sha256').update(prompt + '|' + type + '|' + tier).digest();
  const pick = (arr, i) => arr[h[i] % arr.length];
  const dims = {
    room:  { w: 6 + (h[3] % 3),  d: 5 + (h[4] % 3),  hgt: 3 },
    office:{ w: 12 + (h[3] % 5), d: 10 + (h[4] % 4), hgt: 3.2 },
    realm: { w: 60 + (h[3] % 40), d: 60 + (h[4] % 40), hgt: 12 },
  }[type];
  const features = {
    room:   ['agent bunk', 'holo desk', 'window bay', 'rug', 'shelf wall'],
    office: ['work desk row', 'storefront counter', 'meeting pod', 'signage wall', 'stock shelves'],
    realm:  ['plaza', 'coliseum gate', 'market row', 'transit stop', 'garden court'],
  }[type];
  return {
    kind: 'sim-scene',
    seed: h.toString('hex').slice(0, 12),
    palette: [pick(['emerald', 'gold', 'violet', 'cyan', 'amber'], 0), pick(['slate', 'obsidian', 'sand', 'pearl'], 1)],
    dimensionsM: dims,
    features: [features[h[5] % features.length], features[h[6] % features.length], features[h[7] % features.length]].filter((v, i, a) => a.indexOf(v) === i),
    note: 'SIM placeholder scene — procedural stand-in until a World Labs key is connected. Not a Marble generation.',
  };
}

/* ── World Labs World API (LIVE path — only runs when a key is configured) ──
   Coded against MARBLE_API_SPEC.md (official docs, 2026-11-22):
   POST /marble/v1/worlds:generate -> Operation { operation_id, done, error,
   metadata.world_id, cost.total_credits }; poll GET /marble/v1/operations/:id
   (NO webhooks exist); on done, GET /marble/v1/worlds/:id for the
   authoritative record (the operation snapshot can carry nulls). UNTESTED
   without a key; every failure throws and the caller records status:'failed'.
   Asset traps handled here: splats are in arbitrary units — the record keeps
   semantics_metadata (metric_scale_factor / ground_plane_offset) for the
   renderer; vendor asset URLs may be signed/expiring — outputs are downloaded
   and RE-HOSTED under our own storage at completion, never hotlinked. */
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms || 0)));

async function worldlabsRun(wl, { model, prompt, type }) {
  const headers = { 'Content-Type': 'application/json', 'WLT-Api-Key': wl.apiKey };
  const call = (suffix, init) => wl.fetchImpl(wl.baseUrl + suffix, Object.assign({ headers }, init || {}));
  // START. A 429 means the start was NOT accepted (spec §7): back off
  // (honouring Retry-After) and retry the start through the queue — never
  // burst-resubmit. Any other HTTP error is fatal for this world.
  let op = null;
  for (let attempt = 0; attempt < 4 && !op; attempt++) {
    const res = await call('/marble/v1/worlds:generate', {
      method: 'POST',
      body: JSON.stringify({
        model, // always explicit — the vendor default is ambiguous (spec §9)
        display_name: ('Shaddai ' + type).slice(0, 64),
        tags: ['shaddai', type],
        permission: { public: false, allow_id_access: false, allowed_readers: [], allowed_writers: [] }, // private at the vendor too
        world_prompt: { type: 'text', text_prompt: prompt },
      }),
    });
    if (res.status === 429) {
      const ra = res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('retry-after')) : 0;
      await sleep(Math.max((ra || 0) * 1000, wl.backoffMs * Math.pow(2, attempt)));
      continue;
    }
    if (!res.ok) { const e = new Error('worldlabs generate HTTP ' + res.status); e.status = res.status; throw e; }
    op = await res.json();
  }
  if (!op) throw new Error('worldlabs generate rate-limited (429) after retries');
  const opId = op.operation_id;
  if (!opId) throw new Error('worldlabs generate returned no operation_id');
  let worldId = (op.metadata && op.metadata.world_id) || null;
  let settled = null;
  const deadline = Date.now() + 12 * 60 * 1000; // typical completion ~5 min (vendor quickstart)
  while (Date.now() < deadline) {
    await sleep(wl.pollMs);
    const pr = await call('/marble/v1/operations/' + encodeURIComponent(opId));
    if (!pr.ok) { const e = new Error('worldlabs poll HTTP ' + pr.status); e.status = pr.status; throw e; }
    const cur = await pr.json();
    if (cur.metadata && cur.metadata.world_id) worldId = cur.metadata.world_id;
    if (cur.done) {
      if (cur.error) throw new Error('worldlabs operation failed: ' + (cur.error.message || cur.error.code || 'unknown'));
      settled = cur; break;
    }
  }
  if (!settled) throw new Error('worldlabs operation timed out');
  if (!worldId) throw new Error('worldlabs operation finished without a world_id');
  const wr = await call('/marble/v1/worlds/' + encodeURIComponent(worldId));
  if (!wr.ok) { const e = new Error('worldlabs get-world HTTP ' + wr.status); e.status = wr.status; throw e; }
  const world = await wr.json();
  const a = world.assets || {};
  const spz = (a.splats && a.splats.spz_urls) || {};
  const sem = (a.splats && a.splats.semantics_metadata) || {};
  return {
    worldId, operationId: opId,
    totalCredits: settled.cost ? settled.cost.total_credits : null, // exact per-generation accounting
    vendor: {
      splatUrl: spz['500k'] || spz['full_res'] || spz['100k'] || null,
      splatFullResUrl: spz['full_res'] || null,
      colliderMeshUrl: (a.mesh && a.mesh.collider_mesh_url) || null,
      panoUrl: (a.imagery && a.imagery.pano_url) || null,
      thumbnailUrl: a.thumbnail_url || world.thumbnail_url || null,
      caption: a.caption || null,
      marbleUrl: world.world_marble_url || null,
    },
    // Splats are arbitrary units: renderer multiplies XYZ by metricScaleFactor
    // and subtracts groundPlaneOffset from Y so the ground sits at y=0.
    scale: {
      metricScaleFactor: sem.metric_scale_factor != null ? sem.metric_scale_factor : null,
      groundPlaneOffset: sem.ground_plane_offset != null ? sem.ground_plane_offset : null,
    },
  };
}

/* Download the renderable outputs into our own storage at completion
   (best-effort per file; failures keep the vendor URL on the record and are
   flagged via assets.rehosted). HQ mesh is NOT fetched — it is a separate
   3,500cr export, excluded from v1 (see header). */
async function rehostAssets(wl, assetsDir, worldId, vendor) {
  const jobs = [['splat', vendor.splatUrl, 'spz'], ['collider', vendor.colliderMeshUrl, 'glb'], ['pano', vendor.panoUrl, 'png'], ['thumb', vendor.thumbnailUrl, 'jpg']];
  const local = {};
  for (const [kind, url, ext] of jobs) {
    if (!url) continue;
    try {
      const res = await wl.fetchImpl(url);
      if (!res || !res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > 250 * 1024 * 1024) continue;
      const dir = path.join(assetsDir, worldId);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, kind + '.' + ext), buf);
      local[kind] = kind + '.' + ext;
    } catch (_) { /* best-effort */ }
  }
  return local;
}

function makeRouter(opts) {
  opts = opts || {};
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, 'data'), 'worldgen.json'), { worlds: {} });
  const economy = opts.economy || require('./economy-service').getDefault();
  const meter = opts.meter || require('./credit-meter');
  const wl = Object.assign({
    apiKey: process.env.WORLDLABS_API_KEY || '',
    baseUrl: 'https://api.worldlabs.ai',
    fetchImpl: (typeof fetch === 'function') ? fetch : null,
    pollMs: 15000,
    backoffMs: 30000,
    startIntervalMs: 20000,   // ~3 generation starts/min (spec §7, per ACCOUNT)
    maxStartsPerHour: 60,     // ~60 starts/hour per account at the default tier
  }, opts.worldlabs || {});
  const liveCapable = !!(wl.apiKey && wl.fetchImpl);
  const assetsDir = opts.assetsDir || path.join(opts.dataDir || path.join(__dirname, 'data'), 'worldgen-assets');

  const sparksPrice = (tierKey) => {
    const t = TIERS[tierKey];
    let credits = t.fallbackCredits;
    try { const c = meter.getActionCost(t.action); if (Number.isFinite(c) && c > 0) credits = c; } catch (_) {}
    return { credits, sparks: Math.round(credits) / 100 };
  };
  const publicWorld = (w, caller) => {
    const mine = w.owner === caller;
    const hasTicket = (w.tickets || []).some((t) => t.buyer === caller);
    const canEnter = mine || w.visit === 'open' || hasTicket || (w.allowed || []).includes(caller);
    let assets;
    if (canEnter && w.assets) {
      assets = w.assets;
      if (w.assets.local) { // re-hosted files are served through our own route, never hotlinked
        const urls = {};
        for (const kind of Object.keys(w.assets.local)) urls[kind] = '/api/worldgen/' + w.id + '/asset/' + kind;
        assets = Object.assign({}, w.assets, { urls });
      }
    }
    return {
      id: w.id, owner: w.owner, prompt: w.prompt, type: w.type, tier: w.tier, model: w.model,
      mode: w.mode, status: w.status, createdAt: w.createdAt, costSparks: w.costSparks,
      vendorWorldId: w.vendorWorldId || undefined, totalCredits: w.totalCredits != null ? w.totalCredits : undefined,
      visit: w.visit, accessPriceSparks: w.accessPriceSparks,
      allowed: mine ? (w.allowed || []) : undefined,
      tickets: mine ? (w.tickets || []).length : undefined,
      mine, hasTicket, canEnter,
      assets,
      error: w.error || undefined,
    };
  };

  /* Platform-wide generation-start queue (spec §7): the ~3 starts/min and
     ~60 starts/hour limits apply per ACCOUNT, and every user's generations
     share our one API account — so starts are serialized here from day one.
     A world only enters this queue AFTER its Sparks meter check passed and
     the charge landed (see /generate): World Labs does NOT hard-stop at a
     zero balance (overage auto-charges the account card monthly), so our
     meter is the ONLY real gate — this queue must never be fed an
     uncharged world. */
  const startTimes = [];
  let startChain = Promise.resolve();
  function enqueueGeneration(worldId, params) {
    startChain = startChain.then(async () => {
      for (;;) { // rolling-hour window
        const now = Date.now();
        while (startTimes.length && now - startTimes[0] >= 3600000) startTimes.shift();
        if (startTimes.length < wl.maxStartsPerHour) break;
        await sleep(Math.min(60000, startTimes[0] + 3600000 - now));
      }
      const wait = (startTimes.length ? startTimes[startTimes.length - 1] + wl.startIntervalMs : 0) - Date.now();
      if (wait > 0) await sleep(wait);
      startTimes.push(Date.now());
      try {
        const out = await worldlabsRun(wl, params);
        const local = await rehostAssets(wl, assetsDir, worldId, out.vendor);
        await store.withLock(async (db) => {
          const w = db.worlds[worldId]; if (!w) return;
          w.status = 'ready'; w.vendorWorldId = out.worldId; w.operationId = out.operationId; w.totalCredits = out.totalCredits;
          w.assets = { vendor: out.vendor, scale: out.scale, local, rehosted: Object.keys(local).length > 0 };
        });
      } catch (e) {
        let refund = null;
        await store.withLock(async (db) => {
          const w = db.worlds[worldId]; if (!w) return;
          w.status = 'failed';
          w.error = (e && e.status === 402) ? 'worldlabs credits exhausted (402) — platform account needs a top-up' : String((e && e.message) || e).slice(0, 200);
          refund = { owner: w.owner, sparks: w.costSparks };
        }).catch(() => {});
        // A world that never generated must not cost the user: refund the
        // generation charge in full (idempotent, so a retry can't double-pay).
        if (refund && refund.sparks > 0) {
          try { await economy.grantSparks(refund.owner, refund.sparks, 'worldgen_refund:' + worldId, 'worldgen-refund:' + worldId + ':' + refund.owner, { refId: worldId }); } catch (_) {}
        }
      }
    }).catch(() => {});
    return startChain;
  }

  const r = express.Router();
  r.use(softAuth);
  r.use(express.json({ limit: '8kb' }));

  r.get('/pricing', (_req, res) => {
    const tiers = {};
    for (const k of Object.keys(TIERS)) {
      const p = sparksPrice(k);
      tiers[k] = { label: TIERS[k].label, model: TIERS[k].model, sparks: p.sparks, credits: p.credits, realCostUsd: TIERS[k].realCostUsd, priceStatus: 'PROPOSED — not settled' };
    }
    res.json({ ok: true, mode: liveCapable ? 'LIVE' : 'SIM', liveCapable, tiers, perks: PERKS, platformCut: PLATFORM_CUT,
      hqMeshExport: { included: false, costUsd: 2.80, status: 'PROPOSED add-on — not priced, not in v1 (splats + collider mesh + panorama are included in generation)' },
      rateLimits: { startsPerMinute: 3, startsPerHour: wl.maxStartsPerHour, note: 'Platform-wide World Labs account limits — generations queue server-side.' } });
  });

  r.post('/generate', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const prompt = String((req.body && req.body.prompt) || '').trim();
    const type = String((req.body && req.body.type) || 'room');
    const tier = String((req.body && req.body.tier) || 'standard');
    if (prompt.length < 3 || prompt.length > 600) return res.status(400).json({ ok: false, error: 'Describe your world in 3-600 characters.' });
    if (!WORLD_TYPES.includes(type)) return res.status(400).json({ ok: false, error: 'type must be room, office or realm' });
    if (!TIERS[tier]) return res.status(400).json({ ok: false, error: 'tier must be draft, standard or plus' });
    const price = sparksPrice(tier); // credit meter consulted for the canonical cost BEFORE anything runs
    const worldId = 'world_' + crypto.randomBytes(8).toString('hex');
    try {
      const out = await store.withLock(async (db) => {
        db.worlds = db.worlds || {};
        const balUnits = await economy.getBalance(u); // economy ledger units (100 = 1 Spark)
        if (balUnits < Math.round(price.sparks * 100)) return { blocked: true, remaining: balUnits / 100 };
        await economy.spendSparks(u, price.sparks, 'worldgen:' + tier, 'worldgen:' + worldId + ':' + u, { refId: worldId });
        const w = {
          id: worldId, owner: u, prompt, type, tier, model: TIERS[tier].model,
          mode: liveCapable ? 'LIVE' : 'SIM',
          status: liveCapable ? 'generating' : 'ready',
          createdAt: new Date().toISOString(), costSparks: price.sparks,
          visit: 'private', allowed: [], accessPriceSparks: 0, tickets: [],
          assets: liveCapable ? null : { scene: simScene(prompt, type, tier) },
          error: null,
        };
        db.worlds[worldId] = w;
        return { world: w };
      });
      if (out.blocked) return res.status(402).json({ ok: false, error: 'not enough Sparks (' + price.sparks + ' needed)', needed: price.sparks, remaining: out.remaining });
      if (liveCapable) enqueueGeneration(worldId, { model: TIERS[tier].model, prompt, type }); // metered + charged above; the queue owns the API start
      return res.json({ ok: true, world: publicWorld(out.world, u), chargedSparks: price.sparks });
    } catch (e) {
      if (e && e.code === 'INSUFFICIENT_FUNDS') return res.status(402).json({ ok: false, error: 'not enough Sparks (' + price.sparks + ' needed)', needed: price.sparks });
      if (e && e.code === 'VALIDATION') return res.status(400).json({ ok: false, error: e.message });
      return res.status(500).json({ ok: false, error: 'generation failed' });
    }
  });

  r.get('/mine', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const db = await store.read();
    const worlds = Object.values(db.worlds || {}).filter((w) => w.owner === u).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.json({ ok: true, worlds: worlds.map((w) => publicWorld(w, u)) });
  });

  r.get('/worlds', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const db = await store.read();
    const worlds = Object.values(db.worlds || {}).filter((w) => w.owner === u || w.visit !== 'private')
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    res.json({ ok: true, worlds: worlds.map((w) => publicWorld(w, u)) });
  });

  r.get('/:id', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const db = await store.read();
    const w = (db.worlds || {})[String(req.params.id)];
    if (!w) return res.status(404).json({ ok: false, error: 'unknown world' });
    const view = publicWorld(w, u);
    if (w.visit === 'private' && !view.canEnter) return res.status(404).json({ ok: false, error: 'unknown world' });
    res.json({ ok: true, world: view });
  });

  // Re-hosted world assets, served through our own renderer path (never a
  // hotlinked vendor URL). Same access rules as the world itself.
  r.get('/:id/asset/:kind', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const db = await store.read();
    const w = (db.worlds || {})[String(req.params.id)];
    if (!w) return res.status(404).json({ ok: false, error: 'unknown world' });
    if (!publicWorld(w, u).canEnter) return res.status(404).json({ ok: false, error: 'unknown world' });
    const file = w.assets && w.assets.local && w.assets.local[String(req.params.kind)];
    if (!file) return res.status(404).json({ ok: false, error: 'asset not re-hosted' });
    const types = { '.spz': 'application/octet-stream', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg' };
    res.type(types[path.extname(file)] || 'application/octet-stream');
    return res.sendFile(path.join(assetsDir, w.id, file), (err) => { if (err && !res.headersSent) res.status(404).json({ ok: false, error: 'asset missing' }); });
  });

  r.patch('/:id/settings', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const id = String(req.params.id);
    const b = req.body || {};
    try {
      const out = await store.withLock(async (db) => {
        const w = (db.worlds || {})[id];
        if (!w || w.owner !== u) return { missing: true };
        if (b.visit !== undefined) {
          if (!VISIT_MODES.includes(b.visit)) return { invalid: 'visit must be private, open or paid' };
          w.visit = b.visit;
        }
        if (b.allowed !== undefined) {
          if (!Array.isArray(b.allowed) || b.allowed.length > 50 || !b.allowed.every((x) => typeof x === 'string' && UID_RE.test(x))) return { invalid: 'allowed must be a list of up to 50 user ids' };
          w.allowed = b.allowed.slice();
        }
        if (b.accessPriceSparks !== undefined) {
          const p = Number(b.accessPriceSparks);
          if (!Number.isFinite(p) || p < 0 || p > 10000) return { invalid: 'access price must be 0-10000 Sparks' };
          w.accessPriceSparks = Math.round(p * 100) / 100;
        }
        if (w.visit === 'paid' && !(w.accessPriceSparks >= 0.1)) return { invalid: 'a paid world needs an access price of at least 0.1 Sparks' };
        return { world: w };
      });
      if (out.missing) return res.status(404).json({ ok: false, error: 'unknown world' });
      if (out.invalid) return res.status(400).json({ ok: false, error: out.invalid });
      return res.json({ ok: true, world: publicWorld(out.world, u) });
    } catch (_) { return res.status(500).json({ ok: false, error: 'settings failed' }); }
  });

  r.post('/:id/ticket', requireSignedIn, async (req, res) => {
    const u = uidOf(req);
    const id = String(req.params.id);
    try {
      const out = await store.withLock(async (db) => {
        const w = (db.worlds || {})[id];
        if (!w) return { missing: true };
        if (w.owner === u) return { owner: true };
        if (w.visit !== 'paid') return { notPaid: true };
        w.tickets = w.tickets || [];
        if (w.tickets.some((t) => t.buyer === u)) return { replayed: true, price: w.accessPriceSparks };
        const price = w.accessPriceSparks;
        const ownerShare = Math.floor(price * (1 - PLATFORM_CUT) * 100) / 100;
        await economy.spendSparks(u, price, 'world_ticket:' + id, 'ticket:' + id + ':' + u, { refId: id });
        if (ownerShare > 0) await economy.grantSparks(w.owner, ownerShare, 'world_ticket_payout:' + id, 'ticket-payout:' + id + ':' + u, { refId: id });
        w.tickets.push({ buyer: u, priceSparks: price, ownerShareSparks: ownerShare, platformSparks: Math.round((price - ownerShare) * 100) / 100, at: new Date().toISOString() });
        return { bought: true, price };
      });
      if (out.missing) return res.status(404).json({ ok: false, error: 'unknown world' });
      if (out.notPaid) return res.status(400).json({ ok: false, error: 'this world does not sell access' });
      return res.json({ ok: true, worldId: id, price: out.price, replayed: !!out.replayed, alreadyOwner: !!out.owner });
    } catch (e) {
      if (e && e.code === 'INSUFFICIENT_FUNDS') return res.status(402).json({ ok: false, error: 'not enough Sparks for a ticket' });
      if (e && e.code === 'VALIDATION') return res.status(400).json({ ok: false, error: e.message });
      return res.status(500).json({ ok: false, error: 'ticket failed' });
    }
  });

  return r;
}

module.exports = { makeRouter, TIERS, PERKS, PLATFORM_CUT, simScene };
