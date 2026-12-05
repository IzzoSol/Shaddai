'use strict';
/**
 * Bazaar store honesty (Release Gate G1 trust, 2026-11-27).
 *
 * bazaar-routes.js loaded bazaar.json with a catch-all fallback to
 * { listings: [], orders: [] } and wrote with errors swallowed: a
 * corrupt store silently reseeded — the next list-item write wiped
 * every listing and order behind a 200, a buy could charge against
 * a reseeded empty store, and a failed write still claimed the
 * listing, sale, or order recorded. The store fails closed the
 * same way lib/library-store and lib/task-store do: a missing file
 * is an empty store (first boot), a present-but-unreadable,
 * corrupt, non-object, or wrong-shaped file is an error the caller
 * must surface as 503 without recording or charging anything, and
 * writes are atomic temp-file + rename reporting failure to the
 * caller. Pure and dependency-light (fs/path only).
 */
const fs = require('fs');
const path = require('path');

const FIELDS = ['listings', 'orders'];

function emptyBazaar() {
  return { listings: [], orders: [] };
}

function loadBazaar(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, data: emptyBazaar() };
    return { ok: false, error: 'bazaar store unavailable' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: 'bazaar store unavailable' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'bazaar store unavailable' };
  }
  for (const field of FIELDS) {
    if (parsed[field] === undefined) parsed[field] = [];
    else if (!Array.isArray(parsed[field])) {
      return { ok: false, error: 'bazaar store unavailable' };
    }
  }
  return { ok: true, data: parsed };
}

function persistBazaar(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file); // atomic: a crash can't truncate the real store
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = { loadBazaar, persistBazaar, emptyBazaar };
