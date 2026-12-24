# Turtle Tunes — embed + agent API

## Drop into any Shaddai page (one script)
```html
<div id="turtle-tunes"></div>
<script src="/turtle-tunes.js"></script>
```
Auto-mounts. Or `TurtleTunes.mount('#my-div')`.

Visitors get: search + play (Deezer/iTunes previews), pause/next, hand-gesture
control (✊ pause · 🖐 resume · ☝ next · 🤏 volume; MediaPipe Hands via CDN,
fail-soft without camera), and ⏺ session recording (canvas visualizer +
audio → downloadable `.webm`, fail-soft without MediaRecorder).

## Agent API (browser / Muse / Shaddai agents)
```js
await TurtleTunes.search('daft punk')   // -> [track]
await TurtleTunes.play('get lucky')     // or play(trackObject)
TurtleTunes.pause(); TurtleTunes.next(); TurtleTunes.setVolume(0.5)
TurtleTunes.current(); TurtleTunes.queue()
TurtleTunes.on('play'|'pause'|'gesture'|'record'|'search', fn)
await TurtleTunes.gestures.start()      // false if unavailable
TurtleTunes.record.start(); const blob = await TurtleTunes.record.stop()
```

## Server API (read-only, no keys; LASTFM_API_KEY optional)
Mount: `app.use('/api/turtle-tunes', require('./backend/lib/turtle-tunes-api').router())`
- `GET /api/turtle-tunes/search?q=...`
- `GET /api/turtle-tunes/similar?artist=...&title=...`
- `GET /api/turtle-tunes/album?q=...`
- `GET /api/turtle-tunes/about?artist=...`

Note on "ISO UI": the supplied repo list contains pmndrs/uikit (React Three
Fiber UI). The Shaddai site is vanilla HTML/JS with no React/R3F, so the embed
mirrors the isometric/layered look in vanilla instead of forcing a framework
rewrite into the site. If a React surface lands later, uikit is the route.

Sampler: drag-drop MP3/WAV onto the embed, 8 chop pads, tempo/pitch/filter/echo/loop (Web Audio, fail-soft). Cinematic 'Turtle Tunes by Shaddai AI' intro on mount. Gesture approach mirrors IzzoSol/TurtleTunez (Vite+MediaPipe gesture synth, 2026-11-09) — that full app stays standalone; the embed reuses the same MediaPipe Hands route in vanilla JS rather than copying the Vite app into this site.
