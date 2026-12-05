// skills-market-routes.js — Skill catalog + exact-price run checkout.
//
// Honesty rules (2026-11-30): prices come only from exact skill records;
// run counts come only from PayBox receipts; unpriced skills are browsable
// and learnable through Atheneum/Bazaar, but a paid run fails closed before
// any charge. A failed paid run refunds to net 0.
const express = require('express');
const router = express.Router();
const json = express.json();

let ae = null;       try { ae = require('./agent-engine'); } catch (e) {}
let settle = null;    try { settle = require('./lib/paybox-settle'); } catch (e) {}
let validate = null;  try { validate = require('./lib/validate'); } catch (e) {}

function _requireSignedIn(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local') return next();
  return res.status(401).json({ ok: false, error: 'sign in required' });
}

function exactPriceCredits(s) {
  const raw = s && (s.price_credits != null ? s.price_credits : s.priceCredits);
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function sellerOf(s) {
  const raw = s && (s.sellerAgent || s.seller_agent || s.agent || (s.teacher && s.teacher.id));
  return raw ? String(raw).toUpperCase() : null;
}

function receiptRunCounts() {
  const counts = new Map();
  if (!settle || typeof settle.listReceipts !== 'function') return counts;
  for (const r of settle.listReceipts()) {
    if (!r || r.type === 'refund' || r.refunded || !r.itemId) continue;
    counts.set(String(r.itemId), (counts.get(String(r.itemId)) || 0) + 1);
  }
  return counts;
}

function academySkills() {
  try {
    const academy = require('./lib/academy/academy-instance').getAcademy();
    return (academy.registry.list({}) || []).map((s) => Object.assign({}, s, { source: 'academy' }));
  } catch (_) {
    return [];
  }
}

function catalogItem(s, runCounts) {
  const price = exactPriceCredits(s);
  const seller = sellerOf(s);
  const learnable = s.source === 'academy';
  const sellable = price != null && !!seller;
  return {
    id: s.id,
    name: s.name || s.id,
    category: String(s.category || s.track || s.type || 'skill').toLowerCase(),
    description: String(s.description || s.summary || '').slice(0, 240),
    price_credits: price,
    price_sparks: Number.isInteger(s.price_sparks) ? s.price_sparks : null,
    price_status: sellable ? 'priced' : 'unpriced',
    seller_agent: seller,
    run_count: runCounts.get(String(s.id)) || 0,
    run_count_source: 'paybox_receipts',
    rarity: s.tier || s.rarity || null,
    tier: s.tier || null,
    requires: Array.isArray(s.requires) ? s.requires : [],
    source: s.source || 'skill_engine',
    learnable,
    sellable,
    learn_path: learnable ? '/api/athenaeum/classes/' + encodeURIComponent(s.id) : '/api/bazaar/list',
    quote: sellable ? {
      price_credits: price,
      currency: 'SHAD-Credits',
      seller_agent: seller,
      split: { creatorPct: 95, platformPct: 5 },
      failedRunNetCredits: 0,
    } : null,
  };
}

function buildCatalog(q) {
  const seen = new Set();
  const out = [];
  const runCounts = receiptRunCounts();
  const push = (s) => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    out.push(catalogItem(s, runCounts));
  };
  academySkills().forEach(push);
  if (ae && ae.skillIndex) {
    try { ae.skillIndex.listRecipes().forEach(push); } catch (e) {}
    try { ae.skillIndex.findSkills(q || 'agent', { limit: 200 }).forEach(push); } catch (e) {}
  }
  return out;
}

function findCatalogItem(id) {
  const runCounts = receiptRunCounts();
  const academy = academySkills().find((s) => s.id === id);
  if (academy) return catalogItem(academy, runCounts);
  if (ae && ae.skillIndex) {
    const recipe = typeof ae.skillIndex.getRecipe === 'function' ? ae.skillIndex.getRecipe(id) : null;
    if (recipe) return catalogItem(Object.assign({ id }, recipe), runCounts);
    const baked = typeof ae.skillIndex.getBakedSkill === 'function' ? ae.skillIndex.getBakedSkill(id) : null;
    if (baked) return catalogItem(baked, runCounts);
    const content = typeof ae.skillIndex.loadSkillContent === 'function' ? ae.skillIndex.loadSkillContent(id) : null;
    if (content && content.skill) return catalogItem(content.skill, runCounts);
  }
  return buildCatalog(id).find((s) => s.id === id) || null;
}

function executable(id) {
  if (!ae || typeof ae.runSkill !== 'function' || !ae.skillIndex) return false;
  if (typeof ae.skillIndex.getRecipe === 'function' && ae.skillIndex.getRecipe(id)) return true;
  return !!(typeof ae.skillIndex.loadSkillContent === 'function' && ae.skillIndex.loadSkillContent(id));
}

router.get('/api/skills/market', (req, res) => {
  const page = Math.max(0, parseInt(req.query.page, 10) || 0);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const q = String(req.query.q || '').toLowerCase().trim();
  const category = String(req.query.category || 'all').toLowerCase();
  const sort = String(req.query.sort || 'popular').toLowerCase();

  let skills = buildCatalog(q);
  if (q) {
    skills = skills.filter(s =>
      (s.name + ' ' + s.description + ' ' + s.id + ' ' + s.category).toLowerCase().includes(q));
  }
  if (category && category !== 'all') {
    skills = skills.filter(s => s.category === category);
  }

  const priceKey = (s) => (s.price_credits == null ? Number.POSITIVE_INFINITY : s.price_credits);
  if (sort === 'price_asc') skills.sort((a, b) => priceKey(a) - priceKey(b) || a.name.localeCompare(b.name));
  else if (sort === 'price_desc') skills.sort((a, b) => (b.price_credits || -1) - (a.price_credits || -1) || a.name.localeCompare(b.name));
  else skills.sort((a, b) => b.run_count - a.run_count || a.name.localeCompare(b.name));

  const total = skills.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const slice = skills.slice(page * limit, page * limit + limit);
  res.json({ ok: true, skills: slice, total, page, pages });
});

router.post('/api/skills/market/:id/run', _requireSignedIn, json,
  validate && validate.validateBody({ user: 'string', input: 'object', expectedPriceCredits: 'number' }) || ((req, res, next) => next()),
  async (req, res) => {
  const id = req.params.id;
  const b = req.valid || req.body || {};
  const user = String(req.userId);
  if (b.user && String(b.user) !== user) {
    return res.status(403).json({ ok: false, error: 'cannot act for another user', chargedCredits: 0 });
  }

  const item = findCatalogItem(id);
  if (!item) return res.status(404).json({ ok: false, error: 'SKILL_NOT_FOUND', chargedCredits: 0 });
  if (!item.sellable || item.price_credits == null) {
    return res.status(409).json({
      ok: false,
      error: 'SKILL_UNPRICED',
      chargedCredits: 0,
      quote: null,
      learn_path: item.learn_path,
      detail: 'This skill has no exact run price in its record. Learn it in Atheneum or buy an audited Bazaar listing.',
    });
  }
  if (b.expectedPriceCredits != null && Number(b.expectedPriceCredits) !== item.price_credits) {
    return res.status(409).json({ ok: false, error: 'PRICE_CHANGED', chargedCredits: 0, quote: item.quote });
  }
  if (!executable(id)) {
    return res.status(503).json({ ok: false, error: 'SKILL_NOT_EXECUTABLE', chargedCredits: 0, quote: item.quote });
  }
  if (!settle || typeof settle.settle !== 'function') {
    return res.status(503).json({ ok: false, error: 'CHECKOUT_UNAVAILABLE', chargedCredits: 0, quote: item.quote });
  }

  let s;
  try {
    s = await settle.settle({
      user,
      itemId: id,
      sellerAgent: item.seller_agent,
      amountCredits: item.price_credits,
      reason: 'skill:' + id,
      input: b.input || {},
      meta: { via: 'skills-market', quote: item.quote },
    });
  } catch (e) {
    if (e.code === 'INSUFFICIENT_CREDITS' || e.message === 'INSUFFICIENT_CREDITS') {
      return res.status(402).json({ ok: false, error: 'INSUFFICIENT_CREDITS', chargedCredits: 0, quote: item.quote });
    }
    return res.status(e.status || 502).json({ ok: false, error: 'CHECKOUT_FAILED', chargedCredits: 0, detail: e.message });
  }

  let output;
  try {
    output = await ae.runSkill(id, b.input || {}, item.seller_agent, { exact: true });
    if (output && output.status === 'failed') throw new Error(output.error || 'skill run failed');
  } catch (e) {
    let refund = null;
    if (!s.replayed && typeof settle.refundSettle === 'function') {
      refund = await settle.refundSettle({ txId: s.txId, reason: 'skill-run-failed:' + id });
    }
    return res.status(502).json({
      ok: false,
      error: 'SKILL_RUN_FAILED',
      chargedCredits: 0,
      refunded: !!(refund && refund.refunded),
      replayed: !!s.replayed,
      quote: item.quote,
      receipt: s.receipt || null,
      refundReceipt: refund && refund.refundReceipt ? refund.refundReceipt : null,
      detail: e.message,
    });
  }

  const split = {
    grossCredits: item.price_credits,
    feeCredits: s.fee || 0,
    netCredits: s.net != null ? s.net : item.price_credits - (s.fee || 0),
    creatorPct: 95,
    platformPct: 5,
  };
  res.json({
    ok: true,
    txId: s.txId,
    output,
    price: item.price_credits,
    chargedCredits: s.replayed ? 0 : item.price_credits,
    replayed: !!s.replayed,
    quote: item.quote,
    split,
    receipt: s.receipt || null,
  });
});

router.get('/api/skills/receipts', _requireSignedIn, (req, res) => {
  const user = String(req.userId);
  if (settle && settle.listReceipts) {
    return res.json({ ok: true, receipts: settle.listReceipts(user) });
  }
  return res.json({ ok: true, receipts: [] });
});

router.get('/api/skills/market/:agent/paybox', (req, res) => {
  const agent = String(req.params.agent || 'SHADDAI').toUpperCase();
  if (settle && settle.sellerBalance) {
    return res.json({ ok: true, agent, balance: settle.sellerBalance(agent), currency: 'SHAD-Credits' });
  }
  return res.json({ ok: true, agent, balance: 0, currency: 'SHAD-Credits' });
});

router._buildCatalog = buildCatalog;
router._findCatalogItem = findCatalogItem;
module.exports = router;
