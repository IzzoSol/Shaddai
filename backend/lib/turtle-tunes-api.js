// backend/lib/turtle-tunes-api.js — agent-usable Turtle Tunes API surface.
// Pure handlers over the same free sources the Telegram bot uses, so Muse
// and the Shaddai agents can search/recommend without Telegram. Mount in
// Express-style servers: app.use('/api/turtle-tunes', require('./lib/turtle-tunes-api').router())
//   GET /search?q=...        -> { results: [track] }
//   GET /similar?artist=&title= -> { results: [track] } (Last.fm, fail-soft)
//   GET /album?q=...         -> { results: [album] }
//   GET /about?artist=...    -> { artist: {...}|null }
// Read-only, no keys required (LASTFM_API_KEY optional, fail-soft).
'use strict';
const src = require('./music-sources');
const lastfm = require('./lastfm');

async function search(q) { return q ? src.search(String(q)) : []; }
async function similar(artist, title, limit) {
  const cands = await lastfm.similarTracks(artist || '', title || '', (limit || 6) * 2);
  const out = []; const seen = new Set([(String(title) + '|' + String(artist)).toLowerCase()]);
  for (const c of cands) {
    if (out.length >= (limit || 6)) break;
    const hits = await src.search(c.artist + ' ' + c.name);
    const hit = hits.find((h) => !seen.has((String(h.name) + '|' + String(h.artist)).toLowerCase()));
    if (hit) { seen.add((String(hit.name) + '|' + String(hit.artist)).toLowerCase()); out.push(hit); }
  }
  return out;
}
async function album(q) { return q ? src.albumSearch(String(q), 6) : []; }
async function about(artist) { return artist ? lastfm.artistInfo(String(artist)) : null; }

function router() {
  const express = require('express'); // only required when actually mounting
  const r = express.Router();
  const wrap = (fn) => async (req, res) => { try { res.json(await fn(req.query || {})); } catch (e) { res.json({ results: [] }); } };
  r.get('/search', wrap(async (q) => ({ results: await search(q.q) })));
  r.get('/similar', wrap(async (q) => ({ results: await similar(q.artist, q.title) })));
  r.get('/album', wrap(async (q) => ({ results: await album(q.q) })));
  r.get('/about', wrap(async (q) => ({ artist: await about(q.artist) })));
  return r;
}
module.exports = { search, similar, album, about, router };
