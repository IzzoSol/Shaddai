'use strict';
// Server-side PIN gate for the ZEROX / Pro Signals / Brain pages.
//
// Before: each page compared the PIN to a hard-coded '4444' in browser JS (and the
// home page printed the code), so it was never access control — and the JSON APIs
// behind the pages were open regardless. Now:
//   • PAGE_GATE_PIN unset  -> gate OFF: pages and their APIs are public (honest default).
//   • PAGE_GATE_PIN set    -> gated pages and their data APIs need a signed, HttpOnly
//     cookie issued by POST /api/page-gate/unlock after a server-side PIN check
//     (constant-time compare, 5 tries/min/IP). No PIN ever ships to the browser.
const crypto = require('crypto');
const path = require('path');
const { rateLimit } = require('../../auth-guard');

const COOKIE = 'shd_gate';
const TTL_MS = 12 * 60 * 60 * 1000;
const GATED_PAGES = new Set([
  '/pro-signals.html', '/zerox-dashboard.html', '/zerox-winners-analysis.html',
  '/zerox-meta-signals.html', '/zerox-forensics.html', '/zerox-live-signals.html', '/zerox-premium-dashboard.html',
  '/mirofish-terminal.html', '/blueprint.html', '/codex.html', '/brain.html', '/rag-cockpit.html',
  '/codex', '/brain',
]);
// Data APIs used only by the gated pages.
const GATED_API = ['/api/signal-analysis', '/api/signal-engine', '/api/signal-forensics', '/api/signal-scoring'];

let _devKey = null;
function _key() {
  if (process.env.PAGE_GATE_SECRET) return Buffer.from(process.env.PAGE_GATE_SECRET);
  if (process.env.JWT_SECRET) return crypto.createHmac('sha384', process.env.JWT_SECRET).update('shaddai/page-gate/v1').digest();
  if (!_devKey) _devKey = crypto.randomBytes(48);   // per-boot: cookies reset on restart
  return _devKey;
}
const pin = () => String(process.env.PAGE_GATE_PIN || '');
const enabled = () => pin().length >= 4;

function _sig(exp) { return crypto.createHmac('sha256', _key()).update(`gate:${exp}`).digest('base64url'); }
function _safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function _cookie(req) {
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}
function hasPass(req) {
  const [exp, sig] = _cookie(req).split('.');
  const n = Number(exp);
  return Number.isFinite(n) && n > Date.now() && !!sig && _safeEq(sig, _sig(exp));
}
function _pinOk(given) {
  // HMAC both sides so the compare is constant-time regardless of length.
  const h = (v) => crypto.createHmac('sha256', _key()).update(String(v)).digest();
  return crypto.timingSafeEqual(h(given), h(pin()));
}

const GATE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shaddai · Locked</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#06080b;color:#e8c45c;font-family:system-ui,sans-serif}
form{display:flex;flex-direction:column;gap:14px;align-items:center}h1{letter-spacing:.35em;font-size:20px;margin:0}
input{width:170px;text-align:center;font-size:26px;letter-spacing:.4em;padding:10px;background:#0b0f18;color:#e8c45c;border:1px solid #e8c45c;border-radius:10px}
button{background:#e8c45c;color:#06080b;border:0;border-radius:8px;padding:8px 22px;font-weight:700;cursor:pointer}#e{color:#ff6a6a;font-size:12px;min-height:14px}</style></head>
<body><form id="f"><h1>SHADDAI</h1><div style="font-size:12px;letter-spacing:.2em;opacity:.8">ENTER ACCESS PIN</div>
<input id="p" type="password" inputmode="numeric" autocomplete="off" maxlength="32" autofocus required><button>Unlock</button><div id="e" role="alert"></div></form>
<script src="/js/page-gate.js"></script></body></html>`;

function middleware() {
  return (req, res, next) => {
    if (!enabled()) return next();
    // Normalise the way express.static will (percent-decoding, duplicate or dot segments,
    // trailing slash, case) so '/pro%2Dsignals.html' or '//codex.html' can't slip past.
    let p;
    try { p = decodeURIComponent(String(req.path || '/')); } catch (e) { return res.status(400).end(); }
    p = path.posix.normalize(p.replace(/\\/g, '/')).toLowerCase();
    if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
    const isPage = GATED_PAGES.has(p);
    const isApi = GATED_API.some((a) => p === a || p.startsWith(a + '/'));
    if ((!isPage && !isApi) || hasPass(req)) return next();
    if (isApi) return res.status(401).json({ ok: false, error: 'locked', gate: '/api/page-gate/unlock' });
    res.set('Cache-Control', 'no-store');
    return res.status(401).type('html').send(GATE_HTML);
  };
}

function router(express) {
  const r = express.Router();
  r.get('/status', (req, res) => res.json({ ok: true, required: enabled(), unlocked: !enabled() || hasPass(req) }));
  r.post('/unlock', rateLimit({ windowMs: 60000, max: 5 }), (req, res) => {
    if (!enabled()) return res.json({ ok: true, required: false });
    const given = req.body && typeof req.body.pin === 'string' ? req.body.pin.slice(0, 64) : '';
    if (!given || !_pinOk(given)) return res.status(403).json({ ok: false, error: 'wrong PIN' });
    const exp = String(Date.now() + TTL_MS);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.set('Set-Cookie', `${COOKIE}=${exp}.${_sig(exp)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL_MS / 1000}${secure}`);
    res.set('Cache-Control', 'no-store');
    return res.json({ ok: true });
  });
  r.post('/lock', (req, res) => {
    res.set('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });
  return r;
}

module.exports = { middleware, router, enabled, hasPass, GATED_PAGES, GATED_API };
