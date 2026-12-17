// museum-routes.js — TURTLE's place: The Museum (gallery of digital art, music & other).
//   GET  /api/museum/list?type=art|music|other   — browse the gallery (open to all).
//   POST /api/museum/item  {title,type,url,desc} — add a gallery item (signed-in; creator is the session).
//   POST /api/museum/mint  {id}                  — mint your own item as an NFT (server-side Pro/Alpha tier).
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const json = express.json();
const {
  resolveMuseumCreator,
  resolveMuseumMintActor,
  resolveMuseumMintOwner,
} = require('./lib/museum-binding');

// Mint tier is read from the server-side entitlement record only,
// exactly like forge/forge-routes.js. A billing failure reads free.
let entitlements = null; try { entitlements = require('./lib/entitlements'); } catch (e) { console.warn('[museum] entitlements unavailable:', e && e.message); }
function entitlementFor(userId) {
  try {
    if (entitlements && typeof entitlements.entitlementsFor === 'function') return entitlements.entitlementsFor(userId);
  } catch (e) { /* billing unavailable -> free, never invented Pro */ }
  return { tier: 'free', founder: false };
}

const MUS = path.join(__dirname, 'data', 'museum.json');
const readLib = () => { try { return JSON.parse(fs.readFileSync(MUS, 'utf8')); } catch (e) { return { items: [] }; } };
const writeLib = (d) => { try { fs.writeFileSync(MUS, JSON.stringify(d, null, 2)); } catch (e) {} };

const TYPES = ['art', 'music', 'other'];

router.get('/api/museum/list', (req, res) => {
  const type = String(req.query.type || '').toLowerCase();
  const db = readLib();
  let items = db.items.slice();
  if (TYPES.includes(type)) items = items.filter(it => it.type === type);
  items = items.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 200);
  res.json({ ok: true, count: items.length, items });
});

router.post('/api/museum/item', json, (req, res) => {
  const actor = resolveMuseumCreator(req, req.body && req.body.creator);
  if (!actor.ok) return res.status(actor.status).json({ error: actor.message });
  const { title, type, url, desc } = req.body || {};
  const t = String(type || '').toLowerCase();
  if (!TYPES.includes(t)) return res.status(400).json({ error: 'type must be art, music, or other' });
  if (!url) return res.status(400).json({ error: 'url required (image / audio / file URL or data ref)' });
  const db = readLib();
  const item = {
    id: Date.now().toString(36),
    title: String(title || '(untitled)').slice(0, 200),
    type: t,
    url: String(url).slice(0, 4000),
    creator: actor.userId,
    desc: String(desc || '').slice(0, 2000),
    minted: false,
    at: Date.now(),
  };
  db.items.unshift(item); db.items = db.items.slice(0, 1000); writeLib(db);
  res.json({ ok: true, item, total: db.items.length });
});

router.post('/api/museum/mint', json, (req, res) => {
  const actor = resolveMuseumMintActor(req, entitlementFor);
  if (!actor.ok) {
    const body = { error: actor.message };
    if (actor.gated) body.gated = true;
    return res.status(actor.status).json(body);
  }
  const { id } = req.body || {};
  if (!id) return res.status(400).json({ error: 'id required' });
  const db = readLib();
  const item = db.items.find(it => it.id === id);
  const owner = resolveMuseumMintOwner(actor, item);
  if (!owner.ok) return res.status(owner.status).json({ error: owner.message });
  item.minted = true;
  item.mintedAt = Date.now();
  item.tier = actor.tier;
  writeLib(db);
  res.json({ ok: true, item });
});

module.exports = router;
