# Turtle Tunes — embed + agent API

## Drop into any Shaddai page (one script)
```html
<div id="turtle-tunes"></div>
<script src="/turtle-tunes.js"></script>
```
Auto-mounts. Or `TurtleTunes.mount('#my-div')`.

Visitors get a grouped player (Play / Queue / Modes / Perform / Sample your
file; SH-UI buttons — the vanilla design system in
IzzoSol/shaddai-design-studio `sh-ui/`, inlined scoped so the embed stays
one file; 40px targets, 44px on coarse pointers, focus rings,
aria-pressed toggles, reduced-motion intro): search + play + **+ Queue**
(Deezer/iTunes previews, Enter to search; Searching…/No-results status
instead of silent failure) with a
clickable queue list (current track highlighted — every search hit is
pickable, not just the first; ↑/↓ reorder rows — the playing track keeps
playing wherever it lands — and ✕ removes a row, removing the playing track
 hands over to its replacement),
prev/⏪10s/pause-resume toggle/10s⏩/next, repeat off/all/one + shuffle
(repeat-one only loops natural track end — manual Next still advances;
shuffle never immediately repeats the current track; a broken/dead preview
URL auto-skips to the next track, capped so an all-broken queue stops
instead of looping — autoplay-policy blocks never skip; Prev restarts the
track when >3s in and wraps to the last track under repeat-all), live time readout + scrub-able progress bar (drag to seek), playback-speed button (1×→1.25×→1.5×→2×→0.75×, pitch preserved, junk rate values keep the current speed), 🌙 sleep timer (off→15→30→60m button, pauses playback + sampler on elapse, 0 cancels, junk values keep an armed timer, clamped to 8h), volume slider + mute toggle
(pinch gesture moves the slider too; junk volume values keep the current
level instead of muting, unmute restores the previous level), keyboard shortcuts when the player is focused (Space/K pause-resume, N/P next/prev, J/L or ←/→ seek 10s, ↑/↓ volume, M mute, R repeat, S shuffle, . speed, T sleep timer — never while typing in search or with Ctrl/Cmd/Alt) + lock-screen MediaSession controls, hand-gesture
control (✊ pause · 🖐 resume · ☝ next · 🤏 volume; MediaPipe Hands via CDN,
fail-soft without camera; junk/partial landmark frames classify as no
gesture instead of throwing inside the MediaPipe callback), and ⏺ session recording (animated canvas
visualizer with live levels + audio → downloadable `.webm`, or `.mp4` where
that's what the browser records; repeatable — the WebAudio source node is
cached, fail-soft without MediaRecorder).

## Agent API (browser / Muse / Shaddai agents)
```js
await TurtleTunes.search('daft punk')   // -> [track]
await TurtleTunes.play('get lucky')     // or play(trackObject)
TurtleTunes.pause(); TurtleTunes.toggle(); TurtleTunes.seek(12); TurtleTunes.seekBy(-10); TurtleTunes.seekToFraction(0.5) // junk seek/seekBy values are null no-ops, never a restart to 0; numeric inputs accept only a real number or numeric string — arrays/objects/blank strings/Symbols are junk everywhere (setVolume([]) keeps the level, never mutes; no pure helper throws on junk, live-stream Infinity duration reads 0:00, never 'Infinity:NaN')
TurtleTunes.next(); TurtleTunes.prev(); TurtleTunes.setVolume(0.5); TurtleTunes.toggleMute()
TurtleTunes.setRate(1.5); TurtleTunes.cycleRate(); TurtleTunes.rate() // 0.5x-2x
TurtleTunes.setSleepTimer(30); TurtleTunes.sleepTimer() // {minutes, remainingSeconds} or null; setSleepTimer(0) cancels, junk keeps an armed timer and emits nothing; 'sleep' event {minutes} / {minutes:null, elapsed:true}
TurtleTunes.setRepeat('all'); TurtleTunes.setRepeat(); /* cycles */ TurtleTunes.setShuffle(true) // junk mode/shuffle values are no-ops keeping the current mode (setShuffle('false') never turns shuffle on); no-arg setRepeat/setShuffle cycle/toggle
TurtleTunes.current(); TurtleTunes.queue(); TurtleTunes.playIndex(2) // play queue row; junk indexes (null/''/true) are null no-ops, never coerced to track 0/1
TurtleTunes.state() // {playing,pos,queueLength,current,time,duration,progress,repeat,shuffle,volume,muted,rate} — duration/progress null when unknown, never 0/Infinity
TurtleTunes.removeFromQueue(2); TurtleTunes.moveInQueue(3, 1); TurtleTunes.clearQueue() // clear keeps current track
TurtleTunes.addToQueue(track); TurtleTunes.addToQueue(track, { next: true }) // enqueue / play-next, no interruption; junk tracks are null no-ops; only boolean next:true inserts play-next ({next:'false'} appends)
TurtleTunes.on('play'|'pause'|'gesture'|'record'|'search', fn) // -> unsubscribe fn; or TurtleTunes.off(event, fn). Junk handlers are rejected, never stored; any string event name works, including '__proto__'/'constructor' (null-prototype listener map, never throws)
TurtleTunes.destroy() // unmount: clears sync interval + mount subscriptions, stops gestures, empties the root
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

Sampler: drag-drop MP3/WAV onto the embed, 8 chop pads, tempo/pitch/filter/echo/loop (Web Audio, fail-soft). Agents: `TurtleTunes.sampler.set({rate,pitch,filterHz,delayMix,loop})` clamps to the slider ranges (rate 0.5–2×, pitch ±12 st, filter 200 Hz–18 kHz, echo 0–0.8); junk values keep the current setting and only those five keys are accepted, so a bad call cannot poison playback or wipe the loaded sample. `sampler.playSlice(i)` only plays a real in-range slice index (0–7 for the 8 pads); junk/out-of-range indexes are a `false` no-op instead of playing the whole file, and `sliceAt(duration, i, slices)` exposes that check to agents. Sampler audio routes through the recording analyser when one exists, so recorded sampler sessions are not silent. Cinematic 'Turtle Tunes by Shaddai AI' intro on mount. Gesture approach mirrors IzzoSol/TurtleTunez (Vite+MediaPipe gesture synth, 2026-11-09) — that full app stays standalone; the embed reuses the same MediaPipe Hands route in vanilla JS rather than copying the Vite app into this site.
