// backend/lib/turtle-music-session.js — per-chat play queue + auto-advance
// timer for @TurtleMusicBot. In-memory only (resets on server restart, same
// limitation the bot already had for its old per-chat result cache).
// Pure state container: sending tracks and pushing history are the caller's
// job (backend/turtle-music-bot.js) — this module never touches Telegram.
'use strict';

const sessions = new Map(); // chatId(string) -> { queue, pos, paused, timer, ownerId, radio }
const radioPrefs = new Map(); // chatId(string) -> bool; survives startSession so /radio off before /play sticks

function key(chatId) { return String(chatId); }

function startSession(chatId, tracks, ownerId) {
  clearSession(chatId);
  const s = { queue: (tracks || []).slice(), pos: 0, paused: false, timer: null, ownerId, radio: radioPrefs.has(key(chatId)) ? radioPrefs.get(key(chatId)) : true };
  sessions.set(key(chatId), s);
  return s;
}

function getSession(chatId) { return sessions.get(key(chatId)) || null; }

function setRadio(chatId, on) {
  radioPrefs.set(key(chatId), !!on);
  const s = getSession(chatId);
  if (s) s.radio = !!on;
  return !!on;
}

function isRadio(chatId) {
  const s = getSession(chatId);
  if (s) return s.radio !== false;
  return radioPrefs.has(key(chatId)) ? radioPrefs.get(key(chatId)) : true; // default ON
}

function current(chatId) {
  const s = getSession(chatId);
  return s ? (s.queue[s.pos] || null) : null;
}

function upcoming(chatId) {
  const s = getSession(chatId);
  return s ? s.queue.slice(s.pos + 1) : [];
}

function lastPlayed(chatId) {
  const s = getSession(chatId);
  if (!s || !s.queue.length) return null;
  return s.queue[s.queue.length - 1];
}

function advance(chatId) {
  const s = getSession(chatId);
  if (!s) return null;
  if (s.timer) { clearTimeout(s.timer); s.timer = null; }
  s.pos += 1;
  return s.queue[s.pos] || null;
}

// `expected`, when passed, must be the exact session object a caller snapshotted
// before an earlier await — if the session has since been replaced (a new
// startSession() call installs a new object), this is a no-op instead of
// mutating whatever session now happens to occupy this chatId.
function appendAndAdvance(chatId, tracks, expected) {
  const s = getSession(chatId);
  if (!s || !tracks || !tracks.length) return null;
  if (expected !== undefined && s !== expected) return null;
  if (s.timer) { clearTimeout(s.timer); s.timer = null; }
  const startIndex = s.queue.length;
  s.queue.push(...tracks);
  s.pos = startIndex; // position at the first newly-appended track
  return s.queue[s.pos] || null;
}

// Lowercase 'name|artist' keys for every track currently in the queue —
// callers (radio auto-extend) use this to avoid re-queuing a track that's
// already sitting in the queue. Mirrors the dedupe key music-sources.js's
// own search() uses.
function queueKeys(chatId) {
  const s = getSession(chatId);
  if (!s) return new Set();
  return new Set(s.queue.map((t) => (String(t.name) + '|' + String(t.artist)).toLowerCase()));
}

// Caps unbounded queue growth on a long-lived radio session: once the queue
// exceeds maxLen, drops already-played tracks off the front (keeping
// `keepBuffer` played tracks right before the current position for context),
// adjusting pos to stay consistent with the shorter queue. No-op if the
// queue isn't over maxLen, or if there's nothing safe to drop.
function trimPlayed(chatId, maxLen, keepBuffer, expected) {
  const s = getSession(chatId);
  if (!s || s.queue.length <= maxLen) return false;
  if (expected !== undefined && s !== expected) return false;
  const keepFrom = Math.max(0, s.pos - (keepBuffer || 0));
  if (keepFrom <= 0) return false;
  s.queue = s.queue.slice(keepFrom);
  s.pos -= keepFrom;
  return true;
}

function armTimer(chatId, cb) {
  const s = getSession(chatId);
  if (!s || s.paused) return false;
  const track = s.queue[s.pos];
  if (!track) return false;
  if (s.timer) clearTimeout(s.timer);
  const ms = Math.max(5, Number(track.duration) || 30) * 1000;
  s.timer = setTimeout(cb, ms);
  return true;
}

function pause(chatId) {
  const s = getSession(chatId);
  if (!s) return false;
  if (s.timer) { clearTimeout(s.timer); s.timer = null; }
  s.paused = true;
  return true;
}

function resume(chatId) {
  const s = getSession(chatId);
  if (!s || !s.paused) return false;
  s.paused = false;
  return true;
}

function enqueue(chatId, track) {
  const s = getSession(chatId);
  if (!s) { startSession(chatId, [track]); return [track]; }
  s.queue.push(track);
  return s.queue;
}

function clearSession(chatId) {
  const s = getSession(chatId);
  if (s && s.timer) clearTimeout(s.timer);
  sessions.delete(key(chatId));
}

function _clearAll() {
  for (const [, s] of sessions) { if (s.timer) clearTimeout(s.timer); }
  sessions.clear(); radioPrefs.clear();
}

module.exports = {
  startSession, getSession, current, upcoming, advance, armTimer,
  pause, resume, enqueue, clearSession, _clearAll,
  setRadio, isRadio, lastPlayed, appendAndAdvance, queueKeys, trimPlayed,
};
