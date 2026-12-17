'use strict';
/**
 * PIKADON audit gate route-binding prep (SIM/local, 2026-11-27).
 * NOT mounted in server-production.js or any live router. This prepares
 * verified-session owner binding, an async durable-receipt-store shape,
 * an upload-audit hook, and Library/Gallery/Bazaar gate wiring points.
 * Only an intact PASS receipt opens a surface; FAIL 403; UNKNOWN/missing/
 * tampered/store-down 503; unverified 401; foreign/asset mismatch 403;
 * edited content (stamped-hash mismatch) 403 STALE_AUDIT until re-audit.
 * Caller-named owner fields (body.owner/user/seller/addedBy) are never trusted.
 */
const { auditUpload, gateDecision, receiptIntact, contentHashOf, SURFACES } = require('./pikadon-audit-gate');
const MOUNT_STATUS = 'SIM_NOT_MOUNTED';
const ROUTE_BINDINGS = [
  { id: 'upload.audit', method: 'POST', path: '/api/pikadon/audit-upload', sourceFile: 'lib/pikadon-audit-gate-route-binding.js', surface: null, gatePoint: 'audit hook: run auditUpload, persist receipt, stamp req.pikadonReceiptId before create/list mutation', ownerSource: 'verified session only (req.userId + req.tokenVerified/req.isAuthenticated)', receiptSource: 'new receipt returned by auditUpload', contentHashSource: 'contentHashOf(canonical upload content)', mountAfter: 'softAuth', mountBefore: 'Library/Gallery/Bazaar create or list mutation', status: MOUNT_STATUS },
  { id: 'library.note.create', method: 'POST', path: '/api/library/note', sourceFile: 'district-routes.js', surface: 'library', gatePoint: 'before writeLib(note) in POST /api/library/note', ownerSource: 'verified session only; replace body.owner', receiptSource: 'body.pikadonReceiptId or latest receipt for owner+assetId', contentHashSource: 'contentHashOf(stable {title, body})', mountAfter: 'softAuth (district-routes already mounted with softAuth)', mountBefore: 'note persistence', status: MOUNT_STATUS },
  { id: 'library.book.create', method: 'POST', path: '/api/library/books', sourceFile: 'district-routes.js', surface: 'library', gatePoint: 'before writeLib(book), after existing ORACLE tier check', ownerSource: 'verified session only; replace body.addedBy', receiptSource: 'body.pikadonReceiptId or latest receipt for owner+assetId', contentHashSource: 'contentHashOf(stable {title, author, section, body, url, cover})', mountAfter: 'softAuth (district-routes already mounted with softAuth)', mountBefore: 'book persistence', status: MOUNT_STATUS },
  { id: 'gallery.save', method: 'POST', path: '/api/gallery/save', sourceFile: 'gallery-routes.js', surface: 'library', gatePoint: 'before writeGal(item); stamp item.pikadonReceiptId + item.pikadonContentHash', ownerSource: 'verified session only; replace body.user', receiptSource: 'body.pikadonReceiptId or latest receipt for owner+assetId', contentHashSource: 'contentHashOf(stable {agent, type, title, url, meta})', mountAfter: 'softAuth must be added for gallery-routes at integration time', mountBefore: 'gallery item persistence', status: MOUNT_STATUS },
  { id: 'gallery.list', method: 'POST', path: '/api/gallery/:id/list', sourceFile: 'gallery-routes.js', surface: 'bazaar', gatePoint: 'after loading gallery item, before item.listed = true', ownerSource: 'verified session only; must equal stored item owner', receiptSource: 'stored item.pikadonReceiptId', contentHashSource: 'contentHashOf(stable stored {agent, type, title, url, meta})', mountAfter: 'softAuth must be added for gallery-routes at integration time', mountBefore: 'listed/price mutation', requiresAsset: true, status: MOUNT_STATUS },
  { id: 'gallery.mint', method: 'POST', path: '/api/gallery/:id/mint', sourceFile: 'gallery-routes.js', surface: 'bazaar', gatePoint: 'after loading gallery item, before item.minted = true', ownerSource: 'verified session only; must equal stored item owner', receiptSource: 'stored item.pikadonReceiptId', contentHashSource: 'contentHashOf(stable stored {agent, type, title, url, meta})', mountAfter: 'softAuth must be added for gallery-routes at integration time', mountBefore: 'minted mutation', requiresAsset: true, status: MOUNT_STATUS },
  { id: 'bazaar.listItem', method: 'POST', path: '/api/bazaar/list-item', sourceFile: 'bazaar-routes.js', surface: 'bazaar', gatePoint: 'before db.listings.unshift(item); stamp listing.pikadonReceiptId + listing.pikadonContentHash', ownerSource: 'verified session only; replace body.seller', receiptSource: 'body.pikadonReceiptId or latest receipt for owner+assetId', contentHashSource: 'contentHashOf(stable {name, kind, desc, image})', mountAfter: 'softAuth must be added for bazaar-routes at integration time', mountBefore: 'listing persistence', status: MOUNT_STATUS },
];
const DURABLE_RECEIPT_STORE_SHAPE = {
  status: MOUNT_STATUS,
  collection: 'pikadon_audit_receipts',
  primaryKey: 'receiptId',
  requiredFields: ['receiptId', 'ownerId', 'assetId', 'kind', 'tier', 'contentHash', 'verdict', 'reasons', 'issuedAt', 'digest'],
  indexes: ['receiptId (primary)', '(ownerId, assetId, issuedAt desc) for latest receipt lookup', '(ownerId, issuedAt desc) for owner audit history'],
  methods: ['put(receipt) -> Promise<boolean>', 'getForOwner(receiptId, ownerId) -> Promise<receipt|null>', 'getForGate(receiptId) -> Promise<receipt|null> (server-side gate lookup only; never return receipt contents to clients)', 'getLatestForAsset(ownerId, assetId) -> Promise<receipt|null>', 'size() -> Promise<number>'],
  invariants: ['put rejects any receipt where receiptIntact(receipt) is false', 'reads return clones and drop tampered rows', 'load/save failure fails closed: put=false, reads=null', 'foreign-owner public reads return null; gate lookup may distinguish foreign owner only through gateDecision status', 'FAIL and UNKNOWN receipts are stored as evidence, but only PASS opens a gate'],
};
const MOUNT_PLAN = {
  status: MOUNT_STATUS,
  label: 'SIM/local prep only — not mounted in live routes',
  prerequisites: [
    'Add softAuth before gallery-routes and bazaar-routes mounts (district-routes already mounts with softAuth).',
    'Replace caller-named owner fields (owner/user/seller/addedBy) with sessionOwnerId(req) at each wiring point.',
    'Back createAsyncReceiptStore with durable storage (Postgres/Firestore/atomic JSON) behind the same put/getForOwner/getForGate/getLatestForAsset shape.',
    'Stamp pikadonReceiptId and pikadonContentHash on Library/Gallery/Bazaar assets at creation; re-audit on any content edit.',
    'Before live mount, add URL-field scanUrl coverage for url/image fields or extend auditUpload to composite text+URL content; this prep hashes the canonical payload but does not claim SSRF coverage for embedded URLs.',
  ],
  steps: [
    'Mount auditUploadHook after softAuth for upload/create flows; it audits canonical content and persists the receipt before mutation.',
    'Mount createGateMiddleware({bindingId}) at each ROUTE_BINDINGS gatePoint, before persistence or listed/minted mutation.',
    'For gallery.list/gallery.mint, load the stored item first and pass loadAsset so the gate checks the stored receipt and stored content hash.',
    'Keep buy/purchase settlement ungated by seller receipts; the gate controls asset entry/listing, not a buyer paying for an already-listed asset.',
  ],
  rollback: 'Remove the middleware/hook mounts and softAuth additions; receipts remain inert evidence rows and no asset mutation depends on them until mounted.',
};
function isUsableOwner(ownerId) { const id = ownerId == null ? '' : String(ownerId).trim(); return !!id && id !== 'local' && id !== 'anon' && id !== 'guest' && !id.startsWith('guest:') && !id.startsWith('guest-'); }
function sessionOwnerId(req) { const rawId = req && req.userId ? String(req.userId).trim() : ''; const verified = !!(req && (req.tokenVerified || req.isAuthenticated)); return verified && isUsableOwner(rawId) ? rawId : ''; }
function stableStringify(value) { if (value === null || typeof value !== 'object') return JSON.stringify(value == null ? null : value); if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'; return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}'; }
function bindingById(bindingId) { return ROUTE_BINDINGS.find((b) => b.id === bindingId) || null; }
function canonicalContentForBinding(bindingId, payload = {}, asset = null) {
  const src = asset && (bindingId === 'gallery.list' || bindingId === 'gallery.mint') ? asset : (payload || {});
  switch (bindingId) {
    case 'upload.audit': return String(src.content == null ? '' : src.content);
    case 'library.note.create': return stableStringify({ title: src.title || '', body: src.body || '' });
    case 'library.book.create': return stableStringify({ title: src.title || '', author: src.author || '', section: String(src.section || 'general').toLowerCase() === 'esoteric' ? 'esoteric' : 'general', body: src.body || '', url: src.url || null, cover: src.cover || null });
    case 'gallery.save': case 'gallery.list': case 'gallery.mint': return stableStringify({ agent: String(src.agent || 'OPERATOR').toUpperCase(), type: String(src.type || 'image').toLowerCase(), title: src.title || '', url: src.url || '', meta: src.meta && typeof src.meta === 'object' ? src.meta : {} });
    case 'bazaar.listItem': return stableStringify({ name: src.name || '', kind: String(src.kind || 'item'), desc: src.desc || '', image: src.image || null });
    default: return stableStringify(src || {});
  }
}
function contentHashForBinding(bindingId, payload = {}, asset = null) { return contentHashOf(canonicalContentForBinding(bindingId, payload, asset)); }
function cloneReceipt(receipt) { return receipt ? JSON.parse(JSON.stringify(receipt)) : null; }
function createAsyncReceiptStore({ load, save } = {}) {
  let cache = null; let loadFailed = false;
  async function ensure() { if (cache) return cache; if (loadFailed) return null; try { const rows = typeof load === 'function' ? await load() : []; cache = (Array.isArray(rows) ? rows : []).filter(receiptIntact).map(cloneReceipt); return cache; } catch (_) { loadFailed = true; return null; } }
  async function put(receipt) { if (!receiptIntact(receipt)) return false; const rows = await ensure(); if (!rows) return false; const next = rows.filter((r) => r.receiptId !== receipt.receiptId); next.push(cloneReceipt(receipt)); try { if (typeof save === 'function') await save(next.map(cloneReceipt)); } catch (_) { return false; } cache = next; return true; }
  async function getForGate(receiptId) { const rows = await ensure(); if (!rows) return null; const receipt = rows.find((r) => r.receiptId === String(receiptId || '')); return receipt ? cloneReceipt(receipt) : null; }
  async function getForOwner(receiptId, ownerId) { const receipt = await getForGate(receiptId); return receipt && receipt.ownerId === String(ownerId || '').trim() ? receipt : null; }
  async function getLatestForAsset(ownerId, assetId) { const rows = await ensure(); if (!rows) return null; const owner = String(ownerId || '').trim(); const asset = String(assetId || '').trim(); const matches = rows.filter((r) => r.ownerId === owner && r.assetId === asset).sort((a, b) => String(b.issuedAt).localeCompare(String(a.issuedAt))); return matches[0] ? cloneReceipt(matches[0]) : null; }
  async function size() { const rows = await ensure(); return rows ? rows.length : 0; }
  return { put, getForOwner, getForGate, getLatestForAsset, size };
}
function assertDurableReceiptStoreShape(store) { const required = ['put', 'getForOwner', 'getForGate', 'getLatestForAsset', 'size']; const missing = required.filter((name) => !store || typeof store[name] !== 'function'); return { ok: missing.length === 0, missing, shape: DURABLE_RECEIPT_STORE_SHAPE }; }
function sendGateError(res, status, message, verdict, binding, details = {}) { return res.status(status).json({ ok: false, error: message, pikadon: { verdict: verdict || 'UNKNOWN', surface: binding ? binding.surface : null, bindingId: binding ? binding.id : null, status: MOUNT_STATUS, code: details.code || null, reason: details.reason || details.code || null, requiresReaudit: !!details.requiresReaudit } }); }
function receiptSummary(receipt) { return receipt ? { receiptId: receipt.receiptId, assetId: receipt.assetId, kind: receipt.kind, tier: receipt.tier, contentHash: receipt.contentHash, verdict: receipt.verdict, reasons: receipt.reasons, issuedAt: receipt.issuedAt } : null; }
function auditUploadHook({ store, audit = auditUpload, now, tierForRequest } = {}) {
  return async (req, res, next) => {
    const binding = bindingById('upload.audit'); const ownerId = sessionOwnerId(req);
    if (!ownerId) return sendGateError(res, 401, 'sign in to audit an upload', 'UNKNOWN', binding);
    if (!assertDurableReceiptStoreShape(store).ok) return sendGateError(res, 503, 'PIKADON receipt store unavailable', 'UNKNOWN', binding);
    const body = (req && req.body) || {}; const upload = (req && req.pikadonUpload) || {};
    const bindingId = upload.bindingId || body.bindingId || (req && req.pikadonBindingId) || 'upload.audit';
    const assetId = upload.assetId || body.assetId || body.id || (req && req.params && req.params.id) || '';
    let content; try { content = Object.prototype.hasOwnProperty.call(upload, 'content') ? upload.content : Object.prototype.hasOwnProperty.call(body, 'content') ? body.content : canonicalContentForBinding(bindingId, body, (req && req.pikadonAsset) || null); } catch (_) { return sendGateError(res, 503, 'PIKADON audit inconclusive', 'UNKNOWN', binding); }
    let tier = upload.tier || body.tier; try { if (typeof tierForRequest === 'function') tier = tierForRequest(req); } catch (_) { tier = 'free'; }
    let receipt; try { receipt = audit({ ownerId, assetId, kind: upload.kind || body.kind || 'text', content, tier, now }); } catch (_) { return sendGateError(res, 503, 'PIKADON audit inconclusive', 'UNKNOWN', binding); }
    let stored = false; try { stored = await store.put(receipt); } catch (_) { stored = false; }
    if (!stored) return sendGateError(res, 503, 'PIKADON receipt store unavailable', 'UNKNOWN', binding);
    req.pikadonReceipt = receipt; req.pikadonReceiptId = receipt.receiptId; req.pikadonContentHash = receipt.contentHash; req.pikadonVerdict = receipt.verdict;
    if (receipt.verdict === 'PASS') { if (typeof next === 'function') return next(); return res.status(200).json({ ok: true, pikadon: receiptSummary(receipt), status: MOUNT_STATUS }); }
    if (receipt.verdict === 'FAIL') return res.status(403).json({ ok: false, error: 'PIKADON audit failed', pikadon: receiptSummary(receipt), status: MOUNT_STATUS });
    return res.status(503).json({ ok: false, error: 'PIKADON audit inconclusive', pikadon: receiptSummary(receipt), status: MOUNT_STATUS });
  };
}
function receiptIdForRequest(req, asset) { const body = (req && req.body) || {}; return String(body.pikadonReceiptId || body.receiptId || (req && req.pikadonReceiptId) || (asset && (asset.pikadonReceiptId || asset.receiptId)) || '').trim(); }
function assetIdForRequest(req, asset) { const body = (req && req.body) || {}; return String(body.assetId || body.id || (req && req.params && req.params.id) || (asset && asset.id) || '').trim(); }
function createGateMiddleware({ bindingId, store, loadAsset, contentForRequest } = {}) {
  return async (req, res, next) => {
    const binding = bindingById(bindingId);
    if (!binding || !SURFACES.includes(binding.surface)) return sendGateError(res, 503, 'unknown gate surface', 'UNKNOWN', binding);
    const requesterId = sessionOwnerId(req); if (!requesterId) return sendGateError(res, 401, 'sign in to use an audited asset', 'UNKNOWN', binding);
    if (!assertDurableReceiptStoreShape(store).ok) return sendGateError(res, 503, 'PIKADON receipt store unavailable', 'UNKNOWN', binding);
    let asset = null; try { if (typeof loadAsset === 'function') asset = await loadAsset(req); } catch (_) { return sendGateError(res, 503, 'PIKADON audit inconclusive', 'UNKNOWN', binding); }
    if (binding.requiresAsset && !asset) return res.status(404).json({ ok: false, error: 'item not found', pikadon: { verdict: 'UNKNOWN', surface: binding.surface, bindingId: binding.id, status: MOUNT_STATUS } });
    let contentHash = ''; try { const content = typeof contentForRequest === 'function' ? contentForRequest(req, asset) : canonicalContentForBinding(binding.id, (req && req.body) || {}, asset); contentHash = contentHashOf(content); } catch (_) { return sendGateError(res, 503, 'PIKADON audit inconclusive', 'UNKNOWN', binding); }
    const assetId = assetIdForRequest(req, asset); const receiptId = receiptIdForRequest(req, asset); let receipt = null;
    try { receipt = receiptId ? await store.getForGate(receiptId) : await store.getLatestForAsset(requesterId, assetId); } catch (_) { receipt = null; }
    if (receipt && assetId && receipt.assetId !== assetId) return sendGateError(res, 403, 'audit receipt belongs to another asset', 'UNKNOWN', binding, { code: 'ASSET_MISMATCH' });
    const decision = gateDecision(receipt, { requesterId, contentHash, surface: binding.surface });
    if (!decision.ok) return sendGateError(res, decision.status, decision.message, decision.verdict, binding, decision);
    req.pikadonReceiptId = decision.receiptId; req.pikadonVerdict = 'PASS'; req.pikadonBindingId = binding.id; req.pikadonContentHash = contentHash; if (asset) req.pikadonAsset = asset; return next();
  };
}
module.exports = { MOUNT_STATUS, ROUTE_BINDINGS, WIRING_POINTS: ROUTE_BINDINGS, DURABLE_RECEIPT_STORE_SHAPE, MOUNT_PLAN, sessionOwnerId, stableStringify, bindingById, canonicalContentForBinding, contentHashForBinding, createAsyncReceiptStore, assertDurableReceiptStoreShape, auditUploadHook, createGateMiddleware };
