// backend/lib/lastfm.js — Last.fm free API for @TurtleMusicBot: real
// listening-graph similarity (not a genre-matching approximation), artist
// bios/tags, and tag-based browse. Metadata/graph only — never a stream
// source; callers resolve candidates into playable tracks via
// backend/lib/music-sources.js's search().
//
// Requires LASTFM_API_KEY (free, no OAuth — sign up at last.fm/api). Every
// function fails soft to [] / null when the key is unset or any call fails,
// so the bot stays fully functional without it, just without this layer.
'use strict';

const TO = (ms) => { try { return AbortSignal.timeout(ms); } catch (_) { return undefined; } };
const KEY = () => process.env.LASTFM_API_KEY || '';
const BASE = 'https://ws.audioscrobbler.com/2.0/';

// Last.fm collapses single-element lists to a bare object, not a 1-item array.
const asArray = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const cleanBio = (raw) => String(raw || '')
  .replace(/<a[^>]*>.*?<\/a>\.?\s*$/is, '') // trailing "Read more on Last.fm" link
  .replace(/<[^>]+>/g, '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
const parseSimilar = (j) => asArray(j && j.similartracks && j.similartracks.track)
  .filter((t) => t && t.name)
  .map((t) => ({ name: t.name, artist: (t.artist && t.artist.name) || '', match: Number(t.match) || 0 }));
const parseTagTracks = (j) => asArray(j && j.tracks && j.tracks.track)
  .filter((t) => t && t.name)
  .map((t) => ({ name: t.name, artist: (t.artist && t.artist.name) || '' }));
const parseArtist = (j) => {
  const a = j && j.artist;
  if (!a || !a.name) return null;
  return { name: a.name, bio: cleanBio(a.bio && a.bio.summary),
    tags: asArray(a.tags && a.tags.tag).map((t) => t && t.name).filter(Boolean).slice(0, 6),
    listeners: (a.stats && a.stats.listeners) || null };
};

async function similarTracks(artist, track, limit = 10) {
  if (!KEY()) return [];
  try {
    const url = BASE + '?method=track.getsimilar&artist=' + encodeURIComponent(artist) +
      '&track=' + encodeURIComponent(track) + '&autocorrect=1&api_key=' + KEY() + '&format=json&limit=' + limit;
    const j = await (await fetch(url, { signal: TO(10000) })).json();
    return parseSimilar(j);
  } catch (_) { return []; }
}

async function artistInfo(name) {
  if (!KEY()) return null;
  try {
    const url = BASE + '?method=artist.getinfo&artist=' + encodeURIComponent(name) +
      '&autocorrect=1&api_key=' + KEY() + '&format=json';
    const j = await (await fetch(url, { signal: TO(10000) })).json();
    return parseArtist(j);
  } catch (_) { return null; }
}

async function tagTopTracks(tag, limit = 10) {
  if (!KEY()) return [];
  try {
    const url = BASE + '?method=tag.gettoptracks&tag=' + encodeURIComponent(tag) +
      '&api_key=' + KEY() + '&format=json&limit=' + limit;
    const j = await (await fetch(url, { signal: TO(10000) })).json();
    return parseTagTracks(j);
  } catch (_) { return []; }
}

module.exports = { similarTracks, artistInfo, tagTopTracks, _parse: { asArray, cleanBio, parseSimilar, parseTagTracks, parseArtist } };
