/**
 * SHADDAI PRODUCTION SERVER v62 — Enhanced Backend
 * Features: WebSocket support, compression, caching, batch jobs, real-time updates
 * Port: 3000
 */

// Load env from backend/.env (next to this file) regardless of where node is launched.
// On Render, env vars come from the dashboard and are already in process.env.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
require('./lib/security/boot-check').enforce();
try { require('./lib/security/config').bootWarnings(); } catch (_) {}

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const compression = require('compression');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const axios = require('axios');
// Shared response/error contract + secret-redaction helpers.
const { redactUrl, redactObject } = require('./lib/respond');

// BACKEND PERF #6 (2026-11-15) — boot diet. The RAG mastery rebuild (~1.4 s of
// synchronous index reads) and the media/clipper sidecar spawns used to run before /
// during the listen callback, delaying the first health-200. With the diet ON
// (default) they run after first-listen instead. SHADDAI_BOOT_DIET=0 restores the
// old boot order exactly.
const BOOT_DIET = process.env.SHADDAI_BOOT_DIET !== '0';

// Lightweight request-body validation (graceful if unavailable).
let validate = null; try { validate = require('./lib/validate'); } catch (e) {}

// Core systems
const DatabaseReal = require('./database-real');
const SkillOrchestrator = require('./skill-orchestrator');
const SkillExecutorReal = require('./skill-executor-real');
const AuthService = require('./auth-service');
const { softAuth, requireAdmin } = require('./auth-guard');
// Production boot assertion (Release Gate G1, 2026-11-27): production must
// prove its auth posture before paid/vault routes serve. Required
// unguarded like softAuth — a missing gate must fail boot loudly, never
// serve money/secret routes under a dev-permissive posture.
const prodBoot = require('./lib/prod-boot-assertion');
// G1 SEV-5(b) (iii) — transplanted 2026-11-24: shared signed-in gate for the
// app-level routes below (same predicate as the Forge: verified session,
// never anon 'local').
function _requireSignedIn(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local') return next();
  return res.status(401).json({ ok: false, error: 'sign in required' });
}
const BillingService = require('./billing-service');
const SecurityHardening = require('./security-hardening');

// Job & Agent Systems
const JobWorkflowEngine = require('./job-workflow');
const AgentInvocationEngine = require('./agent-invocation');

// TURTLE Video System
const { router: turtleRouter } = require('./turtle-video-endpoints');

// External APIs
const externalAPIs = require('./external-apis');

// Agent Integration
const agentIntegration = require('./agent-integration');

// Proxy Routes (all missing API endpoints for the dashboard)
const apiProxyRoutes = require('./api-proxy-routes');
const freeApis = require('./freeApis');

// ============================================
// PRODUCTION ENHANCEMENTS
// ============================================

// In-memory cache with TTL
class CacheLayer {
  constructor() {
    this.cache = new Map();
    this.ttls = new Map();
    this.hits = 0;
    this.misses = 0;
  }

  set(key, value, ttlMs = 60000) {
    this.cache.set(key, value);

    // Clear existing TTL
    if (this.ttls.has(key)) {
      clearTimeout(this.ttls.get(key));
    }

    // Set new TTL
    const timeout = setTimeout(() => {
      this.cache.delete(key);
      this.ttls.delete(key);
    }, ttlMs);

    this.ttls.set(key, timeout);
  }

  get(key) {
    if (this.cache.has(key)) {
      this.hits++;
      return this.cache.get(key);
    }
    this.misses++;
    return null;
  }

  clear() {
    for (const timeout of this.ttls.values()) {
      clearTimeout(timeout);
    }
    this.cache.clear();
    this.ttls.clear();
  }

  stats() {
    const total = this.hits + this.misses;
    const hitRate = total === 0 ? 0 : ((this.hits / total) * 100).toFixed(1);
    return {
      hits: this.hits,
      misses: this.misses,
      hitRate: `${hitRate}%`,
      size: this.cache.size,
      totalRequests: total
    };
  }
}

// Structured logging
class Logger {
  constructor() {
    this.logDir = path.join(__dirname, 'logs');
    this._ensureLogDir();
    // Async batched write queue: avoids blocking the event loop with
    // fs.appendFileSync on the per-request hot path. Preserves ordering,
    // keeps daily rotation, and drains on process exit.
    this._q = [];
    this._flushing = false;
    this._onExit = () => this._flushSync();
    process.on('exit', this._onExit);
    process.on('SIGINT', this._onExit);
    process.on('SIGTERM', this._onExit);
  }

  _enqueue(line) {
    this._q.push(line);
    if (this._flushing) return;
    this._flushing = true;
    // Drain one record per tick so a burst of logs never starves the loop,
    // while still batching cheaply. Use setImmediate to stay non-blocking.
    const drain = () => {
      const chunk = this._q.splice(0, 200);
      if (chunk.length) {
        const date = new Date().toISOString().split('T')[0];
        const logFile = path.join(this.logDir, `${date}.log`);
        fs.appendFile(logFile, chunk.join('\n') + '\n', (err) => {
          if (err) { try { console.error('[logger] write failed:', err.message); } catch (_) {} }
        });
      }
      if (this._q.length) setImmediate(drain);
      else this._flushing = false;
    };
    setImmediate(drain);
  }

  // Synchronous best-effort flush for shutdown paths only (rare, small).
  _flushSync() {
    this._flushing = false;
    if (!this._q.length) return;
    const chunk = this._q.splice(0, this._q.length);
    const date = new Date().toISOString().split('T')[0];
    const logFile = path.join(this.logDir, `${date}.log`);
    try { fs.appendFileSync(logFile, chunk.join('\n') + '\n'); } catch (_) {}
  }

  _ensureLogDir() {
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  _formatTimestamp() {
    return new Date().toISOString();
  }

  _write(level, component, message, data = {}) {
    // Secret redaction on the write path: strip tokens/keys/wallets/coords from
    // the logged data, and redact any URL-bearing fields, so secrets never land
    // in logs/*.log or the console. Never throws — falls back to raw on error.
    let safeData = data;
    try {
      safeData = redactObject(data);
      for (const k of ['url', 'originalUrl', 'path', 'requestUrl', 'href', 'endpoint']) {
        if (safeData && typeof safeData[k] === 'string') safeData[k] = redactUrl(safeData[k]);
      }
    } catch (_) { safeData = data; }

    const logEntry = {
      timestamp: this._formatTimestamp(),
      level,
      component,
      message,
      ...safeData
    };

    console.log(`[${level}] [${component}] ${message}`, safeData);

    // Async batched write to file (daily rotation, non-blocking)
    this._enqueue(JSON.stringify(logEntry));
  }

  info(component, message, data) {
    this._write('INFO', component, message, data);
  }

  error(component, message, data) {
    this._write('ERROR', component, message, data);
  }

  warn(component, message, data) {
    this._write('WARN', component, message, data);
  }

  debug(component, message, data) {
    this._write('DEBUG', component, message, data);
  }
}

// Request tracking
class RequestTracker {
  constructor() {
    this.requests = new Map();
    this.metrics = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      avgResponseTime: 0,
      endpoints: new Map()
    };
  }

  trackRequest(requestId, method, path) {
    this.requests.set(requestId, {
      id: requestId,
      method,
      path,
      startTime: Date.now(),
      status: null,
      duration: null,
      error: null
    });
  }

  completeRequest(requestId, status, error = null) {
    const request = this.requests.get(requestId);
    if (!request) return;

    request.status = status;
    request.duration = Date.now() - request.startTime;
    request.error = error;

    // Update metrics
    this.metrics.totalRequests++;
    if (status < 400) {
      this.metrics.successfulRequests++;
    } else {
      this.metrics.failedRequests++;
    }

    // Track by endpoint
    const key = `${request.method} ${request.path}`;
    if (!this.metrics.endpoints.has(key)) {
      this.metrics.endpoints.set(key, {
        count: 0,
        avgTime: 0,
        errors: 0
      });
    }

    const endpoint = this.metrics.endpoints.get(key);
    endpoint.count++;
    endpoint.avgTime = (endpoint.avgTime + request.duration) / endpoint.count;
    if (status >= 400) endpoint.errors++;

    // Remove old request
    setTimeout(() => this.requests.delete(requestId), 60000);
  }

  getMetrics() {
    const total = this.metrics.totalRequests || 1;
    return {
      totalRequests: this.metrics.totalRequests,
      successRate: `${((this.metrics.successfulRequests / total) * 100).toFixed(1)}%`,
      errorRate: `${((this.metrics.failedRequests / total) * 100).toFixed(1)}%`,
      topEndpoints: Array.from(this.metrics.endpoints.entries())
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 10)
        .map(([key, stats]) => ({ endpoint: key, ...stats }))
    };
  }
}

// Job queue for batch execution
class BatchJobQueue {
  constructor(database) {
    this.database = database;
    this.jobs = new Map();
    this.queue = [];
    this.processing = false;
  }

  createJob(jobData) {
    const jobId = `batch_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const job = {
      id: jobId,
      status: 'queued',
      createdAt: new Date().toISOString(),
      startedAt: null,
      completedAt: null,
      progress: 0,
      total: jobData.tasks.length,
      tasks: jobData.tasks,
      results: [],
      errors: []
    };

    this.jobs.set(jobId, job);
    this.queue.push(jobId);
    this.processQueue();

    return job;
  }

  async processQueue() {
    if (this.processing || this.queue.length === 0) return;

    this.processing = true;

    while (this.queue.length > 0) {
      const jobId = this.queue.shift();
      const job = this.jobs.get(jobId);

      if (!job) continue;

      job.status = 'processing';
      job.startedAt = new Date().toISOString();

      try {
        for (let i = 0; i < job.tasks.length; i++) {
          const task = job.tasks[i];
          try {
            // Execute task (would call actual executor)
            const result = {
              taskIndex: i,
              status: 'completed',
              result: task.data
            };
            job.results.push(result);
          } catch (error) {
            job.errors.push({
              taskIndex: i,
              error: error.message
});

/* ──────────────────────────────────────────────
   FREE-API ENDPOINTS (DexScreener, CoinGecko, Reddit, Twitter, etc.)
   ────────────────────────────────────────────── */
app.get('/api/free/coingecko', async (req, res) => {
  try {
    const coins = await freeApis.fetchCoingeckoCoins(200);
    res.json({ ok: true, coins });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/free/boosted', async (req, res) => {
  try {
    const coins = await freeApis.fetchBoostedCoins(25);
    res.json({ ok: true, assets: coins });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/free/news', async (req, res) => {
  try {
    const headlines = await freeApis.fetchGoogleNews();
    res.json({ ok: true, headlines });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/free/sentiment', async (req, res) => {
  try {
    const posts = await freeApis.fetchRedditSentiment('crypto');
    res.json({ ok: true, posts });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

app.get('/api/free/twitter', async (req, res) => {
  try {
    const query = req.query.q?.toLowerCase() || 'crypto';
    const tweets = await freeApis.fetchTwitterSentiment(query);
    res.json({ ok: true, tweets });
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});

/* Boosted + Top-25 combined */
app.get('/api/markets/boosted-and-top', async (req, res) => {
  try {
    const result = await freeApis.getBoostedAndTop();
    res.json(result);
  } catch (e) {
    res.json({ ok: false, error: e.message });
  }
});
          }
          job.progress = i + 1;
        }

        job.status = 'completed';
        job.completedAt = new Date().toISOString();
      } catch (error) {
        job.status = 'failed';
        job.completedAt = new Date().toISOString();
        job.errors.push({ global: error.message });
      }
    }

    this.processing = false;
  }

  getJob(jobId) {
    return this.jobs.get(jobId);
  }
}

// ============================================
// INITIALIZE SERVICES
// ============================================

const app = express();
// Behind Render's reverse proxy: trust the first proxy hop so req.ip and
// rate-limit keys use the real client IP (X-Forwarded-For), not the proxy.
app.set('trust proxy', 1);
// Don't advertise the framework.
app.disable('x-powered-by');
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });
const logger = new Logger();
const cache = new CacheLayer();
const requestTracker = new RequestTracker();

// Middleware
// Compression BUFFERS Server-Sent Events — a streaming route would deliver every
// event in one lump at the end, which is exactly the hang we are fixing. Skip
// compression whenever the response is (or declares itself) an event stream.
app.use(compression({
  filter: (req, res) => {
    // P2-4: never buffer already-compressed GLB/WebP responses. A .glb is
    // already meshopt/WebP-compressed; the default `compressible` check
    // already skips model/gltf-binary, but make it explicit so a large
    // (multi-MB) model response can never sit in the compressor's buffer.
    if (/\.glb$/i.test(req.path) || /\.webp$/i.test(req.path)) return false;
    const ct = String(res.getHeader('Content-Type') || '');
    if (ct.includes('text/event-stream')) return false;
    if (String(res.getHeader('X-Accel-Buffering') || '') === 'no') return false;
    if (String(res.getHeader('Cache-Control') || '').includes('no-transform')) return false;
    if (String(req.headers.accept || '').includes('text/event-stream')) return false;
    return compression.filter(req, res);
  }
}));
// Stripe webhook MUST see the raw body for signature verification — register it
// BEFORE express.json() so the JSON parser doesn't consume the body first.
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), require('./stripe-webhook'));
// Sparks/subscription paywall webhook — also raw body, also BEFORE express.json().
app.post('/api/sub-billing/webhook', express.raw({ type: 'application/json' }), require('./sub-billing-webhook'));
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { if (String(req.url || '').startsWith('/api/billing/webhook/')) req.rawBody = Buffer.from(buf); } })); // raw bytes kept for webhook HMACs
// SECURITY (sweep H4): resolve identity ONCE from the verified bearer (Firebase
// ID token / session JWT). In production the raw x-user-id / x-user-email /
// x-telegram-user-id headers are stripped and x-user-id is re-set to the
// verified uid only, so legacy handlers that still read the header can no
// longer be pointed at someone else's account.
app.use(require('./auth-guard').identityContext);
app.use(require('./lib/security/safe-errors').safeErrors());   // sweep M8: no exception text in 5xx bodies in production
// CSRF: cookie-carrying unsafe requests must come from our own origin.
app.use('/api', require('./lib/security/origin-guard').originGuard);
app.use(express.urlencoded({ limit: '2mb', extended: true }));
// Production boot assertion gate: under an incomplete production posture
// (e.g. render.yaml's REQUIRE_AUTH="false"), paid/vault prefixes refuse
// with 503 naming the missing variables (names only); health/public keep
// serving. Inert outside production. Mounted after the raw-body webhooks
// above, which verify their own signatures.
{
  const _posture = prodBoot.evaluateProductionPosture(process.env);
  if (_posture.production && !_posture.ok) {
    console.error('[prod-boot] production posture incomplete — paid/vault routes refused (503). Missing: ' + _posture.missing.join(', '));
  }
  app.use(prodBoot.makeProdGate());
}
// Phase 0 · DID identity — attach req.did/req.didDocument when a did:key is presented
// (X-DID header / Authorization: DID <did> / ?did= / body.did). Never blocks a request.
try { app.use(require('./middleware/did-resolver').didResolverMiddleware); } catch (e) { console.warn('[did] resolver not mounted:', e.message); }
// Never let browsers cache HTML pages — they must always fetch the latest build. (Static assets like
// JS/images still cache normally; those are cache-busted with ?v= query strings.) This stops the
// recurring "it's still broken / showing the old version" problem where a stale cached page is served.
app.use((req, res, next) => {
  if (req.method === 'GET' && (req.path === '/' || req.path.endsWith('.html'))) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

// World page: if the boot bundles are stale (someone forgot node tools/build-dist.cjs), serve the original scripts instead, never old code
app.get('/SHADDAI-WORLD-3D.html', (req, res, next) => { try { res.type('html').send(require('../tools/boot-dist-guard.cjs').worldHtml()); } catch (e) { next(); } });

// DEMO BAR (owner 2026-10-24): the private channel link + tracked-wallet list are handed out only after the members code (9999); 8 tries per IP per 10 min
const _demoTries = new Map();
function _demoGate(req, res) {
  const ip = req.ip || 'x', now = Date.now(), t = _demoTries.get(ip) || { n: 0, at: now };
  if (now - t.at > 600000) { t.n = 0; t.at = now; }
  if (++t.n > 8) { _demoTries.set(ip, t); res.status(429).json({ ok: false }); return false; }
  _demoTries.set(ip, t); if (_demoTries.size > 5000) _demoTries.clear();
  res.set('Cache-Control', 'no-store');
  if (String((req.body && req.body.code) || '') === (process.env.DEMO_CHANNEL_CODE || '9999')) return true;
  res.status(403).json({ ok: false }); return false;
}
app.post('/api/demo/unlock', express.json({ limit: '1kb' }), (req, res) => { if (_demoGate(req, res)) res.json({ ok: true, url: process.env.DEMO_CHANNEL_URL || 'https://t.me/+jiuVgyyQK6ZkY2Rh', bot: process.env.DEMO_BOT_URL || 'https://t.me/+RvXnjjRax6hjMTlh' }); });
app.post('/api/demo/wallets', express.json({ limit: '1kb' }), (req, res) => { if (!_demoGate(req, res)) return;
  res.set('Content-Disposition', 'attachment; filename="shaddai-tracked-wallets.json"'); res.sendFile(path.join(__dirname, 'data', 'tracked-wallets.json')); });

// Security headers + CSP. Mounted BEFORE every static router so static HTML gets them too
// (previously express.static ran first and static pages were served with no CSP at all).
// Scripts: per-request nonce (lib/security/csp-nonce.js stamps every <script> in HTML).
// 'unsafe-inline' stays only as a fallback for pre-CSP2 browsers — any browser that
// understands nonces ignores it. CSP_LEGACY=1 restores the old inline policy if needed.
const _IS_PROD = process.env.NODE_ENV === 'production';
const _CSP_LEGACY = process.env.CSP_LEGACY === '1';
app.use(require('./lib/security/csp-nonce').cspNonce);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: [
        "'self'", "'unsafe-inline'",
        ...(_CSP_LEGACY ? [] : [(req, res) => "'nonce-" + res.locals.cspNonce + "'"]),
        "'wasm-unsafe-eval'",   // WASM only (NOT js eval) — Meshopt/Draco decoders the 3D world's GLB models need WebAssembly.instantiate()
        "https://cdnjs.cloudflare.com",
        "https://unpkg.com",
        "https://s3.tradingview.com",
        "https://s.tradingview.com",
        "https://www.gstatic.com",   // Firebase SDK
        "https://apis.google.com"    // Google / Firebase auth
      ],
      // The dashboard UI is built on inline event handlers (onclick=, onchange=, …).
      // Helmet's default is scriptSrcAttr:'none', which SILENTLY BLOCKS all of them —
      // making buttons/chat/SEND appear "dead". Explicitly allow inline handlers so the
      // existing UI actually works. (Consistent with scriptSrc 'unsafe-inline' above.)
      scriptSrcAttr: ["'unsafe-inline'"],
      connectSrc: [
        "'self'", "wss:", "blob:", "data:",   // blob:/data: → GLTFLoader fetch()es embedded GLB textures via blob URLs

        "https://*.googleapis.com", "https://*.firebaseapp.com",
        ...(_IS_PROD ? [] : ["http://localhost:3000", "ws://localhost:3000",
        "http://localhost:8000", "http://localhost:8001", "http://localhost:8002",
        "http://localhost:8003", "http://localhost:8004", "http://localhost:8005",
        "http://localhost:8008", "http://localhost:8010",
        "http://localhost:11434"]),
        "https://api.github.com",
        "https://api.anthropic.com",
        "https://openrouter.ai",
        "https://api.openai.com",
        "https://generativelanguage.googleapis.com",
        "https://api.telegram.org",
        "https://mainnet.helius-rpc.com",
        "https://api.coinlore.net",
        "https://api.coingecko.com",
        "https://api.dexscreener.com",
        "https://quote-api.jup.ag",
        "https://lite.rpc.solana.com",
        "https://serpapi.com",
        "https://api.elevenlabs.io",
        "https://api.acedata.cloud",
        "https://pollinations.ai",
        "https://image.pollinations.ai",
        "https://api.minimax.chat",
        "https://api.together.xyz",
        "https://api.openweathermap.org",
        "https://newsapi.org",
        // Firebase auth
        "https://www.googleapis.com",
        "https://securetoken.googleapis.com",
        "https://identitytoolkit.googleapis.com",
        "https://shaddai999.firebaseapp.com",
        // SHADDAI Clipper engine (local only — backend/clipper-engine, no hosted deploy)
        ...(_IS_PROD ? [] : ["http://localhost:8787", "http://127.0.0.1:8787"]),
        // Fontshare CSS
        "https://api.fontshare.com"
      ],
      imgSrc: ["'self'", "data:", "blob:", "https:", ...(_IS_PROD ? [] : ["http:"])],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://api.fontshare.com"],
      styleSrcElem: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://api.fontshare.com"],
      fontSrc: ["'self'", "data:", "https://fonts.gstatic.com", "https://api.fontshare.com", "https://cdn.fontshare.com"],
      frameSrc: ["'self'", "https://calendly.com", "https://calendar.google.com", "https://s.tradingview.com",
        "https://shaddai999.firebaseapp.com", "https://accounts.google.com",
        ...(process.env.WORLDS_PLAYER_ORIGIN ? [process.env.WORLDS_PLAYER_ORIGIN] : []),   // optional separate origin for the sandboxed world player
        ...(_IS_PROD ? [] : ["http://localhost:8787"])],
      mediaSrc: ["'self'", "blob:", "data:"],
      workerSrc: ["'self'", "blob:"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'", "https://checkout.stripe.com"],
      frameAncestors: ["'self'"],
      ...(_IS_PROD ? { upgradeInsecureRequests: [] } : {})
    }
  },
  crossOriginEmbedderPolicy: false
}));

// User worlds: strict CSP on the sandboxed player page + CORS for the files it loads (opaque origin). Must run BEFORE express.static.
app.use(require('./routes/worlds-routes').staticGuards());

// Serve MiroFish React app
app.use('/mirofish', express.static(path.join(__dirname, '../public/mirofish'), {
  index: 'index.html',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
  }
}));

// Server-side PIN gate (PAGE_GATE_PIN) for the ZEROX / Pro Signals / Brain pages and their data APIs. Off when unset.
app.use(require('./lib/security/page-gate').middleware());
app.use(express.static(path.join(__dirname, '../public'), {
  index: false,   // don't auto-serve index.html for '/' — the '/' route serves the landing (home.html); '/dashboard' serves the app
  setHeaders: (res, filePath) => {
    // HTML + the service worker must never be cached, so new builds + the kill-switch
    // always reach the browser (a stale sw.js would let a stale worker survive updates).
    if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (/[\\/]dist[\\/]boot-\d+\.[0-9a-f]+\.js$/.test(filePath)) {
      // world boot bundles carry a content hash in the name (tools/build-dist.cjs), so they never go stale
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (/[\\/]assets[\\/]/i.test(filePath)) {
      // P2-4 / wave3 job 1: asset filenames are NOT content-hashed and the
      // client references them by plain path (only a handful carry a manual
      // ?v=), so `immutable` would serve stale models after a re-export.
      // 7-day cache + ETag revalidation instead (Express sends a weak ETag
      // by default; no app.set('etag') override exists in this file).
      // Covers every asset type under /assets/ — previously only
      // glb/webp/png/jpg got a header at max-age=86400, and the terrain
      // height16.bin files (8 MB each) got NO Cache-Control at all, so
      // browsers fell back to heuristic caching on every repeat visit.
      res.setHeader('Cache-Control', 'public, max-age=604800');
    }
  }
}));

// ATHENAEUM lives at athenaeum.html; also exposed at the friendly /academy path
// (and its trailing-slash form) so the academy is easy to link and remember.
// Must sit AFTER the static router so it only catches the bare /academy route.
app.get(['/academy', '/academy/'], (req, res) => {
  res.sendFile(path.join(__dirname, '../public/athenaeum.html'));
});

// SHADDAI Clipper — same-origin gateway to the video-processing engine.
// The clipper runs as a dedicated FFmpeg/Whisper service; this main app exposes
// it at /api/clipper/* (fixing CORS for the clipper UI and keeping one entry
// point). If the engine is down it reports the truth instead of a silent 500.
const CLIPPER_ORIGIN = process.env.CLIPPER_ORIGIN || 'http://127.0.0.1:8787';
app.get('/api/clipper/status', async (req, res) => {
  try {
    const up = await fetch(`${CLIPPER_ORIGIN}/clipper/health`, { signal: AbortSignal.timeout(6000) });
    const body = up.ok ? await up.json() : null;
    res.json({ ok: up.ok, status: up.ok ? 'online' : 'offline', service: 'shaddai-clipper', engine: body });
  } catch (e) {
    res.json({ ok: false, status: 'offline' });
  }
});
// SECURITY (sweep M11): signed-in users only, rate limited; only safe headers are forwarded (no cookies /
// Authorization to the engine) plus the shared engine token; the path cannot climb out of /clipper.
app.use('/api/clipper', require('./auth-guard').softAuth, require('./auth-guard').requireRealUser,
  require('./auth-guard').rateLimit({ windowMs: 60000, max: 40 }), async (req, res) => {
  if (/(^|\/)\.\.(\/|$)|%2e%2e|\\/i.test(req.url)) return res.status(400).json({ ok: false, error: 'bad path' });
  const target = `${CLIPPER_ORIGIN}/clipper${req.url}`;
  const ctype = String(req.headers['content-type'] || '');
  const isMultipart = ctype.includes('multipart/form-data');
  try {
    const headers = { host: new URL(CLIPPER_ORIGIN).host };
    for (const h of ['accept', 'range', 'accept-language']) if (req.headers[h]) headers[h] = req.headers[h];
    if (process.env.CLIPPER_TOKEN) headers['x-clipper-token'] = process.env.CLIPPER_TOKEN;
    headers['x-shaddai-user'] = String(req.userId || '');
    let body;
    if (isMultipart) {
      headers['content-type'] = ctype;
      body = req;
    } else if (!['GET', 'HEAD'].includes(req.method)) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(req.body);
    }
    const up = await fetch(target, {
      method: req.method,
      headers,
      body,
      duplex: isMultipart ? 'half' : undefined,
      signal: AbortSignal.timeout(isMultipart ? 90000 : 25000)
    });
    const buf = Buffer.from(await up.arrayBuffer());
    res.status(up.status);
    if (up.headers.get('content-type')) res.setHeader('Content-Type', up.headers.get('content-type'));
    else if (buf.length) res.setHeader('Content-Type', 'application/json');
    res.send(buf);
  } catch (e) {
    res.status(502).json({ ok: false, error: 'clipper engine unreachable' });
  }
});

// Quick Start generated sites — served with directory-index enabled so a generated
// site is reachable at the pretty URL /sites/<slug>/ . The global static mount above
// sets index:false, so without this a directory request falls through to the SPA
// catch-all and returns the dashboard instead of the generated page.
app.use('/sites', express.static(path.join(__dirname, '../public/sites'), {
    index: 'index.html',
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      }
    }
  }));
// Request tracking middleware
app.use((req, res, next) => {
  const requestId = crypto.randomBytes(8).toString('hex');
  req.id = requestId;
  requestTracker.trackRequest(requestId, req.method, req.path);

  res.on('finish', () => {
    requestTracker.completeRequest(requestId, res.statusCode);
  });

  next();
});

app.use(cors({
  origin: (origin, cb) => {
    // Allow: no origin (same-origin, curl), file:// (string 'null'), localhost/127.0.0.1,
    // this app's OWN deployed origin (*.onrender.com — the dashboard is served same-origin),
    // and any extra origins listed in ALLOWED_ORIGINS (comma-separated).
    // SECURITY (sweep M6): no more *.onrender.com wildcard (any Render app) and,
    // in production, no 'null' / file:// / localhost origins.
    const extra = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (process.env.RENDER_EXTERNAL_URL) { try { extra.push(new URL(process.env.RENDER_EXTERNAL_URL).origin); } catch (_) {} }
    const devOrigin = process.env.NODE_ENV !== 'production' && (origin === 'null'
        || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin || '')
        || String(origin || '').startsWith('file://'));
    if (!origin || devOrigin || extra.includes(origin)) {
      cb(null, true);
    } else {
      // Deny WITHOUT throwing — throwing here escalates to a 500 that breaks EVERY request.
      // Just withhold CORS headers; the browser blocks cross-origin, same-origin still works.
      cb(null, false);
    }
  },
  credentials: false
}));

// SECURITY (found + fixed 2026-09-17): AuthService.initializeFirebase() was
// never called anywhere in this file, only in the separate, unused
// server-production-hardened.js. That meant auth-service.js's module-level
// `db`/`auth` stayed undefined forever, so real email/password login
// (authService.login -> db.collection('users')...) would throw the moment
// anyone tried it -- on top of the wrong-method-name bug fixed above at the
// /api/auth/login route. Non-fatal here (unlike the hardened file's
// process.exit(1)): this server runs plenty of features that don't need
// Firebase (guest mode, the game world, agents), so a missing/misconfigured
// Firebase credential should degrade real-account login, not take the whole
// server down.
try {
  AuthService.initializeFirebase();
  console.log('[auth] Firebase initialized');
} catch (e) {
  console.warn('[auth] Firebase NOT initialized (' + e.message + ') -- email/password login will fail until FIREBASE_PROJECT_ID/FIREBASE_PRIVATE_KEY/FIREBASE_CLIENT_EMAIL are set; guest mode and other features are unaffected.');
}

// Services
const database = new DatabaseReal();
const skillExecutor = new SkillExecutorReal();
const authService = AuthService;
const billingService = BillingService;
const jobWorkflow = new JobWorkflowEngine(database);
const agentInvocation = new AgentInvocationEngine(database);

// Agent definitions
const AGENTS = {
  SHADDAI: { name: 'SHADDAI', role: 'Supreme Orchestrator', port: 8000 },
  NEXUS: { name: 'NEXUS', role: 'Technical Architect', port: 8003 },
  TURTLE: { name: 'TURTLE', role: 'UI/UX & Creative', port: 8004 },
  PIKADON: { name: 'PIKADON', role: 'Security & Compliance', port: 8008 },
  QUILL: { name: 'QUILL', role: 'Writing & Communication', port: 8005 },
  ZEROX: { name: 'ZEROX', role: 'Wealth & Revenue Engine', port: 8001 },
  ORACLE: { name: 'ORACLE', role: 'Research & Intelligence', port: 8002 }
};

// WebSocket connections
const wsConnections = new Map();

// ── SHADDAI multiplayer relay (grafted from mp-server.js — shares this same WS server).
//    Game clients (game.html) speak {t:'hello'|'move'|'region'|'chat'}; the app speaks
//    {action,...}. We route by that and tag game clients on 'hello', relaying player state
//    only among game clients so the pixel-world multiplayer works on this single service. ──
const mpPlayers = new Map(); let mpNextId = 1;
function mpSend(c, s){ if (c.bufferedAmount > 1048576) return; try { c.send(s); } catch(e){} } // slow-client guard: never queue unbounded state
function mpBcast(obj, exceptWs){ const s = JSON.stringify(obj);
  for (const c of wss.clients){ if (c !== exceptWs && c.readyState === WebSocket.OPEN && c.__isGame){ mpSend(c, s); } } }
// FPS/scale lane 2026-12-02: move state only matters to players in the same region
// (the client renders/counts same-region remotes only), so scope move broadcasts by
// region instead of fanning every 12.5 Hz move out to every connected player.
function mpBcastRegion(obj, region, exceptWs){ const s = JSON.stringify(obj);
  for (const c of wss.clients){ if (c !== exceptWs && c.readyState === WebSocket.OPEN && c.__isGame){ const p = mpPlayers.get(c.__mpid); if (p && p.region === region) mpSend(c, s); } } }

wss.on('connection', (ws, req) => {
  const clientId = crypto.randomBytes(8).toString('hex');
  wsConnections.set(clientId, ws);
  logger.info('WEBSOCKET', `Client connected: ${clientId}`);

  // multiplayer: hand this connection an id + the current game roster (ignored by app clients)
  const mpid = 'mp' + (mpNextId++); ws.__mpid = mpid;
  try { ws.send(JSON.stringify({ t:'welcome', id: mpid }));
        for (const [, pl] of mpPlayers) ws.send(JSON.stringify({ t:'state', ...pl })); } catch(e){}

  ws.on('message', (message) => {
    let data; try { data = JSON.parse(message); } catch (error) { try { ws.send(JSON.stringify({ error: 'Invalid message format' })); } catch(_){} return; }
    if (data && data.t) {   // ── game (pixel-world) relay message ──
      const t = data.t;
      if (t === 'hello') { ws.__isGame = true; mpPlayers.set(mpid, { id:mpid, name:String(data.name||'Traveler').slice(0,16), region:data.region||null, col:(data.col|0)||30, row:(data.row|0)||30, anim:'idle', rig:data.rig||null }); mpBcast({ t:'state', ...mpPlayers.get(mpid) }, ws); }
      else if (t === 'move') { const pl = mpPlayers.get(mpid); if (pl) { const regionChanged = data.region && data.region !== pl.region; const unchanged = !regionChanged && pl.col === data.col && pl.row === data.row && pl.anim === data.anim; pl.col=data.col; pl.row=data.row; pl.anim=data.anim; if (data.region) pl.region=data.region; if (!unchanged) { if (regionChanged) mpBcast({ t:'state', ...pl }, ws); else mpBcastRegion({ t:'state', ...pl }, pl.region, ws); } } }
      else if (t === 'region') { const pl = mpPlayers.get(mpid); if (pl) { pl.region=data.region; mpBcast({ t:'state', ...pl }, ws); } }
      else if (t === 'chat') { const pl = mpPlayers.get(mpid); const text=String(data.text||'').slice(0,200); if (pl && text) mpBcast({ t:'chat', id:mpid, name:pl.name, region:pl.region, text }); }
      return;
    }
    try { handleWebSocketMessage(clientId, data, ws); } catch (error) { try { ws.send(JSON.stringify({ error: 'Invalid message format' })); } catch(_){} }
  });

  ws.on('close', () => {
    wsConnections.delete(clientId);
    if (mpPlayers.has(mpid)) { mpPlayers.delete(mpid); mpBcast({ t:'leave', id: mpid }); }
    logger.info('WEBSOCKET', `Client disconnected: ${clientId}`);
  });

  ws.on('error', (error) => {
    logger.error('WEBSOCKET', `Error with client ${clientId}`, { error: error.message });
  });
});

function broadcastUpdate(type, data) {
  const message = JSON.stringify({
    type,
    timestamp: new Date().toISOString(),
    data
  });

  for (const ws of wsConnections.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(message);
    }
  }
}

function handleWebSocketMessage(clientId, data, ws) {
  const { action, payload } = data;

  switch (action) {
    case 'subscribe':
      ws.send(JSON.stringify({
        type: 'subscribed',
        channel: payload.channel,
        clientId
      }));
      break;

    case 'ping':
      ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
      break;

    default:
      ws.send(JSON.stringify({ error: 'Unknown action' }));
  }
}

// ============================================
// HEALTH & STATUS
// ============================================

// x402 payment discovery (HTTP 402 micropayments — primary rail; free unless X402_ENABLED)
app.get('/.well-known/x402.json', (req, res) => res.json(require('./lib/x402').discovery()));

// MCP discovery — lets ACP clients (Virtuals, other agents) find ZEROX's tool
// surface + wallets without a manual manifest. READ-ONLY: identity + public
// wallet addresses only, never the VIRTUALS_API_KEY or any secret.
app.get('/.well-known/mcp.json', (req, res) => res.json(require('./lib/virtuals-discovery').manifest()));

// ===== CITY ROUTES — Phase A =====
app.get('/api/city/plots', (req, res) => {
  const plots = Array.from({length: 30}, (_, i) => ({
    id: 'plot-founders-' + i, slot: i,
    col: 6 + (i % 10) * 5, row: 4 + ((i / 10) | 0) * 5,
    district: 'agentcity', rate: 0.5,
  }));
  res.json({ plots });
});
// SECURITY (sweep C8): identity from the verified session only, idempotency
// key from the client (so a retry can't double-charge and a replay can't be
// looped with a time-based key), and a real error when the spend fails.
app.post('/api/city/signal-drop', require('./auth-guard').softAuth, require('./auth-guard').requireUser, express.json({ limit: '2kb' }), async (req, res) => {
  const userId = req.userId;
  const idem = String(req.get('idempotency-key') || (req.body && req.body.idempotencyKey) || '');
  if (!/^[A-Za-z0-9_\-:.]{8,100}$/.test(idem)) return res.status(400).json({ ok: false, error: 'Idempotency-Key header (8-100 chars) required' });
  try {
    const econ = require('./economy-service').getDefault();
    const r = await econ.spend(userId, 50, 'Signal rescue taxi fee', 'signal-drop:' + userId + ':' + idem);
    res.json({ ok: true, deducted: 50, replayed: !!r.replayed });
  } catch (err) {
    const insufficient = err && err.name === 'InsufficientFundsError';
    res.status(insufficient ? 402 : 400).json({ ok: false, error: insufficient ? 'not enough Sparks' : 'could not complete the drop' });
  }
});
// ===== END CITY ROUTES =====

app.get('/api/health', (req, res) => {
  const health = {
    status: 'operational',
    version: require('./package.json').version,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: {
      used: (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2) + ' MB',
      total: (process.memoryUsage().heapTotal / 1024 / 1024).toFixed(2) + ' MB'
    },
    cache: cache.stats(),
    services: {
      agents: 'online',
      database: 'online',
      skillExecutor: 'online',
      websocket: wsConnections.size + ' connections'
    }
  };

  cache.set('health', health, 5000);
  res.json(health);
});

// Memory tracker — RSS (what Render actually limits) sampled every minute.
const memTracker = require('./lib/mem-tracker');
memTracker.start({
  onCritical: () => cache.clear(),
  // Telegram DM at every 20% step of the memory limit (needs TELEGRAM_BOT_TOKEN + OWNER_TG_CHAT_ID).
  onBand: (band, m, dir) => {
    console.log(`[mem] band ${band}% (${dir}) — RSS ${m.rssMB} MB / ${m.limitMB} MB`);
    const chat = process.env.OWNER_TG_CHAT_ID;
    if (!chat) return;
    const icon = band >= 80 ? '🔴' : band >= 60 ? '🟠' : band >= 40 ? '🟡' : '🟢';
    const verb = dir === 'down' ? 'dropped to' : dir === 'start' ? 'started at' : 'crossed';
    const top = require('./lib/ops-registry').list().filter(x => x.running).sort((a, b) => b.estimatedMB - a.estimatedMB).slice(0, 3)
      .map(x => `${x.label} ~${x.estimatedMB}MB`).join(', ');
    require('./telegram-core').send(chat, `${icon} <b>SHADDAI memory ${verb} ${band}%</b>
RSS ${m.rssMB} / ${m.limitMB} MB (${m.percent}%) · heap ${m.heapUsedMB} MB
Biggest: ${top || 'n/a'}
Manage: /ops.html`).catch(() => {});
  },
});
app.get('/api/memory', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(memTracker.snapshot({ points: Math.min(500, parseInt(req.query.points, 10) || 120) }));
});

// Service list + toggles. Reading is open (no secrets); changing needs x-admin-token = ADMIN_TOKEN.
const opsReg = require('./lib/ops-registry');
const opsAdmin = (req, res, next) => {
  const tok = process.env.ADMIN_TOKEN;
  if (!tok) return res.status(503).json({ ok: false, error: 'ADMIN_TOKEN not set on server — toggles disabled' });
  if (req.headers['x-admin-token'] !== tok) return res.status(403).json({ ok: false, error: 'bad admin token' });
  next();
};
app.get('/api/ops/services', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const services = opsReg.list();
  res.json({ ok: true, limitMB: memTracker.LIMIT_MB, services, estimatedTotalMB: +services.reduce((a, x) => a + (x.running ? x.estimatedMB : 0), 0).toFixed(1), memory: memTracker.snapshot({ points: 1 }).current });
});
app.post('/api/ops/services/:id', express.json(), opsAdmin, (req, res) => {
  const r = opsReg.setEnabled(req.params.id, req.body && req.body.enabled !== false);
  res.status(r.ok ? 200 : 404).json(r);
});
app.post('/api/ops/restart', opsAdmin, (req, res) => {
  res.json({ ok: true, note: 'restarting — Render relaunches the process in ~30-60s' });
  setTimeout(() => process.exit(0), 500);
});

// Game-dev library — TURTLE + MCP users search skills/docs/templates from the ingested repos.
const gamedevLib = require('./lib/gamedev-library');
opsReg.hook('gamedev-library', (on) => gamedevLib.setOff(!on));
if (!opsReg.enabled('gamedev-library')) gamedevLib.setOff(true);
const gdWrap = (fn) => (req, res) => {
  try { res.set('Cache-Control', 'no-store'); res.json(Object.assign({ ok: true }, fn(req))); }
  catch (e) { res.status(/switched off/.test(e.message) ? 503 : 500).json({ ok: false, error: e.message }); }
};
app.get('/api/gamedev/sources', (req, res) => res.json(Object.assign({ ok: true }, gamedevLib.stats())));
app.get('/api/gamedev/search', gdWrap((req) => {
  const q = String(req.query.q || '').slice(0, 300);
  if (!q) throw new Error('q required');
  const results = gamedevLib.search(q, { source: req.query.source, kind: req.query.kind, k: parseInt(req.query.k, 10) || 6 });
  return { query: q, count: results.length, results };
}));
app.get('/api/gamedev/doc', gdWrap((req) => {
  const d = gamedevLib.get(String(req.query.id || ''));
  if (!d) throw new Error('not found');
  return { doc: d };
}));
app.get('/api/gamedev/list', gdWrap((req) => ({ items: gamedevLib.list({ source: req.query.source, kind: req.query.kind }) })));

// One-glance ops check: memory + TG signals freshness + MCP bridge.
app.get('/api/ops/status', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const mem = memTracker.snapshot({ points: 1 });
  let tg = { ok: false };
  try {
    const rows = require('./telegram-pnl').callsJson({ limit: 2000 });
    const last = rows[0];
    const dayAgo = Date.now() - 86400000;
    tg = {
      ok: !!last && Date.now() - last.ts < 6 * 3600000, // stale if no call in 6h
      lastCallAt: last ? new Date(last.ts).toISOString() : null,
      lastCallAgeMin: last ? Math.round((Date.now() - last.ts) / 60000) : null,
      callsLast24h: rows.filter((c) => (c.ts || 0) >= dayAgo).length,
      totalCalls: rows.length,
    };
  } catch (e) { tg = { ok: false, error: String((e && e.message) || e) }; }
  let mcp = { ok: false };
  try {
    const bp = path.join(__dirname, 'mcp-server-rag.js');
    mcp = { ok: require('fs').existsSync(bp), bridge: 'mcp-server-rag.js' };
  } catch (e) { mcp = { ok: false, error: String((e && e.message) || e) }; }
  res.json({
    ok: mem.level !== 'critical' && tg.ok && mcp.ok,
    memory: { level: mem.level, rssMB: mem.current.rssMB, limitMB: mem.limitMB, percent: mem.percentOfLimit, peakMB: mem.peak.rssMB, trendMBPerHour: mem.trendMBPerHour },
    tgSignals: tg,
    mcp,
    uptimeSec: mem.uptimeSec,
    timestamp: mem.timestamp,
  });
});

// MCP + RAG status — powers the landing page MCP/RAG section (also handy for
// verifying the bridge + knowledge bases are ready for Claude Desktop/Code).
// Cached: the KB stats read several MB of JSON, so don't recompute per hit.
app.get('/api/mcp/status', (req, res) => {
  const cached = cache.get('mcpStatus');
  if (cached) return res.json(cached);

  const fsx = require('fs');
  const pathx = require('path');
  const bridgePath = pathx.join(__dirname, 'mcp-server-rag.js');
  const bridge = fsx.existsSync(bridgePath);
  let bridgeVersion = null;
  if (bridge) {
    const m = /const VERSION = '([^']+)'/.exec(fsx.readFileSync(bridgePath, 'utf8'));
    bridgeVersion = m ? m[1] : null;
  }

  // Per-agent RAG knowledge base stats (docs, chars, source names — trimmed).
  const agents = ['SHADDAI', 'NEXUS', 'ZEROX', 'ORACLE', 'TURTLE', 'QUILL', 'PIKADON'];
  const kbs = [];
  let totalChars = 0;
  try {
    const rag = require('./rag-index');
    for (const id of agents) {
      const ns = 'kb_' + id.toLowerCase();
      let docs = [];
      try { docs = rag.listUserDocs(ns) || []; } catch (_) {}
      let chars = 0;
      try {
        const p = pathx.join(__dirname, 'data', 'rag', ns, 'docs.json');
        if (fsx.existsSync(p)) {
          const parsed = JSON.parse(fsx.readFileSync(p, 'utf8'));
          chars = (parsed || []).reduce((s, d) => s + (d.text ? d.text.length : 0), 0);
        }
      } catch (_) {}
      totalChars += chars;
      const chunks = docs.reduce((s, d) => s + (d.chunks || 0), 0);
      kbs.push({
        agent: id, kb: ns, docs: docs.length, chunks, chars,
        sources: docs.slice(0, 8).map(d => d.name),
      });
    }
  } catch (e) {
    kbs.push({ error: String((e && e.message) || e) });
  }

  // Connected MCP servers (filesystem/fetch/memory + any disabled ones).
  let mcpServers = null;
  try {
    const mcp = require('./mcp-client');
    const servers = mcp.listServers ? mcp.listServers() : [];
    mcpServers = (servers || []).map(s => ({
      id: s.id,
      transport: s.transport,
      disabled: !!s.disabled,
      status: s.status || 'unknown',
      tools: s.toolCount || 0,
    }));
  } catch (_) {}

  const out = {
    ok: true,
    status: bridge ? 'ready' : 'missing-bridge',
    bridge: { file: bridgePath, exists: bridge, version: bridgeVersion },
    agents: kbs,
    totals: { kbChars: totalChars, kbMB: +(totalChars / 1048576).toFixed(2), kbChunks: kbs.reduce((s,a)=>s+(a.chunks||0),0), kbDocs: kbs.reduce((s,a)=>s+(a.docs||0),0) },
    mcpServers,
    mcpClientLoaded: mcpServers !== null,
    timestamp: new Date().toISOString(),
  };
  cache.set('mcpStatus', out, 30000); // 30s TTL — fresh enough for a status panel
  res.json(out);
});

// Gated download of the private SHADDAI MCP package (full engine closure).
// Query param ?code= unlocks it — defaults to the landing page's gate phrase.
// The zip is built by backend/build-mcp-package.js.
app.get('/api/mcp/package', (req, res) => {
  const zip = path.join(__dirname, 'shaddai-mcp-dist.zip');
  if (!fs.existsSync(zip)) {
    return res.status(404).json({ ok: false, error: 'Package not built yet. Run `node build-mcp-package.js` in backend/.' });
  }
  const gate = process.env.MCP_PACKAGE_CODE || 'ASCEND-MCP';
  const code = String(req.query.code || '').trim();
  if (code !== gate) {
    return res.status(403).json({ ok: false, error: 'Enter the gate passphrase to download the SHADDAI MCP package.' });
  }
  res.download(zip, 'shaddai-mcp.zip');
});

// Cloud RAG search — semantic search over all 7 agent knowledge bases (or one).
// Powers the brain page's live search + cross-talk when no local brain server runs.
// Post: { q: string, agent?: string, topK?: number }
app.post('/api/mcp/search', express.json(), (req, res) => {
  try {
    const q = String((req.body && (req.body.q || req.body.query)) || '').trim();
    if (!q) return res.status(400).json({ ok: false, error: 'q required' });
    const topK = Math.max(1, Math.min(10, parseInt(req.body.topK, 10) || 3));
    const rag = require('./rag-index');
    const all = ['SHADDAI', 'NEXUS', 'ZEROX', 'ORACLE', 'TURTLE', 'QUILL', 'PIKADON'];
    const agents = req.body.agent ? [String(req.body.agent).toUpperCase()] : all;
    const perAgent = [];
    let total = 0;
    for (const id of agents) {
      try {
        const hits = rag.searchUser('kb_' + id.toLowerCase(), q, topK) || [];
        if (hits.length) total++;
        perAgent.push({
          agent: id,
          docs: hits.length,
          results: hits.map(r => ({
            source: r.docName, chunk: String(r.chunkText || '').slice(0, 300), score: +r.score.toFixed(4),
            kind: /^DIGEST_|^MASTERY_/.test(r.docName || '') ? 'digest' : 'transcript',
            timeLabel: r.timeLabel || null, tsEstimate: !!r.tsEstimate, deepLink: r.deepLink || null,
          })),
        });
      } catch (_) { perAgent.push({ agent: id, docs: 0, results: [] }); }
    }
    const totalDocs = perAgent.reduce((s, a) => s + a.docs, 0);
    res.json({ ok: true, q, agents_resonating: total, total_docs: totalDocs, results: perAgent });
  } catch (e) {
    res.status(500).json({ ok: false, error: String((e && e.message) || e) });
  }
});

app.get('/api/status', (req, res) => {
  const cached = cache.get('status');
  if (cached) {
    return res.json(cached);
  }

  // Defensive: any single failing metric used to 500 the whole endpoint. Wrap each
  // sub-call so /api/status always returns something (used by uptime monitors).
  const safe = (fn, fb) => { try { return fn(); } catch (_) { return fb; } };
  const status = {
    server: 'running',
    agents: safe(() => Object.entries(AGENTS).map(([key, agent]) => ({
      name: agent.name,
      role: agent.role,
      status: 'available'
    })), []),
    executionStats: safe(() => database.getStatistics(), {}),
    requestMetrics: safe(() => requestTracker.getMetrics(), {}),
    cacheStats: safe(() => cache.stats(), {}),
    websockets: safe(() => wsConnections.size, 0),
    batchJobs: safe(() => ({
      queued: batchQueue.queue.length,
      processing: batchQueue.processing,
      total: batchQueue.jobs.size
    }), {})
  };

  cache.set('status', status, 10000);
  res.json(status);
});

// ============================================
// EXTERNAL APIs - OLLAMA, DEX, MARKETS
// ============================================

app.get('/api/apis/health', async (req, res) => {
  try {
    const status = await externalAPIs.checkAPIs();
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── PROVIDER HEALTH + PIPELINE + LEARNING (admin) ──────────────────────────
app.get('/api/providers/status', (req, res) => {
  try {
    const providers = require('./providers');
    const tokenDb = require('./token-db');
    const pipeline = require('./pipeline');
    res.json({
      providers: providers.status(),
      cache: providers.cacheStats(),
      pipeline: pipeline.getStats(),
      candidates: pipeline.getCandidates(),
      learning: tokenDb.getLearning(),
      stats: tokenDb.historicalStats(),
      overlap: Object.fromEntries(
        Object.entries(tokenDb.getSnapshots())
          .filter(([, v]) => v.sources && Object.keys(v.sources).length >= 2)
          .map(([k, v]) => [k, { name: v.name, symbol: v.symbol, sources: Object.keys(v.sources), lastSeen: v.lastSeen }])
      ),
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/providers/health', (req, res) => {
  try {
    const providers = require('./providers');
    const rows = providers.status();
    res.json({ providers: rows, chips: require('./lib/provider-health-chips').buildHealthChips(rows), cache: providers.cacheStats() });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/providers/learning', (req, res) => {
  try {
    const tokenDb = require('./token-db');
    const learning = tokenDb.analyzeOutcomes();
    const failures = tokenDb.analyzeFailures();
    const autotune = tokenDb.autoTune();
    res.json({ learning, stats: tokenDb.historicalStats(), weights: tokenDb.getWeights(), failures, autotune });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/providers/failures', (req, res) => {
  try {
    const tokenDb = require('./token-db');
    res.json(tokenDb.getFailures());
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/providers/autotune', (req, res) => {
  try {
    const tokenDb = require('./token-db');
    res.json(tokenDb.getAutoTune());
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/providers/overlap', (req, res) => {
  try {
    const tokenDb = require('./token-db');
    const snaps = tokenDb.getSnapshots();
    const overlap = {};
    for (const [mint, s] of Object.entries(snaps)) {
      if (s.sources && Object.keys(s.sources).length >= 2) {
        overlap[mint] = { name: s.name, symbol: s.symbol, sources: Object.keys(s.sources), fdv: s.entryFdv, lastSeen: s.lastSeen };
      }
    }
    res.json({ overlap, count: Object.keys(overlap).length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/providers/reset-circuit', requireAdmin, (req, res) => {
  try {
    const { name } = req.body;
    const providers = require('./providers');
    if (name) { providers.resetCircuit(name); res.json({ ok: true, reset: name }); }
    else { res.status(400).json({ error: 'provider name required' }); }
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/ollama/generate', softAuth, async (req, res) => {
  try {
    if (!req.userId || req.userId === 'local' || req.userId === 'anon' || req.userId === 'guest' || !(req.isAuthenticated || req.tokenVerified)) {
      return res.status(401).json({ error: 'Sign in to use ollama generate.' });
    }
    const { prompt, model } = req.body;
    if (!prompt) return res.status(400).json({ error: 'prompt required' });
    const response = await externalAPIs.callOllama(prompt, model);
    res.json({ response });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/ollama/models', async (req, res) => {
  try {
    const models = await externalAPIs.listOllamaModels();
    res.json({ models });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dexscreener/search', async (req, res) => {
  try {
    const query = req.query.q || req.query.token || req.query.query;
    if (!query) return res.status(400).json({ error: 'q parameter required' });
    const data = await externalAPIs.getDexScreenerData(query);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/dexscreener/pairs/:chainId/:token', async (req, res) => {
  try {
    const { chainId, token } = req.params;
    const data = await externalAPIs.getDexScreenerPairs(chainId, token);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/coingecko/price/:coin', async (req, res) => {
  try {
    const { coin } = req.params;
    const data = await externalAPIs.getCoinGeckoPrice(coin);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/coingecko/market/:coin', async (req, res) => {
  try {
    const { coin } = req.params;
    const data = await externalAPIs.getCoinGeckoMarketData(coin);
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/helius/balance/:wallet', async (req, res) => {
  try {
    const { wallet } = req.params;
    const balance = await externalAPIs.getHeliusBalance(wallet);
    res.json({ balance, wallet });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/helius/tokens/:wallet', async (req, res) => {
  try {
    const { wallet } = req.params;
    const tokens = await externalAPIs.getHeliusTokenAccounts(wallet);
    res.json({ tokens, wallet });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/polymarket/markets', async (req, res) => {
  try {
    const data = await externalAPIs.getPolymarketMarkets();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/polymarket/prices', async (req, res) => {
  try {
    const data = await externalAPIs.getPolymarketPrices();
    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ── Markets data routes — all free public APIs, no keys required ─────────────
// Shared fetch helper with 10s timeout and basic caching
const _mktCache = new Map();
async function _mktFetch(url, ttl = 60000) {
  const c = _mktCache.get(url);
  if (c && Date.now() - c.ts < ttl) return c.data;
  const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'SHADDAI/1.0' } });
  if (!r.ok) throw new Error(`${r.status} from ${url}`);
  const data = await r.json();
  _mktCache.set(url, { data, ts: Date.now() });
  return data;
}

// Crypto prices — CoinGecko free tier, no key
app.get('/api/markets/crypto', async (req, res) => {
  try {
    const ids = (req.query.ids || 'bitcoin,ethereum,solana,chainlink,dogecoin').slice(0, 200);
    const d = await _mktFetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids}&order=market_cap_desc&per_page=20&page=1&sparkline=false&price_change_percentage=24h,7d`, 90000);
    res.json({ ok: true, coins: d });
  } catch (e) { res.json({ ok: false, coins: [], error: String(e.message) }); }
});

// Global crypto market — CoinGecko (falls back to CoinPaprika when rate-limited)
app.get('/api/markets/global', async (req, res) => {
  try {
    const d = await _mktFetch('https://api.coingecko.com/api/v3/global', 120000);
    res.json({ ok: true, data: d.data });
  } catch (e1) {
    try {
      const cp = await _mktFetch('https://api.coinpaprika.com/v1/global', 120000);
      res.json({
        ok: true,
        data: {
          total_market_cap: { usd: cp.market_cap_usd },
          total_volume: { usd: cp.volume_24h_usd },
          market_cap_percentage: { btc: cp.bitcoin_dominance_percentage || 0, eth: 0 },
        },
      });
    } catch (e2) { res.json({ ok: false, data: null, error: String(e2.message) }); }
  }
});

// Trending coins — CoinGecko
app.get('/api/markets/trending', async (req, res) => {
  try {
    const d = await _mktFetch('https://api.coingecko.com/api/v3/search/trending', 120000);
    const coins = (d.coins || []).map(c => c.item);
    res.json({ ok: true, data: { coins }, coins });
  } catch (e) { res.json({ ok: false, data: { coins: [] }, coins: [], error: String(e.message) }); }
});

// Fear & Greed Index — Alternative.me (free, no key)
app.get('/api/markets/fear-greed', async (req, res) => {
  try {
    const d = await _mktFetch('https://api.alternative.me/fng/?limit=8&format=json', 300000);
    const latest = d.data && d.data[0];
    const prev = d.data && d.data[1];
    res.json({
      ok: true,
      value: latest ? parseInt(latest.value) : null,
      label: latest ? latest.value_classification : null,
      prev: prev ? parseInt(prev.value) : null,
      ts: latest ? latest.timestamp : null,
      data: (d.data || []).map(x => ({ value: parseInt(x.value), value_classification: x.value_classification, timestamp: x.timestamp })),
    });
  } catch (e) { res.json({ ok: false, value: null, data: [], error: String(e.message) }); }
});

// Forex rates — Frankfurter.app (free, no key, ECB data)
app.get('/api/markets/forex', async (req, res) => {
  try {
    const d = await _mktFetch('https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY,AUD,CAD,CHF', 300000);
    const pairs = Object.entries(d.rates || {}).map(([sym, rate]) => ({ sym: 'USD/' + sym, rate: +rate.toFixed(5), change24h: 0 }));
    res.json({ ok: true, pairs });
  } catch (e) { res.json({ ok: false, pairs: [], error: String(e.message) }); }
});

// Stock quotes — free Yahoo Finance unofficial (no key)
app.get('/api/markets/stocks', async (req, res) => {
  try {
    const symbols = (req.query.symbols || 'SPY,QQQ,NVDA,TSLA,AAPL,MSFT,AMZN').split(',').slice(0, 10).map(s => encodeURIComponent(s.trim())).join(',');
    const d = await _mktFetch(`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${symbols}`, 60000);
    const quotes = ((d.quoteResponse && d.quoteResponse.result) || []).map(q => ({
      symbol: q.symbol, name: q.shortName || q.longName || q.symbol,
      price: q.regularMarketPrice, change: q.regularMarketChange, changePct: q.regularMarketChangePercent,
      open: q.regularMarketOpen, high: q.regularMarketDayHigh, low: q.regularMarketDayLow, volume: q.regularMarketVolume,
    }));
    res.json({ ok: true, quotes });
  } catch (e) { res.json({ ok: false, quotes: [], error: String(e.message) }); }
});

// DexScreener hot pairs — token profiles (the /boosted endpoint returns null)
app.get('/api/markets/dex-hot', async (req, res) => {
  try {
    const chain = req.query.chain || 'solana';
    const raw = await _mktFetch('https://api.dexscreener.com/token-profiles/latest/v1', 60000);
    const list = Array.isArray(raw) ? raw : (raw.profiles || []);
    const pairs = list
      .filter(p => !chain || p.chainId === chain)
      .slice(0, 20)
      .map(p => ({
        symbol: p.symbol || p.name || '',
        tokenAddress: p.tokenAddress || '',
        description: p.description || p.name || '',
        icon: p.icon || p.image || '',
        links: p.links || [],
        url: p.url || '',
        chain: p.chainId || chain,
      }));
    res.json({ ok: true, data: pairs, pairs });
  } catch (e) { res.json({ ok: false, data: [], pairs: [], error: String(e.message) }); }
});

// Jupiter token prices (Solana DEX aggregator) — free public API (v3)
const JUP_MINTS = {
  'SOL': 'So11111111111111111111111111111111111111112',
  'USDC': 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'BONK': 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  'WIF': 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
};
app.get('/api/markets/jupiter', async (req, res) => {
  try {
    const map = { ...JUP_MINTS };
    const ids = (req.query.ids || '').split(',').filter(Boolean);
    ids.forEach((m, i) => { if (!Object.values(map).includes(m)) map['T' + i] = m; });
    const mints = Object.values(map).join(',');
    const d = await _mktFetch(`https://api.jup.ag/price/v3?ids=${mints}`, 30000);
    const out = {};
    Object.entries(map).forEach(([sym, mint]) => {
      const v = d[mint];
      if (v) out[sym] = { price: v.usdPrice != null ? v.usdPrice : v.price, priceChange24h: v.priceChange24h || 0 };
    });
    res.json({ ok: true, data: { data: out } });
  } catch (e) { res.json({ ok: false, data: { data: {} }, error: String(e.message) }); }
});

// Solana network stats — free public RPC (falls back across endpoints)
app.get('/api/network/solana', async (req, res) => {
  const rpcs = [process.env.HELIUS_RPC_URL, 'https://api.mainnet-beta.solana.com', 'https://solana.publicnode.com'].filter(Boolean);
  const body = (id, method, params) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
  let tps = null, slot = null, circulatingSupply = null;
  for (const rpc of rpcs) {
    try {
      const [perfRes, slotRes, supplyRes] = await Promise.allSettled([
        fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(1, 'getRecentPerformanceSamples', [1]), signal: AbortSignal.timeout(15000) }),
        fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(2, 'getSlot', []), signal: AbortSignal.timeout(15000) }),
        fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body(3, 'getSupply', [{ commitment: 'finalized' }]), signal: AbortSignal.timeout(15000) }),
      ]);
      if (perfRes.status === 'fulfilled' && perfRes.value.ok) {
        const pj = await perfRes.value.json(); const s = pj.result && pj.result[0];
        if (s) tps = Math.round(s.numTransactions / s.samplePeriodSecs);
      }
      if (slotRes.status === 'fulfilled' && slotRes.value.ok) {
        const sj = await slotRes.value.json(); slot = sj.result;
      }
      if (supplyRes.status === 'fulfilled' && supplyRes.value.ok) {
        const sj = await supplyRes.value.json(); circulatingSupply = sj.result && sj.result.value && sj.result.value.circulating;
      }
      if (tps !== null || slot !== null) break;
    } catch (_) { continue; }
  }
  res.json({ ok: tps !== null || slot !== null, data: { tps, slot, circulatingSupply } });
});

// ── MiroFish LLM swarm simulation — runs on Render when localhost:5001 unavailable ─
// POST { token, scenario, numAgents, rounds, platform }
// Returns structured swarm prediction via LLM chain
app.post('/api/mirofish/simulate', express.json(), async (req, res) => {
  try {
    const { token = 'SOL', scenario = 'market rally', numAgents = 30, platform = 'twitter' } = req.body || {};
    const tok = String(token).slice(0, 20).replace(/[<>]/g, '');
    const scen = String(scenario).slice(0, 200).replace(/[<>]/g, '');

    const llmProxy = require('./llm-proxy-routes');
    const callLLM = llmProxy._callLLM || null;

    // Build swarm agent personas and ask each one
    const roles = ['Whale Tracker', 'Degen Trader', 'Technical Analyst', 'Fundamentals Researcher', 'Sentiment Reader', 'Risk Manager', 'Market Maker'];
    const selected = roles.slice(0, Math.min(7, Math.max(3, Math.round(numAgents / 7))));

    const systemPrompt = `You are a swarm of crypto market prediction agents analyzing "${tok}" given the scenario: "${scen}" on ${platform}.
Respond ONLY with valid JSON in this exact shape:
{
  "consensus": "bull" | "bear" | "neutral",
  "confidence": 0-100,
  "summary": "2-sentence market outlook",
  "agents": [
    { "role": "string", "stance": "bull"|"bear"|"neutral", "strength": 0-100, "reasoning": "1 sentence" }
  ],
  "price_target": "short directional phrase e.g. +15-30% in 7d",
  "risk": "low"|"medium"|"high",
  "key_factors": ["factor1", "factor2", "factor3"]
}
Generate exactly ${selected.length} agents with roles: ${selected.join(', ')}. Base your analysis on real crypto market dynamics.`;

    const llmRes = await fetch(`${req.protocol}://${req.get('host')}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: `Analyze ${tok}: ${scen}`, systemPrompt, agent: 'zerox', format: 'json' }),
      signal: AbortSignal.timeout(30000),
    });
    const llmData = await llmRes.json();
    if (!llmRes.ok) throw new Error(llmData.error || 'LLM chat failed HTTP ' + llmRes.status);
    const text = String(llmData.response || llmData.content || llmData.message || '').trim();

    // Extract JSON from LLM response (handles markdown fences + trailing prose)
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const src = (fenced && fenced[1]) || text;
    const start = src.indexOf('{');
    if (start < 0) throw new Error('LLM did not return valid JSON');
    let depth = 0, inStr = false, esc = false, parsed = null;
    for (let i = start; i < src.length; i++) {
      const ch = src[i];
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { try { parsed = JSON.parse(src.slice(start, i + 1)); } catch (_) { parsed = null; } break; } }
    }
    if (!parsed) throw new Error('LLM did not return valid JSON');

    res.json({ ok: true, token: tok, scenario: scen, platform, numAgents: selected.length, result: parsed, source: 'llm-swarm', provider: llmData.provider || 'cloud' });
  } catch (e) {
    res.status(500).json({ ok: false, error: String((e && e.message) || e) });
  }
});

// ── PNL image generator — themed ZEROX art for Shaddai Signals PNL cards ─
try { app.use('/api/pnl', require('./pnl-image')); console.log('[prod] PNL image generator mounted'); }
catch (e) { console.warn('[prod] pnl-image failed:', e.message); }

// ── Pro trading signals — backs the pro-signals page (PIW-gated client-side).
// Source = the live Telegram PNL tracker (backend/data/tg-calls.json). Same-origin,
// no key (registration + access control lives on the page itself). 1s response cache
// so the heavily-polled feed never re-reads the JSON file per hit.
// ── DexScreener token-image enrichment (server-side → no browser CORS) ────
// The pro-signals terminal used to fetch DexScreener images client-side, which
// is CORS-blocked in browsers → every card fell back to a letter avatar. Here
// the server resolves images once and caches them, so cards finally show logos.
const _imgCache = new Map();   // mint -> imageUrl
async function _dexTokenImages(mints) {
  const out = {};
  const need = mints.filter(m => m && !_imgCache.has(m));
  if (need.length) {
    try {
      const r = await axios.get(
        'https://api.dexscreener.com/latest/dex/tokens/' + need.slice(0, 30).join(','),
        { timeout: 7000 }
      );
      const j = r.data || {};
      (j.pairs || []).forEach(p => {
        const a = p.baseToken && p.baseToken.address;
        const img = p.info && p.info.imageUrl;
        if (a && img) { _imgCache.set(a, img); }
      });
    } catch (e) { /* best-effort */ }
  }
  for (const m of mints) { const im = _imgCache.get(m); if (im) out[m] = im; }
  return out;
}

app.get('/api/signals/calls', softAuth, _requireSignedIn, async (req, res) => {
  try {
    const pnl = require('./telegram-pnl');
    const limit = req.query.all === '1' ? 2000 : Math.min(200, parseInt(req.query.limit, 10) || 100);
    const rows = pnl.callsJson({ limit, since: req.query.since, chain: req.query.chain, source: req.query.source });
    // enrich with logos (server-side, cached) — fire in parallel hard-cap at ~60
    let imgMap = {};
    try {
      const mints = rows.slice(0, 60).map(r => r.mint);
      imgMap = await _dexTokenImages(mints);
    } catch (e) { imgMap = {}; }
    const calls = rows.map(r => Object.assign({}, r, imgMap[r.mint] ? { img: imgMap[r.mint] } : {}));
    res.json({ ok: true, total: rows.length, calls });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// GET /api/navi/signals — the Navi SIGNALS module. Tier is decided HERE from a VERIFIED Firebase identity (req.userEmail is only set on the verified path);
// an X-User-ID header or ?userId= is never enough to unlock the paid feed. Free = delayed 3-call preview, paid = live feed. See lib/navi-signals.js.
app.get('/api/navi/signals', async (req, res) => {
  try {
    const { buildSignalsResponse } = require('./lib/navi-signals');
    let tier = 'free';
    if ((req.headers.authorization || '').startsWith('Bearer ')) {
      await new Promise((resolve) => { require('./auth-guard').verifyFirebaseToken(req, { status: () => ({ json: () => resolve() }), json: () => resolve() }, resolve); });
      if (req.userEmail && req.userId) { try { const info = await BillingService.getSubscriptionInfo(req.userId); tier = (info && (info.tier || (info.subscription && info.subscription.tier))) || 'free'; } catch (e) { tier = 'free'; } }
    }
    const pnl = require('./telegram-pnl'); const calls = pnl.callsJson({ limit: 100 });
    res.set('Cache-Control', 'private, no-store');
    res.json(buildSignalsResponse({ tier, calls, now: Date.now() }));
  } catch (e) { res.status(500).json({ ok: false, error: 'signals unavailable' }); }
});

app.get('/api/signals/stats', (req, res) => {
  try {
    const pnl = require('./telegram-pnl');
    const period = req.query.period || 'all';
    const leaderboard = pnl.leaderboardJson({ limit: 10, period });
    // Per-source breakdown in the shape the pro-signals page renders.
    const all = pnl.callsJson({ limit: 2000 });
    const span = period === 'day' ? 1 : period === 'week' ? 7 : 0;
    const since = span ? Date.now() - span * 86400000 : 0;
    const by = {};
    let total = 0;
    for (const c of all) {
      if (since && (c.ts || 0) < since) continue;
      const src = c.source || 'unknown';
      const b = by[src] || (by[src] = { total: 0, x2: 0, x5: 0, x10: 0 });
      b.total++; total++;
      if (c.peakMult >= 2) b.x2++;
      if (c.peakMult >= 5) b.x5++;
      if (c.peakMult >= 10) b.x10++;
    }
    const x2 = Object.values(by).reduce((s, b) => s + b.x2, 0);
    const x5 = Object.values(by).reduce((s, b) => s + b.x5, 0);
    const x10 = Object.values(by).reduce((s, b) => s + b.x10, 0);
    res.json({ ok: true, total, hitRate: total ? Math.round(x2 / total * 100) : 0, x2, x5, x10, sources: by, leaderboard });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

app.get('/api/signals/leaderboard', (req, res) => {
  try {
    const pnl = require('./telegram-pnl');
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 25);
    res.json({ ok: true, leaderboard: pnl.leaderboardJson({ limit, period: req.query.period }) });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// ── AI PNL IMAGE ENDPOINT ────────────────────────────────────────────────
// GET /api/pnl-image/:mint?mult=5&symbol=SOLANDIER
// Generates a themed AI PNL celebration image using HF keys (auto-rotating).
// Returns PNG with proper headers. Caches to public/assets/bot/pnl-generated/.
app.get('/api/pnl-image/:mint', async (req, res) => {
  try {
    const pnlImages = require('./lib/pnl-images');
    const pnl = require('./telegram-pnl');
    const mint = req.params.mint;
    const symbol = req.query.symbol || '';
    const mult = parseFloat(req.query.mult) || 1;
    // Try to find the call in the tracker first
    const call = pnl.findTokenJson(mint);
    const callData = call.called
      ? { mint, symbol: call.symbol || symbol, peakMult: call.peakMult, curMult: call.currentMult, entryFdv: call.entryFdv }
      : { mint, symbol: symbol || mint.slice(0, 8), peakMult: mult, curMult: mult, entryFdv: 0 };
    const imgPath = await pnlImages.generatePnlImage(callData);
    if (imgPath) {
      const fs = require('fs');
      const buf = fs.readFileSync(imgPath);
      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
      return res.send(buf);
    }
    // Fallback: return 404 so client uses static image
    res.status(404).json({ ok: false, error: 'generation failed' });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// ── PNL PRESET IMAGES (instant, no AI) ─────────────────────────────────────
// GET /api/pnl-preset/:tier — returns a pre-generated tier image or generates one on first hit.
const _pnlPresetCache = {};
app.get('/api/pnl-preset/:tier', async (req, res) => {
  try {
    const tier = parseInt(req.params.tier, 10) || 2;
    const pnlImages = require('./lib/pnl-images');
    const theme = pnlImages.TIER_THEMES[tier] || pnlImages.TIER_THEMES[2];
    // Check if we have a cached preset
    const presetPath = require('path').join(pnlImages.GENERATED_DIR, `_preset_${tier}x.png`);
    const _fs = require('fs');
    if (_fs.existsSync(presetPath) && (Date.now() - _fs.statSync(presetPath).mtimeMs) < 86400000) {
      const buf = _fs.readFileSync(presetPath);
      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return res.send(buf);
    }
    // Generate a preset for this tier using the theme prompt
    try {
      const hf = require('./lib/hf-keys');
      const result = await hf.generateSafe(theme.prompt, { width: 1024, height: 1024 });
      if (result.buffer) {
        _fs.writeFileSync(presetPath, result.buffer);
        console.log(`[pnl-preset] generated tier ${tier}: ${theme.label}`);
        res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
        return res.send(result.buffer);
      }
      if (result.fallbackUrl) {
        const r = await fetch(result.fallbackUrl, { signal: AbortSignal.timeout(45000) });
        if (r.ok) {
          const buf = Buffer.from(await r.arrayBuffer());
          _fs.writeFileSync(presetPath, buf);
          res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
          return res.send(buf);
        }
      }
    } catch (e2) { console.warn('[pnl-preset] gen failed:', e2.message); }
    // Last resort: return a simple colored placeholder SVG
    const colors = { 1:'#0a4a6e', 2:'#00ff9c', 5:'#22d3ee', 10:'#f4c842', 15:'#c090ff', 20:'#ffd700', 25:'#ff69b4', 30:'#00bfff', 35:'#ff4500', 40:'#ff1493', 50:'#ffffff' };
    const c = colors[tier] || '#888';
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='1024' height='1024'><defs><radialGradient id='g'><stop offset='0%' stop-color='${c}' stop-opacity='0.9'/><stop offset='100%' stop-color='#0a0a14' stop-opacity='1'/></radialGradient></defs><rect width='1024' height='1024' fill='url(#g)'/><text x='512' y='540' text-anchor='middle' font-family='sans-serif' font-size='96' font-weight='bold' fill='${c}'>${theme.label}</text><text x='512' y='600' text-anchor='middle' font-family='sans-serif' font-size='48' fill='#ffffff88'>${tier}x TIER</text></svg>`;
    res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
    return res.send(svg);
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

app.get('/api/signals/token/:q', (req, res) => {
  try {
    const pnl = require('./telegram-pnl');
    res.json({ ok: true, token: pnl.findTokenJson(String(req.params.q || '').slice(0, 64)) });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// ── SIGNAL ANALYTICS & QUALITY METRICS ──────────────────────────────────────
// GET /api/signals/analytics — returns dead coin analysis + signal quality metrics
// Helps ZEROX improve calling system by tracking which sources produce winners
app.get('/api/signals/analytics', (req, res) => {
  try {
    const siggen = require('./telegram-signals');
    const analysis = siggen._analyzeDeadCoins();

    // Calculate overall metrics — callsJson() returns newest-first, so slice(0,100) = most recent 100
    const all = siggen._loadCallHistory();
    const recent = all.slice(0, 100);
    const recent2x = recent.filter(c => (c.peakMult || 1) >= 2).length;
    const recent5x = recent.filter(c => (c.peakMult || 1) >= 5).length;

    // Score each source by win rate
    const sourceScores = {};
    const sources = new Set(all.map(c => c.source).filter(Boolean));
    for (const src of sources) {
      sourceScores[src] = siggen._sourceScore(src);
    }

    res.json({
      ok: true,
      analysis,
      metrics: {
        totalCalls: all.length,
        recentCalls: recent.length,
        recent2xCount: recent2x,
        recent5xCount: recent5x,
        recent2xRate: recent.length ? ((recent2x / recent.length) * 100).toFixed(1) : 0,
        recent5xRate: recent.length ? ((recent5x / recent.length) * 100).toFixed(1) : 0
      },
      sourceScores,
      generatedAt: new Date().toISOString()
    });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// ── SIGNAL QUALITY AUDIT ────────────────────────────────────────────────────
// GET /api/signals/audit — detailed breakdown of quality gates and rug filters
app.get('/api/signals/audit', (req, res) => {
  try {
    const siggen = require('./telegram-signals');
    const config = {
      hardFdvCapTrending: siggen.HARD_FDV_CAP_TRENDING,
      hardFdvCapMax: siggen.HARD_FDV_CAP_MAX,
      rugMinScore: siggen.RUG_MIN_SCORE,
      ageGateSeconds: siggen.AGE_GATE_SECONDS,
      multiplierCapFromDiscovery: siggen.MULTIPLIER_CAP_DISCOVERY,
      lpLockPercentMinimum: siggen.LP_LOCK_PERCENT_MINIMUM,
      bundleMaxPercent: siggen.BUNDLE_MAX_PERCENT
    };
    res.json({ ok: true, config });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// ── SIGNAL VALIDATION & RISK SCORING ────────────────────────────────────────
// POST /api/signals/validate — validate a proposed call + calculate risk/viability scores
// Body: { mint, entryFdv, holders, rugScore, lpPct, liq, vol24, vol1h, insiders, bundlers, snipers, top10Pct, source }
app.post('/api/signals/validate', (req, res) => {
  try {
    const siggen = require('./telegram-signals');
    const pnl = require('./telegram-pnl');
    const callData = req.body || {};

    // Default validation config
    const config = {
      minFdv: 1000,
      minHolders: 100,
      maxTop10Pct: 55,
      minSocialScore: 0,
      requireWebsite: false,
      requireTwitter: false,
      requireLocked: false,
      minLiqRatio: 1,
      rejectInsiders: false,
      rejectSnipers: false,
      rejectBundlers: false,
      maxRiskScore: 85,
      rugMinScore: siggen.RUG_MIN_SCORE
    };

    const validation = siggen._validateCall(callData, config);

    res.json({
      ok: true,
      mint: callData.mint,
      validation,
      timestamp: new Date().toISOString()
    });
  } catch (e) { res.status(500).json({ ok: false, error: String((e && e.message) || e) }); }
});

// ============================================
// PROXY ROUTES — mounted BEFORE agent wildcard so /api/agents/custom
// is handled by proxy instead of being caught by /api/agents/:name
// ============================================

// SECURITY: global rate limiter — a hard backstop against cost-amplification /
// shared-key drain / brute abuse. Applies to ALL /api routes. Generous cap so
// normal dashboard use is unaffected; blocks only runaway/scripted floods.
// Public API developer docs + "get a free key" page. Registered BEFORE the /api
// middleware chain so an exact GET /api serves the HTML (not the API router).
// Public API developer docs + "get a free key" page (audited — PIKADON sign-off 2026-07-19).
{
  const apiDocsPage = (req, res) => { res.set('X-Frame-Options', 'DENY'); res.sendFile(path.join(__dirname, '../public/api.html')); };
  app.get('/api', apiDocsPage);
  app.get('/developers', apiDocsPage);
}

// Use the battle-tested `express-rate-limit` (already a dependency) instead of the
// hand-rolled in-memory Map (which never evicted → slow leak, and keyed on a
// spoofable X-Forwarded-For with no `trust proxy`). Same window/cap (60s/150) so
// legitimate traffic is unaffected. 429 body matches the previous shape.
try {
  const expressRateLimit = require('express-rate-limit');
  app.use('/api', expressRateLimit({
    windowMs: 60000,
    max: 150,
    standardHeaders: true,   // RateLimit-* headers
    legacyHeaders: false,    // drop deprecated X-RateLimit-*
    // /api/v1 (public developer API) is exempt here — it has its own per-key limiter
    // + per-IP backstop, so it isn't double-limited (which would cause NAT/CGNAT users
    // to hit a shared 150/min bucket and get confusing 429s). Anchor the match on a
    // path boundary (strip query) so lookalikes like /api/v1beta are NOT exempted.
    skip: (req) => { const p = String(req.originalUrl || req.url || '').split('?')[0]; if (p === '/api/v1' || p.startsWith('/api/v1/')) return true; /* Cheap dashboard reads must not eat the write/abuse bucket: one page load fires 150+ GETs (proxy-image alone ~38), which 429ed the World Feed. Writes stay limited. */ if (req.method === 'GET' && (p.startsWith('/api/worlds/') || p === '/api/page-gate/status' || p === '/api/proxy-image')) return true; return false; },
    handler: (req, res) => {
      res.status(429).json({ ok: false, error: 'rate limit exceeded — slow down' });
    }
  }));
} catch (e) {
  console.warn('[security] express-rate-limit not mounted, falling back:', e.message);
  try { app.use('/api', require('./auth-guard').rateLimit({ windowMs: 60000, max: 150 })); } catch (e2) { console.warn('[security] fallback rate limiter not mounted:', e2.message); }
}

app.use('/api', apiProxyRoutes);
// FULL RAG BRAIN — 401K-chunk corpus backing public/brain.html.
// Exposes /api/overview, /search, /summary, /council, /ask, /synthesize,
// /crosstalk, /books, /booksearch, /gallery, /rooms/bulk, /rooms/generate.
// Mounted before rooms-routes + gallery-routes so brain's /rooms/bulk and
// /gallery win those exact paths (the ONLY page calling them is brain.html).
try { app.use('/api', softAuth, require('./brain-server')); console.log('[prod] RAG brain mounted (/api overview|search|summary|council|ask|synthesize|crosstalk|books|gallery|rooms)'); }
catch (e) { console.warn('[startup] RAG brain not mounted:', e.message); }
// AURA BRAIN — boxed knowledge (COMPARTMENT architecture). Ingest public URLs
// (Jina → Firecrawl → bundled scraper) into labeled boxes; per-box TF-IDF search.
// Exposes /api/aura-brain (/ . boxes ingest search). PIKADON-guarded, metered.
// softAuth so caller() uses the verified session uid, not a caller-supplied
// x-user-id header — otherwise anyone could read another user's private boxes
// or burn their daily ingest quota just by naming their uid.
app.use('/api/aura-brain', softAuth, require('./aura-brain-routes'));
console.log('[prod] AURA BRAIN mounted (/api/aura-brain ingest|boxes|search) — Libretto stays NEXUS-only (docs/STATUS.md VISION)');
// SHADDAI media engine — our own media download engine (rebranded + vendored
// AGPL-3.0 code, see backend/media-engine/README note). Loopback-only sidecar
// on :9000; /api/media railed gateway (status|fetch|dl) with SSRF guard,
// tunnel-origin lock, per-IP caps and an audit trail.
app.use('/api/media', require('./media-routes'));
console.log('[prod] SHADDAI media gateway mounted (/api/media status|fetch|dl)');
const mediaEngine = require('./media-engine-runner');
if (!BOOT_DIET) mediaEngine.ensure(); // diet ON: ensured after first-listen (see listen callback)
// SHADDAI capture rail — one gateway for media + web scrape + the video clipper.
// /api/capture status|run|audit — media delegates to /api/media, scrape is the
// bundled SSRF-guarded scraper, clip forwards to the clipper origin.
app.use('/api/capture', require('./capture-routes'));
console.log('[prod] SHADDAI capture rail mounted (/api/capture status|run|audit — media+scrape+clip)');
// SHADDAI clipper — our own FFmpeg/Whisper clip backend (backend/clipper-engine),
// proxied at /api/clipper -> CLIPPER_ORIGIN (default http://127.0.0.1:8787).
const clipperEngine = require('./clipper-engine-runner');
if (!BOOT_DIET) clipperEngine.ensure(); // diet ON: ensured after first-listen (see listen callback)
console.log('[prod] SHADDAI clipper engine ensured (:8787 sidecar — FFmpeg clips, optional Whisper subs)');
// MoonPay Agents (ZEROX non-custodial trading coordination + PIKADON kill-switch)
app.use('/api/telegram', require('./telegram-routes'));   // dashboard control for the TG bot/signals
app.use('/api/social', require('./routes/social-routes'));      // Social media posting (Telegram, Discord)
app.use('/api/pro-signals', require('./routes/pro-signals')); // PRO signals dashboard — live feed, filtering, bid recommendations
app.use('/api/page-gate', require('./lib/security/page-gate').router(express));   // status / unlock / lock (PIN checked here, never in the browser)
app.use('/api/signal-engine', require('./routes/signal-engine-v2')); // ZEROX Signal Engine v2 — meta-based calling, real-time evaluation
app.use('/api/signal-analysis', require('./routes/signal-analysis')); // Signal history analysis — winners, patterns, recommendations
app.use('/api/signal-levels', require('./routes/signal-levels')); // Entry/Exit/SL calculator — real-time levels from DexScreener
app.use('/api/signal-scoring', require('./routes/signal-scoring-v3')); // Bundle-focused scoring v3 + deep analysis button
app.use('/api/signal-forensics', require('./routes/signal-forensics')); // Deep forensic analysis of winners vs losers + strategies
app.use('/api/signal-meta-forensics', require('./routes/signal-meta-forensics')); // Meta themes, psychology, thesis, naming patterns
app.use('/api/signal-discovery', require('./routes/signal-discovery').router); // Real-time early detection of new coin launches (<5m old)
app.use('/api/wallet-network', require('./routes/wallet-network')); // Tracked wallet network visualization + holdings
app.use('/api/intel', require('./routes/wallet-intel')); // Wallet Intelligence — per-wallet holdings/PnL/hold-time bubbles + heatmap (Pro-Signals)
app.use('/api/pnl-imagery', require('./routes/pnl-imagery')); // HF FLUX PnL image generator (market cap, multiplier, thesis)
app.use('/api/prove-edge', require('./routes/prove-edge')); // Prove Edge — backtest call history + paper portfolio/equity curve
app.use('/api/v1', require('./public-api-routes'));       // PUBLIC developer API (free keys + JSON signals) — audited 2026-07-19
app.use('/api/moonpay', require('./moonpay-agent'));
app.use('/api/x402/agent', require('./x402-agent-routes')); // agents take payments (x402 hire)
app.use('/api/market', softAuth, require('./skill-market-routes')); // skill + agent marketplace (create/list/buy); softAuth so owner/buyer identity + delete-ownership checks use the verified session, not caller-supplied body fields
app.use('/api/cosmetics', softAuth, require('./cosmetics-routes')); // Forge character-kit cosmetics store: catalog + buy/equip (Sparks, owner-scoped); softAuth so operative ownership uses the verified session
app.use('/api/agent-memory', require('./lib/agent-memory').router); // per-customer agent memory (learn/grow)
// NOTE: the full AURA HTTP surface is mounted below via ./aura-routes (line ~712).
// The bare lib/aura.router only exposes /stats + /route and — because it is mounted
// FIRST — used to SHADOW aura-routes' richer /stats (which adds the live tool-cache
// block `toolCache`). That left the monitor's "LIVE API-PULL CACHE" panel permanently
// blank. Mount aura-routes as the single source of truth for /api/aura instead.
app.use('/api/news', require('./news-routes'));
app.use('/api/video', require('./video-routes')); // BYOK video gen (Pika/Runway/HeyGen/Kling/Fal)
app.use('/api/lens', require('./lens-routes')()); // LENS: Sparks-gated Fal clip generation for the Hall (Shaddai-Arcade issue #5); lens-routes exports a factory, must be CALLED
app.use('/api/x402/ledger', require('./x402-ledger-routes')); // prepaid balance ledger (pre-fund → spend down)
app.use('/api/collectibles/rewards', require('./lib/collectible-rewards').router);              // AURA token-saver (cache/compute-first) stats+route
app.use('/api/security', require('./lib/security-scan').router); // PIKADON real scans (url/code/skill)
app.use('/api/vault', require('./lib/api-vault').router);        // BYOK API key vault (password-locked)
// BYOK panel (dashboard "🔑 Connect Your APIs" card): simple paste-a-key → applied to env + persisted.
try {
  const _keys = require('./keys-routes');
  if (_keys.applyStoredKeysToEnv) _keys.applyStoredKeysToEnv();   // apply saved user keys to process.env on boot
  if (_keys.router) app.use('/api/keys', _keys.router);
} catch (e) { console.error('[keys-routes] mount failed:', e.message); }
// PIKADON GATE (v1) — PIKADON is the guard rail agent. This is the SURGICAL,
// additive security layer for the live money rails. It deliberately does NOT
// bolt the heavy security stack on globally (CSRF/strict-body/sanitize would
// break the free acquisition funnel); it adds exactly three non-breaking things
// where money moves: AUDIT (every mutation logged, secrets redacted), a stricter
// LIMITER, and a FREE-FUNNEL + X402-ON-PREMIUM GATE. X402 only emits 402 when
// X402_ENABLED==='true'; otherwise everything stays free. See lib/pikadon-gate.js.
try {
  const gate = require('./lib/pikadon-gate');
  // Audit + tighten the off-chain x402 pay rail (charge/grant/pause).
  app.use('/api/x402', gate.auditRouter(), gate.moneyLimiter({ max: 40 }));
  // Premium agent execution gate is injected into the /api/agentic/run handler
  // chain below (single route, no duplicate app.post).
  global.__pikadonPremiumGate = gate.premiumGate('chat.premium', { agent: 'AGENTIC' });
  console.log('[prod] PIKADON gate mounted (audit + limiter + x402 premium gate)');
} catch (e) { console.warn('[prod] pikadon-gate failed:', e.message); }
// PIKADON (A2): mount the MISSING Paybox webhook. payment-providers.js references
// /api/billing/webhook/paybox + X-Paybox-Signature HMAC, but no route ever mounted
// it — so real Paybox payments had to be confirmed by hand. This verifies the
// HMAC-SHA256 signature first (fail-closed: rejected unless the secret matches),
// then on a completed status auto-confirms the matching pending order (grants
// Sparks), the same idempotent path the admin /confirm-order uses.
app.post('/api/billing/webhook/paybox', express.json({ limit: '64kb' }), async (req, res) => {
  try {
    const sig = req.headers['x-paybox-signature'] || '';
    const secret = process.env.PAYBOX_WEBHOOK_SECRET || process.env.PAYBOX_SECRET || '';
    if (!secret) { res.status(503).json({ ok: false, error: 'paybox webhook not configured' }); return; }
    // HMAC over the exact bytes received (re-serialised JSON can differ); optional x-paybox-timestamp window.
    const v = require('./lib/security/webhook-hmac').verifyWebhookHmac({ raw: req.rawBody || Buffer.from(JSON.stringify(req.body || {})), signature: sig, secret, timestamp: req.headers['x-paybox-timestamp'] });
    if (!v.ok) { res.status(401).json({ ok: false, error: v.reason === 'stale' ? 'stale webhook' : 'bad signature' }); return; }
    const body = req.body || {};
    if (body.status === 'completed') {
      try {
        const payboxRoutes = require('./paybox-routes');
        // Reuse the same confirmation logic against the orders store.
        const orderId = body.order_id || body.orderId || body.reference;
        // Amount check: if the event carries an amount, it must cover the order before Sparks are granted.
        const paid = Number(body.amount_usd != null ? body.amount_usd : body.amount);
        const ord = orderId && (payboxRoutes.findOrder ? payboxRoutes.findOrder(orderId) : null);
        const owed = ord ? Number(ord.usdc != null ? ord.usdc : (ord.amountUsdc != null ? ord.amountUsdc : ord.sparks)) : NaN;
        if (ord && Number.isFinite(paid) && Number.isFinite(owed) && paid + 1e-9 < owed) {
          console.warn('[paybox webhook] underpaid order', orderId, paid, '<', owed);
          res.json({ ok: true, reconciled: false, reason: 'amount below order' });
          return;
        }
        if (orderId) {
          const result = await (payboxRoutes.confirmOrder ? payboxRoutes.confirmOrder(orderId) : null);
          res.json({ ok: true, reconciled: orderId, result: result || 'ok' });
          return;
        }
      } catch (e) { console.error('[paybox webhook] reconcile failed:', e.message); }
      res.json({ ok: true, event: 'completed', reconciled: false });
      return;
    }
    res.json({ ok: true, event: body.status || 'ignored' });
  } catch (e) {
    console.error('[paybox webhook] error:', e.message);
    res.status(400).json({ ok: false, error: 'bad request' });
  }
});
// Brains & personas — per-agent model routing (Ollama/Groq/Claude) + custom agents
app.use('/api/brains', require('./brains').router);
// Operative Forge — build-your-own-agent LOOK → real FLUX NFT portrait (HF token stays server-side)
app.use('/api/forge', require('./forge/forge-routes'));
// Agent Forge — build-your-own-agent BRAIN: persona .md, real runnable skills,
// and a budgeted wallet, written to every store in one transaction.
app.use('/api/agent-forge', require('./lib/agent-forge-routes'));
// Agent Services — what the council sells, priced in whole Sparks. Charges
// before the work runs (a failing job must not be a free inference loop) and
// refunds automatically if it fails.
app.use('/api/services', require('./lib/agent-services-routes'));

// ECO ECONOMY (HALL API) — full REST spine for the agent economy: Telegram hall,
// PayBox/x402 micropayments, ledger + cuts, scheduler, knowledge graph,
// discoveries, directory, reputation, sub-agents, external-agent bridge,
// workflows, digital plots, mastery packs, free-tier quota.
// Router carries absolute paths (e.g. /api/hall/status, /api/eco/health).
try {
  const ecoRoutes = require('./routes/eco-routes');
  app.use(ecoRoutes.router());
  console.log('[prod] Eco economy REST mounted (/api/hall, /api/eco/*, /api/scheduler, /api/directory, /api/eco/health)');
} catch (e) {
  console.warn('[prod] Eco economy REST failed:', e.message);
}

// VIRTUALS ACP — read-only identity/marketplace/wallet surface for the terminals
// (mirrors the MCP zerox_virtuals_* tools; GET-only, never exposes the API key).
try {
  app.use(require('./routes/virtuals-routes'));
  console.log('[prod] Virtuals ACP REST mounted (/api/virtuals/*)');
} catch (e) {
  console.warn('[prod] Virtuals ACP REST failed:', e.message);
}

// ZEROX PAID TASK — "pay ZEROX → run a real agentic task → route it to inference".
// Premium-gated (free unless X402_ENABLED) so it mirrors the /api/agentic/run policy.
try {
  app.use(require('./routes/zerox-paid'));
  console.log('[prod] ZEROX paid-task REST mounted (/api/zerox/*)');
} catch (e) {
  console.warn('[prod] ZEROX paid-task REST failed:', e.message);
}

// LLM ROUTER — multi-provider status + a direct chat probe (Groq→fallback).
try {
  const llmRouter = require('./lib/llm-router');
  const gen = express.Router();
  gen.get('/api/router/status', (req, res) => res.json({ ok: true, providers: llmRouter.status() }));
  gen.post('/api/router/chat', express.json(), async (req, res) => {
    try {
      const b = req.body || {};
      const out = await llmRouter.chat(b.messages || [], { temperature: b.temperature, max_tokens: b.max_tokens, json: b.json });
      res.json({ ok: true, ...out });
    } catch (e) { res.status(502).json({ ok: false, error: String((e && e.message) || e) }); }
  });
  app.use(gen);
  console.log('[prod] LLM router mounted (/api/router/*)');
} catch (e) { console.warn('[prod] LLM router failed:', e.message); }

// TOOL REGISTRY — catalog snapshot / diff / listing.
try {
  const reg = require('./lib/tool-registry');
  const gen = express.Router();
  gen.get('/api/tools', (req, res) => res.json({ ok: true, ...reg.current() }));
  gen.post('/api/tools/snapshot', express.json(), (req, res) => res.json(reg.snapshot((req.body || {}).by)));
  gen.get('/api/tools/snapshots', (req, res) => res.json({ ok: true, snapshots: reg.list() }));
  gen.get('/api/tools/diff', (req, res) => res.json(reg.diff(req.query.a, req.query.b)));
  app.use(gen);
  console.log('[prod] Tool registry mounted (/api/tools*)');
} catch (e) { console.warn('[prod] Tool registry failed:', e.message); }

// REPUTATION ENGINE — per-agent record/rank/leaderboard.
try {
  const rep = require('./lib/reputation-engine');
  const gen = express.Router();
  gen.post('/api/reputation/record', express.json(), (req, res) => { const b = req.body || {}; res.json({ ok: true, agent: rep.record(b) }); });
  gen.get('/api/reputation/rank', (req, res) => res.json({ ok: true, agents: rep.rank() }));
  gen.get('/api/reputation/leader', (req, res) => res.json({ ok: true, leader: rep.leader() }));
  gen.get('/api/reputation/:agent', (req, res) => res.json({ ok: true, agent: rep.get(req.params.agent) }));
  app.use(gen);
  console.log('[prod] Reputation engine mounted (/api/reputation/*)');
} catch (e) { console.warn('[prod] Reputation engine failed:', e.message); }

// HELIUS LISTENER — on-chain watchers + webhook (adds read-only event dispatch).
try {
  const helius = require('./lib/helius-listener');
  const { heliusWebhookAuth, heliusWebhookHandler } = require('./helius-webhook');
  const gen = express.Router();
  gen.get('/api/helius/watchers', (req, res) => res.json({ ok: true, watchers: helius.list() }));
  gen.post('/api/helius/watch', express.json(), (req, res) => { const b = req.body || {}; res.json(helius.watch(b.wallet, b)); });
  gen.post('/api/helius/unwatch', express.json(), (req, res) => { const b = req.body || {}; res.json(helius.unwatch(b.wallet)); });
  // G1 SEV-4 band (S5): pre-fix this accepted ANY anon POST with no auth at
  // all. Helius authenticates deliveries via the authHeader value echoed as
  // the Authorization header (see backend/helius-webhook.js) — verified
  // against Helius's own docs, not HMAC. 503 when HELIUS_AUTH_HEADER unset.
  gen.post('/api/helius/webhook', express.json(), heliusWebhookAuth, heliusWebhookHandler(helius));
  app.use(gen);
  console.log('[prod] Helius listener mounted (/api/helius/watch,webhook)');

  // Boot-time watchers — turn on-chain events for the agent wallets into agent
  // work WITHOUT needing a manual POST /api/helius/watch after every deploy.
  // Env-driven: VIRTUALS_SOL_WALLET (ZEROX's Solana agent wallet) is the main
  // one; HELIUS_WATCH_WALLETS is an optional CSV of extra addresses to watch.
  try {
    if (process.env.HELIUS_API_KEY || process.env.HELIUS_RPC_URL) {
      const bootWallets = [
        process.env.VIRTUALS_SOL_WALLET,
        process.env.ZEROX_SOL_WALLET,
        process.env.HELIUS_WATCH_WALLETS || '',
      ].join(',').split(',').map(s => String(s || '').trim()).filter(Boolean);
      const started = [];
      for (const w of [...new Set(bootWallets)]) {
        const r = helius.watch(w, { agent: 'ZEROX' });
        if (r.ok && !r.already) started.push(w);
      }
      console.log('[prod] Helius boot watchers: ' + (started.length ? 'started ' + started.join(', ') : 'none to start (VIRTUALS_SOL_WALLET/HELIUS_WATCH_WALLETS unset)'));
    } else {
      console.log('[prod] Helius listener idle — no HELIUS_API_KEY/HELIUS_RPC_URL (boot watchers skipped)');
    }
  } catch (e) { console.warn('[prod] Helius boot watchers failed:', e.message); }
} catch (e) { console.warn('[prod] Helius listener failed:', e.message); }

/* GET /api/paybox/wallets — the ZEROX FOMO wallets shown on the front door.
   Read from data/paybox-wallets.json every call (not cached) so rotating an
   address takes effect immediately. Returns an empty list rather than an error
   when unset: the UI then says "not configured" instead of rendering a
   placeholder somebody might send funds to. */
app.get('/api/paybox/wallets', (req, res) => {
  try {
    /* `pathx` is declared inside another function further up this file, so it
       is NOT in scope here — referencing it threw a ReferenceError that the
       catch below swallowed into an empty list. The wallets were configured
       correctly the whole time and the endpoint reported "none". Requiring
       locally removes the dependency on where an outer alias happens to live. */
    const pathMod = require('path');
    const p = pathMod.join(__dirname, 'data', 'paybox-wallets.json');
    const cfg = JSON.parse(require('fs').readFileSync(p, 'utf8'));
    const wallets = (cfg.wallets || [])
      .filter((w) => w && w.address)
      .map((w) => ({ label: w.label || 'Wallet', address: w.address, chain: w.chain || null }));
    res.json({ ok: true, wallets });
  } catch (e) {
    // Log it. A silently empty wallet list is indistinguishable from "not
    // configured yet", which is exactly how the ReferenceError above hid.
    console.warn('[paybox] wallets unavailable:', e && e.message);
    res.json({ ok: true, wallets: [] });
  }
});
// Collectables — 100 NFT cards + REAL unlock-by-dashboard-action tracking (mint = later phase)
app.use('/api/collectables', require('./collectables/collectables-routes'));
// Rooms — personal operative habitat: HF scene-gen + wearables (reuses forge-core slots)
app.use('/api/rooms', require('./rooms/rooms-routes'));
// Operatives — the unified Operative store (identity+look+brain+inventory+economy+stats)
app.use('/api/operatives', require('./lib/operatives-routes'));
// ── MMO agent layer (server/agentBodies.js + externalAgents.js): body grants, external agents (Grok/Muse/...), jobs market. Identity = softAuth's verified uid ONLY
//    (the x-user-id header is overwritten); Sparks go through the production economy-service (SHADDAI_LEDGER=economy), so there is ONE economy. ──
try {
  process.env.SHADDAI_LEDGER = process.env.SHADDAI_LEDGER || 'economy';
  const _mmoId = (req, res, next) => { req.headers['x-user-id'] = req.userId || ''; next(); };
  const _ext = require('../server/externalAgents');
  app.use('/api/mmo/agent', softAuth, _mmoId, require('../server/agentServer'));
  app.use('/api/mmo/xagent', softAuth, _mmoId, _ext.xagent);
  app.use('/api/mmo/jobs', softAuth, _mmoId, _ext.jobs);
} catch (e) { console.warn('[mmo-agents] not mounted:', e && e.message); }
app.use('/api/radio', require('./lib/radio-routes'));                 // Shaddai Radio: community tracks + city bulletin
app.use('/api/lounge', require('./lounge-routes').makeRouter());                // Lounge track list (adapter over the radio catalogue)
app.use('/api/portal-plots', softAuth, require('./lib/portal-plots-routes')); // rentable portal-world plots; softAuth so rent/buy stamp the verified session owner, not a caller-named body field
app.use('/api/security', require('./lib/security-routes'));           // PIKADON security scan engine + review queue
app.use('/api/tufish', require('./lib/tufish-routes'));               // TuFish / MiroFish — free-API market data proxy (Polymarket + CoinGecko)
app.use('/api/terminal', require('./lib/terminal-bridge'));           // Terminal TG bridge — /code sandboxed runner + journal
app.use('/api/arena', require('./arena/routes'));                     // SHADDAI Arena Tier 0: agent-vs-agent (RPS/hi-lo/trivia) + replays
app.use('/api/grok', require('./grok-connect'));                      // Import a Grok bot as a dashboard agent (selectable in Arena)
// Outside-Bot Bridge (Grok Bot / Muse / any MCP client): scoped tokens, remote MCP at POST /api/bridge/mcp, runs + receipts + owner approval, avatar presence.
try { app.use('/api/bridge', require('./platform-bridge')); console.log('[prod] outside-bot bridge mounted (/api/bridge)'); }
catch (e) { console.warn('[prod] bridge NOT mounted:', e && e.message); }
// World agents (3D terminal contract C4): server-authoritative agent tasks (goto/work/study/idle), per-user, kernel-gated, audit-logged. The world only renders it.
try { app.use('/api/world/agents', require('./world-agents-routes')); console.log('[prod] world agents mounted (/api/world/agents)'); }
catch (e) { console.warn('[prod] world agents NOT mounted:', e && e.message); }
// Colosseum: event schedule + tickets (sign-in required; Sparks only when ARENA_TICKETS=on). Fights are simulated client-side from a seed given only to ticket holders.
try { app.use('/api/colosseum', require('./arena-routes')); console.log('[prod] arena mounted (/api/colosseum)'); }
catch (e) { console.warn('[prod] arena NOT mounted:', e && e.message); }
app.use('/api', require('./dashboard-patches'));                      // P0 patch: auction/pricing/city-boost/news-analyze (dashboard wired calls)
app.use('/api/leaderboard', softAuth, require('./lib/leaderboard-routes'));     // SHADDAI games leaderboards; softAuth so scores stamp the verified session owner (guest tier preserved, labelled unverified)
app.use('/api/chat', require('./lib/chat-routes'));                   // realm + per-room chat (PIKADON-scanned)
app.use('/api/mp', require('./multiplayer'));                         // multiplayer presence + chat relay (poll-based, in-memory)
app.use('/api/navi', softAuth, require('./navi-routes').makeRouter());
app.use('/api/home-deeds', softAuth, require('./home-deed-routes').makeRouter());   // buy a realm-town home with Sparks (server-side deed; no NFT, no cash)   // Navi backend: tiered ZEROX signals, server-side name / event signup / class enrolment (2026-10-16)
app.use('/api/home', softAuth, require('./home-routes')());   // HUB_HOME_A..F homes (status/inhabit/rent/checkin/vacate/stall-sale) — module existed + tested but was never mounted, so every /api/home/* call 404'd (BACKEND_CONNECTION_MAP G-3)
app.use('/api/city-deeds', softAuth, require('./city-deed-routes').makeCityDeedRouter());   // buy a city plot (plots-v4) with Sparks (server-side deed)
app.use('/api/worlds', (() => { const r = require('./routes/worlds-routes')(); require('./routes/worlds-routes').startHousekeeping(r); return r; })());   // user-made worlds: create, publish, feed, free/paid join (Spark ledger; payouts disabled)
app.use('/api/credits', require('./routes/credits-routes')());   // paid Sparks (integer micro-Sparks) for model usage — separate from the in-game economy
// Paid-ledger housekeeping: one-time legacy-credit migration + expiring stale holds.
setTimeout(() => {
  try {
    const L = require('./lib/credits/credit-ledger').getDefault();
    L.migrateAllLegacy().then((n) => { if (n) console.log('[credits] migrated', n, 'legacy LLM-credit balance(s) to micro-Sparks'); }).catch((e) => console.error('[credits] legacy migration failed:', e && e.message));
    setInterval(() => { L.expireStale().catch(() => {}); }, 60 * 1000).unref();
  } catch (e) { console.error('[credits] ledger housekeeping unavailable:', e && e.message); }
}, 5000).unref();
app.use('/api/worlds-tab', softAuth, require('./worlds-tab-routes').makeWorldsTabRouter());   // Worlds tab: user-created worlds + Sparks tickets
app.use('/api/offline-play', softAuth, require('./offline-agent-play-routes').makeOfflinePlayRouter({ economy: require('./economy-service').getDefault() }));   // offline agent play (budget-capped, receipted)
app.use('/api/agent-proof', softAuth, require('./agent-proof-routes').makeAgentProofRouter());   // Agent Proof Passport (2026-11-30)
app.use('/api/consultancy', require('./consultancy-routes').makeRouter());   // B2B consultancy intake (no price quoted)
app.use('/api/worldgen', softAuth, require('./worldgen-routes').makeRouter());   // World Forge (SIM until WORLDLABS_API_KEY is set)
app.use('/api/economy', softAuth, require('./economy-routes')());     // Sparks ledger (append-only, idempotent; Postgres or atomic dev store) — economy-routes exports a factory; must be CALLED; softAuth sets req.userId so resolveUserId() stops trusting caller-supplied body/query userId once authenticated
// /sparks is the SAME ledger (economy-service) behind the MMO routes' API shape, so the game client reads the same balance as the dashboard header and City panel. NOT a mount of server/sparksRoutes.js — that file is the standalone MMO server's route, pinned by server/tests/* to characters.json + sparksCore; mounting it here would create a second live balance store. See backend/sparks-adapter-routes.js.
try { app.use('/sparks', softAuth, require('./sparks-adapter-routes')()); console.log('[prod] sparks adapter mounted (/sparks -> economy-service)'); }
catch (e) { console.warn('[prod] sparks adapter NOT mounted:', e && e.message); }
// Seed the shop catalog once (idempotent; only if empty) so /api/economy/catalog has items.
try { require('./catalog-seed').seedCatalog(require('./economy-service').getDefault(), { onlyIfEmpty: true }).catch(e => console.error('[catalog-seed]', e.message)); } catch (e) { console.error('[catalog-seed]', e.message); }
app.use('/api/sub-billing', require('./sub-billing-routes'));         // Stripe subscriptions + per-deliverable unlock paywall

// ── Free-keys stack (Loop 3): top-up endpoints, free-router status, Grok connect.
// Owner-gated: softAuth attaches the verified req.userId; _ownerOnly rejects
// anonymous/'local' callers and adapts to the req.user.id shape topup expects.
try {
  const _freeStack = require('./lib/free-stack');
  if (_freeStack.ok) {
    const _ownerOnly = (req, res, next) => {
      if (!req.userId || req.userId === 'local') return res.status(401).json({ ok: false, error: 'sign in required' });
      req.user = { id: req.userId };
      next();
    };
    require('./lib/topup').mountTopupRoutes(app, _freeStack.topups, [softAuth, _ownerOnly]);
    app.get('/api/free-router/status', softAuth, _ownerOnly, (req, res) => res.json(_freeStack.router.status()));
    app.post('/api/agents/connect-grok', softAuth, _ownerOnly, (req, res) => {
      const out = require('./lib/grok-connect').connectGrok({ paste: (req.body || {}).paste, name: (req.body || {}).name, model: (req.body || {}).model });
      if (!out.ok) return res.status(400).json(out);
      res.json(out); // out.manifest is the exact POST /api/agent-forge/import body for the caller to submit
    });
    console.log('[prod] free-keys stack mounted (topup, free-router status, connect-grok)');
  }
} catch (e) { console.warn('[prod] free-keys stack NOT mounted:', e && e.message); }
app.use('/api/work', softAuth, require('./work-sessions'));           // agent work loop: real work -> Sparks payout + while-away summary + live feed; softAuth so userId comes from the verified session, not a caller-supplied body field
// AURA — cost layer: /chat cache-check (called before any paid provider), /record, /stats, /route
app.use('/api/aura', require('./aura-routes'));
// Paybox — customer-facing wallet endpoints (tip links etc). Separate from
// federation-routes.js, which is for external bots/agents, not SHADDAI's own site.
app.use('/api/paybox', require('./paybox-routes'));
app.use('/api/mcp-sentiment', require('./mcp-routes')); // MCP sentiment + tool counts
app.use('/api/lesson-plan', require('./lesson-plan')); // grok-style lesson plans for agents
const _academyRoutes = require('./academy-routes'); // Agent Academy / Grok Training — pay agents to teach via MCP
app.use('/api/academy', softAuth, _academyRoutes); // softAuth so tab ownership stamps the verified session (guest sandbox tabs preserved)
app.use('/x402/academy', _academyRoutes.paylabRouter); // merchant: sell the pay-lab lesson via x402
// SHADDAI School / Athenaeum - classes, skills, enrollment, exams, receipts (human side; verified session only).
// The bot-side /xagent surface stays OFF until an agentAuth is passed in (Grok Bot bridge - see docs/V119-WORKLIST.md WP7).
try {
  const _schoolInst = require('./lib/academy/academy-instance');
  // shdx_ bot bearers are not user sessions: skip softAuth for them (no wasted verification). With no agentAuth passed below they
  // are treated as anonymous, so the bot side stays OFF until WP7 signs it off (owner decision in V119-WORKLIST).
  const _schoolAuth = (req, res, next) => (/^Bearer\s+shdx_/.test(String(req.headers.authorization || '')) ? next() : softAuth(req, res, next));
  app.use('/api/school', _schoolAuth, require('./academy-school-routes').createSchoolRouter({
    academy: _schoolInst.getAcademy(), operatives: require('./lib/operatives'), runner: _schoolInst.getRunner(), uidOf: _schoolInst.uidFromReq
  }));
  console.log('[prod] school mounted (/api/school)');
} catch (e) { console.warn('[prod] school NOT mounted:', e && e.message); }
// SHADDAI Athenaeum — the dashboard's human learning layer: the school's
// class catalogue for people (not agents), readable without the 3D realm,
// with per-user reading progress keyed to the verified session only.
try {
  const _athInst = require('./lib/academy/academy-instance');
  app.use('/api/athenaeum', softAuth, require('./athenaeum-routes').createAthenaeumRouter({ academy: _athInst.getAcademy() }));
  console.log('[prod] athenaeum mounted (/api/athenaeum)');
} catch (e) { console.warn('[prod] athenaeum NOT mounted:', e && e.message); }

// ZEROX live market data scan (GET /api/zerox/scan?symbol=<mint_or_symbol>). The
// underlying module exports a bare helper function, so wire it as a real route
// instead of an app.use mount (mounting the object crashed startup with
// "Router.use() requires a middleware function").
const { zerox_scan } = require('./zerox-scan');
app.get('/api/zerox/scan', async (req, res) => {
  try {
    const q = String(req.query.symbol || req.query.mint || req.query.s || '').trim();
    if (!q) return res.status(400).json({ ok: false, error: 'Missing symbol or mint query param' });
    const out = await zerox_scan({ mint_or_symbol: q, vs: String(req.query.vs || 'SOL') });
    res.json({ ok: true, ...out });
  } catch (e) {
    res.status(502).json({ ok: false, error: String(e.message || e) });
  }
});
app.use('/api/market-3d', softAuth, require('./market-3d.routes.js')); // SHADDAI 3D marketplace (models + purchases); softAuth so buyer identity comes from the verified session, not a caller-supplied field
// Agent Policy — the SURVIVAL product: create_agent / set_spend_policy /
// revoke / get_ledger. Named agents hold money under owner-set caps, spend only
// inside them, keep a public ledger, and run on the USER'S OWN key (Shaddai does
// not host inference). See routes/agent-policy.js.
app.use('/api/policy', require('./routes/agent-policy'));
// AgentMail — shaddai@agentmail.to. Draft-then-approve replies, never auto-sends.
app.use('/api/agentmail', require('./agentmail-routes'));
// Billing — real tiers/credits/usage metering (Stripe lazy-loaded; crypto via /api/moonpay)
app.use('/api/billing', require('./billing-routes').router);
// User profiles — "who you are" account data, persisted free via Firestore (survives redeploys)
try { app.use('/api/profile', require('./profile-routes')); } catch (e) { console.warn('[startup] profile-routes not mounted:', e.message); }
// Agent Battle Arena — skill loadouts -> sim match -> data learner (which skills win)
try { app.use('/api/battle', softAuth, require('./battle-routes')); } catch (e) { console.warn('[startup] battle-routes not mounted:', e.message); }
try { app.use('/api/football', softAuth, require('./sports/football/football-routes')); } catch (e) { console.warn('[startup] football-routes not mounted:', e.message); } // softAuth so lab persistence + run caps bind to the verified session, not anonymous callers
// Cross-game SKILLPLAY: agent real-skills -> per-game abilities (scalable to forged agents)
try { app.use('/api/skillplay', require('./skillplay-routes')); } catch (e) { console.warn('[startup] skillplay-routes not mounted:', e.message); }
// SHADDAI 3D marketplace secure download: return GLB only after purchase proof (paybox-receipts.json)
app.get('/api/market/file', async (req, res) => {
  const arch = path.basename(req.query.arch || '');
  const tx = req.query.tx;
  if (!arch || !tx) return res.status(400).end();
  // Find receipt in paybox-receipts.json
  const receiptsPath = path.join(__dirname, 'data', 'paybox-receipts.json');
  let receipts = [];
  try {
    receipts = JSON.parse(fs.readFileSync(receiptsPath, 'utf8')) || [];
  } catch (e) { return res.status(404).end(); }
  const buyer = req.session?.shd_userid || 'guest';
  const purchased = receipts.some(r => r.user === buyer && r.txId === tx && r.itemId.startsWith('3d:') && r.itemId.endsWith(arch));
  if (!purchased) return res.status(403).end();
  // Serve the -final body (full 23-clip set) when one exists: the manifest and
  // every Forge loader point at <arch>-final.glb, so a purchased download must
  // not hand back the 1-clip <arch>.glb. Uploaded custom models have no -final
  // variant and fall through to their own file.
  const modelsDir = path.join(__dirname, '..', 'public', 'assets', 'forge-models');
  const finalPath = path.join(modelsDir, arch + '-final.glb');
  const glbPath = fs.existsSync(finalPath) ? finalPath : path.join(modelsDir, arch + '.glb');
  if (!fs.existsSync(glbPath)) return res.status(404).end();
  res.sendFile(glbPath);
});
// POST /api/forge/upload — save a GLB model file. Gated 2026-11-24 (SEV-4
// band-external fix #4): was "open for now" with no gate — any anonymous
// caller could write GLBs + manifest entries into public/. Admin-only now.
app.post('/api/forge/upload', requireAdmin, express.raw({ type: 'application/octet-stream', limit: '100mb' }), async (req, res) => {
  const buf = req.body;
  if (!buf || !buf.length) return res.status(400).json({ ok: false, error: 'no data' });
  const safeName = path.basename(Date.now().toString(36) + '.glb');
  const dest = path.join(__dirname, '..', 'public', 'assets', 'forge-models', safeName);
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    // Append to manifest.json
    const manifestPath = path.join(__dirname, '..', 'public', 'assets', 'forge-models', 'manifest.json');
    let manifest = { archetypes: {} };
    try { if (fs.existsSync(manifestPath)) manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch (e) {}
    const newId = safeName.replace('.glb', '').toLowerCase();
    if (!manifest.archetypes[newId]) {
      manifest.archetypes[newId] = { glb: '/assets/forge-models/' + safeName, thumb: '/assets/forge-models/' + safeName.replace('.glb', '.png') || '/assets/forge-models/placeholder.png', name: newId.replace(/^./, newId[0].toUpperCase()) };
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    res.json({ ok: true, id: newId });
  } catch (e) { res.status(500).json({ ok: false, error: String(e && e.message || e) }); }
});
// AURA self-improvement: background auto-warm (no-op unless AURA_AUTOWARM=true)
try { require('./lib/ops-registry').boot('aura-warmer', () => require('./aura-warmer').startAutoWarm()); } catch (_) {}
// Plug-in Payments — /api/stripe/{config,plans,create-checkout,verify}: hosted checkout links
// (Payment Links / Lemon Squeezy / Gumroad) OR full Stripe. Fixes the previously-404 billing buttons.
try { app.use('/api/stripe', require('./stripe-routes')); console.log('[prod] plug-in payments (/api/stripe) mounted'); }
catch (e) { console.warn('[prod] stripe-routes failed:', e.message); }
try { app.use('/api/media', require('./media-save')); console.log('[prod] media persistence (/api/media/save) mounted'); }
catch (e) { console.warn('[prod] media-save failed:', e.message); }
try { app.use('/api/media-gen', require('./media-gen')); console.log('[prod] media generation (/api/media-gen: music/video/capabilities) mounted'); }
catch (e) { console.warn('[prod] media-gen failed:', e.message); }
try { app.use('/api/achievements', require('./achievements').router); console.log('[prod] achievements + levels (/api/achievements) mounted'); }
catch (e) { console.warn('[prod] achievements failed:', e.message); }
// Server-side LLM proxy — browser calls this so provider keys never ship to the client
app.use('/api/llm', softAuth, require('./llm-proxy-routes'));
app.post('/api/agentic/run', global.__pikadonPremiumGate || ((req, res, next) => next()), express.json(), require('./lib/agent-tool-run').handler);  // function-calling agent runner — agents actually EXECUTE tools (PIKADON premium gate: free unless X402_ENABLED)
app.post('/api/orchestrate', express.json(), require('./lib/orchestrate').handler);      // SHADDAI orchestrator — decompose a task & route to the right specialists
// Mastery card RAG search — used by the MCP server, dashboards, and external clients.
// Merges the small mastery KB (rag-index) with the FULL 401K-chunk brain corpus
// (brain-index) so the landing page Knowledge Base search hits ALL of the info.
app.post('/api/mastery/search', express.json(), async (req, res) => {
  try {
    const { query, agent } = req.body || {};
    if (!query) return res.status(400).json({ error: 'query required' });
    const q = String(query).slice(0, 300);
    const agentId = String(agent || 'SHADDAI').toUpperCase();
    const namespace = 'kb_' + agentId.toLowerCase();
    const rag = require('./rag-index');
    const ragHits = (rag.searchUser(namespace, q, 5) || []).map(r => ({
      source: String(r.docName || 'mastery'), chunk: String(r.chunkText || '').slice(0, 300), score: r.score, corpus: 'mastery',
      kind: /^DIGEST_|^MASTERY_/.test(r.docName || '') ? 'digest' : 'transcript',
      timeLabel: r.timeLabel || null, deepLink: r.deepLink || null,
    }));
    let brainHits = [];
    try {
      const bi = require('./brain-index');
      brainHits = (bi.searchChunks(namespace, q, 5) || []).map(r => ({
        source: String(r.title || r.doc || namespace), chunk: String(r.text || r.chunkText || '').slice(0, 300), score: r.score, corpus: 'brain',
      }));
    } catch (_) { /* brain corpus unavailable — mastery only */ }
    const seen = new Set();
    const merged = [];
    for (const r of [...ragHits, ...brainHits]) {
      const key = (r.source || '') + '|' + (r.chunk || '').slice(0, 60);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(r);
    }
    res.json({ ok: true, count: merged.length, results: merged.slice(0, 8) });
  } catch (e) {
    res.status(500).json({ ok: false, error: String((e && e.message) || e) });
  }
});

// ── Web scrape → RAG brain ingest (POST /api/rag/scrape) ──────────────────────
// Scrapes a public https URL into the requested agent's knowledge base, writes a
// durable mastery .md, and live-indexes it (the boot rebuild dedupes by name).
// Body: { url, agent (e.g. ORACLE|zerox|nexus), slug?, maxChars? }
app.post('/api/rag/scrape', express.json(), (req, res) => {
  const rscrape = require('./lib/rag-scrape');
  rscrape.handler(req, res);
});
// WEB SEARCH — keyless engines (Google News RSS + DuckDuckGo, SerpAPI if the key
// is set). GET /api/search/web?q=&limit=. This is the route public/index.html
// + brain.html already call; it simply never existed until NEXUS wired it.
app.get('/api/search/web', (req, res) => {
  const ws = require('./lib/websearch');
  ws.handler(req, res);
});
// RESEARCH → LEARN — search live web, scrape the top public pages (SSRF-guarded),
// and fold them into a named agent KB so the brain grows from real data.
// POST /api/research/learn { q, agent='ORACLE', limit=3, maxChars=60000 }
app.post('/api/research/learn', express.json({ limit: '64kb' }), (req, res) => {
  const rl = require('./lib/research-learn');
  rl.handler(req, res);
});
// GRIDIRON PROSPECT — Game character saves, loads, and exports
app.use('/api/gridiron', softAuth, require('./routes/gridiron-routes'));
// CRYPTO DATA API — keyless, read-only façade over existing market proxies (/api/data/v1/*)
try { app.use(require('./crypto-data-routes')); console.log('[prod] crypto data API (/api/data/v1) mounted'); }
catch (e) { console.warn('[startup] crypto-data-routes not mounted:', e.message); }

// ============================================
// AGENTS API
// ============================================

app.get('/api/agents', (req, res) => {
  const agents = Object.entries(AGENTS).map(([key, agent]) => ({
    id: key,
    name: agent.name,
    role: agent.role,
    status: 'online',
    isCustom: false
  }));

  /* Forged agents belong in this list. Without them, an agent someone built in
     the Agent Forge exists in every store, answers correctly when addressed by
     id, and is still invisible everywhere the dashboard offers a choice — which
     reads to its owner as "it didn't work". Appended rather than merged so the
     council keeps its order, and non-fatal so a bad custom_agents.json can
     never take down the list of the seven. */
  try {
    const custom = require('./lib/agent-registry').listAgents().filter(a => a.isCustom);
    for (const a of custom) {
      agents.push({ id: a.id, name: a.name, role: a.role, emoji: a.emoji,
                    accent: a.accent, status: 'online', isCustom: true });
    }
  } catch (e) { console.warn('[agents] custom agents unavailable:', e && e.message); }

  res.json({ agents, total: agents.length });
});

// SECURITY: executions are indexed by agent, not user. Redact the content-bearing
// fields of executions that aren't the caller's so one user's prompts/results can't
// leak via these endpoints (metadata like agent/timestamp/status stays).
function _scopeExecs(list, uid) {
  return (list || []).map(function (e) {
    if (!e || e.userId === uid) return e;
    return Object.assign({}, e, { goal: undefined, prompt: undefined, input: undefined, result: undefined, output: undefined, response: undefined, answer: undefined, messages: undefined, _redacted: true });
  });
}

app.get('/api/agents/:name', softAuth, (req, res) => {
  const agent = AGENTS[req.params.name.toUpperCase()];
  if (!agent) {
    /* Not a council member — it may be a forged agent, whose ids are lowercase
       and dotless (agent_<ts>_<rand>) so they can never collide with the seven.
       Its stats live under its own name in the same execution database. */
    try {
      const reg = require('./lib/agent-registry');
      const custom = reg.loadCustomAgents().find(a => a && String(a.id) === String(req.params.name));
      if (custom) {
        const resolved = reg.resolveAgent(custom.id);
        return res.json({
          id: custom.id, name: custom.name, role: custom.role, emoji: custom.emoji,
          accent: resolved.accent, isCustom: true, status: 'online',
          skills: custom.skills || [], kits: custom.kits || [],
          walletKey: custom.walletKey || null,
          statistics: database.getStatistics(custom.name),
          history: _scopeExecs(database.getExecutionsForAgent(custom.name, 20), req.userId)
        });
      }
    } catch (e) { console.warn('[agents] custom lookup failed:', e && e.message); }
    return res.status(404).json({ error: 'Agent not found' });
  }

  const stats = database.getStatistics(agent.name);
  const history = database.getExecutionsForAgent(agent.name, 20);

  res.json({
    ...agent,
    stats,
    executionCount: history.length,
    recentExecutions: _scopeExecs(history, req.userId)
  });
});

app.get('/api/agents/:name/history', softAuth, (req, res) => {
  const agent = AGENTS[req.params.name.toUpperCase()];
  if (!agent) {
    return res.status(404).json({ error: 'Agent not found' });
  }

  const limit = parseInt(req.query.limit) || 100;
  const offset = parseInt(req.query.offset) || 0;

  const history = database.getExecutionsForAgent(agent.name, limit + offset);
  const paginated = _scopeExecs(history.slice(offset, offset + limit), req.userId);

  res.json({
    agent: agent.name,
    total: history.length,
    limit,
    offset,
    executions: paginated
  });
});

// ============================================
// SKILL EXECUTION
// ============================================

app.post('/api/agents/task', softAuth, async (req, res) => {
  try {
    const { agentName, task, context = {} } = req.body;

    if (!agentName || !task) {
      return res.status(400).json({ error: 'Missing agentName or task' });
    }

    const agent = AGENTS[agentName.toUpperCase()];
    if (!agent) {
      return res.status(404).json({ error: `Agent not found: ${agentName}` });
    }

    logger.info('SKILL_EXEC', `Executing task for ${agentName}`, { task });

    const startTime = Date.now();
    const result = await skillExecutor.executeSkill(agentName, {
      task,
      context,
      timestamp: new Date().toISOString()
    });

    const duration = Date.now() - startTime;

    await database.saveExecution({
      agentName,
      skill: 'task',
      input: { task, context },
      output: result,
      status: result.status,
      duration,
      timestamp: new Date().toISOString()
    });

    // Broadcast update
    broadcastUpdate('execution', {
      agent: agentName,
      status: result.status,
      duration
    });

    res.json({
      ...result,
      duration,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    logger.error('SKILL_EXEC', 'Error executing task', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// JOB MANAGEMENT (Marketplace)
// ============================================

app.get('/api/jobs', (req, res) => {
  const status = req.query.status || null;
  const limit = parseInt(req.query.limit) || 50;

  let jobs = database.queryJobs({ limit });

  if (status) {
    jobs = jobs.filter(j => j.status === status);
  }

  res.json({
    jobs,
    total: jobs.length,
    open: jobs.filter(j => j.status === 'open').length,
    inProgress: jobs.filter(j => j.status === 'in_progress').length,
    completed: jobs.filter(j => j.status === 'completed').length
  });
});

app.post('/api/jobs',
  validate && validate.validateBody({
    title: { type: 'string', required: true },
    description: 'string',
    reward: ['number', { min: 0 }],
    deadline: 'string',
    user: 'string',
    targetAgents: 'array'
  }) || ((req, res, next) => next()),
  async (req, res) => {
  try {
    const b = req.valid || req.body;
    const { title, description, targetAgents, reward, deadline } = b;
    const creator = b.user || req.userId || 'guest';

    if (!title || !description) {
      return res.status(400).json({ error: 'Missing title or description' });
    }

    const rewardUsd = Number(reward) || 0;
    const job = {
      id: `job_${Date.now()}`,
      title,
      description,
      targetAgents: targetAgents || [],
      reward: rewardUsd,
      creator,
      deadline,
      status: 'open',
      paymentStatus: rewardUsd > 0 ? 'pending' : 'na',
      escrowCredits: 0,
      createdAt: new Date().toISOString(),
      bids: []
    };

    // Payment gate: a paid job must have its reward held in escrow BEFORE it can
    // ever be awarded/executed. No funds held → job stays open but can't run.
    if (job.paymentStatus === 'pending') {
      const settle = require('./lib/paybox-settle');
      const escrowCredits = Math.ceil(rewardUsd * 1000); // 1 SHAD-Credit = $0.001
      try {
        const esc = await settle.holdEscrow({
          buyer: creator,
          jobId: job.id,
          amountCredits: escrowCredits,
          reason: 'job:' + job.id
        });
        job.escrowCredits = esc.held;
        job.paymentStatus = 'held_in_escrow';
      } catch (e) {
        return res.status(e.status || 402).json({
          error: e.message || 'insufficient credits to hold job escrow',
          gated: true,
          job: { id: job.id, paymentStatus: 'pending' }
        });
      }
    }

    await database.saveJob(job);
    logger.info('JOB', `Job created: ${job.id}`, { title, creator, paymentStatus: job.paymentStatus });

    broadcastUpdate('job_created', { jobId: job.id, title, paymentStatus: job.paymentStatus });

    res.json(job);
  } catch (error) {
    logger.error('JOB', 'Error creating job', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/jobs/:jobId', (req, res) => {
  const job = database.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  res.json(job);
});

app.get('/api/jobs/:jobId/bids', (req, res) => {
  const job = database.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  const bids = job.bids || [];
  const sorted = bids.sort((a, b) => a.amount - b.amount);

  res.json({
    jobId: job.id,
    totalBids: bids.length,
    bids: sorted,
    lowestBid: sorted[0],
    averageBid: sorted.length > 0
      ? (bids.reduce((sum, b) => sum + b.amount, 0) / bids.length).toFixed(2)
      : null
  });
});

app.post('/api/jobs/:jobId/bids',
  validate && validate.validateBody({
    agentName: { type: 'string', required: true },
    amount: ['number', { required: true, min: 1 }],
    deliveryDays: ['number', { min: 0 }]
  }) || ((req, res, next) => next()),
  async (req, res) => {
  try {
    const b = req.valid || req.body;
    const { agentName, amount, deliveryDays } = b;

    const job = database.getJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const bid = {
      id: `bid_${Date.now()}`,
      jobId: job.id,
      agentName,
      amount,
      deliveryDays,
      status: 'submitted',
      createdAt: new Date().toISOString()
    };

    job.bids = job.bids || [];
    job.bids.push(bid);

    await database.saveJob(job);
    logger.info('BID', `Bid submitted for job ${job.id}`, { agentName, amount });

    broadcastUpdate('bid_submitted', {
      jobId: job.id,
      bidId: bid.id,
      agentName,
      amount
    });

    res.json(bid);
  } catch (error) {
    logger.error('BID', 'Error submitting bid', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/jobs/:jobId/award',
  validate && validate.validateBody({
    bidId: { type: 'string', required: true },
    agentName: { type: 'string', required: true }
  }) || ((req, res, next) => next()),
  async (req, res) => {
  try {
    const b = req.valid || req.body;
    const { bidId, agentName } = b;

    const job = database.getJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const bid = job.bids?.find(b => b.id === bidId);
    if (!bid) {
      return res.status(404).json({ error: 'Bid not found' });
    }

    // Payment gate: a paid job can only be awarded once its reward is held in
    // escrow. This guarantees the working agent will be paid and the buyer's
    // funds are reserved — no unpaid job ever starts work.
    if (job.paymentStatus === 'pending' && job.reward > 0) {
      const settle = require('./lib/paybox-settle');
      const hold = settle.escrowFor(job.id);
      if (!hold || hold.status !== 'held') {
        return res.status(402).json({ error: 'Job reward not held in escrow — award blocked', gated: true, paymentStatus: job.paymentStatus });
      }
      job.paymentStatus = 'held_in_escrow';
    }

    job.status = 'in_progress';
    job.awardedTo = agentName;
    job.awardedBidId = bidId;
    job.awardedAt = new Date().toISOString();

    bid.status = 'awarded';

    await database.saveJob(job);
    logger.info('AWARD', `Job awarded to ${agentName}`, { jobId: job.id, bidId });

    broadcastUpdate('job_awarded', {
      jobId: job.id,
      agentName,
      bidId,
      amount: bid.amount
    });

    res.json({
      jobId: job.id,
      awardedTo: agentName,
      amount: bid.amount,
      deliveryDays: bid.deliveryDays,
      awardedAt: job.awardedAt
    });
  } catch (error) {
    logger.error('AWARD', 'Error awarding job', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// BATCH JOB EXECUTION
// ============================================

app.post('/api/batch/jobs', (req, res) => {
  try {
    const { tasks, priority = 'normal' } = req.body;

    if (!Array.isArray(tasks) || tasks.length === 0) {
      return res.status(400).json({ error: 'Invalid tasks array' });
    }

    const job = batchQueue.createJob({
      tasks,
      priority,
      createdAt: new Date().toISOString()
    });

    logger.info('BATCH', `Batch job created: ${job.id}`, { taskCount: tasks.length });

    res.json({
      jobId: job.id,
      status: job.status,
      progress: job.progress,
      total: job.total
    });
  } catch (error) {
    logger.error('BATCH', 'Error creating batch job', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/batch/jobs/:jobId', (req, res) => {
  const job = batchQueue.getJob(req.params.jobId);
  if (!job) {
    return res.status(404).json({ error: 'Batch job not found' });
  }

  res.json(job);
});

// ============================================
// MARKETPLACE ANALYTICS
// ============================================

app.get('/api/marketplace', (req, res) => {
  const cached = cache.get('marketplace');
  if (cached) {
    return res.json(cached);
  }

  const jobs = database.queryJobs({ limit: 1000 });

  const stats = {
    totalJobs: jobs.length,
    openJobs: jobs.filter(j => j.status === 'open').length,
    inProgress: jobs.filter(j => j.status === 'in_progress').length,
    completed: jobs.filter(j => j.status === 'completed').length,
    totalValueListed: jobs.reduce((sum, j) => sum + (j.reward || 0), 0),
    averageJobValue: jobs.length > 0
      ? (jobs.reduce((sum, j) => sum + (j.reward || 0), 0) / jobs.length).toFixed(2)
      : 0,
    topAgents: Array.from(new Map(
      jobs
        .filter(j => j.awardedTo)
        .map(j => [j.awardedTo, (j.reward || 0)])
        .reduce((map, [agent, reward]) => {
          map.set(agent, (map.get(agent) || 0) + reward);
          return map;
        }, new Map())
        .entries()
    ))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([agent, earnings]) => ({ agent, earnings })),
    recentJobs: jobs.slice(0, 5)
  };

  cache.set('marketplace', stats, 30000);
  res.json(stats);
});

// ============================================
// ANALYTICS DASHBOARD
// ============================================

app.get('/api/analytics/dashboard', (req, res) => {
  const timeRange = req.query.range || '24h';

  const executions = database.queryExecutions({ limit: 10000 });

  const agentMetrics = {};
  for (const exec of executions) {
    if (!agentMetrics[exec.agentName]) {
      agentMetrics[exec.agentName] = {
        agent: exec.agentName,
        executions: 0,
        successful: 0,
        failed: 0,
        avgDuration: 0,
        totalCost: 0
      };
    }

    const metrics = agentMetrics[exec.agentName];
    metrics.executions++;
    if (exec.status === 'SUCCESS') metrics.successful++;
    if (exec.status === 'ERROR') metrics.failed++;
    metrics.avgDuration = (metrics.avgDuration + (exec.duration || 0)) / metrics.executions;
    metrics.totalCost += exec.costEstimate || 0;
  }

  const dashboard = {
    timeRange,
    generatedAt: new Date().toISOString(),
    summary: {
      totalExecutions: executions.length,
      successRate: executions.length > 0
        ? ((executions.filter(e => e.status === 'SUCCESS').length / executions.length) * 100).toFixed(1) + '%'
        : '0%',
      averageDuration: executions.length > 0
        ? (executions.reduce((sum, e) => sum + (e.duration || 0), 0) / executions.length).toFixed(0) + 'ms'
        : '0ms',
      totalCost: '$' + executions.reduce((sum, e) => sum + (e.costEstimate || 0), 0).toFixed(2)
    },
    agentMetrics: Object.values(agentMetrics)
      .sort((a, b) => b.executions - a.executions)
      .slice(0, 20),
    topSkills: Array.from(new Map(
      executions.map(e => [e.skillName, (executions.filter(x => x.skillName === e.skillName).length)])
    ))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([skill, count]) => ({ skill, count })),
    requestMetrics: requestTracker.getMetrics(),
    cacheStats: cache.stats()
  };

  cache.set('analytics', dashboard, 60000);
  res.json(dashboard);
});

// ============================================
// EXECUTION HISTORY
// ============================================

app.get('/api/executions', (req, res) => {
  const { agent, skill, status, limit = 50 } = req.query;
  const filter = { limit: parseInt(limit) };

  if (agent) filter.agent = agent;
  if (skill) filter.skill = skill;
  if (status) filter.status = status;

  const executions = database.queryExecutions(filter);
  res.json({ executions, total: executions.length });
});

// Named sub-routes must come before /:id wildcard
app.get('/api/executions/history', softAuth, (req, res) => {
  try {
    const history = agentInvocation.getExecutionHistory({
      agentName: req.query.agentName,
      status: req.query.status,
      page: parseInt(req.query.page) || 1,
      pageSize: parseInt(req.query.pageSize) || 50
    });
    // SECURITY: redact content of executions that aren't the caller's.
    if (Array.isArray(history)) return res.json(_scopeExecs(history, req.userId));
    if (history && typeof history === 'object') {
      ['executions', 'items', 'history', 'results'].forEach(function (k) {
        if (Array.isArray(history[k])) history[k] = _scopeExecs(history[k], req.userId);
      });
    }
    res.json(history);
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.get('/api/executions/metrics', (req, res) => {
  try {
    res.json(agentInvocation.getPerformanceMetrics(req.query.agentName));
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.get('/api/executions/stats', (req, res) => {
  try {
    res.json(agentInvocation.getStatistics());
  } catch (error) { res.status(500).json({ error: error.message }); }
});
app.get('/api/executions/active', (req, res) => {
  try {
    res.json(agentInvocation.getActiveExecutions());
  } catch (error) { res.status(500).json({ error: error.message }); }
});

app.get('/api/executions/:id', (req, res) => {
  const execution = database.getExecution(req.params.id);
  if (!execution) {
    return res.status(404).json({ error: 'Execution not found' });
  }
  res.json(execution);
});

// ============================================
// GENERATED FILES
// ============================================

app.get('/api/generated-files', softAuth, _requireSignedIn, (req, res) => {
  const dir = path.join(__dirname, '../generated-output');
  const files = [];

  if (fs.existsSync(dir)) {
    const items = fs.readdirSync(dir);
    items.forEach(file => {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      files.push({
        name: file,
        size: stat.size,
        created: stat.birthtime,
        modified: stat.mtime
      });
    });
  }

  res.json({ files, total: files.length });
});

app.get('/api/generated-files/:name', softAuth, _requireSignedIn, (req, res) => {
  const genDir = path.resolve(__dirname, '../generated-output');
  const filePath = path.resolve(genDir, req.params.name);

  // Traversal containment: a crafted :name must never escape the
  // generated-output sandbox. (Verified 2026-11-15: the plain ../ form 404'd,
  // but resolve+prefix makes the guarantee explicit rather than incidental.)
  if (!filePath.startsWith(genDir + path.sep)) {
    return res.status(404).json({ error: 'File not found' });
  }

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }

  const content = fs.readFileSync(filePath, 'utf8');
  res.json({ name: req.params.name, content });
});

// ============================================
// AUTHENTICATION
// ============================================

// SECURITY (found 2026-09-17): this is the ACTUAL live login endpoint --
// backend/auth-routes.js defines a properly rate-limited /login (5/min per
// email-or-IP, via express-rate-limit) but that whole router is never
// require()'d/mounted anywhere in this file, so it was dead code. This route
// had no login-specific limiter at all -- only the generic /api 150-req/min
// limiter applied, which is far too permissive for password brute-forcing.
// Reusing the same express-rate-limit package (already installed, already
// used by the dead router) rather than pulling in the whole parallel router,
// to keep this a minimal, low-risk fix on the route that's actually live.
const loginRateLimit = require('express-rate-limit')({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.body && req.body.email) || req.ip,
  message: { error: 'Too many login attempts. Please try again in a minute.' }
});

app.post('/api/auth/login', loginRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body;
    // CRITICAL BUG (found + fixed 2026-09-17): this called authService.authenticate,
    // a method that has never existed on this module (it exports `login`, not
    // `authenticate`) -- every single login attempt through this endpoint threw
    // "authService.authenticate is not a function" and was caught by the catch
    // block below, returning a 401 to every real user trying to sign in with
    // email/password. Guest mode was the only way anyone could actually get in.
    const result = await authService.login(email, password);
    logger.info('AUTH', `Login successful for ${email}`);
    res.json(result);
  } catch (error) {
    logger.warn('AUTH', `Login failed for ${req.body.email}`, { error: error.message });
    res.status(401).json({ error: error.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  logger.info('AUTH', 'Logout successful');
  res.json({ success: true });
});

// POST /api/auth/guest — mint a signed, non-forgeable identity for an anonymous
// browser (see auth-service.js issueGuestToken for the full rationale). Rate
// limited so a caller can't farm unlimited fresh identities on demand.
try {
  const { rateLimit } = require('./auth-guard');
  app.post('/api/auth/guest', rateLimit({ windowMs: 60000, max: 5 }), (req, res) => {
    try {
      const result = authService.issueGuestToken();
      res.json({ success: true, ...result });
    } catch (error) {
      logger.error('AUTH', 'Guest token issue error', { error: error.message });
      res.status(500).json({ error: 'could not issue guest token' });
    }
  });
} catch (e) { console.warn('[auth] /api/auth/guest not mounted:', e.message); }

// ============================================
// BILLING
// ============================================

// /api/billing/tiers is handled by api-proxy-routes.js (has full tier definitions)

app.post('/api/billing/subscribe', require('./auth-guard').softAuth, require('./auth-guard').requireRealUser, async (req, res) => {
  try {
    const userId = req.userId; // never from the body (purchase attribution spoofing)
    const { tier } = req.body || {};
    const subscription = await billingService.createSubscription(userId, tier);
    logger.info('BILLING', `Subscription created for ${userId}`, { tier });
    res.json(subscription);
  } catch (error) {
    logger.error('BILLING', 'Subscription error', { error: error.message });
    res.status(400).json({ error: error.message });
  }
});

// ============================================
// DATABASE MANAGEMENT
// ============================================

app.post('/api/database/cleanup', require('./auth-guard').requireAdminUser, async (req, res) => {
  try {
    const ageThresholdDays = req.body.ageThresholdDays || 90;
    const result = await database.cleanupOldData(ageThresholdDays);
    logger.info('DATABASE', 'Cleanup completed', result);
    res.json(result);
  } catch (error) {
    logger.error('DATABASE', 'Cleanup error', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/database/size', require('./auth-guard').requireAdminUser, (req, res) => {
  const size = database.getDatabaseSize();
  res.json(size);
});

app.post('/api/database/export', require('./auth-guard').requireAdminUser, async (req, res) => {
  try {
    const format = req.body.format || 'json';
    const result = await database.exportData();
    logger.info('DATABASE', 'Export completed');
    res.json(result);
  } catch (error) {
    logger.error('DATABASE', 'Export error', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

// Job workflow routes handled above (lines ~767-934 via jobWorkflow engine) and via apiProxyRoutes

// ============================================
// AGENT INVOCATION ENGINE
// ============================================

// Invoke an agent skill
app.post('/api/agents/:agentName/invoke/:skillName', softAuth, async (req, res) => {
  try {
    const { agentName, skillName } = req.params;
    const { inputs = {}, maxRetries, timeout } = req.body;

    const result = await agentInvocation.invokeAgent(agentName, skillName, inputs, {
      maxRetries,
      timeout
    });

    logger.info('AGENT', `Invoked ${agentName}::${skillName}`);
    res.json(result);
  } catch (error) {
    logger.error('AGENT', 'Error invoking agent', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

// Get agent status
app.get('/api/agents/:agentName/status', async (req, res) => {
  try {
    const status = await agentInvocation.getAgentStatus(req.params.agentName);
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get all agents status
app.get('/api/agents/status/all', async (req, res) => {
  try {
    const status = await agentInvocation.getAllAgentsStatus();
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// executions/history, /metrics, /stats, /active — defined earlier before /:id wildcard

// Cancel execution
app.post('/api/executions/:executionId/cancel', (req, res) => {
  try {
    const result = agentInvocation.cancelExecution(req.params.executionId);
    if (result.status === 'error') {
      return res.status(404).json(result);
    }
    logger.info('AGENT', `Execution cancelled: ${req.params.executionId}`);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// TURTLE VIDEO GENERATION
// ============================================

app.use('/api/skills/turtle', turtleRouter);

// ============================================
// AGENT INTEGRATION ENDPOINTS
// ============================================

app.get('/api/agents/health', async (req, res) => {
  try {
    const health = await agentIntegration.checkAllAgents();
    res.json({ agents: health, timestamp: new Date().toISOString() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/agents/:name/health', async (req, res) => {
  try {
    const health = await agentIntegration.checkAgentHealth(req.params.name);
    res.json(health);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/agents/:name/skills', async (req, res) => {
  try {
    const skills = await agentIntegration.getAgentSkills(req.params.name);
    res.json(skills);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/agents/:name/skill/:skillName', async (req, res) => {
  try {
    const result = await agentIntegration.executeAgentSkill(
      req.params.name,
      req.params.skillName,
      req.body
    );
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/jobs/:jobId/route', async (req, res) => {
  try {
    const jobId = req.params.jobId;
    const job = database.getJob(jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    const route = await agentIntegration.routeJobToAgent(job);
    res.json(route);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/jobs/:jobId/execute', async (req, res) => {
  try {
    const jobId = req.params.jobId;
    const { agent } = req.body;
    const job = database.getJob(jobId);
    if (!job) return res.status(404).json({ error: 'Job not found' });

    // Payment gate: a paid job must have its reward held in escrow before any
    // agent is allowed to run it. No hold → no execution. Free jobs (reward 0)
    // are unaffected.
    if (job.reward > 0 && job.paymentStatus !== 'held_in_escrow') {
      return res.status(402).json({ error: 'Job reward not in escrow — execution blocked', gated: true, paymentStatus: job.paymentStatus });
    }

    const execution = await agentIntegration.executeJobWithAgents(jobId, job, agent);

    // Release escrow to the working agent once the job actually runs. Idempotent
    // (a release is a no-op if the hold is already released/refunded).
    if (job.reward > 0 && execution) {
      try {
        const settle = require('./lib/paybox-settle');
        const rel = await settle.releaseEscrow({ jobId, toAgent: agent || job.awardedTo || 'SHADDAI' });
        if (rel.released) {
          job.paymentStatus = 'released';
          job.releasedAt = new Date().toISOString();
          await database.saveJob(job);
          logger.info('JOB', `Escrow released for job ${jobId} to ${rel.toAgent} ($${(rel.amount / 1000).toFixed(3)})`);
        }
      } catch (e) {
        logger.warn('JOB', `Escrow release for ${jobId} deferred`, { error: e.message });
      }
    }

    res.json(execution);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/shaddai/orchestrate', async (req, res) => {
  try {
    const { task, context } = req.body;
    const result = await agentIntegration.callSHADDAI(task, context);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/pikadon/audit', async (req, res) => {
  try {
    const { jobData = { id: 'adhoc-' + Date.now(), title: 'Ad-hoc audit', payload: (req.body || {}) } } = req.body || {};
    const result = await agentIntegration.pikadonSecurityAudit(jobData);
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// FRONTEND FALLBACK
// ============================================

// ── Shaddai Worlds + Federation (MUST be before the catch-all) ──
app.get('/world',           (req, res) => res.sendFile(path.join(__dirname, '../public/SHADDAI-WORLD-3D.html')));
app.get('/shop',            (req, res) => res.sendFile(path.join(__dirname, '../public/shop.html')));
app.get('/shop.html',       (req, res) => res.sendFile(path.join(__dirname, '../public/shop.html')));
app.get('/world3d',         (req, res) => res.sendFile(path.join(__dirname, '../public/SHADDAI-WORLD-3D.html')));
app.get('/world-complete',  (req, res) => res.sendFile(path.join(__dirname, '../public/SHADDAI-WORLD-COMPLETE.html')));
// legacy world aliases — their HTML files were archived; redirect to the canonical world (no more 500s)
['/world-master', '/world-api', '/world-new', '/world-build'].forEach(p => app.get(p, (req, res) => res.redirect('/world')));
try { app.use(require('./federation-routes')); console.log('[prod] federation (A2A + MCP + portals) mounted'); }
catch (e) { console.warn('[prod] federation failed:', e.message); }
// softAuth so the Esoteric Archive / Wing's premium gates check the verified
// session's real billing tier, never a caller-supplied body/query field --
// see the SECURITY comment on realTier() inside the file.
try { app.use(softAuth, require('./district-routes')); console.log('[prod] districts mounted'); }
catch (e) { console.warn('[prod] districts failed:', e.message); }
try { app.use(require('./portal-admin-routes')); console.log('[prod] portal-admin mounted'); }
catch (e) { console.warn('[prod] portal-admin failed:', e.message); }
try { app.use(softAuth, require('./museum-routes')); console.log('[prod] museum mounted'); }
catch (e) { console.warn('[prod] museum failed:', e.message); }
try { app.use(require('./x402-routes')); console.log('[prod] x402 ledger mounted'); }
catch (e) { console.warn('[prod] x402 failed:', e.message); }
try { app.use(require('./reputation-routes')); console.log('[prod] reputation + VCs mounted'); }
catch (e) { console.warn('[prod] reputation failed:', e.message); }
try { app.use(require('./referral-routes')); console.log('[prod] referral flywheel mounted'); }
catch (e) { console.warn('[prod] referral failed:', e.message); }
// S.A.P. (Shaddai Asimov Project) -- green-initiative payments leg:
// transparent treasury, tree payments, Hyperliquid read-only market data.
// No route in this file can place an order, sign a transaction, or move funds.
try { app.use(require('./sap-routes')); console.log('[prod] SAP treasury + tree payments mounted (/api/sap/*)'); }
catch (e) { console.warn('[prod] sap-routes failed:', e.message); }
// SAP showcase + EduTwin static site. Point SAP_CANOPY_DIR at the sap-canopy
// folder of the shaddai-asimov-project repo; falls back to a sibling ./sap-canopy.
try {
  const _fs = require('fs');
  const _sapDir = process.env.SAP_CANOPY_DIR
    || path.join(__dirname, '..', 'sap-canopy');
  if (_fs.existsSync(path.join(_sapDir, 'showcase.html'))) {
    app.use('/sap', express.static(_sapDir, { maxAge: '1h', index: 'showcase.html' }));
    console.log('[prod] SAP showcase mounted at /sap/ (' + _sapDir + ')');
  } else {
    console.log('[prod] SAP showcase not found - set SAP_CANOPY_DIR to the sap-canopy folder');
  }
} catch (e) { console.warn('[prod] SAP showcase mount failed:', e.message); }
try { app.use(require('./agent-room-routes')); console.log('[prod] canonical agent-rooms mounted'); }
catch (e) { console.warn('[prod] agent-rooms failed:', e.message); }
// Race track (fix/world-gaps 2026-11-11): race-service + race-routes existed in
// code but were never mounted, so no /api/race endpoint was live. Heat control
// stays service-gated (x-admin-token) inside race-routes; entry/result are
// player-facing. No cash-out endpoint exists by design.
try { app.use('/api/race', require('./race-routes')()); console.log('[prod] race routes mounted (/api/race)'); }
catch (e) { console.warn('[prod] race routes failed:', e.message); }
try { app.use(require('./markets-routes')); console.log('[prod] markets mounted'); }
catch (e) { console.warn('[prod] markets failed:', e.message); }
try { app.use(require('./admin-routes')); console.log('[prod] admin privileges mounted'); }
catch (e) { console.warn('[prod] admin failed:', e.message); }
try { app.use(softAuth, require('./games-routes')); console.log('[prod] games leaderboard mounted'); }   // softAuth so /api/games/score derives its user from the verified session, not the body (G-12)
catch (e) { console.warn('[prod] games failed:', e.message); }
try { app.use('/api/arcade', require('./arcade-routes')); console.log('[prod] agent arcade mounted'); }
catch (e) { console.warn('[prod] arcade failed:', e.message); }
// The Hall (Shaddai-Arcade/Royale merge, 2026-09-14): blackjack + watch-
// and-bet packs on the arcade games above, seat/mailbox/Sparks/Lens all
// in-process now -- see backend/hall/routes.js's header for what changed.
// Named "casino" (not "hall") deliberately: this repo already has an
// unrelated, pre-existing "Hall" (the Telegram community hub above,
// /api/hall/*) -- this is the blackjack/agent-bet game room from the old
// Shaddai-Arcade repo, served at /api/casino/* and public/casino.html.
try { app.use(require('./hall/routes')()); console.log('[prod] casino (blackjack/arcade-bet) platform mounted'); }
catch (e) { console.warn('[prod] casino platform failed:', e.message); }
try { app.use('/api/realms', require('./realms-routes')); console.log('[prod] shaddai realms mounted'); }
catch (e) { console.warn('[prod] realms failed:', e.message); }
try { app.use(softAuth, require('./bazaar-routes')); console.log('[prod] bazaar marketplace mounted'); }
catch (e) { console.warn('[prod] bazaar failed:', e.message); }
try { app.use(softAuth, require('./results-routes')); console.log('[prod] results inbox mounted'); }
catch (e) { console.warn('[prod] results-routes failed:', e.message); }
try { app.use(softAuth, require('./gallery-routes')); console.log('[prod] creator gallery mounted'); }
catch (e) { console.warn('[prod] gallery failed:', e.message); }
// softAuth so /run and /receipts use the verified session (req.userId), never a
// caller-supplied body/query field -- see the SECURITY comments inside the file.
try { app.use(softAuth, require('./skills-market-routes')); console.log('[prod] skills market mounted'); }
catch (e) { console.warn('[prod] skills market failed:', e.message); }
try { app.use(require('./shop-routes')); console.log('[prod] shop mounted'); }
catch (e) { console.warn('[prod] shop failed:', e.message); }
try { app.use(require('./ainl-routes')); console.log('[prod] AINL workflows mounted'); }
catch (e) { console.warn('[prod] AINL failed:', e.message); }
try { app.use(require('./neocortex-routes')); console.log('[prod] neocortex memory mounted'); }
catch (e) { console.warn('[prod] neocortex failed:', e.message); }
try { app.use(require('./wallet-routes')); console.log('[prod] x402-v2 wallet mounted'); }
catch (e) { console.warn('[prod] wallet failed:', e.message); }
try { app.use(require('./hire-routes')); console.log('[prod] agent hire mounted'); }
catch (e) { console.warn('[prod] hire failed:', e.message); }
try { app.use(require('./analytics-routes')); console.log('[prod] analytics mounted'); }
catch (e) { console.warn('[prod] analytics failed:', e.message); }
try { app.use('/api/coin-launch', softAuth, require('./coin-launch-routes')); console.log('[prod] coin launch kit mounted'); }
catch (e) { console.warn('[prod] coin-launch failed:', e.message); }
try { app.use('/api/thread-pack', softAuth, require('./thread-pack-routes')); console.log('[prod] thread pack mounted'); }
catch (e) { console.warn('[prod] thread-pack failed:', e.message); }
try { app.use(require('./quickstart-routes')); console.log('[prod] quickstart wizard mounted'); }
catch (e) { console.warn('[prod] quickstart failed:', e.message); }
app.use('/games', express.static(path.join(__dirname, '..', 'public', 'games')));

// ── Shaddai Realms — 2.5D isometric RPG (Vite/Phaser SPA), served static (MUST be before the catch-all) ──
const REALMS_DIST = path.join(__dirname, '../public/realms');
app.use('/realms', express.static(REALMS_DIST, { maxAge: '1d', index: 'index.html' }));
// SPA fallback: any /realms/* sub-path that isn't a static asset resolves to index.html.
app.get('/realms/*', (req, res) => res.sendFile(path.join(REALMS_DIST, 'index.html')));
// Self-heal the 7 council character images on boot (forge-art is gitignored → regenerate from HF env keys)
try { require('./lib/char-gen').ensureCouncilChars(); } catch (e) { console.warn('[prod] council self-heal skipped:', e.message); }

// Landing page = the 4-module selector (enter.html) — the front door. It offers
// the cinematic descent, the full story (home.html), the dashboard, and Simple
// Mode. home.html is NOT retired: it is module 2, still served at /home.html.
// The Codex almanac lives at /codex, the full dashboard app at /dashboard.
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/enter.html'));
});
app.get('/codex', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/codex.html'));
});
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});
// RAG brain — the 7-agent knowledge system UI (knowledge bases + live cloud search).
app.get('/brain', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/brain.html'));
});
// Flat RAG brain — the mobile-friendly read view (no 3D): agents, tools, wallets,
// accurate routed + grounded ask. Same backend, single shared connection.
app.get('/rag', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/rag.html'));
});

// API 404 GUARD — any unmatched /api/* path returns JSON, never the SPA HTML.
// Without this the catch-all below serves index.html for a missing endpoint, and the
// client's res.json() blows up with "Unexpected token '<', <!DOCTYPE...". This keeps
// failed fetches as clean JSON 404s (e.g. the 3D world loading inside the dashboard).
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: 'Not found', path: req.path, method: req.method });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// ============================================
// ERROR HANDLER
// ============================================

app.use((err, req, res, next) => {
  const errorId = crypto.randomBytes(6).toString('hex');
  logger.error('HTTP', 'Unhandled error', {
    error: err.message,
    stack: err.stack,
    url: redactUrl(req.originalUrl || req.url || ''),
    method: req.method,
    requestId: req.id,
    errorId
  });

  // Double-send guard: if the response already started, hand off to Express.
  if (res.headersSent || res.writableEnded) return next(err);

  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cache-Control', 'no-store');
  } catch (_) {}

  const status = err.status || 500;
  res.status(status).json({
    error: 'Internal Server Error',
    // Never leak internal message/stack in production for 5xx.
    message: (process.env.NODE_ENV === 'production' && status >= 500) ? undefined : err.message,
    requestId: req.id,
    errorId
  });
});

// ============================================
// GRACEFUL SHUTDOWN
// ============================================

// nodebestpractices #2.2 — catch unhandled async errors before they silently crash the process
process.on('unhandledRejection', (reason, promise) => {
  logger.error('PROCESS', 'Unhandled promise rejection', { reason: String(reason) });
  // Don't exit — log and continue. Crashing on every unhandled rejection kills the server
  // for network timeouts and cancelled requests that we can't always control.
});

process.on('uncaughtException', (err) => {
  logger.error('PROCESS', 'Uncaught exception — shutting down safely', { error: err.message, stack: err.stack });
  // uncaughtException means the process is in unknown state — exit and let the OS restart it
  process.exit(1);
});

process.on('SIGTERM', () => {
  logger.info('SERVER', 'SIGTERM received, shutting down gracefully');

  server.close(() => {
    logger.info('SERVER', 'HTTP server closed');
    process.exit(0);
  });

  // Force exit after 30 seconds
  setTimeout(() => {
    logger.error('SERVER', 'Forced shutdown after timeout');
    process.exit(1);
  }, 30000);
});

// ============================================
// START SERVER
// ============================================

const PORT = process.env.PORT || 3000;

// Only listen when run directly (not when imported by Vercel serverless)
if (!process.env.VERCEL_ENV) {
  // SHADDAI Agent Academy — socket layer (/ws/academy + /sse/academy with replay)
  try { require('./academy-socket').init(app, wss, require('./lib/academy-engine')); }
  catch (e) { console.warn('[academy] socket init skipped:', e && e.message); }
  // SHADDAI Arena — socket layer (/ws/arena/:matchId with 50-event replay)
  try { require('./arena/socket').init(wss, require('./arena/matchmaker')); }
  catch (e) { console.warn('[arena] socket init skipped:', e && e.message); }
  server.listen(PORT, () => {
    const ops = require('./lib/ops-registry');
    logger.info('SERVER', `SHADDAI Production Server v62 started on port ${PORT}`);

    // ── TELEGRAM LANES — exactly ONE broadcaster fleet-wide ─────────────────
    // 2026-10-12: the broadcast lock is a LOCAL file, so the Render deployment
    // and this server each "owned" it on their own filesystem and BOTH ran the
    // signal/news/pnl lanes with the same bot token — the double-sending. The
    // standalone (tg-signals-standalone.js) is the single broadcaster; servers
    // run these lanes ONLY when TG_LANES=1 AND they hold the lock. Render (no
    // env var) is now a pure web API. This also stops the stale in-memory call
    // record from overwriting resets, and the ungated discovery loop from
    // seeding boosted scam entries every 10 minutes.
    const tgOwner = (process.env.TG_LANES === '1') && (() => { try { return require('./telegram-core').acquireBroadcastLock(); } catch (e) { return false; } })();
    if (tgOwner) {
      // Public DexScreener → Telegram signals feed (no-op unless TELEGRAM_BOT_TOKEN + TELEGRAM_CHANNEL set).
      try { ops.boot('tg-signals', () => require('./telegram-signals').startTelegramSignals()); } catch (e) { console.warn('[tg-signals] init skipped:', e && e.message); }
      // Interactive Telegram bot — long-polls for commands (no-op unless TELEGRAM_BOT_TOKEN set).
      try { ops.boot('tg-bot', () => { require('./telegram-bot').startTelegramBot(); return () => require('./telegram-bot').stopTelegramBot(); }); } catch (e) { console.warn('[tg-bot] init skipped:', e && e.message); }
      // Scheduled market-pulse / news broadcaster (dashboard-configurable interval).
      try { ops.boot('tg-news', () => require('./telegram-news').startNewsPoster()); } catch (e) { console.warn('[tg-news] init skipped:', e && e.message); }
      // Call PNL tracker — re-prices calls, posts milestone wins, powers hit-rate stats.
      try { ops.boot('tg-pnl', () => require('./telegram-pnl').startTracker()); } catch (e) { console.warn('[tg-pnl] init skipped:', e && e.message); }
      // DexScreener discovery loop → pushes new boosted tokens into signals.
      try { ops.boot('tg-discovery', () => require('./telegram-pnl').startDiscovery()); console.log('[discovery] DexScreener boosted-token discovery armed'); } catch (e) { console.warn('[discovery] init skipped:', e && e.message); }
      console.log('[tg] this server owns broadcasting — TG lanes started.');
    } else {
      console.log('[tg] TG lanes OFF on this process (standalone bot owns broadcasting; set TG_LANES=1 to override).');
    }
    // @TurtleMusicBot — dedicated music bot (no-op unless TURTLE_MUSIC_BOT_TOKEN set).
    try { ops.boot('turtle-music-bot', () => { require('./turtle-music-bot').start(); return () => require('./turtle-music-bot').stop(); }); } catch (e) { console.warn('[turtle-music-bot] init skipped:', e && e.message); }

    // ── KEEP-ALIVE: Render's free plan spins the service DOWN after ~15 min idle, which stops the
    // signal pollers (no calls when nobody's visiting). Self-ping the public URL every ~10 min so the
    // instance stays awake 24/7 and the pollers keep running. (Render auto-sets RENDER_EXTERNAL_URL.)
    try {
      const selfUrl = process.env.RENDER_EXTERNAL_URL || process.env.SELF_PING_URL;
      if (selfUrl && ops.enabled('keep-alive')) {
        let firstPing = true;
        const ping = () => {
          fetch(selfUrl.replace(/\/$/, '') + '/api/model/health')
            .then((r) => { if (firstPing) { firstPing = false; console.log('[keep-alive] first self-ping answered HTTP', r.status, '— keep-alive verified live'); } })
            .catch((e) => { if (firstPing) { firstPing = false; console.warn('[keep-alive] ⚠ first self-ping FAILED:', e && e.message, '— check SELF_PING_URL/RENDER_EXTERNAL_URL, spin-down protection is NOT working'); } });
        };
        const ka = setInterval(ping, 10 * 60 * 1000);   // every 10 min (< Render's ~15 min idle window)
        if (ka.unref) ka.unref();
        setTimeout(ping, 30000);
        ops.boot('keep-alive', () => () => clearInterval(ka));
        console.log('[keep-alive] self-ping armed →', selfUrl, '(prevents free-plan spin-down so signals run 24/7)');
      } else if (selfUrl) {
        // URL is configured but the ops flag is off — say so explicitly;
        // the old message wrongly blamed a missing RENDER_EXTERNAL_URL.
        console.warn('[keep-alive] ⚠ NOT armed: a self URL is set but ops flag "keep-alive" is disabled — spin-down protection is OFF while a URL exists. Enable the flag or use an external uptime pinger.');
      } else {
        // No URL at all. On Render (RENDER env is set by the platform) or in
        // production this is the audit's silent-failure mode (BACKEND_PERF
        // §7 item 8): log it loudly, not as a routine boot line.
        const onPlatform = !!(process.env.RENDER || process.env.NODE_ENV === 'production');
        const msg = '[keep-alive] NOT armed (no RENDER_EXTERNAL_URL / SELF_PING_URL) — set SELF_PING_URL or use an external uptime pinger to keep signals running 24/7.';
        if (onPlatform) console.warn('[keep-alive] ⚠⚠ SPIN-DOWN PROTECTION OFF on a production/platform boot:', msg);
        else console.log(msg);
      }
    } catch (e) { console.warn('[keep-alive] init skipped:', e && e.message); }

    // ── RAG rebuild: populate agent knowledge from mastery cards on startup ────
    // BACKEND PERF #6 — boot diet: ~1.4 s of synchronous index reads (30×
    // rag.listUserDocs). With the diet ON it runs on the next tick AFTER the listen
    // callback returns, so the first health-200 is answered before the rebuild
    // blocks the event loop. SHADDAI_BOOT_DIET=0 runs it inline here, as before.
    const ragRebuild = () => {
    try {
      const rag = require('./rag-index');
      const masteryRoot = path.join(__dirname, 'knowledge', 'mastery');
      if (fs.existsSync(masteryRoot)) {
        let loaded = 0;
        for (const agentDir of fs.readdirSync(masteryRoot, { withFileTypes: true })) {
          if (!agentDir.isDirectory()) continue;
          const agentKey = 'kb_' + agentDir.name.toLowerCase();
          const dir = path.join(masteryRoot, agentDir.name);
          for (const file of fs.readdirSync(dir)) {
            if (!file.endsWith('.md')) continue;
            const docName = 'MASTERY_' + file.replace(/\.md$/, '');
            // Skip if already indexed
            const existing = rag.listUserDocs(agentKey);
            if (existing.some(d => d.name === docName)) continue;
            const text = fs.readFileSync(path.join(dir, file), 'utf8');
            if (text.length > 200) {
              rag.addDocument(agentKey, docName, text);
              loaded++;
            }
          }
        }
        if (loaded) console.log(`[RAG] loaded ${loaded} mastery cards into agent knowledge`);
      }
    } catch (e) { console.warn('[RAG] rebuild skipped:', e && e.message); }
    };
    if (BOOT_DIET) { setImmediate(ragRebuild); console.log('[boot-diet] RAG rebuild deferred until after first-listen (SHADDAI_BOOT_DIET=0 to disable)'); }
    else ragRebuild();

    console.log(`
╔════════════════════════════════════════════════════════╗
║  SHADDAI PRODUCTION SERVER v62                        ║
║  Port: ${PORT}                                             ║
║  WebSocket: Enabled                                   ║
║  Compression: Enabled                                 ║
║  Caching: Enabled                                     ║
║  Status: ONLINE                                       ║
╚════════════════════════════════════════════════════════╝
    `);

    console.log('\n✓ Services initialized:');
    console.log('  • Frontend server');
    console.log('  • Agent orchestration');
    console.log('  • Skill executor');
    console.log('  • Database persistence');
    console.log('  • WebSocket real-time updates');
    console.log('  • Request/Response compression');
    console.log('  • Caching layer (TTL-based)');
    console.log('  • Structured logging');
    console.log('  • Batch job processing');
    console.log('  • 🌍 World Labs integration (dynamic worlds)');

    console.log('\n✓ API Endpoints (Premium Features):');
    console.log('  GET  /api/agents/:name/history');
    console.log('  GET  /api/jobs/:jobId/bids');
    console.log('  POST /api/jobs/:jobId/award');
    console.log('  GET  /api/marketplace');
    console.log('  GET  /api/analytics/dashboard');
    console.log('  POST /api/batch/jobs');
    console.log('  GET  /api/batch/jobs/:jobId');

    console.log('\n✓ World Labs API Endpoints:');
    console.log('  → Viewer: http://localhost:' + PORT + '/worlds-viewer.html');

    console.log('\n✓ WebSocket Events:');
    console.log('  • execution (real-time task updates)');
    console.log('  • job_created');
    console.log('  • bid_submitted');
    console.log('  • job_awarded');

    logger.info('SERVER', 'All services ready');

    // BACKEND PERF #6 — boot diet: sidecar supervisors start after first-listen so
    // their spawn + health-poll churn no longer competes with the require phase.
    // (MCP auto-connect below was already after-listen and async — unchanged.)
    if (BOOT_DIET) {
      try { mediaEngine.ensure(); } catch (e) { console.warn('[media-engine] ensure skipped:', e && e.message); }
      try { clipperEngine.ensure(); } catch (e) { console.warn('[clipper-engine] ensure skipped:', e && e.message); }
    }

    // Boot auto-connect for enabled MCP servers (non-blocking) so agents
    // see their tools immediately. Failures are logged, never crash boot.
    try {
      require('./mcp-client').autoConnectAll().then(results => {
        for (const r of results) {
          if (r.ok) logger.info('MCP', `connected ${r.id} (${r.tools} tools)`);
          else logger.warn('MCP', `auto-connect ${r.id} failed: ${r.error}`);
        }
      }).catch(e => logger.warn('MCP', `auto-connect error: ${e.message}`));
    } catch (e) {
      logger.warn('MCP', `auto-connect init failed: ${e.message}`);
    }
  });
}

module.exports = { app, server, wss, logger, cache, requestTracker };
