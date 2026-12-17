'use strict';
/**
 * Task marketplace store honesty (Release Gate G1 money/trust,
 * 2026-11-27).
 *
 * task-marketplace-routes.js loaded its store with a catch-all
 * fallback to { tasks: [] } and wrote with errors swallowed: a
 * corrupt tasks.json silently reseeded (every recorded task, bid,
 * and payment state forgotten, then overwritten by the next save),
 * a failed write still returned 200 claiming the change recorded,
 * and complete charged the creator before persisting completion —
 * a lost completion write left the task payable again. The store
 * fails closed the same way lib/auction-store and lib/boost-store
 * do: a missing file is an empty store (first boot), a
 * present-but-unreadable, unparseable, or wrongly-shaped file is
 * an error the caller must surface as 503 without recording or
 * charging anything, and writes are atomic temp-file + rename
 * reporting failure to the caller. Pure and dependency-light
 * (fs/path only).
 */
const fs = require('fs');
const path = require('path');

function loadTasks(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return { ok: true, data: { tasks: [] } };
    return { ok: false, error: 'task store unavailable' };
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: 'task store unavailable' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.tasks)) {
    return { ok: false, error: 'task store unavailable' };
  }
  return { ok: true, data: parsed };
}

function persistTasks(file, data) {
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

module.exports = { loadTasks, persistTasks };
