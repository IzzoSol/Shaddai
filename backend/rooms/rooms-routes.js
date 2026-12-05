// backend/rooms/rooms-routes.js — Operative Rooms API (mounted at /api/rooms).
// A "room" is a personal space where a user's forged operative lives. Users can:
//   - view their operative standing in a FLUX-generated scene,
//   - change clothes / wearables (re-using the forge slot system),
//   - browse files they bought + collectables they earned (read-only here).
//
// Endpoints:
//   GET  /:owner            → room record. The verified owner gets the full
//                             record (a default is created on first visit);
//                             anyone else gets a read-only showcase view of an
//                             existing room (no purchase/earned lists, and a
//                             GET never creates or mutates a record).
//   POST /scene  {theme}    → FLUX scene background (server-side token), persist + return URL.
//   POST /wearable {slot,value} → update operative look-build, validated vs forge-core ASSETS.
//   GET  /image/:file       → serve a generated scene PNG (path-safe).
//
// Identity (G1(iii), 2026-11-26): writes bind to the VERIFIED session via
// lib/office-room-owner-binding — anonymous/guest callers get 401 before any
// store write or image-gen spend, and a caller-named foreign owner gets 403.
// The old resolveUserId() returned softAuth's 'local' sentinel as if it were
// an identity, so anonymous callers edited the shared 'local' room and burned
// the server image budget, and GET /:owner persisted a fresh record (and
// backfilled defaults into partial records) for any name asked about.
//
// HARD RULES: HF token is SERVER-SIDE ONLY (never returned to client). No mock images.
// The existing data/agent-rooms.json shape is PRESERVED — we only add keys, never clobber.
'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');

// forge-core is required READ-ONLY — rooms reuse its SLOTS/ASSETS for "change clothes".
const forge = require('../forge/forge-core');
const { softAuth } = require('../auth-guard');
const { resolveOfficeRoomActor } = require('../lib/office-room-owner-binding');

const router = express.Router();

// Visitor view of a room: the showcase surface (look, theme, scene) without
// the owner's bought/earned lists. Pure; never mutates the stored record.
function showcaseView(room) {
  const view = Object.assign({}, room);
  delete view.files;
  delete view.collectables;
  delete view.items;
  return view;
}

const hf = require('../lib/hf-keys'); // HF key pool + auto-rotation (shared with forge)
// NOTE: image generation goes through hf.generate() below. Do NOT reintroduce a
// direct `hf-inference` URL here — that provider is retired and returns 410 Gone.
const DATA_DIR = path.join(__dirname, '..', 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'agent-rooms.json');
const IMG_DIR = path.join(DATA_DIR, 'agent-rooms-images');

// Curated scene themes → FLUX fragment. The UI shows these as a theme picker, but any
// free-text theme is also accepted (sanitised) so the room never feels boxed-in.
const THEMES = {
  'neon-loft':        'a neon cyberpunk penthouse loft, floor-to-ceiling rain-streaked windows, magenta and teal city glow, holographic desk',
  'crystal-sanctum':  'a crystal forest sanctum, towering glowing amethyst crystals, bioluminescent moss, shafts of golden light, mystic temple',
  'command-center':   'a futuristic trading-floor command center, curved wall of glowing market screens, dark glass, gold and teal data streams',
  'void-observatory': 'a deep-space observatory chamber, panoramic window onto a swirling nebula, suspended holographic star charts, ambient blue glow',
  'sakura-dojo':      'a serene cyber-dojo, sliding shoji screens, drifting sakura petals, paper lanterns, neon-trimmed tatami, tranquil',
  'matrix-vault':     'a dark digital vault, cascading green matrix code on the walls, mirrored black floor, server-rack monoliths, eerie glow',
};
const SCENE_STYLE = 'wide cinematic interior establishing shot, empty room with a clear central floor, dramatic volumetric lighting, atmospheric depth, ray-traced reflections, ultra detailed, no people, no text, no watermark';

// ---------------------------------------------------------------------------
// IO helpers (atomic-ish: write temp then rename, so a crash mid-write can't
// truncate the shared agent-rooms.json that other features depend on).
// ---------------------------------------------------------------------------
function ensureDirs() {
  for (const d of [DATA_DIR, IMG_DIR]) if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
}
function loadRooms() {
  try { return JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8')); } catch { return {}; }
}
function saveRooms(obj) {
  ensureDirs();
  const tmp = ROOMS_FILE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, ROOMS_FILE); // atomic on same volume
}

// Build the exact FLUX prompt for a room scene (exported-shape kept simple for tests).
function buildScenePrompt(theme) {
  const key = String(theme || '').toLowerCase().trim();
  let frag = THEMES[key];
  if (!frag) {
    // free-text theme: sanitise to a safe descriptive fragment
    const clean = String(theme || 'a sleek operative habitat').replace(/[^\w\s,'-]/g, '').slice(0, 120).trim();
    frag = clean ? `a ${clean}, richly detailed interior` : 'a sleek operative habitat, richly detailed interior';
  }
  return `${frag}, ${SCENE_STYLE}`;
}

// Default operative look = the "ghost" archetype loadout (every slot valid).
function defaultBuild() {
  return forge.loadoutFor('ghost');
}

// Ensure a room record exists for owner, PRESERVING any pre-existing keys
// (state, mood, items, updatedAt …) already stored by other features.
function ensureRoom(owner) {
  const rooms = loadRooms();
  const existing = rooms[owner] || {};
  let changed = false;
  if (!existing.build || forge.validateBuild(existing.build).length) {
    existing.build = defaultBuild();
    changed = true;
  }
  if (!existing.theme) { existing.theme = 'neon-loft'; changed = true; }
  if (!Array.isArray(existing.files)) { existing.files = existing.files || []; }
  if (!Array.isArray(existing.collectables)) {
    // carry over any legacy "items" as collectables (non-destructive: keep items too)
    existing.collectables = Array.isArray(existing.items) ? existing.items.slice() : [];
  }
  if (!existing.scene) { existing.scene = null; } // {url, theme, prompt, at}
  if (changed) {
    existing.updatedAt = new Date().toISOString();
    rooms[owner] = existing;
    saveRooms(rooms);
  }
  return existing;
}

// ---------------------------------------------------------------------------
// GET /api/rooms/meta  → static catalogue for the UI (themes + slot assets).
// Placed BEFORE /:owner so it isn't swallowed by the param route.
// ---------------------------------------------------------------------------
router.get('/meta', (_req, res) => {
  const slots = {};
  for (const s of forge.SLOTS) {
    slots[s] = Object.entries(forge.ASSETS[s]).map(([key, v]) => ({ key, name: v.name }));
  }
  const themes = Object.keys(THEMES).map(k => ({
    key: k,
    label: k.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '),
  }));
  res.json({ ok: true, slots, slotOrder: forge.SLOTS, themes });
});

// GET /api/rooms/image/<file>  → serve a generated scene PNG (path-safe).
router.get('/image/:file', (req, res) => {
  const safe = path.basename(req.params.file);
  const fp = path.join(IMG_DIR, safe);
  if (!fp.startsWith(IMG_DIR) || !fs.existsSync(fp)) return res.status(404).end();
  res.type('png').send(fs.readFileSync(fp));
});

// GET /api/rooms/:owner  → room record. Verified owner: full record, with a
// default created on first visit. Anyone else: read-only showcase of an
// existing room — a visitor GET never creates a record and never backfills
// defaults into someone else's partial record.
router.get('/:owner', softAuth, (req, res) => {
  try {
    const owner = String(req.params.owner || '');
    const actor = resolveOfficeRoomActor(req);
    if (actor.ok && actor.userId === owner) {
      const room = ensureRoom(owner);
      const rarity = (room.build && !forge.validateBuild(room.build).length) ? forge.rarityOf(room.build) : 'common';
      return res.json({ ok: true, owner, room, rarity });
    }
    const existing = loadRooms()[owner];
    if (!existing) return res.status(404).json({ ok: false, error: 'room not found' });
    const rarity = (existing.build && !forge.validateBuild(existing.build).length) ? forge.rarityOf(existing.build) : 'common';
    res.json({ ok: true, owner, room: showcaseView(existing), rarity });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

// POST /api/rooms/wearable  { slot, value }  → change clothes / look slot.
router.post('/wearable', softAuth, express.json({ limit: '64kb' }), (req, res) => {
  try {
    const body = req.body || {};
    const actor = resolveOfficeRoomActor(req, body.owner);
    if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
    const owner = actor.userId;
    const { slot, value } = body;
    if (!forge.SLOTS.includes(slot)) {
      return res.status(400).json({ ok: false, error: `invalid slot: ${slot}` });
    }
    if (!(value in forge.ASSETS[slot])) {
      return res.status(400).json({ ok: false, error: `invalid ${slot} value: ${value}` });
    }
    const rooms = loadRooms();
    const room = rooms[owner] || ensureRoom(owner);
    // ensureRoom may have written; re-read so we don't lose its default-build write.
    const fresh = loadRooms();
    const r = fresh[owner] || room;
    if (!r.build || forge.validateBuild(r.build).length) r.build = defaultBuild();
    r.build.slots[slot] = value;
    r.updatedAt = new Date().toISOString();
    fresh[owner] = r;
    saveRooms(fresh);
    res.json({ ok: true, owner, slot, value, build: r.build, rarity: forge.rarityOf(r.build) });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

// POST /api/rooms/scene  { theme }  → generate + persist a FLUX scene.
router.post('/scene', softAuth, express.json({ limit: '64kb' }), async (req, res) => {
  try {
    const actor = resolveOfficeRoomActor(req, req.body && req.body.owner);
    if (!actor.ok) return res.status(actor.status).json({ ok: false, error: actor.message });
    const owner = actor.userId;
    const theme = (req.body && req.body.theme) || 'neon-loft';
    const prompt = buildScenePrompt(theme);

    if (!hf.keys().length) {
      // No token → DO NOT fake an image. Log the detail server-side, return a clean message.
      console.warn('[rooms] No HF token configured. Set HF_TOKENS env (or backend/data/runtime-keys.json). Rooms render scenes with a real Hugging Face token — no mock.');
      return res.status(503).json({
        ok: false,
        error: 'Image generation is temporarily unavailable — please try again shortly.',
      });
    }

    let img;
    try {
      img = await hf.generate(prompt); // rotates across keys on depletion
    } catch (e) {
      const status = e.status === 402 ? 402 : 502;
      if (e.status === 402) console.warn('[rooms] Hugging Face image credits are depleted (HTTP 402). Add credits or a new HF token to render rooms.');
      else console.warn('[rooms] room scene render failed:', e.message);
      const msg = e.status === 402
        ? 'Image generation is temporarily unavailable — please try again shortly.'
        : 'Image generation is temporarily unavailable — please try again shortly.';
      return res.status(status).json({ ok: false, error: msg });
    }

    ensureDirs();
    const ts = Date.now();
    const file = `${String(owner).replace(/[^\w.-]/g, '_')}-${ts}.png`;
    fs.writeFileSync(path.join(IMG_DIR, file), img);
    const url = `/api/rooms/image/${file}`;

    // persist the scene on the room record (preserving everything else)
    const rooms = loadRooms();
    const r = rooms[owner] || ensureRoom(owner);
    const fresh = loadRooms();
    const rec = fresh[owner] || r;
    rec.theme = String(theme);
    rec.scene = { url, theme: String(theme), prompt, at: ts };
    rec.scenes = Array.isArray(rec.scenes) ? rec.scenes : [];
    rec.scenes.unshift({ url, theme: String(theme), at: ts });
    rec.scenes = rec.scenes.slice(0, 12); // cap history
    rec.updatedAt = new Date().toISOString();
    fresh[owner] = rec;
    saveRooms(fresh);

    res.json({ ok: true, owner, theme: String(theme), prompt, image: url, scene: rec.scene });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e && e.message || e) });
  }
});

// expose pure helpers for tests/harness
router.buildScenePrompt = buildScenePrompt;
router.THEMES = THEMES;
router._test = { showcaseView };

module.exports = router;
