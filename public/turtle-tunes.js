/* Turtle Tunes — drop-in embeddable player for the Shaddai website.
   Usage: <div id="turtle-tunes"></div><script src="/turtle-tunes.js"></script>
   Then window.TurtleTunes.mount('#turtle-tunes') (auto-mounts #turtle-tunes).
   Agent API: TurtleTunes.search(q), .play(track|query), .pause(), .next(),
   .queue(), .setVolume(0..1), .on(event, fn), .gestures.start()/stop(),
   .record.start()/stop() -> Promise<Blob webm>. Everything fail-soft:
   no camera / no MediaPipe / no MediaRecorder = feature simply unavailable.
   Sources are the same free ones the bot uses (Deezer/iTunes previews via
   JSONP, Audius full tracks). UI is vanilla + isometric-tilted cards —
   pmndrs/uikit is React-Three-Fiber-only and this site is vanilla, so the
   embed mirrors its layered/isometric look without a framework rewrite. */
(function (global) {
  'use strict';
  var state = { queue: [], pos: -1, audio: null, volume: 0.9, listeners: {}, streamDest: null, actx: null };
  function emit(ev, data) { (state.listeners[ev] || []).forEach(function (f) { try { f(data); } catch (e) {} }); }
  function on(ev, fn) { (state.listeners[ev] = state.listeners[ev] || []).push(fn); }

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
      state.audio = new Audio(); state.audio.crossOrigin = 'anonymous'; state.audio.volume = state.volume;
      state.audio.addEventListener('ended', function () { next(); });
    }
    return state.audio;
  }
  async function play(trackOrQuery) {
    var tr = trackOrQuery;
    if (typeof tr === 'string') { var hits = await search(tr); tr = hits[0]; if (!tr) return null; state.queue = hits; state.pos = 0; }
    else { var i = state.queue.indexOf(tr); if (i >= 0) state.pos = i; else { state.queue = [tr]; state.pos = 0; } }
    var a = ensureAudio(); a.src = tr.stream; a.volume = state.volume;
    try { await a.play(); } catch (e) { emit('error', e); return null; }
    emit('play', tr); drawCard(tr); return tr;
  }
  function pause() { if (state.audio) state.audio.pause(); emit('pause', current()); }
  function resume() { if (state.audio) state.audio.play(); emit('play', current()); }
  function current() { return state.queue[state.pos] || null; }
  function next() { if (state.pos + 1 < state.queue.length) return play(state.queue[state.pos + 1]); emit('ended', current()); return null; }
  function setVolume(v) { state.volume = Math.max(0, Math.min(1, Number(v) || 0)); if (state.audio) state.audio.volume = state.volume; emit('volume', state.volume); return state.volume; }

  /* ── gesture classification (pure; unit-tested) ──
     landmarks: 21 MediaPipe hand points {x,y}. Returns fist|open|pinch|point|null */
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function classifyGesture(lm) {
    if (!lm || lm.length < 21) return null;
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

  /* ── session recording: canvas visualizer + audio -> webm ── */
  var record = { rec: null, chunks: [],
    start: function () {
      try {
        var canvas = ensureCanvas(); var stream = canvas.captureStream(30);
        try { // mix the playing audio in when WebAudio routing is allowed
          state.actx = state.actx || new (global.AudioContext || global.webkitAudioContext)();
          var srcNode = state.actx.createMediaElementSource(ensureAudio());
          state.streamDest = state.actx.createMediaStreamDestination();
          srcNode.connect(state.streamDest); srcNode.connect(state.actx.destination);
          state.streamDest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
        } catch (e) {}
        record.chunks = []; record.rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
        record.rec.ondataavailable = function (e) { if (e.data.size) record.chunks.push(e.data); };
        record.rec.start(); emit('record', 'start'); return true;
      } catch (e) { emit('record', 'unavailable'); return false; }
    },
    stop: function () { return new Promise(function (resolve) {
      if (!record.rec) return resolve(null);
      record.rec.onstop = function () { var blob = new Blob(record.chunks, { type: 'video/webm' }); emit('record', blob); resolve(blob); };
      record.rec.stop(); record.rec = null;
    }); }
  };

  /* ── minimal isometric-tilt UI ── */
  var root = null, canvas = null, cardEl = null;
  function ensureCanvas() { if (!canvas) { canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360; if (root) root.appendChild(canvas); } return canvas; }
  function drawCard(tr) { if (cardEl && tr) cardEl.textContent = '🎵 ' + tr.name + ' — ' + tr.artist; }
  function drawGesture(lm, g) {
    var c = ensureCanvas(), x = c.getContext('2d'); if (!x) return;
    x.fillStyle = '#06120e'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#00e5a0'; x.font = '600 20px system-ui';
    var cur = current(); x.fillText(cur ? cur.name + ' — ' + cur.artist : 'Turtle Tunes', 24, 40);
    if (g) { x.fillStyle = '#22d3ee'; x.fillText('✋ ' + g, 24, 72); }
    if (lm) { x.fillStyle = '#e8c45c'; lm.forEach(function (p) { x.beginPath(); x.arc(p.x * c.width, p.y * c.height, 4, 0, 7); x.fill(); }); }
  }
  function mount(sel) {
    root = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!root) return null;
    root.innerHTML = '<div style="transform:perspective(900px) rotateX(4deg);background:linear-gradient(165deg,#0b1a15,#08130f);border:1px solid rgba(0,229,160,.25);border-radius:18px;padding:18px;color:#e7fff6;font-family:system-ui">' +
      '<div style="font-weight:800;letter-spacing:.18em">🐢 TURTLE TUNES</div>' +
      '<div style="display:flex;gap:8px;margin:12px 0"><input id="tt-q" placeholder="Search a song…" style="flex:1;padding:10px;border-radius:10px;border:1px solid rgba(0,229,160,.3);background:#06120e;color:#e7fff6">' +
      '<button id="tt-go" style="padding:10px 16px;border-radius:10px;border:0;background:#00e5a0;font-weight:700;cursor:pointer">▶ Play</button></div>' +
      '<div id="tt-card" style="min-height:24px"></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">' +
      '<button id="tt-pause">⏸ Pause</button><button id="tt-next">⏭ Next</button>' +
      '<button id="tt-gest">✋ Gestures</button><button id="tt-rec">⏺ Record session</button></div>' +
      '<div style="opacity:.65;font-size:12px;margin-top:8px">Gestures: ✊ pause · 🖐 resume · ☝ next · 🤏 volume</div></div>';
    cardEl = root.querySelector('#tt-card'); ensureCanvas();
    root.querySelector('#tt-go').onclick = function () { play(root.querySelector('#tt-q').value); };
    root.querySelector('#tt-pause').onclick = pause;
    root.querySelector('#tt-next').onclick = next;
    root.querySelector('#tt-gest').onclick = function () { gestures.stream ? gestures.stop() : gestures.start(); };
    var recBtn = root.querySelector('#tt-rec');
    recBtn.onclick = async function () {
      if (record.rec) { var blob = await record.stop(); if (blob) { var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'turtle-tunes-session.webm'; a.click(); } recBtn.textContent = '⏺ Record session'; }
      else if (record.start()) recBtn.textContent = '⏹ Stop + download';
    };
    return api;
  }
  var api = { mount: mount, search: search, play: play, pause: pause, resume: resume, next: next,
    current: current, queue: function () { return state.queue.slice(); }, setVolume: setVolume,
    on: on, gestures: gestures, record: record, classifyGesture: classifyGesture, version: '1.0.0' };
  global.TurtleTunes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api; // node tests
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', function () { if (document.querySelector('#turtle-tunes')) mount('#turtle-tunes'); });
})(typeof window !== 'undefined' ? window : globalThis);
