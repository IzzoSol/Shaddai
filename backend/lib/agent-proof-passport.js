'use strict';
/**
 * agent-proof-passport.js — ShaddaiAI differentiator layer (2026-11-30).
 *
 * Built from the three.ws gap audit: where a competitor can say "live",
 * ShaddaiAI proves it. Every paid or autonomous agent action can carry:
 *   1. a cost quote shown BEFORE charge (fixed Sparks, 1 Spark = $1),
 *   2. an approval + budget cap bound into that quote,
 *   3. a hash-chained receipt (input/output hashed, secrets redacted),
 *   4. refund-on-failure settlement (a failed call nets 0 Sparks),
 *   5. an honest LIVE / SIM / PROPOSAL label — LIVE is refused without
 *      dated live evidence, PROPOSAL can never execute or charge.
 *
 * BYOK / local-model running costs 0 Sparks. Platform-model running is
 * blocked until it has a real Sparks price (never invented here).
 * Creator sales split 95% creator / 5% platform, matching the existing
 * PayBox fee math (fee rounded to cents, creator keeps the remainder).
 */
const crypto = require('crypto');
const path = require('path');
const { JsonStore } = require('./json-store');
const core = require('./security-core');

const DOMAIN = 'shaddai:agent-proof:v1';
const LABELS = ['LIVE', 'SIM', 'PROPOSAL'];
const BRAIN_MODES = ['own-key', 'local', 'platform'];
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const CHECKED_AT = '2026-11-30';

function ownerRef(ownerId) {
  return 'owner:' + crypto.createHash('sha256').update(String(ownerId)).digest('hex').slice(0, 10);
}
function intSparks(v, dflt) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : (dflt == null ? null : dflt);
}
function hashOf(value) {
  return core.hashRecord(DOMAIN + ':value', core.redactSecrets(value == null ? null : value));
}
function quoteIdOf(quoteCore) {
  return 'q_' + core.hashRecord(DOMAIN + ':quote', quoteCore).slice(0, 24);
}

/* ── proof registry: every claim carries its honest label + evidence ── */

const REGISTRY = [
  { id: 'proof-passport', name: 'Agent Proof Passport (quote → receipt → verify)', label: 'SIM', revenue: 'Trust layer for every paid action; no separate fee', evidence: 'backend/agent-proof-passport.test.js (2026-11-30)', nextStep: 'Live deployment + real-key round-trip before any LIVE label' },
  { id: 'offline-play', name: 'Offline agent play (agent plays while owner is away)', label: 'SIM', revenue: 'Sparks per action inside owner budget; own-key running 0 Sparks', evidence: 'backend/offline-agent-play.test.js (2026-11-30)', nextStep: 'r383 save + phone click-through' },
  { id: 'dashboard-first', name: 'Dashboard-first everything (3D reflects, never gates)', label: 'SIM', revenue: 'Subscriptions $9/$19/$49', evidence: 'public/index.html dashboard views incl. Offline Play + Proof Passport (2026-11-30)', nextStep: 'Live signed-in proof on the deployed dashboard' },
  { id: 'byok-free-local', name: 'BYOK + free local models (user picks exact model)', label: 'SIM', revenue: 'BYOK running 0 Sparks; platform models priced per action', evidence: 'backend/lib/api-vault.js, backend/lib/charging.js (2026-11-30)', nextStep: 'Real-key live round-trip with per-model cost proof' },
  { id: 'cost-before-charge', name: 'Cost shown before charge, bound to an expiring quote', label: 'SIM', revenue: 'Sparks per action (fast_chat 1, strong_chat 10, image 15, workflow 25, website 200)', evidence: 'backend/agent-proof-passport.test.js (2026-11-30)', nextStep: 'Wire every paid route through quotes before live charging' },
  { id: 'refund-on-failure', name: 'Refund on failure (failed call nets 0 Sparks)', label: 'SIM', revenue: 'Protects every Sparks stream; failed work never keeps payment', evidence: 'backend/agent-proof-passport.test.js (2026-11-30)', nextStep: 'Live money-path activation needs Israel go-ahead' },
  { id: 'creator-sales-95', name: 'Creator sales: creator earns 95% (model / ability / world ticket)', label: 'SIM', revenue: '5% platform fee on creator sales', evidence: 'backend/lib/paybox-settle.js fee math + split tests (2026-11-30)', nextStep: 'Live payout proof after deployment' },
  { id: 'world-tickets', name: 'Creator worlds with Sparks tickets to play/join', label: 'SIM', revenue: 'Creator-set ticket price; creator 95%, platform 5%', evidence: 'backend/worlds-tab-routes.js + backend/worlds-tab.test.js (2026-11-30)', nextStep: 'Live deployment + real ticket purchase proof' },
  { id: 'skills-marketplace', name: 'Skills marketplace (buy/sell agent skills)', label: 'SIM', revenue: '5% platform fee on skill sales; creator 95%', evidence: 'backend/skills-market-routes.js + Bazaar trade receipts (2026-11-30)', nextStep: 'Live listing + purchase proof with receipts' },
  { id: 'embeds', name: 'Agent embeds for any site', label: 'SIM', revenue: 'Included in plans; public deploys drive subscriptions', evidence: 'Embed snippet generator + tests (2026-11-30)', nextStep: 'Hosted public embed origin after deployment' },
  { id: 'voice-studio', name: 'Voice Studio (narrate / dub / transcribe / design / clone)', label: 'SIM', revenue: 'Browser/local planning 0 Sparks; BYOK generation on user key', evidence: 'dashboard-voice-studio tests (2026-11-30)', nextStep: 'Real mic + provider-key live test' },
  { id: 'forge-3d', name: 'Forge: agent + 3D body creation', label: 'SIM', revenue: 'Sparks per generation; BYOK generation 0 Sparks from Shaddai', evidence: 'backend/lib/agent-forge.js, backend/forge/forge-core.js (2026-11-30)', nextStep: 'Selfie→rigged-body live proof before claiming parity' },
  { id: 'tool-calls-mcp', name: 'MCP tool calls for agents', label: 'SIM', revenue: 'Sparks per paid tool call; free local tools 0 Sparks', evidence: 'shaddai-mcp stdio tools/list (2026-11-30)', nextStep: 'Public hosted MCP endpoint after deployment' },
  { id: 'subscriptions', name: 'Subscriptions $9 / $19 / $49 with usage coverage', label: 'PROPOSAL', revenue: 'Monthly plans; payment covers usage for the whole paid period', evidence: 'Local billing routes exist (backend/sub-billing-routes.js) but checkout is not configured/live (2026-11-30)', nextStep: 'Payment rail + usage-coverage proof before selling' },
  { id: 'analytics', name: 'Creator + agent analytics', label: 'SIM', revenue: 'Included in higher plans', evidence: 'backend/analytics-routes.js local routes (2026-11-30)', nextStep: 'Live dashboard analytics proof' },
  { id: 'enterprise', name: 'Enterprise (SSO, audit logs, self-hosted)', label: 'PROPOSAL', revenue: 'Custom enterprise pricing (not invented here)', evidence: 'No enterprise surface shipped yet (2026-11-30)', nextStep: 'Scope after consumer live proof' }
];

function validateRegistryEntry(entry) {
  const errors = [];
  if (!entry || !ID_RE.test(String(entry.id || ''))) errors.push('bad id');
  if (!LABELS.includes(entry && entry.label)) errors.push('bad label');
  if (entry && entry.label === 'LIVE') {
    if (!entry.liveUrl || !entry.liveCheckedAt || !entry.evidence) errors.push('LIVE requires liveUrl + liveCheckedAt + evidence');
  }
  if (entry && entry.label === 'SIM' && !entry.evidence) errors.push('SIM requires evidence');
  if (entry && entry.label === 'PROPOSAL' && !entry.nextStep) errors.push('PROPOSAL requires nextStep');
  return { ok: errors.length === 0, errors };
}

function proofRegistry() {
  return {
    checkedAt: CHECKED_AT,
    rule: 'LIVE means deployed and checked live on the date shown. SIM means working locally with test evidence. PROPOSAL means not built or not live yet.',
    entries: REGISTRY.map((e) => ({ ...e, valid: validateRegistryEntry(e).ok }))
  };
}

/* ── creator split: 95% creator / 5% platform (PayBox fee math) ─────── */

function creatorSplit(priceSparks) {
  const priceCents = Math.round(Number(priceSparks) * 100);
  if (!Number.isFinite(priceCents) || priceCents < 0) return { ok: false, error: 'price must be a non-negative Sparks amount' };
  const feeCents = Math.round(priceCents * 0.05);
  const creatorCents = priceCents - feeCents;
  return {
    ok: true,
    priceSparks: priceCents / 100,
    creatorSparks: creatorCents / 100,
    platformSparks: feeCents / 100,
    creatorSharePct: 95,
    platformSharePct: 5,
    rounding: 'Platform fee rounded to the nearest cent (1 Spark = $1 fixed); creator keeps the remainder.'
  };
}

/* ── embed snippet (local generator; public hosting is a proposal) ──── */

function buildEmbedSnippet(input) {
  const b = input || {};
  const agentId = String(b.agentId || '');
  if (!ID_RE.test(agentId)) return { ok: false, error: 'valid agentId required' };
  let origin;
  try { origin = new URL(String(b.origin || '')); } catch (e) { return { ok: false, error: 'valid origin required' }; }
  const local = origin.hostname === 'localhost' || origin.hostname === '127.0.0.1';
  if (origin.protocol !== 'https:' && !local) return { ok: false, error: 'embed origin must be https (http allowed only on localhost)' };
  const mode = ['agent', 'pocket', 'chat'].includes(b.mode) ? b.mode : 'agent';
  const src = origin.origin + '/embed/agent/' + encodeURIComponent(agentId) + '?mode=' + mode;
  return {
    ok: true,
    label: 'SIM',
    note: 'Snippet generated locally. Public hosted embeds go LIVE only after deployment and a live check.',
    snippet: '<iframe src="' + src + '" title="ShaddaiAI agent" loading="lazy" style="border:0;width:100%;height:480px" data-shaddai-label="SIM"></iframe>'
  };
}

/* ── quotes: cost before charge, bound + expiring ───────────────────── */

function createQuote(input, opts) {
  opts = opts || {};
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const b = input || {};
  const { input: _hashedInput, ...topLevel } = b;
  if (core.findSecretFields(topLevel).length) return { ok: false, error: 'secret fields are refused — keys stay in the secure vault' };
  const ownerId = String(b.ownerId || '');
  const agentId = String(b.agentId || '');
  const action = String(b.action || '');
  if (!ID_RE.test(ownerId) || !ID_RE.test(agentId) || !ID_RE.test(action)) return { ok: false, error: 'ownerId, agentId and action are required ids' };
  const label = LABELS.includes(b.label) ? b.label : 'SIM';
  const brainMode = BRAIN_MODES.includes(b.brainMode) ? b.brainMode : 'own-key';
  const evidence = (b.evidence && typeof b.evidence === 'object') ? core.redactSecrets(b.evidence) : {};
  if (label === 'LIVE' && (!evidence.liveUrl || !evidence.liveCheckedAt)) {
    return { ok: false, error: 'LIVE label refused: dated live evidence (liveUrl + liveCheckedAt) is required' };
  }
  const actionCostSparks = intSparks(b.actionCostSparks, 0);
  let brainCostSparks = 0;
  const blockers = [];
  if (brainMode === 'platform') {
    const priced = intSparks(b.platformBrainSparks, null);
    if (priced == null) { brainCostSparks = null; blockers.push('platform_brain_unpriced'); }
    else brainCostSparks = priced;
  }
  const totalEstimatedSparks = brainCostSparks == null ? null : actionCostSparks + brainCostSparks;
  const maxSparks = intSparks(b.maxSparks, totalEstimatedSparks == null ? 0 : totalEstimatedSparks);
  const budgetCapSparks = intSparks(b.budgetCapSparks, maxSparks);
  const approvalRef = typeof b.approvalRef === 'string' && b.approvalRef ? b.approvalRef.slice(0, 80) : null;
  if (label === 'PROPOSAL') blockers.push('proposal_not_executable');
  if (totalEstimatedSparks != null && totalEstimatedSparks > 0) {
    if (!approvalRef) blockers.push('approval_required');
    if (maxSparks < totalEstimatedSparks) blockers.push('max_below_estimate');
    if (budgetCapSparks < totalEstimatedSparks) blockers.push('budget_cap_below_estimate');
  }
  const issuedAt = new Date(now()).toISOString();
  const ttlMs = Math.max(1000, Math.min(3600000, Math.round(Number(b.ttlMs) || 300000)));
  const coreQuote = {
    kind: 'shaddai-agent-quote/1',
    owner_ref: ownerRef(ownerId), agentId, action,
    surface: String(b.surface || 'dashboard').slice(0, 40),
    label, brainMode,
    brainCostSparks, actionCostSparks, totalEstimatedSparks,
    maxSparks, budgetCapSparks, approvalRef,
    sparkValueUsd: 1,
    settlement: 'Sparks (fixed value; no token settlement)',
    refundOnFailure: true,
    inputHash: hashOf(b.input == null ? null : b.input),
    evidence,
    issuedAt, expiresAt: new Date(now() + ttlMs).toISOString()
  };
  const quote = { ...coreQuote, quoteId: quoteIdOf(coreQuote), blockers, executable: blockers.length === 0, chargeAllowed: blockers.length === 0 && (totalEstimatedSparks || 0) > 0 };
  quote.costShownBeforeCharge = totalEstimatedSparks;
  quote.plainWords = totalEstimatedSparks == null
    ? 'Cost before charge: needs a Sparks price first — this action is blocked, not charged.'
    : 'Cost before charge: ' + totalEstimatedSparks + ' Sparks (1 Spark = $1 fixed). Failed calls are refunded in full.';
  return { ok: true, quote };
}

function quoteCoreOf(quote) {
  const { quoteId, blockers, executable, chargeAllowed, costShownBeforeCharge, plainWords, ...rest } = quote || {};
  return rest;
}

/* ── receipts: hash-chained, refund-on-failure settlement ───────────── */

function settle(quote, outcome, actualSparks) {
  const actual = intSparks(actualSparks, 0);
  if (outcome === 'failed') {
    return { chargedSparks: 0, refundSparks: actual, netSparks: 0, refundOnFailure: true };
  }
  if (outcome === 'completed') {
    return { chargedSparks: actual, refundSparks: 0, netSparks: actual, refundOnFailure: true };
  }
  return { chargedSparks: 0, refundSparks: 0, netSparks: 0, refundOnFailure: true };
}

function issueReceipt(input, opts) {
  opts = opts || {};
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const b = input || {};
  const quote = b.quote;
  if (!quote || quote.quoteId !== quoteIdOf(quoteCoreOf(quote))) return { ok: false, error: 'quote missing or quoteId does not match the quote' };
  const outcome = ['completed', 'failed', 'blocked'].includes(b.outcome) ? b.outcome : 'blocked';
  const actualSparks = intSparks(b.actualSparks, 0);
  const expired = now() > Date.parse(quote.expiresAt);
  if (outcome === 'completed') {
    if (!quote.executable) return { ok: false, error: 'a blocked quote cannot complete' };
    if (expired) return { ok: false, error: 'quote expired — re-quote before charging' };
    if (actualSparks > quote.maxSparks) return { ok: false, error: 'actual cost exceeds the quoted maximum' };
    if (actualSparks > quote.budgetCapSparks) return { ok: false, error: 'actual cost exceeds the budget cap' };
  }
  const record = {
    kind: 'shaddai-agent-receipt/1',
    at: new Date(now()).toISOString(),
    owner_ref: quote.owner_ref, agentId: quote.agentId, action: quote.action,
    surface: quote.surface, label: quote.label, brainMode: quote.brainMode,
    quoteId: quote.quoteId, quote,
    status: outcome,
    costShownBeforeCharge: quote.totalEstimatedSparks,
    maxSparks: quote.maxSparks, budgetCapSparks: quote.budgetCapSparks,
    approvalRef: quote.approvalRef,
    inputHash: quote.inputHash,
    outputHash: hashOf(b.output == null ? null : b.output),
    earnedSparks: intSparks(b.earnedSparks, 0),
    settlement: settle(quote, outcome, actualSparks),
    evidence: core.redactSecrets(b.evidence || {})
  };
  const sealed = core.chainReceipt(record, opts.priorReceipts || [], { secret: opts.secret, domain: DOMAIN });
  return { ok: true, receipt: sealed };
}

function verifyPassport(receipts, opts) {
  opts = opts || {};
  const chain = core.verifyReceiptChain(receipts || [], { secret: opts.secret, domain: DOMAIN });
  const errors = chain.errors.slice();
  (receipts || []).forEach((r, index) => {
    if (!r || !r.quote || r.quoteId !== quoteIdOf(quoteCoreOf(r.quote))) errors.push({ index, code: 'QUOTE_BINDING_MISMATCH' });
    if (r && r.label === 'PROPOSAL' && r.status === 'completed') errors.push({ index, code: 'PROPOSAL_COMPLETED' });
    if (r && (r.brainMode === 'own-key' || r.brainMode === 'local') && r.quote && r.quote.brainCostSparks !== 0) errors.push({ index, code: 'BYOK_CHARGED' });
    if (r && r.settlement) {
      if (r.settlement.chargedSparks > r.maxSparks) errors.push({ index, code: 'CHARGE_OVER_MAX' });
      if (r.status === 'failed' && r.settlement.netSparks !== 0) errors.push({ index, code: 'FAILED_CALL_KEPT_PAYMENT' });
    }
  });
  return { ok: errors.length === 0, errors, count: (receipts || []).length, headHash: chain.headHash };
}

/* ── owner-scoped service ───────────────────────────────────────────── */

function createProofPassportService(opts) {
  opts = opts || {};
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, '..', 'data'), 'agent-proof-passport.json'), { quotes: {}, passports: {} });
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const secret = opts.secret || process.env.SHADDAI_PROOF_RECEIPT_SECRET || undefined;
  const key = (ownerId, agentId) => String(ownerId) + '::' + String(agentId);

  return {
    registry: proofRegistry,
    creatorSplit,
    embedSnippet: buildEmbedSnippet,
    async quote(ownerId, input) {
      const out = createQuote({ ...(input || {}), ownerId }, { now });
      if (!out.ok) return out;
      await store.withLock((db) => { db.quotes = db.quotes || {}; db.quotes[out.quote.quoteId] = out.quote; });
      return out;
    },
    async receipt(ownerId, input) {
      const b = input || {};
      return store.withLock((db) => {
        db.quotes = db.quotes || {}; db.passports = db.passports || {};
        const quote = db.quotes[b.quoteId];
        if (!quote) return { ok: false, status: 404, error: 'quote not found' };
        if (quote.owner_ref !== ownerRef(ownerId)) return { ok: false, status: 403, error: 'quote belongs to another owner' };
        const k = key(ownerId, quote.agentId);
        db.passports[k] = db.passports[k] || { receipts: [] };
        const out = issueReceipt({ ...b, quote }, { now, secret, priorReceipts: db.passports[k].receipts });
        if (!out.ok) return { ...out, status: 409 };
        db.passports[k].receipts.push(out.receipt);
        return out;
      });
    },
    async passport(ownerId, agentId) {
      const db = await store.read();
      const receipts = ((db.passports || {})[key(ownerId, agentId)] || { receipts: [] }).receipts;
      return { receipts, verification: verifyPassport(receipts, { secret }) };
    },
    verify(receipts) { return verifyPassport(receipts, { secret }); }
  };
}

module.exports = {
  CHECKED_AT, REGISTRY, proofRegistry, validateRegistryEntry,
  creatorSplit, buildEmbedSnippet, createQuote, issueReceipt, verifyPassport,
  createProofPassportService
};
