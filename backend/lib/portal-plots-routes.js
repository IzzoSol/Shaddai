// backend/lib/portal-plots-routes.js — Portal Plot Rent / Buy State
// NEXUS build — SHADDAI World 3D
//
// Mount in server-production.js:
//   app.use('/api/portal-plots', softAuth, require('./lib/portal-plots-routes'));
//
// Data file: backend/data/portal-plots.json
//   { "plots": { "<id>": { ...plotRecord } } }
//
// Endpoints:
//   GET  /api/portal-plots              — list all plots with current status
//   POST /api/portal-plots/:id/rent     — body { months } → mark rented (session owner)
//   POST /api/portal-plots/:id/buy      — mark sold (session owner)
//   POST /api/portal-plots/:id/release  — (admin/testing)        → back to available
//
// Rent/buy bind to the verified session (portal-plot-owner-binding):
// the plot owner is stamped from the session, never from a
// caller-named body field, so nobody can claim a plot in another
// account's name. A body.owner that disagrees with the session is
// refused (403); anonymous callers get 401.
//
// Beta note: no real payment processing here. The route records *intent* and
// price so the dashboard can gate on the stored record. Wire Stripe separately.

'use strict';

const express = require('express');
const fs      = require('fs');
const path    = require('path');
const { requireAdmin } = require('../auth-guard');
const { resolvePlotActor } = require('./portal-plot-owner-binding');

const router   = express.Router();
const DATA_DIR  = path.join(__dirname, '..', 'data');
const DATA_FILE = path.join(DATA_DIR, 'portal-plots.json');

// ── Input limits ──────────────────────────────────────────────────────────────
const MAX_MONTHS = 24;    // max rental term in months
const MIN_MONTHS = 1;

// ── Seed data ─────────────────────────────────────────────────────────────────
// Written on first boot if the file doesn't exist.
const SEED = {
  plots: {
    'nexus-world': {
      id:          'nexus-world',
      name:        'NEXUS Portal World',
      agentCode:   'NEXUS',
      pos:         [-165, 286],              // world-space [x, z] — matches portals-registry.js
      status:      'available',              // 'available' | 'rented' | 'sold'
      rentPrice:   29,                       // USD / month (informational; beta)
      buyPrice:    299,                      // USD one-time (informational; beta)
      owner:       null,
      rentedAt:    null,
      expiresAt:   null,
      soldAt:      null,
      updatedAt:   null,
    },
  },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Load store from disk; seeds the file if it doesn't exist yet. */
function load() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      _save(SEED);
      return JSON.parse(JSON.stringify(SEED));
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.plots !== 'object') {
      _save(SEED);
      return JSON.parse(JSON.stringify(SEED));
    }
    return parsed;
  } catch (_) {
    return JSON.parse(JSON.stringify(SEED));
  }
}

/** Atomic write: tmp file → rename. */
function _save(store) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp.' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

/** Public copy of a plot record: ownerId stays server-side. */
function publicPlot(plot) {
  const out = Object.assign({}, plot);
  delete out.ownerId;
  return out;
}

/** Public copy of the whole plots map. */
function publicPlots(plots) {
  const out = {};
  for (const id of Object.keys(plots || {})) out[id] = publicPlot(plots[id]);
  return out;
}

/** Clamp a number to [min, max]; returns fallback if not a finite number. */
function clampInt(val, min, max, fallback) {
  var n = parseInt(val, 10);
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/** Compute ISO expiry string from now + months. */
function expiryFromNow(months) {
  var d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}

// ── Routes ────────────────────────────────────────────────────────────────────

// GET /api/portal-plots
// Returns all plots (id, name, status, owner, prices, dates).
// The frontend portal-plots.js polls this to update signs and tints.
router.get('/', function (req, res) {
  try {
    const store = load();
    res.json({ ok: true, plots: publicPlots(store.plots) });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

// POST /api/portal-plots/:id/rent
// body: { months: number }
// Marks the plot as rented by the signed-in account for N months.
// Returns 401 anonymous, 403 naming another owner, 409 if already
// rented/sold; 404 if id unknown.
router.post('/:id/rent', express.json({ limit: '8kb' }), function (req, res) {
  try {
    const b     = req.body || {};
    const actor = resolvePlotActor(req, b.owner);
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }

    const id    = String(req.params.id || '').slice(0, 64);
    const store = load();

    if (!store.plots[id]) {
      return res.status(404).json({ ok: false, error: 'plot not found: ' + id });
    }

    const plot = store.plots[id];

    if (plot.status === 'sold') {
      return res.status(409).json({ ok: false, error: 'plot is already sold; cannot rent a sold plot' });
    }
    if (plot.status === 'rented') {
      return res.status(409).json({
        ok: false,
        error: 'plot is currently rented by ' + (plot.owner || 'another user') +
               ' until ' + (plot.expiresAt || 'unknown'),
      });
    }

    const owner  = actor.userId;
    const months = clampInt(b.months, MIN_MONTHS, MAX_MONTHS, 1);

    plot.status    = 'rented';
    plot.owner     = owner;
    plot.ownerId   = owner;
    plot.rentedAt  = new Date().toISOString();
    plot.expiresAt = expiryFromNow(months);
    plot.soldAt    = null;
    plot.updatedAt = new Date().toISOString();

    _save(store);

    res.status(201).json({
      ok:     true,
      action: 'rented',
      plot:   publicPlot(plot),
      months: months,
      message: owner + ' has rented ' + plot.name + ' for ' + months +
               ' month(s) until ' + plot.expiresAt +
               ' ($' + (plot.rentPrice * months) + ' beta intent recorded)',
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

// POST /api/portal-plots/:id/buy
// Marks the plot as sold to the signed-in account.
// Returns 401 anonymous, 403 naming another owner, 409 if already
// rented/sold; 404 if id unknown.
router.post('/:id/buy', express.json({ limit: '8kb' }), function (req, res) {
  try {
    const b     = req.body || {};
    const actor = resolvePlotActor(req, b.owner);
    if (!actor.ok) {
      return res.status(actor.status).json({ ok: false, error: actor.message });
    }

    const id    = String(req.params.id || '').slice(0, 64);
    const store = load();

    if (!store.plots[id]) {
      return res.status(404).json({ ok: false, error: 'plot not found: ' + id });
    }

    const plot = store.plots[id];

    if (plot.status === 'sold') {
      return res.status(409).json({
        ok: false,
        error: 'plot is already sold to ' + (plot.owner || 'another user'),
      });
    }
    if (plot.status === 'rented') {
      return res.status(409).json({
        ok: false,
        error: 'plot is currently rented by ' + (plot.owner || 'another user') +
               ' until ' + (plot.expiresAt || 'unknown') + '; cannot buy a rented plot',
      });
    }

    const owner = actor.userId;

    plot.status    = 'sold';
    plot.owner     = owner;
    plot.ownerId   = owner;
    plot.soldAt    = new Date().toISOString();
    plot.rentedAt  = null;
    plot.expiresAt = null;
    plot.updatedAt = new Date().toISOString();

    _save(store);

    res.status(201).json({
      ok:     true,
      action: 'sold',
      plot:   publicPlot(plot),
      message: owner + ' has purchased ' + plot.name +
               ' ($' + plot.buyPrice + ' beta intent recorded)',
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

// POST /api/portal-plots/:id/release
// No body required.
// Resets plot to 'available'. Admin use or testing only — gated by
// requireAdmin (matches the same ADMIN_TOKEN + x-shaddai-admin pattern used
// for other dangerous ops), otherwise anyone could wipe another user's
// rented/bought plot.
router.post('/:id/release', requireAdmin, express.json({ limit: '2kb' }), function (req, res) {
  try {
    const id    = String(req.params.id || '').slice(0, 64);
    const store = load();

    if (!store.plots[id]) {
      return res.status(404).json({ ok: false, error: 'plot not found: ' + id });
    }

    const plot = store.plots[id];
    const prevStatus = plot.status;
    const prevOwner  = plot.owner;

    plot.status    = 'available';
    plot.owner     = null;
    plot.ownerId   = null;
    plot.rentedAt  = null;
    plot.expiresAt = null;
    plot.soldAt    = null;
    plot.updatedAt = new Date().toISOString();

    _save(store);

    res.json({
      ok:          true,
      action:      'released',
      plot:        publicPlot(plot),
      wasStatus:   prevStatus,
      wasOwner:    prevOwner,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

module.exports = router;
