/* world-train-v2.js — SHADDAI's own maglev trainset, built in code (no download, no licence strings).
 * Double-ended bullet maglev: 2 nose cars + 2 mid cars + gangways, ≈95 m, in METRES with length along +Z and the
 * base at y = 0 — the same convention world-transit.js setTrainModel() expects for a GLB (it rotates + scales by U).
 *   const train = window.buildMaglevTrainV2({ THREE });            // → THREE.Group
 *   transit.setTrainModel(train, train.userData.lengthM, 1);        // one trainset per track
 *   train.userData.emissiveMats → hand to _v4Sky.addEmissive for the day/night ramp
 *   train.userData.seats        → [{x,y,z,kind,yaw,car,ax,az,pilot?}] seat points (metres, model space); kind =
 *                                  'standard' (2+2 rows) | 'lounge' (sofas facing across the car) | 'bar' (window-counter
 *                                  stools) | 'pilot' (cockpit, view only); yaw = facing (0 = +Z); ax/az = aisle spot to stand up to
 *   train.userData.doors        → [{z, side, car}] door centres; door panels are meshes with userData.doorIdx (slide open)
 *   train.userData.floors       → [{min,max}] walkable floor boxes (floor height = min.y): cabins, cockpits, gangways
 *   train.userData.colliders    → [{min,max}] solid interior boxes: side walls (door gaps), end walls, seats, tables, counters
 *   train.userData.cabin        → { floorY, halfW, A, doorW, cars } (world-transit.js walks the player inside, train-local)
 * Car 3 (second mid car) is the LOUNGE + WINDOW-BAR car; the others are 2+2 standard rows; each nose has a pilot seat.
 * Body: one smooth lofted skin per car (superellipse cross-section), material bands picked per quad — pearl body,
 * dark glass window band with pillars, smoked-gold doors, emerald light line, headlights, gold nose tip, obsidian skirt.
 */
(function () {
  'use strict';
  var N = 40;            // cross-section points
  var EXP = 3.2;         // superellipse exponent (2 = ellipse, higher = boxier)
  var A = 1.75, B = 1.85;            // half width / half height (m) → 3.5 m wide, 3.7 m tall body
  var BOTTOM = 0.55;                 // body underside above the guideway (the skirt fills below)
  var YC = BOTTOM + B;               // body centre height
  var NOSE_CAR = 26, NOSE_LEN = 11, MID_CAR = 20, GANG = 1.0;
  var PITCH = 2.4, GLASS = 1.9;      // window pitch / glass width along Z (pillar = PITCH - GLASS)
  var DOOR_W = 1.6;
  var FLOOR = BOTTOM + 0.39, IW = 1.45, COCK = 2.6, PASS = 0.55;   // floor top, cabin inner half-width, cockpit depth, gangway half-width

  var PROFILE = [];
  for (var k = 0; k < N; k++) {
    var th = k / N * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
    PROFILE.push([Math.sign(c) * Math.pow(Math.abs(c), 2 / EXP), Math.sign(s) * Math.pow(Math.abs(s), 2 / EXP)]);
  }

  // material slots
  var BODY = 0, GLASSM = 1, DOOR = 2, LINE = 3, LAMP = 4, GOLD = 5, SKIRT = 6;

  function bandOf(xn, yn) {
    if (yn < -0.72) return SKIRT;
    if (yn > -0.32 && yn < -0.12) return LINE;
    if (yn > 0.06 && yn < 0.6 && Math.abs(xn) > 0.3) return GLASSM;
    return BODY;
  }

  // loft: sections [{z, sx, sy, yc, t}] (t = nose param 0..1, or -1 for straight body); pick(band, xn, yn, sec) → slot
  function loft(THREE, sections, pick, capStart, capEnd) {
    var pos = [], groups = [[], [], [], [], [], [], []];
    sections.forEach(function (S) {
      PROFILE.forEach(function (p) { pos.push(p[0] * A * S.sx, S.yc + p[1] * B * S.sy, S.z); });
    });
    for (var i = 0; i < sections.length - 1; i++) {
      var s0 = sections[i], s1 = sections[i + 1], mid = { z: (s0.z + s1.z) / 2, t: (s0.t + s1.t) / 2, car: s0.car };
      for (var k = 0; k < N; k++) {
        var k1 = (k + 1) % N, xn = (PROFILE[k][0] + PROFILE[k1][0]) / 2, yn = (PROFILE[k][1] + PROFILE[k1][1]) / 2;
        var slot = pick(bandOf(xn, yn), xn, yn, mid); if (slot < 0) continue;   // -1 = open (door opening)
        var a = i * N + k, b = i * N + k1, c = (i + 1) * N + k, d = (i + 1) * N + k1;
        groups[slot].push(a, b, c, b, d, c);   // outward-facing (profile is CCW seen from +Z)
      }
    }
    function cap(sec, idx, flip, slot) {   // fan to the section centre
      var ci = pos.length / 3; pos.push(0, sec.yc, sec.z);
      for (var k = 0; k < N; k++) { var a = idx * N + k, b = idx * N + (k + 1) % N; if (flip) groups[slot].push(ci, b, a); else groups[slot].push(ci, a, b); }
    }
    if (capStart) cap(sections[0], 0, true, capStart.slot);
    if (capEnd) cap(sections[sections.length - 1], sections.length - 1, false, capEnd.slot);
    var g = new THREE.BufferGeometry(), index = [];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    groups.forEach(function (list, slot) { if (list.length) { g.addGroup(index.length, list.length, slot); Array.prototype.push.apply(index, list); } });
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  function straight(z0, z1, car, step) {
    var out = [], n = Math.max(1, Math.ceil((z1 - z0) / step));
    for (var i = 0; i <= n; i++) out.push({ z: z0 + (z1 - z0) * i / n, sx: 1, sy: 1, yc: YC, t: -1, car: car });
    return out;
  }
  // nose from zBase (full section) to the tip at zBase + dir*NOSE_LEN; bottom stays flat, the roof sweeps down
  function nose(zBase, dir, car) {
    var out = [], n = 28;
    for (var i = 0; i <= n; i++) {
      var t = Math.min(0.997, Math.pow(i / n, 0.85));
      var sx = Math.pow(1 - Math.pow(t, 2.4), 0.5), sy = Math.pow(1 - Math.pow(t, 1.5), 0.95);
      out.push({ z: zBase + dir * NOSE_LEN * t, sx: sx, sy: sy, yc: BOTTOM + B * sy, t: t, car: car });
    }
    return dir > 0 ? out : out.reverse();
  }

  // ── train ticker data (crypto / stocks / news) ─────────────────────────────────────────────
  // Reuses the repo's existing free backend paths (backend/markets-routes.js). Honesty rules:
  // LIVE only while the last successful fetch is inside the source's fresh window; STALE keeps the
  // last real values with their fetch time; UNAVAILABLE shows no numbers at all. A 429 stops that
  // source for the session. Nothing here ever invents a price or a headline.
  var TICKER_SOURCES = {
    crypto: { path: '/api/markets/tickers?ids=btc,eth,sol', source: 'CoinGecko', freshMs: 120000, ttlMs: 60000,
      pick: function (j) { return ((j && j.tickers) || []).filter(function (t) { return ['BTC', 'ETH', 'SOL'].indexOf(t.symbol) >= 0 && typeof t.price === 'number' && isFinite(t.price); }).map(function (t) { return { symbol: t.symbol, price: t.price, change: (typeof t.change24h === 'number' && isFinite(t.change24h)) ? t.change24h : null }; }); } },
    stocks: { path: '/api/markets/stocks', source: 'Yahoo Finance', freshMs: 360000, ttlMs: 300000,
      pick: function (j) { var want = ['SPY', 'QQQ', 'AAPL', 'NVDA', 'MSFT']; return ((j && j.data) || []).filter(function (t) { return want.indexOf(t.symbol) >= 0 && typeof t.price === 'number' && isFinite(t.price); }).map(function (t) { return { symbol: t.symbol, price: t.price, change: (typeof t.changePct === 'number' && isFinite(t.changePct)) ? t.changePct : null }; }); } },
    news: { path: '/api/news/crypto', source: 'Cointelegraph', freshMs: 600000, ttlMs: 300000,
      pick: function (j) { return ((j && j.news) || []).filter(function (n) { return n && n.title; }).slice(0, 6).map(function (n) { return { title: String(n.title), date: n.date || '' }; }); } }
  };
  function tickerTime(ms) { if (!ms) return '--:--'; var d = new Date(ms); function p(n) { return (n < 10 ? '0' : '') + n; } return p(d.getHours()) + ':' + p(d.getMinutes()); }
  function tickerPrice(v) { if (typeof v !== 'number' || !isFinite(v)) return '—'; return '$' + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)); }
  function tickerChange(v) { if (typeof v !== 'number' || !isFinite(v)) return ''; return ' ' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function createTrainTicker(opts) {
    opts = opts || {};
    var fetchFn = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    var nowFn = opts.now || function () { return Date.now(); };
    var base = String(opts.base != null ? opts.base : ((typeof window !== 'undefined' && window.SHADDAI_API_BASE) || '')).replace(/\/$/, '');
    var settings = { enabled: true, crypto: true, stocks: true, news: true };
    var S = {}, lastCheck = 0;
    Object.keys(TICKER_SOURCES).forEach(function (k) { S[k] = { items: [], fetchedAt: 0, lastOk: false, error: null, stopped: false, nextAt: 0, failures: 0, loading: false }; });
    function sourceState(k, now) {
      var s = S[k]; if (!s.items.length) return 'unavailable';
      return (s.lastOk && now - s.fetchedAt <= TICKER_SOURCES[k].freshMs) ? 'live' : 'stale';
    }
    function refreshSource(k, now) {
      var F = TICKER_SOURCES[k], s = S[k];
      if (!fetchFn || s.stopped || s.loading || now < s.nextAt) return Promise.resolve(false);
      if (s.fetchedAt && now - s.fetchedAt < F.ttlMs && s.lastOk) return Promise.resolve(false);
      s.loading = true;
      return Promise.resolve().then(function () { return fetchFn(base + F.path, { cache: 'no-store' }); }).then(function (r) {
        if (r && r.status === 429) { s.stopped = true; s.lastOk = false; s.error = 'rate limited (429)'; s.nextAt = Infinity; return false; }
        if (!r || !r.ok) throw new Error('http ' + (r && r.status));
        return r.json();
      }).then(function (j) {
        if (s.stopped) return false;
        if (!j || j.ok === false) throw new Error('not ok');
        var items = F.pick(j);
        if (!items.length) throw new Error('empty response');
        s.items = items; s.fetchedAt = now; s.lastOk = true; s.error = null; s.failures = 0; s.nextAt = now + F.ttlMs; return true;
      }).catch(function (e) {
        if (s.stopped) return false;
        s.lastOk = false; s.error = String((e && e.message) || e); s.failures++;
        s.nextAt = now + Math.min(300000, 30000 * Math.pow(2, s.failures - 1)); return false;
      }).then(function (v) { s.loading = false; return v; });
    }
    function refresh(now) {
      now = now == null ? nowFn() : now;
      if (!settings.enabled) return Promise.resolve(false);
      return Promise.all(Object.keys(TICKER_SOURCES).filter(function (k) { return settings[k]; }).map(function (k) { return refreshSource(k, now); })).then(function () { return true; });
    }
    function snapshot(now) {
      now = now == null ? nowFn() : now;
      var sources = {}, segments = [], anyData = false, allLive = settings.enabled, at = 0;
      Object.keys(TICKER_SOURCES).forEach(function (k) {
        var st = sourceState(k, now), s = S[k];
        sources[k] = { state: st, at: s.fetchedAt, error: s.error, stopped: s.stopped, items: s.items.slice() };
        if (!settings[k]) return;
        if (s.items.length) { anyData = true; at = Math.max(at, s.fetchedAt); }
        if (st !== 'live') allLive = false;
        if (k === 'news') s.items.slice(0, 3).forEach(function (n) { segments.push('NEWS · ' + n.title); });
        else s.items.forEach(function (t) { segments.push(t.symbol + ' ' + tickerPrice(t.price) + tickerChange(t.change)); });
      });
      var state = !settings.enabled ? 'off' : (allLive ? 'live' : (anyData ? 'stale' : 'unavailable'));
      var label = state === 'off' ? 'TICKER OFF' : state === 'live' ? 'LIVE' : state === 'stale' ? 'STALE' : 'UNAVAILABLE';
      return { state: state, label: label, at: at, settings: { enabled: settings.enabled, crypto: settings.crypto, stocks: settings.stocks, news: settings.news }, sources: sources, segments: segments,
        text: settings.enabled ? (label + (at ? ' ' + tickerTime(at) : '') + ' · CoinGecko / Yahoo / Cointelegraph' + (segments.length ? '  ◆  ' + segments.join('  ◆  ') : '  ◆  waiting for data')) : 'TICKER OFF' };
    }
    return {
      refresh: refresh, snapshot: snapshot,
      update: function (now) { now = now == null ? nowFn() : now; if (now - lastCheck >= 5000) { lastCheck = now; refresh(now); } return snapshot(now); },
      setSettings: function (patch) { if (patch) Object.keys(settings).forEach(function (k) { if (patch[k] != null) settings[k] = !!patch[k]; }); return snapshot(); },
      cycleMode: function () {
        var mode = !settings.enabled ? 'off' : (settings.crypto && settings.stocks && settings.news) ? 'all' : settings.crypto ? 'crypto' : settings.stocks ? 'stocks' : 'news';
        var next = { all: 'crypto', crypto: 'stocks', stocks: 'news', news: 'off', off: 'all' }[mode];
        settings.enabled = next !== 'off'; settings.crypto = next === 'all' || next === 'crypto'; settings.stocks = next === 'all' || next === 'stocks'; settings.news = next === 'all' || next === 'news';
        return next;
      },
      _state: S
    };
  }
  // corridor door collision: a closed (or still-opening) door blocks its doorway; fully open passes.
  function corridorSolid(doors, x, z, pr) {
    if (!doors) return false; pr = pr || 0;
    for (var i = 0; i < doors.length; i++) { var d = doors[i]; if (d.open < 0.75 && Math.abs(x) < PASS + pr && Math.abs(z - d.z) < 0.16 + pr) return true; }
    return false;
  }
  // one geometry from several boxes (seat enrichment without extra instanced meshes)
  function mergedBoxes(THREE, parts) {
    var pos = [], nor = [], uv = [];
    parts.forEach(function (p) {
      var g = new THREE.BoxGeometry(p[0], p[1], p[2]).toNonIndexed(); g.translate(p[3] || 0, p[4] || 0, p[5] || 0);
      pos.push.apply(pos, g.attributes.position.array); nor.push.apply(nor, g.attributes.normal.array); uv.push.apply(uv, g.attributes.uv.array); g.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return geo;
  }
  // finish loop R2 2026-11-30: merged boxes whose parts may sample a sub-rect of the shared
  // canvas (part = [w,h,d,x,y,z,u0,v0,u1,v1]; UV rect optional, default full face), so door
  // hardware proud of the slab reads in its own finish (gold / dark kick band) inside the same
  // mesh — no new draws, doorIdx slide behaviour unchanged.
  function mergedBoxesUV(THREE, parts) {
    var pos = [], nor = [], uv = [];
    parts.forEach(function (p) {
      var g = new THREE.BoxGeometry(p[0], p[1], p[2]).toNonIndexed(); g.translate(p[3] || 0, p[4] || 0, p[5] || 0);
      pos.push.apply(pos, g.attributes.position.array); nor.push.apply(nor, g.attributes.normal.array);
      var ga = g.attributes.uv.array, u0 = p[6] || 0, v0 = p[7] || 0, u1 = p[8] == null ? 1 : p[8], v1 = p[9] == null ? 1 : p[9];
      for (var i = 0; i < ga.length; i += 2) uv.push(u0 + ga[i] * (u1 - u0), v0 + ga[i + 1] * (v1 - v0));
      g.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return geo;
  }

  window.buildMaglevTrainV2 = function (opts) {
    var THREE = opts.THREE, P = opts.palette || {};
    var M = [
      new THREE.MeshStandardMaterial({ color: P.body || 0xeef1f4, metalness: 0.55, roughness: 0.22, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: P.glass || 0x0b1a1f, metalness: 0.45, roughness: 0.12, transparent: true, opacity: 0.3, depthWrite: false }),   // clearer from inside: the view out reads while riding
      new THREE.MeshStandardMaterial({ color: P.door || 0x2a2416, metalness: 0.85, roughness: 0.12, emissive: P.doorGlow || 0xe8c45c, emissiveIntensity: 0.12 }),
      new THREE.MeshStandardMaterial({ color: 0x03150d, emissive: P.line || 0x00ff9c, emissiveIntensity: 2.2, roughness: 0.4 }),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4fbff, emissiveIntensity: 3.0, roughness: 0.2 }),
      new THREE.MeshStandardMaterial({ color: P.gold || 0xe8c45c, metalness: 0.95, roughness: 0.18 }),
      new THREE.MeshStandardMaterial({ color: P.skirt || 0x06080b, metalness: 0.6, roughness: 0.35 })
    ];
    var under = new THREE.MeshStandardMaterial({ color: 0x02100a, emissive: P.line || 0x00ff9c, emissiveIntensity: 1.6 });
    var cabinLight = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffe6bd, emissiveIntensity: 1.6 });   // warmer cabin glow
    var seatM = new THREE.MeshStandardMaterial({ color: P.seat || 0x232b36, roughness: 0.75 });
    var floorM = new THREE.MeshStandardMaterial({ color: 0x1b2027, roughness: 0.8 });
    // interior upgrade (visual only — seat points/colliders unchanged): two-tone cushions, pearl ceiling, aisle runner
    var cushionM = new THREE.MeshStandardMaterial({ color: P.cushion || 0x166b4a, roughness: 0.82, metalness: 0.04, emissive: 0x0b3524, emissiveIntensity: 0.22 });   // finish loop 2026-11-30: faint emerald lift so seat backs/pads read in cabin shadow (same strapM precedent; no new lights)
    var trimM = new THREE.MeshStandardMaterial({ color: P.gold || 0xe8c45c, metalness: 0.85, roughness: 0.3 });
    var ceilM = new THREE.MeshStandardMaterial({ color: 0xf2e9d8, metalness: 0.25, roughness: 0.55, side: THREE.DoubleSide });
    var runnerM = new THREE.MeshStandardMaterial({ color: 0x11402f, roughness: 0.95 });
    var sillM = new THREE.MeshStandardMaterial({ color: 0x2a2416, metalness: 0.7, roughness: 0.35 });
    var strapM = new THREE.MeshStandardMaterial({ color: 0xd9b26c, metalness: 0.35, roughness: 0.45, emissive: 0x7a5a1e, emissiveIntensity: 0.22 });   // light warm strap: reads against dark glass + pearl ceiling at any angle (was near-black sillM)
    var partM = new THREE.MeshStandardMaterial({ color: 0xf2e9d8, metalness: 0.15, roughness: 0.5, emissive: 0xffe6bd, emissiveIntensity: 0.07, side: THREE.DoubleSide });   // gangway partition: warm pearl, both faces read in shadow
    // ticker surfaces: one shared canvas texture for the ceiling bands, one for the corridor terminals.
    // Canvas is browser-only; in Node (tests) the bands fall back to a plain dark material and the
    // data controller still runs headless.
    function makeCanvas(w, h) { if (typeof document === 'undefined' || !document.createElement) return null; var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    var tickerCanvas = makeCanvas(8192, 96), termCanvas = makeCanvas(800, 640);   // 8192: the full ALL-mode text (~430 chars) fits one canvas copy, so the scroll seam never clips a headline
    var tickerTex = tickerCanvas ? new THREE.CanvasTexture(tickerCanvas) : null;
    if (tickerTex) { tickerTex.wrapS = THREE.RepeatWrapping; tickerTex.anisotropy = 4; }
    var termTex = termCanvas ? new THREE.CanvasTexture(termCanvas) : null;
    var tickerM = new THREE.MeshBasicMaterial(tickerTex ? { map: tickerTex } : { color: 0x06110c });
    var termM = new THREE.MeshBasicMaterial(termTex ? { map: termTex } : { color: 0x06110c });
    // finish loop 2026-11-30 (frame rework): baked three-tone canvas detail so seat backs and
    // corridor door panels stop reading as flat slabs — shade/side/top tones + seam lines on
    // the cushion cloth, brushed bronze + inset lines on the door panels. Same geometry,
    // same materials count, zero new triangles or draws; Node fallback keeps the flat colours.
    var cushionCanvas = makeCanvas(256, 256);
    if (cushionCanvas) {
      var ccx = cushionCanvas.getContext('2d');
      ccx.fillStyle = '#1d7a52'; ccx.fillRect(0, 0, 256, 256);
      ccx.fillStyle = '#2a9668'; ccx.fillRect(0, 0, 256, 70);            // top tone
      ccx.fillStyle = '#145c3c'; ccx.fillRect(0, 196, 256, 60);          // shade tone
      ccx.fillStyle = 'rgba(232,196,92,0.5)'; ccx.fillRect(0, 68, 256, 3);   // gold seam under the headrest band
      ccx.fillStyle = 'rgba(6,40,24,0.65)'; ccx.fillRect(82, 0, 4, 256); ccx.fillRect(170, 0, 4, 256); ccx.fillRect(0, 150, 256, 4);
      ccx.fillStyle = 'rgba(255,255,255,0.08)'; ccx.fillRect(86, 0, 3, 256); ccx.fillRect(174, 0, 3, 256);
      var cushionTex = new THREE.CanvasTexture(cushionCanvas); cushionTex.colorSpace = THREE.SRGBColorSpace; cushionTex.anisotropy = 4;
      cushionM.map = cushionTex; cushionM.color.set(0xffffff); cushionM.needsUpdate = true;
    }
    var doorPanelM = M[DOOR].clone();
    var doorCanvas = makeCanvas(256, 256);
    if (doorCanvas) {
      var dcx = doorCanvas.getContext('2d');
      dcx.fillStyle = '#7a5f1e'; dcx.fillRect(0, 0, 256, 256);
      dcx.fillStyle = '#96762a'; dcx.fillRect(0, 0, 256, 46);
      dcx.fillStyle = '#5c4714'; dcx.fillRect(0, 216, 256, 40);
      for (var bs = 0; bs < 40; bs++) { dcx.fillStyle = bs % 2 ? 'rgba(255,230,160,0.07)' : 'rgba(40,28,4,0.09)'; dcx.fillRect((bs * 37) % 256, 0, 3, 256); }
      // finish loop R2: bevelled frame depth — light falls top-left, shadow bottom-right on the
      // outer frame, reversed on the recessed inner fields, so the panel reads stepped at close
      // range; the same canvas rides as bumpMap for real light response on the bevel lines.
      dcx.fillStyle = 'rgba(255,233,168,0.85)'; dcx.fillRect(24, 28, 208, 4); dcx.fillRect(24, 28, 4, 200);
      dcx.fillStyle = 'rgba(24,16,2,0.8)'; dcx.fillRect(24, 224, 208, 4); dcx.fillRect(228, 28, 4, 200);
      dcx.fillStyle = 'rgba(24,16,2,0.65)'; dcx.fillRect(38, 42, 180, 3); dcx.fillRect(38, 42, 3, 172);
      dcx.fillStyle = 'rgba(255,233,168,0.5)'; dcx.fillRect(38, 211, 180, 3); dcx.fillRect(215, 42, 3, 172);
      dcx.fillStyle = 'rgba(24,16,2,0.45)'; dcx.fillRect(38, 124, 180, 3);   // mid rail shadow between the two inset fields
      dcx.fillStyle = 'rgba(255,233,168,0.35)'; dcx.fillRect(38, 127, 180, 2);
      dcx.fillStyle = 'rgba(20,12,0,0.55)'; dcx.fillRect(30, 96, 10, 64); dcx.fillRect(216, 96, 10, 64);   // handle recess shadows under the geometry pull bar (symmetric: canvas mirrors per side)
      dcx.fillStyle = '#e8c45c'; dcx.fillRect(24, 214, 208, 3);   // kick plate top edge
      dcx.fillStyle = '#241a04'; dcx.fillRect(24, 218, 208, 34);
      for (var dsc = 0; dsc < 8; dsc++) { dcx.fillStyle = 'rgba(255,230,160,0.16)'; dcx.fillRect(30 + (dsc * 53) % 190, 224 + (dsc * 7) % 22, 26, 2); }   // kick scuffs
      dcx.fillStyle = '#c9a24a'; [[34, 226], [222, 226], [34, 244], [222, 244]].forEach(function (sp) { dcx.beginPath(); dcx.arc(sp[0], sp[1], 3, 0, 7); dcx.fill(); });   // kick screws
      var doorTex = new THREE.CanvasTexture(doorCanvas); doorTex.colorSpace = THREE.SRGBColorSpace; doorTex.anisotropy = 4;
      doorPanelM.map = doorTex; doorPanelM.bumpMap = doorTex; doorPanelM.bumpScale = 0.6; doorPanelM.color.set(0xffffff); doorPanelM.needsUpdate = true;
    }
    // door/window pass 2026-11-30: exterior door panels get a finished face — gold frame
    // border, framed glazing field (the real glass inset mesh rides on top), kick plate.
    // Finish loop R2: bevelled frame + recessed fields, diagonal glazing reflection, screwed
    // kick plate and handle recesses in canvas, bump-mapped; proud kick/handle hardware rides
    // in the panel geometry below (mergedBoxesUV), same mesh, same draws.
    var extDoorM = M[DOOR].clone();
    var extDoorCanvas = makeCanvas(256, 512);
    if (extDoorCanvas) {
      var ecx = extDoorCanvas.getContext('2d');
      ecx.fillStyle = '#6e5518'; ecx.fillRect(0, 0, 256, 512);
      ecx.fillStyle = '#8a6c22'; ecx.fillRect(0, 0, 256, 60);
      ecx.fillStyle = '#4c3a0e'; ecx.fillRect(0, 452, 256, 60);
      for (var eb = 0; eb < 36; eb++) { ecx.fillStyle = eb % 2 ? 'rgba(255,230,160,0.06)' : 'rgba(40,28,4,0.08)'; ecx.fillRect((eb * 41) % 256, 0, 3, 512); }
      ecx.strokeStyle = '#e8c45c'; ecx.lineWidth = 6; ecx.strokeRect(10, 10, 236, 492);
      ecx.fillStyle = 'rgba(255,240,190,0.9)'; ecx.fillRect(13, 13, 230, 3); ecx.fillRect(13, 13, 3, 486);   // frame bevel highlight (top/left)
      ecx.fillStyle = 'rgba(20,12,0,0.75)'; ecx.fillRect(13, 496, 230, 3); ecx.fillRect(240, 13, 3, 486);   // frame bevel shadow (bottom/right)
      ecx.fillStyle = 'rgba(20,12,0,0.6)'; ecx.fillRect(24, 24, 208, 3); ecx.fillRect(24, 24, 3, 464);      // recess shadow
      ecx.fillStyle = 'rgba(255,233,168,0.45)'; ecx.fillRect(24, 485, 208, 3); ecx.fillRect(229, 24, 3, 464);
      ecx.fillStyle = '#0b2a33'; ecx.fillRect(48, 96, 160, 168);                       // glazing field behind the glass inset
      ecx.fillStyle = 'rgba(6,20,28,0.85)'; ecx.fillRect(48, 222, 160, 42);            // glazing bottom shade
      ecx.save(); ecx.beginPath(); ecx.rect(48, 96, 160, 168); ecx.clip();             // diagonal reflection streak across the glazing
      ecx.fillStyle = 'rgba(190,235,255,0.4)'; ecx.beginPath(); ecx.moveTo(70, 264); ecx.lineTo(150, 96); ecx.lineTo(196, 96); ecx.lineTo(116, 264); ecx.closePath(); ecx.fill();
      ecx.fillStyle = 'rgba(190,235,255,0.18)'; ecx.beginPath(); ecx.moveTo(150, 264); ecx.lineTo(208, 140); ecx.lineTo(226, 140); ecx.lineTo(172, 264); ecx.closePath(); ecx.fill();
      ecx.restore();
      ecx.fillStyle = 'rgba(220,245,255,0.55)'; ecx.fillRect(48, 96, 160, 4);          // glazing top edge light
      ecx.strokeStyle = '#e8c45c'; ecx.lineWidth = 7; ecx.strokeRect(44, 92, 168, 176);
      ecx.fillStyle = 'rgba(255,240,190,0.85)'; ecx.fillRect(44, 92, 168, 3); ecx.fillRect(44, 92, 3, 176);   // glazing frame bevel highlight
      ecx.fillStyle = 'rgba(20,12,0,0.7)'; ecx.fillRect(44, 265, 168, 3); ecx.fillRect(209, 92, 3, 176);
      ecx.fillStyle = 'rgba(20,12,0,0.5)'; ecx.fillRect(40, 292, 176, 3);              // lower field recess (top shadow)
      ecx.fillStyle = 'rgba(255,233,168,0.4)'; ecx.fillRect(40, 430, 176, 3); ecx.fillRect(40, 292, 3, 141); ecx.fillStyle = 'rgba(20,12,0,0.45)'; ecx.fillRect(213, 292, 3, 141);
      ecx.fillStyle = 'rgba(16,10,0,0.6)'; ecx.fillRect(20, 226, 12, 128); ecx.fillRect(224, 226, 12, 128);   // handle recess shadows (symmetric)
      ecx.fillStyle = '#e8c45c'; ecx.fillRect(22, 446, 212, 5);
      ecx.fillStyle = '#2a1f06'; ecx.fillRect(22, 452, 212, 38);
      for (var esc = 0; esc < 9; esc++) { ecx.fillStyle = 'rgba(255,230,160,0.15)'; ecx.fillRect(28 + (esc * 47) % 180, 458 + (esc * 5) % 26, 30, 2); }   // kick scuffs
      ecx.fillStyle = '#c9a24a'; [[32, 460], [224, 460], [32, 482], [224, 482]].forEach(function (sp) { ecx.beginPath(); ecx.arc(sp[0], sp[1], 3, 0, 7); ecx.fill(); });   // kick screws
      var extDoorTex = new THREE.CanvasTexture(extDoorCanvas); extDoorTex.colorSpace = THREE.SRGBColorSpace; extDoorTex.anisotropy = 4;
      extDoorM.map = extDoorTex; extDoorM.bumpMap = extDoorTex; extDoorM.bumpScale = 0.6; extDoorM.color.set(0xffffff); extDoorM.needsUpdate = true;
    }
    var tickerCtl = createTrainTicker(opts.ticker || {});
    var tickerBands = [], tickerOffset = 0, tickerDrawn = '';
    function drawTicker(snap) {
      if (!tickerCanvas) return;
      var ctx = tickerCanvas.getContext('2d'), W = tickerCanvas.width, H = tickerCanvas.height;
      ctx.fillStyle = '#04120b'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#00ff9c'; ctx.fillRect(0, 0, W, 4); ctx.fillRect(0, H - 4, W, 4);
      ctx.textBaseline = 'middle';
      var text = snap.text + '  ◆  ';
      var fs = 46; ctx.font = '600 ' + fs + 'px system-ui, sans-serif';
      var _m = ctx.measureText ? ctx.measureText(text) : null, tw = (_m && _m.width) || 0;
      while (ctx.measureText && tw > W - 32 && fs > 28) { fs -= 2; ctx.font = '600 ' + fs + 'px system-ui, sans-serif'; var _m2 = ctx.measureText(text); tw = (_m2 && _m2.width) || 0; }   // shrink-to-fit: one full copy always fits, the wrap never shows a clipped seam
      ctx.fillStyle = snap.state === 'live' ? '#d8ffe9' : snap.state === 'stale' ? '#ffe9b8' : '#9fb3a8';
      ctx.fillText(text, 16, H / 2 + 2);
      if (tw + 16 < W) ctx.fillText(text, 16 + tw, H / 2 + 2);   // second copy so the wrap scroll never shows a blank gap
      if (tickerTex) tickerTex.needsUpdate = true;
    }
    function drawTerminal(snap) {
      if (!termCanvas) return;
      var ctx = termCanvas.getContext('2d'), W = termCanvas.width, H = termCanvas.height;
      var stateCol = snap.state === 'live' ? '#00ff9c' : snap.state === 'stale' ? '#e8c45c' : '#9fb3a8';
      ctx.fillStyle = '#04120b'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#00ff9c'; ctx.lineWidth = 4; ctx.strokeRect(4, 4, W - 8, H - 8);
      ctx.textBaseline = 'top'; ctx.textAlign = 'left';
      ctx.fillStyle = '#e8c45c'; ctx.font = '700 34px system-ui, sans-serif'; ctx.fillText('SHADDAI TICKER', 28, 20);
      // status pill: the honesty state is the largest secondary read on the terminal
      var pillText = snap.label + (snap.at ? ' ' + tickerTime(snap.at) : '');
      ctx.fillStyle = snap.state === 'live' ? '#063d28' : snap.state === 'stale' ? '#3d2f06' : '#1d2521';
      ctx.fillRect(W - 286, 18, 258, 50); ctx.strokeStyle = stateCol; ctx.lineWidth = 3; ctx.strokeRect(W - 286, 18, 258, 50);
      ctx.fillStyle = stateCol; ctx.font = '700 27px system-ui, sans-serif';
      if (ctx.measureText) { var _pm = ctx.measureText(pillText), pw = (_pm && _pm.width) || 0; if (pw > 242) ctx.font = '700 ' + Math.max(18, Math.floor(27 * 242 / pw)) + 'px system-ui, sans-serif'; }   // pill text always fits its pill
      ctx.textAlign = 'center'; ctx.fillText(pillText, W - 157, 28); ctx.textAlign = 'left';
      ctx.fillStyle = '#b7d8c6'; ctx.font = '600 21px system-ui, sans-serif'; ctx.fillText('CoinGecko · Yahoo Finance · Cointelegraph', 28, 76);   // mobile readability 2026-11-30: source line up from 19px muted
      // finish loop 2026-11-30: fit-to-canvas layout — measure the enabled sections first and
      // scale row pitch/fonts so a full feed (3 crypto + 5 stocks + 2-line headline + column
      // headers) can never collide with the footer bar. Data shown is unchanged.
      var footTop = H - 52, yTop = 116, scale = 1;
      (function fitTerminal() {
        var need = 0, anyPrice = false;
        ['crypto', 'stocks', 'news'].forEach(function (k) {
          if (!snap.settings[k]) return;
          var src = snap.sources[k];
          need += 38;   // section header + rule (mobile readability 2026-11-30: tighter chrome, larger type)
          if (!src.items.length) need += 36;
          else if (k === 'news') need += 2 * 30 + 6;
          else { need += Math.min(5, src.items.length) * 32 + 10; anyPrice = true; }
        });
        if (anyPrice) need += 24;   // one SYMBOL/PRICE/24H header row
        var avail = footTop - yTop;
        if (need > avail) scale = Math.max(0.72, avail / need);
      })();
      var y = yTop, colHeadDone = false;
      function fs(px, weight) { return (weight || '400') + ' ' + Math.max(18, Math.round(px * scale)) + 'px system-ui, sans-serif'; }   // mobile readability: no terminal text under 18px on canvas
      function wrapNews(text) {
        var words = String(text || '').split(/\s+/).filter(Boolean), lines = [], line = '';
        words.forEach(function (word) {
          var next = line ? line + ' ' + word : word;
          if (ctx.measureText && ctx.measureText(next).width > W - 56 && line) { lines.push(line); line = word; } else line = next;
        });
        if (line) lines.push(line);
        if (lines.length > 2) { lines = lines.slice(0, 2); lines[1] = lines[1].replace(/\s+\S*$/, '') + '…'; }
        return lines;
      }
      function rows(k, title) {
        if (!snap.settings[k]) return;
        var src = snap.sources[k], srcCol = src.state === 'live' ? '#00ff9c' : src.state === 'stale' ? '#e8c45c' : '#9fb3a8';
        ctx.fillStyle = srcCol; ctx.fillRect(28, y + Math.round(6 * scale), 10, 10);   // per-source state dot, same colour as its LIVE/STALE text
        ctx.fillStyle = '#7ee8bb'; ctx.font = fs(25, '700'); ctx.fillText(title, 48, y);
        ctx.fillStyle = srcCol; ctx.font = fs(23, '700'); ctx.textAlign = 'right';
        ctx.fillText(src.state.toUpperCase() + (src.at ? ' ' + tickerTime(src.at) : ''), W - 28, y + 1); ctx.textAlign = 'left';
        y += Math.round(30 * scale); ctx.fillStyle = 'rgba(126,232,187,0.4)'; ctx.fillRect(28, y, W - 56, 2); y += Math.round(8 * scale);
        var items = src.items;
        if (!items.length) { ctx.fillStyle = '#b7d8c6'; ctx.font = fs(25); ctx.fillText(src.stopped ? 'UNAVAILABLE — rate limited (429), stopped' : 'UNAVAILABLE — no data', 28, y); y += Math.round(36 * scale); return; }
        if (k === 'news') {
          ctx.fillStyle = '#dfe7ee'; ctx.font = fs(25);
          wrapNews(items[0].title).forEach(function (line) { ctx.fillText(line, 28, y); y += Math.round(30 * scale); });
          y += Math.round(6 * scale); return;
        }
        if (!colHeadDone) {   // column headers once, above the first price section
          colHeadDone = true;
          ctx.fillStyle = '#b7d8c6'; ctx.font = fs(20, '700'); ctx.fillText('SYMBOL', 28, y);
          ctx.textAlign = 'right'; ctx.fillText('PRICE', 566, y); ctx.fillText('24H', W - 28, y); ctx.textAlign = 'left';
          y += Math.round(24 * scale);
        }
        items.slice(0, 5).forEach(function (it) {
          ctx.fillStyle = '#ffffff'; ctx.font = fs(26, '700'); ctx.fillText(it.symbol, 28, y);
          ctx.font = fs(26); ctx.textAlign = 'right'; ctx.fillText(tickerPrice(it.price), 566, y);
          ctx.fillStyle = (typeof it.change !== 'number' || !isFinite(it.change)) ? '#b7d8c6' : it.change >= 0 ? '#00ff9c' : '#ff7a8a';
          ctx.font = fs(26, '700'); ctx.fillText(tickerChange(it.change).trim() || '—', W - 28, y); ctx.textAlign = 'left';
          y += Math.round(32 * scale);
        });
        y += Math.round(10 * scale);
      }
      rows('crypto', 'CRYPTO'); rows('stocks', 'STOCKS'); rows('news', 'NEWS');
      var modeName = !snap.settings.enabled ? 'OFF' : (snap.settings.crypto && snap.settings.stocks && snap.settings.news) ? 'ALL' : snap.settings.crypto ? 'CRYPTO' : snap.settings.stocks ? 'STOCKS' : 'NEWS';
      ctx.fillStyle = '#0a2418'; ctx.fillRect(16, footTop, W - 32, 40); ctx.strokeStyle = 'rgba(0,255,156,0.5)'; ctx.lineWidth = 2; ctx.strokeRect(16, footTop, W - 32, 40);   // footer key bar: the mode hint reads as a terminal control strip
      ctx.fillStyle = '#cfe8da'; ctx.font = '700 22px system-ui, sans-serif'; ctx.fillText('Mode: ' + modeName + ' · E here cycles ticker mode', 28, footTop + 8);   // mobile readability: footer hint bold + brighter
      if (termTex) termTex.needsUpdate = true;
    }
    function tickerRefreshDraw() {
      var snap = tickerCtl.snapshot();
      var sig = snap.text + '|' + snap.state;
      if (sig !== tickerDrawn) { tickerDrawn = sig; drawTicker(snap); drawTerminal(snap); }
      tickerBands.forEach(function (b) { b.visible = snap.settings.enabled; });
      return snap;
    }

    var root = new THREE.Group(); root.name = 'SHADDAI_Maglev_v2';
    var seats = [], doors = [], floors = [], colliders = [], tables = [], corridorDoors = [], terminals = [];
    function bx(x0, y0, z0, x1, y1, z1) { return { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } }; }

    // car layout along Z, centred on 0
    var cars = [{ len: NOSE_CAR, nose: -1 }, { len: MID_CAR }, { len: MID_CAR }, { len: NOSE_CAR, nose: 1 }];
    var total = cars.reduce(function (s, c) { return s + c.len; }, 0) + GANG * (cars.length - 1), z = -total / 2;
    cars.forEach(function (c, ci) { c.z0 = z; c.z1 = z + c.len; z = c.z1 + GANG; c.i = ci; });
    cars[2].lounge = true;   // lounge sofas + window bar

    function doorSpans(c) {
      var body0 = c.nose < 0 ? c.z0 + NOSE_LEN : c.z0, body1 = c.nose > 0 ? c.z1 - NOSE_LEN : c.z1, L = body1 - body0;
      return c.nose ? [c.nose < 0 ? body0 + 2 : body1 - 2] : [body0 + L * 0.18, body1 - L * 0.18];
    }

    cars.forEach(function (c) {
      var spans = doorSpans(c);
      spans.forEach(function (dz) { doors.push({ z: dz, side: 1, car: c.i }, { z: dz, side: -1, car: c.i }); });
      var secs;
      if (c.nose < 0) secs = nose(c.z0 + NOSE_LEN, -1, c.i).concat(straight(c.z0 + NOSE_LEN, c.z1, c.i, 0.3).slice(1));
      else if (c.nose > 0) secs = straight(c.z0, c.z1 - NOSE_LEN, c.i, 0.3).concat(nose(c.z1 - NOSE_LEN, 1, c.i).slice(1));
      else secs = straight(c.z0, c.z1, c.i, 0.3);
      var geo = loft(THREE, secs, function (band, xn, yn, q) {
        if (q.t >= 0) {                                  // nose zone
          if (q.t > 0.94) return GOLD;
          if (q.t > 0.78 && q.t < 0.92 && yn > -0.35 && yn < 0.05 && Math.abs(xn) > 0.3) return LAMP;
          if (q.t > 0.12 && q.t < 0.6 && yn > 0.18) return GLASSM;      // wraparound cockpit canopy
          return band === GLASSM ? BODY : band;
        }
        var inDoor = spans.some(function (dz) { return Math.abs(q.z - dz) < DOOR_W / 2; });
        if (inDoor && Math.abs(xn) > 0.55 && yn > -0.72 && yn < 0.62) return -1;           // door opening (panel mesh fills it)
        if (inDoor && Math.abs(xn) > 0.55 && yn > -0.9 && yn <= -0.72) return DOOR;         // smoked-gold kick plate
        if (band === GLASSM) { var u = ((q.z - c.z0) % PITCH + PITCH) % PITCH; return u < GLASS ? GLASSM : BODY; }
        return band;
      }, c.nose < 0 ? { slot: GOLD } : null, c.nose > 0 ? { slot: GOLD } : null);   // gangway ends stay open (partitions below)
      var skin = new THREE.Mesh(geo, M); skin.castShadow = true; skin.receiveShadow = true; root.add(skin);

      // levitation skirt + emerald underglow (full car minus the nose sweep)
      var s0 = c.nose < 0 ? c.z0 + NOSE_LEN * 0.55 : c.z0, s1 = c.nose > 0 ? c.z1 - NOSE_LEN * 0.55 : c.z1, sl = s1 - s0;
      var skirt = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.5, sl), M[SKIRT]); skirt.position.set(0, 0.3, (s0 + s1) / 2); root.add(skirt);
      var glow = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.04, sl * 0.96), under); glow.position.set(0, 0.04, (s0 + s1) / 2); root.add(glow);
      // exterior polish (visual only): gold roof spine + emerald door-threshold step lights
      var spine = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, sl * 0.92), M[GOLD]); spine.position.set(0, YC + B - 0.015, (s0 + s1) / 2); root.add(spine);
      spans.forEach(function (dz) { [-1, 1].forEach(function (sd) {
        var th = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, DOOR_W), M[LINE]); th.position.set(sd * (A - 0.03), FLOOR - 0.01, dz); root.add(th);
      }); });

      // cabin: floor (incl. cockpit), ceiling light strip, walkable floor box + wall colliders with door gaps
      var cz0 = c.nose < 0 ? c.z0 + NOSE_LEN : c.z0, cz1 = c.nose > 0 ? c.z1 - NOSE_LEN : c.z1;
      var fz0 = c.nose < 0 ? cz0 - COCK : cz0, fz1 = c.nose > 0 ? cz1 + COCK : cz1, b0 = cz0 + 0.6, b1 = cz1 - 0.6;
      var floor = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.08, fz1 - fz0), floorM); floor.position.set(0, FLOOR - 0.04, (fz0 + fz1) / 2); root.add(floor);
      var strip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, b1 - b0), cabinLight); strip.position.set(0, YC + B * 0.78, (b0 + b1) / 2); root.add(strip);
      // interior upgrade: aisle runner + floor edge lights (visual only; runner half-width 0.35 < seat collider inner edge 0.37)
      var runner = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.015, b1 - b0), runnerM); runner.position.set(0, FLOOR + 0.008, (b0 + b1) / 2); root.add(runner);
      [-1, 1].forEach(function (sd) { var rl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.017, b1 - b0), trimM); rl.position.set(sd * 0.355, FLOOR + 0.009, (b0 + b1) / 2); root.add(rl); });   // gold aisle guide lines (visual only)
      [-1, 1].forEach(function (sd) {
        var edge = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, b1 - b0), M[LINE]); edge.position.set(sd * (IW - 0.05), FLOOR + 0.006, (b0 + b1) / 2); root.add(edge);
        // window sill rail under the glass band + top rail (glass band sits ~1.57 m above the floor)
        var sill = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, b1 - b0), sillM); sill.position.set(sd * (IW - 0.03), FLOOR + 1.52, (b0 + b1) / 2); root.add(sill);
        var rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, b1 - b0), trimM); rail.position.set(sd * (IW - 0.025), FLOOR + 2.28, (b0 + b1) / 2); root.add(rail);
      });
      // ceiling panel + side light strips (panel underside 2.32 m above floor, clear of the 2.3 m walkable box)
      var ceil = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.04, b1 - b0), ceilM); ceil.position.set(0, FLOOR + 2.34, (b0 + b1) / 2); root.add(ceil);
      [-1, 1].forEach(function (sd) {
        var cs = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, b1 - b0), cabinLight); cs.position.set(sd * 1.05, FLOOR + 2.31, (b0 + b1) / 2); root.add(cs);
      });
      // ticker band: a slim scrolling strip above each window line, readable from the seats (visual only)
      [-1, 1].forEach(function (sd) {
        var frame = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.26, b1 - b0), sillM); frame.position.set(sd * (IW - 0.018), FLOOR + 2.17, (b0 + b1) / 2); root.add(frame);
        var band = new THREE.Mesh(new THREE.PlaneGeometry(b1 - b0, 0.2), tickerM);
        band.position.set(sd * (IW - 0.035), FLOOR + 2.17, (b0 + b1) / 2); band.rotation.y = sd > 0 ? -Math.PI / 2 : Math.PI / 2;
        band.name = 'train-ticker'; band.userData = { trainLive: true, tickerBand: true }; root.add(band); tickerBands.push(band);
      });
      // interior polish (visual only): gold grab rails over the aisle + door stanchions (clear of seat rows: doors exclude seats +-1.3 m)
      [-1, 1].forEach(function (sd) {
        var gr = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, b1 - b0), trimM); gr.position.set(sd * 0.55, FLOOR + 2.06, (b0 + b1) / 2); root.add(gr);
        for (var sz2 = b0 + 0.9; sz2 < b1 - 0.4; sz2 += 1.5) { if (spans.some(function (dz) { return Math.abs(sz2 - dz) < 1.0; })) continue; var strap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.025), strapM); strap.position.set(sd * 0.55, FLOOR + 1.92, sz2); root.add(strap); var grip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.05), trimM); grip.position.set(sd * 0.55, FLOOR + 1.795, sz2); root.add(grip); }   // hanging handles for standing riders (strap top still meets the rail at 2.05; gold grip bar reads edge-on)
      });
      spans.forEach(function (dz) { [-0.95, 0.95].forEach(function (off) { [-1, 1].forEach(function (sd) {
        var st2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.06, 0.04), trimM); st2.position.set(sd * 1.32, FLOOR + 1.03, dz + off); root.add(st2);
      }); }); });
      spans.forEach(function (dz) { [-1, 1].forEach(function (sd) {
        var hd = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, DOOR_W), M[LINE]); hd.position.set(sd * (IW - 0.02), FLOOR + 2.3, dz); root.add(hd);   // emerald door header: boarding transition read
      }); });
      floors.push(bx(-IW, FLOOR, fz0, IW, FLOOR + 2.3, fz1));
      [-1, 1].forEach(function (sd) {
        var zs = fz0, x0 = sd > 0 ? IW : -IW - 0.4, x1 = sd > 0 ? IW + 0.4 : -IW;
        spans.forEach(function (dz) { colliders.push(bx(x0, FLOOR, zs, x1, FLOOR + 2.4, dz - DOOR_W / 2)); zs = dz + DOOR_W / 2; });
        colliders.push(bx(x0, FLOOR, zs, x1, FLOOR + 2.4, fz1));
        if (c.nose <= 0) colliders.push(bx(sd > 0 ? PASS : -IW - 0.4, FLOOR, c.z1 - 0.12, sd > 0 ? IW + 0.4 : -PASS, FLOOR + 2.4, c.z1 + 0.02));   // end walls beside the gangway
        if (c.nose >= 0) colliders.push(bx(sd > 0 ? PASS : -IW - 0.4, FLOOR, c.z0 - 0.02, sd > 0 ? IW + 0.4 : -PASS, FLOOR + 2.4, c.z0 + 0.12));
      });
      if (c.lounge) {
        // LOUNGE (front half): 3-seat sofas against each wall facing across the car, a low table in front of each
        var mid = (cz0 + cz1) / 2, zl = spans[0] + DOOR_W / 2 + 0.5;
        for (var k = 0; k < 2; k++) {
          var zc = zl + 1.05 + k * 2.5;
          [-1, 1].forEach(function (sd) {
            for (var j = -1; j <= 1; j++) seats.push({ x: sd * 1.1, y: FLOOR + 0.42, z: zc + j * 0.7, kind: 'lounge', yaw: -sd * Math.PI / 2, car: c.i, ax: sd * 0.2, az: zc + j * 0.7 });
            colliders.push(bx(sd > 0 ? 0.8 : -IW, FLOOR, zc - 1.05, sd > 0 ? IW : -0.8, FLOOR + 1.0, zc + 1.05));
            colliders.push(bx(sd > 0 ? 0.5 : -0.8, FLOOR, zc - 0.7, sd > 0 ? 0.8 : -0.5, FLOOR + 0.45, zc + 0.7));
            tables.push({ x: sd * 0.65, z: zc, w: 0.3, d: 1.4, h: 0.45 });
          });
        }
        // WINDOW BAR (back half): a counter along each window, stools facing out at the view
        var zb0 = mid + 0.3, zb1 = spans[1] - DOOR_W / 2 - 0.5;
        [-1, 1].forEach(function (sd) {
          colliders.push(bx(sd > 0 ? 1.15 : -IW, FLOOR, zb0, sd > 0 ? IW : -1.15, FLOOR + 1.05, zb1));
          tables.push({ x: sd * 1.3, z: (zb0 + zb1) / 2, w: 0.3, d: zb1 - zb0, h: 1.05 });
          for (var sz = zb0 + 0.4; sz < zb1 - 0.2; sz += 0.8) {
            seats.push({ x: sd * 0.8, y: FLOOR + 0.75, z: sz, kind: 'bar', yaw: sd * Math.PI / 2, car: c.i, ax: sd * 0.3, az: sz });
            colliders.push(bx(sd * 0.8 - 0.18, FLOOR, sz - 0.18, sd * 0.8 + 0.18, FLOOR + 0.8, sz + 0.18));
          }
        });
      } else {
        // STANDARD: 2 + aisle + 2 rows between the doors, facing +Z
        for (var sz = b0 + 0.6; sz < b1 - 0.4; sz += 1.1) {
          if (spans.some(function (dz) { return Math.abs(sz - dz) < DOOR_W / 2 + 0.5; })) continue;
          [-1.15, -0.62, 0.62, 1.15].forEach(function (sx) { seats.push({ x: sx, y: FLOOR + 0.45, z: sz, kind: 'standard', yaw: 0, car: c.i, ax: 0, az: sz }); });
          colliders.push(bx(0.37, FLOOR, sz - 0.3, IW, FLOOR + 1.2, sz + 0.26), bx(-IW, FLOOR, sz - 0.3, -0.37, FLOOR + 1.2, sz + 0.26));
        }
      }
      // pilot seat + console in each cockpit (view only), facing its nose
      if (c.nose) {
        var pz = c.nose > 0 ? cz1 + 1.6 : cz0 - 1.6, fz = c.nose > 0 ? fz1 : fz0;
        seats.push({ x: 0, y: FLOOR + 0.45, z: pz, kind: 'pilot', pilot: true, yaw: c.nose > 0 ? 0 : Math.PI, car: c.i, ax: 0, az: pz - c.nose * 1.0 });
        colliders.push(bx(-0.32, FLOOR, pz - 0.32, 0.32, FLOOR + 1.2, pz + 0.32));
        colliders.push(bx(-IW, FLOOR, Math.min(fz, fz - c.nose * 0.45), IW, FLOOR + 1.0, Math.max(fz, fz - c.nose * 0.45)));
        tables.push({ x: 0, z: fz - c.nose * 0.225, w: 2.4, d: 0.45, h: 0.9, lit: true });
      }
    });

    // gangways: walkable floor through an open tube, partitions with a doorway at every car end that meets one
    var gangM = M[SKIRT].clone(); gangM.side = THREE.DoubleSide; gangM.color.set(0x2b332a); gangM.metalness = 0.3; gangM.roughness = 0.6; gangM.emissive.set(0xffe6bd); gangM.emissiveIntensity = 0.05;   // tube interior reads warm-dark, not a black void
    var endShape = new THREE.Shape();
    PROFILE.forEach(function (p, k) { var x = p[0] * A * 0.99, y = YC + p[1] * B * 0.99; if (k) endShape.lineTo(x, y); else endShape.moveTo(x, y); });
    var hole = new THREE.Path(); hole.moveTo(-PASS, FLOOR); hole.lineTo(-PASS, FLOOR + 2.2); hole.lineTo(PASS, FLOOR + 2.2); hole.lineTo(PASS, FLOOR); hole.lineTo(-PASS, FLOOR);
    endShape.holes.push(hole);
    var endGeo = new THREE.ShapeGeometry(endShape, 1);
    cars.slice(0, -1).forEach(function (c, gi) {
      var gz = c.z1 + GANG / 2;
      var tube = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.45, GANG + 0.1, 16, 1, true), gangM); tube.rotation.x = Math.PI / 2; tube.scale.z = 1.2; tube.position.set(0, YC - 0.2, gz); root.add(tube);
      var gf = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, GANG + 0.2), floorM); gf.position.set(0, FLOOR - 0.04, gz); root.add(gf);
      [-1, 1].forEach(function (sd) { var ge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, GANG + 0.2), M[LINE]); ge.position.set(sd * 0.58, FLOOR + 0.006, gz); root.add(ge); });   // emerald floor guides carry the cabin edge lights through the gangway
      [c.z1, c.z1 + GANG].forEach(function (pz) { var w = new THREE.Mesh(endGeo, partM); w.position.z = pz; root.add(w); });
      // closeable corridor doors: split panels over each partition doorway (slide into the partition).
      // world-transit eases them open on approach and corridorSolid() blocks the doorway until open.
      [c.z1, c.z1 + GANG].forEach(function (pz) {
        var di = corridorDoors.length; corridorDoors.push({ z: pz, open: 0, target: 0, gangway: gi });
        var zo = pz === c.z1 ? 0.035 : -0.035;
        [-1, 1].forEach(function (sd) {
          var faceZ = -zo * 0.8;   // cabin-facing side of this partition panel
          // finish loop R2: proud kick plate joins the panel (dark kick-band UV), same mesh/draws
          var panel = new THREE.Mesh(mergedBoxesUV(THREE, [[PASS + 0.03, 2.2, 0.04, 0, 0, 0], [PASS - 0.14, 0.62, 0.018, 0, 0.48, faceZ], [PASS - 0.14, 0.62, 0.018, 0, -0.48, faceZ], [0.035, 0.52, 0.03, -sd * (PASS / 2 - 0.08), 0, faceZ], [PASS - 0.08, 0.3, 0.022, 0, -0.88, faceZ, 0.1, 0.02, 0.9, 0.12]]), doorPanelM);
          panel.position.set(sd * (PASS / 2 + 0.015), FLOOR + 1.1, pz + zo); panel.name = 'corridor-door-' + di + '-' + sd;
          panel.userData = { corridorDoorIdx: di, corridorSide: sd, baseX: sd * (PASS / 2 + 0.015) }; root.add(panel);
          var trimStrip = new THREE.Mesh(new THREE.BoxGeometry(PASS - 0.08, 0.035, 0.012), trimM);
          trimStrip.position.set(sd * (PASS / 2 + 0.015), FLOOR + 1.86, pz - zo * 0.1); trimStrip.name = 'corridor-door-trim-' + di + '-' + sd;
          trimStrip.userData = { corridorDoorIdx: di, corridorSide: sd, baseX: sd * (PASS / 2 + 0.015) }; root.add(trimStrip);
          var edge = new THREE.Mesh(new THREE.BoxGeometry(0.035, 2.2, 0.05), M[LINE]);
          edge.position.set(sd * 0.018, FLOOR + 1.1, pz + zo); edge.userData = { corridorDoorIdx: di, corridorSide: sd, baseX: sd * 0.018 }; root.add(edge);
        });
      });
      // corridor terminal: small wall screen beside the doorway on the cabin face, same ticker data
      var tSide = gi % 2 ? -1 : 1, tZ = c.z1 - 0.045;
      var tFrame = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.64, 0.03), trimM); tFrame.position.set(tSide * 1.0, FLOOR + 1.5, tZ); root.add(tFrame);   // finish loop 2026-11-30: gold bezel (was dark sill bronze) so the corridor terminal reads as a mini computer beside the doorway; same geometry, no new draws
      var tLedge = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.035, 0.09), trimM); tLedge.position.set(tSide * 1.0, FLOOR + 1.165, tZ - 0.045); root.add(tLedge);   // finish loop R2: keyboard ledge under the screen — the mini-computer read from seat height (static trim, merges with the bezel)
      var tScr = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.58), termM); tScr.position.set(tSide * 1.0, FLOOR + 1.5, tZ - 0.02); tScr.rotation.y = Math.PI;
      tScr.name = 'corridor-terminal'; tScr.userData = { trainLive: true, terminal: true }; root.add(tScr);
      terminals.push({ x: tSide * 1.0, z: tZ - 0.25, gangway: gi });
      // gangway polish (visual only): emerald light frame around each doorway + gold waist/kick lines flanking it (segments stop at the opening, PASS+0.06..IW-0.02)
      [c.z1 + 0.02, c.z1 + GANG - 0.02].forEach(function (pz) {
        var gt = new THREE.Mesh(new THREE.BoxGeometry(PASS * 2 + 0.1, 0.05, 0.03), M[LINE]); gt.position.set(0, FLOOR + 2.22, pz); root.add(gt);
        [-1, 1].forEach(function (sd) { var gs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.2, 0.03), M[LINE]); gs.position.set(sd * PASS, FLOOR + 1.1, pz); root.add(gs); });
        [-1, 1].forEach(function (sd) { var gw = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.04, 0.03), trimM); gw.position.set(sd * 1.02, FLOOR + 1.08, pz); root.add(gw); var gk = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.06, 0.03), trimM); gk.position.set(sd * 1.02, FLOOR + 0.1, pz); root.add(gk); });
      });
      // cabin faces of the same partitions: gold waist line + doorway crown, so the car-end reads from the seats too
      [c.z1 - 0.02, c.z1 + GANG + 0.02].forEach(function (pz) {
        [-1, 1].forEach(function (sd) { var cw = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.04, 0.03), trimM); cw.position.set(sd * 1.02, FLOOR + 1.08, pz); root.add(cw); });
        var ch = new THREE.Mesh(new THREE.BoxGeometry(PASS * 2 + 0.3, 0.05, 0.03), trimM); ch.position.set(0, FLOOR + 2.28, pz); root.add(ch);
      });
      floors.push(bx(-PASS, FLOOR, c.z1 - 0.3, PASS, FLOOR + 2.2, c.z1 + GANG + 0.3));
    });

    // tables / counters / cockpit consoles (dark pedestal + gold top; consoles get the emerald line)
    tables.forEach(function (t) {
      var b = new THREE.Mesh(new THREE.BoxGeometry(t.w, t.h - 0.04, t.d), M[SKIRT]); b.position.set(t.x, FLOOR + (t.h - 0.04) / 2, t.z); root.add(b);
      var top = new THREE.Mesh(new THREE.BoxGeometry(t.w + 0.06, 0.04, t.d + 0.06), t.lit ? M[LINE] : M[GOLD]); top.position.set(t.x, FLOOR + t.h - 0.02, t.z); root.add(top);
    });

    // door panels (slide along +Z into the wall pocket when world-transit opens them)
    // finish loop R2: proud kick plate + pull handle with mounts ride inside the panel mesh
    // (mergedBoxesUV: kick samples the dark kick band, handle the gold frame strip), so the
    // hardware slides with the door and no draw is added. +48 tris/door, inside the 40k budget.
    var extDoorGeo = mergedBoxesUV(THREE, [
      [0.05, 2.5, DOOR_W, 0, 0, 0],
      [0.085, 0.36, DOOR_W - 0.18, 0, -1.03, 0, 0.15, 0.03, 0.85, 0.1],
      [0.11, 0.6, 0.05, 0, 0.02, 0.62, 0.005, 0.45, 0.035, 0.55],
      [0.09, 0.08, 0.09, 0, 0.3, 0.62, 0.005, 0.45, 0.035, 0.55],
      [0.09, 0.08, 0.09, 0, -0.26, 0.62, 0.005, 0.45, 0.035, 0.55]
    ]);
    doors.forEach(function (d, i) {
      var p = new THREE.Mesh(extDoorGeo, extDoorM); p.name = 'door-' + i;
      p.position.set(d.side * (A - 0.06), YC - 0.09, d.z); p.userData = { doorIdx: i, doorZ: d.z, side: d.side }; root.add(p);
      var win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.55), M[GLASSM]); win.name = 'door-win-' + i;   // visual window inset; same doorIdx so transit slides it with the panel
      win.position.set(d.side * (A - 0.06), FLOOR + 1.55, d.z); win.userData = { doorIdx: i, doorZ: d.z, side: d.side }; root.add(win);
    });

    // seats as four instanced meshes (base + back + pad + trim); every class reuses them with its own per-instance matrix:
    // standard/pilot = seat + back, lounge = wide sofa cushion + wall-side back, bar = stool top + post
    var base = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), seatM, seats.length);
    // richer seat build within the same look (seat points unchanged): back + headrest, pad + front waterfall
    var back = new THREE.InstancedMesh(mergedBoxes(THREE, [[0.5, 0.75, 0.1, 0, 0, 0], [0.34, 0.16, 0.09, 0, 0.43, -0.005]]), cushionM, seats.length);   // cushioned emerald backs + headrests: what riders actually see
    // interior upgrade: cushion pad on each seat top + gold trim strip on each back (visual only; seat tops stay at s.y)
    var pad = new THREE.InstancedMesh(mergedBoxes(THREE, [[0.44, 0.05, 0.44, 0, 0, 0], [0.44, 0.09, 0.05, 0, -0.03, 0.22]]), cushionM, seats.length);
    var trim = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.05, 0.11), trimM, seats.length);
    var m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    seats.forEach(function (s, i) {
      var fx = Math.sin(s.yaw), fz = Math.cos(s.yaw); q4.setFromAxisAngle(up, s.yaw);
      if (s.kind === 'lounge') {
        base.setMatrixAt(i, m4.compose(p4.set(s.x, FLOOR + (s.y - FLOOR) / 2, s.z), q4, s4.set(1.4, (s.y - FLOOR) / 0.12, 1.2)));   // plinth to the floor (was a cushion floating 0.24 m up)
        back.setMatrixAt(i, m4.compose(p4.set(s.x - fx * 0.27, s.y + 0.25, s.z - fz * 0.27), q4, s4.set(1.4, 0.8, 1.5)));   // 0.27: back outer face 1.445 <= IW 1.45 (0.33 clipped 5.5 cm into the wall)
        pad.setMatrixAt(i, m4.compose(p4.set(s.x, s.y - 0.025, s.z), q4, s4.set(1.4, 1, 1.2)));
        trim.setMatrixAt(i, m4.compose(p4.set(s.x - fx * 0.27, s.y + 0.52, s.z - fz * 0.27), q4, s4.set(1.4, 1, 1.5)));
      } else if (s.kind === 'bar') {
        var h = s.y - FLOOR - 0.08;
        base.setMatrixAt(i, m4.compose(p4.set(s.x, s.y - 0.04, s.z), q4, s4.set(0.7, 0.66, 0.7)));
        back.setMatrixAt(i, m4.compose(p4.set(s.x, FLOOR + h / 2 - 0.045, s.z), q4, s4.set(0.16, h / 0.75, 0.8)));   // post only: keep the merged headrest below the stool pad
        pad.setMatrixAt(i, m4.compose(p4.set(s.x, s.y - 0.025, s.z), q4, s4.set(0.75, 1, 0.75)));
        trim.setMatrixAt(i, m4.compose(p4.set(s.x, FLOOR + 0.22, s.z), q4, s4.set(0.8, 1, 0.8)));   // stool footrest ring
      } else {
        base.setMatrixAt(i, m4.compose(p4.set(s.x, FLOOR + (s.y - FLOOR) / 2, s.z), q4, s4.set(0.9, (s.y - FLOOR) / 0.12, 0.9)));   // pedestal to the floor (was a cushion floating 0.33 m up); cushion top stays at s.y
        back.setMatrixAt(i, m4.compose(p4.set(s.x - fx * 0.24, s.y + 0.32, s.z - fz * 0.24), q4, s4.set(1, 1, 1)));
        pad.setMatrixAt(i, m4.compose(p4.set(s.x, s.y - 0.025, s.z), q4, s4.set(0.95, 1, 0.95)));
        trim.setMatrixAt(i, m4.compose(p4.set(s.x - fx * 0.24, s.y + 0.66, s.z - fz * 0.24), q4, s4.set(1, 1, 1)));
      }
    });
    root.add(base, back, pad, trim);

    tickerRefreshDraw();   // first paint: honest UNAVAILABLE until the first real fetch lands
    root.userData = { lengthM: total, seats: seats, doors: doors, floors: floors, colliders: colliders,
      corridorDoors: corridorDoors, terminals: terminals, corridorSolid: corridorSolid,
      ticker: {
        controller: tickerCtl,
        update: function (dt, now) {   // smooth, subtle scroll; data refresh is throttled inside the controller
          tickerOffset = (tickerOffset + (dt || 0.016) * 0.018) % 1;
          if (tickerTex) tickerTex.offset.x = tickerOffset;
          tickerCtl.update(now); return tickerRefreshDraw();
        },
        snapshot: function (now) { return tickerCtl.snapshot(now); },
        setSettings: function (patch) { tickerCtl.setSettings(patch); return tickerRefreshDraw(); },
        cycleMode: function () { var m = tickerCtl.cycleMode(); tickerRefreshDraw(); return m; }
      },
      cabin: { floorY: FLOOR, halfW: IW, A: A, doorW: DOOR_W, cars: cars.map(function (c) { return { z0: c.z0, z1: c.z1, nose: c.nose || 0, lounge: !!c.lounge }; }) },
      emissiveMats: [M[LINE], M[LAMP], M[DOOR], under, cabinLight], materials: M };
    return root;
  };
  window.__trainV2Internals = { bandOf: bandOf, PROFILE: PROFILE, dims: { A: A, B: B, BOTTOM: BOTTOM, NOSE_LEN: NOSE_LEN, FLOOR: FLOOR, IW: IW }, createTrainTicker: createTrainTicker, corridorSolid: corridorSolid, TICKER_SOURCES: TICKER_SOURCES };
})();
