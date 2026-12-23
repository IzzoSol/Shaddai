// Turtle Music Bot v3 — pure-helper unit tests (no network, no Telegram).
// Run: node --test tools/tests/turtle-music-v3.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const src = require('../../backend/lib/music-sources');
const lastfm = require('../../backend/lib/lastfm');
const session = require('../../backend/lib/turtle-music-session');

const tr = (name, artist, source) => ({ name, artist, source: source || 'deezer', album: '' });

test('filterKnockoffs drops cover/karaoke/tribute by default', () => {
  const out = src.filterKnockoffs([tr('Yellow', 'Coldplay'), tr('Yellow (Karaoke Version)', 'Sing King'), tr('Yellow', 'A Tribute Band')], 'yellow');
  assert.deepStrictEqual(out.map((t) => t.artist), ['Coldplay']);
});
test('filterKnockoffs keeps knockoffs when the query asks for them', () => {
  const out = src.filterKnockoffs([tr('Yellow (Cover)', 'X')], 'yellow cover');
  assert.strictEqual(out.length, 1);
});
test('filterKnockoffs applies the Audius remix/mix pass only to audius', () => {
  const out = src.filterKnockoffs([tr('Song (DJ Mix)', 'Uploader', 'audius'), tr('Song (DJ Mix)', 'Artist', 'deezer')], 'song');
  assert.deepStrictEqual(out.map((t) => t.source), ['deezer']);
});
test('boostCanonicalArtist reorders soft, never drops', () => {
  const out = src.boostCanonicalArtist([tr('Blinding Lights', 'Some Cover Act'), tr('Blinding Lights', 'The Weeknd')], 'blinding lights the weeknd');
  assert.strictEqual(out[0].artist, 'The Weeknd');
  assert.strictEqual(out.length, 2);
});
test('boostCanonicalArtist ignores substring/short artist names', () => {
  const out = src.boostCanonicalArtist([tr('Apple', 'Zed'), tr('Apple', 'A')], 'apple a day');
  assert.strictEqual(out[0].artist, 'Zed'); // "A" must not match inside the query
});

test('lastfm parseSimilar handles array and bare-object shapes', () => {
  assert.strictEqual(lastfm._parse.parseSimilar({ similartracks: { track: [{ name: 'A', artist: { name: 'B' }, match: '0.9' }] } })[0].match, 0.9);
  assert.strictEqual(lastfm._parse.parseSimilar({ similartracks: { track: { name: 'A', artist: { name: 'B' } } } }).length, 1);
  assert.deepStrictEqual(lastfm._parse.parseSimilar({ error: 6 }), []);
  assert.deepStrictEqual(lastfm._parse.parseSimilar(null), []);
});
test('lastfm parseArtist strips read-more link, HTML and entities', () => {
  const a = lastfm._parse.parseArtist({ artist: { name: 'X & Y', bio: { summary: 'Bio &amp; more. <a href="https://last.fm">Read more on Last.fm</a>.' }, tags: { tag: { name: 'jazz' } }, stats: { listeners: '42' } } });
  assert.strictEqual(a.bio, 'Bio & more.');
  assert.deepStrictEqual(a.tags, ['jazz']);
  assert.strictEqual(lastfm._parse.parseArtist({}), null);
});
test('lastfm fails soft without LASTFM_API_KEY', async () => {
  delete process.env.LASTFM_API_KEY;
  assert.deepStrictEqual(await lastfm.similarTracks('a', 'b'), []);
  assert.strictEqual(await lastfm.artistInfo('a'), null);
  assert.deepStrictEqual(await lastfm.tagTopTracks('jazz'), []);
});
test('lastfm similarTracks parses mocked fetch and sends autocorrect', async () => {
  process.env.LASTFM_API_KEY = 'test-key';
  const orig = global.fetch; let seenUrl = '';
  global.fetch = async (url) => { seenUrl = String(url); return { json: async () => ({ similartracks: { track: [{ name: 'S', artist: { name: 'T' }, match: 1 }] } }) }; };
  try {
    const out = await lastfm.similarTracks('Daft Punk', 'Get Lucky');
    assert.strictEqual(out[0].artist, 'T');
    assert.match(seenUrl, /autocorrect=1/);
    assert.match(seenUrl, /method=track\.getsimilar/);
  } finally { global.fetch = orig; delete process.env.LASTFM_API_KEY; }
});

test('radio defaults on; /radio off before any session sticks', () => {
  session._clearAll();
  assert.strictEqual(session.isRadio(1), true);
  session.setRadio(1, false);
  assert.strictEqual(session.isRadio(1), false);
  session.startSession(1, [tr('A', 'B')], 9);
  assert.strictEqual(session.isRadio(1), false); // pref survives startSession
  session.setRadio(1, true);
  assert.strictEqual(session.isRadio(1), true);
  session._clearAll();
  assert.strictEqual(session.isRadio(1), true);
});
test('lastPlayed + appendAndAdvance continue a drained queue', () => {
  session._clearAll();
  session.startSession(2, [tr('A', 'B')], 9);
  assert.strictEqual(session.advance(2), null);
  assert.strictEqual(session.lastPlayed(2).name, 'A');
  const next = session.appendAndAdvance(2, [tr('C', 'D'), tr('E', 'F')]);
  assert.strictEqual(next.name, 'C');
  assert.strictEqual(session.current(2).name, 'C');
  assert.ok(session.queueKeys(2).has('c|d'));
  session._clearAll();
});

const tt = require('../../public/turtle-tunes.js');
const api = require('../../backend/lib/turtle-tunes-api');
function hand(extended, pinch) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.9 }));
  [6, 10, 14, 18].forEach((p) => { lm[p] = { x: 0.5, y: 0.6 }; });
  [8, 12, 16, 20].forEach((t, i) => { lm[t] = { x: 0.5, y: extended[i] ? 0.2 : 0.65 }; });
  lm[4] = pinch ? { x: 0.5, y: 0.22 } : { x: 0.1, y: 0.9 };
  if (pinch) lm[8] = { x: 0.5, y: 0.2 };
  return lm;
}
test('classifyGesture: fist/open/point/pinch/null', () => {
  assert.strictEqual(tt.classifyGesture(hand([0,0,0,0])), 'fist');
  assert.strictEqual(tt.classifyGesture(hand([1,1,1,1])), 'open');
  assert.strictEqual(tt.classifyGesture(hand([1,0,0,0])), 'point');
  assert.strictEqual(tt.classifyGesture(hand([1,0,0,0], true)), 'pinch');
  assert.strictEqual(tt.classifyGesture(null), null);
});
test('agent api fails soft with empty input / no Last.fm key', async () => {
  delete process.env.LASTFM_API_KEY;
  assert.deepStrictEqual(await api.search(''), []);
  assert.deepStrictEqual(await api.similar('a', 'b'), []);
  assert.strictEqual(await api.about(''), null);
});
test('sliceTimes chops evenly and clamps', () => {
  assert.deepStrictEqual(tt.sliceTimes(8, 4).map((s) => s.start), [0, 2, 4, 6]);
  assert.strictEqual(tt.sliceTimes(10, 0).length, 8);
  assert.strictEqual(tt.sliceTimes(10, 99).length, 32);
});
test('pickRecorderMime prefers webm, falls back to mp4, then browser default', () => {
  assert.strictEqual(tt.pickRecorderMime(() => true), 'video/webm;codecs=vp9,opus');
  assert.strictEqual(tt.pickRecorderMime((m) => m === 'video/mp4'), 'video/mp4'); // Safari
  assert.strictEqual(tt.pickRecorderMime(() => false), '');
  assert.strictEqual(tt.pickRecorderMime(null), '');
  assert.strictEqual(tt.pickRecorderMime(() => { throw new Error('nope'); }), '');
});
test('prev at start of queue is a no-op', () => {
  assert.strictEqual(tt.prev(), null);
  assert.strictEqual(tt.current(), null);
});
test('clampSeek clamps to [0, duration] and survives junk', () => {
  assert.strictEqual(tt.clampSeek(-5, 30), 0);
  assert.strictEqual(tt.clampSeek(45, 30), 30);
  assert.strictEqual(tt.clampSeek(12, 30), 12);
  assert.strictEqual(tt.clampSeek('x', 30), 0);
  assert.strictEqual(tt.clampSeek(12, NaN), 12); // duration unknown yet (metadata pending)
});
test('formatTime renders m:ss', () => {
  assert.strictEqual(tt.formatTime(0), '0:00');
  assert.strictEqual(tt.formatTime(65), '1:05');
  assert.strictEqual(tt.formatTime(600), '10:00');
  assert.strictEqual(tt.formatTime(NaN), '0:00');
});
test('toggle/seek/resume with nothing loaded are no-ops', () => {
  assert.strictEqual(tt.toggle(), null);
  assert.strictEqual(tt.seek(10), null);
  assert.strictEqual(tt.seekBy(-10), null);
  assert.strictEqual(tt.resume(), null);
  assert.strictEqual(tt.pause(), null);
});
