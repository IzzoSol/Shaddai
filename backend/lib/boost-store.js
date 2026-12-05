'use strict';
/**
 * City boost store honesty (Release Gate G1 trust, 2026-11-27).
 *
 * The dashboard city boost (dashboard-patches.js) loaded its store
 * with a catch-all fallback to {} and wrote with errors swallowed:
 * a corrupt city-boosts.json silently reseeded — every recorded
 * boost count forgotten — and a failed write still returned 200
 * claiming the boost recorded. No Sparks move on this route, but
 * the recorded counts are a trust surface, so the store fails
 * closed the same way lib/auction-store does: a missing file is an
 * empty store (first boot), a present-but-unreadable or non-object
 * file is an error the caller must surface as 503 without
 * recording anything, and writes are atomic temp-file + rename
 * reporting failure to the caller. Pure and dependency-light
 * (fs/path only).
 */
const fs = require('fs');
const path = require('path');

function loadBoosts(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, boosts: {} };
    return { ok: false, error: 'boost store unavailable' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: 'boost store unavailable' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'boost store unavailable' };
  }
  return { ok: true, boosts: parsed };
}

function persistBoosts(file, boosts) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(boosts, null, 2), 'utf8');
    fs.renameSync(tmp, file); // atomic: a crash can't truncate the real store
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { loadBoosts, persistBoosts };
