/* Turtle Tunes — drop-in embeddable player for the Shaddai website.
   Usage: <div id="turtle-tunes"></div><script src="/turtle-tunes.js"></script>
   Then window.TurtleTunes.mount('#turtle-tunes') (auto-mounts #turtle-tunes).
   Agent API: TurtleTunes.search(q), .play(track|query), .pause(), .toggle(),
   .seek(seconds)/.seekBy(delta)/.seekToFraction(0..1), .next(), .prev(),
   .setRepeat('off'|'all'|'one') (no arg cycles), .setShuffle(bool), .playIndex(i),
   .removeFromQueue(i), .moveInQueue(from,to), .clearQueue() (keeps current),
   .addToQueue(track, {next:true}) queues without interrupting playback,
   .queue(), .state() one-call snapshot {playing,pos,queueLength,current,
   time,duration,progress,repeat,shuffle,volume,muted,rate},
   .setVolume(0..1), .toggleMute(), .volume(), .muted(),
   .setRate(0.5..2)/.cycleRate()/.rate(), .setSleepTimer(minutes)/.sleepTimer(),
   .sampler.set({rate,pitch,filterHz,delayMix,loop}) clamped to the UI
   slider ranges (junk keeps current), .on(event, fn) -> unsubscribe fn,
   .off(event, fn), .gestures.start()/stop(),
   Keys (player focused, not typing): Space/K toggle, N/P next/prev, J/L or
   ←/→ seek 10s, ↑/↓ volume, M mute, R repeat, S shuffle, . speed, T sleep timer.
   .record.start()/stop() -> Promise<Blob webm>. Everything fail-soft:
   no camera / no MediaPipe / no MediaRecorder = feature simply unavailable.
   Sources are the same free ones the bot uses (Deezer/iTunes previews via
   JSONP, Audius full tracks). UI is vanilla + isometric-tilted cards —
   pmndrs/uikit is React-Three-Fiber-only and this site is vanilla, so the
   embed mirrors its layered/isometric look without a framework rewrite.
   Buttons/fields/sections follow SH-UI, the vanilla design system in
   IzzoSol/shaddai-design-studio (sh-ui/sh-ui.css: shui-btn solid/soft/ghost,
   8px radius, accent #00e5a0, 44px coarse-pointer targets, reduced motion);
   a scoped subset is inlined below so the embed stays one drop-in file. */
(function (global) {
  'use strict';
  var state = { queue: [], pos: -1, audio: null, volume: 0.9, muted: false, prevVolume: 0.9, rate: 1, repeat: 'off', shuffle: false, failures: 0, sleepId: null, sleepEndsAt: 0, sleepMinutes: 0, listeners: Object.create(null), streamDest: null, actx: null, mediaSrc: null, analyser: null };
  /* Listener subscribe/unsubscribe. on() used to accept anything (a junk
     fn sat in the list throwing on every emit, swallowed) and there was
     no way to unsubscribe, so an agent re-mounting or re-subscribing
     stacked duplicate handlers forever. on() now validates and returns
     an unsubscribe function; off(ev, fn) removes that one handler.
     emit() walks a copy so a handler unsubscribing itself mid-emit
     cannot skip the next handler. The listener map is null-prototype:
     on('__proto__'/'constructor', fn) used to read the inherited Object
     prop (truthy, not an array) and throw on .push instead of
     subscribing — an agent typo crashed instead of failing soft. */
  /* Numeric junk guard, shared by every agent-facing number input.
     Only a real number or numeric string counts: Number([]) is 0 and
     Number([0.5]) is 0.5, so setVolume([]) muted and seek([]) restarted
     the track; Number(Symbol()) throws outright. Arrays/objects/bools/
     null/blank strings are junk — callers keep current state instead. */
  function junkNum(v) { return (typeof v !== 'number' && typeof v !== 'string') || (typeof v === 'string' && !v.trim()); }
  /* Number() that never throws and never coerces junk: Number(Symbol())
     throws, Number([])/Number(null)/Number(true) silently become 0/0/1.
     Pure helpers route every unguarded read through here; junk is NaN
     and each caller already treats NaN as its fail-soft case. */
  function num(v) { return junkNum(v) ? NaN : Number(v); }
  function emit(ev, data) { var list = state.listeners[ev]; (Array.isArray(list) ? list : []).slice().forEach(function (f) { try { f(data); } catch (e) {} }); }
  function on(ev, fn) {
    if (typeof ev !== 'string' || !ev || typeof fn !== 'function') return null;
    if (!Array.isArray(state.listeners[ev])) state.listeners[ev] = [];
    state.listeners[ev].push(fn);
    return function () { return off(ev, fn); };
  }
  function off(ev, fn) {
    var list = state.listeners[ev]; if (!Array.isArray(list)) return false;
    var i = list.indexOf(fn); if (i < 0) return false;
    list.splice(i, 1); return true;
  }

  function jsonp(url) {
    return new Promise(function (resolve) {
      var cb = 'tt_cb_' + Math.random().toString(36).slice(2);
      var s = document.createElement('script');
      var done = function (v) { delete global[cb]; s.remove(); resolve(v || null); };
      global[cb] = done; s.onerror = function () { done(null); };
      s.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + 'output=jsonp&callback=' + cb;
      document.head.appendChild(s); setTimeout(function () { done(null); }, 10000);
    });
  }
  async function search(q) {
    var out = [];
    if (typeof q !== 'string' || !q.trim()) return out; // empty search must not hit the APIs (or queue junk)
    try {
      var d = await jsonp('https://api.deezer.com/search?limit=8&q=' + encodeURIComponent(q));
      (d && d.data || []).filter(function (x) { return x.preview; }).forEach(function (x) {
        out.push({ source: 'deezer', name: x.title, artist: (x.artist || {}).name || '', album: (x.album || {}).title || '', art: (x.album || {}).cover_medium || null, stream: x.preview, duration: 30 });
      });
    } catch (e) {}
    if (!out.length) {
      try {
        var i = await jsonp('https://itunes.apple.com/search?media=music&limit=8&term=' + encodeURIComponent(q));
        (i && i.results || []).filter(function (x) { return x.previewUrl; }).forEach(function (x) {
          out.push({ source: 'itunes', name: x.trackName, artist: x.artistName, album: x.collectionName, art: x.artworkUrl100 || null, stream: x.previewUrl, duration: 30 });
        });
      } catch (e) {}
    }
    emit('search', { query: q, results: out });
    return out;
  }
  function ensureAudio() {
    if (!state.audio) {
      state.audio = new Audio(); state.audio.crossOrigin = 'anonymous'; state.audio.volume = state.volume; state.audio.playbackRate = state.rate;
      state.audio.addEventListener('ended', function () { next(true); });
      state.audio.addEventListener('error', function () { skipBroken(); }); // dead preview URL: don't stall the queue
    }
    return state.audio;
  }
  function isPlayableTrack(tr) { // pure; unit-tested
    return !!tr && typeof tr === 'object' && typeof tr.stream === 'string' && !!tr.stream.trim();
  }
  async function play(trackOrQuery) {
    var tr = trackOrQuery;
    if (typeof tr === 'string') { var hits = await search(tr); tr = hits[0]; if (!tr) return null; state.queue = hits; state.pos = 0; }
    else if (!isPlayableTrack(tr)) return null; // play(null/{}) used to throw / set src=undefined and clobber the queue
    else { var i = state.queue.indexOf(tr); if (i >= 0) state.pos = i; else { state.queue = [tr]; state.pos = 0; } }
    var a = ensureAudio(); a.src = tr.stream; a.volume = state.volume; a.playbackRate = state.rate;
    if (state.actx && state.actx.state === 'suspended') { try { await state.actx.resume(); } catch (e) {} }
    try { await a.play(); } catch (e) {
      emit('error', e);
      if (e && e.name === 'NotAllowedError') return null; // autoplay policy is not a broken track — skipping would burn the queue
      return skipBroken();
    }
    state.failures = 0;
    emit('play', tr); drawCard(tr); drawQueue(); mediaSession(tr); return tr;
  }
  function pause() { if (!state.audio) return null; state.audio.pause(); emit('pause', current()); return current(); }
  function resume() { if (!state.audio || !current()) return null; var p = state.audio.play(); if (p && p.catch) p.catch(function () {}); emit('play', current()); return current(); }
  /* The pause button used to be one-way: once paused there was no way to
     resume from the UI short of searching again (which restarts the track). */
  function toggle() {
    if (!state.audio || !current()) return null;
    if (state.audio.paused) { resume(); return true; }
    pause(); return false;
  }
  function clampSeek(t, duration) { // pure; unit-tested
    /* Junk is a null no-op, never a restart: seek(null/'junk') used to
       clamp to 0 and jump to the start of the track (seekFraction
       already had this rule; seek/seekBy did not). */
    if (junkNum(t)) return null;
    t = Number(t); if (!isFinite(t)) return null;
    var d = num(duration), hi = isFinite(d) && d > 0 ? d : Infinity;
    return Math.max(0, Math.min(hi, t));
  }
  function formatTime(s) { // pure; unit-tested
    var n = num(s); s = isFinite(n) && n > 0 ? Math.floor(n) : 0; // live-stream Infinity used to render 'Infinity:NaN'
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function seek(t) {
    if (!state.audio || !current()) return null;
    var at = clampSeek(t, state.audio.duration);
    if (at === null) return null;
    try { state.audio.currentTime = at; } catch (e) { return null; }
    emit('seek', at); return at;
  }
  function seekBy(delta) {
    if (!state.audio || junkNum(delta) || !isFinite(Number(delta))) return null;
    return seek(state.audio.currentTime + Number(delta));
  }
  /* Progress bar (pure; unit-tested). The embed had only +-10s buttons and
     a time readout — no way to scrub to a point in the track. Junk
     fractions/durations are a null no-op, never a seek to 0. */
  function seekFraction(f, duration) {
    if (junkNum(f)) return null;
    var n = Number(f), d = num(duration);
    if (!isFinite(n) || !isFinite(d) || d <= 0) return null;
    return Math.max(0, Math.min(1, n)) * d;
  }
  function progressPercent(currentTime, duration) { // pure; unit-tested
    var t = num(currentTime), d = num(duration);
    if (!isFinite(t) || !isFinite(d) || d <= 0) return 0;
    return Math.max(0, Math.min(100, t / d * 100));
  }
  function seekToFraction(f) {
    if (!state.audio || !current()) return null;
    var at = seekFraction(f, state.audio.duration);
    return at === null ? null : seek(at);
  }
  function current() { return state.queue[state.pos] || null; }
  /* One-call player snapshot (pure; unit-tested). Agents had to poll a
     dozen getters and still could not ask the basics — is it playing,
     where in the track, how long is left — because no accessor exposed
     the audio clock at all. Junk-safe: unknown duration (not loaded /
     live stream) is null, never 0 or Infinity; time clamps into the
     track; playing is only true with a current track and unpaused audio. */
  function playerState(s, audio) {
    s = s || {}; audio = audio || null;
    var q = Array.isArray(s.queue) ? s.queue : [];
    var pos = Number.isInteger(s.pos) && s.pos >= 0 && s.pos < q.length ? s.pos : -1;
    var cur = pos >= 0 ? q[pos] : null;
    var d = audio ? num(audio.duration) : NaN;
    var duration = isFinite(d) && d > 0 ? d : null;
    var t = audio ? num(audio.currentTime) : NaN;
    var time = isFinite(t) && t > 0 ? (duration !== null ? Math.min(t, duration) : t) : 0;
    return { playing: !!(cur && audio && audio.paused === false), pos: pos, queueLength: q.length,
      current: cur, time: time, duration: duration,
      progress: duration !== null ? time / duration : null,
      repeat: ['off', 'all', 'one'].indexOf(s.repeat) >= 0 ? s.repeat : 'off',
      shuffle: !!s.shuffle, volume: clampVolume(s.volume, 0.9), muted: !!s.muted,
      rate: clampRate(s.rate, 1) };
  }
  function stateSnapshot() { return playerState(state, state.audio); }
  /* Queue advance (pure; unit-tested). auto=true only when a track ended
     on its own — repeat-one must not trap a manual Next press. Callers
     pass event objects (click/MediaSession), so auto is checked === true.
     Returns -1 when playback should stop. */
  function nextIndex(pos, len, opts, rand) {
    opts = opts || {}; len = num(len) | 0; pos = num(pos) | 0;
    if (len <= 0) return -1;
    if (opts.auto === true && opts.repeat === 'one') return Math.max(0, Math.min(len - 1, pos));
    if (opts.shuffle && len > 1) {
      var r = typeof rand === 'function' ? num(rand()) : Math.random();
      if (!isFinite(r)) r = 0;
      var pick = Math.floor(Math.max(0, Math.min(0.999999, r)) * (len - 1));
      return pick >= pos ? pick + 1 : pick; // never repeat the current track
    }
    if (pos + 1 < len) return pos + 1;
    return opts.repeat === 'all' ? 0 : -1;
  }
  function next(auto) {
    var idx = nextIndex(state.pos, state.queue.length, { repeat: state.repeat, shuffle: state.shuffle, auto: auto === true });
    if (idx < 0) { emit('ended', current()); return null; }
    if (idx === state.pos) { seek(0); resume(); return current(); } // repeat-one: restart in place
    return play(state.queue[idx]);
  }
  /* Broken-track skip (pure decision; unit-tested). A dead preview URL used
     to stall playback silently. Skip to the next track, but cap consecutive
     failures at the queue length so an all-broken queue (even repeat-all /
     shuffle) stops instead of looping forever. */
  function skipDecision(failures, len) {
    if (junkNum(failures) || junkNum(len)) return false; // junk state never authorizes a skip
    failures = num(failures) | 0; len = num(len) | 0;
    return len > 1 && failures >= 0 && failures < len;
  }
  function skipBroken() {
    /* A dead URL fires BOTH the audio 'error' event and a play() rejection;
       dedupe the pair or one broken track would skip a good one too. */
    var key = state.pos + '|' + ((current() || {}).stream || ''), now = Date.now();
    if (state.lastSkipKey === key && now - (state.lastSkipAt || 0) < 1500) return null;
    state.lastSkipKey = key; state.lastSkipAt = now;
    state.failures++;
    if (!skipDecision(state.failures, state.queue.length)) { emit('ended', current()); return null; }
    var idx = nextIndex(state.pos, state.queue.length, { repeat: state.repeat === 'one' ? 'off' : state.repeat, shuffle: state.shuffle });
    if (idx < 0 || idx === state.pos) { emit('ended', current()); return null; }
    emit('skip', current());
    return play(state.queue[idx]);
  }
  /* Mode setters: no arg cycles/toggles (button + keyboard), a real
     value sets it, junk is a no-op that keeps the current mode and
     emits nothing — setRepeat('bogus') used to cycle to the next mode
     and setShuffle('false') turned shuffle ON (truthy string), so an
     agent typo silently changed playback instead of doing nothing. */
  function setRepeat(mode) {
    var modes = ['off', 'all', 'one'];
    if (mode === undefined) state.repeat = modes[(modes.indexOf(state.repeat) + 1) % modes.length];
    else if (modes.indexOf(mode) >= 0) state.repeat = mode;
    else return state.repeat;
    emit('repeat', state.repeat); return state.repeat;
  }
  function setShuffle(on) {
    if (on === undefined) state.shuffle = !state.shuffle;
    else if (typeof on === 'boolean') state.shuffle = on;
    else return state.shuffle;
    emit('shuffle', state.shuffle); return state.shuffle;
  }
  /* Prev (pure index; unit-tested). Standard player behaviour the embed
     lacked: >3s in, Prev restarts the current track instead of jumping
     back; at the top of the queue Prev was a dead button even with
     repeat-all on — now it wraps to the last track. Returns -1 = no-op. */
  function prevIndex(pos, len, opts, elapsed) {
    opts = opts || {}; len = num(len) | 0; pos = num(pos) | 0;
    if (len <= 0 || pos < 0 || pos >= len) return -1;
    if (num(elapsed) > 3) return pos; // restart current
    if (pos > 0) return pos - 1;
    return opts.repeat === 'all' && len > 1 ? len - 1 : pos; // wrap, else restart first track
  }
  function prev() {
    if (!current()) return null;
    var idx = prevIndex(state.pos, state.queue.length, { repeat: state.repeat }, state.audio ? state.audio.currentTime : 0);
    if (idx < 0) return null;
    if (idx === state.pos) { seek(0); resume(); return current(); }
    return play(state.queue[idx]);
  }
  /* Queue rows were invisible: search queued 8 hits but only hit #1 could
     ever be picked. Pure label helper (unit-tested); rows are built with
     textContent, never innerHTML — track titles come from remote APIs. */
  function queueLabel(tr, i, pos) {
    tr = tr || {};
    return (i === pos ? '▶ ' : (i + 1) + '. ') + (tr.name || 'Untitled') + (tr.artist ? ' — ' + tr.artist : '');
  }
  function playIndex(i) {
    /* Junk indexes are a null no-op, never a coerced track: Number(null/'')
       is 0 and Number(true) is 1, so an agent typo used to start playing
       track 0/1 instead of nothing (same rule as remove/move/slice). */
    if (junkNum(i)) return null;
    i = Number(i);
    if (!Number.isInteger(i) || i < 0 || i >= state.queue.length) return null;
    return play(state.queue[i]);
  }
  /* Queue editing (pure; unit-tested). The queue was clickable but
     uneditable — a bad hit could only be skipped past, never removed.
     Removing before the current track shifts pos so the same track keeps
     playing; removing the current track points pos at its replacement
     (the next track, or the new last track); empty queue -> pos -1.
     Junk indexes return null and change nothing. */
  function queueAfterRemove(queue, pos, i) {
    if (!Array.isArray(queue) || junkNum(i)) return null;
    i = Number(i); pos = num(pos);
    if (!Number.isInteger(i) || i < 0 || i >= queue.length) return null;
    var q = queue.slice(), removed = q.splice(i, 1)[0];
    var p = Number.isInteger(pos) ? pos : -1;
    if (!q.length) p = -1;
    else if (i < p) p -= 1;
    else if (i === p) p = Math.min(p, q.length - 1);
    return { queue: q, pos: p, removed: removed, wasCurrent: i === pos };
  }
  function removeFromQueue(i) {
    var r = queueAfterRemove(state.queue, state.pos, i);
    if (!r) return null;
    state.queue = r.queue; state.pos = r.pos;
    emit('queue', state.queue.slice()); drawQueue();
    if (r.wasCurrent) {
      if (current()) return play(current()); // replacement track takes over
      if (state.audio) state.audio.pause();
      emit('ended', r.removed);
    }
    return r.removed;
  }
  /* Queue reorder (pure; unit-tested). Rows could be played/removed but
     not reordered, so fixing the play order meant re-searching. pos
     follows the playing track wherever it lands; junk indexes (incl.
     null, which Number() would turn into track 0) are a null no-op. */
  function queueAfterMove(queue, pos, from, to) {
    if (!Array.isArray(queue)) return null;
    var bad = junkNum;
    if (bad(from) || bad(to)) return null;
    from = Number(from); to = Number(to); pos = num(pos);
    if (!Number.isInteger(from) || !Number.isInteger(to)) return null;
    if (from < 0 || from >= queue.length || to < 0 || to >= queue.length) return null;
    var q = queue.slice(), moved = q.splice(from, 1)[0];
    q.splice(to, 0, moved);
    var p = Number.isInteger(pos) ? pos : -1;
    if (p === from) p = to;
    else if (from < p && p <= to) p -= 1;
    else if (to <= p && p < from) p += 1;
    return { queue: q, pos: p, from: from, to: to };
  }
  function moveInQueue(from, to) {
    var r = queueAfterMove(state.queue, state.pos, from, to);
    if (!r) return null;
    state.queue = r.queue; state.pos = r.pos;
    emit('queue', state.queue.slice()); drawQueue();
    return r.to;
  }
  /* Clear keeps the current track playing (standard player behaviour);
     with nothing current it empties the queue. Returns tracks removed. */
  function clearQueue() {
    var cur = current(), n = state.queue.length - (cur ? 1 : 0);
    if (n <= 0) return 0;
    state.queue = cur ? [cur] : []; state.pos = cur ? 0 : -1;
    emit('queue', state.queue.slice()); drawQueue();
    return n;
  }
  /* Enqueue without interrupting (pure; unit-tested). Search replaced the
     whole queue and play(track) started immediately, so an agent could
     not line up the next song. {next:true} inserts right after the
     current track; default appends. Junk tracks are a null no-op and
     pos never moves, so the playing track is undisturbed. */
  function queueAfterAdd(queue, pos, track, next) {
    if (!Array.isArray(queue) || !isPlayableTrack(track)) return null;
    var q = queue.slice(), p = Number.isInteger(num(pos)) ? num(pos) : -1; // junk pos (null->0) must not fake a current track
    var at = next === true && p >= 0 && p < q.length ? p + 1 : q.length;
    q.splice(at, 0, track);
    return { queue: q, pos: p, index: at };
  }
  function addToQueue(track, opts) {
    var r = queueAfterAdd(state.queue, state.pos, track, !!(opts && opts.next === true));
    if (!r) return null;
    state.queue = r.queue; state.pos = r.pos;
    emit('queue', state.queue.slice()); drawQueue();
    return r.index;
  }
  /* Lock-screen / headset controls where the browser supports them. */
  function mediaSession(tr) {
    try {
      if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
      navigator.mediaSession.metadata = new MediaMetadata({ title: tr.name || 'Turtle Tunes', artist: tr.artist || 'Turtle', album: tr.album || 'Turtle Tunes by Shaddai AI', artwork: tr.art ? [{ src: tr.art }] : [] });
      navigator.mediaSession.setActionHandler('play', resume);
      navigator.mediaSession.setActionHandler('pause', pause);
      navigator.mediaSession.setActionHandler('nexttrack', next);
      navigator.mediaSession.setActionHandler('previoustrack', prev);
    } catch (e) {}
  }
  /* Volume (pure clamp; unit-tested). Junk input used to mute the player:
     Number(undefined/'junk') || 0 === 0, so an agent calling setVolume()
     with a bad value silently killed the sound. Junk now keeps the
     current volume; only a real number (or numeric string) changes it. */
  function clampVolume(v, fallback) {
    var fb = num(fallback);
    if (!isFinite(fb)) fb = 0.9;
    fb = Math.max(0, Math.min(1, fb));
    if (junkNum(v)) return fb;
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(1, n)) : fb;
  }
  function applyVolume(v) { state.volume = v; if (state.audio) state.audio.volume = v; emit('volume', v); return v; }
  function setVolume(v) {
    var vol = applyVolume(clampVolume(v, state.volume));
    if (vol > 0 && state.muted) { state.muted = false; emit('mute', false); } // turning it up unmutes
    if (vol > 0) state.prevVolume = vol;
    return vol;
  }
  function toggleMute() {
    if (state.muted) { state.muted = false; applyVolume(clampVolume(state.prevVolume, 0.9)); }
    else { if (state.volume > 0) state.prevVolume = state.volume; state.muted = true; applyVolume(0); }
    emit('mute', state.muted); return state.muted;
  }

  /* Playback speed (pure clamp/cycle; unit-tested). The embed had no rate
     control at all. Junk keeps the current rate (same rule as volume);
     real values clamp to 0.5x-2x. Pitch is preserved where the browser
     supports it, so 1.5x does not chipmunk the preview. */
  function clampRate(v, fallback) {
    var fb = num(fallback);
    if (!isFinite(fb) || fb <= 0) fb = 1;
    fb = Math.max(0.5, Math.min(2, fb));
    if (junkNum(v)) return fb;
    var n = Number(v);
    return isFinite(n) && n > 0 ? Math.max(0.5, Math.min(2, n)) : fb;
  }
  var RATES = [1, 1.25, 1.5, 2, 0.75];
  function nextRate(rate) { // pure; unit-tested
    var i = RATES.indexOf(clampRate(rate, 1));
    return RATES[(i + 1) % RATES.length]; // off-list rate (e.g. 0.5) -> back to 1x
  }
  function setRate(v) {
    state.rate = clampRate(v, state.rate);
    if (state.audio) { try { state.audio.preservesPitch = true; } catch (e) {} state.audio.playbackRate = state.rate; }
    emit('rate', state.rate); return state.rate;
  }
  function cycleRate() { return setRate(nextRate(state.rate)); }

  /* Sleep timer (pure delay/ladder; unit-tested). The embed played until
     the queue ran out — no way to fall asleep to it. Zero or a negative
     value cancels (never an instant pause); junk keeps an armed timer
     (setSleepTimer('bogus') used to cancel it — same fail-soft rule as
     repeat/shuffle/volume); real values clamp
     to 8 hours so a typo cannot arm a timer for next week. Fractional
     minutes are allowed so agents can set e.g. 0.5. On elapse playback
     and any sampler slice pause; the queue itself is left untouched. */
  function sleepDelayMs(v) {
    if (junkNum(v)) return null;
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    return Math.round(Math.min(n, 480) * 60000);
  }
  var SLEEP_LADDER = [0, 15, 30, 60];
  function nextSleepMinutes(current) { // pure; unit-tested
    var i = SLEEP_LADDER.indexOf(num(current));
    return i < 0 ? SLEEP_LADDER[1] : SLEEP_LADDER[(i + 1) % SLEEP_LADDER.length]; // off-ladder -> 15
  }
  function setSleepTimer(minutes) {
    var junk = (typeof minutes !== 'number' && typeof minutes !== 'string') ||
      (typeof minutes === 'string' && !minutes.trim()) || !isFinite(Number(minutes));
    if (junk) return state.sleepId ? state.sleepMinutes : null; // keep armed timer, emit nothing
    if (state.sleepId) { clearTimeout(state.sleepId); state.sleepId = null; }
    var delay = sleepDelayMs(minutes);
    if (delay === null) {
      state.sleepEndsAt = 0; state.sleepMinutes = 0;
      emit('sleep', { minutes: null }); return null;
    }
    state.sleepMinutes = delay / 60000;
    state.sleepEndsAt = Date.now() + delay;
    state.sleepId = setTimeout(function () {
      state.sleepId = null; state.sleepEndsAt = 0; state.sleepMinutes = 0;
      pause(); sampler.stop();
      emit('sleep', { minutes: null, elapsed: true });
    }, delay);
    if (state.sleepId && state.sleepId.unref) state.sleepId.unref(); // node tests must not hang on an armed timer
    emit('sleep', { minutes: state.sleepMinutes });
    return state.sleepMinutes;
  }
  function sleepTimer() {
    if (!state.sleepId) return null;
    return { minutes: state.sleepMinutes,
      remainingSeconds: Math.max(0, Math.ceil((state.sleepEndsAt - Date.now()) / 1000)) };
  }
  function cycleSleepTimer() { return setSleepTimer(nextSleepMinutes(state.sleepMinutes)); }

  /* Keyboard shortcuts (pure mapping; unit-tested). The embed was
     mouse/gesture-only. Typing in the search box (or any input) and
     browser shortcuts (Ctrl/Cmd/Alt combos) must never trigger player
     actions — Space in the search field is a space, not pause. */
  function keyAction(key, opts) {
    opts = opts || {};
    if (opts.typing || opts.modifier || typeof key !== 'string') return null;
    var k = key.length === 1 ? key.toLowerCase() : key;
    var map = { ' ': 'toggle', k: 'toggle', n: 'next', p: 'prev',
      j: 'seekBack', ArrowLeft: 'seekBack', l: 'seekFwd', ArrowRight: 'seekFwd',
      ArrowUp: 'volumeUp', ArrowDown: 'volumeDown',
      m: 'mute', r: 'repeat', s: 'shuffle', '>': 'rate', '.': 'rate', t: 'sleep' };
    return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; // 'constructor'/'__proto__' read inherited props, not actions
  }
  function handleKey(action) {
    if (action === 'toggle') toggle();
    else if (action === 'next') next();
    else if (action === 'prev') prev();
    else if (action === 'seekBack') seekBy(-10);
    else if (action === 'seekFwd') seekBy(10);
    else if (action === 'volumeUp') setVolume(state.volume + 0.1);
    else if (action === 'volumeDown') setVolume(state.volume - 0.1);
    else if (action === 'mute') toggleMute();
    else if (action === 'repeat') setRepeat();
    else if (action === 'shuffle') setShuffle();
    else if (action === 'rate') cycleRate();
    else if (action === 'sleep') cycleSleepTimer();
    else return false;
    return true;
  }

  /* ── gesture classification (pure; unit-tested) ──
     landmarks: 21 MediaPipe hand points {x,y}. Returns fist|open|pinch|point|null */
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function classifyGesture(lm) {
    /* Junk landmarks (partial MediaPipe frame, agent typo) used to throw
       inside hands.onResults, killing that callback. Every point the
       classifier reads must be a real finite {x,y} or there is no
       gesture — same fail-soft rule as the rest of the embed. */
    if (!Array.isArray(lm) || lm.length < 21) return null;
    var needed = [0, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    for (var k = 0; k < needed.length; k++) {
      var p = lm[needed[k]];
      if (!p || junkNum(p.x) || junkNum(p.y) ||
          !isFinite(Number(p.x)) || !isFinite(Number(p.y))) return null; // Symbol/array coords threw or coerced
    }
    var wrist = lm[0], tips = [8, 12, 16, 20], pips = [6, 10, 14, 18];
    var extended = tips.map(function (t, i) { return dist(lm[t], wrist) > dist(lm[pips[i]], wrist) * 1.15; });
    var n = extended.filter(Boolean).length;
    if (dist(lm[4], lm[8]) < 0.05 && n <= 2) return 'pinch';
    if (n === 0) return 'fist';
    if (n >= 4) return 'open';
    if (extended[0] && n === 1) return 'point';
    return null;
  }
  var gestures = { stream: null, raf: 0, last: null, lastAt: 0,
    start: async function () {
      try {
        if (!global.Hands) await loadScript('https://cdn.jsdelivr.net/npm/@mediapipe/hands/hands.js');
        var hands = new global.Hands({ locateFile: function (f) { return 'https://cdn.jsdelivr.net/npm/@mediapipe/hands/' + f; } });
        hands.setOptions({ maxNumHands: 1, modelComplexity: 0, minDetectionConfidence: 0.6 });
        var video = document.createElement('video'); video.playsInline = true; video.muted = true;
        gestures.stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
        video.srcObject = gestures.stream; await video.play();
        hands.onResults(function (r) {
          var lm = r.multiHandLandmarks && r.multiHandLandmarks[0];
          var g = classifyGesture(lm); var now = Date.now();
          if (g && g !== gestures.last && now - gestures.lastAt > 700) { // debounce: one action per gesture hold
            gestures.last = g; gestures.lastAt = now; emit('gesture', g);
            if (g === 'fist') pause(); else if (g === 'open') resume();
            else if (g === 'point') next(); else if (g === 'pinch') setVolume(state.volume > 0.5 ? 0.25 : 0.9);
          } else if (!g) gestures.last = null;
          drawGesture(lm, g);
        });
        (function loop() { if (!gestures.stream) return; hands.send({ image: video }).then(function () { gestures.raf = requestAnimationFrame(loop); }); })();
        emit('gestures', 'on'); return true;
      } catch (e) { emit('gestures', 'unavailable'); return false; } // no camera/permission/CDN — player keeps working
    },
    stop: function () { if (gestures.stream) gestures.stream.getTracks().forEach(function (t) { t.stop(); }); gestures.stream = null; cancelAnimationFrame(gestures.raf); emit('gestures', 'off'); }
  };
  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }

  /* ── session recording: canvas visualizer + audio -> webm/mp4 ──
     createMediaElementSource() may be called only ONCE per <audio> element;
     calling it again throws and silently dropped the audio track from every
     recording after the first. The source + analyser are cached in state. */
  function pickRecorderMime(isSupported) { // pure; unit-tested
    var prefs = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    if (typeof isSupported !== 'function') return '';
    for (var i = 0; i < prefs.length; i++) { try { if (isSupported(prefs[i])) return prefs[i]; } catch (e) {} }
    return ''; // '' = let MediaRecorder pick its default
  }
  function ensureAudioGraph() {
    state.actx = state.actx || new (global.AudioContext || global.webkitAudioContext)();
    if (!state.mediaSrc) {
      state.mediaSrc = state.actx.createMediaElementSource(ensureAudio());
      state.analyser = state.actx.createAnalyser(); state.analyser.fftSize = 256;
      state.mediaSrc.connect(state.analyser); state.analyser.connect(state.actx.destination);
    }
    if (state.actx.state === 'suspended') state.actx.resume();
    return state.actx;
  }
  var record = { rec: null, chunks: [], raf: 0,
    start: function () {
      if (record.rec) return false;
      try {
        var canvas = ensureCanvas(); var stream = canvas.captureStream(30);
        try { // mix the playing audio in when WebAudio routing is allowed
          ensureAudioGraph();
          if (state.streamDest) { try { state.analyser.disconnect(state.streamDest); } catch (e) {} }
          state.streamDest = state.actx.createMediaStreamDestination();
          state.analyser.connect(state.streamDest);
          state.streamDest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
        } catch (e) {}
        var mime = pickRecorderMime(typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported);
        record.chunks = []; record.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        record.rec.ondataavailable = function (e) { if (e.data.size) record.chunks.push(e.data); };
        drawSessionFrame(); // a real first frame even for very short recordings
        record.rec.start(); drawSessionLoop(); emit('record', 'start'); return true;
      } catch (e) { record.rec = null; emit('record', 'unavailable'); return false; }
    },
    stop: function () { return new Promise(function (resolve) {
      if (!record.rec) return resolve(null);
      var rec = record.rec; record.rec = null;
      cancelAnimationFrame(record.raf);
      rec.onstop = function () { var blob = new Blob(record.chunks, { type: rec.mimeType || 'video/webm' }); emit('record', blob); resolve(blob); };
      try { rec.stop(); } catch (e) { resolve(null); }
    }); }
  };
  /* Animated session frame so recordings show the track + live levels,
     not a blank canvas (previously only gesture results ever drew). */
  function drawSessionFrame() {
    var c = ensureCanvas(), x = c.getContext('2d'); if (!x) return;
    x.fillStyle = '#06120e'; x.fillRect(0, 0, c.width, c.height);
    var cur = current();
    x.fillStyle = '#9dffe3'; x.font = '900 30px system-ui';
    x.fillText('🐢 TURTLE TUNES', 28, 52);
    x.fillStyle = '#e7fff6'; x.font = '600 22px system-ui';
    x.fillText(cur ? cur.name + ' — ' + cur.artist : (sampler.name ? '🎛️ ' + sampler.name : 'by Shaddai AI'), 28, 92);
    var bars = 48, bw = (c.width - 56) / bars, base = c.height - 70, maxH = 150, data = null;
    if (state.analyser) { data = new Uint8Array(state.analyser.frequencyBinCount); state.analyser.getByteFrequencyData(data); }
    for (var i = 0; i < bars; i++) {
      var v = data ? data[Math.floor(i / bars * data.length * 0.7)] / 255
                   : 0.25 + 0.2 * Math.sin(Date.now() / 300 + i * 0.6); // idle shimmer, no analyser
      x.fillStyle = i % 3 ? '#00e5a0' : '#22d3ee';
      x.fillRect(28 + i * bw, base - v * maxH, Math.max(2, bw - 3), v * maxH);
    }
    var a = state.audio;
    if (a && a.duration > 0) { x.fillStyle = 'rgba(231,255,246,.25)'; x.fillRect(28, c.height - 36, c.width - 56, 6);
      x.fillStyle = '#e8c45c'; x.fillRect(28, c.height - 36, (c.width - 56) * Math.min(1, a.currentTime / a.duration), 6); }
  }
  function drawSessionLoop() {
    if (!record.rec) return;
    drawSessionFrame();
    record.raf = requestAnimationFrame(drawSessionLoop);
  }


  /* ── sampler: drag-drop your own MP3/WAV, chop/loop/tempo/pitch/FX ── */
  function sliceTimes(duration, slices) { // pure; unit-tested
    var d = num(duration);
    if (!isFinite(d) || d <= 0) return []; // junk duration: no NaN slice times
    var n = junkNum(slices) ? NaN : Number(slices);
    slices = (isFinite(n) && n >= 1) ? Math.min(32, Math.floor(n)) : 8; // 0/junk = default 8
    return Array.from({ length: slices }, function (_, i) { return { start: d * i / slices, end: d * (i + 1) / slices }; });
  }
  /* Which slice an agent asked for (pure; unit-tested). playSlice used to
     fall back to the WHOLE file for any junk/out-of-range index and emit
     'slice' with the junk value — a typo played everything. Now only a
     real in-range integer index plays; anything else is a null no-op
     (same rule as playIndex/removeFromQueue). */
  function sliceAt(duration, i, slices) {
    if (junkNum(i)) return null;
    var idx = Number(i);
    if (!isFinite(idx) || Math.floor(idx) !== idx) return null;
    return sliceTimes(duration, slices)[idx] || null;
  }
  /* Sampler settings (pure clamp; unit-tested). sampler.set() used to be a
     raw Object.assign: an agent passing {rate:'junk'} poisoned playbackRate
     with NaN, {delayMix:5} made the echo wet gain 5x, {pitch:999} detuned
     ~8 octaves, and {buffer:null} could wipe the loaded sample. Settings
     now clamp to the same ranges as the UI sliders, junk keeps the current
     value (same rule as volume/rate), loop must be a real boolean, and
     only the five setting keys are accepted. */
  function clampSamplerSettings(opts, current) {
    opts = opts && typeof opts === 'object' ? opts : {};
    current = current && typeof current === 'object' ? current : {};
    function pick(v, fb, lo, hi, dflt) {
      var f = num(fb);
      var keep = isFinite(f) ? Math.max(lo, Math.min(hi, f)) : dflt;
      if (junkNum(v)) return keep;
      var n = Number(v);
      return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : keep;
    }
    return { rate: pick(opts.rate, current.rate, 0.5, 2, 1),
      pitch: pick(opts.pitch, current.pitch, -12, 12, 0),
      filterHz: pick(opts.filterHz, current.filterHz, 200, 18000, 18000),
      delayMix: pick(opts.delayMix, current.delayMix, 0, 0.8, 0),
      loop: typeof opts.loop === 'boolean' ? opts.loop : !!current.loop };
  }
  var sampler = { buffer: null, name: '', rate: 1, pitch: 0, loop: false, filterHz: 18000, delayMix: 0, node: null,
    load: async function (file) {
      try {
        state.actx = state.actx || new (global.AudioContext || global.webkitAudioContext)();
        sampler.buffer = await state.actx.decodeAudioData(await file.arrayBuffer());
        sampler.name = file.name || 'sample'; emit('sample', { name: sampler.name, duration: sampler.buffer.duration });
        return sampler.buffer;
      } catch (e) { emit('sample', null); return null; } // unsupported/corrupt file: fail soft
    },
    playSlice: function (i, slices) {
      if (!sampler.buffer || !state.actx) return false;
      if (state.actx.state === 'suspended') state.actx.resume();
      var t = sliceAt(sampler.buffer.duration, i, slices);
      if (!t) return false; // junk/out-of-range index: no-op, current slice keeps playing
      sampler.stop();
      var srcNode = state.actx.createBufferSource(); srcNode.buffer = sampler.buffer;
      srcNode.playbackRate.value = sampler.rate; try { srcNode.detune.value = sampler.pitch * 100; } catch (e) {}
      var filt = state.actx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = sampler.filterHz;
      var gain = state.actx.createGain(); gain.gain.value = state.volume;
      /* Route through the analyser when it exists (it feeds the speakers
         AND the recorder): sampler audio used to bypass it, so a recorded
         sampler session came out silent. */
      var out = state.analyser || state.actx.destination;
      srcNode.connect(filt); filt.connect(gain); gain.connect(out);
      if (sampler.delayMix > 0) { var d = state.actx.createDelay(); d.delayTime.value = 0.28; var fb = state.actx.createGain(); fb.gain.value = 0.35; var wet = state.actx.createGain(); wet.gain.value = sampler.delayMix; filt.connect(d); d.connect(fb); fb.connect(d); d.connect(wet); wet.connect(out); }
      if (sampler.loop) { srcNode.loop = true; srcNode.loopStart = t.start; srcNode.loopEnd = t.end; srcNode.start(0, t.start); }
      else srcNode.start(0, t.start, (t.end - t.start) / sampler.rate);
      sampler.node = srcNode; emit('slice', i); return true;
    },
    stop: function () { if (sampler.node) { try { sampler.node.stop(); } catch (e) {} sampler.node = null; } },
    set: function (opts) { Object.assign(sampler, clampSamplerSettings(opts, sampler)); return sampler; }
  };

  /* Search/queue status copy (pure; unit-tested). Search used to fail
     silently — no loading, no no-results, no error — so the embed looked
     dead. One helper owns the words; mount only renders them. */
  function searchStatus(query, hits) {
    var q = typeof query === 'string' ? query.trim() : '';
    if (!q) return 'Type a song to search 🐢';
    if (!Array.isArray(hits) || !hits.length) return 'No results for "' + q + '" — try another search';
    return '';
  }
  function queueHeader(count) { // pure; unit-tested
    var n = Math.max(0, num(count) | 0);
    return n ? 'Queue (' + n + ')' : 'Queue is empty — search to play';
  }

  /* ── minimal isometric-tilt UI (SH-UI button/section vocabulary) ── */
  var root = null, canvas = null, cardEl = null, queueEl = null, queueHeadEl = null, mountCleanup = [];
  function ensureCanvas() { // lazy: only when gestures/record actually draw; responsive, inside the card
    if (!canvas) { canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
      canvas.style.cssText = 'width:100%;height:auto;display:block;border-radius:12px;margin-top:10px';
      var slot = root && root.querySelector('[data-tt="canvas-slot"]'); if (slot) slot.appendChild(canvas); }
    return canvas; }
  function destroy() { // clears the sync interval + every mount subscription (remount used to leak both)
    mountCleanup.forEach(function (fn) { try { fn(); } catch (e) {} }); mountCleanup = [];
    try { gestures.stop(); } catch (e) {}
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    canvas = null; cardEl = null; queueEl = null; queueHeadEl = null;
    if (root) root.innerHTML = ''; root = null; return true;
  }
  function drawCard(tr) { if (cardEl && tr) cardEl.textContent = '🎵 ' + tr.name + ' — ' + tr.artist; }
  function drawQueue() {
    if (!queueEl) return;
    queueEl.innerHTML = '';
    if (queueHeadEl) queueHeadEl.textContent = queueHeader(state.queue.length);
    state.queue.forEach(function (tr, i) {
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:4px;margin-top:4px';
      var b = document.createElement('button');
      b.textContent = queueLabel(tr, i, state.pos);
      b.setAttribute('aria-label', 'Play ' + (tr.name || 'track') + (tr.artist ? ' by ' + tr.artist : ''));
      if (i === state.pos) b.setAttribute('aria-current', 'true');
      b.className = 'tt-btn ghost'; b.style.cssText = 'flex:1;min-width:0;justify-content:flex-start;text-transform:none;letter-spacing:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-color:rgba(0,229,160,' + (i === state.pos ? '.7' : '.25') + ');background:' + (i === state.pos ? 'rgba(0,229,160,.14)' : 'transparent');
      b.onclick = function () { playIndex(i); };
      var x = document.createElement('button');
      x.textContent = '✕';
      x.setAttribute('aria-label', 'Remove ' + (tr.name || 'track') + ' from queue');
      x.className = 'tt-btn ghost sm';
      x.onclick = function () { removeFromQueue(i); };
      row.appendChild(b);
      [['↑', i - 1, 'Move ' + (tr.name || 'track') + ' up in queue'],
       ['↓', i + 1, 'Move ' + (tr.name || 'track') + ' down in queue']].forEach(function (m) {
        var mv = document.createElement('button');
        mv.textContent = m[0]; mv.setAttribute('aria-label', m[2]);
        mv.className = 'tt-btn ghost sm';
        mv.onclick = function () { moveInQueue(i, m[1]); }; // ends are honest null no-ops
        row.appendChild(mv);
      });
      row.appendChild(x);
      queueEl.appendChild(row);
    });
  }
  function drawGesture(lm, g) {
    var c = ensureCanvas(), x = c.getContext('2d'); if (!x) return;
    x.fillStyle = '#06120e'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#00e5a0'; x.font = '600 20px system-ui';
    var cur = current(); x.fillText(cur ? cur.name + ' — ' + cur.artist : 'Turtle Tunes', 24, 40);
    if (g) { x.fillStyle = '#22d3ee'; x.fillText('✋ ' + g, 24, 72); }
    if (lm) { x.fillStyle = '#e8c45c'; lm.forEach(function (p) { x.beginPath(); x.arc(p.x * c.width, p.y * c.height, 4, 0, 7); x.fill(); }); }
  }
  function mount(sel) {
    if (root) destroy(); // remount: clear prior interval/subscriptions first
    root = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!root) return null;
    root.innerHTML = '<div style="transform:perspective(900px) rotateX(4deg);background:linear-gradient(165deg,#0b1a15,#08130f);border:1px solid rgba(0,229,160,.25);border-radius:18px;padding:18px;color:#e7fff6;font-family:system-ui">' +
      '<style>@keyframes ttin{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}'+'.tt-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:40px;padding:0 14px;border-radius:8px;border:1px solid transparent;font:600 12px system-ui;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;background:#00e5a0;color:#04120c;transition:filter .15s,background .15s,border-color .15s,color .15s}'+'.tt-btn:hover{filter:brightness(1.08)}.tt-btn:focus-visible{outline:0;box-shadow:0 0 0 3px rgba(0,229,160,.28)}'+'.tt-btn:disabled{opacity:.45;cursor:not-allowed;filter:none}'+'.tt-btn.soft{background:rgba(0,229,160,.12);color:#00e5a0;border-color:rgba(0,229,160,.35)}'+'.tt-btn.ghost{background:transparent;color:#e7fff6;border-color:rgba(120,150,140,.42)}'+'.tt-btn.ghost:hover{border-color:#00e5a0;color:#00e5a0;filter:none}'+'.tt-btn[aria-pressed="true"]{background:rgba(0,229,160,.2);border-color:#00e5a0;color:#9dffe3}'+'.tt-btn.sm{min-height:36px;padding:0 10px;font-size:11px}'+'.tt-sec{margin-top:16px}.tt-sec>h3{margin:0 0 8px;font-size:11px;letter-spacing:.28em;text-transform:uppercase;opacity:.75;font-weight:700}'+'.tt-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}'+'.tt-field{flex:1;min-width:0;min-height:40px;padding:8px 12px;border-radius:8px;border:1px solid rgba(120,150,140,.42);background:#06080d;color:#e7fff6;font:400 13px system-ui;outline:0}'+'.tt-field:focus{border-color:#00e5a0;box-shadow:0 0 0 3px rgba(0,229,160,.28)}'+'@media(pointer:coarse){.tt-btn,.tt-btn.sm{min-height:44px}}'+'@media(prefers-reduced-motion:reduce){.tt-intro{animation:none!important}}'+'</style>' +
      '<div class="tt-intro" style="text-align:center;padding:26px 8px;animation:ttin 1.6s ease both"><div style="font-size:34px">🐢</div>' +
      '<div style="font-family:Cinzel,serif;font-weight:900;font-size:clamp(22px,5vw,34px);letter-spacing:.14em;background:linear-gradient(120deg,#9dffe3,#fff 45%,#00e5a0);-webkit-background-clip:text;background-clip:text;color:transparent">TURTLE TUNES</div>' +
      '<div style="letter-spacing:.34em;font-size:11px;opacity:.8">BY SHADDAI AI</div></div>' +
      '<section class="tt-sec"><h3>Play</h3><div class="tt-row"><input data-tt="q" class="tt-field" placeholder="Search a song…" aria-label="Search a song">' +
      '<button data-tt="go" class="tt-btn">▶ Play</button><button data-tt="enqueue" class="tt-btn soft">+ Queue</button></div>' +
      '<div data-tt="card" role="status" style="min-height:24px;margin-top:8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>' +
      '<div class="tt-row" style="margin-top:6px"><input type="range" data-tt="progress" min="0" max="1000" value="0" aria-label="Seek" style="flex:1;min-width:0">' +
      '<span data-tt="time" style="font-size:12px;opacity:.85">0:00 / 0:00</span></div>' +
      '<div class="tt-row" style="margin-top:8px">' +
      '<button data-tt="prev" class="tt-btn ghost">⏮ Prev</button><button data-tt="back" class="tt-btn ghost">⏪ 10s</button>' +
      '<button data-tt="pause" class="tt-btn">⏸ Pause</button>' +
      '<button data-tt="fwd" class="tt-btn ghost">10s ⏩</button><button data-tt="next" class="tt-btn ghost">⏭ Next</button></div></section>' +
      '<section class="tt-sec"><div class="tt-row" style="justify-content:space-between"><h3 data-tt="queue-head" style="margin:0;font-size:11px;letter-spacing:.28em;text-transform:uppercase;opacity:.75">Queue is empty — search to play</h3>' +
      '<button data-tt="clear" class="tt-btn ghost sm">Clear</button></div><div data-tt="queue" aria-label="Queue"></div></section>' +
      '<section class="tt-sec"><h3>Modes</h3><div class="tt-row">' +
      '<button data-tt="repeat" class="tt-btn soft">🔁 Repeat: off</button>' +
      '<button data-tt="shuffle" class="tt-btn soft" aria-pressed="false">🔀 Shuffle: off</button>' +
      '<button data-tt="rate-btn" class="tt-btn soft" aria-label="Playback speed">⏩ 1×</button>' +
      '<button data-tt="sleep" class="tt-btn soft" aria-pressed="false">🌙 Sleep: off</button>' +
      '<button data-tt="mute" class="tt-btn ghost" aria-label="Mute" aria-pressed="false">🔊</button>' +
      '<label style="font-size:12px">Volume <input type="range" data-tt="vol" min="0" max="100" value="90" aria-label="Volume" style="width:90px;vertical-align:middle"></label></div></section>' +
      '<section class="tt-sec"><h3>Perform</h3><div class="tt-row">' +
      '<button data-tt="gest" class="tt-btn soft" aria-pressed="false">✋ Gestures</button>' +
      '<button data-tt="rec" class="tt-btn soft" aria-pressed="false">⏺ Record session</button></div>' +
      '<div data-tt="canvas-slot"></div>' +
      '<details style="opacity:.8;font-size:12px;margin-top:8px"><summary style="cursor:pointer">Gestures &amp; keys</summary>' +
      '<div style="margin-top:6px">Gestures: ✊ pause · 🖐 resume · ☝ next · 🤏 volume</div>' +
      '<div>Keys: Space pause · N/P track · J/L seek · M mute · T sleep timer</div></details></section>' +
      '<section class="tt-sec"><h3>Sample your file</h3>' +
      '<div data-tt="drop" style="border:1.5px dashed rgba(0,229,160,.45);border-radius:14px;padding:16px;text-align:center">🎛️ Drop your own <b>MP3 / WAV</b> here to sample it<input type="file" data-tt="file" accept="audio/mpeg,audio/wav,audio/x-wav,.mp3,.wav" aria-label="Choose an MP3 or WAV file to sample" style="display:block;margin:10px auto 0"></div>' +
      '<div data-tt="pads" style="display:grid;grid-template-columns:repeat(8,1fr);gap:6px;margin-top:10px"></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px;font-size:12px">' +
      '<label>Tempo <span data-tt="rate-val">1.00×</span><input type="range" data-tt="rate" min="50" max="200" value="100" style="width:100%"></label>' +
      '<label>Pitch <span data-tt="pitch-val">+0 st</span><input type="range" data-tt="pitch" min="-12" max="12" value="0" style="width:100%"></label>' +
      '<label>Filter <span data-tt="filter-val">18 kHz</span><input type="range" data-tt="filter" min="200" max="18000" value="18000" style="width:100%"></label>' +
      '<label>Echo <span data-tt="echo-val">0%</span><input type="range" data-tt="echo" min="0" max="80" value="0" style="width:100%"></label></div>' +
      '<label style="font-size:12px"><input type="checkbox" data-tt="loop"> Loop slice</label></section></div>';
    cardEl = root.querySelector('[data-tt="card"]'); queueEl = root.querySelector('[data-tt="queue"]'); queueHeadEl = root.querySelector('[data-tt="queue-head"]'); drawQueue(); // canvas is lazy now — no blank 640px box under the player
    var qEl = root.querySelector('[data-tt="q"]');
    function status(msg) { if (cardEl) cardEl.textContent = msg; }
    async function searchPlay() { // status feedback: searching / no results used to be silent
      var q = qEl.value, early = searchStatus(q, null);
      if (!q.trim()) { status(early); return; }
      status('Searching…');
      var tr = await play(q);
      if (!tr) status(searchStatus(q, []));
    }
    async function searchEnqueue() {
      var q = qEl.value; if (!q.trim()) { status(searchStatus(q, null)); return; }
      status('Searching…');
      var hits = await search(q);
      if (!hits.length) { status(searchStatus(q, hits)); return; }
      addToQueue(hits[0]); status('➕ Queued: ' + hits[0].name + ' — ' + hits[0].artist);
    }
    root.querySelector('[data-tt="go"]').onclick = searchPlay;
    root.querySelector('[data-tt="enqueue"]').onclick = searchEnqueue;
    root.querySelector('[data-tt="clear"]').onclick = function () { clearQueue(); };
    qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') searchPlay(); });
    root.setAttribute('tabindex', '0');
    root.addEventListener('keydown', function (e) {
      var t = e.target || {};
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || t.isContentEditable;
      var action = keyAction(e.key, { typing: typing, modifier: e.ctrlKey || e.metaKey || e.altKey });
      if (action && handleKey(action)) e.preventDefault(); // Space/arrows must not scroll or re-click a focused button
    });
    var pauseBtn = root.querySelector('[data-tt="pause"]'), volEl = root.querySelector('[data-tt="vol"]'), timeEl = root.querySelector('[data-tt="time"]');
    var progEl = root.querySelector('[data-tt="progress"]'), scrubbing = false;
    progEl.addEventListener('pointerdown', function () { scrubbing = true; });
    progEl.addEventListener('pointerup', function () { scrubbing = false; });
    progEl.oninput = function () { seekToFraction(this.value / 1000); };
    var transport = ['prev','back','pause','fwd','next'].map(function (n) { return root.querySelector('[data-tt="' + n + '"]'); });
    function syncControls() {
      pauseBtn.textContent = state.audio && state.audio.paused ? '▶ Resume' : '⏸ Pause';
      var idle = !state.queue.length; // no dead-looking live buttons before first play
      transport.forEach(function (b) { b.disabled = idle; }); progEl.disabled = idle;
      if (state.audio) { timeEl.textContent = formatTime(state.audio.currentTime) + ' / ' + formatTime(state.audio.duration);
        if (!scrubbing) progEl.value = Math.round(progressPercent(state.audio.currentTime, state.audio.duration) * 10); }
    }
    pauseBtn.onclick = function () { toggle(); syncControls(); };
    mountCleanup.push(on('play', syncControls), on('pause', syncControls), on('queue', syncControls));
    mountCleanup.push(on('volume', function (v) { volEl.value = Math.round(v * 100); })); // pinch gesture moves the slider too
    var syncId = setInterval(syncControls, 500);
    mountCleanup.push(function () { clearInterval(syncId); }); syncControls();
    volEl.oninput = function () { setVolume(this.value / 100); };
    var muteBtn = root.querySelector('[data-tt="mute"]');
    function syncMute() { muteBtn.textContent = state.muted || state.volume === 0 ? '🔇' : '🔊'; muteBtn.setAttribute('aria-label', state.muted ? 'Unmute' : 'Mute'); muteBtn.setAttribute('aria-pressed', String(!!state.muted)); }
    muteBtn.onclick = function () { toggleMute(); syncMute(); };
    mountCleanup.push(on('mute', syncMute), on('volume', syncMute)); syncMute();
    root.querySelector('[data-tt="back"]').onclick = function () { seekBy(-10); syncControls(); };
    root.querySelector('[data-tt="fwd"]').onclick = function () { seekBy(10); syncControls(); };
    root.querySelector('[data-tt="next"]').onclick = function () { next(); };
    root.querySelector('[data-tt="prev"]').onclick = function () { prev(); };
    var repeatBtn = root.querySelector('[data-tt="repeat"]'), shuffleBtn = root.querySelector('[data-tt="shuffle"]');
    function syncModes() { repeatBtn.textContent = '🔁 Repeat: ' + state.repeat; repeatBtn.setAttribute('aria-label', 'Repeat mode: ' + state.repeat); shuffleBtn.textContent = '🔀 Shuffle: ' + (state.shuffle ? 'on' : 'off'); shuffleBtn.setAttribute('aria-pressed', String(!!state.shuffle)); }
    repeatBtn.onclick = function () { setRepeat(); syncModes(); };
    shuffleBtn.onclick = function () { setShuffle(); syncModes(); };
    mountCleanup.push(on('repeat', syncModes), on('shuffle', syncModes)); syncModes();
    var rateBtn = root.querySelector('[data-tt="rate-btn"]');
    function syncRate() { rateBtn.textContent = '⏩ ' + state.rate + '×'; }
    rateBtn.onclick = function () { cycleRate(); syncRate(); };
    mountCleanup.push(on('rate', syncRate)); syncRate();
    var sleepBtn = root.querySelector('[data-tt="sleep"]');
    function syncSleep() { sleepBtn.textContent = '🌙 Sleep: ' + (state.sleepMinutes ? state.sleepMinutes + 'm' : 'off'); sleepBtn.setAttribute('aria-pressed', String(!!state.sleepMinutes)); }
    sleepBtn.onclick = function () { cycleSleepTimer(); syncSleep(); };
    mountCleanup.push(on('sleep', syncSleep)); syncSleep();
    var gestBtn = root.querySelector('[data-tt="gest"]');
    function syncGest() { var onNow = !!gestures.stream; gestBtn.textContent = onNow ? '✋ Gestures: on' : '✋ Gestures'; gestBtn.setAttribute('aria-pressed', String(onNow)); }
    gestBtn.onclick = async function () {
      if (gestures.stream) { gestures.stop(); syncGest(); return; }
      status('Starting camera…');
      if (await gestures.start()) { status('✋ Gestures on — ✊ pause · 🖐 resume · ☝ next'); }
      else status('Gesture camera unavailable — check camera permission');
      syncGest();
    }; syncGest();
    var recBtn = root.querySelector('[data-tt="rec"]');
    recBtn.onclick = async function () {
      if (record.rec) { var blob = await record.stop(); if (blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'turtle-tunes-session.' + (blob.type.indexOf('mp4') >= 0 ? 'mp4' : 'webm'); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); } recBtn.textContent = '⏺ Record session'; recBtn.setAttribute('aria-pressed', 'false'); }
      else if (record.start()) { recBtn.textContent = '⏹ Stop + download'; recBtn.setAttribute('aria-pressed', 'true'); }
      else status('Recording unavailable in this browser');
    };
    var drop = root.querySelector('[data-tt="drop"]'), pads = root.querySelector('[data-tt="pads"]');
    function buildPads() { pads.innerHTML = ''; for (var i = 0; i < 8; i++) { var b = document.createElement('button'); b.textContent = i + 1; b.className = 'tt-btn ghost'; b.setAttribute('aria-label', 'Play slice ' + (i + 1)); b.style.cssText = 'padding:14px 0;font-weight:700'; (function (n, btn) { btn.onclick = function () { sampler.playSlice(n, 8); Array.prototype.forEach.call(pads.children, function (c) { c.removeAttribute('aria-pressed'); }); btn.setAttribute('aria-pressed', 'true'); }; })(i, b); pads.appendChild(b); } }
    async function loadFile(f) { if (!f) return; if (!/\.(mp3|wav)$/i.test(f.name)) { cardEl.textContent = 'MP3 or WAV only 🐢'; return; } if (await sampler.load(f)) { cardEl.textContent = '🎛️ Sampling: ' + sampler.name; buildPads(); sampler.playSlice(0, 8); } else cardEl.textContent = 'Could not load that file — try another MP3/WAV'; }
    root.querySelector('[data-tt="file"]').onchange = function (e) { loadFile(e.target.files[0]); };
    ['dragover','dragenter'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.style.background = 'rgba(0,229,160,.12)'; }); });
    drop.addEventListener('dragleave', function () { drop.style.background = ''; });
    drop.addEventListener('drop', function (e) { e.preventDefault(); drop.style.background = ''; loadFile(e.dataTransfer.files[0]); });
    root.querySelector('[data-tt="rate"]').oninput = function () { sampler.rate = this.value / 100; root.querySelector('[data-tt="rate-val"]').textContent = sampler.rate.toFixed(2) + '×'; };
    root.querySelector('[data-tt="pitch"]').oninput = function () { sampler.pitch = +this.value; root.querySelector('[data-tt="pitch-val"]').textContent = (sampler.pitch > 0 ? '+' : '') + sampler.pitch + ' st'; };
    root.querySelector('[data-tt="filter"]').oninput = function () { sampler.filterHz = +this.value; root.querySelector('[data-tt="filter-val"]').textContent = sampler.filterHz >= 1000 ? (sampler.filterHz / 1000) + ' kHz' : sampler.filterHz + ' Hz'; };
    root.querySelector('[data-tt="echo"]').oninput = function () { sampler.delayMix = this.value / 100; root.querySelector('[data-tt="echo-val"]').textContent = this.value + '%'; };
    root.querySelector('[data-tt="loop"]').onchange = function () { sampler.loop = this.checked; if (!this.checked) sampler.stop(); };
    return api;
  }
  var api = { mount: mount, destroy: destroy, searchStatus: searchStatus, queueHeader: queueHeader, search: search, play: play, pause: pause, resume: resume, toggle: toggle,
    seek: seek, seekBy: seekBy, seekToFraction: seekToFraction, seekFraction: seekFraction, progressPercent: progressPercent, clampSeek: clampSeek, formatTime: formatTime, next: next, prev: prev,
    current: current, nextIndex: nextIndex, prevIndex: prevIndex, queueLabel: queueLabel, playIndex: playIndex, queueAfterRemove: queueAfterRemove, removeFromQueue: removeFromQueue, queueAfterMove: queueAfterMove, moveInQueue: moveInQueue, clearQueue: clearQueue, isPlayableTrack: isPlayableTrack, queueAfterAdd: queueAfterAdd, addToQueue: addToQueue, skipDecision: skipDecision, setRepeat: setRepeat, setShuffle: setShuffle,
    repeat: function () { return state.repeat; }, shuffle: function () { return state.shuffle; }, queue: function () { return state.queue.slice(); }, state: stateSnapshot, playerState: playerState, setVolume: setVolume, clampVolume: clampVolume, toggleMute: toggleMute,
    volume: function () { return state.volume; }, muted: function () { return state.muted; },
    setRate: setRate, cycleRate: cycleRate, clampRate: clampRate, nextRate: nextRate, rate: function () { return state.rate; }, setSleepTimer: setSleepTimer, cycleSleepTimer: cycleSleepTimer, sleepTimer: sleepTimer, sleepDelayMs: sleepDelayMs, nextSleepMinutes: nextSleepMinutes, keyAction: keyAction,
    on: on, off: off, gestures: gestures, record: record, sampler: sampler, clampSamplerSettings: clampSamplerSettings, sliceTimes: sliceTimes, sliceAt: sliceAt, classifyGesture: classifyGesture, pickRecorderMime: pickRecorderMime, version: '1.29.0' };
  global.TurtleTunes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api; // node tests
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () { if (document.querySelector('#turtle-tunes')) mount('#turtle-tunes'); });
})(typeof window !== 'undefined' ? window : globalThis);
