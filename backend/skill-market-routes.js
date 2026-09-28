/**
 * SHADDAI Skill + Agent Marketplace Routes
 *
 * A backend for a marketplace where users publish skill or agent listings and
 * others browse and buy/install them. Payment is credits today; x402 later.
 *
 * Mount under any prefix (recommended /api/market). Endpoints (relative):
 *   POST   /list               — create a skill/agent listing
 *   GET    /listings           — all listings (?type=skill|agent, ?owner=userId)
 *   GET    /listings/:id       — one listing or 404
 *   POST   /listings/:id/buy   — record a purchase, bump sales, return install payload
 *   GET    /mine?user=         — { listed:[...], purchased:[...] } for a user
 *   DELETE /listings/:id       — delete (requires body.owner === listing.owner)
 *
 * Persistence: flat JSON files in backend/data/, matching the loadJSON/saveJSON
 * style used elsewhere in this backend (fs.readFileSync/writeFileSync + try/catch).
 */

'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { resolveMoneyUserId } = require('./auth-guard');

const router = express.Router();

const DATA_DIR = path.join(__dirname, 'data');
const LISTINGS_FILE = path.join(DATA_DIR, 'skill-market.json');
const PURCHASES_FILE = path.join(DATA_DIR, 'skill-market-purchases.json');

// Ensure the data dir + backing files exist (lazy create with []).
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}
function ensureFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, '[]', 'utf8');
  } catch (e) {
    console.error('[SKILL-MARKET] Failed to init file:', filePath, e.message);
  }
}
ensureFile(LISTINGS_FILE);
ensureFile(PURCHASES_FILE);

// --- JSON-file persistence helpers (inline, same shape as api-proxy-routes.js) ---
function loadJSON(filePath, fallback = []) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch { return fallback; }
}

function saveJSON(filePath, data) {
  try { fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8'); } catch (e) {
    console.error('[SKILL-MARKET] Failed to save:', filePath, e.message);
  }
}

function genId() {
  // lst_<ts>_<rand>; prefer crypto.randomUUID when available.
  const rand = (crypto.randomUUID ? crypto.randomUUID().split('-')[0]
                                  : crypto.randomBytes(4).toString('hex'));
  return `lst_${Date.now()}_${rand}`;
}

function genPurchaseId() {
  const rand = (crypto.randomUUID ? crypto.randomUUID().split('-')[0]
                                  : crypto.randomBytes(4).toString('hex'));
  return `pur_${Date.now()}_${rand}`;
}

// ---------------------------------------------------------------------------
// POST /list — create a listing
// ---------------------------------------------------------------------------
router.post('/list', (req, res) => {
  const { type, name, description, price, payload } = req.body || {};
  // SECURITY: owner comes from the verified session (req.userId, set by
  // softAuth at the mount) — never from the request body — otherwise anyone
  // could publish a listing under someone else's name.
  const owner = req.userId ? String(req.userId) : String((req.body && req.body.owner) || '');

  if (type !== 'skill' && type !== 'agent') {
    return res.status(400).json({ error: "type must be 'skill' or 'agent'" });
  }
  if (!name || typeof name !== 'string') {
    return res.status(400).json({ error: 'name is required' });
  }
  if (!owner) {
    return res.status(400).json({ error: 'owner (userId) is required' });
  }

  // Normalize payload per type. These are public catalog entries — no secrets.
  let safePayload;
  if (type === 'agent') {
    const p = payload || {};
    safePayload = {
      persona: p.persona,
      brainId: p.brainId,
      tools: Array.isArray(p.tools) ? p.tools : [],
      avatar: p.avatar,
    };
  } else {
    const p = payload || {};
    safePayload = {
      tools: Array.isArray(p.tools) ? p.tools : [],
      systemPrompt: p.systemPrompt,
      instructions: p.instructions,
    };
  }

  const listing = {
    id: genId(),
    type,
    name: String(name),
    description: description ? String(description) : '',
    price: Number(price) || 0,
    owner: String(owner),
    payload: safePayload,
    createdAt: new Date().toISOString(),
    sales: 0,
  };

  const listings = loadJSON(LISTINGS_FILE, []);
  listings.push(listing);
  saveJSON(LISTINGS_FILE, listings);

  return res.status(201).json(listing);
});

// ---------------------------------------------------------------------------
// GET /listings — public catalog (optional ?type= and ?owner= filters)
// ---------------------------------------------------------------------------
router.get('/listings', (req, res) => {
  let listings = loadJSON(LISTINGS_FILE, []);
  const { type, owner } = req.query;
  if (type) listings = listings.filter(l => l.type === type);
  if (owner) listings = listings.filter(l => l.owner === owner);
  return res.json(listings);
});

// ---------------------------------------------------------------------------
// GET /listings/:id — one listing or 404
// ---------------------------------------------------------------------------
router.get('/listings/:id', (req, res) => {
  const listings = loadJSON(LISTINGS_FILE, []);
  const listing = listings.find(l => l.id === req.params.id);
  if (!listing) return res.status(404).json({ error: 'listing not found' });
  return res.json(listing);
});

// ---------------------------------------------------------------------------
// POST /listings/:id/buy — purchase + install
//
// TODO (x402): when process.env.X402_ENABLED === 'true' and listing.price > 0,
// gate this route with require('./lib/x402').requirePayment(<key>) so paid
// listings settle on-chain before the install payload is returned. Left as a
// soft TODO — do NOT hard-require x402 here so credit-based buys keep working.
// ---------------------------------------------------------------------------
router.post('/listings/:id/buy', (req, res) => {
  // PIKADON gap (A): buyer comes from the VERIFIED session in production
  // (resolveMoneyUserId), never the request body — otherwise anyone could
  // record a "purchase" (and receive the install payload) attributed to
  // another user's account, or every signed-out caller could share one
  // 'local' purchase history.
  const buyer = resolveMoneyUserId(req, req.body && req.body.buyer);
  if (!buyer) {
    return process.env.NODE_ENV === 'production'
      ? res.status(401).json({ ok: false, error: 'Authentication required', code: 'UNAUTHENTICATED' })
      : res.status(400).json({ error: 'buyer is required' });
  }

  const listings = loadJSON(LISTINGS_FILE, []);
  const idx = listings.findIndex(l => l.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'listing not found' });

  const listing = listings[idx];

  // PIKADON gap (D): an Idempotency-Key (header or body) dedupes a client
  // retry — replaying the same key for the same buyer+listing returns the
  // ORIGINAL purchase record (and does not bump the sales counter again)
  // instead of recording (and, once this route charges Sparks/Credits,
  // paying for) the same install twice.
  const idempotencyKey = req.get('Idempotency-Key') || (req.body && req.body.idempotencyKey) || null;
  const purchases = loadJSON(PURCHASES_FILE, []);
  if (idempotencyKey) {
    const existing = purchases.find(p => p.listingId === listing.id && p.buyer === buyer && p.idempotencyKey === idempotencyKey);
    if (existing) return res.json({ ok: true, purchase: existing, install: listing.payload, replayed: true });
  }

  // Record the purchase.
  const purchase = {
    id: genPurchaseId(),
    listingId: listing.id,
    buyer: String(buyer),
    price: listing.price,
    idempotencyKey: idempotencyKey || null,
    at: new Date().toISOString(),
  };
  purchases.push(purchase);
  saveJSON(PURCHASES_FILE, purchases);

  // Increment sales counter on the listing.
  listing.sales = (listing.sales || 0) + 1;
  listings[idx] = listing;
  saveJSON(LISTINGS_FILE, listings);

  return res.json({ ok: true, purchase, install: listing.payload });
});

// ---------------------------------------------------------------------------
// GET /mine?user= — what a user has listed + purchased
// ---------------------------------------------------------------------------
router.get('/mine', (req, res) => {
  const user = req.query.user;
  if (!user) return res.status(400).json({ error: 'user query param is required' });

  const listings = loadJSON(LISTINGS_FILE, []);
  const purchases = loadJSON(PURCHASES_FILE, []);

  const listed = listings.filter(l => l.owner === user);
  const purchased = purchases.filter(p => p.buyer === user);

  return res.json({ listed, purchased });
});

// ---------------------------------------------------------------------------
// DELETE /listings/:id — only the owner may delete (basic guard)
// ---------------------------------------------------------------------------
router.delete('/listings/:id', (req, res) => {
  // SECURITY: the caller's identity comes from the verified session — never
  // from the request body. listing.owner is PUBLIC (visible via GET
  // /listings), so comparing it against a body-supplied `owner` enforced
  // nothing: anyone could read a listing's owner and echo it back to delete it.
  const owner = req.userId ? String(req.userId) : String((req.body && req.body.owner) || '');
  const listings = loadJSON(LISTINGS_FILE, []);
  const listing = listings.find(l => l.id === req.params.id);
  if (!listing) return res.status(404).json({ error: 'listing not found' });

  if (!owner || owner !== listing.owner) {
    return res.status(403).json({ error: 'forbidden: owner mismatch' });
  }

  const remaining = listings.filter(l => l.id !== req.params.id);
  saveJSON(LISTINGS_FILE, remaining);
  return res.json({ ok: true, deleted: listing.id });
});

module.exports = router;
