'use strict';
/**
 * Library store honesty (Release Gate G1 trust, 2026-11-27).
 *
 * The QUILL Library (district-routes.js) loaded library.json with a
 * catch-all fallback to { notes: [] } and wrote with errors
 * swallowed: a corrupt store silently reseeded — the next note
 * write wiped every book, loan, and note behind a 200 — and a
 * failed write still claimed the note/book/loan recorded. The
 * store fails closed the same way lib/boost-store and
 * lib/auction-store do: a missing file is an empty store (first
 * boot), a present-but-unreadable, corrupt, non-object, or
 * wrong-shaped file is an error the caller must surface as 503
 * without recording anything, and writes are atomic temp-file +
 * rename reporting failure to the caller. Pure and
 * dependency-light (fs/path only).
 */
const fs = require('fs');
const path = require('path');

const FIELDS = ['notes', 'books', 'loans'];

function emptyLibrary() {
  return { notes: [], books: [], loans: [] };
}

function loadLibrary(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, data: emptyLibrary() };
    return { ok: false, error: 'library store unavailable' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: 'library store unavailable' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'library store unavailable' };
  }
  for (const field of FIELDS) {
    if (parsed[field] === undefined) parsed[field] = [];
    else if (!Array.isArray(parsed[field])) {
      return { ok: false, error: 'library store unavailable' };
    }
  }
  return { ok: true, data: parsed };
}

function persistLibrary(file, data) {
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

module.exports = { loadLibrary, persistLibrary, emptyLibrary };
