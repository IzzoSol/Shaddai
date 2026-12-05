'use strict';
/* Shaddai Worlds tab — Draw -> Grow -> Walk. Original implementation.
   Draw: ink grid + stamps. Grow: deterministic isometric diorama from the grid.
   Walk: avatar moves on the grown world; discoveries go to a field journal.
   Creator economy: creator-set Sparks ticket; sale pays creator 80% and the
   platform keeps 20% (world tickets only); cost shown before charge; paid
   tickets need the PayBox approval step. */
(function () {
  var W = 48, H = 32;
  var INKS = [
    { id: 0, name: 'Meadow', color: '#58b368', h: 0 },
    { id: 1, name: 'Forest', color: '#2e7d46', h: 1 },
    { id: 2, name: 'Flowers', color: '#7ec850', h: 0 },
    { id: 3, name: 'Water', color: '#3a9ad9', h: -1 },
    { id: 4, name: 'Sand', color: '#e6cf8a', h: 0 },
    { id: 5, name: 'Hills', color: '#8a9a5b', h: 2 },
    { id: 6, name: 'Mountain', color: '#9aa3ad', h: 4 },
    { id: 7, name: 'Path', color: '#c2a878', h: 0 },
    { id: 8, name: 'Village', color: '#b5654d', h: 1 }
  ];
  var STAMPS = [
    { kind: 'campfire', name: 'Campfire', color: '#e07b39' },
    { kind: 'windmill', name: 'Windmill', color: '#7fb3d5' },
    { kind: 'tent', name: 'Tent', color: '#58b368' },
    { kind: 'lighthouse', name: 'Lighthouse', color: '#d4af37' }
  ];
  // Tile-standard stamp marks: drawn shapes, no emoji.
  function drawStampMark(ctx, kind, px, py, s) {
    ctx.save(); ctx.translate(px, py);
    if (kind === 'campfire') { ctx.fillStyle = '#e07b39'; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, s * 0.6); ctx.lineTo(-s * 0.7, s * 0.6); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(0, s * 0.25, s * 0.3, 0, 7); ctx.fill(); }
    else if (kind === 'windmill') { ctx.strokeStyle = '#7fb3d5'; ctx.lineWidth = Math.max(2, s / 4); for (var i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(i * Math.PI / 2 + 0.6) * s, Math.sin(i * Math.PI / 2 + 0.6) * s); ctx.stroke(); } ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, s * 0.22, 0, 7); ctx.fill(); }
    else if (kind === 'tent') { ctx.fillStyle = '#3f8f57'; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, s * 0.7); ctx.lineTo(-s, s * 0.7); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#1d4d2c'; ctx.beginPath(); ctx.moveTo(0, -s * 0.2); ctx.lineTo(s * 0.35, s * 0.7); ctx.lineTo(-s * 0.35, s * 0.7); ctx.closePath(); ctx.fill(); }
    else { ctx.fillStyle = '#e8eefc'; ctx.fillRect(-s * 0.3, -s * 0.6, s * 0.6, s * 1.3); ctx.fillStyle = '#d4af37'; ctx.beginPath(); ctx.arc(0, -s * 0.85, s * 0.28, 0, 7); ctx.fill(); }
    ctx.restore();
  }
  var grid = new Array(W * H).fill(0);
  var stamps = [];
  var ink = 1, brush = 2, stampMode = null;
  var mode = 'draw'; // draw | grow | walk
  var avatar = { x: 24, y: 16 };
  var renderPos = { x: 24, y: 16 }; // eased toward avatar for smooth steps
  var easeTimer = null;
  function easeStep() {
    renderPos.x += (avatar.x - renderPos.x) * 0.35;
    renderPos.y += (avatar.y - renderPos.y) * 0.35;
    if (Math.abs(avatar.x - renderPos.x) < 0.02 && Math.abs(avatar.y - renderPos.y) < 0.02) { renderPos.x = avatar.x; renderPos.y = avatar.y; easeTimer = null; growCanvas(); return; }
    growCanvas(); easeTimer = setTimeout(easeStep, 30);
  }
  var journal = [];
  var currentWorld = null;
  var season = 0; // 0 spring 1 summer 2 autumn 3 winter
  var SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];

  function $(id) { return document.getElementById(id); }
  function uid() { try { return localStorage.getItem('shd_signed_in') || ''; } catch (e) { return ''; } }
  function hdrs() { var h = { 'Content-Type': 'application/json' }; var u = uid(); if (u) h['x-user-id'] = u; return h; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function note(msg) { var el = $('wtStatus'); if (el) el.textContent = msg; }
  function seeded(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function gridString() { return grid.join(''); }
  function setGridString(s) { grid = s.split('').map(Number); }

  // ---------- Draw ----------
  function drawCanvas() {
    var c = $('wtCanvas'); if (!c) return;
    var ctx = c.getContext('2d');
    var cw = c.width / W, ch = c.height / H;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      ctx.fillStyle = INKS[grid[y * W + x]].color;
      ctx.fillRect(x * cw, y * ch, cw + 1, ch + 1);
    }
    stamps.forEach(function (s) { drawStampMark(ctx, s.kind, s.x * cw + cw / 2, s.y * ch + ch / 2, cw * 0.8); });
  }
  function paintAt(cx, cy) {
    var c = $('wtCanvas'); var r = c.getBoundingClientRect();
    var x = Math.floor((cx - r.left) / r.width * W), y = Math.floor((cy - r.top) / r.height * H);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    if (stampMode) {
      stamps = stamps.filter(function (s) { return !(s.x === x && s.y === y); });
      stamps.push({ kind: stampMode, x: x, y: y });
      if (stamps.length > 24) stamps.shift();
    } else {
      for (var dy = -brush + 1; dy < brush; dy++) for (var dx = -brush + 1; dx < brush; dx++) {
        var xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H && dx * dx + dy * dy < brush * brush) grid[yy * W + xx] = ink;
      }
    }
    drawCanvas();
  }
  function surprise() {
    var rnd = seeded(Date.now() % 100000);
    grid = new Array(W * H).fill(0); stamps = [];
    function blob(cx, cy, r, v) { for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) if (Math.hypot(x - cx, y - cy) < r * (0.6 + rnd() * 0.7)) grid[y * W + x] = v; }
    blob(10 + rnd() * 8, 10, 6, 3); blob(36, 8 + rnd() * 6, 5, 6); blob(14, 24, 7, 1); blob(34, 24, 6, 2); blob(24, 16, 4, 8);
    for (var x = 4; x < W - 4; x++) grid[16 * W + x] = 7;
    stamps.push({ kind: 'campfire', x: 24, y: 18 }, { kind: 'lighthouse', x: 9, y: 9 });
    drawCanvas(); note('A surprise world is sketched. Paint over anything, then Grow it.');
  }

  // ---------- Grow (isometric diorama) ----------
  function growCanvas() {
    var c = $('wtCanvas'); if (!c) return;
    var ctx = c.getContext('2d');
    ctx.fillStyle = season === 3 ? '#bcd6ea' : '#a8d8f0'; ctx.fillRect(0, 0, c.width, c.height);
    var tw = c.width / (W * 0.78), th = tw / 2;
    var ox = c.width / 2, oy = 30;
    var rnd = seeded(currentWorld && currentWorld.summary ? currentWorld.summary.seed : 12345);
    var deco = [];
    for (var i = 0; i < W * H; i++) deco.push(rnd());
    function tile(x, y, v) {
      var hgt = INKS[v].h * th * 0.9;
      var px = ox + (x - y) * tw / 2, py = oy + (x + y) * th / 2 - hgt;
      ctx.fillStyle = season === 3 && v !== 3 ? '#eef4f8' : INKS[v].color;
      ctx.beginPath(); ctx.moveTo(px, py - th / 2); ctx.lineTo(px + tw / 2, py); ctx.lineTo(px, py + th / 2); ctx.lineTo(px - tw / 2, py); ctx.closePath(); ctx.fill();
      if (v === 1) { ctx.fillStyle = '#1d5c33'; ctx.beginPath(); ctx.moveTo(px, py - th * 1.5); ctx.lineTo(px + tw / 3, py); ctx.lineTo(px - tw / 3, py); ctx.closePath(); ctx.fill(); }
      if (v === 6) { ctx.fillStyle = '#f4f7fa'; ctx.beginPath(); ctx.moveTo(px, py - th * 2.1); ctx.lineTo(px + tw / 4, py - th * 0.8); ctx.lineTo(px - tw / 4, py - th * 0.8); ctx.closePath(); ctx.fill(); }
      if (v === 8) { var roofC = ['#5d3125', '#7a3b2e', '#4a4a55'][Math.floor(deco[y * W + x] * 3) % 3]; ctx.fillStyle = '#e8dcc4'; ctx.fillRect(px - tw / 4, py - th, tw / 2, th); ctx.fillStyle = roofC; ctx.beginPath(); ctx.moveTo(px - tw / 3, py - th); ctx.lineTo(px, py - th * 1.7); ctx.lineTo(px + tw / 3, py - th); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#6b4a2f'; ctx.fillRect(px - 1.5, py - th * 0.55, 3, th * 0.55); if (deco[y * W + x] > 0.6) { ctx.fillStyle = '#9aa3ad'; ctx.fillRect(px + tw / 8, py - th * 1.85, 2.5, th * 0.5); } }
      // Seasonal dressing: spring blossom, summer meadow blooms, autumn leaf piles, winter ice rims.
      if (season === 0 && v === 1 && deco[y * W + x] > 0.72) { ctx.fillStyle = '#ffb7d5'; ctx.beginPath(); ctx.arc(px + tw / 6, py - th * 0.9, 2, 0, 7); ctx.fill(); }
      if (season === 1 && v === 0 && deco[y * W + x] > 0.8) { ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(px, py, 1.8, 0, 7); ctx.fill(); }
      if (season === 2 && (v === 0 || v === 1) && deco[y * W + x] > 0.66) { ctx.fillStyle = '#c96f2e'; ctx.beginPath(); ctx.ellipse(px, py, tw / 5, th / 5, 0, 0, 7); ctx.fill(); }
      if (season === 3 && v === 3) { ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(px, py - th / 2); ctx.lineTo(px + tw / 2, py); ctx.lineTo(px, py + th / 2); ctx.lineTo(px - tw / 2, py); ctx.closePath(); ctx.stroke(); }
      if (v === 2 && deco[y * W + x] > 0.5) { ctx.fillStyle = ['#ff7eb6', '#ffd166', '#c77dff'][Math.floor(deco[y * W + x] * 3) % 3]; ctx.beginPath(); ctx.arc(px, py, 2, 0, 7); ctx.fill(); }
      if (v === 5) { ctx.fillStyle = season === 2 ? '#b08a4f' : '#77854c'; ctx.beginPath(); ctx.moveTo(px, py - th * 0.9); ctx.lineTo(px + tw / 3, py); ctx.lineTo(px - tw / 3, py); ctx.closePath(); ctx.fill(); }
      if (v === 3 && deco[y * W + x] > 0.6) { ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(px - tw / 6, py - 1, tw / 3, 2); }
      if (v === 4 && deco[y * W + x] > 0.5) { ctx.fillStyle = '#d9bc6d'; ctx.beginPath(); ctx.arc(px, py, 1.6, 0, 7); ctx.fill(); }
      if (v === 7 && deco[y * W + x] > 0.4) { ctx.fillStyle = '#a98f62'; ctx.fillRect(px - 2, py - 1, 4, 2); }
      if (v === 1 && deco[y * W + x] > 0.7) { ctx.fillStyle = season === 2 ? '#c96f2e' : '#256b3a'; ctx.beginPath(); ctx.moveTo(px + tw / 5, py - th); ctx.lineTo(px + tw / 2.4, py); ctx.lineTo(px, py); ctx.closePath(); ctx.fill(); }
      if (v === 8) { ctx.fillStyle = '#ffd98a'; ctx.fillRect(px - 2, py - th * 0.7, 3, 3); }
    }
    for (var s = 0; s < W + H; s++) for (var x = 0; x < W; x++) { var y = s - x; if (y >= 0 && y < H) tile(x, y, grid[y * W + x]); }
    // Bridges: plank decks where a path crosses water (same rule as the server).
    bridgeCells().forEach(function (b) {
      var px = ox + (b.x - b.y) * tw / 2, py = oy + (b.x + b.y) * th / 2;
      ctx.fillStyle = '#a98f62'; ctx.beginPath(); ctx.moveTo(px, py - th / 2); ctx.lineTo(px + tw / 2, py); ctx.lineTo(px, py + th / 2); ctx.lineTo(px - tw / 2, py); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#7d6742'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(px - tw / 4, py - th / 4); ctx.lineTo(px + tw / 4, py + th / 4); ctx.moveTo(px + tw / 4, py - th / 4); ctx.lineTo(px - tw / 4, py + th / 4); ctx.stroke();
    });
    stamps.forEach(function (st) {
      var px = ox + (st.x - st.y) * tw / 2, py = oy + (st.x + st.y) * th / 2;
      drawStampMark(ctx, st.kind, px, py - th * 0.6, tw * 0.55);
    });
    if (mode === 'walk') {
      var ax = ox + (renderPos.x - renderPos.y) * tw / 2, ay = oy + (renderPos.x + renderPos.y) * th / 2;
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(ax, ay + 2, tw / 3.4, th / 3.4, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd700'; ctx.beginPath(); ctx.arc(ax, ay - th, tw / 3, 0, 7); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = 'bold ' + Math.floor(tw * 0.7) + 'px sans-serif'; ctx.fillText('◆', ax - tw / 5, ay - th * 0.7);
    }
  }

  // ---------- Walk ----------
  function bridgeCells() {
    function at(x, y) { return (x < 0 || y < 0 || x >= W || y >= H) ? -1 : grid[y * W + x]; }
    var out = [];
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      if (at(x, y) !== 7) continue;
      var crossH = at(x - 1, y) === 3 && at(x + 1, y) === 3;
      var crossV = at(x, y - 1) === 3 && at(x, y + 1) === 3;
      var waterN = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter(function (v) { return v === 3; }).length;
      if (crossH || crossV || waterN >= 2) out.push({ x: x, y: y });
    }
    return out;
  }
  function walkable(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    var v = grid[y * W + x];
    return v !== 3 && v !== 6;
  }
  var BIOME_DISCOVERY = { 1: 'Entered the forest', 2: 'Flower field', 4: 'Stood on the shore', 5: 'Climbed the hills', 7: 'Found the path', 8: 'Entered the village' };
  function discover(label) {
    if (journal.indexOf(label) < 0) { journal.push(label); renderJournal(); note('Journal: ' + label); }
  }
  function move(dx, dy) {
    if (mode !== 'walk') return;
    var nx = avatar.x + dx, ny = avatar.y + dy;
    if (!walkable(nx, ny)) {
      var bv = (nx >= 0 && ny >= 0 && nx < W && ny < H) ? grid[ny * W + nx] : -1;
      note(bv === 3 ? 'Water blocks the way — look for a bridge.' : bv === 6 ? 'Peaks block the way.' : 'The edge of the world.');
      return;
    }
    avatar.x = nx; avatar.y = ny;
    stamps.forEach(function (s) {
      if (Math.abs(s.x - nx) + Math.abs(s.y - ny) <= 1) discover('Found the ' + s.kind + ' at ' + nx + ',' + ny);
    });
    var here = grid[ny * W + nx];
    if (BIOME_DISCOVERY[here]) discover(BIOME_DISCOVERY[here]);
    if (bridgeCells().some(function (b) { return b.x === nx && b.y === ny; })) discover('Crossed a bridge');
    if (!easeTimer) easeStep();
  }
  function renderJournal() {
    var el = $('wtJournal'); if (!el) return;
    el.innerHTML = journal.length
      ? '<div style="font-weight:700;margin-bottom:2px">Discoveries · ' + journal.length + '</div>' + journal.map(function (j) { return '<div>• ' + esc(j) + '</div>'; }).join('')
      : '<div>No discoveries yet — walk to a stamp, a bridge, or a new biome.</div>';
  }

  // ---------- Modes / UI ----------
  function setMode(m) {
    mode = m;
    ['draw', 'grow', 'walk'].forEach(function (k) { var b = $('wtMode-' + k); if (b) b.classList.toggle('wt-on', k === m); });
    var tools = $('wtDrawTools'); if (tools) tools.style.display = m === 'draw' ? 'flex' : 'none';
    var walkPad = $('wtWalkPad'); if (walkPad) walkPad.style.display = m === 'walk' ? 'flex' : 'none';
    if (m === 'draw') drawCanvas(); else growCanvas();
    note(m === 'draw' ? 'Paint your world, then Grow it.' : m === 'grow' ? 'Your world, grown. Walk in when ready.' : 'Walk with arrow keys, WASD, or the pad.');
  }
  function renderTools() {
    var el = $('wtDrawTools'); if (!el) return;
    el.innerHTML = INKS.map(function (k) {
      return '<button class="wt-chip' + (ink === k.id && !stampMode ? ' wt-on' : '') + '" data-ink="' + k.id + '" style="border-color:' + k.color + '"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:' + k.color + ';margin-right:4px"></span>' + k.name + '</button>';
    }).join('') + STAMPS.map(function (s) {
      return '<button class="wt-chip' + (stampMode === s.kind ? ' wt-on' : '') + '" data-stamp="' + s.kind + '"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:' + s.color + ';margin-right:4px"></span>' + s.name + '</button>';
    }).join('') + '<button class="wt-chip" id="wtBrush">Brush: ' + ['S', 'M', 'L'][brush - 1] + '</button><button class="wt-chip" id="wtSurprise">Surprise me</button>';
    el.querySelectorAll('[data-ink]').forEach(function (b) { b.onclick = function () { ink = Number(b.getAttribute('data-ink')); stampMode = null; renderTools(); }; });
    el.querySelectorAll('[data-stamp]').forEach(function (b) { b.onclick = function () { stampMode = b.getAttribute('data-stamp'); renderTools(); }; });
    $('wtBrush').onclick = function () { brush = brush % 3 + 1; renderTools(); };
    $('wtSurprise').onclick = surprise;
  }

  // ---------- API ----------
  async function api(method, p, body) {
    var r = await fetch('/api/worlds-tab' + p, { method: method, headers: hdrs(), body: body ? JSON.stringify(body) : undefined });
    var j = {}; try { j = await r.json(); } catch (e) {}
    return { status: r.status, json: j };
  }
  async function saveWorld() {
    if (!uid()) { note('Sign in to save your world to your account.'); return; }
    var name = ($('wtName').value || '').trim() || 'My World';
    var price = Number($('wtPrice').value || 0);
    var r = await api('POST', '/worlds', { name: name, grid: gridString(), stamps: stamps, ticketPriceSparks: price });
    if (!r.json.ok) { note('Could not save: ' + (r.json.error || r.status)); return; }
    currentWorld = r.json.world;
    note('Saved "' + name + '" — PIKADON audit: ' + currentWorld.audit.status + '. Publish when ready.');
    renderMine(); renderPublish();
  }
  async function publishWorld() {
    if (!currentWorld) return;
    var r = await api('POST', '/worlds/' + currentWorld.id + '/publish');
    if (!r.json.ok) { note('Publish blocked: ' + (r.json.error || r.status)); return; }
    currentWorld = r.json.world;
    note('Published! Share link: ' + location.origin + currentWorld.sharePath);
    renderPublish(); renderGallery();
  }
  function renderPublish() {
    var el = $('wtPublish'); if (!el) return;
    var pv = $('wtEarnPreview'), pe = $('wtPrice');
    if (pv && pe) { var p = Number(pe.value || 0); pv.textContent = p > 0 ? 'At ' + p + ' Sparks a ticket, you earn ' + (Math.floor(Math.round(p * 100) * 0.8) / 100) + ' Sparks per sale (80%).' : 'Free world — no ticket charge.'; }
    if (!currentWorld) { el.innerHTML = ''; return; }
    el.innerHTML = '<div><b>' + esc(currentWorld.name) + '</b> · ' + (currentWorld.published ? 'Published' : 'Draft') +
      ' · Ticket: ' + (currentWorld.ticketPriceSparks > 0 ? currentWorld.ticketPriceSparks + ' Sparks (you earn ' + currentWorld.creatorEarnsSparks + ' — 80%)' : 'Free') +
      ' · Audit: ' + esc(currentWorld.audit.status) + '</div>' +
      (currentWorld.published ? '<div>Share: <code>' + esc(location.origin + currentWorld.sharePath) + '</code></div>' : '<button class="wt-chip wt-on" id="wtPublishBtn">Publish world</button>');
    var b = $('wtPublishBtn'); if (b) b.onclick = publishWorld;
  }
  function worldCard(w, mine) {
    var tags = (w.summary && w.summary.biomes ? w.summary.biomes.slice(0, 4) : []).map(function (b) { return '<span class="wt-tag">' + esc(b) + '</span>'; }).join(' ');
    var feats = [];
    if (w.summary) {
      if (w.summary.dominantBiome) feats.push('Mostly ' + w.summary.dominantBiome);
      if (w.summary.bridges) feats.push(w.summary.bridges + (w.summary.bridges === 1 ? ' bridge' : ' bridges'));
      if (w.summary.riverCount) feats.push(w.summary.riverCount + (w.summary.riverCount === 1 ? ' river' : ' rivers'));
      if (w.summary.villageClusters) feats.push(w.summary.villageClusters + (w.summary.villageClusters === 1 ? ' village' : ' villages'));
    }
    return '<div class="wt-card"><b>' + esc(w.name) + '</b><div class="wt-sub">' +
      (w.ticketPriceSparks > 0 ? w.ticketPriceSparks + ' Sparks to play' : 'Free to play') + ' · ' + (w.sales || 0) + ' tickets' + (mine ? ' · yours' : '') +
      (mine && w.ticketPriceSparks > 0 ? ' · you earn ' + w.creatorEarnsSparks + ' per ticket (80%) · earned ' + (w.earnedSparks || 0) + ' Sparks so far' : '') +
      '</div>' + (feats.length ? '<div class="wt-sub">' + esc(feats.join(' · ')) + '</div>' : '') + (tags ? '<div style="margin-top:4px">' + tags + '</div>' : '') +
      '<div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><button class="wt-chip" data-open="' + w.id + '">Open</button>' +
      (w.canWalk ? '<a class="wt-chip wt-on" style="text-decoration:none" href="' + esc(w.enterPath || ('/SHADDAI-WORLD-3D.html?world=' + w.id)) + '">Walk in 3D</a>' : '') +
      (w.ticketPriceSparks > 0 && !mine && !w.canWalk ? '<button class="wt-chip wt-on" data-ticket="' + w.id + '">Buy ticket · ' + w.ticketPriceSparks + ' Sparks</button>' : '') + '</div></div>';
  }
  async function renderGallery() {
    var el = $('wtGallery'); if (!el) return;
    var r = await api('GET', '/gallery');
    var worlds = (r.json && r.json.worlds) || [];
    el.innerHTML = worlds.length ? worlds.map(function (w) { return worldCard(w, w.mine); }).join('') : '<div class="wt-sub">No published worlds yet — yours could be first.</div>';
    bindCards(el);
  }
  async function renderMine() {
    var el = $('wtMine'); if (!el) return;
    if (!uid()) { el.innerHTML = '<div class="wt-sub">Sign in to see your worlds.</div>'; return; }
    var r = await api('GET', '/mine');
    var worlds = (r.json && r.json.worlds) || [];
    el.innerHTML = worlds.length ? worlds.map(function (w) { return worldCard(w, true); }).join('') : '<div class="wt-sub">No worlds yet.</div>';
    bindCards(el);
  }
  function bindCards(el) {
    el.querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { openWorld(b.getAttribute('data-open')); }; });
    el.querySelectorAll('[data-ticket]').forEach(function (b) { b.onclick = function () { buyTicket(b.getAttribute('data-ticket')); }; });
  }
  async function openWorld(id) {
    var r = await api('GET', '/worlds/' + id);
    if (!r.json.ok) { note('Could not open that world.'); return; }
    currentWorld = r.json.world;
    setGridString(currentWorld.grid); stamps = currentWorld.stamps || [];
    var camp = stamps.filter(function (s) { return s.kind === 'campfire'; })[0];
    avatar = camp ? { x: camp.x, y: camp.y } : { x: 24, y: 16 };
    renderPos = { x: avatar.x, y: avatar.y }; journal = []; renderJournal();
    if (r.json.canWalk) { setMode('walk'); note('Welcome to "' + currentWorld.name + '".'); }
    else { setMode('grow'); note('This world needs a ticket (' + currentWorld.ticketPriceSparks + ' Sparks) to walk in.'); }
    renderPublish();
  }
  async function buyTicket(id) {
    if (!uid()) { note('Sign in to buy a ticket.'); return; }
    var first = await api('POST', '/worlds/' + id + '/ticket', {});
    if (first.json.ok) { note('Ticket ready — opening the world.'); openWorld(id); return; }
    if (first.json.error === 'PAYBOX_APPROVAL_REQUIRED') {
      var q = first.json.quote;
      var ok = window.confirm('Confirm purchase: pay ' + q.priceSparks + ' Sparks for this ticket? The creator earns ' + q.creatorEarnsSparks + ' Sparks (80%); the platform keeps ' + q.platformKeepsSparks + '.');
      if (!ok) { note('Ticket not bought.'); return; }
      var paid = await api('POST', '/worlds/' + id + '/ticket', { payboxApproved: true });
      if (paid.json.ok) { note('Ticket bought for ' + q.priceSparks + ' Sparks. Opening…'); openWorld(id); renderGallery(); }
      else note('Could not buy: ' + (paid.json.error || paid.status));
      return;
    }
    note('Could not buy: ' + (first.json.error || first.status));
  }

  // ---------- Init ----------
  var inited = false;
  window.worldsTabInit = function () {
    if (inited) { renderGallery(); renderMine(); return; }
    inited = true;
    renderTools(); renderJournal(); setMode('draw');
    var c = $('wtCanvas');
    if (c) {
      var down = false;
      c.addEventListener('pointerdown', function (e) { down = true; if (mode === 'draw') paintAt(e.clientX, e.clientY); });
      c.addEventListener('pointermove', function (e) { if (down && mode === 'draw') paintAt(e.clientX, e.clientY); });
      c.addEventListener('pointerup', function () { down = false; });
    }
    ['draw', 'grow', 'walk'].forEach(function (m) { var b = $('wtMode-' + m); if (b) b.onclick = function () { setMode(m); }; });
    var seasonBtn = $('wtSeason'); if (seasonBtn) seasonBtn.onclick = function () { season = (season + 1) % 4; seasonBtn.textContent = 'Season: ' + SEASONS[season]; if (mode !== 'draw') growCanvas(); };
    var save = $('wtSave'); if (save) save.onclick = saveWorld;
    var priceEl = $('wtPrice');
    function earnPreview() {
      var el = $('wtEarnPreview'); if (!el || !priceEl) return;
      var p = Number(priceEl.value || 0);
      el.textContent = p > 0 ? 'At ' + p + ' Sparks a ticket, you earn ' + (Math.floor(Math.round(p * 100) * 0.8) / 100) + ' Sparks per sale (80%).' : 'Free world — no ticket charge.';
    }
    if (priceEl) { priceEl.addEventListener('input', earnPreview); earnPreview(); }
    document.querySelectorAll('[data-move]').forEach(function (b) {
      var holdTimer = null, repeatTimer = null, suppressClick = false;
      function step() { var d = b.getAttribute('data-move').split(',').map(Number); move(d[0], d[1]); }
      b.addEventListener('pointerdown', function () {
        suppressClick = true; step();
        holdTimer = setTimeout(function () { repeatTimer = setInterval(step, 200); }, 350);
      });
      function endHold() { clearTimeout(holdTimer); clearInterval(repeatTimer); holdTimer = null; repeatTimer = null; setTimeout(function () { suppressClick = false; }, 50); }
      b.addEventListener('pointerup', endHold);
      b.addEventListener('pointerleave', endHold);
      b.addEventListener('pointercancel', endHold);
      b.onclick = function () { if (!suppressClick) step(); };
    });
    document.addEventListener('keydown', function (e) {
      if (mode !== 'walk') return;
      var k = e.key.toLowerCase();
      if (k === 'arrowup' || k === 'w') move(0, -1);
      if (k === 'arrowdown' || k === 's') move(0, 1);
      if (k === 'arrowleft' || k === 'a') move(-1, 0);
      if (k === 'arrowright' || k === 'd') move(1, 0);
    });
    renderGallery(); renderMine();
    var q = new URLSearchParams(location.search).get('world');
    if (q) openWorld(q);
  };
  // Test hooks (harness only)
  window.__worldsTab = { paint: function (x, y, v) { grid[y * W + x] = v; }, setMode: setMode, surprise: surprise, move: move, state: function () { return { mode: mode, avatar: avatar, journal: journal, stamps: stamps.length }; } };
})();
