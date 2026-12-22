// backend/lib/music-sources.js — FREE, no-key music sources for @TurtleMusicBot.
//   • Audius   — FULL streamable tracks (MP3), no key  → real complete songs
//   • Deezer   — 30s MP3 previews, no key              → mainstream lookup
//   • iTunes   — 30s m4a previews, no key              → fallback
//   • lyrics.ovh — song lyrics, no key
// All calls are wrapped + timed out; every function fails soft to [] / null.
'use strict';

const TO = (ms) => { try { return AbortSignal.timeout(ms); } catch (_) { return undefined; } };

// ── Audius host discovery (cached 1h; random pick for load-spread) ────────────
let _host = null, _hostAt = 0;
async function audiusHost() {
  if (_host && Date.now() - _hostAt < 3600e3) return _host;
  try {
    const j = await (await fetch('https://api.audius.co', { signal: TO(8000) })).json();
    const hosts = (j.data || []).filter(Boolean);
    _host = hosts[Math.floor(Math.random() * hosts.length)] || 'https://discoveryprovider.audius.co';
  } catch (_) { _host = 'https://discoveryprovider.audius.co'; }
  _hostAt = Date.now();
  return _host;
}

// FULL tracks. Capped to 20s–15min so a stream fits Telegram's 50MB audio limit.
async function audiusSearch(term, limit = 8) {
  try {
    const host = await audiusHost();
    const j = await (await fetch(host + '/v1/tracks/search?query=' + encodeURIComponent(term) + '&app_name=TurtleMusicBot', { signal: TO(12000) })).json();
    return (j.data || [])
      .filter((t) => t.is_streamable !== false && t.duration > 20 && t.duration <= 900)
      .slice(0, limit)
      .map((t) => ({ source: 'audius', full: true, name: t.title, artist: (t.user && t.user.name) || '', duration: t.duration,
        art: (t.artwork && (t.artwork['480x480'] || t.artwork['150x150'])) || null,
        stream: host + '/v1/tracks/' + t.id + '/stream?app_name=TurtleMusicBot' }));
  } catch (_) { return []; }
}

async function deezerSearch(term, limit = 8) {
  try {
    const j = await (await fetch('https://api.deezer.com/search?limit=' + limit + '&q=' + encodeURIComponent(term), { signal: TO(10000) })).json();
    return (j.data || []).filter((x) => x.preview).map((x) => ({ source: 'deezer', full: false, name: x.title,
      artist: (x.artist && x.artist.name) || '', album: (x.album && x.album.title) || '',
      art: (x.album && x.album.cover_medium) || null, duration: 30, stream: x.preview }));
  } catch (_) { return []; }
}

async function itunesSearch(term, limit = 6) {
  try {
    const j = await (await fetch('https://itunes.apple.com/search?media=music&limit=' + limit + '&term=' + encodeURIComponent(term), { signal: TO(10000) })).json();
    return (j.results || []).filter((x) => x.previewUrl).map((x) => ({ source: 'itunes', full: false, name: x.trackName,
      artist: x.artistName, album: x.collectionName, art: x.artworkUrl100 || null, duration: 30, stream: x.previewUrl }));
  } catch (_) { return []; }
}

// ── Deezer genre browse (free, no key) ─────────────────────────────────────
let _genres = null, _genresAt = 0;
async function genreList() {
  if (_genres && Date.now() - _genresAt < 24 * 3600e3) return _genres;
  try {
    const j = await (await fetch('https://api.deezer.com/genre', { signal: TO(10000) })).json();
    _genres = (j.data || []).filter((g) => g.id !== 0).map((g) => ({ id: g.id, name: g.name, picture: g.picture }));
  } catch (_) { _genres = _genres || []; }
  if (_genres.length) _genresAt = Date.now(); // transient failure: retry next call, don't cache empty for 24h
  return _genres;
}

async function genreChart(genreId, limit = 10) {
  try {
    const j = await (await fetch('https://api.deezer.com/chart/' + encodeURIComponent(genreId) + '?limit=' + limit, { signal: TO(10000) })).json();
    const tracks = (j.tracks && j.tracks.data) || [];
    const mapped = tracks.filter((x) => x.preview).map((x) => ({ source: 'deezer', full: false, name: x.title,
      artist: (x.artist && x.artist.name) || '', album: (x.album && x.album.title) || '',
      art: (x.album && x.album.cover_medium) || null, duration: 30, stream: x.preview })); // preview is 30s; x.duration is full-song length and would stall the queue timer
    return filterKnockoffs(mapped, '');
  } catch (_) { return []; }
}

// ── Deezer album search & browse (free, no key) ─────────────────────────────
async function albumSearch(term, limit = 6) {
  try {
    const j = await (await fetch('https://api.deezer.com/search/album?limit=' + limit + '&q=' + encodeURIComponent(term), { signal: TO(10000) })).json();
    return (j.data || []).map((a) => ({ id: a.id, title: a.title, artist: (a.artist && a.artist.name) || '', cover: a.cover_medium || null, trackCount: a.nb_tracks || 0 }));
  } catch (_) { return []; }
}

async function albumTracks(albumId) {
  try {
    const j = await (await fetch('https://api.deezer.com/album/' + encodeURIComponent(albumId), { signal: TO(10000) })).json();
    const tracks = (j.tracks && j.tracks.data) || [];
    return tracks.filter((x) => x.preview).map((x) => ({ source: 'deezer', full: false, name: x.title,
      artist: (x.artist && x.artist.name) || (j.artist && j.artist.name) || '', album: j.title || '',
      art: j.cover_medium || null, duration: 30, stream: x.preview })); // 30s preview, not full track length
  } catch (_) { return []; }
}

// ── search-quality: filter knockoffs, prefer the canonical artist ──────────
const KNOCKOFF_RE = /\b(cover|tribute|karaoke|instrumental|made famous by|in the style of|originally performed by)\b/i;

// Audius is a free, anyone-can-upload platform — for a mainstream song search
// it essentially never has the original artist's own upload, only fan
// remixes/mashups/DJ mixes/boots/covers credited to the uploader, not the
// artist. Applied ONLY to source:'audius' results, on top of KNOCKOFF_RE.
const AUDIUS_KNOCKOFF_RE = /\b(remix|mashup|mix|bootleg|boot|rework|flip|edit|dj|blend|vip|live)\b/i;

// Drop cover/tribute/karaoke-style results UNLESS the user's own query
// already contains one of those words (so /find "yellow cover" still works).
// Audius results get the extra AUDIUS_KNOCKOFF_RE pass, exempted the same way.
function filterKnockoffs(tracks, query) {
  const q = query || '';
  const askedForKnockoff = KNOCKOFF_RE.test(q);
  const askedForAudiusStyle = AUDIUS_KNOCKOFF_RE.test(q);
  return tracks.filter((t) => {
    if (!askedForKnockoff && (KNOCKOFF_RE.test(t.name) || KNOCKOFF_RE.test(t.album || '') || KNOCKOFF_RE.test(t.artist || ''))) return false; // tribute acts hide in the artist field
    if (t.source === 'audius' && !askedForAudiusStyle && (AUDIUS_KNOCKOFF_RE.test(t.name) || AUDIUS_KNOCKOFF_RE.test(t.album || ''))) return false;
    return true;
  });
}

// Soft reorder (never drops anything): a track whose artist is named in the
// query sorts ahead of one that isn't. Stable — ties keep their prior order.
function boostCanonicalArtist(tracks, query) {
  const q = ' ' + (query || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  const mentioned = (t) => {
    const a = String(t.artist || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return a.length >= 3 && q.includes(' ' + a + ' '); // whole-name match; "A"/"U2"-style substrings don't count
  };
  return [...tracks].sort((a, b) => {
    const am = mentioned(a) ? 0 : 1;
    const bm = mentioned(b) ? 0 : 1;
    return am - bm;
  });
}

async function getLyrics(artist, title) {
  try {
    const j = await (await fetch('https://api.lyrics.ovh/v1/' + encodeURIComponent(artist) + '/' + encodeURIComponent(title), { signal: TO(11000) })).json();
    return (j && j.lyrics) ? j.lyrics.replace(/\r/g, '').trim() : null;
  } catch (_) { return null; }
}

// Unified search. full=true → prefer Audius complete tracks; else mix Audius+Deezer
// (parallel), fall back to iTunes. De-dupes by name+artist.
async function search(term, opts) {
  opts = opts || {};
  if (opts.full) { const a = await audiusSearch(term, 8); if (a.length) return a; }
  const [a, d] = await Promise.all([audiusSearch(term, 6), deezerSearch(term, 6)]);
  let out = [...d, ...a];
  if (!out.length) out = await itunesSearch(term, 6);
  out = filterKnockoffs(out, term); // before de-dupe: a knockoff must not shadow the real track with the same name|artist
  const seen = new Set();
  out = out.filter((t) => { const k = (t.name + '|' + t.artist).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  out = boostCanonicalArtist(out, term);
  return out.slice(0, 8);
}

module.exports = { search, audiusSearch, deezerSearch, itunesSearch, getLyrics, audiusHost, genreList, genreChart, filterKnockoffs, boostCanonicalArtist, albumSearch, albumTracks };
