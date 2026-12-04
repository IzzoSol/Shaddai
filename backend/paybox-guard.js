/**
 * SHADDAI Paybox Guard — let agents spend/trade via Paybox, SAFELY.
 *
 * CORRECTED 2026-08-29 (real tool list confirmed): Paybox is NOT a REST checkout
 * API — it's a non-custodial agent wallet reached over MCP (JSON-RPC over HTTP
 * at {base_url}/mcp), authenticated with a persistent `pbx_live_*` Bearer key
 * (issued from the Paybox app's Clients screen — same authority as a full OAuth
 * grant on whatever wallets that key's connector has been granted).
 *
 * Every money-moving Paybox tool (request_swap, request_transfer, request_payment,
 * pay_x402) is itself async: it returns a request_id + a pending_* status, and the
 * ACTUAL signing happens on Paybox's own side. SHADDAI's gate below is a layer
 * BEFORE that — it decides whether to even fire the request at all. This matters
 * a lot here because the connected wallets currently have approval_mode:
 * "autonomous" (confirmed via list_credentials 2026-08-29) — Paybox will NOT stop
 * an autonomous-wallet transaction with its own passkey prompt, so this guard is
 * the only human checkpoint that exists for those wallets.
 *
 * Same 5-layer model as pay-guard.js / the original (wrong-shaped) paybox-guard.js:
 *   1. Disabled by default. Nothing spends until paybox-config.json { enabled:true }.
 *   2. Per-call cap   — refuse any single call quoted above per_call_cap_usd.
 *   3. Daily budget   — refuse if today's spend + this call exceeds daily_budget_usd.
 *   4. Approval gate  — calls above approval_threshold_usd are NOT executed; they
 *                       create a pending approval the human must release.
 *   5. Ledger         — every call recorded in paybox-ledger.json (rolling, audited).
 *
 * Read-only Paybox tools (list_credentials, get_portfolio, list_requests, get_request,
 * verify_solana_balance, resolve_username, discover_plugins, discover_services,
 * get_buy_link) move no money and are NOT gated — they work even while enabled:false,
 * same as checking a bank balance doesn't need a spending limit.
 *
 * NOTHING here spends unless ALL of: enabled=true, a pbx_live_* key present,
 * cost <= caps, and (if over threshold) an explicit approval.
 */

const fs = require('fs');
const path = require('path');

const PBX_DIR = process.env.PAYBOX_DATA_DIR || path.join(__dirname, 'data'); // override for tests
const CONFIG_PATH  = path.join(PBX_DIR, 'paybox-config.json');
const LEDGER_PATH  = path.join(PBX_DIR, 'paybox-ledger.json');
const PENDING_PATH = path.join(PBX_DIR, 'paybox-pending.json');

const DEFAULT_CONFIG = {
  enabled: false,                 // master switch — OFF until you opt in
  per_call_cap_usd: 5.00,         // refuse any single call quoted above this
  daily_budget_usd: 25.00,        // refuse once today's spend would exceed this
  approval_threshold_usd: 1.00,   // calls above this need human approval first
  require_approval: true,         // gate on by default
  base_url: 'https://api.paybox.sh',
};

// Tools that move no money — always allowed, never gated, never logged to the spend ledger.
const READ_ONLY_TOOLS = new Set([
  'list_credentials', 'get_portfolio', 'list_requests', 'get_request',
  'verify_solana_balance', 'resolve_username', 'discover_plugins',
  'discover_services', 'get_buy_link', 'get_contract',
]);
// Tools that move (or can move) real money — must go through the full 5-layer gate.
const GATED_TOOLS = new Set([
  'request_swap', 'request_transfer', 'request_payment', 'pay_x402', 'use_plugin', 'use_service',
]);

function readJson(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJson(p, v) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2));
}

function getConfig() {
  const cfg = { ...DEFAULT_CONFIG, ...readJson(CONFIG_PATH, {}) };
  // The Bearer key is sent to base_url, so it is pinned: only PAYBOX_BASE_URL (env) can change it.
  cfg.base_url = process.env.PAYBOX_BASE_URL || DEFAULT_CONFIG.base_url;
  for (const k of ['per_call_cap_usd', 'daily_budget_usd', 'approval_threshold_usd']) {
    const v = Number(cfg[k]);
    cfg[k] = Number.isFinite(v) && v >= 0 ? v : DEFAULT_CONFIG[k];
  }
  return cfg;
}

// ── money-path helpers ───────────────────────────────────────────────────────
// Real-money calls need BOTH paybox-config.json enabled:true AND env PAYBOX_LIVE_ENABLED=1.
// PAYBOX_DRY_RUN=1 (or a.dry_run) runs every check and returns what would happen, calling nothing.
function liveEnabled() { return process.env.PAYBOX_LIVE_ENABLED === '1'; }
function dryRunForced() { return process.env.PAYBOX_DRY_RUN === '1'; }
function mode() { const c = getConfig(); return dryRunForced() ? 'dry-run' : (c.enabled && liveEnabled() ? 'live' : 'off'); }
// USD value we can read from the args themselves. The caller's est_cost_usd is only trusted upward:
// the checked value is max(estimate, what the args say). Unknown value (token amounts) => always approval.
const USD_KEYS = ['amount_usd', 'usd', 'value_usd', 'max_usd', 'price_usd', 'amountUsd', 'usdAmount'];
function derivedUsd(args) {
  if (!args || typeof args !== 'object') return null;
  for (const k of USD_KEYS) { const v = Number(args[k]); if (Number.isFinite(v) && v >= 0) return v; }
  const tok = String(args.token || args.asset || args.currency || args.symbol || '').toUpperCase();
  if (/^(USDC|USDT|USD|PYUSD|DAI)$/.test(tok)) { const v = Number(args.amount); if (Number.isFinite(v) && v >= 0) return v; }
  return null;
}
function argsHash(tool, args) {
  const stable = (v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(v).sort().reduce((o, k) => (o[k] = stable(v[k]), o), {}) : (Array.isArray(v) ? v.map(stable) : v);
  return require('crypto').createHash('sha256').update(tool + '\n' + JSON.stringify(stable(args || {}))).digest('hex');
}
function findByIdem(key) { if (!key) return null; return getLedger().calls.find(c => c.idempotency_key === key) || null; }
function setConfig(patch) {
  const cfg = { ...getConfig(), ...patch };
  writeJson(CONFIG_PATH, cfg);
  return cfg;
}

function todayKey() { return new Date().toISOString().slice(0, 10); }

function getLedger() {
  const l = readJson(LEDGER_PATH, { days: {}, calls: [] });
  if (!l.days) l.days = {};
  if (!l.calls) l.calls = [];
  return l;
}
function spentToday() { return getLedger().days[todayKey()] || 0; }

function recordSpend(entry) {
  const l = getLedger();
  const day = todayKey();
  l.days[day] = Number(((l.days[day] || 0) + entry.cost_usd).toFixed(6));
  l.calls.push({ ...entry, at: new Date().toISOString() });
  if (l.calls.length > 500) l.calls = l.calls.slice(-500);
  writeJson(LEDGER_PATH, l);
  return l.days[day];
}

function getPending() { return readJson(PENDING_PATH, []); }
function addPending(entry) {
  const list = getPending();
  const p = { id: 'pbx_' + require('crypto').randomBytes(9).toString('base64url'), status: 'pending', ...entry };
  list.push(p);
  writeJson(PENDING_PATH, list);
  return p;
}
function setPendingStatus(id, status) {
  const list = getPending();
  const p = list.find(x => x.id === id);
  if (!p) return null;
  p.status = status;
  writeJson(PENDING_PATH, list);
  return p;
}

let _rpcId = 0;
/**
 * Calls one Paybox MCP tool over JSON-RPC/HTTP. `agentKey` picks which env var
 * holds the Bearer token — different agents can get their own dedicated
 * pbx_live_* key (so spend is attributable per-agent, per the owner's ask),
 * falling back to a shared PAYBOX_API_KEY if that agent has none of its own.
 */
async function callPaybox(toolName, args, agentKey) {
  const envVar = agentKey ? `PAYBOX_API_KEY_${String(agentKey).toUpperCase()}` : 'PAYBOX_API_KEY';
  const apiKey = process.env[envVar] || process.env.PAYBOX_API_KEY;
  if (!apiKey) return { ok: false, output: `${envVar} (or PAYBOX_API_KEY) not set in backend/.env — no Paybox call made.` };
  const cfg = getConfig();
  const url = cfg.base_url.replace(/\/+$/, '') + '/mcp';
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream', // MCP Streamable HTTP requires both
        'Authorization': 'Bearer ' + apiKey,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++_rpcId, method: 'tools/call', params: { name: toolName, arguments: args || {} } }),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, output: `Paybox HTTP ${res.status}: ${text.slice(0, 500)}` };
    let rpc = null;
    try { rpc = JSON.parse(text); } catch { return { ok: false, output: `Paybox returned non-JSON: ${text.slice(0, 300)}` }; }
    if (rpc.error) return { ok: false, output: `Paybox RPC error: ${rpc.error.message || JSON.stringify(rpc.error)}` };
    const content = rpc.result && rpc.result.content && rpc.result.content[0];
    const raw = content && content.text;
    let parsed = raw;
    try { parsed = JSON.parse(raw); } catch { /* some tools return plain text */ }
    if (rpc.result && rpc.result.isError) return { ok: false, output: parsed };
    return { ok: true, output: parsed };
  } catch (e) {
    return { ok: false, output: `Paybox request failed: ${(e && e.message) || e}` };
  }
}

/** Read-only tools — no gate, no ledger entry, works even while enabled:false. */
async function payboxRead(toolName, args, agentKey) {
  if (!READ_ONLY_TOOLS.has(toolName)) {
    return { ok: false, refused: true, reason: `"${toolName}" is not a read-only tool — use guardedPayboxCall for money-moving tools.` };
  }
  return callPaybox(toolName, args, agentKey);
}

/**
 * guardedPayboxCall({ tool, args, est_cost_usd, agentKey, userId, approval_id })
 * The gated path for money-moving tools. Same 5-layer semantics as
 * pay-guard.js's guardedCall / the original guardedCharge, generalized from
 * "path/body" to Paybox's real "tool/args" shape.
 *
 * Returns the RAW Paybox response on success — for request_swap/request_transfer/
 * request_payment/pay_x402 that means a request_id + a pending_* status, NOT a
 * finished transaction. Poll it with checkPayboxRequest(request_id). Never call
 * this function again for the same intent if a request_id already exists — that
 * can double-spend, per Paybox's own tool guidance.
 */
async function guardedPayboxCall(a = {}) {
  const cfg = getConfig();
  const tool = a.tool;
  if (!tool) return { ok: false, refused: true, reason: '"tool" required (e.g. "request_transfer")' };
  if (READ_ONLY_TOOLS.has(tool)) return payboxRead(tool, a.args, a.agentKey);
  if (!GATED_TOOLS.has(tool)) return { ok: false, refused: true, reason: `Unknown Paybox tool "${tool}" — not in the read-only or gated list. Refusing rather than guessing.` };
  const dryRun = a.dry_run === true || dryRunForced();

  if (!dryRun && !cfg.enabled) {
    return { ok: false, refused: true, reason: 'Paybox is disabled. Set enabled:true in backend/data/paybox-config.json to allow agent spending.' };
  }
  if (!dryRun && !liveEnabled()) {
    return { ok: false, refused: true, reason: 'Real-money Paybox calls are off (set PAYBOX_LIVE_ENABLED=1 on the server to allow them).' };
  }

  // Idempotency: the same key never fires twice (Paybox warns re-firing can double-spend).
  const idem = a.idempotency_key ? String(a.idempotency_key).slice(0, 128) : null;
  const prior = !dryRun && findByIdem(idem);
  if (prior) return { ok: true, replay: true, output: { request_id: prior.request_id }, cost_usd: prior.cost_usd };

  const reported = Number(a.est_cost_usd == null ? 0 : a.est_cost_usd);
  if (!Number.isFinite(reported) || reported < 0) return { ok: false, refused: true, reason: 'est_cost_usd must be a number >= 0' };
  const fromArgs = derivedUsd(a.args);
  const est = Math.max(reported, fromArgs || 0);
  const valueUnknown = fromArgs == null; // includes x402 calls without max_usd

  if (est > cfg.per_call_cap_usd) {
    return { ok: false, refused: true, reason: `Estimated $${est} exceeds per-call cap $${cfg.per_call_cap_usd}` };
  }

  const today = spentToday();
  if (today + est > cfg.daily_budget_usd) {
    return { ok: false, refused: true, reason: `Daily budget would be exceeded: spent $${today.toFixed(4)} + est $${est} > $${cfg.daily_budget_usd}` };
  }

  const hash = argsHash(tool, a.args);
  const needsApproval = valueUnknown || (cfg.require_approval && est > cfg.approval_threshold_usd);
  if (needsApproval) {
    if (dryRun) return { ok: true, dry_run: true, would: 'need_approval', tool, est_cost_usd: est, value_known: !valueUnknown };
    if (!a.approval_id) {
      const p = addPending({ tool, args: a.args || null, args_hash: hash, est_cost_usd: est, agentKey: a.agentKey || null, userId: a.userId || null, created_at: new Date().toISOString() });
      return { ok: false, pending: true, approval_id: p.id, reason: valueUnknown ? 'Needs human approval (the USD value of this call could not be read from its arguments).' : `Needs human approval (est $${est} > threshold $${cfg.approval_threshold_usd}).` };
    }
    const pending = getPending().find(x => x.id === a.approval_id);
    if (!pending || pending.status !== 'approved') {
      return { ok: false, refused: true, reason: `Approval ${a.approval_id} not approved (status: ${pending ? pending.status : 'unknown'}).` };
    }
    // An approval covers exactly the call that was approved, once.
    if (pending.tool !== tool || (pending.args_hash && pending.args_hash !== hash) || est > Number(pending.est_cost_usd || 0) + 1e-9) {
      return { ok: false, refused: true, reason: 'Approval does not match this call (tool, arguments or amount changed).' };
    }
    setPendingStatus(pending.id, 'used');
  }

  if (dryRun) return { ok: true, dry_run: true, would: 'call', tool, est_cost_usd: est, spent_today: today, daily_budget: cfg.daily_budget_usd };

  const res = await callPaybox(tool, a.args, a.agentKey);
  if (!res.ok) return { ok: false, reason: `Paybox call failed (nothing recorded as spent): ${typeof res.output === 'string' ? res.output.slice(0, 200) : 'error'}` };

  // The estimate IS the recorded spend here — Paybox's own request is async
  // (pending_signature/pending_approval/pending_settlement). checkPayboxRequest() confirms it later.
  const dayTotal = recordSpend({ tool, cost_usd: est, agentKey: a.agentKey || null, request_id: res.output && res.output.request_id, idempotency_key: idem, args_hash: hash });
  _debitBillingCreditsLocal(a.userId, est);
  return { ok: true, output: res.output, cost_usd: est, spent_today: dayTotal, daily_budget: cfg.daily_budget_usd };
}

/** Poll a Paybox request to its terminal state. Never re-fire the original call. */
async function checkPayboxRequest(requestId, agentKey) {
  return callPaybox('get_request', { request_id: requestId }, agentKey);
}

function _debitBillingCreditsLocal(userId, costUsd) {
  if (!userId) return;
  try {
    const billing = require('./billing-service');
    if (typeof billing.recordUsage === 'function') {
      billing.recordUsage({ userId, agent: 'paybox-guard', brain: 'paybox', tokens: 0, costUsd });
    }
  } catch {
    // billing-service not available — silently skip
  }
}

module.exports = {
  getConfig, setConfig,
  getLedger, spentToday,
  getPending, addPending, setPendingStatus,
  payboxRead, guardedPayboxCall, checkPayboxRequest,
  mode, liveEnabled, derivedUsd, argsHash,
  READ_ONLY_TOOLS, GATED_TOOLS,
};
