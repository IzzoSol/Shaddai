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

test('classifyGesture: junk landmarks are null, never a throw', () => {
  for (const junk of [undefined, 'hand', 42, {}, [], hand([1,1,1,1]).slice(0, 20)]) {
    assert.strictEqual(tt.classifyGesture(junk), null, String(junk));
  }
  // 21 entries but the points the classifier reads are junk/missing/NaN
  for (const bad of [null, undefined, {}, { x: 'junk', y: 0.5 }, { x: NaN, y: 0.5 },
                     { x: 0.5 }, { x: null, y: null }, { x: true, y: 0.5 }]) {
    const lm = hand([1,1,1,1]); lm[8] = bad;
    assert.strictEqual(tt.classifyGesture(lm), null, JSON.stringify(bad));
    const lm2 = hand([0,0,0,0]); lm2[0] = bad; // wrist junk too
    assert.strictEqual(tt.classifyGesture(lm2), null, JSON.stringify(bad));
  }
  assert.strictEqual(tt.classifyGesture(hand([1,1,1,1])), 'open'); // real hand still works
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
  for (const junk of [null, undefined, '', true, false, 'x', NaN, Infinity]) {
    assert.strictEqual(tt.clampSeek(junk, 30), null, String(junk)); // junk never restarts the track
  }
  assert.strictEqual(tt.clampSeek('12', 30), 12); // numeric string ok
  assert.strictEqual(tt.seek('junk'), null);
  assert.strictEqual(tt.seekBy(null), null);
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
test('nextIndex: sequential, repeat-all wraps, off stops at end', () => {
  assert.strictEqual(tt.nextIndex(0, 3, {}), 1);
  assert.strictEqual(tt.nextIndex(2, 3, {}), -1);
  assert.strictEqual(tt.nextIndex(2, 3, { repeat: 'all' }), 0);
  assert.strictEqual(tt.nextIndex(0, 0, { repeat: 'all' }), -1);
});
test('nextIndex: repeat-one only traps auto-advance, not manual next', () => {
  assert.strictEqual(tt.nextIndex(1, 3, { repeat: 'one', auto: true }), 1);
  assert.strictEqual(tt.nextIndex(1, 3, { repeat: 'one' }), 2);
  assert.strictEqual(tt.nextIndex(2, 3, { repeat: 'one' }), -1);
  assert.strictEqual(tt.nextIndex(1, 3, { repeat: 'one', auto: {} }), 2); // click/MediaSession event objects are not auto
});
test('nextIndex: shuffle never repeats current, survives junk rand', () => {
  for (const r of [0, 0.25, 0.5, 0.99]) {
    const idx = tt.nextIndex(1, 4, { shuffle: true }, () => r);
    assert.ok(idx >= 0 && idx < 4 && idx !== 1, `rand ${r} -> ${idx}`);
  }
  assert.strictEqual(tt.nextIndex(0, 1, { shuffle: true }, () => 0.5), -1); // single track, no repeat: stop
  assert.strictEqual(tt.nextIndex(0, 1, { shuffle: true, repeat: 'all' }, () => 0.5), 0);
  assert.notStrictEqual(tt.nextIndex(2, 4, { shuffle: true }, () => NaN), 2);
});
test('setRepeat cycles/validates, setShuffle toggles', () => {
  assert.strictEqual(tt.setRepeat('all'), 'all');
  assert.strictEqual(tt.setRepeat(), 'one');
  assert.strictEqual(tt.setRepeat(), 'off');
  assert.strictEqual(tt.setRepeat('bogus'), 'off'); // junk -> no-op, never a cycle to another mode
  assert.strictEqual(tt.setRepeat(null), 'off');
  assert.strictEqual(tt.setRepeat(true), 'off');
  assert.strictEqual(tt.setShuffle(true), true);
  assert.strictEqual(tt.setShuffle('false'), true); // truthy string must not set/toggle shuffle
  assert.strictEqual(tt.setShuffle(null), true);
  assert.strictEqual(tt.setShuffle(0), true);
  assert.strictEqual(tt.setShuffle(), false); // no arg still toggles (button/keyboard)
  assert.strictEqual(tt.setShuffle(false), false);
  assert.strictEqual(tt.repeat(), 'off');
  assert.strictEqual(tt.shuffle(), false);
  let modeEvents = 0;
  const unsubR = tt.on('repeat', () => modeEvents++);
  const unsubS = tt.on('shuffle', () => modeEvents++);
  tt.setRepeat('bogus'); tt.setShuffle('true');
  assert.strictEqual(modeEvents, 0); // junk emits nothing
  tt.setRepeat('all'); tt.setShuffle(true);
  assert.strictEqual(modeEvents, 2); // real values still emit
  unsubR(); unsubS();
  tt.setRepeat('off'); tt.setShuffle(false); // restore for later tests
});
test('queueLabel marks current track, survives missing fields', () => {
  assert.strictEqual(tt.queueLabel({ name: 'A', artist: 'B' }, 0, 0), '▶ A — B');
  assert.strictEqual(tt.queueLabel({ name: 'A', artist: 'B' }, 2, 0), '3. A — B');
  assert.strictEqual(tt.queueLabel({}, 1, 0), '2. Untitled');
  assert.strictEqual(tt.queueLabel(null, 0, -1), '1. Untitled');
});
test('playIndex rejects out-of-range / junk indexes', () => {
  assert.strictEqual(tt.playIndex(0), null); // empty queue
  assert.strictEqual(tt.playIndex(-1), null);
  assert.strictEqual(tt.playIndex(1.5), null);
  assert.strictEqual(tt.playIndex('x'), null);
});

test('skipDecision caps consecutive broken-track skips at queue length', () => {
  assert.strictEqual(tt.skipDecision(1, 8), true);  // first dead preview: skip
  assert.strictEqual(tt.skipDecision(7, 8), true);
  assert.strictEqual(tt.skipDecision(8, 8), false); // whole queue broken: stop, never loop
  assert.strictEqual(tt.skipDecision(1, 1), false); // single track: nothing to skip to
  assert.strictEqual(tt.skipDecision(1, 0), false);
  assert.strictEqual(tt.skipDecision(-1, 8), false);
});

test('prevIndex: restart after 3s, step back, wrap only on repeat-all', () => {
  assert.strictEqual(tt.prevIndex(2, 4, {}, 10), 2);   // deep into track: restart it
  assert.strictEqual(tt.prevIndex(2, 4, {}, 1), 1);    // early: previous track
  assert.strictEqual(tt.prevIndex(0, 4, {}, 1), 0);    // first track: restart, not dead button
  assert.strictEqual(tt.prevIndex(0, 4, { repeat: 'all' }, 1), 3); // wrap to last
  assert.strictEqual(tt.prevIndex(0, 1, { repeat: 'all' }, 1), 0); // single track restarts
  assert.strictEqual(tt.prevIndex(0, 0, { repeat: 'all' }, 1), -1);
  assert.strictEqual(tt.prevIndex(5, 4, {}, 1), -1);   // junk pos
  assert.strictEqual(tt.prevIndex(1, 4, {}, NaN), 0);  // junk elapsed = early
});

test('clampVolume: junk keeps current volume instead of muting', () => {
  assert.strictEqual(tt.clampVolume(0.5, 0.9), 0.5);
  assert.strictEqual(tt.clampVolume('0.25', 0.9), 0.25); // numeric string from slider/API
  assert.strictEqual(tt.clampVolume(2, 0.9), 1);
  assert.strictEqual(tt.clampVolume(-1, 0.9), 0);        // explicit 0/negative still mutes
  assert.strictEqual(tt.clampVolume(0, 0.9), 0);
  for (const junk of [undefined, null, '', 'loud', NaN, true, {}]) {
    assert.strictEqual(tt.clampVolume(junk, 0.7), 0.7, `junk ${String(junk)}`);
  }
  assert.strictEqual(tt.clampVolume('loud', 'junk'), 0.9); // junk fallback -> default
});
test('toggleMute round-trips volume, setVolume unmutes', () => {
  tt.setVolume(0.6);
  assert.strictEqual(tt.toggleMute(), true);
  assert.strictEqual(tt.muted(), true);
  assert.strictEqual(tt.volume(), 0);
  assert.strictEqual(tt.toggleMute(), false);
  assert.strictEqual(tt.volume(), 0.6); // restored, not reset to default
  tt.toggleMute();
  tt.setVolume(0.4);                    // turning it up while muted unmutes
  assert.strictEqual(tt.muted(), false);
  assert.strictEqual(tt.volume(), 0.4);
  assert.strictEqual(tt.setVolume('junk'), 0.4); // junk no longer mutes
  tt.setVolume(0.9);
});

test('clampRate: junk keeps current rate, real values clamp 0.5x-2x', () => {
  assert.strictEqual(tt.clampRate(1.5, 1), 1.5);
  assert.strictEqual(tt.clampRate('1.25', 1), 1.25); // numeric string from API/UI
  assert.strictEqual(tt.clampRate(4, 1), 2);
  assert.strictEqual(tt.clampRate(0.1, 1), 0.5);
  for (const junk of [undefined, null, '', 'fast', NaN, 0, -1, true, {}]) {
    assert.strictEqual(tt.clampRate(junk, 1.5), 1.5, `junk ${String(junk)}`);
  }
  assert.strictEqual(tt.clampRate('fast', 'junk'), 1); // junk fallback -> 1x
});
test('nextRate cycles the speed ladder, setRate/cycleRate round-trip', () => {
  assert.strictEqual(tt.nextRate(1), 1.25);
  assert.strictEqual(tt.nextRate(2), 0.75);
  assert.strictEqual(tt.nextRate(0.75), 1);
  assert.strictEqual(tt.nextRate(0.5), 1); // off-ladder -> back to normal
  assert.strictEqual(tt.setRate(1.5), 1.5);
  assert.strictEqual(tt.rate(), 1.5);
  assert.strictEqual(tt.setRate('junk'), 1.5); // junk never resets speed
  assert.strictEqual(tt.cycleRate(), 2);
  assert.strictEqual(tt.setRate(1), 1);
});

test('keyAction maps player shortcuts, never while typing or with modifiers', () => {
  assert.strictEqual(tt.keyAction(' '), 'toggle');
  assert.strictEqual(tt.keyAction('K'), 'toggle'); // caps/shift still works
  assert.strictEqual(tt.keyAction('n'), 'next');
  assert.strictEqual(tt.keyAction('p'), 'prev');
  assert.strictEqual(tt.keyAction('ArrowLeft'), 'seekBack');
  assert.strictEqual(tt.keyAction('l'), 'seekFwd');
  assert.strictEqual(tt.keyAction('ArrowUp'), 'volumeUp');
  assert.strictEqual(tt.keyAction('m'), 'mute');
  assert.strictEqual(tt.keyAction('r'), 'repeat');
  assert.strictEqual(tt.keyAction('s'), 'shuffle');
  assert.strictEqual(tt.keyAction('.'), 'rate');
  assert.strictEqual(tt.keyAction(' ', { typing: true }), null); // space in search box is a space
  assert.strictEqual(tt.keyAction('n', { modifier: true }), null); // Ctrl+N stays the browser's
  assert.strictEqual(tt.keyAction('x'), null);
  assert.strictEqual(tt.keyAction(undefined), null);
  assert.strictEqual(tt.keyAction('Enter'), null);
});

test('queueAfterRemove: pos follows the playing track, junk is a null no-op', () => {
  const q = ['a', 'b', 'c', 'd'];
  assert.deepStrictEqual(tt.queueAfterRemove(q, 2, 0), { queue: ['b', 'c', 'd'], pos: 1, removed: 'a', wasCurrent: false }); // before current: pos shifts, 'c' keeps playing
  assert.deepStrictEqual(tt.queueAfterRemove(q, 1, 3), { queue: ['a', 'b', 'c'], pos: 1, removed: 'd', wasCurrent: false }); // after current: pos untouched
  assert.deepStrictEqual(tt.queueAfterRemove(q, 1, 1), { queue: ['a', 'c', 'd'], pos: 1, removed: 'b', wasCurrent: true });  // current: replacement 'c' takes the slot
  assert.deepStrictEqual(tt.queueAfterRemove(q, 3, 3), { queue: ['a', 'b', 'c'], pos: 2, removed: 'd', wasCurrent: true });  // current last: falls back to new last
  assert.deepStrictEqual(tt.queueAfterRemove(['a'], 0, 0), { queue: [], pos: -1, removed: 'a', wasCurrent: true });
  assert.deepStrictEqual(q, ['a', 'b', 'c', 'd']); // pure: input untouched
  for (const junk of [-1, 4, 1.5, 'x', undefined, null]) assert.strictEqual(tt.queueAfterRemove(q, 1, junk), null, `junk ${String(junk)}`);
  assert.strictEqual(tt.queueAfterRemove('nope', 0, 0), null);
});
test('removeFromQueue/clearQueue reject junk and empty queue honestly', () => {
  assert.strictEqual(tt.removeFromQueue(0), null); // nothing queued in node
  assert.strictEqual(tt.removeFromQueue('x'), null);
  assert.strictEqual(tt.clearQueue(), 0);
});

test('queueAfterAdd: append / play-next insert, junk track is a null no-op', () => {
  const a = { name: 'A', stream: 'a.mp3' }, b = { name: 'B', stream: 'b.mp3' }, c = { name: 'C', stream: 'c.mp3' };
  assert.deepStrictEqual(tt.queueAfterAdd([a, b], 0, c), { queue: [a, b, c], pos: 0, index: 2 });       // append
  assert.deepStrictEqual(tt.queueAfterAdd([a, b], 0, c, true), { queue: [a, c, b], pos: 0, index: 1 }); // play next
  assert.deepStrictEqual(tt.queueAfterAdd([], -1, c, true), { queue: [c], pos: -1, index: 0 });          // empty: next still lands
  assert.deepStrictEqual(tt.queueAfterAdd([a], 5, c, true), { queue: [a, c], pos: 5, index: 1 });         // junk pos: append, pos untouched
  for (const junk of [null, undefined, {}, { stream: '' }, { stream: '  ' }, { stream: 42 }, 'song']) {
    assert.strictEqual(tt.queueAfterAdd([a], 0, junk), null, `junk ${JSON.stringify(junk)}`);
  }
  assert.strictEqual(tt.queueAfterAdd('nope', 0, c), null);
  assert.strictEqual(tt.isPlayableTrack(a), true);
  assert.strictEqual(tt.isPlayableTrack(null), false);
});
test('addToQueue queues without playing; play/search junk fail soft', async () => {
  assert.strictEqual(tt.addToQueue({ name: 'X', stream: 'x.mp3' }), 0);
  assert.strictEqual(tt.addToQueue({ name: 'Y', stream: 'y.mp3' }, { next: true }), 1); // nothing current: appends
  assert.strictEqual(tt.addToQueue(null), null);
  assert.strictEqual(tt.queue().length, 2);
  assert.strictEqual(tt.current(), null); // enqueue never starts playback
  assert.strictEqual(await tt.play(null), null);   // used to throw reading .stream
  assert.strictEqual(await tt.play({}), null);
  assert.strictEqual(await tt.play('   '), null);  // blank query: no API hit, no queue clobber
  assert.deepStrictEqual(await tt.search(''), []);
  assert.deepStrictEqual(await tt.search(null), []);
  assert.strictEqual(tt.queue().length, 2); // junk play/search left the queue alone
});

test('seekFraction/progressPercent: scrub math, junk is a null no-op', () => {
  assert.strictEqual(tt.seekFraction(0.5, 30), 15);
  assert.strictEqual(tt.seekFraction(0, 30), 0);
  assert.strictEqual(tt.seekFraction(1, 30), 30);
  assert.strictEqual(tt.seekFraction(2, 30), 30);   // clamped, not past the end
  assert.strictEqual(tt.seekFraction(-1, 30), 0);
  assert.strictEqual(tt.seekFraction('0.25', 40), 10);
  for (const junk of [null, undefined, '', true, 'x', NaN]) assert.strictEqual(tt.seekFraction(junk, 30), null, `junk ${String(junk)}`);
  assert.strictEqual(tt.seekFraction(0.5, 0), null);       // no duration yet: don't seek to 0
  assert.strictEqual(tt.seekFraction(0.5, Infinity), null); // live stream: no scrub target
  assert.strictEqual(tt.progressPercent(15, 30), 50);
  assert.strictEqual(tt.progressPercent(45, 30), 100);
  assert.strictEqual(tt.progressPercent(-5, 30), 0);
  assert.strictEqual(tt.progressPercent(10, 0), 0);
  assert.strictEqual(tt.progressPercent('x', 30), 0);
});
test('seekToFraction with nothing loaded is an honest null no-op', () => {
  assert.strictEqual(tt.seekToFraction(0.5), null);
  assert.strictEqual(tt.seekToFraction('junk'), null);
});

test('queueAfterMove: reorder with pos following the playing track, junk is a null no-op', () => {
  const q = ['a', 'b', 'c', 'd'];
  assert.deepStrictEqual(tt.queueAfterMove(q, 0, 3, 1), { queue: ['a', 'd', 'b', 'c'], pos: 0, from: 3, to: 1 }); // move later track up
  assert.deepStrictEqual(tt.queueAfterMove(q, 1, 1, 3), { queue: ['a', 'c', 'd', 'b'], pos: 3, from: 1, to: 3 }); // moving current: pos follows it
  assert.deepStrictEqual(tt.queueAfterMove(q, 2, 0, 3), { queue: ['b', 'c', 'd', 'a'], pos: 1, from: 0, to: 3 }); // current shifts up
  assert.deepStrictEqual(tt.queueAfterMove(q, 1, 3, 0), { queue: ['d', 'a', 'b', 'c'], pos: 2, from: 3, to: 0 }); // current shifts down
  assert.deepStrictEqual(tt.queueAfterMove(q, 1, 1, 1), { queue: q, pos: 1, from: 1, to: 1 });                      // same slot: unchanged
  assert.deepStrictEqual(q, ['a', 'b', 'c', 'd']); // pure: input untouched
  for (const junk of [-1, 4, 1.5, 'x', undefined, null, true, '']) {
    assert.strictEqual(tt.queueAfterMove(q, 1, junk, 0), null, `from junk ${String(junk)}`);
    assert.strictEqual(tt.queueAfterMove(q, 1, 0, junk), null, `to junk ${String(junk)}`);
  }
  assert.strictEqual(tt.queueAfterMove('nope', 0, 0, 1), null);
});
test('moveInQueue reorders the live queue, junk/end moves are honest nulls', () => {
  // queue from earlier tests: [X, Y], nothing current
  assert.strictEqual(tt.moveInQueue(1, 0), 0);
  assert.deepStrictEqual(tt.queue().map((t) => t.name), ['Y', 'X']);
  assert.strictEqual(tt.moveInQueue(0, -1), null); // top row up: no-op, not a wrap
  assert.strictEqual(tt.moveInQueue(1, 2), null);  // bottom row down: no-op
  assert.strictEqual(tt.moveInQueue(null, 0), null);
  assert.deepStrictEqual(tt.queue().map((t) => t.name), ['Y', 'X']); // junk changed nothing
  assert.strictEqual(tt.current(), null); // reorder never starts playback
});

test('playerState: one-call snapshot, junk-safe clock/duration', () => {
  const q = [{ name: 'A' }, { name: 'B' }];
  const s = { queue: q, pos: 1, repeat: 'all', shuffle: true, volume: 0.5, muted: false, rate: 1.5 };
  assert.deepStrictEqual(tt.playerState(s, { paused: false, currentTime: 12, duration: 30 }),
    { playing: true, pos: 1, queueLength: 2, current: q[1], time: 12, duration: 30, progress: 0.4,
      repeat: 'all', shuffle: true, volume: 0.5, muted: false, rate: 1.5 });
  const paused = tt.playerState(s, { paused: true, currentTime: 45, duration: 30 });
  assert.strictEqual(paused.playing, false);
  assert.strictEqual(paused.time, 30);       // clamped into the track, never past the end
  assert.strictEqual(paused.progress, 1);
  for (const dur of [0, NaN, Infinity, 'x', undefined]) {
    const st = tt.playerState(s, { paused: false, currentTime: 5, duration: dur });
    assert.strictEqual(st.duration, null, `duration ${String(dur)}`); // unknown is null, never 0/Infinity
    assert.strictEqual(st.progress, null);
    assert.strictEqual(st.time, 5);
  }
  const idle = tt.playerState({}, null);
  assert.deepStrictEqual([idle.playing, idle.pos, idle.queueLength, idle.current, idle.time, idle.duration, idle.repeat],
    [false, -1, 0, null, 0, null, 'off']);
  assert.strictEqual(tt.playerState({ queue: q, pos: 9 }, { paused: false, currentTime: 1, duration: 30 }).playing, false); // pos out of range: nothing current
  assert.strictEqual(tt.playerState(null, 'junk').queueLength, 0);
});
test('state() snapshots the live player without starting playback', () => {
  // queue from earlier tests: [Y, X], nothing current, no audio element in node
  const st = tt.state();
  assert.deepStrictEqual([st.playing, st.pos, st.queueLength, st.current, st.time, st.duration],
    [false, -1, 2, null, 0, null]);
  assert.strictEqual(tt.current(), null); // snapshot is read-only
});

test('on/off: unsubscribe works, junk handlers rejected, self-unsubscribe skips nobody', () => {
  let a = 0, b = 0;
  const unsubA = tt.on('volume', () => { a++; });
  assert.strictEqual(typeof unsubA, 'function'); // on() returns its own unsubscribe
  tt.on('volume', () => { b++; });
  tt.setVolume(0.5);
  assert.deepStrictEqual([a, b], [1, 1]);
  assert.strictEqual(unsubA(), true);
  assert.strictEqual(unsubA(), false); // already gone: honest false, no throw
  tt.setVolume(0.6);
  assert.deepStrictEqual([a, b], [1, 2]); // a unsubscribed, b still listening
  for (const junk of [null, undefined, 'fn?', 42, {}]) assert.strictEqual(tt.on('volume', junk), null, `junk fn ${String(junk)}`);
  assert.strictEqual(tt.on('', () => {}), null);
  assert.strictEqual(tt.on(null, () => {}), null);
  assert.strictEqual(tt.off('volume', () => {}), false); // never subscribed
  assert.strictEqual(tt.off('no-such-event', () => {}), false);
  // a handler that unsubscribes itself mid-emit must not skip the next handler
  let self = 0, after = 0;
  const unsubSelf = tt.on('volume', () => { self++; unsubSelf(); });
  tt.on('volume', () => { after++; });
  tt.setVolume(0.7);
  assert.deepStrictEqual([self, after], [1, 1]);
  tt.setVolume(0.8);
  assert.deepStrictEqual([self, after], [1, 2]); // self stayed unsubscribed
  tt.setVolume(0.9); // restore for any later tests
});

test('sleepDelayMs/nextSleepMinutes: junk is no delay, values clamp to 8h, ladder cycles', () => {
  assert.strictEqual(tt.sleepDelayMs(15), 15 * 60000);
  assert.strictEqual(tt.sleepDelayMs(0.5), 30000);          // fractional minutes for agents
  assert.strictEqual(tt.sleepDelayMs('30'), 30 * 60000);    // numeric string counts
  assert.strictEqual(tt.sleepDelayMs(99999), 480 * 60000);  // typo cannot arm next week
  for (const junk of [0, -5, null, undefined, '', true, 'x', NaN, Infinity]) {
    assert.strictEqual(tt.sleepDelayMs(junk), null, `junk ${String(junk)} is no delay, never instant-pause`);
  }
  assert.deepStrictEqual([0, 15, 30, 60].map((m) => tt.nextSleepMinutes(m)), [15, 30, 60, 0]);
  assert.strictEqual(tt.nextSleepMinutes(45), 15); // off-ladder -> first rung
  assert.strictEqual(tt.keyAction('t', {}), 'sleep');
});
test('setSleepTimer arms, reports remaining, junk keeps it armed, elapse emits and clears', async () => {
  assert.strictEqual(tt.sleepTimer(), null);
  assert.strictEqual(tt.setSleepTimer('junk'), null); // junk with nothing armed stays off
  assert.strictEqual(tt.setSleepTimer(15), 15);
  const armed = tt.sleepTimer();
  assert.strictEqual(armed.minutes, 15);
  assert.ok(armed.remainingSeconds > 14 * 60 && armed.remainingSeconds <= 15 * 60);
  const junkEvents = [];
  const unsubJunk = tt.on('sleep', (d) => junkEvents.push(d));
  for (const junk of ['junk', null, undefined, '', '  ', true, NaN, Infinity, {}, []]) {
    assert.strictEqual(tt.setSleepTimer(junk), 15, `junk ${String(junk)} keeps the armed timer`);
  }
  assert.strictEqual(tt.sleepTimer().minutes, 15); // still armed, not cancelled by a typo
  assert.deepStrictEqual(junkEvents, []); // and nothing emitted
  unsubJunk();
  assert.strictEqual(tt.setSleepTimer(0), null); // explicit 0 still cancels
  assert.strictEqual(tt.sleepTimer(), null);
  const events = [];
  const unsub = tt.on('sleep', (d) => events.push(d));
  assert.strictEqual(tt.setSleepTimer(0.001), 0.001); // 60ms
  await new Promise((r) => setTimeout(r, 200));
  assert.strictEqual(tt.sleepTimer(), null); // elapsed and cleared itself
  assert.deepStrictEqual(events, [{ minutes: 0.001 }, { minutes: null, elapsed: true }]);
  unsub();
  assert.strictEqual(tt.cycleSleepTimer(), 15); // off -> 15 via the ladder
  assert.strictEqual(tt.setSleepTimer(0), null); // explicit 0 cancels
  assert.strictEqual(tt.sleepTimer(), null);
});

test('searchStatus/queueHeader: silent search failures now have words', () => {
  assert.strictEqual(tt.searchStatus('', null), 'Type a song to search 🐢');
  assert.strictEqual(tt.searchStatus('  ', []), 'Type a song to search 🐢');
  assert.strictEqual(tt.searchStatus('nope', []), 'No results for "nope" — try another search');
  assert.strictEqual(tt.searchStatus('nope', null), 'No results for "nope" — try another search');
  assert.strictEqual(tt.searchStatus('get lucky', [{ name: 'x' }]), '');
  assert.strictEqual(tt.queueHeader(0), 'Queue is empty — search to play');
  assert.strictEqual(tt.queueHeader(3), 'Queue (3)');
  assert.strictEqual(tt.queueHeader(-2), 'Queue is empty — search to play');
  assert.strictEqual(typeof tt.destroy, 'function'); // clears sync interval + mount subscriptions
  assert.strictEqual(tt.destroy(), true); // safe with nothing mounted (node)
});

test('clampSamplerSettings: junk keeps current, ranges match the sliders', () => {
  const cur = { rate: 1.5, pitch: 3, filterHz: 4000, delayMix: 0.4, loop: true };
  assert.deepStrictEqual(tt.clampSamplerSettings({}, cur), cur);
  assert.deepStrictEqual(tt.clampSamplerSettings(null, cur), cur);
  assert.deepStrictEqual(tt.clampSamplerSettings('junk', cur), cur);
  // junk values never poison a setting (NaN rate / 5x echo / 999st pitch)
  assert.deepStrictEqual(
    tt.clampSamplerSettings({ rate: 'junk', pitch: null, filterHz: '', delayMix: NaN, loop: 'yes' }, cur), cur);
  assert.deepStrictEqual(
    tt.clampSamplerSettings({ rate: 99, pitch: -99, filterHz: 1, delayMix: 5, loop: false }, cur),
    { rate: 2, pitch: -12, filterHz: 200, delayMix: 0.8, loop: false });
  assert.deepStrictEqual(
    tt.clampSamplerSettings({ rate: 0, pitch: 99, filterHz: 99999, delayMix: -1 }, cur),
    { rate: 0.5, pitch: 12, filterHz: 18000, delayMix: 0, loop: true });
  // numeric strings work; unknown keys (buffer/name/node) are dropped
  const out = tt.clampSamplerSettings({ rate: '1.25', buffer: null, name: 'x', node: {} }, cur);
  assert.strictEqual(out.rate, 1.25);
  assert.deepStrictEqual(Object.keys(out).sort(), ['delayMix', 'filterHz', 'loop', 'pitch', 'rate']);
  // junk current falls back to the embed defaults
  assert.deepStrictEqual(tt.clampSamplerSettings({}, null),
    { rate: 1, pitch: 0, filterHz: 18000, delayMix: 0, loop: false });
});

test('sampler.set clamps live settings and cannot wipe the sample', () => {
  tt.sampler.set({ rate: 1, pitch: 0, filterHz: 18000, delayMix: 0, loop: false });
  tt.sampler.set({ rate: 'junk', delayMix: 5, pitch: 999, buffer: null });
  assert.strictEqual(tt.sampler.rate, 1); // junk kept, not NaN
  assert.strictEqual(tt.sampler.delayMix, 0.8);
  assert.strictEqual(tt.sampler.pitch, 12);
  assert.strictEqual(tt.sampler.buffer, null); // untouched either way (nothing loaded in node)
  tt.sampler.set({ rate: 1, pitch: 0, filterHz: 18000, delayMix: 0, loop: false }); // restore defaults
});

test('sliceAt/sliceTimes: junk never plays the whole file or yields NaN times', () => {
  assert.deepStrictEqual(tt.sliceTimes(8, 8)[3], { start: 3, end: 4 });
  assert.deepStrictEqual(tt.sliceAt(8, 3, 8), { start: 3, end: 4 });
  assert.deepStrictEqual(tt.sliceAt(8, '3', 8), { start: 3, end: 4 }); // numeric string ok
  for (const junk of [null, undefined, '', true, 'junk', NaN, 1.5, -1, 8, 99]) {
    assert.strictEqual(tt.sliceAt(8, junk, 8), null, String(junk));
  }
  for (const junk of [null, undefined, '', 'junk', NaN, Infinity, 0, -5]) {
    assert.deepStrictEqual(tt.sliceTimes(junk, 8), [], String(junk));
    assert.strictEqual(tt.sliceAt(junk, 0, 8), null, String(junk));
  }
  assert.strictEqual(tt.sliceTimes(8, 'junk').length, 8); // junk count = default 8
  assert.strictEqual(tt.sliceTimes(8, null).length, 8);
  assert.strictEqual(tt.sliceTimes(8, 999).length, 32); // clamped
  assert.strictEqual(tt.sampler.playSlice(99), false); // no buffer in node: honest false
});

test('playIndex: junk index never coerces to track 0/1', () => {
  // Seed a real queue (enqueue does not play) so coercion would be visible:
  // Number(null/'') === 0 and Number(true) === 1 used to start those tracks.
  const before = tt.queue().length; // earlier tests leave a seeded queue
  assert.strictEqual(tt.addToQueue({ name: 'A', artist: 'x', stream: 'https://example.invalid/a.mp3' }), before);
  assert.strictEqual(tt.addToQueue({ name: 'B', artist: 'x', stream: 'https://example.invalid/b.mp3' }), before + 1);
  for (const junk of [null, undefined, '', true, false, 'junk', NaN, 1.5, -1, before + 2]) {
    assert.strictEqual(tt.playIndex(junk), null, String(junk));
  }
  assert.strictEqual(tt.current(), null); // nothing started playing
  assert.strictEqual(tt.clearQueue(), before + 2); // nothing current: empties
  assert.strictEqual(tt.queue().length, 0);
});

test('addToQueue: only boolean next:true inserts play-next, truthy junk appends', async () => {
  // {next:'false'} used to insert right after the current track via
  // !! coercion — same truthy-string trap as setShuffle('false').
  for (const junk of ['false', 'true', 1, {}, []]) {
    const a = { name: 'A', stream: 'a.mp3' }, b = { name: 'B', stream: 'b.mp3' }, c = { name: 'C', stream: 'c.mp3' };
    assert.deepStrictEqual(tt.queueAfterAdd([a, b], 0, c, junk), { queue: [a, b, c], pos: 0, index: 2 }, String(junk));
  }
  global.Audio = class { addEventListener() {} async play() {} pause() {} };
  const a = { name: 'A', stream: 'a.mp3' };
  await tt.play(a); // seeds queue [A], pos 0
  assert.strictEqual(tt.addToQueue({ name: 'B', stream: 'b.mp3' }), 1);
  assert.strictEqual(tt.addToQueue({ name: 'C', stream: 'c.mp3' }, { next: 'false' }), 2); // appends, not play-next
  assert.strictEqual(tt.addToQueue({ name: 'D', stream: 'd.mp3' }, { next: true }), 1);    // real play-next
  assert.deepStrictEqual(tt.queue().map((t) => t.name), ['A', 'D', 'B', 'C']);
  assert.strictEqual(tt.current(), a); // enqueue never disturbs playback
  tt.clearQueue(); tt.removeFromQueue(0); // leave the shared player empty
  assert.strictEqual(tt.queue().length, 0);
});

test('on/off: Object.prototype event names subscribe, never throw', () => {
  // listeners was a plain {}: on('__proto__'/'constructor', fn) read the
  // inherited prop (truthy, not an array) and threw on .push.
  for (const ev of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    let hits = 0;
    const fn = () => { hits++; };
    const unsub = tt.on(ev, fn);
    assert.strictEqual(typeof unsub, 'function', ev);
    assert.strictEqual(tt.off(ev, () => {}), false, ev); // other handler: honest false
    assert.strictEqual(unsub(), true, ev);
    assert.strictEqual(unsub(), false, ev);
    assert.strictEqual(hits, 0, ev); // nothing emitted to these names
  }
  assert.strictEqual({}.polluted, undefined); // no prototype pollution
  let ok = 0;
  const unsub = tt.on('volume', () => { ok++; });
  tt.setVolume(0.9); assert.strictEqual(ok, 1); // normal events unaffected
  unsub();
});

test('numeric junk: arrays/objects/blank strings never coerce to a number', () => {
  // Number([]) === 0 and Number([0.5]) === 0.5: setVolume([]) muted,
  // seek([]) restarted, playIndex([0]) played track 0. Only a real
  // number or numeric string counts now, across every numeric guard.
  for (const junk of [[], [0], [0.5], {}, { valueOf: () => 0.5 }, ' ', Symbol('x')]) {
    assert.strictEqual(tt.clampVolume(junk, 0.9), 0.9, String(junk));
    assert.strictEqual(tt.clampRate(junk, 1.25), 1.25, String(junk));
    assert.strictEqual(tt.clampSeek(junk, 30), null, String(junk));
    assert.strictEqual(tt.seekFraction(junk, 30), null, String(junk));
    assert.strictEqual(tt.sleepDelayMs(junk), null, String(junk));
    assert.strictEqual(tt.sliceAt(8, junk, 8), null, String(junk));
    assert.strictEqual(tt.playIndex(junk), null, String(junk));
  }
  assert.strictEqual(tt.clampSamplerSettings({ rate: [2], pitch: [] }, { rate: 1, pitch: 3 }).rate, 1);
  assert.strictEqual(tt.clampSamplerSettings({ pitch: [] }, { pitch: 3 }).pitch, 3);
  assert.strictEqual(tt.sliceTimes(8, [4]).length, 8); // junk count = default 8
  assert.strictEqual(tt.clampVolume('0.5', 0.9), 0.5); // numeric strings still work
  assert.strictEqual(tt.clampSeek('12', 30), 12);
});

test('pure helpers never throw on Symbol junk; formatTime/keyAction fail soft', () => {
  // #97 guarded the agent numeric inputs, but the pure helpers behind
  // them still read unguarded Number()/|0: formatTime(Symbol()) threw,
  // formatTime(Infinity) rendered 'Infinity:NaN' for live streams,
  // keyAction('constructor') returned the inherited Object function,
  // and a Symbol gesture coordinate threw inside hands.onResults.
  const S = Symbol('x');
  assert.strictEqual(tt.formatTime(S), '0:00');
  assert.strictEqual(tt.formatTime(Infinity), '0:00');
  assert.strictEqual(tt.formatTime('65'), '1:05'); // numeric strings still work
  assert.strictEqual(tt.keyAction('constructor'), null);
  assert.strictEqual(tt.keyAction('__proto__'), null);
  assert.strictEqual(tt.keyAction('n'), 'next');
  assert.strictEqual(tt.nextIndex(S, 3, {}), 1);
  assert.strictEqual(tt.nextIndex(0, S, {}), -1);
  assert.strictEqual(tt.nextIndex(1, 4, { shuffle: true }, () => S) !== 1, true);
  assert.strictEqual(tt.prevIndex(1, 4, {}, S), 0);
  assert.strictEqual(tt.skipDecision(S, 8), false);
  assert.strictEqual(tt.queueHeader(S), 'Queue is empty — search to play');
  assert.deepStrictEqual(tt.sliceTimes(S), []);
  assert.strictEqual(tt.progressPercent(S, 30), 0);
  assert.strictEqual(tt.seekFraction(0.5, S), null);
  assert.strictEqual(tt.clampSeek(5, S), 5);
  assert.strictEqual(tt.nextSleepMinutes(S), 15);
  assert.strictEqual(tt.clampVolume(0.5, S), 0.5);
  assert.strictEqual(tt.clampVolume('loud', S), 0.9);
  assert.strictEqual(tt.clampRate(1.5, S), 1.5);
  assert.strictEqual(tt.queueAfterAdd([], S, { stream: 'x' }, true).index, 0); // junk pos fakes no current track
  assert.strictEqual(tt.queueAfterAdd([{ stream: 'a' }], null, { stream: 'x' }, true).index, 1);
  assert.strictEqual(tt.queueAfterRemove([{ stream: 'x' }], S, 0).pos, -1);
  assert.strictEqual(tt.queueAfterMove([{ stream: 'a' }, { stream: 'b' }], S, 0, 1).pos, -1);
  const snap = tt.playerState({ queue: [{ stream: 'x' }], pos: 0 }, { duration: S, currentTime: S, paused: false });
  assert.strictEqual(snap.duration, null); assert.strictEqual(snap.time, 0);
  assert.strictEqual(tt.clampSamplerSettings({}, { rate: S }).rate, 1);
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  lm[8] = { x: S, y: 0.5 };
  assert.strictEqual(tt.classifyGesture(lm), null);
  lm[8] = { x: [0.5], y: 0.5 }; // array coord used to coerce and classify
  assert.strictEqual(tt.classifyGesture(lm), null);
});
