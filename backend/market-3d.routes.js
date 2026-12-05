const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { settle } = require('./lib/paybox-settle'); // module exports an object; the route called it as a function (latent — unreachable while every price was null, now fixed)
const operatives = require('./lib/operatives');
// if EXPERIMENTAL_HACK is false, use economy txn; otherwise spend Sparks (unreleased use).
const EXPERIMENTAL_HACK = false;
const economy = EXPERIMENTAL_HACK ? require('./economy-service').getDefault() : null;

// Paths
const MODELS_DIR = path.join(__dirname, '..', 'public', 'assets', 'forge-models');

// Catalog default price (Sparks) when no operative carries a price for the
// archetype — docs/MASTER-3D-MARKETPLACE.md: "derived from the matching
// operative's monetizePrice, default e.g. 500". Single constant; the founder
// changes the price by changing this number, or by setting monetizePrice on
// the matching operative via /api/operatives.
const DEFAULT_MODEL_PRICE = 500;

// Load the forge-models manifest (id -> { glb, thumb, name }). Empty when
// absent/unreadable, so the market lists nothing instead of 500ing.
function loadManifest() {
  const modelsFile = path.join(MODELS_DIR, 'manifest.json');
  try { return JSON.parse(fs.readFileSync(modelsFile, 'utf8')); }
  catch (e) { return { archetypes: {} }; }
}

// Find operative price for an archetype (use operative codename match, not id).
// The operatives store is the single source of truth (backend/lib/operatives.js
// over backend/data/operatives.json). The old code read repo-root
// data/operatives.json, which never existed, AND expected an array while the
// store is an object map keyed by id — so every model priced null and no
// purchase could ever settle. No matching operative, or no positive
// monetizePrice, falls back to the catalog default so the market is operative.
function getOperativePrice(archCodename) {
  const all = operatives.all();
  const op = all.find(o => (o.codename || '').toLowerCase() === (archCodename || '').toLowerCase());
  if (op && Number.isFinite(op.monetizePrice) && op.monetizePrice > 0) return Math.round(op.monetizePrice);
  return DEFAULT_MODEL_PRICE;
}

// Gate: require signed-in buyer — same predicate as server-production.js
// _requireSignedIn (verified session, never anon 'local'). The old code fell
// back to req.body.user / req.body.buyer when no session existed, so any
// anonymous caller could name ANY user id and spend that user's balance
// (2026-11-21 census: "EFFECTIVELY OPEN (passes `local`)"). This router is
// mounted with softAuth, so a signed-in buyer always arrives as req.userId;
// no body fallback is needed or allowed.
function requireAuth(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local') {
    req.user = req.userId;
    return next();
  }
  return res.status(401).json({ ok: false, error: 'signed-in required' });
}

// GET /api/market/models — list available 3D models with price.
router.get('/models', async (req, res) => {
  const manifest = loadManifest();
  const items = Object.entries(manifest.archetypes || {}).map(([id, m]) => {
    const price = getOperativePrice(m.name);
    return {
      id,
      name: m.name || id,
      price,
      glb: getPathSafe(m.glb),
      thumb: getPathSafe(m.thumb),
    };
  });

  res.json({ ok: true, archetypes: items });
});

// POST /api/market/purchase — buy a 3D model.
router.post('/purchase', requireAuth, async (req, res) => {
  const us = req.user;
  // Accept `modelId` too: GET /models returns each item's `id`, so a client
  // naturally sends { modelId } — previously that 400'd as 'unknown model'
  // (String(undefined) === "undefined" never matched the manifest). Check
  // the raw value first: the old String(...) made the !arch guard dead code.
  const archRaw = req.body.arch || req.body.model || req.body.modelId;
  if (!archRaw) {
    return res.status(400).json({ ok: false, error: 'arch required' });
  }
  const arch = String(archRaw);

  // The arch must be a real catalog model (manifest id, or its display name
  // case-insensitively). With the catalog default price in place, skipping
  // this check would let any caller buy a nonexistent model for 500 Sparks.
  const manifest = loadManifest();
  const entries = Object.entries(manifest.archetypes || {});
  const match = entries.find(([id, m]) => id === arch || String(m.name || '').toLowerCase() === arch.toLowerCase());
  if (!match) {
    return res.status(400).json({ ok: false, error: 'unknown model' });
  }
  const modelId = match[0];
  const modelName = match[1].name || modelId;
  // SECURITY/CORRECTNESS (2026-09-11): this used to charge `Number(req.body.amount)`
  // -- a value the BUYER supplied -- with no check against the model's real listed
  // price (the same price GET /models computes and shows the buyer). That let any
  // caller buy any model for any amount down to $0.01. `tipArchiveId` was captured
  // but never used anywhere in this handler -- there's no tip-credit path here to
  // justify a different charge, per the comment above (removed) noting it as an
  // unimplemented future idea, not a currently-active pricing mode. The price is
  // now always looked up server-side, the one place with the authority to set it.
  const amount = getOperativePrice(modelName);
  if (!(amount > 0)) {
    return res.status(400).json({ ok: false, error: 'no listed price for this model' });
  }

  try {
    // Call paybox-settle: debits buyer's x402 ledger, credits seller's paybox ledger.
    const result = await settle({
      user: us,
      itemId: `3d:${modelId}`,
      sellerAgent: modelId, // seller key is the archetype id
      amountCredits: amount,
      reason: `3d-model:${modelId}`,
      input: { arch: modelId },
    });

    // Return success + txId for receipt.
    return res.json({
      ok: true,
      txId: result.txId,
      charged: result.charged,
      fee: result.fee,
      net: result.net,
      sellerBalance: result.sellerBalance,
      receipt: result.receipt,
      replayed: result.replayed === true,
    });
  } catch (err) {
    return res.status(err.status || 500).json({
      ok: false,
      error: err.code || 'PURCHASE_FAILED',
      message: err.message,
    });
  }
});

// Helper: return the manifest's own site path when it is a safe file under
// /assets/forge-models/ (the public dir the dashboard serves). The old code
// returned '/'+basename, which 404s at the site root — every card thumb and
// GLB link the dashboard rendered from GET /models was broken. Anything
// outside that directory, with a sub-path, or with an unsafe name is ''.
function getPathSafe(u) {
  if (!u || typeof u !== 'string') return '';
  const PREFIX = '/assets/forge-models/';
  if (!u.startsWith(PREFIX)) return '';
  // Manifest GLB URLs carry a cache-busting query (e.g. vanguard-final.glb?v=20261128b).
  // Validate the bare filename and keep the query on the returned URL — validating
  // the raw string rejected every -final GLB (extension check saw "?v=..." last).
  const bare = u.split('?')[0];
  const rest = bare.slice(PREFIX.length);
  if (!rest || rest !== path.basename(bare)) return ''; // no subdirectories
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(glb|png|jpg|jpeg)$/i.test(rest)) return '';
  return u;
}

module.exports = router;