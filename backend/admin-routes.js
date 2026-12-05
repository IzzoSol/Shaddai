// admin-routes.js — appointable admin privileges, per world/portal.
//   A world has one OWNER + a list of ADMINS. The owner (or an existing admin) can
//   appoint/revoke admins. Admins may manage agents within that world/portal.
//   Store: backend/data/admins.json  { worlds: { <worldId>: { owner, admins:[] } } }
//   GET  /api/admin/check?world=&user=     → { owner, isOwner, isAdmin, canManage }
//   GET  /api/admin/list?world=            → { owner, admins }
//   POST /api/admin/appoint {world,user,by} → add admin (by must be owner/admin)
//   POST /api/admin/revoke  {world,user,by} → remove admin (by must be owner/admin)
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const json = express.json();
const { softAuth, timingSafeTokenMatch } = require('./auth-guard');

const FILE = path.join(__dirname, 'data', 'admins.json');
// the system owner — set OWNER_ID in env for production; defaults to 'owner'.
const SYSTEM_OWNER = process.env.OWNER_ID || 'owner';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';

const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { return { worlds: {} }; } };
const write = (d) => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(d, null, 2)); } catch (e) {} };

function worldRec(db, world) {
  const w = world || 'shaddai';
  if (!db.worlds[w]) db.worlds[w] = { owner: SYSTEM_OWNER, admins: [] };
  return db.worlds[w];
}

// shared helper — other routes gate destructive actions with this.
function canManage(world, user, headerToken) {
  if (ADMIN_TOKEN && headerToken && headerToken === ADMIN_TOKEN) return true; // master admin token
  const db = read(); const w = worldRec(db, world);
  const u = String(user || '');
  return u !== '' && (u === w.owner || w.admins.includes(u));
}

router.get('/api/admin/check', softAuth, _requireAdminReader, (req, res) => {
  const db = read(); const w = worldRec(db, req.query.world); write(db);
  const user = String(req.query.user || '');
  const isOwner = user !== '' && user === w.owner;
  const isAdmin = user !== '' && w.admins.includes(user);
  res.json({ ok: true, world: req.query.world || 'shaddai', owner: w.owner, isOwner, isAdmin, canManage: isOwner || isAdmin });
});

router.get('/api/admin/list', softAuth, _requireAdminReader, (req, res) => {
  const db = read(); const w = worldRec(db, req.query.world); write(db);
  res.json({ ok: true, world: req.query.world || 'shaddai', owner: w.owner, admins: w.admins });
});

// G1 SEV-5(b) subgroup (i) — transplanted 2026-11-24: check/list are admin read
// surfaces — the owner + full admin list were enumerable by anyone, anon.
// Now: valid master x-admin-token, OR a signed-in session whose identity is
// owner/admin of the queried world. Anon -> 401; signed-in non-admin -> 403.
// whoami answers about the CALLER only, so any verified session may ask it
// (anon -> 401 via _requireSignedIn); the dashboard calls it with auth
// headers, so signed-in flows keep working.
function _requireSignedIn(req, res, next) {
  if (req.isAuthenticated && req.userId && req.userId !== 'local') return next();
  return res.status(401).json({ ok: false, error: 'sign in required' });
}
function _requireAdminReader(req, res, next) {
  const token = req.headers['x-admin-token'] || '';
  if (token && timingSafeTokenMatch(token, ADMIN_TOKEN)) return next();
  if (req.isAuthenticated && req.userId && req.userId !== 'local') {
    if (canManage(req.query.world, req.userId, '')) return next();
    return res.status(403).json({ ok: false, error: 'admin only' });
  }
  return res.status(401).json({ ok: false, error: 'sign in required' });
}
// whoami may also be asked with the master token (no session): accept either.
function _requireSignedInOrMasterToken(req, res, next) {
  const token = req.headers['x-admin-token'] || req.headers['x-shaddai-admin'] || '';
  if (token && timingSafeTokenMatch(token, ADMIN_TOKEN)) return next();
  return _requireSignedIn(req, res, next);
}

// G1 SEV-4 band (S5): appoint/revoke are signed-in-only, and `by` is derived
// from the verified session identity — the body `by` is IGNORED (pre-fix, an
// anon caller could pass by:'owner' and revoke anyone). The master ADMIN_TOKEN
// header path is preserved: a caller presenting the valid master token may act
// without a session (canManage still honours the token). No dashboard/server
// caller exists for either route (census 2026-11-22), so the 401 costs no flow.
function _requireAdminActor(req, res, next) {
  const token = req.headers['x-admin-token'] || '';
  if (token && timingSafeTokenMatch(token, process.env.ADMIN_TOKEN || '')) return next();
  if (req.isAuthenticated && req.userId && req.userId !== 'local') return next();
  return res.status(401).json({ ok: false, error: 'sign in required' });
}

router.post('/api/admin/appoint', json, softAuth, _requireAdminActor, (req, res) => {
  const { world, user } = req.body || {};
  const by = req.userId && req.userId !== 'local' ? req.userId : '';
  if (!user) return res.status(400).json({ ok: false, error: 'user required' });
  if (!canManage(world, by, req.headers['x-admin-token'])) return res.status(403).json({ ok: false, error: 'only the owner or an admin can appoint' });
  const db = read(); const w = worldRec(db, world);
  if (!w.admins.includes(user) && user !== w.owner) w.admins.push(user);
  write(db);
  res.json({ ok: true, world: world || 'shaddai', admins: w.admins });
});

router.post('/api/admin/revoke', json, softAuth, _requireAdminActor, (req, res) => {
  const { world, user } = req.body || {};
  const by = req.userId && req.userId !== 'local' ? req.userId : '';
  if (!user) return res.status(400).json({ ok: false, error: 'user required' });
  if (!canManage(world, by, req.headers['x-admin-token'])) return res.status(403).json({ ok: false, error: 'only the owner or an admin can revoke' });
  const db = read(); const w = worldRec(db, world);
  w.admins = w.admins.filter(a => a !== user);
  write(db);
  res.json({ ok: true, world: world || 'shaddai', admins: w.admins });
});

// ── Email-verified admin (ADMIN_EMAILS allowlist) — the secure per-login admin ──
const { requireAdminUser, isAdminUser } = require('./auth-guard');

// Non-blocking check the CLIENT uses to decide whether to reveal admin UI. The email is
// verified server-side from the Firebase token — a spoofed client just gets isAdmin:false.
// G1 SEV-5(b) (i): anon callers got {ok:true,isAdmin:false} — a 200 that confirmed the
// surface; now signed-in-only (any verified session may ask about itself).
router.get('/api/admin/whoami', softAuth, _requireSignedInOrMasterToken, async (req, res) => {
  try { res.json({ ok: true, isAdmin: await isAdminUser(req) }); }
  catch (e) { res.json({ ok: true, isAdmin: false }); }
});

// ADMIN: wipe offices (frees Founders' Row lots). Body { userId? } — omit to clear all.
// Enforced server-side by requireAdminUser (verified email OR master token).
router.post('/api/admin/clear-offices', json, requireAdminUser, (req, res) => {
  try {
    const removed = require('./office-service').clearOffices((req.body && req.body.userId) || '');
    res.json({ ok: true, removed });
  } catch (e) { res.status(500).json({ ok: false, error: 'clear failed' }); }
});

module.exports = router;
module.exports.canManage = canManage;
module.exports.SYSTEM_OWNER = SYSTEM_OWNER;
