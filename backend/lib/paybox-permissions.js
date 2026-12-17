'use strict';
/**
 * paybox-permissions.js — PayBox permission layer + agent-pay loop (2026-11-30).
 *
 * The product is the permission: scoped, conditional, revocable access for an
 * agent to request checkout inside limits the owner set. Shaddai routes,
 * displays, cap-checks, and receipts. Approval stays in the user's PayBox;
 * the buyer agent never owns checkout and never sees keys.
 *
 * Local default is SIM: executions are simulated and move no money. Real
 * provider execution stays PROPOSAL until a provider account + approval
 * verifier + executor are wired by the owner. MoonPay Platform/headless is a
 * labelled seam only in this local build.
 */
const crypto = require('crypto');
const path = require('path');
const { JsonStore } = require('./json-store');
const core = require('./security-core');

const DOMAIN = 'shaddai:paybox-permission:v1';
const RECEIPT_DOMAIN = 'shaddai:paybox-loop-receipt:v1';
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const SCOPES = ['wallet:read', 'quote:create', 'checkout:request', 'checkout:execute', 'commerce:paylink', 'commerce:deposit', 'commerce:subscription'];
const ACTIONS = ['buy', 'resell', 'deposit', 'subscription', 'paylink'];
const RAILS = ['paybox', 'moonpay-widget', 'moonpay-platform'];
const MAX_CENTS = 100000000;

// 128-bit owner reference (was 40-bit truncated hash — collision/lookup
// weakness, Lane K residual #3). Legacy 40-bit refs on existing records
// still match their owner via ownerRefMatches, so nothing is orphaned;
// new records always get the long form.
function ownerRef(ownerId) {
  return 'owner:' + crypto.createHash('sha256').update(String(ownerId)).digest('hex').slice(0, 32);
}
function legacyOwnerRef(ownerId) {
  return 'owner:' + crypto.createHash('sha256').update(String(ownerId)).digest('hex').slice(0, 10);
}
function ownerRefMatches(ref, ownerId) {
  return ref === ownerRef(ownerId) || ref === legacyOwnerRef(ownerId);
}
function id(prefix) {
  return prefix + '_' + Date.now().toString(36) + crypto.randomBytes(5).toString('hex');
}
function cents(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 && n <= MAX_CENTS ? n : null;
}
function usd(c) { return Math.round(Number(c || 0)) / 100; }
function dayKey(ms) { return new Date(ms).toISOString().slice(0, 10); }
function publicPermission(p) {
  if (!p) return null;
  return {
    id: p.id,
    owner_ref: p.owner_ref,
    agentId: p.agentId,
    walletRef: p.walletRef,
    scopes: p.scopes.slice(),
    conditions: { ...p.conditions },
    status: p.status,
    version: p.version,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    revokedAt: p.revokedAt || null,
    spendWallet: { opensEmpty: true, balanceCents: 0, capsAreLimitsNotCharges: true, permissionRequired: true },
    agentSeesKeys: false,
    approvalStaysInPayBox: true,
  };
}
function publicQuote(q) {
  if (!q) return null;
  return { ...q, amountUsd: usd(q.amountCents), costShownBeforeChargeCents: q.amountCents, movedMoney: false };
}

function validatePermissionInput(input) {
  const b = input || {};
  if (core.findSecretFields(b).length) return { ok: false, error: 'secret fields are refused — keys stay in PayBox/vault, never in Shaddai records' };
  const agentId = String(b.agentId || '');
  const walletRef = String(b.walletRef || '');
  if (!ID_RE.test(agentId)) return { ok: false, error: 'valid agentId required' };
  if (!ID_RE.test(walletRef)) return { ok: false, error: 'valid walletRef required (an opaque reference, never a key or address secret)' };
  const scopes = Array.isArray(b.scopes) ? Array.from(new Set(b.scopes.map(String))) : [];
  if (!scopes.length || scopes.some((s) => !SCOPES.includes(s))) return { ok: false, error: 'scopes must be chosen from the PayBox permission scope list' };
  const c = b.conditions || {};
  const perCallCapCents = cents(c.perCallCapCents);
  const dailyCapCents = cents(c.dailyCapCents);
  const approvalThresholdCents = cents(c.approvalThresholdCents);
  if (!perCallCapCents || !dailyCapCents || !approvalThresholdCents) return { ok: false, error: 'per-call cap, daily cap, and approval threshold are required positive cent amounts' };
  if (approvalThresholdCents > perCallCapCents) return { ok: false, error: 'approval threshold cannot exceed the per-call cap' };
  const allowedRails = Array.isArray(c.allowedRails) ? Array.from(new Set(c.allowedRails.map(String))) : ['paybox'];
  const allowedActions = Array.isArray(c.allowedActions) ? Array.from(new Set(c.allowedActions.map(String))) : ['buy'];
  if (!allowedRails.length || allowedRails.some((r) => !RAILS.includes(r))) return { ok: false, error: 'allowedRails must use paybox, moonpay-widget, or moonpay-platform' };
  if (!allowedActions.length || allowedActions.some((a) => !ACTIONS.includes(a))) return { ok: false, error: 'allowedActions must use buy, resell, deposit, subscription, or paylink' };
  let expiresAt = null;
  if (c.expiresAt) {
    const t = Date.parse(c.expiresAt);
    if (!Number.isFinite(t)) return { ok: false, error: 'expiresAt must be a valid date' };
    expiresAt = new Date(t).toISOString();
  }
  return {
    ok: true,
    value: {
      agentId,
      walletRef,
      scopes,
      conditions: { perCallCapCents, dailyCapCents, approvalThresholdCents, allowedRails, allowedActions, expiresAt },
    },
  };
}

function createPayboxPermissionService(opts = {}) {
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, '..', 'data'), 'paybox-permissions.json'), { permissions: {}, quotes: {}, receipts: [], events: {}, commerce: {} });
  const providerConfigured = opts.providerConfigured === true;
  const approvalVerifier = typeof opts.approvalVerifier === 'function' ? opts.approvalVerifier : null;
  const executor = typeof opts.executor === 'function' ? opts.executor : null;
  const webhookSecret = opts.webhookSecret || process.env.PAYBOX_WEBHOOK_SECRET || null;
  const receiptSecret = opts.receiptSecret || undefined;

  // Daily cap counts executed/completed today PLUS live reservations
  // (approved / awaiting approval, not yet expired) so two intents that each
  // fit alone cannot together breach the cap before either executes.
  // excludeQuoteId stops a quote double-counting itself at approve/execute.
  function spentTodayCents(db, permissionId, excludeQuoteId) {
    const today = dayKey(now());
    return Object.values(db.quotes || {})
      .filter((q) => q.permissionId === permissionId && q.id !== excludeQuoteId && (
        (['executed', 'completed'].includes(q.status) && q.executedAt && dayKey(Date.parse(q.executedAt)) === today) ||
        (['approved', 'awaiting_paybox_approval'].includes(q.status) && now() <= Date.parse(q.expiresAt))
      ))
      .reduce((sum, q) => sum + q.amountCents, 0);
  }

  function evaluate(db, permission, input) {
    const blockers = [];
    if (!permission) return ['permission_not_found'];
    if (permission.status !== 'active') blockers.push('permission_revoked');
    if (permission.conditions.expiresAt && now() > Date.parse(permission.conditions.expiresAt)) blockers.push('permission_expired');
    if (input.buyerAgentId !== permission.agentId) blockers.push('agent_not_permitted');
    for (const scope of ['quote:create', 'checkout:request']) {
      if (!permission.scopes.includes(scope)) blockers.push('missing_scope:' + scope);
    }
    if (!permission.conditions.allowedRails.includes(input.rail)) blockers.push('rail_not_allowed');
    if (!permission.conditions.allowedActions.includes(input.action)) blockers.push('action_not_allowed');
    if (input.amountCents > permission.conditions.perCallCapCents) blockers.push('per_call_cap_exceeded');
    if (spentTodayCents(db, permission.id, input.id) + input.amountCents > permission.conditions.dailyCapCents) blockers.push('daily_cap_exceeded');
    return blockers;
  }

  function quoteHash(q) {
    return core.hashRecord(DOMAIN + ':quote', {
      permissionId: q.permissionId,
      permissionVersion: q.permissionVersion,
      buyerAgentId: q.buyerAgentId,
      checkoutOwnerId: q.checkoutOwnerId,
      checkoutOwnerType: q.checkoutOwnerType,
      action: q.action,
      rail: q.rail,
      amountCents: q.amountCents,
      currency: q.currency,
      itemRef: q.itemRef,
      issuedAt: q.issuedAt,
      expiresAt: q.expiresAt,
    });
  }

  async function createPermission(ownerId, input) {
    const v = validatePermissionInput(input);
    if (!v.ok) return { ok: false, status: 400, error: v.error };
    return store.withLock((db) => {
      const at = new Date(now()).toISOString();
      const p = {
        id: id('perm'),
        owner_ref: ownerRef(ownerId),
        ...v.value,
        status: 'active',
        version: 1,
        createdAt: at,
        updatedAt: at,
        revokedAt: null,
      };
      db.permissions[p.id] = p;
      return { ok: true, permission: publicPermission(p), label: 'SIM', note: 'Permission recorded locally. Real PayBox provider access stays proposal until the owner wires a provider account.' };
    });
  }

  async function listPermissions(ownerId) {
    const db = await store.read();
    return Object.values(db.permissions || {}).filter((p) => ownerRefMatches(p.owner_ref, ownerId)).map(publicPermission);
  }

  async function revokePermission(ownerId, permissionId) {
    return store.withLock((db) => {
      const p = db.permissions[String(permissionId || '')];
      if (!p) return { ok: false, status: 404, error: 'permission not found' };
      if (!ownerRefMatches(p.owner_ref, ownerId)) return { ok: false, status: 403, error: 'permission belongs to another owner' };
      if (p.status !== 'revoked') {
        p.status = 'revoked';
        p.version += 1;
        p.updatedAt = new Date(now()).toISOString();
        p.revokedAt = p.updatedAt;
      }
      return { ok: true, permission: publicPermission(p) };
    });
  }

  async function createQuote(ownerId, input = {}) {
    if (core.findSecretFields(input).length) return { ok: false, status: 400, error: 'secret fields are refused — keys stay in PayBox/vault' };
    const permissionId = String(input.permissionId || '');
    const buyerAgentId = String(input.buyerAgentId || '');
    const checkoutOwnerId = String(input.checkoutOwnerId || '');
    const checkoutOwnerType = String(input.checkoutOwnerType || 'seller');
    const action = String(input.action || '');
    const rail = String(input.rail || 'paybox');
    const amountCents = cents(input.amountCents);
    const currency = String(input.currency || 'USD').toUpperCase();
    const itemRef = String(input.itemRef || '').slice(0, 80);
    if (!ID_RE.test(permissionId) || !ID_RE.test(buyerAgentId) || !ID_RE.test(checkoutOwnerId)) return { ok: false, status: 400, error: 'permissionId, buyerAgentId, and checkoutOwnerId are required ids' };
    if (!['seller', 'merchant'].includes(checkoutOwnerType)) return { ok: false, status: 400, error: 'checkoutOwnerType must be seller or merchant' };
    if (buyerAgentId === checkoutOwnerId) return { ok: false, status: 400, error: 'buyer agent never owns checkout' };
    if (!ACTIONS.includes(action)) return { ok: false, status: 400, error: 'valid action required' };
    if (!RAILS.includes(rail)) return { ok: false, status: 400, error: 'valid rail required' };
    if (!amountCents) return { ok: false, status: 400, error: 'amountCents must be a positive exact cent amount' };
    if (currency !== 'USD') return { ok: false, status: 400, error: 'local SIM loop quotes USD only' };
    if (!itemRef) return { ok: false, status: 400, error: 'itemRef required' };

    return store.withLock((db) => {
      const permission = db.permissions[permissionId];
      if (!permission) return { ok: false, status: 404, error: 'permission not found' };
      if (!ownerRefMatches(permission.owner_ref, ownerId)) return { ok: false, status: 403, error: 'permission belongs to another owner' };
      const issuedAt = new Date(now()).toISOString();
      const ttlMs = Math.max(1000, Math.min(3600000, Math.round(Number(input.ttlMs) || 300000)));
      const q = {
        id: id('pbq'),
        owner_ref: permission.owner_ref,
        permissionId,
        permissionVersion: permission.version,
        buyerAgentId,
        checkoutOwnerId,
        checkoutOwnerType,
        action,
        rail,
        amountCents,
        currency,
        itemRef,
        marketCheckRef: input.marketCheckRef ? String(input.marketCheckRef).slice(0, 80) : null,
        issuedAt,
        expiresAt: new Date(now() + ttlMs).toISOString(),
        approval: null,
        execution: null,
        receiptId: null,
        label: rail === 'moonpay-platform' && !providerConfigured ? 'PROPOSAL' : 'SIM',
      };
      q.blockers = evaluate(db, permission, q);
      q.approvalRequired = amountCents > permission.conditions.approvalThresholdCents;
      if (q.blockers.length) q.status = 'blocked';
      else if (q.approvalRequired) q.status = 'awaiting_paybox_approval';
      else {
        q.status = 'approved';
        q.approval = { source: 'standing-permission', ref: permission.id, at: issuedAt, simulated: true, note: 'Within the owner-set approval threshold; no extra PayBox prompt in SIM.' };
      }
      q.quoteHash = quoteHash(q);
      db.quotes[q.id] = q;
      return { ok: q.status !== 'blocked', status: q.status === 'blocked' ? 409 : 200, quote: publicQuote(q), blockers: q.blockers };
    });
  }

  async function approveQuote(ownerId, quoteId, input = {}) {
    if (core.findSecretFields(input).length) return { ok: false, status: 400, error: 'secret fields are refused' };
    const approvalRef = String(input.approvalRef || '').slice(0, 80);
    const approvalSource = String(input.approvalSource || '');
    if (!approvalRef) return { ok: false, status: 400, error: 'approvalRef required' };
    return store.withLock(async (db) => {
      const q = db.quotes[String(quoteId || '')];
      if (!q) return { ok: false, status: 404, error: 'quote not found' };
      if (!ownerRefMatches(q.owner_ref, ownerId)) return { ok: false, status: 403, error: 'quote belongs to another owner' };
      if (q.status !== 'awaiting_paybox_approval') return { ok: false, status: 409, error: 'quote is not awaiting PayBox approval' };
      if (now() > Date.parse(q.expiresAt)) return { ok: false, status: 409, error: 'quote expired — re-quote before approval' };
      const permission = db.permissions[q.permissionId];
      const blockers = evaluate(db, permission, q);
      if (blockers.length) return { ok: false, status: 409, error: 'permission no longer allows this quote', blockers };
      let simulated = false;
      if (approvalSource === 'paybox-sim') {
        if (providerConfigured) return { ok: false, status: 409, error: 'simulated approval is not accepted when a real provider is configured' };
        simulated = true;
      } else if (approvalSource === 'paybox') {
        if (!providerConfigured || !approvalVerifier) return { ok: false, status: 409, error: 'real PayBox approval verification is not wired — proposal until provider account is connected' };
        const verified = await approvalVerifier({ quote: publicQuote(q), approvalRef, ownerId });
        if (!verified) return { ok: false, status: 403, error: 'PayBox approval could not be verified' };
      } else {
        return { ok: false, status: 400, error: 'approvalSource must be paybox-sim in local SIM or paybox with a wired provider verifier' };
      }
      q.status = 'approved';
      q.approval = { source: approvalSource, ref: approvalRef, at: new Date(now()).toISOString(), simulated, approvalStaysInPayBox: true };
      return { ok: true, quote: publicQuote(q) };
    });
  }

  async function executeQuote(ownerId, quoteId) {
    return store.withLock(async (db) => {
      const q = db.quotes[String(quoteId || '')];
      if (!q) return { ok: false, status: 404, error: 'quote not found' };
      if (!ownerRefMatches(q.owner_ref, ownerId)) return { ok: false, status: 403, error: 'quote belongs to another owner' };
      if (q.status === 'executed' || q.status === 'completed') return { ok: true, replayed: true, quote: publicQuote(q) };
      if (q.status !== 'approved') return { ok: false, status: 409, error: 'quote must be approved before execution' };
      if (now() > Date.parse(q.expiresAt)) return { ok: false, status: 409, error: 'quote expired — re-quote before execution' };
      const permission = db.permissions[q.permissionId];
      const blockers = evaluate(db, permission, q);
      if (blockers.length) return { ok: false, status: 409, error: 'permission no longer allows execution', blockers };
      if (q.rail === 'moonpay-platform' && !providerConfigured) {
        q.status = 'proposal_blocked';
        q.blockers = ['moonpay_platform_provider_not_configured'];
        return { ok: false, status: 409, error: 'MoonPay Platform/headless is proposal until a provider account is wired', quote: publicQuote(q) };
      }
      let execution;
      if (providerConfigured) {
        if (!executor) return { ok: false, status: 503, error: 'provider executor not wired — failing closed' };
        execution = await executor({ quote: publicQuote(q), permission: publicPermission(permission), ownerId });
        if (!execution || execution.ok === false) return { ok: false, status: 502, error: 'provider execution failed closed' };
      } else {
        execution = {
          providerRef: 'sim_' + core.hashRecord(DOMAIN + ':execution', { quoteHash: q.quoteHash, at: new Date(now()).toISOString() }).slice(0, 20),
          status: 'executed',
          movedMoney: false,
          simulated: true,
          note: 'Local SIM execution. No provider was called and no money moved.',
        };
      }
      q.status = 'executed';
      q.executedAt = new Date(now()).toISOString();
      q.execution = execution;
      return { ok: true, quote: publicQuote(q) };
    });
  }

  // SIM-only settlement: issues the same chained receipt the webhook path
  // issues, without faking a provider webhook. Refuses when a real provider
  // is configured (then only the HMAC webhook may complete a quote).
  async function completeSimulatedQuote(ownerId, quoteId) {
    if (providerConfigured) return { ok: false, status: 409, code: 'provider_configured', error: 'real provider configured — receipt waits for the verified PayBox webhook' };
    return store.withLock((db) => {
      const q = db.quotes[String(quoteId || '')];
      if (!q) return { ok: false, status: 404, error: 'quote not found' };
      if (!ownerRefMatches(q.owner_ref, ownerId)) return { ok: false, status: 403, error: 'quote belongs to another owner' };
      if (q.status === 'completed' && q.receiptId) {
        return { ok: true, replayed: true, quote: publicQuote(q), receipt: (db.receipts || []).find((r) => r.id === q.receiptId) || null };
      }
      if (q.status !== 'executed') return { ok: false, status: 409, error: 'quote must be executed before SIM settlement' };
      q.status = 'completed';
      const receiptRecord = {
        id: id('pbr'), kind: 'shaddai-paybox-loop-receipt/1', at: new Date(now()).toISOString(),
        quoteId: q.id, quoteHash: q.quoteHash, permissionId: q.permissionId,
        buyerAgentId: q.buyerAgentId, checkoutOwnerId: q.checkoutOwnerId, checkoutOwnerType: q.checkoutOwnerType,
        action: q.action, rail: q.rail, amountCents: q.amountCents, currency: q.currency,
        status: 'completed', approval: q.approval,
        executionRef: q.execution && q.execution.providerRef, webhookEventId: null,
        settlementSource: 'sim', movedMoney: false, label: q.label,
        settlement: { chargedCents: q.amountCents, refundCents: 0, netCents: q.amountCents, simulated: true },
      };
      const receipt = core.chainReceipt(receiptRecord, db.receipts, { secret: receiptSecret, domain: RECEIPT_DOMAIN });
      db.receipts.push(receipt);
      q.receiptId = receipt.id;
      return { ok: true, quote: publicQuote(q), receipt };
    });
  }

  function verifyWebhook(rawBody, signature) {
    if (!webhookSecret) return { ok: false, status: 503, error: 'paybox webhook not configured' };
    const raw = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8');
    const expected = crypto.createHmac('sha256', webhookSecret).update(raw).digest('hex');
    const sig = String(signature || '');
    if (!/^[0-9a-f]{64}$/i.test(sig) || !core.timingSafeEqualHex(sig, expected)) return { ok: false, status: 401, error: 'bad signature' };
    return { ok: true };
  }

  async function receiveWebhook({ rawBody, signature } = {}) {
    const verdict = verifyWebhook(rawBody, signature);
    if (!verdict.ok) return verdict;
    let event;
    try { event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '')); }
    catch (_) { return { ok: false, status: 400, error: 'webhook body must be JSON' }; }
    const eventId = String(event.eventId || event.id || '');
    const type = String(event.type || '');
    if (!ID_RE.test(eventId)) return { ok: false, status: 400, error: 'valid eventId required' };
    if (!['identity_status_updated', 'transaction_updated'].includes(type)) return { ok: false, status: 400, error: 'unsupported webhook event type' };
    return store.withLock((db) => {
      if (db.events[eventId]) return { ok: true, replayed: true, event: db.events[eventId] };
      const storedEvent = { eventId, type, receivedAt: new Date(now()).toISOString(), quoteId: event.quoteId || null, status: event.status || null };
      db.events[eventId] = storedEvent;
      if (type === 'identity_status_updated') return { ok: true, event: storedEvent, note: 'Identity status recorded. No money moved.' };
      const q = db.quotes[String(event.quoteId || '')];
      if (!q) return { ok: false, status: 404, error: 'quote not found for webhook', event: storedEvent };
      if (q.status === 'completed' || q.status === 'failed') return { ok: true, replayed: true, quote: publicQuote(q), event: storedEvent };
      if (q.status !== 'executed') return { ok: false, status: 409, error: 'webhook arrived before execution', event: storedEvent };
      const outcome = String(event.status || '');
      if (outcome === 'pending') return { ok: true, quote: publicQuote(q), event: storedEvent };
      if (!['completed', 'failed'].includes(outcome)) return { ok: false, status: 400, error: 'transaction status must be completed, failed, or pending', event: storedEvent };
      q.status = outcome;
      q.webhookEventId = eventId;
      const receiptRecord = {
        id: id('pbr'),
        kind: 'shaddai-paybox-loop-receipt/1',
        at: new Date(now()).toISOString(),
        quoteId: q.id,
        quoteHash: q.quoteHash,
        permissionId: q.permissionId,
        buyerAgentId: q.buyerAgentId,
        checkoutOwnerId: q.checkoutOwnerId,
        checkoutOwnerType: q.checkoutOwnerType,
        action: q.action,
        rail: q.rail,
        amountCents: q.amountCents,
        currency: q.currency,
        status: outcome,
        approval: q.approval,
        executionRef: q.execution && q.execution.providerRef,
        webhookEventId: eventId,
        movedMoney: false,
        label: q.label,
        settlement: outcome === 'completed'
          ? { chargedCents: q.amountCents, refundCents: 0, netCents: q.amountCents, simulated: !providerConfigured }
          : { chargedCents: 0, refundCents: q.amountCents, netCents: 0, simulated: !providerConfigured },
      };
      const receipt = core.chainReceipt(receiptRecord, db.receipts, { secret: receiptSecret, domain: RECEIPT_DOMAIN });
      db.receipts.push(receipt);
      q.receiptId = receipt.id;
      return { ok: true, quote: publicQuote(q), receipt, event: storedEvent };
    });
  }

  async function listReceipts(ownerId, agentId) {
    const db = await store.read();
    const receipts = (db.receipts || []).filter((r) => {
      const q = db.quotes[r.quoteId];
      return q && ownerRefMatches(q.owner_ref, ownerId) && (!agentId || r.buyerAgentId === agentId);
    });
    return { receipts, verification: core.verifyReceiptChain(db.receipts || [], { secret: receiptSecret, domain: RECEIPT_DOMAIN }) };
  }

  async function createCommerceIntent(ownerId, input = {}) {
    if (core.findSecretFields(input).length) return { ok: false, status: 400, error: 'secret fields are refused' };
    const kind = String(input.kind || '');
    if (!['paylink', 'deposit', 'subscription'].includes(kind)) return { ok: false, status: 400, error: 'kind must be paylink, deposit, or subscription' };
    const amountCents = cents(input.amountCents);
    if (!amountCents) return { ok: false, status: 400, error: 'amountCents must be positive' };
    return store.withLock((db) => {
      const permission = db.permissions[String(input.permissionId || '')];
      if (!permission) return { ok: false, status: 404, error: 'permission not found' };
      if (!ownerRefMatches(permission.owner_ref, ownerId)) return { ok: false, status: 403, error: 'permission belongs to another owner' };
      const scope = 'commerce:' + kind;
      const blockers = evaluate(db, permission, { buyerAgentId: permission.agentId, rail: 'paybox', action: kind === 'paylink' ? 'paylink' : kind, amountCents });
      if (!permission.scopes.includes(scope)) blockers.push('missing_scope:' + scope);
      const intent = {
        id: id('commerce'),
        permissionId: permission.id,
        agentId: permission.agentId,
        kind,
        amountCents,
        amountUsd: usd(amountCents),
        recipientId: String(input.recipientId || '').slice(0, 80),
        status: blockers.length ? 'blocked' : 'sim_ready',
        label: 'SIM',
        movedMoney: false,
        providerConfigured,
        blockers,
        nextStep: providerConfigured ? 'Provider execution still requires the wired provider executor.' : 'Local SIM seam only. Live pay links/deposits/subscriptions need a provider account wired by the owner.',
        createdAt: new Date(now()).toISOString(),
      };
      db.commerce[intent.id] = intent;
      return { ok: !blockers.length, status: blockers.length ? 409 : 200, intent };
    });
  }

  async function moonPayWidgetSession(ownerId, input = {}) {
    const amountCents = cents(input.amountCents);
    if (!amountCents) return { ok: false, status: 400, error: 'amountCents must be positive' };
    const db = await store.read();
    const permission = db.permissions[String(input.permissionId || '')];
    if (!permission) return { ok: false, status: 404, error: 'permission not found' };
    if (!ownerRefMatches(permission.owner_ref, ownerId)) return { ok: false, status: 403, error: 'permission belongs to another owner' };
    const blockers = evaluate(db, permission, { buyerAgentId: permission.agentId, rail: 'moonpay-widget', action: String(input.action || 'buy'), amountCents });
    return {
      ok: !blockers.length,
      status: blockers.length ? 409 : 200,
      session: {
        id: id('mpw'),
        label: 'SIM',
        rail: 'moonpay-widget',
        amountCents,
        amountUsd: usd(amountCents),
        walletRef: permission.walletRef,
        steps: ['view', 'check-market', 'buy', 'resell'],
        providerConfigured,
        movedMoney: false,
        blockers,
        note: 'Local widget happy-path seam. No MoonPay account is called in SIM.',
      },
    };
  }

  function moonPayPlatformSession(input = {}) {
    const amountCents = cents(input.amountCents);
    if (!amountCents) return { ok: false, status: 400, error: 'amountCents must be positive' };
    const quoteShape = {
      rail: 'moonpay-platform',
      amountCents,
      amountUsd: usd(amountCents),
      action: String(input.action || 'buy'),
      walletRef: String(input.walletRef || '').slice(0, 80),
    };
    return {
      ok: true,
      session: {
        id: id('mpp'),
        label: 'PROPOSAL',
        status: 'proposal_blocked',
        sessionToken: null,
        signedQuote: core.hashRecord(DOMAIN + ':moonpay-platform-quote', quoteShape),
        webhookEvents: ['identity_status_updated', 'transaction_updated'],
        providerConfigured,
        movedMoney: false,
        blockers: providerConfigured ? [] : ['moonpay_platform_provider_not_configured'],
        nextStep: 'Wire a real MoonPay Platform account, session-token issuer, signed-quote verifier, and webhook secret before any live headless checkout.',
      },
    };
  }

  function registry() {
    return {
      checkedAt: '2026-11-30',
      rule: 'SIM means local proof with no provider call and no money moved. PROPOSAL means not live until the owner wires the provider account and approval verifier.',
      entries: [
        { id: 'permission-layer', status: 'built', label: 'SIM', evidence: 'backend/tests/paybox-moonpay-build.test.js' },
        { id: 'quote-approval-execute-webhook', status: 'built', label: 'SIM', evidence: 'backend/tests/paybox-moonpay-build.test.js' },
        { id: 'agent-wallet-listing', status: 'adapted', label: 'SIM', evidence: 'backend/tests/paybox-agent-wallets.test.js' },
        { id: 'moonpay-widget-happy-path', status: 'built', label: 'SIM', evidence: 'backend/tests/paybox-moonpay-build.test.js' },
        { id: 'moonpay-platform-headless', status: 'proposal', label: 'PROPOSAL', evidence: 'provider account not wired' },
        { id: 'commerce-paylinks-deposits-subscriptions', status: 'built', label: 'SIM', evidence: 'backend/tests/paybox-moonpay-build.test.js' },
        { id: 'paybox-receipt-chain-live-activation', status: 'proposal', label: 'PROPOSAL', evidence: 'SHADDAI_PAYBOX_RECEIPT_CHAIN remains gated off pending Israel go' },
      ],
    };
  }

  return {
    createPermission,
    listPermissions,
    revokePermission,
    createQuote,
    approveQuote,
    executeQuote,
    completeSimulatedQuote,
    receiveWebhook,
    listReceipts,
    createCommerceIntent,
    moonPayWidgetSession,
    moonPayPlatformSession,
    registry,
    _store: store,
  };
}

module.exports = { createPayboxPermissionService, validatePermissionInput, publicPermission, publicQuote, SCOPES, ACTIONS, RAILS };
