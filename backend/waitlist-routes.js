'use strict';
// waitlist-routes.js — mounted at /api/waitlist (2026-12-15).
// Public: join (rate-limited, deduped, position from stored order, NO public
// count/list), invite verify/redeem, access check. Admin (Izzo only, via
// requireAdminUser — verified ADMIN_EMAILS or master token, fail-closed in
// production): open a wave, list entries. Notification send stays PROPOSAL:
// wave-open queues drafts + returns invite links once to the admin.
const express = require('express');
const router = express.Router();
const waitlist = require('./waitlist');
const inviteGate = require('./invite-gate');
const { rateLimit, requireAdminUser, softAuth } = require('./auth-guard');

const json = express.json({ limit: '4kb' });
const joinLimit = rateLimit({
  windowMs: 60000, max: 10,
  keyFn: (req) => String((req.body && req.body.email) || req.ip || 'anon').toLowerCase(),
});

router.post('/join', json, joinLimit, (req, res) => {
  const r = waitlist.join(req.body || {});
  if (!r.ok) return res.status(400).json(r);
  // Lane 5: identical response whether the email is new or already listed —
  // no position/status/wave oracle for enumerating someone else's place.
  return res.json({
    ok: true,
    message: 'You are on the waitlist. Waves open in order; we will email your invite when yours opens.',
  });
});

router.get('/invite/verify', (req, res) => {
  const r = waitlist.verifyInvite(String(req.query.token || ''));
  return res.status(r.ok ? 200 : 403).json(r);
});

// Bound single-redeem: link + invited email (typed, or the signed-in
// account's verified email). Cookie carries the post-redeem ACCESS token,
// never the invite token; only hashes are stored server-side.
router.post('/invite/redeem', json, softAuth, (req, res) => {
  const token = String((req.body && req.body.token) || '');
  const uid = req._verifiedUid || (req.isAuthenticated ? req.userId : '');
  const r = waitlist.redeemInvite(token, {
    email: (req.body && req.body.email) || '',
    uid: uid || null,
    verifiedEmail: req._verifiedEmail || req.userEmail || '',
  });
  if (!r.ok) return res.status(403).json(r);
  res.cookie('shd_waitlist_invite', r.accessToken, {
    httpOnly: true, sameSite: 'lax', path: '/',
    maxAge: Math.max(0, r.expiresAt - Date.now()),
    secure: process.env.NODE_ENV === 'production',
  });
  // Account-bound redeemers also get the signed gate cookie, so page
  // navigation does not depend on the access cookie alone.
  if (r.boundUid) {
    const gate = inviteGate.mintGateCookie(r.boundUid);
    if (gate) res.cookie(inviteGate.GATE_COOKIE, gate, {
      httpOnly: true, sameSite: 'lax', path: '/', maxAge: inviteGate.GATE_TTL_MS,
      secure: process.env.NODE_ENV === 'production',
    });
  }
  return res.json({ ok: true, access: r.access, wave: r.wave, redirect: '/onboard?invite=accepted' });
});

router.get('/access', softAuth, (req, res) => {
  const raw = String(req.headers.cookie || '');
  const m = raw.match(/(?:^|;\s*)shd_waitlist_invite=([^;]+)/);
  const uid = req._verifiedUid || (req.isAuthenticated ? req.userId : '');
  const r = waitlist.accessForToken(m ? decodeURIComponent(m[1]) : '', { uid: uid || null });
  return res.status(r.ok ? 200 : 403).json(r.ok ? r : { ok: false, access: null });
});

// POST /session-access — Lane T bridge for EXISTING signed-in users.
// The dashboard keeps its session token in localStorage, so a plain browser
// navigation to /dashboard carries no Authorization header for the invite
// gate to see. The landing page presents the token here once; softAuth
// verifies it (Firebase ID token or our session JWT) and we mint the
// httpOnly shd_gate cookie the gate checks. Guests are refused — anyone can
// mint a guest token, so guest != invited. Fail-closed without JWT_SECRET.
router.post('/session-access', json, softAuth, (req, res) => {
  const uid = req._verifiedUid || (req.isAuthenticated ? req.userId : '');
  if (!uid || String(uid).indexOf('guest:') === 0 || uid === 'local') {
    return res.status(403).json({ ok: false, error: 'signed-in account required' });
  }
  const value = inviteGate.mintGateCookie(uid);
  if (!value) return res.status(503).json({ ok: false, error: 'gate not configured' });
  // If this browser redeemed an invite email-only, tie it to the account now
  // (verified email must be the invited email) so cookie-alone access ends.
  try {
    const raw = String(req.headers.cookie || '');
    const m = raw.match(/(?:^|;\s*)shd_waitlist_invite=([^;]+)/);
    if (m) waitlist.bindAccess(decodeURIComponent(m[1]), {
      uid, verifiedEmail: req._verifiedEmail || req.userEmail || '',
    });
  } catch (_) {}
  res.cookie(inviteGate.GATE_COOKIE, value, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: inviteGate.GATE_TTL_MS,
    secure: process.env.NODE_ENV === 'production',
  });
  return res.json({ ok: true, access: 'signed-in', redirect: '/dashboard' });
});

// ── Admin (Izzo only) ────────────────────────────────────────────────────────
router.post('/admin/open-wave', json, requireAdminUser, (req, res) => {
  const b = req.body || {};
  const baseUrl = String(b.baseUrl || ((req.protocol || 'http') + '://' + (req.get('host') || '')));
  const r = waitlist.openWave({ size: b.size, wave: b.wave, ttlDays: b.ttlDays, baseUrl });
  if (!r.ok) return res.status(400).json(r);
  return res.json(r); // invite links returned once, to the admin only
});

router.get('/admin/list', requireAdminUser, (req, res) => {
  return res.json({ ok: true, entries: waitlist.adminList() });
});

module.exports = router;
