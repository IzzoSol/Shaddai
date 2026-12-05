// backend/lounge-routes.js — Lounge track list (adapter over the radio catalogue)
//
// Mounted at /api/lounge by server-production.js:
//   app.use('/api/lounge', require('./lounge-routes').makeRouter());
//
// Read-only view of the Shaddai Radio rotation (backend/data/radio.json),
// shaped for lounge surfaces. Writes stay on /api/radio.

'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, 'data', 'radio.json');

function loadTracks() {
  try {
    if (!fs.existsSync(DATA_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(parsed.tracks) ? parsed.tracks : [];
  } catch (_) {
    return [];
  }
}

function makeRouter() {
  const router = express.Router();

  // GET /api/lounge/tracks — current rotation, newest first
  router.get('/tracks', (req, res) => {
    const tracks = loadTracks().slice().reverse();
    res.json({ ok: true, tracks });
  });

  return router;
}

module.exports = { makeRouter };
