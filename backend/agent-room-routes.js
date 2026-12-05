// backend/agent-room-routes.js — canonical Agent-Room API (one agent, many surfaces).
//   GET   /api/agent-rooms?owner=   — owner's agents as canonical {agent,room,worldPresence}
//   GET   /api/agent-rooms/:id      — one canonical agent room
//   PATCH /api/agent-rooms/:id      — update room config (owner only)
// Public reads honor room visibility (private rooms/offices are owner-only;
// public showrooms stay open for the town square); writes are owner-guarded.
'use strict';
const express = require('express');
const router = express.Router();
const json = express.json();
const svc = require('./agent-room-service');
const office = require('./office-service');
const { softAuth } = require('./auth-guard');
const { resolveOfficeRoomActor, resolveRoomEditActor, resolveWorldSaveActor } = require('./lib/office-room-owner-binding');
const { canViewRoom, filterVisibleRooms, canViewOffice, visibleOfficeSummary, listOwnerFor } = require('./lib/room-visibility-binding');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createFailedAttemptLimiter, createWindowLimiter, ipKey } = require('./lib/player-code-guard');
// A Player Code is a credential: cap failed redeem/link attempts per IP
// (10 per 10 min) and code issuance per IP (10 per hour). Success clears
// the failure window. See lib/player-code-guard.js.
const redeemLimiter = createFailedAttemptLimiter({ max: 10, windowMs: 10 * 60 * 1000 });
const issueLimiter = createWindowLimiter({ max: 10, windowMs: 60 * 60 * 1000 });
function tooMany(res, gate) {
  return res.status(429).json({ ok: false, error: 'too many attempts — try again later', retryAfterMs: gate.retryAfterMs });
}

// The verified viewer for visibility decisions: the session identity
// only, never the 'local' sentinel, a guest, or a caller-named owner.
function viewerIdFor(req) {
  const actor = resolveOfficeRoomActor(req);
  return actor.ok ? actor.userId : null;
}

router.get('/api/agent-rooms', softAuth, (req, res) => {
  const viewerId = viewerIdFor(req);
  const owner = listOwnerFor(req.query.owner, viewerId);
  const rooms = owner ? filterVisibleRooms(svc.listForOwner(owner), viewerId) : [];
  res.json({ ok: true, region: 'shaddai-city', district: 'capital-square', rooms });
});

router.get('/api/agent-rooms/:id', softAuth, (req, res) => {
  const r = svc.enrich(svc.findOperative(req.params.id));
  const viewerId = viewerIdFor(req);
  // Private rooms answer the same 404 as missing ones — no existence oracle.
  if (!r || !canViewRoom(r, viewerId)) return res.status(404).json({ error: 'agent not found' });
  res.json({ ok: true, ...r });
});

router.patch('/api/agent-rooms/:id', softAuth, json, (req, res) => {
  const op = svc.findOperative(req.params.id);
  if (!op) return res.status(404).json({ error: 'agent not found' });
  // Verified session owner only: softAuth's 'local' sentinel and guest
  // identities never edit a room, and ownerless/sentinel-owned legacy
  // records fail closed (see lib/office-room-owner-binding.js).
  const actor = resolveRoomEditActor(req, op);
  if (!actor.ok) return res.status(actor.status).json(actor.status === 401 ? { error: 'sign in to edit your room', needSignIn: true } : { error: actor.message });
  res.json({ ok: true, ...svc.updateRoom(req.params.id, req.body || {}) });
});

// ── OFFICE ownership (World → OFFICE → Rooms). One office per user, sign-in-gated. ──
// Your office (the caller's) + the rooms it owns. Guests get a sign-in prompt.
router.get('/api/office', softAuth, (req, res) => {
  const actor = resolveOfficeRoomActor(req);
  if (!actor.ok) return res.json({ ok: true, office: null, needSignIn: true });
  const o = office.officeWithRooms(actor.userId);
  res.json({ ok: true, office: o ? o.office : null, rooms: o ? o.rooms : [], summary: o ? o.summary : null, canClaim: !o });
});

// Preset office looks + visibility options for the office customizer.
// (declared BEFORE /api/office/:userId so 'presets'/'lots' aren't read as a userId)
router.get('/api/office/presets', (req, res) => {
  res.json({ ok: true, presets: office.PRESETS, visibilities: office.VISIBILITIES });
});

// Founders' Row lot map (open vs taken) for the lot picker.
router.get('/api/office/lots', softAuth, (req, res) => {
  const actor = resolveOfficeRoomActor(req);
  res.json({ ok: true, total: office.TOTAL_LOTS, lots: office.lotMap(actor.ok ? actor.userId : null) });
});

// Update your office look/identity (name · preset · visibility).
router.patch('/api/office', softAuth, json, (req, res) => {
  const actor = resolveOfficeRoomActor(req);
  if (!actor.ok) return res.status(401).json({ error: 'sign in first', needSignIn: true });
  const o = office.updateOffice(actor.userId, req.body || {});
  if (!o) return res.status(404).json({ error: 'no office — claim one first' });
  res.json({ ok: true, office: o });
});

// Set up at / switch to a different Founders' Row lot (rejects taken lots).
router.post('/api/office/switch-lot', softAuth, json, (req, res) => {
  const actor = resolveOfficeRoomActor(req);
  if (!actor.ok) return res.status(401).json({ error: 'sign in first', needSignIn: true });
  const r = office.switchLot(actor.userId, req.body && req.body.slot);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ ok: true, office: r.office });
});

// A specific user's office (public exterior + rooms honoring visibility).
// A private office answers the same 404 as a missing one; a public
// office exposes only its public rooms, with counts over those rooms.
router.get('/api/office/:userId', softAuth, (req, res) => {
  const o = office.officeWithRooms(req.params.userId);
  const viewerId = viewerIdFor(req);
  if (!o || !canViewOffice(o.office, viewerId)) return res.status(404).json({ error: 'no office' });
  const rooms = filterVisibleRooms(o.rooms, viewerId);
  res.json({ ok: true, office: o.office, rooms, summary: visibleOfficeSummary(rooms) });
});

// Claim your one office — SIGN-IN REQUIRED (signed-in is enough for now; verify later).
router.post('/api/office/claim', softAuth, json, (req, res) => {
  const actor = resolveOfficeRoomActor(req);
  if (!actor.ok) return res.status(401).json({ error: 'sign in to claim your office', needSignIn: true });
  // slot: the specific Founders' Row lot clicked in the world (game.html's FLOT(i)
  // index) — honored if open, otherwise office-service falls back to auto-assign.
  const o = office.claimOffice(actor.userId, { name: (req.body && req.body.name), slot: (req.body && req.body.slot), verified: true });
  res.json({ ok: true, office: o, claimed: true });
});

// All offices as city map markers (exteriors) — for placing office buildings in the world.
// Private offices appear only for their owner; everyone else sees public ones.
router.get('/api/city/offices', softAuth, (req, res) => {
  const viewerId = viewerIdFor(req);
  res.json({ ok: true, region: 'shaddai-city', offices: office.cityOffices().filter(o => canViewOffice(o, viewerId)) });
});

// ── IDENTITY: Player Code (your save) · fixed beta code (tester entry) · email ──
// A Player Code IS your identity — character, office, gallery, level all key to it
// (it becomes shd_userid). Fixed beta codes just grant entry. Email sign-in (Firebase)
// links to the same id, unified across the whole dashboard.
const PLAYERS = path.join(__dirname, 'data', 'player-codes.json');
function readPlayers() { try { return JSON.parse(fs.readFileSync(PLAYERS, 'utf8')); } catch (e) { return { codes: {} }; } }
function writePlayers(d) { try { fs.writeFileSync(PLAYERS, JSON.stringify(d, null, 2)); } catch (e) {} }
function betaCodes() {
  let codes = [];
  try { codes = (JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'world-beta-codes.json'), 'utf8')).codes || []); } catch (e) {}
  const env = String(process.env.WORLD_BETA_CODES || '').split(',');
  const all = codes.concat(env).map(c => String(c).trim().toUpperCase()).filter(Boolean);
  if (!all.length) all.push('SHADDAI-BETA');
  return all;
}
// Ambiguous letters/numbers dropped so codes are easy to read back.
function genCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  // A Player Code is an identity, so it must be unguessable: CSPRNG, not Math.random.
  const p = n => { let s = ''; for (let i = 0; i < n; i++) s += A[require('crypto').randomInt(A.length)]; return s; };
  return 'SHD-' + p(4) + '-' + p(4);
}

// Issue a new Player Code (your save + identity). No account needed.
router.post('/api/player/new', json, (req, res) => {
  const gate = issueLimiter.check(ipKey(req));
  if (!gate.ok) return tooMany(res, gate);
  issueLimiter.record(ipKey(req));
  const db = readPlayers(); let code;
  do { code = genCode(); } while (db.codes[code]);
  db.codes[code] = { createdAt: Date.now(), email: null };
  writePlayers(db);
  res.json({ ok: true, code: code, userId: code });
});

// Link an email to a Player Code (the optional "secure it / sign in anywhere" upgrade).
router.post('/api/player/link-email', json, (req, res) => {
  const code = String((req.body && req.body.code) || '').trim().toUpperCase();
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (!code || !email) return res.status(400).json({ ok: false, error: 'code and email required' });
  // Unknown-code answers are an existence oracle: count them as failed
  // credential attempts against the same per-IP window as redeem.
  const gate = redeemLimiter.check(ipKey(req));
  if (!gate.ok) return tooMany(res, gate);
  const db = readPlayers();
  if (!db.codes[code]) { redeemLimiter.recordFail(ipKey(req)); return res.status(404).json({ ok: false, error: 'unknown code' }); }
  db.codes[code].email = email; writePlayers(db);
  res.json({ ok: true });
});

// Enter with a code — a personal Player Code (restores identity) OR a fixed beta code.
router.post('/api/world/redeem', json, (req, res) => {
  const code = String((req.body && req.body.code) || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ ok: false, error: 'code required' });
  const gate = redeemLimiter.check(ipKey(req));
  if (!gate.ok) return tooMany(res, gate);
  const db = readPlayers();
  if (db.codes[code]) { redeemLimiter.recordSuccess(ipKey(req)); return res.json({ ok: true, pass: code, userId: code }); }  // player code → identity
  if (betaCodes().includes(code)) { redeemLimiter.recordSuccess(ipKey(req)); return res.json({ ok: true, pass: code }); }     // tester entry (no identity)
  redeemLimiter.recordFail(ipKey(req));
  return res.status(403).json({ ok: false, error: 'invalid code' });
});

// ── WORLD SAVE SYNC (cross-device) — the game session rides the account. ─────
//   GET /api/world/saves  → pull your save ({save:{}}) for this uid.
//   PUT /api/world/saves  → push your save (body {save:{...}}), atomic write.
// Identity comes from softAuth (verified session → req.userId), never a raw
// header. Guest/local dev traffic gets 401 so a guest's local progress can
// never overwrite an account's cloud save. PIKADON: uid is sanitized to
// [A-Za-z0-9_@.-] with a length cap, so the file path can never escape
// data/world-saves/ via traversal (dots alone cannot climb a directory).
const WORLD_SAVES_DIR = path.join(__dirname, 'data', 'world-saves');
// Verified session only (see lib/office-room-owner-binding.js): the
// 'local' sentinel and guest identities never read or overwrite a
// per-account cloud save.
function saveUid(req) {
  const actor = resolveWorldSaveActor(req);
  return actor.ok ? actor.uid : null;
}
const worldSaveJson = express.json({ limit: '2mb' });

router.get('/api/world/saves', softAuth, (req, res) => {
  const uid = saveUid(req);
  if (!uid) return res.status(401).json({ ok: false, error: 'sign in to sync saves', needSignIn: true });
  try {
    const f = path.join(WORLD_SAVES_DIR, uid + '.json');
    const raw = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '';
    const data = raw ? JSON.parse(raw) : {};
    res.json({ ok: true, uid, at: data.at || 0, save: data.save || {} });
  } catch (e) {
    // corrupt/missing store → start clean; never hard-fail the world for a save
    res.json({ ok: true, uid, at: 0, save: {} });
  }
});

router.put('/api/world/saves', softAuth, worldSaveJson, (req, res) => {
  const uid = saveUid(req);
  if (!uid) return res.status(401).json({ ok: false, error: 'sign in to sync saves', needSignIn: true });
  const save = (req.body && typeof req.body.save === 'object' && req.body.save) ? req.body.save : null;
  if (!save) return res.status(400).json({ ok: false, error: 'save object required' });
  try {
    fs.mkdirSync(WORLD_SAVES_DIR, { recursive: true });
    const f = path.join(WORLD_SAVES_DIR, uid + '.json');
    const tmp = f + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify({ uid, at: Date.now(), save }), 'utf8');
    fs.renameSync(tmp, f);                      // atomic: a crash can't truncate the real save
    res.json({ ok: true, at: Date.now() });
  } catch (e) {
    console.error('[world-saves] write failed:', e && e.message);
    res.status(500).json({ ok: false, error: 'could not write save' });
  }
});

module.exports = router;
