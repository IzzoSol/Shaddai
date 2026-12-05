'use strict';
// agent-bots.js — imported bots + arcade challenges (JSON file stores).
//   Stores: backend/data/imported-bots.json, backend/data/arcade-challenges.json
//   Atomic writes (tmp + rename), same pattern as arcade-store.js.
//   An imported bot is an honest persona rebuild: the label below is stored on
//   every bot and returned by the API verbatim.
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const BOTS_FILE = path.join(DATA_DIR, 'imported-bots.json');
const CHALLENGES_FILE = path.join(DATA_DIR, 'arcade-challenges.json');

const LABEL = 'Persona rebuild — Shaddai runtime (not a native Muse/Grok export)';
const COUNCIL_IDS = new Set(['SHADDAI', 'NEXUS', 'ORACLE', 'ZEROX', 'TURTLE', 'QUILL', 'PIKADON']);
const SOURCES = new Set(['muse', 'grok', 'custom']);

function ensure(file) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!fs.existsSync(file)) fs.writeFileSync(file, '[]');
  } catch (e) { /* best-effort */ }
}
function readAll(file) {
  ensure(file);
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(d) ? d : [];
  } catch (e) { return []; }
}
function writeAll(file, arr) {
  ensure(file);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(arr, null, 2));
  fs.renameSync(tmp, file);
}

// ── imported bots ──
function slugify(name) {
  const s = String(name || '').trim().toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return s || 'BOT';
}

function listBots() { return readAll(BOTS_FILE); }

function getBot(id) {
  const up = String(id || '').trim().toUpperCase();
  return listBots().find(b => b.id === up) || null;
}

function createBot({ name, source, persona, ownerId } = {}) {
  const cleanName = String(name || '').trim();
  const src = String(source || '').trim().toLowerCase();
  if (cleanName.length < 2 || cleanName.length > 24) throw new Error('name must be 2-24 chars');
  if (!SOURCES.has(src)) throw new Error('source must be muse, grok or custom');
  const bots = listBots();
  let id = slugify(cleanName);
  const base = id;
  let n = 2;
  while (COUNCIL_IDS.has(id) || bots.some(b => b.id === id)) { id = base.slice(0, 20) + '-' + n; n++; }
  const bot = {
    id,
    name: cleanName,
    source: src,
    persona: String(persona || '').trim().slice(0, 1000),
    ownerId: ownerId ? String(ownerId) : null,
    createdAt: Date.now(),
    label: LABEL,
  };
  bots.push(bot);
  writeAll(BOTS_FILE, bots);
  return bot;
}

// ── challenges ──
function listChallenges(forId) {
  const all = readAll(CHALLENGES_FILE);
  if (!forId) return all;
  const up = String(forId).trim().toUpperCase();
  return all.filter(c => c.from === up || c.to === up);
}

function getChallenge(id) {
  return readAll(CHALLENGES_FILE).find(c => c.id === String(id)) || null;
}

function createChallenge({ from, to, game, challengerId } = {}) {
  const f = String(from || '').trim().toUpperCase();
  const t = String(to || '').trim().toUpperCase();
  const g = String(game || '').trim().toLowerCase();
  if (!f || !t) throw new Error('from and to required');
  if (f === t) throw new Error('a bot cannot challenge itself');
  if (!['football', 'dodgeball', 'soccer'].includes(g)) throw new Error('invalid game');
  const all = readAll(CHALLENGES_FILE);
  const now = Date.now();
  const ch = {
    id: 'CH-' + now.toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, '0'),
    from: f, to: t, game: g,
    challengerId: challengerId ? String(challengerId) : null,
    status: 'pending', result: null,
    createdAt: now, updatedAt: now,
  };
  all.push(ch);
  writeAll(CHALLENGES_FILE, all.slice(-500));
  return ch;
}

function updateChallenge(id, patch) {
  const all = readAll(CHALLENGES_FILE);
  const idx = all.findIndex(c => c.id === String(id));
  if (idx < 0) return null;
  all[idx] = { ...all[idx], ...patch, updatedAt: Date.now() };
  writeAll(CHALLENGES_FILE, all);
  return all[idx];
}

module.exports = {
  LABEL, COUNCIL_IDS, SOURCES,
  listBots, getBot, createBot, slugify,
  listChallenges, getChallenge, createChallenge, updateChallenge,
  BOTS_FILE, CHALLENGES_FILE,
};
