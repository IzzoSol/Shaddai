'use strict';
/**
 * llm-meter.js — quote → cap → hold → run → settle-on-success, with a receipt
 * for every run. Money unit: integer micro-Sparks (lib/credits/config.js).
 *
 * For one chat request:
 *   0. Kill switch on → 503 for platform-paid runs (BYOK still allowed).
 *   1. Estimate the worst-case cost (input tokens + full output budget) and
 *      send it back as X-Spark-Estimate. If the caller set a cap
 *      (X-Max-Sparks header or body.maxSparks) and the estimate is above it,
 *      refuse BEFORE calling any model (402, nothing charged).
 *   2. BYOK (the route proved it will use the caller's own key): the model
 *      costs 0; only the optional platform fee (LLM_BYOK_PLATFORM_USD) is held.
 *   3. Otherwise the free daily demo pool, if any is left and the platform
 *      daily budget allows (receipt mode "demo").
 *   4. Otherwise prepaid Sparks: HOLD min(estimate, per-run max) inside the same
 *      DB transaction that checks the per-user, per-agent and platform daily caps.
 *   5. Success (status < 400): SETTLE the real cost = provider cost from real
 *      token usage × margin, never above the hold. Failure: RELEASE, charge 0.
 *      Either way the llm_runs receipt is finished.
 *
 * Handlers report usage via res.locals.llmUsage = { provider, model,
 * inputTokens, outputTokens } (preferred), or the older res.locals.llmCostUsd /
 * res.locals.llmTokens. Unknown usage on success is charged at the estimate
 * (capped at the hold) — unknown never means free.
 */
const crypto = require('crypto');
const cfg = require('./config');
const pricing = require('./pricing');
const { InsufficientCreditsError, CapExceededError } = require('./credit-ledger');

function capFromRequest(req) {
  const raw = (req.headers && req.headers['x-max-sparks']) != null ? req.headers['x-max-sparks'] : (req.body && req.body.maxSparks);
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? cfg.sparksToMicros(n) : null;
}

function maxOutputTokens(req) {
  const o = (req.body && req.body.options) || {};
  const m = Number(o.maxTokens != null ? o.maxTokens : o.max_tokens);
  const ceiling = Number(process.env.LLM_MAX_TOKENS_PER_CALL) || 2048;
  return Number.isFinite(m) && m > 0 ? Math.min(Math.floor(m), ceiling) : cfg.guards().defaultMaxOutputTokens;
}

function messagesOf(req) {
  const b = req.body || {};
  if (Array.isArray(b.messages)) return b.messages;
  const out = [];
  if (b.system) out.push({ content: String(b.system) });
  if (b.message) out.push({ content: String(b.message) });
  return out;
}

/** Worst-case quote for a request body, in USD and micro-Sparks. */
function quote(req) {
  const g = cfg.guards();
  const usd = pricing.estimateUsd({ messages: messagesOf(req), maxOutputTokens: maxOutputTokens(req) }) * g.marginMultiplier;
  const estimateMicros = Math.max(1, cfg.microsForUsd(usd));
  const maxRunMicros = g.maxUsdPerRun > 0 ? cfg.microsForUsd(g.maxUsdPerRun) : estimateMicros;
  return { estimateUsd: usd, estimateMicros, holdMicros: Math.min(estimateMicros, Math.max(1, maxRunMicros)), maxRunMicros };
}

/** Real usage reported by the handler → { providerUsd, chargeMicros, receipt }. */
function realCost(res, fallbackMicros) {
  const g = cfg.guards();
  const L = res.locals || {};
  const u = L.llmUsage;
  if (u && typeof u === 'object') {
    const providerUsd = pricing.providerCostUsd(u);
    return { providerUsd, chargeMicros: cfg.microsForUsd(providerUsd * g.marginMultiplier),
      receipt: { provider: u.provider, model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens, providerUsd, termsConfirmed: pricing.termsConfirmed(u.provider), pricing: pricing.rates(u.model).source } };
  }
  if (typeof L.llmCostUsd === 'number' && Number.isFinite(L.llmCostUsd) && L.llmCostUsd >= 0) {
    return { providerUsd: L.llmCostUsd, chargeMicros: cfg.microsForUsd(L.llmCostUsd * g.marginMultiplier), receipt: { providerUsd: L.llmCostUsd, provider: L.llmProvider, model: L.llmModel } };
  }
  if (typeof L.llmTokens === 'number' && L.llmTokens > 0) {
    const providerUsd = pricing.providerCostUsd({ provider: L.llmProvider, model: L.llmModel, inputTokens: 0, outputTokens: L.llmTokens });
    return { providerUsd, chargeMicros: cfg.microsForUsd(providerUsd * g.marginMultiplier), receipt: { providerUsd, outputTokens: L.llmTokens, provider: L.llmProvider, model: L.llmModel } };
  }
  return { providerUsd: cfg.usdForMicros(fallbackMicros) / g.marginMultiplier, chargeMicros: fallbackMicros, receipt: { pricing: 'unknown-usage' } };
}

function createLlmMeter(opts = {}) {
  const getLedger = () => opts.ledger || require('./credit-ledger').getDefault();
  const demo = opts.demo !== undefined ? opts.demo : require('../../demo-limit');
  const route = opts.route || 'llm_chat';
  const detectByok = typeof opts.detectByok === 'function' ? opts.detectByok : null;
  const { isRealUserId } = require('../security/config');

  return async function llmMeter(req, res, next) {
    const g = cfg.guards();
    const ledger = getLedger();
    const agent = String((req.body && req.body.agent) || '').slice(0, 64);
    const uid = req.userId;
    const q = quote(req);
    res.setHeader('X-Spark-Estimate', cfg.formatSparks(q.estimateMicros));
    const userCap = capFromRequest(req);
    if (userCap != null && q.estimateMicros > userCap) {
      return res.status(402).json({ ok: false, error: 'This run could cost up to ' + cfg.formatSparks(q.estimateMicros) + ' Sparks, above your cap of ' + cfg.formatSparks(userCap) + '. Nothing was charged.', estimateSparks: cfg.formatSparks(q.estimateMicros), capSparks: cfg.formatSparks(userCap) });
    }

    // 2) BYOK — decided by the route, never by a client flag
    let byok = false;
    if (detectByok) { try { byok = !!(await detectByok(req)); } catch (_) { byok = false; } }
    if (byok) {
      req.byok = true;
      const fee = cfg.microsForUsd(g.byokPlatformUsd);
      if (!fee) {
        req.llmBilling = { mode: 'byok', chargedMicros: 0 };
        res.on('finish', () => { if (isRealUserId(String(uid || ''))) ledger.recordRun({ uid, agent, route, mode: 'byok', status: res.statusCode < 400 ? 'settled' : 'failed', estimateMicros: 0, ...realCost(res, 0).receipt, providerUsd: 0 }).catch(() => {}); });
        return next();
      }
      return holdAndRun({ amount: fee, mode: 'byok', fixedCharge: fee });
    }

    let killed = false;
    try { killed = await ledger.killSwitchOn(); } catch (_) { killed = true; }   // fail closed
    if (killed) return res.status(503).json({ ok: false, error: 'Hosted models are paused right now. You can still use your own API key.', paused: true });

    // 3) free demo pool (still bounded by the platform daily budget)
    if (demo) {
      let budgetOk = true;
      if (g.globalDailyUsd > 0) { try { budgetOk = (await ledger.globalSpentToday()) + q.estimateUsd <= g.globalDailyUsd; } catch (_) { budgetOk = false; } }
      const d = budgetOk ? demo.consume(req) : null;
      if (d && d.ok) {
        req.llmBilling = { mode: 'demo' };
        if (Number.isFinite(d.remaining)) res.setHeader('X-Demo-Remaining', String(d.remaining));
        const who = isRealUserId(String(uid || '')) ? String(uid) : 'anon';
        res.on('finish', () => {
          const c = realCost(res, 0);
          ledger.recordRun({ uid: who, agent, route, mode: 'demo', status: res.statusCode < 400 ? 'settled' : 'failed', estimateMicros: q.estimateMicros, estimateUsd: q.estimateUsd, ...c.receipt, providerUsd: res.statusCode < 400 ? c.providerUsd : 0 }).catch(() => {});
        });
        return next();
      }
    }

    // 4) prepaid Sparks
    if (!isRealUserId(String(uid || ''))) {
      return res.status(401).json({ ok: false, error: 'Free messages are used up for today. Sign in and add Sparks to keep going.', needsCredits: true });
    }
    return holdAndRun({ amount: q.holdMicros, mode: 'credits' });

    async function holdAndRun({ amount, mode, fixedCharge }) {
      const idem = String((req.headers && req.headers['idempotency-key']) || '').slice(0, 100) || crypto.randomUUID();
      let reservation;
      try {
        try { await require('../../credit-meter').ensureAccount(uid); } catch (_) { /* migration is best-effort */ }
        reservation = await ledger.reserve(uid, amount, route, 'llm:' + uid + ':' + idem, {
          ttlMs: g.holdTtlMs,
          run: { agent, route, estimateMicros: mode === 'byok' ? fixedCharge : q.estimateMicros, estimateUsd: mode === 'byok' ? 0 : q.estimateUsd },
          caps: {
            userDailyMicros: cfg.microsForUsd(g.userDailyUsd),
            agentDailyMicros: cfg.microsForUsd(g.agentDailyUsd),
            globalDailyUsd: mode === 'byok' ? 0 : g.globalDailyUsd,
          },
        });
      } catch (e) {
        if (e instanceof InsufficientCreditsError) {
          return res.status(402).json({ ok: false, error: 'Not enough Sparks for this run. Top up to continue.', needsCredits: true, neededSparks: cfg.formatSparks(amount), availableSparks: cfg.formatSparks(e.info.available || 0) });
        }
        if (e instanceof CapExceededError) return res.status(429).json({ ok: false, error: e.message, cap: e.info.cap });
        return res.status(503).json({ ok: false, error: 'Billing is temporarily unavailable. Try again shortly.' });
      }
      if (reservation.replayed) return res.status(409).json({ ok: false, error: 'This request was already submitted (same Idempotency-Key).' });
      req.llmBilling = { mode, reservationId: reservation.id, holdMicros: amount };
      res.setHeader('X-Spark-Hold', cfg.formatSparks(amount));
      let done = false;
      const finish = async () => {
        if (done) return; done = true;
        try {
          if (res.statusCode < 400 && res.writableFinished !== false) {
            const c = realCost(res, amount);
            const charge = mode === 'byok' ? fixedCharge : c.chargeMicros;
            await ledger.settle(reservation.id, charge, { receipt: { ...c.receipt, providerUsd: mode === 'byok' ? 0 : c.providerUsd, byok: mode === 'byok' || undefined } });
          } else {
            await ledger.release(reservation.id, { status: 'failed', receipt: { error: 'status_' + res.statusCode } });
          }
        } catch (e) {
          console.error('[llm-meter] settle failed (hold will auto-expire):', e && e.message);
        }
      };
      res.on('finish', finish);
      res.on('close', () => { if (!res.writableFinished) { done = true; ledger.release(reservation.id, { status: 'failed', receipt: { error: 'client_closed' } }).catch(() => {}); } else finish(); });
      return next();
    }
  };
}

module.exports = { createLlmMeter, quote, realCost };
