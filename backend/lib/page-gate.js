'use strict';
/* page-gate.js — server-side page gate (Izzo ruling 2026-12-17).
 *
 * Locked for guests: the dashboard / main app, the Forge, Simple Mode,
 * and internal/admin/diag surfaces — including every secret way in
 * (direct .html, ?view= params, pop-outs, iframes, extensionless
 * catch-all SPA routes). Open for guests: the landing + waitlist,
 * the arcade/games/realms/world, and Signals / Pro Signals.
 *
 * A signed-in account mints an httpOnly signed cookie via
 * POST /api/gate/session-access (Bearer verified by auth-guard
 * softAuth/identityContext; guests refused). Page navigation then
 * carries the cookie. Kill switch: PAGE_GATE=off. Default: on in
 * production, off elsewhere unless PAGE_GATE=on.
 */
const crypto = require('crypto');

const GATE_COOKIE = 'shd_gate';
const GATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function gateEnabled() {
  if (process.env.PAGE_GATE === 'off') return false;
  if (process.env.PAGE_GATE === 'on') return true;
  return process.env.NODE_ENV === 'production';
}

function gateKey() {
  // Domain-separated key derived from the JWT secret; never a public
  // fallback. lib/jwt-secret refuses to load in production when unset.
  const secret = require('./jwt-secret');
  return crypto.createHmac('sha256', String(secret)).update('shd-page-gate-v1').digest();
}

function mintGateCookie(uid) {
  if (!uid || String(uid).indexOf('guest:') === 0 || uid === 'local') return null;
  const payload = Buffer.from(JSON.stringify({
    uid: String(uid), exp: Date.now() + GATE_TTL_MS,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', gateKey()).update(payload).digest('base64url');
  return payload + '.' + sig;
}

function verifyGateCookie(value) {
  try {
    if (!value || typeof value !== 'string') return null;
    const dot = value.lastIndexOf('.');
    if (dot < 1) return null;
    const payload = value.slice(0, dot);
    const sig = Buffer.from(value.slice(dot + 1));
    const want = Buffer.from(
      crypto.createHmac('sha256', gateKey()).update(payload).digest('base64url'));
    if (sig.length !== want.length || !crypto.timingSafeEqual(sig, want)) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.uid || String(data.uid).indexOf('guest:') === 0) return null;
    if (!data.exp || Date.now() > data.exp) return null;
    return String(data.uid);
  } catch (_) { return null; }
}

function cookieValue(req, name) {
  const raw = String((req.headers && req.headers.cookie) || '');
  const m = raw.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch (_) { return m[1]; }
}

/* Normalize a request path for gate matching: decode, collapse
 * slashes/backslashes, lowercase, strip trailing slash. */
function normalizePath(rawPath) {
  let p = String(rawPath || '/').split('?')[0];
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(p);
      if (d === p) break;
      p = d;
    } catch (_) { break; }
  }
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p || '/';
}

/* Open prefixes: landing assets, arcade/games/realms/world, signals
 * data/pages, APIs (own auth), generated sites, media. */
const OPEN_PREFIXES = [
  '/api/', '/.well-known/', '/games/', '/realms/', '/sites/',
  '/assets/', '/media/', '/images/', '/img/', '/fonts/', '/css/',
  '/js/', '/audio/', '/video/', '/models/', '/world-assets/',
];
const OPEN_EXACT = new Set([
  '/', '/enter', '/enter.html', '/home', '/home.html',
  '/landing.html', '/journey.html', '/terms', '/terms.html',
  '/privacy', '/privacy.html', '/whitepaper.html', '/pricing.html',
  '/links.html', '/signup.html',
  '/arcade', '/arcade.html', '/game.html', '/play.html', '/arena.html',
  '/casino.html', '/stadium.html', '/tron-snake.html',
  '/signals', '/signals.html', '/pro-signals', '/pro-signals.html',
  '/simple-signals', '/simple-signals.html',
  '/zerox-live-signals.html', '/zerox-meta-signals.html',
  '/zerox-chart.html', '/zerox-markets.html', '/zerox-forensics.html',
  '/zerox-winners-analysis.html',
  '/world', '/world3d', '/world-complete', '/world3d.html',
  '/shaddai-world-3d.html', '/shaddai-world-complete.html',
  '/shaddai-world.html', '/world-map-concept.html', '/worlds-viewer.html',
  '/shop', '/shop.html', '/academy', '/athenaeum.html',
  '/athenaeum-class.html', '/athenaeum-viewer.html',
  '/developers', '/learn.html', '/manual.html', '/museum.html',
  '/museum-3d.html', '/leaderboard.html', '/reputation-leaderboard.html',
  '/colosseum.html', '/colosseum-simple.html', '/open-colosseum.html',
  '/favicon.ico', '/robots.txt', '/sitemap.xml', '/manifest.json',
  '/sw-heal.js', '/service-worker.js', '/sw.js',
]);

/* Gated name patterns (basename): main app, Forge, Simple Mode,
 * admin/internal/diag surfaces, private PnL. */
const GATED_BASENAME = [
  /^index(\.html)?$/, /^dashboard(\.html)?$/, /dashboard.*\.html$/,
  /^simple(\.html)?$/, /forge.*\.html$/, /^admin/, /^portal-admin/,
  /^ops(\.html)?$/, /^debug/, /^__/, /^_/, /diag/, /harness/,
  /-preview\.html$/, /-mock\.html$/, /^test\.html$/, /-test\.html$/,
  /^pnl(\.html)?$/, /^emerald-vine/, /^wallet-network-viz/,
  /^connectors\.html$/, /^brain(\.html)?$/, /^brain-head\.html$/,
  /^rag(\.html)?$/, /^rag-cockpit\.html$/, /^codex(\.html)?$/,
  /^agents\.html$/, /^orchestrator\.html$/, /^automation-unified\.html$/,
  /^workflows-builder\.html$/, /^tools\.html$/, /^create\.html$/,
  /^onboarding(\.html)?$/, /^onboarding-wizard-preview\.html$/,
  /^office-.*\.html$/, /^api\.html$/, /^data-api\.html$/, /^mcp\.html$/,
  /^memory\.html$/, /^media\.html$/, /^creative-studio\.html$/,
  /^intelligence\.html$/, /^directory\.html$/, /^blueprint\.html$/,
  /^bot-bodies\.html$/, /^bots-.*\.html$/, /^model-gallery\.html$/,
  /^character-export-validator\.html$/, /^affiliate\.html$/,
  /^coin-launch\.html$/, /^collectibles-nft\.html$/,
  /^shaddai-collectables\.html$/, /^growth(-assets)?\.html$/,
  /^launch-kit\.html$/, /^quickstart\.html$/, /^prove\.html$/,
  /^reels-share\.html$/, /^solana-pay\.html$/, /^thread-pack\.html$/,
  /^tufish\.html$/, /^turtle-.*\.html$/, /^hall-bind\.html$/,
  /^marketplace-.*\.html$/, /^plots-marketplace\.html$/,
  /^achievements\.html$/, /^aura\.html$/, /^consultancy\.html$/,
  /^glb-viewer\.html$/, /^hello\.html$/, /^lab-.*\.html$/,
  /^mobile\.html$/, /^motion-lab\.html$/, /^oracle-sky\.html$/,
  /^playbooks\.html$/, /^sacred-gallery\.html$/,
  /^teams-.*\.html$/, /^theme-lab\.html$/, /^ual-lab\.html$/,
  /^vfx-lab\.html$/, /^water-lab\.html$/, /^building-preview\.html$/,
  /^realm-.*-proof\.html$/, /^realm-homes-preview\.html$/,
  /^zerox-blade-harness\.html$/,
];

const ASSET_EXT = /\.(?:js|mjs|css|json|png|jpe?g|webp|gif|svg|ico|glb|gltf|mp3|wav|ogg|mp4|webm|woff2?|ttf|otf|map|txt|xml|wasm|hdr|exr|ktx2?|bin)$/;

const OPEN_BASENAME = [
  /^colosseum.*\.html$/, /signals.*\.html$/, /^zerox-(live|meta)-signals\.html$/,
];

function isGatedPath(rawPath) {
  const p = normalizePath(rawPath);
  if (OPEN_EXACT.has(p)) return false;
  const openBase = p.split('/').pop() || '';
  for (const re of OPEN_BASENAME) if (re.test(openBase)) return false;
  for (const pre of OPEN_PREFIXES) if (p.startsWith(pre)) return false;
  if (p === '/api' || p === '/games' || p === '/realms' || p === '/sites') return false;
  const base = p.split('/').pop() || '';
  for (const re of GATED_BASENAME) if (re.test(base)) return true;
  if (ASSET_EXT.test(p)) return false; // assets for open pages; HTML is the gate
  if (/\.html?$/.test(p)) return true; // unknown HTML page: locked by default
  return true; // extensionless: catch-all would serve the dashboard SPA
}

function hasGateAccess(req) {
  const uid = req._verifiedUid || (req.isAuthenticated ? req.userId : '');
  if (uid && String(uid).indexOf('guest:') !== 0 && uid !== 'local') return true;
  return !!verifyGateCookie(cookieValue(req, GATE_COOKIE));
}

/* Middleware: mount BEFORE express.static and page routes. */
function pageGate(req, res, next) {
  if (!gateEnabled()) return next();
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return next();
  if (!isGatedPath(req.path || req.url)) return next();
  if (hasGateAccess(req)) return next();
  const dest = encodeURIComponent(normalizePath(req.path || req.url));
  res.set('Cache-Control', 'no-store');
  return res.redirect(302, '/?gate=' + dest + '#waitlist');
}

/* POST /api/gate/session-access — mint the gate cookie for a
 * verified signed-in account. softAuth/identityContext must have run. */
function sessionAccess(req, res) {
  const uid = req._verifiedUid || (req.isAuthenticated ? req.userId : '');
  if (!uid || String(uid).indexOf('guest:') === 0 || uid === 'local') {
    return res.status(403).json({ ok: false, error: 'signed-in account required' });
  }
  let value = null;
  try { value = mintGateCookie(uid); } catch (_) { value = null; }
  if (!value) return res.status(503).json({ ok: false, error: 'gate not configured' });
  res.cookie(GATE_COOKIE, value, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: GATE_TTL_MS,
    secure: process.env.NODE_ENV === 'production',
  });
  return res.json({ ok: true, access: 'signed-in' });
}

module.exports = {
  GATE_COOKIE, GATE_TTL_MS, gateEnabled, mintGateCookie,
  verifyGateCookie, normalizePath, isGatedPath, pageGate, sessionAccess,
};
