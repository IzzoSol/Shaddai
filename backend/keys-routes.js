/* ══════════════════════════════════════════════════════════════════
   keys-routes.js — lightweight BYOK panel backend for the dashboard's
   "🔑 Connect Your APIs" card (public/index.html → renderApiKeysPanel).

   The panel calls GET /api/keys/catalog and POST /api/keys/set {env,value}.
   Those routes never existed → the panel was stuck / errored. This wires
   them to a simple persistent store: a pasted key is applied to
   process.env[ENV] at runtime (so every tool/resolver that reads that env
   picks it up) and persisted to backend/data/user-keys.json (gitignored
   data dir) so it survives a restart.

   Provider list is REUSED from lib/api-vault's CATALOG so there's a single
   source of truth (adding a provider there — e.g. Ollama — shows up here).

   NOTE (PIKADON): keys are stored plaintext in the local data dir for
   dev/self-host convenience, matching the app's other data/*.json stores.
   For multi-tenant prod, back this with the password-encrypted /api/vault
   instead. Never commit user-keys.json.
   ══════════════════════════════════════════════════════════════════ */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// At-rest encryption: envelope encryption from lib/security/crypto
// (AES-256-GCM DEK per write, KEK from DATA_ENCRYPTION_KEYS, rotation-ready).
// There is NO plaintext fallback any more. The legacy format (AES-GCM keyed by
// sha256(KEY_STORE_SECRET|JWT_SECRET)) is still READ once so existing stores
// migrate on the next write.
const sc = require('./lib/security/crypto');
const STORE_CONTEXT = 'server-provider-keys';
function _encrypt(plain) {
  return { __enc: 'shd.env1', data: sc.envelopeEncrypt(JSON.stringify(plain), STORE_CONTEXT) };
}
function _decryptLegacy(obj) {
  const secret = process.env.KEY_STORE_SECRET || process.env.JWT_SECRET || '';
  if (!secret) return {};
  try {
    const key = crypto.createHash('sha256').update(secret).digest();
    const tag = Buffer.from(obj.tag, 'base64');
    if (tag.length !== 16) return {};
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(obj.iv, 'base64'), { authTagLength: 16 });
    d.setAuthTag(tag);
    return JSON.parse(Buffer.concat([d.update(Buffer.from(obj.data, 'base64')), d.final()]).toString('utf8'));
  } catch (e) { return {}; }
}
function _decrypt(obj) {
  try {
    if (obj.__enc === 'shd.env1') return JSON.parse(sc.envelopeDecrypt(obj.data, STORE_CONTEXT));
    if (obj.__enc === 'aes-256-gcm') return _decryptLegacy(obj);
  } catch (e) { console.error('[keys-routes] key store could not be decrypted (wrong DATA_ENCRYPTION_KEYS?)'); }
  return {};
}

const DATA_DIR = path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'user-keys.json');

let vaultCatalog = [];
try { vaultCatalog = require('./lib/api-vault').catalog() || []; } catch (_e) { vaultCatalog = []; }

// ---- store helpers ----------------------------------------------------
function readStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    if (raw && raw.__enc) return _decrypt(raw) || {};   // encrypted → decrypt
    return raw || {};                                    // legacy plaintext (re-encrypted on next write)
  } catch (_e) { return {}; }
}
function writeStore(obj) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    const out = _encrypt(obj);            // always encrypted (throws in prod without a KEK)
    const tmp = STORE_PATH + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2), { mode: 0o600 });  // owner-only perms
    fs.renameSync(tmp, STORE_PATH);
  } catch (e) { console.error('[keys-routes] key store not written:', e && e.code ? e.code : 'error'); throw e; }
}

// Apply any persisted keys to process.env on boot so tools see them.
function applyStoredKeysToEnv() {
  const store = readStore();
  const valid = new Set(vaultCatalog.map((p) => p.envVar));
  Object.keys(store).forEach((env) => {
    if (valid.has(env) && store[env] && !process.env[env]) process.env[env] = store[env];
  });
}

// Friendly one-liner for the panel.
function helpFor(p) {
  if (/_BASE_URL$/.test(p.envVar) || p.provider === 'ollama') {
    return 'Paste your server URL, e.g. http://localhost:11434 (no key needed — runs local models)';
  }
  return (p.free ? 'Free tier available. ' : '') + 'Get a key: ' + (p.signupUrl || '');
}

function catalogForPanel() {
  const store = readStore();
  return vaultCatalog.map((p) => ({
    env: p.envVar,
    label: p.label,
    category: p.category,
    help: helpFor(p),
    free: !!p.free,
    unlocks: p.unlocks || '',
    signupUrl: p.signupUrl || '',
    cost: p.cost || '',
    connected: !!(process.env[p.envVar] || store[p.envVar]),
  }));
}

// ---- router -----------------------------------------------------------
function buildRouter() {
  let express;
  try { express = require('express'); } catch (_e) { return null; }
  const router = express.Router();
  router.use(express.json({ limit: '8kb' }));
  // SECURITY (sweep C4): these are the SERVER's provider keys (Stripe, LLMs,
  // Telegram, base URLs). Reading the catalog or changing a key is admin-only,
  // with a CSRF/origin check for cookie-carrying requests and a tight limit.
  const { requireAdminUser, rateLimit } = require('./auth-guard');
  const { originGuard } = require('./lib/security/origin-guard');
  router.use(rateLimit({ windowMs: 60000, max: 20 }));
  router.use(originGuard);
  router.use(requireAdminUser);

  router.get('/catalog', (req, res) => {
    res.json({ ok: true, providers: catalogForPanel() });
  });

  router.post('/set', (req, res) => {
    if (!_requireSignedIn(req, res)) return;
    const { env, value } = req.body || {};
    if (!env) return res.status(400).json({ ok: false, error: 'env required' });
    const known = vaultCatalog.some((p) => p.envVar === env);
    if (!known) return res.status(400).json({ ok: false, error: 'unknown provider env' });
    const val = String(value == null ? '' : value).trim();
    if (val.length > 4096 || /[\r\n\0]/.test(val)) return res.status(400).json({ ok: false, error: 'invalid value' });
    if (/_BASE_URL$/.test(env) && val) {
      try { const u = new URL(val); if (!/^https?:$/.test(u.protocol)) throw new Error('scheme'); }
      catch (_) { return res.status(400).json({ ok: false, error: 'base URL must be http(s)' }); }
    }
    const store = readStore();
    if (!val) delete store[env]; else store[env] = val;
    try { writeStore(store); } catch (e) { return res.status(503).json({ ok: false, error: 'key store unavailable (set DATA_ENCRYPTION_KEYS)' }); }
    if (!val) delete process.env[env]; else process.env[env] = val;
    console.log('[keys-routes] admin ' + (val ? 'set' : 'cleared') + ' ' + env); // name only, never the value
    res.json({ ok: true, env, connected: !!val });
  });

  // Real connection test: uses the stored key server-side (never accepts a
  // key in the body), one minimal read-only probe per provider. No probe
  // sends messages or creates billable generations.
  const PROBES = {
    OPENAI_API_KEY: (k) => fetch('https://api.openai.com/v1/models', { headers: { Authorization: 'Bearer ' + k } }),
    ANTHROPIC_API_KEY: (k) => fetch('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01' } }),
    GROQ_API_KEY: (k) => fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + k } }),
    OPENROUTER_API_KEY: (k) => fetch('https://openrouter.ai/api/v1/auth/key', { headers: { Authorization: 'Bearer ' + k } }),
    XAI_API_KEY: (k) => fetch('https://api.x.ai/v1/models', { headers: { Authorization: 'Bearer ' + k } }),
    NVIDIA_API_KEY: (k) => fetch('https://integrate.api.nvidia.com/v1/models', { headers: { Authorization: 'Bearer ' + k } }),
    GEMINI_API_KEY: (k) => fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(k)),
    REPLICATE_API_TOKEN: (k) => fetch('https://api.replicate.com/v1/account', { headers: { Authorization: 'Bearer ' + k } }),
    FAL_KEY: (k) => fetch('https://rest.alpha.fal.ai/tokens/current', { headers: { Authorization: 'Key ' + k } }),
    ELEVENLABS_API_KEY: (k) => fetch('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': k } }),
    OLLAMA_BASE_URL: (k) => fetch(String(k).replace(/\/+$/, '') + '/api/tags'),
    HELIUS_API_KEY: (k) => fetch('https://mainnet.helius-rpc.com/?api-key=' + encodeURIComponent(k), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSlot' }) }),
  };
  router.post('/test', async (req, res) => {
    if (!_requireSignedIn(req, res)) return;
    const { env } = req.body || {};
    if (!env) return res.status(400).json({ ok: false, error: 'env required' });
    const known = vaultCatalog.some((p) => p.envVar === env);
    if (!known) return res.status(400).json({ ok: false, error: 'unknown provider env' });
    const store = readStore();
    const key = process.env[env] || store[env] || '';
    if (!key) return res.json({ ok: false, detail: 'No key saved for this provider yet.', checkedAt: new Date().toISOString() });
    const probe = PROBES[env];
    if (!probe) return res.json({ ok: false, unsupported: true, detail: 'No safe test for this provider — key saved only.', checkedAt: new Date().toISOString() });
    const t0 = Date.now();
    try {
      const r = await probe(key);
      const latencyMs = Date.now() - t0;
      if (r.ok) return res.json({ ok: true, latencyMs, detail: 'Connected.', checkedAt: new Date().toISOString() });
      return res.json({ ok: false, latencyMs, detail: 'Provider answered ' + r.status + ' — check the key.', checkedAt: new Date().toISOString() });
    } catch (e) {
      return res.json({ ok: false, latencyMs: Date.now() - t0, detail: 'Could not reach the provider.', checkedAt: new Date().toISOString() });
    }
  });

  return router;
}

module.exports = { router: buildRouter(), applyStoredKeysToEnv, catalogForPanel };
