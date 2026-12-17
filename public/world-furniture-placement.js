/* world-furniture-placement.js — place owned furniture in an owned home (2026-11-28).
 *
 * Ownership is the existing inventory count (ShdInv): shop buys and loot grants land there first.
 * Placing consumes exactly one owned count only after the interiors-v3 layout accepts the spot;
 * picking a piece back up returns exactly one count after the placement is removed. Placements
 * persist in localStorage 'shd_furniture_placements_v1', which world-saves.js syncs as the
 * `furniture` save namespace. Layout validation, seats and colliders all come from
 * world-interiors-v3 makeLayout (the same place() contract recipe furniture uses).
 *
 * Buyable today: gallery art/frames (existing gallery shop SKUs) place as wall frames.
 * Core furniture SKUs (furn-sofa etc.) have no shop price yet — Israel has not set one and this
 * module invents none; if such an item is ever granted/bought into ShdInv, placement works.
 */
(function (root) {
  'use strict';
  var STORE_KEY = 'shd_furniture_placements_v1';
  var MAX_PER_HOME = 64;
  var HOME_RECIPES = { home: 1, 'sand-dome': 1, 'sand-tower': 1, 'sand-stepped': 1, 'sand-courtyard': 1,
    'earth-burrow': 1, 'cave-home': 1, 'leaf-tree-home': 1, 'pod-home': 1, 'forge-home': 1, 'arctic-dome': 1,
    'reef-home': 1, 'reef-dome': 1,   // reef seam 2026-11-30: reef homes validate/render via WorldReefInteriors
    'he-city-home': 1, 'he-desert-home': 1, 'he-snow-home': 1, 'he-void-home': 1, 'he-reef-home': 1, 'he-forest-home': 1, 'he-volcano-home': 1 };   // high-end homes 2026-11-30 (world-highend-homes.js)
  var SEAT_KINDS = { sofa: 1, bench: 1, stool: 1, chair: 1 };
  var CONTAINER_CAPACITY = { stash: 24, wardrobe: 12, shelf: 8, 'holo-shelf': 8 };   // storage seam: placed storage furniture holds real inventory counts; capacity is slots, never a price

  function entry(id, name, kind, surface, source, extra) { var e = { id: id, name: name, kind: kind, surface: surface, source: source }; if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; }); return e; }
  var CATALOG = [
    entry('gl-nebula-print', 'Nebula Print', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-void-bloom', 'Void Bloom Print', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-circuit-garden', 'Circuit Garden Print', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-aurora-study', 'Aurora Study Print', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-holo-frame', 'Holo Frame', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-chrome-frame', 'Chrome Frame', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-prism-frame', 'Prism Frame', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('gl-plasma-frame', 'Plasma Frame', 'gallery-frame', 'wall', 'gallery-shop'),
    entry('furn-sofa', 'Sofa', 'sofa', 'floor', 'proposal'),
    entry('furn-bench', 'Bench', 'bench', 'floor', 'proposal'),
    entry('furn-stool', 'Stool', 'stool', 'floor', 'proposal'),
    entry('furn-chair', 'Chair', 'chair', 'floor', 'proposal'),
    entry('furn-desk', 'Desk', 'desk', 'floor', 'proposal'),
    entry('furn-shelf', 'Shelf', 'shelf', 'floor', 'proposal'),
    entry('furn-holo-shelf', 'Holo Shelf', 'holo-shelf', 'floor', 'proposal'),
    entry('furn-planter', 'Planter', 'planter', 'floor', 'proposal'),
    entry('furn-rug', 'Rug', 'rug', 'floor', 'proposal'),
    entry('furn-wardrobe', 'Wardrobe', 'wardrobe', 'floor', 'proposal'),
    entry('furn-stash', 'Stash Chest', 'stash', 'floor', 'proposal'),
    entry('furn-bed-pod', 'Bed Pod', 'bed-pod', 'floor', 'proposal'),
    // council posters (2026-12-16): existing banner art hung as room posters; art rides the
    // placement itemId into world-interiors-v3 'poster-art' decor. Acquisition PROPOSAL, no price.
    entry('poster-shaddai', 'Shaddai Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/shaddai.jpg' }),
    entry('poster-zerox', 'Zerox Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/zerox.jpg' }),
    entry('poster-oracle', 'Oracle Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/oracle.jpg' }),
    entry('poster-nexus', 'Nexus Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/nexus.jpg' }),
    entry('poster-turtle', 'Turtle Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/turtle.jpg' }),
    entry('poster-quill', 'Quill Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/quill.jpg' }),
    entry('poster-pikadon', 'Pikadon Poster', 'gallery-frame', 'wall', 'proposal', { art: '/assets/banners/pikadon.jpg' }),
    // furniture style variants (2026-12-16): same kit kinds, named styles; tint is applied by
    // interiors poster/style decor seam via itemId. Acquisition PROPOSAL, no price invented.
    entry('furn-sofa-emerald', 'Emerald Sofa', 'sofa', 'floor', 'proposal', { tint: '#0e5c3f' }),
    entry('furn-sofa-gold', 'Gold-Trim Sofa', 'sofa', 'floor', 'proposal', { tint: '#8a6a1f' }),
    entry('furn-chair-emerald', 'Emerald Chair', 'chair', 'floor', 'proposal', { tint: '#0e5c3f' }),
    entry('furn-rug-violet', 'Violet Rug', 'rug', 'floor', 'proposal', { tint: '#4b2a72' }),
    entry('furn-rug-ember', 'Ember Rug', 'rug', 'floor', 'proposal', { tint: '#7a3410' }),
    entry('furn-desk-onyx', 'Onyx Desk', 'desk', 'floor', 'proposal', { tint: '#1c2026' }),   // v01 2026-11-30: kit model + FALLBACK + reef DIMS existed, catalog entry was missing
    // high-end per-aesthetic sets 2026-11-30 (world-highend-homes.js): acquisition stays PROPOSAL, no prices invented
    entry('furn-he-city-sofa', 'City Emerald Sofa', 'he-city-sofa', 'floor', 'proposal'), entry('furn-he-city-bed', 'City Emerald Bed', 'he-city-bed', 'floor', 'proposal'), entry('furn-he-city-table', 'City Emerald Table', 'he-city-table', 'floor', 'proposal'), entry('furn-he-city-shelf', 'City Emerald Shelf', 'he-city-shelf', 'floor', 'proposal'), entry('furn-he-city-lamp', 'City Emerald Lamp', 'he-city-lamp', 'floor', 'proposal'), entry('furn-he-city-stash', 'City Emerald Stash', 'he-city-stash', 'floor', 'proposal'),
    entry('furn-he-desert-sofa', 'Desert Terminal Sofa', 'he-desert-sofa', 'floor', 'proposal'), entry('furn-he-desert-bed', 'Desert Terminal Bed', 'he-desert-bed', 'floor', 'proposal'), entry('furn-he-desert-table', 'Desert Terminal Table', 'he-desert-table', 'floor', 'proposal'), entry('furn-he-desert-shelf', 'Desert Terminal Shelf', 'he-desert-shelf', 'floor', 'proposal'), entry('furn-he-desert-lamp', 'Desert Terminal Lamp', 'he-desert-lamp', 'floor', 'proposal'), entry('furn-he-desert-stash', 'Desert Terminal Stash', 'he-desert-stash', 'floor', 'proposal'),
    entry('furn-he-snow-sofa', 'Snow Outpost Sofa', 'he-snow-sofa', 'floor', 'proposal'), entry('furn-he-snow-bed', 'Snow Outpost Bed', 'he-snow-bed', 'floor', 'proposal'), entry('furn-he-snow-table', 'Snow Outpost Table', 'he-snow-table', 'floor', 'proposal'), entry('furn-he-snow-shelf', 'Snow Outpost Shelf', 'he-snow-shelf', 'floor', 'proposal'), entry('furn-he-snow-lamp', 'Snow Outpost Lamp', 'he-snow-lamp', 'floor', 'proposal'), entry('furn-he-snow-stash', 'Snow Outpost Stash', 'he-snow-stash', 'floor', 'proposal'),
    entry('furn-he-void-sofa', 'Deep Void Sofa', 'he-void-sofa', 'floor', 'proposal'), entry('furn-he-void-bed', 'Deep Void Bed', 'he-void-bed', 'floor', 'proposal'), entry('furn-he-void-table', 'Deep Void Table', 'he-void-table', 'floor', 'proposal'), entry('furn-he-void-shelf', 'Deep Void Shelf', 'he-void-shelf', 'floor', 'proposal'), entry('furn-he-void-lamp', 'Deep Void Lamp', 'he-void-lamp', 'floor', 'proposal'), entry('furn-he-void-stash', 'Deep Void Stash', 'he-void-stash', 'floor', 'proposal'),
    entry('furn-he-reef-sofa', 'Reef Sofa', 'he-reef-sofa', 'floor', 'proposal'), entry('furn-he-reef-bed', 'Reef Bed', 'he-reef-bed', 'floor', 'proposal'), entry('furn-he-reef-table', 'Reef Table', 'he-reef-table', 'floor', 'proposal'), entry('furn-he-reef-shelf', 'Reef Shelf', 'he-reef-shelf', 'floor', 'proposal'), entry('furn-he-reef-lamp', 'Reef Lamp', 'he-reef-lamp', 'floor', 'proposal'), entry('furn-he-reef-stash', 'Reef Stash', 'he-reef-stash', 'floor', 'proposal'),
    entry('furn-he-forest-sofa', 'Forest Sofa', 'he-forest-sofa', 'floor', 'proposal'), entry('furn-he-forest-bed', 'Forest Bed', 'he-forest-bed', 'floor', 'proposal'), entry('furn-he-forest-table', 'Forest Table', 'he-forest-table', 'floor', 'proposal'), entry('furn-he-forest-shelf', 'Forest Shelf', 'he-forest-shelf', 'floor', 'proposal'), entry('furn-he-forest-lamp', 'Forest Lamp', 'he-forest-lamp', 'floor', 'proposal'), entry('furn-he-forest-stash', 'Forest Stash', 'he-forest-stash', 'floor', 'proposal'),
    entry('furn-he-volcano-sofa', 'Volcano Forge Sofa', 'he-volcano-sofa', 'floor', 'proposal'), entry('furn-he-volcano-bed', 'Volcano Forge Bed', 'he-volcano-bed', 'floor', 'proposal'), entry('furn-he-volcano-table', 'Volcano Forge Table', 'he-volcano-table', 'floor', 'proposal'), entry('furn-he-volcano-shelf', 'Volcano Forge Shelf', 'he-volcano-shelf', 'floor', 'proposal'), entry('furn-he-volcano-lamp', 'Volcano Forge Lamp', 'he-volcano-lamp', 'floor', 'proposal'), entry('furn-he-volcano-stash', 'Volcano Forge Stash', 'he-volcano-stash', 'floor', 'proposal')
  ];
  var BY_ID = {}; CATALOG.forEach(function (e) { BY_ID[e.id] = e; });
  CATALOG.forEach(function (e) {   // high-end kinds join the seat + storage seams by form
    if (/-sofa$/.test(e.kind)) SEAT_KINDS[e.kind] = 1;
    if (/-stash$/.test(e.kind)) CONTAINER_CAPACITY[e.kind] = 24;
    if (/-shelf$/.test(e.kind)) CONTAINER_CAPACITY[e.kind] = 8;
  });

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function round2(v) { return Math.round(+v * 100) / 100; }   // non-finite passes through (NaN stays NaN) so bad coords fail closed downstream instead of laundering to 0
  function strictNum(v) { return typeof v === 'number' && isFinite(v); }
  function intIn(v, a, b) { return strictNum(v) && Math.floor(v) === v && v >= a && v <= b; }
  function sanitizePlacement(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    var e = typeof p.itemId === 'string' && Object.prototype.hasOwnProperty.call(BY_ID, p.itemId) ? BY_ID[p.itemId] : null;
    if (!e || e.id !== p.itemId || p.kind !== e.kind || typeof p.id !== 'string' || !p.id || p.id.length > 80 || !strictNum(p.x) || !strictNum(p.z)) return null;
    var rx = round2(p.x), rz = round2(p.z);
    if (!strictNum(rx) || !strictNum(rz)) return null;   // huge finite coords overflow the x100 rounding to Infinity — refuse, never persist a non-finite placement
    var r8 = intIn(p.r8, 0, 7) ? p.r8 : (intIn(p.q, 0, 3) ? p.q * 2 : null);
    if (r8 == null) return null;
    return { id: p.id, itemId: e.id, kind: e.kind, x: rx, z: rz, q: Math.round(r8 / 2) & 3, r8: r8 };
  }
  function sanitizeContents(raw, capacity) {
    var out = {}, used = 0;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !(capacity > 0)) return out;
    Object.keys(raw).slice(0, 64).forEach(function (id) {
      var n = raw[id];
      if (!id || id.length > 80 || !strictNum(n) || Math.floor(n) !== n || !(n > 0) || n > capacity - used) return;
      out[id] = n; used += n;
    });
    return used ? out : {};
  }
  function contentsUsed(contents) {
    return Object.keys(contents || {}).reduce(function (a, k) {
      var n = contents[k];
      return a + (strictNum(n) && Math.floor(n) === n && n > 0 ? n : 0);
    }, 0);
  }
  function placementSeq(id) {
    var m = /^pl-(\d+)$/.exec(String(id || ''));
    if (!m) return 0;
    var n = Number(m[1]);
    return Number.isSafeInteger(n) ? n : 0;
  }
  function cleanSeq(raw, homes) {
    var seq = Number.isSafeInteger(raw) && raw > 0 ? raw : 0;
    Object.keys(homes || {}).forEach(function (hid) {
      (homes[hid] || []).forEach(function (p) { var n = placementSeq(p.id); if (n > seq) seq = n; });
    });
    return seq;
  }
  function createStore(storage) {
    var data = { version: 1, seq: 0, homes: {}, containers: {} }, lastSaveOk = true, receipts = [];
    function emptyData() { return { version: 1, seq: 0, homes: {}, containers: {} }; }
    function cloneData() { return JSON.parse(JSON.stringify(data)); }
    function makeReceipt(action, homeId, ok, extra) { var r = { action: action, homeId: homeId || null, ok: !!ok, saveOk: lastSaveOk, at: Date.now() }; if (extra) Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); receipts.push(r); if (receipts.length > 80) receipts.splice(0, receipts.length - 80); return r; }
    function load() {
      var next = emptyData();
      try {
        var j = JSON.parse(storage.getItem(STORE_KEY) || 'null');
        if (j && j.homes && typeof j.homes === 'object') {
          next = { version: 1, seq: 0, homes: {}, containers: {} };
          var seenIds = Object.create(null);
          Object.keys(j.homes).forEach(function (hid) {
            var list = [];
            (Array.isArray(j.homes[hid]) ? j.homes[hid] : []).forEach(function (rawP) {
              var p = sanitizePlacement(rawP);
              if (p && !seenIds[p.id] && list.length < MAX_PER_HOME) { seenIds[p.id] = 1; list.push(p); }
            });
            if (list.length) next.homes[hid] = list;
          });
          next.seq = cleanSeq(j.seq, next.homes);
          if (j.containers && typeof j.containers === 'object') Object.keys(j.containers).forEach(function (hid) {
            var byPlacement = j.containers[hid]; if (!byPlacement || typeof byPlacement !== 'object') return;
            var cleanHome = {};
            (next.homes[hid] || []).forEach(function (p) {
              var c = sanitizeContents(byPlacement[p.id], CONTAINER_CAPACITY[p.kind] || 0);
              if (contentsUsed(c)) cleanHome[p.id] = c;
            });
            if (Object.keys(cleanHome).length) next.containers[hid] = cleanHome;
          });
        }
      } catch (e) { next = emptyData(); }
      data = next;
      return data;
    }
    function save() { try { storage.setItem(STORE_KEY, JSON.stringify(data)); lastSaveOk = true; } catch (e) { lastSaveOk = false; } return lastSaveOk; }
    load();
    return {
      reload: load,
      saveOk: function () { return lastSaveOk; },
      receipts: function () { return receipts.slice(); },
      placementsFor: function (homeId) { return (data.homes[homeId] || []).map(function (p) { return Object.assign({}, p); }); },
      setPlacements: function (homeId, list) {
        var before = cloneData();
        var seenIds = Object.create(null);
        Object.keys(data.homes).forEach(function (otherId) {
          if (otherId !== homeId) (data.homes[otherId] || []).forEach(function (p) { seenIds[p.id] = 1; });
        });
        var clean = [];
        (Array.isArray(list) ? list : []).forEach(function (rawP) {
          var p = sanitizePlacement(rawP);
          if (p && !seenIds[p.id] && clean.length < MAX_PER_HOME) { seenIds[p.id] = 1; clean.push(p); }
        });
        clean.forEach(function (p) { var n = placementSeq(p.id); if (n > data.seq) data.seq = n; });
        if (clean.length) data.homes[homeId] = clean; else delete data.homes[homeId];
        if (data.containers[homeId]) {
          var keep = {}; clean.forEach(function (p) { keep[p.id] = 1; });
          Object.keys(data.containers[homeId]).forEach(function (pid) { if (!keep[pid]) delete data.containers[homeId][pid]; });
          if (!Object.keys(data.containers[homeId]).length) delete data.containers[homeId];
        }
        if (!save()) { data = before; makeReceipt('setPlacements', homeId, false); return this.placementsFor(homeId); }
        makeReceipt('setPlacements', homeId, true, { count: clean.length }); return this.placementsFor(homeId);
      },
      contentsFor: function (homeId, placementId) {
        var c = data.containers[homeId] && data.containers[homeId][placementId];
        return Object.assign({}, c || {});
      },
      setContents: function (homeId, placementId, contents) {
        var placement = null;
        (data.homes[homeId] || []).forEach(function (p) { if (p.id === placementId) placement = p; });
        var before = cloneData(), clean = sanitizeContents(contents, placement ? CONTAINER_CAPACITY[placement.kind] || 0 : 0);
        if (!data.containers[homeId]) data.containers[homeId] = {};
        if (contentsUsed(clean)) data.containers[homeId][placementId] = clean; else delete data.containers[homeId][placementId];
        if (!Object.keys(data.containers[homeId]).length) delete data.containers[homeId];
        if (!save()) { data = before; makeReceipt('setContents', homeId, false, { placementId: placementId }); return this.contentsFor(homeId, placementId); }
        makeReceipt('setContents', homeId, true, { placementId: placementId, used: contentsUsed(clean) }); return this.contentsFor(homeId, placementId);
      },
      add: function (homeId, p) {
        var clean = sanitizePlacement(p); if (!clean) return null;
        var duplicate = false;
        Object.keys(data.homes).forEach(function (hid) {
          (data.homes[hid] || []).forEach(function (existing) { if (existing.id === clean.id) duplicate = true; });
        });
        if (duplicate) return null;
        var before = cloneData(), list = data.homes[homeId] || (data.homes[homeId] = []);
        if (list.length >= MAX_PER_HOME) return null;
        var seq = placementSeq(clean.id); if (seq > data.seq) data.seq = seq;
        list.push(clean); if (!save()) { data = before; makeReceipt('add', homeId, false, { placementId: clean.id }); return null; }
        makeReceipt('add', homeId, true, { placementId: clean.id, itemId: clean.itemId }); return Object.assign({}, clean);
      },
      remove: function (homeId, placementId) {
        var list = data.homes[homeId] || [], idx = -1;
        for (var i = 0; i < list.length; i++) if (list[i].id === placementId) { idx = i; break; }
        if (idx < 0) return null;
        var before = cloneData(), removed = list.splice(idx, 1)[0];
        if (!list.length) delete data.homes[homeId];
        if (data.containers[homeId]) { delete data.containers[homeId][placementId]; if (!Object.keys(data.containers[homeId]).length) delete data.containers[homeId]; }
        if (!save()) { data = before; makeReceipt('remove', homeId, false, { placementId: placementId }); return null; }
        makeReceipt('remove', homeId, true, { placementId: placementId, itemId: removed.itemId }); return Object.assign({}, removed);
      },
      allocateId: function () { if (data.seq >= Number.MAX_SAFE_INTEGER) return null; var before = data.seq; data.seq += 1; if (!save()) { data.seq = before; return null; } return 'pl-' + data.seq; },
      all: function () { return JSON.parse(JSON.stringify(data)); }
    };
  }

  function effectiveHomeId(b) {
    if (!b) return null;
    if (b.homeId) return b.homeId;
    if (b.recipe === 'home' && b.short) return 'home.' + b.short;
    return null;
  }
  function isHomeBuilding(b) {
    if (!b) return false;
    return !!(HOME_RECIPES[b.recipe] || b.homeId || /^home:/.test(String(b.id || '')));
  }
  function currentUserId() {
    try { return root.localStorage.getItem('shd_uid') || root.localStorage.getItem('shd_userid') || ''; } catch (e) { return ''; }
  }
  function ownershipProof(b, opts) {
    if (!isHomeBuilding(b)) return false;
    opts = opts || {};
    var uid = opts.userId != null ? opts.userId : currentUserId();
    if (b.ownerId && uid && String(b.ownerId) === String(uid)) return true;
    var hid = effectiveHomeId(b);
    if (opts.housedHomeId && hid && String(opts.housedHomeId) === String(hid)) return true;
    var ds = opts.deedStatus || (root.WorldHomeDeeds && root.WorldHomeDeeds._status);
    if (typeof ds === 'function') {
      var ids = [b.id, hid, b.homeName];
      for (var i = 0; i < ids.length; i++) if (ids[i] && ds(ids[i]) === 'mine') return true;
    }
    return false;
  }

  var GRID = 0.25;   // placement snap grid (metres)
  function snapGrid(v) { return Math.round(v / GRID) * GRID; }
  function panelSnap(v, len) {   // snap an along-wall coordinate to the wall panel centres the shell uses
    var n = Math.max(1, Math.floor(len / 2.2)), seg = len / n, best = v, bd = 1e9;
    for (var i = 0; i < n; i++) { var c = -len / 2 + (i + 0.5) * seg; if (Math.abs(c - v) < bd) { bd = Math.abs(c - v); best = c; } }
    return bd <= 0.6 ? best : snapGrid(v);
  }
  function normalizeCandidate(entryDef, b, x, z, q, P, furniture, r8) {
    r8 = r8 != null ? (r8 & 7) : ((q | 0) & 3) * 2; q = Math.round(r8 / 2) & 3;
    var m = P.metaFor(entryDef.kind, furniture), T = P.WALL_T || 0.2;
    var inner = { x0: -b.w / 2 + T, x1: b.w / 2 - T, z0: -b.d / 2 + T, z1: b.d / 2 - T };
    if (entryDef.surface === 'wall') {
      if (b.reef) {   // round shell: hang the frame on the circle, not the rect wall (lane V02R9 — rect wall z sat outside the shell radius, so reef frames never validated)
        var R = b.w / 2, rr = R - 0.6;   // reef radius check is centre + half-diagonal, so keep the centre 0.6 m inside
        var u = q === 0 ? [0, -1] : q === 1 ? [-1, 0] : q === 2 ? [0, 1] : [1, 0];
        var perp = (q === 0 || q === 2) ? [1, 0] : [0, 1], alongIn = (q === 0 || q === 2) ? x : z;
        var t = clamp(snapGrid(alongIn), -R * 0.55, R * 0.55);
        if (q === 2 && Math.abs(t) < 1.75) t = t < 0 ? -1.75 : 1.75;   // keep the frame off the door gap
        var s = Math.sqrt(Math.max(0, rr * rr - t * t));
        return { x: round2(u[0] * s + perp[0] * t), z: round2(u[1] * s + perp[1] * t), q: q, r8: q * 2, snapped: 'panel' };
      }
      var depth = m.fp[1] / 2;
      var alongX = clamp(panelSnap(x, b.w), inner.x0 + m.fp[0] / 2, inner.x1 - m.fp[0] / 2);
      var alongZ = clamp(panelSnap(z, b.d), inner.z0 + m.fp[0] / 2, inner.z1 - m.fp[0] / 2);
      if (q === 0) return { x: round2(alongX), z: round2(inner.z0 + depth + 0.02), q: 0, r8: 0, snapped: 'panel' };
      if (q === 1) return { x: round2(inner.x0 + depth + 0.02), z: round2(alongZ), q: 1, r8: 2, snapped: 'panel' };
      if (q === 2) return { x: round2(alongX), z: round2(inner.z1 - depth - 0.02), q: 2, r8: 4, snapped: 'panel' };
      return { x: round2(inner.x1 - depth - 0.02), z: round2(alongZ), q: 3, r8: 6, snapped: 'panel' };
    }
    x = snapGrid(x); z = snapGrid(z);
    var snapped = 'grid';
    // wall alignment assist: a piece facing into the room with its back near a wall snaps flush
    // (rect rooms only — reef shells are round, so the rect flush point can sit outside the
    // circle and fail validation; reef pieces keep the grid spot and validate radially)
    var hh = P.aabbHalf ? P.aabbHalf(m.fp[0], m.fp[1], r8 * Math.PI / 4) : [m.fp[0] / 2, m.fp[1] / 2];
    if (!b.reef && r8 === 0 && z - hh[1] - inner.z0 < 0.32) { z = inner.z0 + hh[1] + 0.02; snapped = 'wall'; }
    else if (!b.reef && r8 === 4 && inner.z1 - (z + hh[1]) < 0.32) { z = inner.z1 - hh[1] - 0.02; snapped = 'wall'; }
    else if (!b.reef && r8 === 2 && x - hh[0] - inner.x0 < 0.32) { x = inner.x0 + hh[0] + 0.02; snapped = 'wall'; }
    else if (!b.reef && r8 === 6 && inner.x1 - (x + hh[0]) < 0.32) { x = inner.x1 - hh[0] - 0.02; snapped = 'wall'; }
    return { x: round2(x), z: round2(z), q: q, r8: r8, snapped: snapped };
  }

  // Lived-in groupings (lane V02R9): accent spots around an anchor piece, existing kinds only.
  // Pure geometry — every spot still goes through validate()/place(), so an accent is only ever
  // offered where the real validator accepts it and only ever placed by consuming an owned piece.
  function accentSpotsFor(kind, x, z, r8, fp) {
    var form = kind, heForm = /^he-[a-z]+-(sofa|bed|table|shelf|lamp|stash)$/.exec(String(kind || ''));
    if (heForm) form = heForm[1] === 'bed' ? 'bed-pod' : heForm[1];   // high-end sets group like their core forms (homes-detail 2026-11-30)
    r8 = r8 != null ? (r8 & 7) : 0;
    var ang = r8 * Math.PI / 4, q = Math.round(r8 / 2) & 3;
    var f = [Math.sin(ang), Math.cos(ang)], lat = [Math.cos(ang), -Math.sin(ang)];   // front (+z local) / right (+x local), matching rotPtA(0,1)/(1,0)
    var hw = (fp && fp[0] ? fp[0] : 1) / 2, hd = (fp && fp[1] ? fp[1] : 1) / 2;
    function spot(k, role, dx, dz, sq) { return { kind: k, role: role, x: round2(x + dx), z: round2(z + dz), q: sq & 3, r8: (sq & 3) * 2 }; }
    function front(k, role, dist, sq) { return spot(k, role, f[0] * dist, f[1] * dist, sq == null ? q : sq); }
    function side(k, role, dist) { return spot(k, role, lat[0] * dist + f[0] * 0.1, lat[1] * dist + f[1] * 0.1, q); }
    function sides(k, role, dist) { return [side(k, role, dist), side(k, role, -dist)]; }   // suggestAccents keeps the first side the validator accepts
    // Planter fallbacks (lane V02R17): the level side spots sit in the busiest band of a
    // composed room — burrow chair planter spots overlap the recipe hydro-station (east)
    // and the bench cluster rug/planter (west), reef shelf/wardrobe side spots overlap
    // plan dressing — so sequential clusters finished planter-less while validator-clean
    // planter spots existed beside the anchor's front/back corners. These spots keep the
    // side distance and shift 1.1 m toward the front, then the back (front corner first:
    // it reads as a side planter and stays clear of the seat/use point on the centreline).
    // Appended after the level sides, so every cluster whose planter already fits keeps
    // its exact staging; every spot still goes through the real validator. The spots carry
    // a planterFallback flag: suggestSpot scores anchors on primary accent fit only, so a
    // fallback planter can complete a cluster but can never move an anchor (counting it in
    // the fit score pulled the chair-first burrow chair off its SE corner onto the back
    // row). The larger-piece guard still simulates the fallback planter, because grouped
    // placement will really place it.
    function planterFallbacks(role, dist) {
      var out = [];
      [1.1, -1.1].forEach(function (shift) {
        [dist, -dist].forEach(function (d) {
          var s = spot('planter', role, lat[0] * d + f[0] * shift, lat[1] * d + f[1] * shift, q);
          s.planterFallback = true; out.push(s);
        });
      });
      // Side-far planter tier (lane V02R18): in a saturated burrow the corner spots above
      // are blocked too (seq7 holo-shelf and seq8 wardrobe finished planter-less while a
      // validator-clean planter spot sat one step farther out at the same corner shift),
      // so the same front/back corner shifts repeat at dist + 0.75, appended after every
      // R17 spot. Same planterFallback flag: primary-fit anchor scoring still ignores
      // them, so they complete clusters without moving anchors, and every cluster whose
      // planter already fits keeps its exact staging.
      [1.1, -1.1].forEach(function (shift) {
        [dist + 0.75, -(dist + 0.75)].forEach(function (d) {
          var s = spot('planter', role, lat[0] * d + f[0] * shift, lat[1] * d + f[1] * shift, q);
          s.planterFallback = true; out.push(s);
        });
      });
      return out;
    }
    function planterSides(role, dist) { return sides('planter', role, dist).concat(planterFallbacks(role, dist)); }
    // Side-wall frame fallbacks (lane V02R12): a flush anchor's behind-wall frame overlaps the
    // anchor itself, so the cluster lost its art. These spots hang the frame on the side wall
    // beside the anchor, shifted toward the front so corner dressing cannot block the panel;
    // appended after the behind-wall spot, so composed clusters keep their R10/R11 staging.
    // Tier 2 (lane V02R13): level side-wall spots (no front shift), nearer wall first — the
    // front-shifted tier-1 spot panel-snaps to a blocked panel for a flush back-wall anchor
    // (front-first burrow bed: tier-1 snaps to z=-2.0, blocked, while the level spot snaps
    // to z=-2.67 and validates), so the cluster still lost its art. Appended after tier 1,
    // so every cluster that already hangs its frame keeps its exact staging.
    function frameFallbacks(role) {
      var shift = hd + 0.55, latD = hw + 1.0;
      var tier1 = [
        spot('gallery-frame', role, lat[0] * latD + f[0] * shift, lat[1] * latD + f[1] * shift, (q + 3) & 3),
        spot('gallery-frame', role, lat[0] * -latD + f[0] * shift, lat[1] * -latD + f[1] * shift, (q + 1) & 3)
      ];
      var nearFirst = (x * lat[0] + z * lat[1]) >= 0 ? [1, -1] : [-1, 1];   // anchor's lateral offset picks the nearer side wall
      var tier2 = nearFirst.map(function (sgn) {
        return spot('gallery-frame', role, lat[0] * latD * sgn, lat[1] * latD * sgn, sgn > 0 ? (q + 3) & 3 : (q + 1) & 3);
      });
      // Behind-wall lateral tier (lane V02R19): a centre-row anchor's behind-wall frame
      // spot wall-snaps onto blocked back-wall dressing and both side-wall tiers land on
      // composed clusters too (burrow seq5 sofa finished frame-less while the back wall
      // beside its corner was validator-clean), so the behind-wall spot repeats shifted
      // laterally along the same wall at hw + 0.15, then hw + 0.65, nearer side first.
      // Appended after tier 2, so every cluster that already hangs its frame keeps its
      // exact staging. The spots carry a frameFallback flag: suggestSpot scores anchors
      // on primary accent fit only (frame fallbacks skipped like planter/stash
      // fallbacks), so a lateral frame completes the cluster without moving the anchor.
      var tier3 = [];
      [hw + 0.15, hw + 0.65].forEach(function (d) {
        nearFirst.forEach(function (sgn) {
          var s = spot('gallery-frame', role, lat[0] * d * sgn - f[0] * 1.0, lat[1] * d * sgn - f[1] * 1.0, q);
          s.frameFallback = true; tier3.push(s);
        });
      });
      return tier1.concat(tier2).concat(tier3);
    }
    if (form === 'sofa' || form === 'bench') return [
      front('rug', 'in front of the seat', hd + 0.45),
      front('gallery-frame', 'on the wall behind the seat', -1.0)
    ].concat(frameFallbacks('on the wall beside the seat')).concat(planterSides('beside the seat', hw + 0.55));
    if (form === 'desk') return [   // the desk footprint already includes its chair, so no separate chair accent
      front('rug', 'in front of the desk', hd + 0.5),
      front('gallery-frame', 'on the wall behind the desk', -1.0)
    ].concat(frameFallbacks('on the wall beside the desk')).concat(planterSides('beside the desk', hw + 0.55));
    if (form === 'table') return [
      front('rug', 'in front of the table', hd + 0.45)
    ].concat(planterSides('beside the table', hw + 0.55));
    if (form === 'bed-pod') {
      var stashD = hw + 0.65, stashRotD = hw + 0.45;
      // Rotated stash fallbacks (lane V02R12): turned 90° and pulled slightly closer, the
      // chest slips into the gap between a flush bed and corner dressing where the
      // square-on spot is blocked (burrow: planter west, bed east, rotated chest between).
      var stashRot = [
        spot('stash', 'next to the bed', lat[0] * stashRotD + f[0] * 0.1, lat[1] * stashRotD + f[1] * 0.1, (q + 1) & 3),
        spot('stash', 'next to the bed', lat[0] * -stashRotD + f[0] * 0.1, lat[1] * -stashRotD + f[1] * 0.1, (q + 1) & 3)
      ];
      // Corner-shifted stash fallbacks (lane V02R18): on the reef dome the level and
      // rotated stash spots beside the diagonal bed-pod all land on plan dressing,
      // while validator-clean stash spots exist beside the bed's front/back corners
      // at the same side distance. Appended after the rotated spots, so every bed
      // whose stash already fits keeps its exact staging. The spots carry a
      // stashFallback flag: suggestSpot scores anchors on primary accent fit only
      // (stash fallbacks skipped like planter fallbacks), so a corner stash completes
      // the cluster without moving the bed off its primary ring spot.
      var stashCorner = [];
      [1.1, -1.1].forEach(function (shift) {
        [stashD, -stashD].forEach(function (d) {
          var s = spot('stash', 'next to the bed', lat[0] * d + f[0] * shift, lat[1] * d + f[1] * shift, q);
          s.stashFallback = true; stashCorner.push(s);
        });
      });
      return [
        front('rug', 'beside the bed', hd + 0.6),
        front('gallery-frame', 'on the wall behind the bed', -1.0)
      ].concat(frameFallbacks('on the wall beside the bed')).concat(sides('stash', 'next to the bed', stashD)).concat(stashRot).concat(stashCorner);
    }
    if (form === 'chair' || form === 'stool') return [
      front('gallery-frame', 'on the wall behind the seat', -1.0)
    ].concat(frameFallbacks('on the wall beside the seat')).concat(planterSides('beside the seat', 0.75));
    if (form === 'shelf' || form === 'holo-shelf') return [
      front('rug', 'in front of it', hd + 0.45)
    ].concat(planterSides('beside it', hw + 0.55));
    if (form === 'wardrobe' || form === 'stash') return planterSides('beside it', hw + 0.55);
    return [];
  }

  // Intentional default spots (lane V02R10): ordered candidate anchors so a piece lands in a
  // grouped, lived-in spot instead of wherever the ghost first found room. Pure geometry —
  // suggestSpot() still runs every candidate through the real validator and scores it by how
  // many accent kinds fit around it, row/arc alignment with pieces already placed, and
  // clearance (a crammed spot scores down). Rect rooms anchor on wall rows, back wall first;
  // reef shells anchor on the ring facing the centre, clear of the door sector.
  function defaultCandidates(b, entryDef, fp) {
    var out = [];
    var hw = (fp && fp[0] ? fp[0] : 1) / 2, hd = (fp && fp[1] ? fp[1] : 1) / 2;
    if (b.reef) {
      var R = b.w / 2;
      if (entryDef.surface === 'wall') {
        [0, 1, 3, 2].forEach(function (q) {
          for (var t = -3; t <= 3; t += 1.5) out.push({ x: (q === 0 || q === 2) ? t : 0, z: (q === 0 || q === 2) ? 0 : t, q: q, r8: q * 2, zone: 'shell wall' });
        });
        return out;
      }
      var ring = Math.max(2, R - 2.4 - hd);
      function ringRow(radius, degOff, zone, fallback, deep) {
        for (var deg = 180 + degOff; deg < 540; deg += 15) {   // start at the back of the shell, sweep round, door sector last
          var th = deg * Math.PI / 180, px = Math.sin(th) * radius, pz = Math.cos(th) * radius;
          if (pz > radius * 0.55 && Math.abs(px) < 2.2) continue;   // door corridor sector
          var r8 = (Math.round((deg + 180) / 45) & 7);
          var cand = { x: round2(px), z: round2(pz), q: Math.round(r8 / 2) & 3, r8: r8, zone: zone };
          if (fallback) cand.ringFallback = true;   // ring fallback tier flag (lane V02R15): suggestSpot penalises these below every primary ring spot
          if (deep) cand.ringDeepFallback = true;   // deep ring tier flag (lane V02R18): suggestSpot penalises these below every R15 fallback spot as well
          out.push(cand);
        }
      }
      ringRow(ring, 0, 'shell ring', false);
      // Ring fallback tiers (lane V02R15): the single 15° ring exhausts once three grouped
      // clusters sit on it (reef home: chair+sofa+desk left 0/21 bed-pod ring spots valid,
      // 19 blocked + 2 door, while thousands of validator-clean spots exist off-ring).
      // Appended after the primary ring and tier-penalised in suggestSpot, so a fallback
      // spot only ever wins when no primary ring spot validates: the fine ring keeps the
      // composed radius at half-step angles, the inner rings step toward the rest centre
      // (the reef validator still gates centre clearance), the outer rings hug the shell.
      ringRow(ring, 7.5, 'shell ring (fine)', true);
      ringRow(ring - 0.75, 0, 'inner ring', true);
      ringRow(ring - 1.5, 0, 'inner ring', true);
      ringRow(ring + 0.75, 0, 'outer ring', true);
      ringRow(ring + 1.25, 0, 'outer ring', true);
      // Deep ring tiers (lane V02R18): the R15 rows exhaust deep into a sequential reef
      // home (19th cluster holo-shelf refused 0/123 while a dense scan finds 372
      // validator-clean spots, mostly at half-step angles on the inner/outer radii and
      // on the next radius steps in and out). Appended after every R15 row and
      // tier-penalised below them in suggestSpot, so a deep spot only ever wins when no
      // primary or R15 fallback spot validates: fine angles on the existing fallback
      // radii, then one deeper inner radius and one farther outer radius, each at both
      // angle offsets (the reef validator still gates centre clearance and the shell).
      ringRow(ring - 0.75, 7.5, 'inner ring (fine)', true, true);
      ringRow(ring - 1.5, 7.5, 'inner ring (fine)', true, true);
      ringRow(ring + 0.75, 7.5, 'outer ring (fine)', true, true);
      ringRow(ring + 1.25, 7.5, 'outer ring (fine)', true, true);
      ringRow(ring - 2.25, 0, 'inner ring (deep)', true, true);
      ringRow(ring - 2.25, 7.5, 'inner ring (deep)', true, true);
      ringRow(ring + 1.75, 0, 'outer ring (deep)', true, true);
      ringRow(ring + 1.75, 7.5, 'outer ring (deep)', true, true);
      return out;
    }
    var T = 0.2, inner = { x0: -b.w / 2 + T, x1: b.w / 2 - T, z0: -b.d / 2 + T, z1: b.d / 2 - T };
    if (entryDef.surface === 'wall') {
      [0, 1, 3, 2].forEach(function (q) {
        var len = (q === 0 || q === 2) ? b.w : b.d, n = Math.max(1, Math.floor(len / 2.2)), seg = len / n;
        for (var i = 0; i < n; i++) {
          var c = round2(-len / 2 + (i + 0.5) * seg);
          out.push({ x: (q === 0 || q === 2) ? c : 0, z: (q === 0 || q === 2) ? 0 : c, q: q, r8: q * 2, zone: q === 0 ? 'back wall' : q === 2 ? 'front wall' : 'side wall' });
        }
      });
      return out;
    }
    function row(r8, fixed, from, to, zone, flush, centreFallback) {
      var mid = (from + to) / 2, vals = [];
      for (var v = from; v <= to + 1e-6; v += 0.75) vals.push(round2(v));
      vals.sort(function (a, c) { return Math.abs(a - mid) - Math.abs(c - mid); });   // centre-out: balanced clusters, corners stay breathing room
      vals.forEach(function (v) {
        var cand = r8 === 0 || r8 === 4 ? { x: v, z: fixed, q: Math.round(r8 / 2) & 3, r8: r8, zone: zone }
          : { x: fixed, z: v, q: Math.round(r8 / 2) & 3, r8: r8, zone: zone };
        if (flush) cand.flush = true;   // flush tier flag (lane V02R14): suggestSpot penalises these below every off-wall spot
        if (centreFallback) cand.centreFallback = true;   // centre fallback tier flag (lane V02R16): suggestSpot penalises these below every existing candidate
        out.push(cand);
      });
    }
    var off = (entryDef.kind === 'sofa' || entryDef.kind === 'bench' || entryDef.kind === 'desk' || entryDef.kind === 'bed-pod' || entryDef.kind === 'chair' || entryDef.kind === 'stool') ? 0.55 : 0.02;   // frame-accent pieces sit off the wall so their wall art hangs behind them instead of overlapping the anchor
    row(0, inner.z0 + hd + off, inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'back wall');
    row(2, inner.x0 + hw + off, inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'west wall');
    row(6, inner.x1 - hw - off, inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'east wall');
    row(4, inner.z1 - hd - off, inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'front wall');
    if (off > 0.02) {   // flush fallback rows (lane V02R11): appended after every off-wall row, so a flush spot (wall art cannot hang behind it) only ever wins when no off-wall spot validates — e.g. a burrow bed-pod whose off-wall front spot blocks a use point while the flush corner spot is clean. Row order alone cannot enforce that (lane V02R14): a flush spot can outscore off-wall spots by borrowing the +4 row-alignment bonus from another cluster's wall frame, so these rows carry a flush flag and suggestSpot tier-penalises them
      row(0, inner.z0 + hd + 0.02, inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'back wall', true);
      row(2, inner.x0 + hw + 0.02, inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'west wall', true);
      row(6, inner.x1 - hw - 0.02, inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'east wall', true);
      row(4, inner.z1 - hd - 0.02, inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'front wall', true);
    }
    // Centre fallback rows (lane V02R12): when every wall row is taken, validator-clean
    // mid-room spots can still exist (front-first burrow staging left 136 desk spots the
    // wall rows could not reach). suggestSpot tier-penalises these so a wall spot always
    // wins when one validates; the centre only finishes a room whose walls are full.
    row(0, -1.5, inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'room centre');
    row(4, 1.5, inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'room centre');
    // Centre fallback rows/columns (lane V02R16): the two centre rows above still refuse a
    // full-catalog burrow shelf (0/68 candidates validate while a dense scan finds 516
    // validator-clean spots, mostly mid-room side-facing columns and the z=0 row the two
    // centre rows never reach). Appended after every existing candidate and tier-penalised
    // in suggestSpot, so a fallback spot only ever wins when no wall, flush, or centre-row
    // spot validates: quarter-offset rows near the middle plus side-facing centre columns.
    var midZ = (inner.z0 + inner.z1) / 2, dzC = (inner.z1 - inner.z0) / 10;
    var midX = (inner.x0 + inner.x1) / 2, dxC = (inner.x1 - inner.x0) / 5;
    row(0, round2(midZ - dzC), inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'room centre', false, true);
    row(4, round2(midZ + dzC), inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'room centre', false, true);
    row(0, round2(midZ), inner.x0 + hw + 0.25, inner.x1 - hw - 0.25, 'room centre', false, true);
    row(2, round2(midX - dxC), inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'room centre', false, true);
    row(6, round2(midX + dxC), inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'room centre', false, true);
    row(2, round2(midX), inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'room centre', false, true);
    row(6, round2(midX), inner.z0 + hd + 0.75, inner.z1 - hd - 0.75, 'room centre', false, true);
    return out;
  }

  function validateCandidate(P, b, furniture, existing, candidate) {
    var temp = Object.assign({}, b, { placedFurniture: existing.concat([candidate]) });
    var L = P.makeLayout(temp, furniture);
    var accepted = (L.placed || []).some(function (p) { return p.id === candidate.id; });
    if (!accepted) return { ok: false, msg: 'That spot is blocked', layout: L };
    if (!L.open && P.reachability(L, { doorClosed: true }).inside !== 0) return { ok: false, msg: 'Placement would break the room shell', layout: L };
    var reach = P.reachability(L);
    var badUse = L.uses.some(function (u) { return !reach.ok(u.x, u.z); });
    var badNpc = L.npcs.some(function (n) { return !reach.ok(n.x, n.z); });
    if (badUse || badNpc) return { ok: false, msg: 'That spot would block a doorway or use point', layout: L };
    var item = null;
    L.items.forEach(function (it) { if (it.placed && it.placementId === candidate.id) item = it; });
    if (item && SEAT_KINDS[item.kind]) {
      var ang = (item.r8 != null ? item.r8 : item.q * 2) * Math.PI / 4;
      var f = P.rotPtA ? P.rotPtA(0, 1, ang) : P.rotPt(0, 1, item.q);
      var frontExtent = Math.abs(f[0]) * item.rect.hx + Math.abs(f[1]) * item.rect.hz;
      var ax = item.x + f[0] * (frontExtent + 0.55), az = item.z + f[1] * (frontExtent + 0.55);
      if (!reach.ok(ax, az)) return { ok: false, msg: 'Seat would be blocked', layout: L, item: item };
    }
    return { ok: true, msg: 'Ready to place', layout: L, item: item };
  }

  function create(opts) {
    opts = opts || {};
    var P = opts.P || (root.buildWorldInteriorsV3 && root.buildWorldInteriorsV3.pure);
    var furniture = opts.furniture || root.SHADDAI_FURNITURE || null;
    var inv = opts.inventory || root.ShdInv;
    var store = opts.store || createStore(opts.storage || root.localStorage);
    function fail(msg) { return { ok: false, msg: msg }; }
    function resolveBuilding(input) {
      if (!input) return null;
      if (typeof input === 'object') return input;
      return opts.getBuilding ? opts.getBuilding(input) : null;
    }
    function owned(b) { return opts.isOwnedHome ? !!opts.isOwnedHome(b) : ownershipProof(b, opts); }
    function apply(b, placements) {
      if (root.WorldSit && root.WorldSit.isSeated && root.WorldSit.isSeated()) root.WorldSit.stand();
      if (b.reef && root.WorldReefInteriors && root.WorldReefInteriors.setPlacedFurniture) return root.WorldReefInteriors.setPlacedFurniture(b.id, placements);
      if (opts.applyPlacements) return opts.applyPlacements(b, placements);
      if (opts.interiors && opts.interiors.setPlacedFurniture) return opts.interiors.setPlacedFurniture(b.id, placements);
      b.placedFurniture = placements; return true;
    }
    function afterChange() {
      if (opts.saves && opts.saves.saveNow) { try { opts.saves.saveNow(); } catch (e) { } }
      if (opts.onChange) { try { opts.onChange(); } catch (e) { } }
    }
    function ownedItems() {
      if (!inv || !inv.get) return [];
      return CATALOG.filter(function (e) { return inv.get(e.id) > 0; }).map(function (e) {
        return { id: e.id, name: e.name, kind: e.kind, surface: e.surface, source: e.source, count: inv.get(e.id) };
      });
    }
    function list(input) {
      var b = resolveBuilding(input); if (!b) return [];
      return store.placementsFor(b.id).map(function (p) {
        var e = BY_ID[p.itemId] || null;
        var row = { id: p.id, itemId: p.itemId, name: e ? e.name : p.kind, kind: p.kind, surface: e ? e.surface : 'floor', x: p.x, z: p.z, q: p.q, r8: p.r8 != null ? p.r8 : p.q * 2 };
        if (CONTAINER_CAPACITY[p.kind]) {
          var contents = store.contentsFor ? store.contentsFor(b.id, p.id) : {};
          row.storage = { capacity: CONTAINER_CAPACITY[p.kind], used: contentsUsed(contents), contents: contents };
        }
        return row;
      });
    }
    function findPlacement(b, placementId) {
      var found = null;
      store.placementsFor(b.id).forEach(function (p) { if (p.id === placementId) found = p; });
      return found;
    }
    function storageGate(input, placementId, opts) {
      var b = resolveBuilding(input); if (!b) return { error: fail('No home selected') };
      if (!isHomeBuilding(b)) return { error: fail('Storage furniture only works in a home') };
      if (!owned(b)) return { error: fail('This home is not yours') };
      var p = findPlacement(b, placementId); if (!p) return { error: fail('That piece is not placed here') };
      var cap = CONTAINER_CAPACITY[p.kind] || 0; if (!cap) return { error: fail('That piece does not store items') };
      if (opts && opts.playerLocal) {
        var d = Math.hypot(opts.playerLocal.x - p.x, opts.playerLocal.z - p.z);
        if (!(d <= 3.5)) return { error: fail('Move closer to use storage') };   // NaN distance refuses too — a bad player position never opens storage remotely
      }
      if (!store.contentsFor || !store.setContents) return { error: fail('Storage offline') };
      return { b: b, placement: p, capacity: cap, contents: store.contentsFor(b.id, p.id) };
    }
    function containers(input) {
      return list(input).filter(function (p) { return !!p.storage; });
    }
    function deposit(input, placementId, itemId, count, opts) {
      var g = storageGate(input, placementId, opts); if (g.error) return g.error;
      var id = String(itemId || '').slice(0, 80), n = Math.floor(+count);
      if (!id || !(n > 0)) return fail('Choose an item and count');
      if (!inv || !inv.take || inv.get(id) < n) return fail('You do not own that many');
      if (contentsUsed(g.contents) + n > g.capacity) return fail('Storage is full');
      if (!inv.take(id, n)) return fail('You do not own that many');
      if (inv.saveOk && !inv.saveOk()) { inv.add(id, n); return fail('Inventory storage failed; item returned'); }
      var next = Object.assign({}, g.contents); next[id] = (next[id] || 0) + n;
      try { store.setContents(g.b.id, placementId, next); if (store.saveOk && !store.saveOk()) throw new Error('storage save failed'); } catch (e) { inv.add(id, n); return fail('Storage failed; item returned'); }
      afterChange();
      return { ok: true, msg: 'Stored ' + n + ' × ' + id, placement: g.placement, storage: { capacity: g.capacity, used: contentsUsed(next), contents: next }, receipt: { action: 'deposit', item: id, n: n, homeId: g.b.id, placementId: placementId, saveOk: true } };
    }
    function withdraw(input, placementId, itemId, count, opts) {
      var g = storageGate(input, placementId, opts); if (g.error) return g.error;
      var id = String(itemId || '').slice(0, 80), n = Math.floor(+count);
      if (!id || !(n > 0)) return fail('Choose an item and count');
      if (!inv || !inv.add) return fail('Inventory offline');
      if ((g.contents[id] || 0) < n) return fail('That item is not stored here');
      var before = inv.get(id), after = inv.add(id, n);
      if (!(after >= before + n) || (inv.saveOk && !inv.saveOk())) return fail('Inventory offline');
      var next = Object.assign({}, g.contents); next[id] -= n; if (next[id] <= 0) delete next[id];
      try { store.setContents(g.b.id, placementId, next); if (store.saveOk && !store.saveOk()) throw new Error('storage save failed'); } catch (e) { if (inv.take) inv.take(id, n); return fail('Storage failed; item left in place'); }
      afterChange();
      return { ok: true, msg: 'Took ' + n + ' × ' + id, placement: g.placement, storage: { capacity: g.capacity, used: contentsUsed(next), contents: next }, receipt: { action: 'withdraw', item: id, n: n, homeId: g.b.id, placementId: placementId, saveOk: true } };
    }
    function geoValidate(b, e, existing, x, z, q, r8) {   // geometry only: normalize + the real layout/reef validator, no ownership gate
      var n = normalizeCandidate(e, b, x, z, q, P, furniture, r8);
      if (!isFinite(n.x) || !isFinite(n.z)) return fail('That spot is blocked');   // bad coords/room dims fail closed — never normalize onto a real spot
      var candidate = { id: 'pl-candidate', itemId: e.id, kind: e.kind, x: n.x, z: n.z, q: n.q, r8: n.r8 };
      if (b.reef) {   // reef seam: round-shell validation lives in WorldReefInteriors (door corridor, rest centre, plan overlaps)
        var RI = root.WorldReefInteriors;
        if (!RI || !RI.validatePlaced) return fail('Reef home offline');
        var rv = RI.validatePlaced(b.reefType, existing, { id: candidate.id, kind: candidate.kind, x: candidate.x, z: candidate.z, ry: candidate.r8 * Math.PI / 4 });
        rv.candidate = candidate; rv.building = b; rv.entry = e; rv.snapped = n.snapped;
        return rv;
      }
      var v = validateCandidate(P, b, furniture, existing, candidate);
      v.candidate = candidate; v.building = b; v.entry = e; v.snapped = n.snapped;
      return v;
    }
    function validate(input, itemId, x, z, q, r8) {
      var b = resolveBuilding(input); if (!b) return fail('No home selected');
      if (!isHomeBuilding(b)) return fail('Furniture can only be placed in a home');
      if (!owned(b)) return fail('This home is not yours');
      var e = BY_ID[itemId]; if (!e) return fail('Unknown furniture');
      if (!inv || inv.get(itemId) < 1) return fail('You do not own that furniture');
      var existing = store.placementsFor(b.id);
      if (existing.length >= MAX_PER_HOME) return fail('This home is full');
      return geoValidate(b, e, existing, x, z, q, r8);
    }
    function accentsFitAt(b, e, existing, cand, primaryOnly) {   // accent kinds that geometrically fit around a candidate anchor (ownership not required — this is spot potential); primaryOnly skips planter/stash fallback spots so anchor scoring keeps its composed staging (lanes V02R17/V02R18)
      var m = P.metaFor(e.kind, furniture), withAnchor = existing.concat([{ id: 'pl-anchor', itemId: e.id, kind: e.kind, x: cand.x, z: cand.z, q: cand.q, r8: cand.r8 }]);
      var fit = [], seen = {};
      accentSpotsFor(e.kind, cand.x, cand.z, cand.r8, m.fp).forEach(function (s) {
        if (seen[s.kind] || (primaryOnly && (s.planterFallback || s.stashFallback || s.frameFallback))) return;
        var ae = null; CATALOG.forEach(function (c) { if (!ae && c.kind === s.kind) ae = c; });
        if (ae && geoValidate(b, ae, withAnchor, s.x, s.z, s.q, s.r8).ok) { seen[s.kind] = 1; fit.push(s.kind); }
      });
      return fit;
    }
    function suggestSpot(input, itemId) {
      var b = resolveBuilding(input); if (!b || !isHomeBuilding(b) || !owned(b)) return null;
      var e = BY_ID[itemId]; if (!e || !inv || inv.get(itemId) < 1) return null;
      var existing = store.placementsFor(b.id);
      if (existing.length >= MAX_PER_HOME) return null;
      var m = P.metaFor(e.kind, furniture), best = null;
      // Corner completion (lane V02R11): once a cluster exists, front-half candidates earn a
      // small bonus scaled by their quadrant's deficit vs the fullest quadrant (occupancy from
      // the real layout, recipe + placed, ceiling lights excluded as overhead dressing), so
      // later clusters finish the emptier front corner instead of scattering mid-wall. Capped
      // below one accent and below row alignment, so the composed back row is never broken;
      // no bonus for the first anchor or on reef shells.
      var quad = null, maxQuad = 0;
      if (!b.reef && existing.length) {
        try {
          quad = { NW: 0, NE: 0, SW: 0, SE: 0 };
          P.makeLayout(Object.assign({}, b, { placedFurniture: existing }), furniture).items.forEach(function (it) {
            if (it.kind !== 'ceiling-light') quad[(it.z < 0 ? 'N' : 'S') + (it.x < 0 ? 'W' : 'E')]++;
          });
          maxQuad = Math.max(quad.NW, quad.NE, quad.SW, quad.SE);
        } catch (err) { quad = null; }
      }
      // Larger-piece guard (lane V02R12): a small flexible piece must not consume the last
      // viable spot of a larger owned piece still waiting to be placed — burrow chair-first
      // staging took the SW corner and its grouped frame stranded the bed-pod, whose only
      // spot was that corner. For each larger owned floor kind, precompute its currently
      // valid candidate spots; a candidate whose grouped cluster (anchor + owned accents)
      // blocks every one of them is penalised below any preserving candidate. Rect rooms
      // only — reef ring staging is untouched.
      var guardKinds = [];
      if (!b.reef) {
        var candArea = m.fp[0] * m.fp[1], seenKind = {};
        CATALOG.forEach(function (e2) {
          if (e2.surface !== 'floor' || e2.kind === e.kind || seenKind[e2.kind] || !inv.get(e2.id)) return;
          var m2 = P.metaFor(e2.kind, furniture);
          if (m2.fp[0] * m2.fp[1] <= candArea) return;
          seenKind[e2.kind] = 1;
          var spots = [], cands2 = defaultCandidates(b, e2, m2.fp);
          for (var ci = 0; ci < cands2.length && spots.length < 8; ci++) {   // scarcity cap: a kind with 8+ valid wall spots cannot be stranded by one cluster, so stop scanning and leave it unguarded; centre-tier spots never count as preservation — the guard protects the composed wall spot, not a mid-room fallback
            if (cands2[ci].zone === 'room centre') continue;
            var v2 = geoValidate(b, e2, existing, cands2[ci].x, cands2[ci].z, cands2[ci].q, cands2[ci].r8);
            if (v2.ok) spots.push(v2.candidate);
          }
          if (spots.length && spots.length < 8) guardKinds.push({ entry: e2, spots: spots });
        });
      }
      function strandsLarger(cand) {
        if (!guardKinds.length) return false;
        // Unique sim ids: geoValidate stamps every candidate 'pl-candidate' and the layout
        // acceptance check matches by id, so shared ids would let a blocked larger piece
        // falsely read as accepted through the simulated cluster's own pieces.
        var sim = existing.concat([Object.assign({}, cand, { id: 'pl-guard-anchor' })]), seenA = {}, simN = 0;
        accentSpotsFor(e.kind, cand.x, cand.z, cand.r8, m.fp).forEach(function (s) {
          if (seenA[s.kind]) return;
          var ae = null; CATALOG.forEach(function (c3) { if (!ae && c3.kind === s.kind && inv.get(c3.id) > 0) ae = c3; });
          if (!ae) return;
          var av = geoValidate(b, ae, sim, s.x, s.z, s.q, s.r8);
          if (av.ok) { seenA[s.kind] = 1; sim.push(Object.assign({}, av.candidate, { id: 'pl-guard-accent-' + (++simN) })); }
        });
        return guardKinds.some(function (g) {
          return !g.spots.some(function (vs) { return geoValidate(b, g.entry, sim, vs.x, vs.z, vs.q, vs.r8).ok; });
        });
      }
      var scored = [];
      defaultCandidates(b, e, m.fp).forEach(function (c, idx) {
        var v = geoValidate(b, e, existing, c.x, c.z, c.q, c.r8);
        if (!v.ok) return;
        var cand = v.candidate, fit = accentsFitAt(b, e, existing, cand, true);   // primary fit scores the anchor (lanes V02R17/V02R18): planter/stash fallbacks complete clusters without moving anchors
        var score = fit.length * 3 - idx * 0.01, minD = 1e9, aligned = false, cornerBonus = 0;
        if (quad && cand.z >= 0) { cornerBonus = Math.min(maxQuad - quad[(cand.x < 0 ? 'SW' : 'SE')], 3) * 0.25; score += cornerBonus; }   // max +0.75: stays under the row-alignment margin (aligned back-row desk 10.94 vs unaligned fit-3 east desk 9.75), so composition wins and corners only break scatter ties
        existing.forEach(function (p) {
          var d = Math.hypot(p.x - cand.x, p.z - cand.z); if (d < minD) minD = d;
          if (b.reef) { var a1 = Math.atan2(p.x, p.z), a2 = Math.atan2(cand.x, cand.z); if (Math.abs(a1 - a2) < 1.05) aligned = true; }
          else if ((p.r8 != null ? p.r8 : p.q * 2) === cand.r8 && Math.abs(p.z - cand.z) < 0.35) aligned = true;
        });
        if (aligned) score += 4;                       // joins the existing cluster row/arc instead of scattering (outweighs one accent, never two)
        if (minD >= 2.2) score += 1; else if (minD < 1.2) score -= 2;   // breathing room, never crammed
        if (c.zone === 'room centre') score -= 50;     // centre tier (lane V02R12): any validating wall spot outranks the centre
        if (c.centreFallback) score -= 30;             // centre fallback tier (lane V02R16): 30 outweighs the largest raw advantage a fallback spot can hold over an existing centre-row spot (fallback max ~14 = fit 9 + alignment 4 + breathing 1 + corner 0.75 - idx; existing centre min ~-10.4 = crammed -2 - idx - stranded 7, before the shared -50), so a fallback spot only wins when no existing candidate validates and composed staging is never displaced
        if (c.ringFallback) score -= 25;               // ring fallback tier (lane V02R15): 25 outweighs the largest raw advantage a fallback spot can hold over a primary ring spot (fallback max 14 = fit 9 + arc 4 + breathing 1; primary min -2.24 = fit 0 - crammed 2 - idx), so a fallback spot only wins when no primary ring spot validates and composed ring staging is never displaced
        if (c.ringDeepFallback) score -= 25;           // deep ring tier (lane V02R18): a further 25 outweighs the largest raw advantage a deep spot can hold over an R15 fallback winner (fit 9 + arc 4 + breathing swing 3 = 16), so a deep spot only wins when no primary or R15 fallback candidate validates and fallback staging is never displaced
        var stranded = strandsLarger(cand);
        if (stranded) score -= 7;                      // outweighs two accents: never trade a whole larger piece for cluster dressing
        scored.push({ c: c, cand: cand, fit: fit, score: score, cornerBonus: cornerBonus, stranded: stranded });
      });
      // Flush tier (lane V02R14): a flush spot whose cluster fits strictly fewer accents than
      // the best non-stranding off-wall spot drops below every off-wall spot (still above the
      // centre) — it may not trade its own frame accent for borrowed row alignment (home
      // reversed-order chair aligned with the bed cluster's wall frame and won planter-only
      // over off-wall frame+planter spots). A flush spot that fits as many accents as the
      // best off-wall spot competes on score as before: its art hangs via the side fallbacks,
      // and demoting it would cost real accents elsewhere (reversed-order sofa, front-first
      // burrow bed). 25 outweighs the largest composition advantage a flush spot can borrow
      // (alignment 4 + breathing 1 + corner 0.75, plus the accent gap itself).
      var bestOffWallFit = -1;
      scored.forEach(function (s) { if (!s.c.flush && s.c.zone !== 'room centre' && !s.stranded && s.fit.length > bestOffWallFit) bestOffWallFit = s.fit.length; });
      scored.forEach(function (s) {
        var score = s.score - (s.c.flush && s.fit.length < bestOffWallFit ? 25 : 0);
        if (!best || score > best.score) best = { itemId: itemId, kind: e.kind, x: s.cand.x, z: s.cand.z, q: s.cand.q, r8: s.cand.r8, zone: s.c.zone, accentsFit: s.fit, score: round2(score), cornerBonus: round2(s.cornerBonus), strandsLarger: s.stranded, flush: !!s.c.flush, ringFallback: !!s.c.ringFallback, ringDeepFallback: !!s.c.ringDeepFallback, centreFallback: !!s.c.centreFallback };
      });
      if (best) best.accentsFit = accentsFitAt(b, e, existing, best, false);   // report the winner's full fit incl. planter fallbacks (lane V02R17); the score above stays primary-fit based
      return best;
    }
    function placeGrouped(input, itemId) {
      var spot = suggestSpot(input, itemId);
      if (!spot) return fail('No grouped spot fits that piece here');
      var r = place(input, itemId, spot.x, spot.z, spot.q, spot.r8);
      if (!r.ok) return r;
      var placedAccents = [];
      suggestAccents(input, r.placement.id).forEach(function (a) {
        var ar = place(input, a.itemId, a.x, a.z, a.q, a.r8);
        if (ar.ok) placedAccents.push({ kind: a.kind, role: a.role, placement: ar.placement });
      });
      return { ok: true, msg: 'Placed ' + r.placement.kind + ' at the ' + spot.zone + (placedAccents.length ? ' with ' + placedAccents.length + ' accent' + (placedAccents.length > 1 ? 's' : '') : ''), placement: r.placement, accents: placedAccents, spot: spot, layout: r.layout };
    }
    function place(input, itemId, x, z, q, r8) {
      var v = validate(input, itemId, x, z, q, r8);
      if (!v.ok) return v;
      var b = v.building, allocatedId = store.allocateId(); if (!allocatedId) return fail('Placement storage failed');
      var candidate = Object.assign({}, v.candidate, { id: allocatedId });
      if (!inv.take(itemId, 1)) return fail('You do not own that furniture');
      if (inv.saveOk && !inv.saveOk()) { inv.add(itemId, 1); return fail('Inventory storage failed; furniture returned'); }
      try {
        if (!store.add(b.id, candidate)) throw new Error('store full');
        apply(b, store.placementsFor(b.id));
      } catch (e) {
        try { store.remove(b.id, candidate.id); apply(b, store.placementsFor(b.id)); } catch (e2) { }
        inv.add(itemId, 1);
        return fail('Placement failed; furniture returned');
      }
      afterChange();
      return { ok: true, msg: 'Placed ' + v.entry.name, placement: candidate, layout: v.layout, receipt: { action: 'place', item: itemId, homeId: b.id, placementId: candidate.id, saveOk: true } };
    }
    function pickup(input, placementId, pickOpts) {
      pickOpts = pickOpts || {};
      var b = resolveBuilding(input); if (!b) return fail('No home selected');
      if (!isHomeBuilding(b)) return fail('Furniture can only be placed in a home');
      if (!owned(b)) return fail('This home is not yours');
      var existing = store.placementsFor(b.id), found = null;
      existing.forEach(function (p) { if (p.id === placementId) found = p; });
      if (!found) return fail('That piece is not placed here');
      if (pickOpts.playerLocal) {
        var d = Math.hypot(pickOpts.playerLocal.x - found.x, pickOpts.playerLocal.z - found.z);
        if (!(d <= 3.5)) return fail('Move closer to pick that up');   // NaN distance refuses too — a bad player position never picks up remotely
      }
      if (CONTAINER_CAPACITY[found.kind] && store.contentsFor && contentsUsed(store.contentsFor(b.id, placementId))) return fail('Empty storage before pickup');
      if (!inv || !inv.add) return fail('Inventory offline');
      var before = inv.get(found.itemId);
      var removed = store.remove(b.id, placementId);
      if (!removed) return fail(store.saveOk && !store.saveOk() ? 'Pickup storage failed; piece left in place' : 'That piece is not placed here');
      try { apply(b, store.placementsFor(b.id)); } catch (e) {
        try { store.add(b.id, removed); apply(b, store.placementsFor(b.id)); } catch (e2) { }
        return fail('Pickup failed; piece left in place');
      }
      var after = inv.add(found.itemId, 1);
      if (!(after > before) || (inv.saveOk && !inv.saveOk())) {
        try { store.add(b.id, removed); apply(b, store.placementsFor(b.id)); } catch (e) { }
        return fail('Pickup failed; piece left in place');
      }
      afterChange();
      var e = BY_ID[found.itemId];
      return { ok: true, msg: 'Picked up ' + (e ? e.name : found.kind), placement: removed, receipt: { action: 'pickup', item: found.itemId, homeId: b.id, placementId: placementId, saveOk: true } };
    }
    function suggestAccents(input, placementId) {
      var b = resolveBuilding(input); if (!b) return [];
      var anchor = null;
      store.placementsFor(b.id).forEach(function (p) { if (p.id === placementId) anchor = p; });
      if (!anchor) return [];
      var m = P.metaFor(anchor.kind, furniture), out = [];
      var seenKind = {};
      accentSpotsFor(anchor.kind, anchor.x, anchor.z, anchor.r8 != null ? anchor.r8 : anchor.q * 2, m.fp).forEach(function (s) {
        if (seenKind[s.kind]) return;
        var owned = CATALOG.filter(function (e) { return e.kind === s.kind && inv && inv.get(e.id) > 0; });
        for (var i = 0; i < owned.length; i++) {
          var v = validate(b, owned[i].id, s.x, s.z, s.q, s.r8);
          if (v.ok) { seenKind[s.kind] = 1; out.push({ itemId: owned[i].id, name: owned[i].name, kind: s.kind, role: s.role, anchorId: anchor.id, x: v.candidate.x, z: v.candidate.z, q: v.candidate.q, r8: v.candidate.r8 }); break; }
        }
      });
      return out;
    }
    return { catalog: CATALOG, ownedItems: ownedItems, list: list, validate: validate, place: place, pickup: pickup,
      containers: containers, deposit: deposit, withdraw: withdraw,
      suggestAccents: suggestAccents, suggestSpot: suggestSpot, placeGrouped: placeGrouped, isOwnedHome: owned, isHomeBuilding: isHomeBuilding, store: store };
  }

  function attach(opts) {
    opts = opts || {};
    if (!opts.interiors || !opts.THREE || typeof document === 'undefined') return null;
    var THREE = opts.THREE, interiors = opts.interiors, P = root.buildWorldInteriorsV3.pure, U = P.U;
    var store = createStore(root.localStorage);
    var housedHomeId = null, panel = null, button = null, ghostItem = null, ghostR8 = 0, nudge = { x: 0, z: 0 }, ghost = null, ghostPlate = null, ghostValid = false, ghostCandidate = null;
    var ghostModel = null, ghostKind = null, ghostArrow = null, ghostPulse = 0, ghostSnapped = null;   // furniture round 2026-11-30: silhouette ghost + front marker + snap pulse
    var ghostMat = null, ghostArrowMat = null;
    function toast(m) { if (root.Navi && root.Navi.toast) root.Navi.toast(m); else if (root.__toast) root.__toast(m); }
    function refreshHomeStatus() {
      if (!root.fetch) return Promise.resolve(false);
      var h = { 'content-type': 'application/json' };
      try { var tk = root.localStorage.getItem('shd_token'); if (tk) h.Authorization = 'Bearer ' + tk; var uid = root.localStorage.getItem('shd_userid') || root.localStorage.getItem('shd_uid'); if (uid) h['x-user-id'] = uid; } catch (e) { }
      return root.fetch((root.SHADDAI_API_BASE || '') + '/api/home/status', { headers: h, cache: 'no-store' })
        .then(function (r) { return r.json(); }).then(function (j) { housedHomeId = j && j.housed ? (j.home_id || null) : null; return true; }).catch(function () { return false; });
    }
    var placement = create({ P: P, furniture: root.SHADDAI_FURNITURE || null, inventory: root.ShdInv, store: store,
      getBuilding: function (id) { return interiors.building(id); },
      isOwnedHome: function (b) { return ownershipProof(b, { housedHomeId: housedHomeId }); },
      applyPlacements: function (b, ps) { return interiors.setPlacedFurniture(b.id, ps); }, saves: root.ShdSaves });
    function applyAll() {
      interiors.buildings().forEach(function (b) {
        var ps = store.placementsFor(b.id), cur = interiors.placedFurniture ? interiors.placedFurniture(b.id) : [];
        // compare on the shared tuple: the interiors getter drops r8, so a raw JSON compare
        // never matched and rebuilt every interior on hydration (lane V02 2026-11-30)
        var key = function (p) { return [p.id, p.itemId, p.kind, p.x, p.z, p.q | 0, p.r8 != null ? p.r8 & 7 : (p.q | 0) * 2].join('|'); };
        if (ps.map(key).join(';') !== cur.map(key).join(';')) interiors.setPlacedFurniture(b.id, ps);
      });
      var RI = root.WorldReefInteriors;   // reef seam: re-apply stored reef placements after save hydration
      if (RI && RI.placedDescriptors && RI.setPlacedFurniture) RI.placedDescriptors().forEach(function (d) { RI.setPlacedFurniture(d.id, store.placementsFor(d.id)); });
    }
    var origRegister = interiors.register;
    interiors.register = function (spec) {
      var b = origRegister(spec);
      if (b) { var ps = store.placementsFor(b.id); if (ps.length) interiors.setPlacedFurniture(b.id, ps); }
      return b;
    };
    if (root.document && root.document.addEventListener) root.document.addEventListener('shd:saves-hydrated', function () { store.reload(); applyAll(); draw(); });
    if (root.ShdInv && root.ShdInv.onChange) root.ShdInv.onChange(function () { draw(); });
    function currentHome() {
      if (interiors.isInside && interiors.isInside()) {
        var b = interiors.current && interiors.current();
        if (b && placement.isOwnedHome(b)) return b;
      }
      // reef seam: reef homes have no interiors-v3 enter(); the host reports the reef
      // descriptor the player is standing in (WorldReefInteriors.descriptorAt).
      var rd = opts.getReefHome && opts.getReefHome();
      if (!rd || !placement.isOwnedHome(rd)) return null;
      // reef descriptors carry world x/z; P.toLocal/toWorld read b.cx/b.cz, so adapt
      // (without this the reef ghost and pickup distance computed NaN — lane V02 2026-11-30)
      return rd.cx == null ? Object.assign({}, rd, { cx: rd.x, cz: rd.z }) : rd;
    }
    function playerLocal(b) {
      var p = opts.getPlayer && opts.getPlayer(); if (!p) return null;
      var l = P.toLocal(b, p.x, p.z); return { x: l[0], z: l[1] };
    }
    function ensureGhost() {
      if (ghost) return ghost;
      ghostMat = new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.35, depthWrite: false });
      var geo = new THREE.BoxGeometry(1, 1, 1); geo.translate(0, 0.5, 0);
      ghost = new THREE.Mesh(geo, ghostMat);
      ghost.name = 'furniture-placement-ghost'; ghost.visible = false; opts.scene.add(ghost);
      var pgeo = new THREE.BoxGeometry(1, 1, 1); pgeo.translate(0, 0.5, 0);
      ghostPlate = new THREE.Mesh(pgeo, new THREE.MeshBasicMaterial({ color: 0x00ff9c, transparent: true, opacity: 0.55, depthWrite: false }));
      ghostPlate.name = 'furniture-placement-footprint'; ghostPlate.visible = false; opts.scene.add(ghostPlate);
      // front marker: a gold wedge on the piece's front edge so rotation reads at a glance
      ghostArrowMat = new THREE.MeshBasicMaterial({ color: 0xe8c45c, transparent: true, opacity: 0.9, depthWrite: false });
      var ageo = new THREE.ConeGeometry(0.5, 1, 4); ageo.rotateX(Math.PI / 2); ageo.translate(0, 0.5, 0.5);
      ghostArrow = new THREE.Mesh(ageo, ghostArrowMat);
      ghostArrow.name = 'furniture-placement-front'; ghostArrow.visible = false; opts.scene.add(ghostArrow);
      return ghost;
    }
    // silhouette ghost: clone the real kit build for this kind (cached per kind) and tint it
    // with the shared ghost material; falls back to the footprint box when the kit has no build.
    function ghostModelFor(kind) {
      if (ghostKind === kind) return ghostModel;
      if (ghostModel) { opts.scene.remove(ghostModel); ghostModel = null; }
      ghostKind = kind;
      var F = root.SHADDAI_FURNITURE;
      if (F && typeof F.build === 'function') {
        try {
          var built = F.build(kind);
          if (built) {
            built.traverse(function (o) { if (o.isMesh) { o.material = ghostMat; o.castShadow = false; o.receiveShadow = false; } });
            ghostModel = built; ghostModel.visible = false; opts.scene.add(ghostModel);
          }
        } catch (e) { ghostModel = null; }
      }
      return ghostModel;
    }
    function hideGhost() { ghostItem = null; ghostCandidate = null; ghostValid = false; ghostSnapped = null; if (ghost) ghost.visible = false; if (ghostPlate) ghostPlate.visible = false; if (ghostModel) ghostModel.visible = false; if (ghostArrow) ghostArrow.visible = false; }
    function updateGhost() {
      if (!ghostItem) return;
      var b = currentHome(), p = opts.getPlayer && opts.getPlayer();
      if (!b || !p) { hideGhost(); draw(); return; }
      var fx = 0, fz = 1;
      if (opts.camera && opts.camera.getWorldDirection) { var v = new THREE.Vector3(); opts.camera.getWorldDirection(v); fx = v.x; fz = v.z; }
      var fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
      var l = P.toLocal(b, p.x + fx * 1.8 * U, p.z + fz * 1.8 * U);
      var v2 = placement.validate(b, ghostItem.id, l[0] + nudge.x, l[1] + nudge.z, Math.round(ghostR8 / 2) & 3, ghostR8);
      ghostCandidate = v2.candidate || null; ghostValid = !!v2.ok;
      var g = ensureGhost(), rec = (interiors.active && interiors.active()) || (b.reef ? { floorY: b.floorY || 0 } : null);
      if (!ghostCandidate || !rec) { g.visible = false; if (ghostPlate) ghostPlate.visible = false; if (ghostModel) ghostModel.visible = false; if (ghostArrow) ghostArrow.visible = false; return; }
      var m = P.metaFor(ghostItem.kind, root.SHADDAI_FURNITURE || null), w = P.toWorld(b, ghostCandidate.x, ghostCandidate.z);
      var gr8 = ghostCandidate.r8 != null ? ghostCandidate.r8 : ghostCandidate.q * 2;
      // snap pulse: the footprint plate swells briefly when the snap state changes, so the
      // player feels the piece catch the wall/panel/grid (furniture round 2026-11-30)
      if (ghostSnapped !== v2.snapped) { ghostSnapped = v2.snapped; ghostPulse = 1; }
      ghostPulse = Math.max(0, ghostPulse - 0.08);
      var pulse = 1 + ghostPulse * 0.07;
      g.position.set(w[0], rec.floorY + (m.mountY || 0) * U, w[1]);
      g.rotation.y = b.rot + gr8 * Math.PI / 4;
      g.scale.set(m.fp[0] * U, Math.max(m.h, 0.05) * U, m.fp[1] * U);
      ghostMat.color.setHex(ghostValid ? 0x00ff9c : 0xff4a5e);
      var model = ghostModelFor(ghostItem.kind);
      if (model) {   // real piece silhouette in place of the plain box
        model.position.copy(g.position); model.rotation.y = g.rotation.y; model.scale.set(U, U, U);
        model.visible = true; g.visible = false;
      } else g.visible = true;
      if (ghostArrow) {   // gold front wedge rides the piece's front edge, rotating with it
        var fw = P.toWorld(b, ghostCandidate.x + Math.sin(gr8 * Math.PI / 4) * (m.fp[1] / 2 + 0.22), ghostCandidate.z + Math.cos(gr8 * Math.PI / 4) * (m.fp[1] / 2 + 0.22));
        ghostArrow.position.set(fw[0], rec.floorY + 0.03 * U, fw[1]);
        ghostArrow.rotation.y = b.rot + gr8 * Math.PI / 4;
        ghostArrow.scale.set(0.34 * U, 0.1 * U, 0.42 * U);
        ghostArrowMat.color.setHex(ghostValid ? 0xe8c45c : 0xff4a5e);
        ghostArrow.visible = ghostItem.surface !== 'wall';
      }
      if (ghostPlate) {   // footprint plate: the exact floor area the piece will occupy, green valid / red blocked
        var hh = P.aabbHalf ? P.aabbHalf(m.fp[0], m.fp[1], gr8 * Math.PI / 4) : [m.fp[0] / 2, m.fp[1] / 2];
        ghostPlate.position.set(w[0], rec.floorY + 0.02 * U, w[1]);
        ghostPlate.rotation.y = b.rot;
        ghostPlate.scale.set(hh[0] * 2 * U * pulse, 0.03 * U, hh[1] * 2 * U * pulse);
        ghostPlate.material.color.setHex(ghostValid ? 0x00ff9c : 0xff4a5e);
        ghostPlate.visible = ghostItem.surface !== 'wall';
      }
      var st = panel && panel.querySelector('[data-ghost-status]');
      if (st) st.textContent = ghostValid
        ? 'Ready' + (v2.snapped === 'wall' ? ' (snapped to wall)' : v2.snapped === 'panel' ? ' (aligned to wall panel)' : ' (grid)') + ': Enter or Place confirms. R rotates 45°, arrows nudge, Shift+arrows fine-nudge.'
        : (v2.msg || 'Blocked') + ' — move the piece or rotate with R.';
    }
    function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function draw() {
      if (!panel || panel.style.display === 'none') return;
      var b = currentHome();
      if (!b) { panel.style.display = 'none'; hideGhost(); return; }
      var owned = placement.ownedItems(), placed = placement.list(b), pl = playerLocal(b);
      var h = '<div style="font:900 12px Orbitron,sans-serif;letter-spacing:.22em;color:#00ff9c">FURNITURE</div>';
      h += '<div style="opacity:.8;margin:6px 0">Place owned furniture in this home. Placement uses one owned piece; pickup returns it.</div>';
      h += '<div data-ghost-status style="color:#ffe9a8;margin:6px 0">' + (ghostItem ? 'Placing ' + esc(ghostItem.name) + '...' : 'Pick a piece to place.') + '</div>';
      if (!owned.length) h += '<div style="opacity:.75">No placeable furniture in your inventory yet.</div>';
      owned.forEach(function (o) {
        h += '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin:6px 0"><span>' + esc(o.name) + ' x' + o.count + '</span><span style="display:flex;gap:6px"><button data-grouped="' + esc(o.id) + '" title="Place at a grouped spot with owned accents" style="background:rgba(0,255,156,.12);color:#bfffe4;border:1px solid #00ff9c;padding:7px 12px;border-radius:8px;font-weight:800;cursor:pointer">Grouped spot</button><button data-place="' + esc(o.id) + '" style="background:#00ff9c;color:#03130d;border:0;padding:7px 12px;border-radius:8px;font-weight:800;cursor:pointer">Place</button></span></div>';
      });
      if (ghostItem) h += '<div style="display:flex;gap:8px;margin:10px 0"><button data-act="confirm" style="background:#00ff9c;color:#03130d;border:0;padding:8px 12px;border-radius:8px;font-weight:800;cursor:pointer">Place here</button><button data-act="rotate" style="background:rgba(0,255,156,.12);color:#bfffe4;border:1px solid #00ff9c;padding:8px 12px;border-radius:8px;font-weight:800;cursor:pointer">Rotate</button><button data-act="cancel" style="background:none;color:#aaa;border:1px solid #555;padding:8px 12px;border-radius:8px;cursor:pointer">Cancel</button></div>';
      if (placed.length) {
        h += '<div style="font:900 11px Orbitron,sans-serif;letter-spacing:.18em;color:#8fffd2;margin-top:12px">PLACED HERE</div>';
        placed.forEach(function (p) {
          var far = pl ? Math.hypot(pl.x - p.x, pl.z - p.z) > 3.5 : false;
          var storageBusy = !!(p.storage && p.storage.used);
          h += '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin:6px 0"><span>' + esc(p.name) + (far ? ' (move closer)' : storageBusy ? ' (empty storage first)' : '') + '</span><button data-pick="' + esc(p.id) + '" ' + ((far || storageBusy) ? 'disabled' : '') + ' style="background:rgba(232,196,92,.15);color:#ffe9a8;border:1px solid #e8c45c;padding:7px 12px;border-radius:8px;font-weight:800;cursor:pointer">Pick up</button></div>';
          placement.suggestAccents(b, p.id).forEach(function (a) {
            h += '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin:4px 0 4px 14px"><span style="opacity:.85">Add ' + esc(a.name) + ' ' + esc(a.role) + '</span><button data-accent="' + esc(a.itemId) + '|' + a.x + '|' + a.z + '|' + a.q + '|' + a.r8 + '" style="background:rgba(0,255,156,.12);color:#bfffe4;border:1px solid #00ff9c;padding:6px 10px;border-radius:8px;font-weight:800;cursor:pointer">Add</button></div>';
          });
          if (p.storage) {   // storage panel (round 2): counts + deposit/withdraw visible; moves owned inventory only, no prices set here
            var st = p.storage, free = Math.max(0, st.capacity - st.used);
            h += '<div style="margin:8px 0 4px 14px;padding:10px;border:1px solid rgba(0,255,156,.35);border-radius:12px;background:rgba(0,255,156,.06)">';
            h += '<div style="display:flex;justify-content:space-between;gap:10px"><b>' + esc(p.name) + ' storage</b><span>' + st.used + '/' + st.capacity + ' slots</span></div>';
            h += '<div style="height:8px;background:rgba(255,255,255,.12);border-radius:99px;overflow:hidden;margin:7px 0"><div style="height:100%;width:' + Math.round(st.capacity ? (st.used / st.capacity) * 100 : 0) + '%;background:#00ff9c"></div></div>';
            h += '<div style="opacity:.8">' + free + ' free slot' + (free === 1 ? '' : 's') + (far ? ' · move closer to use storage' : '') + (st.used ? ' · empty storage before pickup' : '') + '</div>';
            var contentIds = Object.keys(st.contents || {}).sort();
            if (!contentIds.length) h += '<div style="opacity:.75;margin-top:6px">Empty.</div>';
            contentIds.forEach(function (itemId) {
              var n = st.contents[itemId] || 0;
              h += '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin:6px 0"><span>' + esc(itemId) + ' ×' + n + '</span><span style="display:flex;gap:6px"><button data-withdraw="' + esc(p.id) + '|' + encodeURIComponent(itemId) + '|1" ' + (far ? 'disabled' : '') + ' style="background:rgba(232,196,92,.15);color:#ffe9a8;border:1px solid #e8c45c;padding:6px 9px;border-radius:8px;font-weight:800;cursor:pointer">Take 1</button><button data-withdraw="' + esc(p.id) + '|' + encodeURIComponent(itemId) + '|' + n + '" ' + (far ? 'disabled' : '') + ' style="background:none;color:#ffe9a8;border:1px solid #e8c45c;padding:6px 9px;border-radius:8px;font-weight:800;cursor:pointer">Take all</button></span></div>';
            });
            var invAll = (root.ShdInv && root.ShdInv.all) ? root.ShdInv.all() : {};
            var invIds = Object.keys(invAll).filter(function (id) { return (invAll[id] || 0) > 0; }).sort();
            if (invIds.length) {
              h += '<div style="opacity:.8;margin-top:8px">Store from inventory:</div>';
              invIds.slice(0, 12).forEach(function (itemId) {
                var n = invAll[itemId] || 0, full = free <= 0;
                h += '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin:6px 0"><span>' + esc(itemId) + ' ×' + n + '</span><span style="display:flex;gap:6px"><button data-deposit="' + esc(p.id) + '|' + encodeURIComponent(itemId) + '|1" ' + ((far || full) ? 'disabled' : '') + ' style="background:#00ff9c;color:#03130d;border:0;padding:6px 9px;border-radius:8px;font-weight:800;cursor:pointer">Store 1</button><button data-deposit="' + esc(p.id) + '|' + encodeURIComponent(itemId) + '|' + Math.min(n, free) + '" ' + ((far || full) ? 'disabled' : '') + ' style="background:rgba(0,255,156,.12);color:#bfffe4;border:1px solid #00ff9c;padding:6px 9px;border-radius:8px;font-weight:800;cursor:pointer">Store max</button></span></div>';
              });
              if (invIds.length > 12) h += '<div style="opacity:.7">+' + (invIds.length - 12) + ' more inventory item types not shown.</div>';
            }
            h += '</div>';
          }
        });
      }
      h += '<button data-act="close" style="background:none;color:#aaa;border:1px solid #555;padding:7px 12px;border-radius:8px;cursor:pointer;margin-top:10px">Close</button>';
      panel.innerHTML = h;
      updateGhost();
    }
    function ensurePanel() {
      if (panel) return panel;
      panel = document.createElement('div'); panel.id = 'furniturePlacePanel';
      panel.style.cssText = 'position:fixed;right:12px;bottom:96px;z-index:9300;box-sizing:border-box;width:min(430px,94vw);max-height:82vh;overflow:auto;padding:16px 18px;background:rgba(4,18,14,.94);border:3px solid #00ff9c;border-radius:18px;color:#eafff5;font:700 15px Rajdhani,Arial,sans-serif;box-shadow:0 0 30px rgba(0,255,156,.28)';
      panel.style.display = 'none'; document.body.appendChild(panel);
      panel.addEventListener('click', function (e) {
        var b = currentHome(); if (!b) { draw(); return; }
        var placeBtn = e.target.closest('[data-place]');
        if (placeBtn) { var item = BY_ID[placeBtn.getAttribute('data-place')]; if (item) { ghostItem = item; ghostR8 = 0; nudge = { x: 0, z: 0 }; draw(); } return; }
        var groupedBtn = e.target.closest('[data-grouped]');
        if (groupedBtn) { var gr = placement.placeGrouped(b, groupedBtn.getAttribute('data-grouped')); toast(gr.msg); draw(); return; }
        var pickBtn = e.target.closest('[data-pick]');
        if (pickBtn) { var r = placement.pickup(b, pickBtn.getAttribute('data-pick'), { playerLocal: playerLocal(b) }); toast(r.msg); draw(); return; }
        var accentBtn = e.target.closest('[data-accent]');
        if (accentBtn) { var ap = accentBtn.getAttribute('data-accent').split('|'); var ar = placement.place(b, ap[0], +ap[1], +ap[2], +ap[3], +ap[4]); toast(ar.msg); draw(); return; }
        var depBtn = e.target.closest('[data-deposit]');
        if (depBtn) { var dp = depBtn.getAttribute('data-deposit').split('|'); var dr = placement.deposit(b, dp[0], decodeURIComponent(dp[1] || ''), +dp[2], { playerLocal: playerLocal(b) }); toast(dr.msg); draw(); return; }
        var wdBtn = e.target.closest('[data-withdraw]');
        if (wdBtn) { var wp = wdBtn.getAttribute('data-withdraw').split('|'); var wr = placement.withdraw(b, wp[0], decodeURIComponent(wp[1] || ''), +wp[2], { playerLocal: playerLocal(b) }); toast(wr.msg); draw(); return; }
        var act = e.target.closest('[data-act]'); if (!act) return;
        var a = act.getAttribute('data-act');
        if (a === 'close') { panel.style.display = 'none'; hideGhost(); }
        else if (a === 'cancel') { hideGhost(); draw(); }
        else if (a === 'rotate') { ghostR8 = (ghostR8 + 1) & 7; updateGhost(); }
        else if (a === 'confirm') confirmGhost();
      });
      return panel;
    }
    function ensureButton() {
      if (button) return button;
      button = document.createElement('button'); button.id = 'furniturePlaceBtn'; button.textContent = 'FURNITURE';
      button.style.cssText = 'position:fixed;right:24px;bottom:44px;z-index:9300;display:none;background:#00ff9c;color:#03130d;border:0;padding:11px 16px;border-radius:12px;font:900 13px Orbitron,Arial,sans-serif;letter-spacing:.12em;cursor:pointer;box-shadow:0 0 18px rgba(0,255,156,.35)';
      button.addEventListener('click', function () { open(); });
      document.body.appendChild(button); return button;
    }
    function open() { refreshHomeStatus().then(function () { var p = ensurePanel(); p.style.display = 'block'; draw(); }); }
    function confirmGhost() {
      var b = currentHome(); if (!b || !ghostItem || !ghostCandidate) return;
      var r = placement.place(b, ghostItem.id, ghostCandidate.x, ghostCandidate.z, ghostCandidate.q, ghostCandidate.r8);
      toast(r.msg);
      if (r.ok) hideGhost();
      draw();
    }
    document.addEventListener('keydown', function (e) {
      if (/input|textarea|select/i.test(((document.activeElement || {}).tagName || ''))) return;
      if (ghostItem) {
        var step = e.shiftKey ? 0.05 : 0.25;
        if (e.code === 'KeyR') { ghostR8 = (ghostR8 + (e.shiftKey ? 2 : 1)) & 7; updateGhost(); }
        else if (e.code === 'Enter') confirmGhost();
        else if (e.code === 'Escape') { hideGhost(); draw(); }
        else if (e.code === 'ArrowLeft') { nudge.x -= step; updateGhost(); }
        else if (e.code === 'ArrowRight') { nudge.x += step; updateGhost(); }
        else if (e.code === 'ArrowUp') { nudge.z -= step; updateGhost(); }
        else if (e.code === 'ArrowDown') { nudge.z += step; updateGhost(); }
        else return;
        e.stopImmediatePropagation(); e.preventDefault(); return;
      }
      if (panel && panel.style.display === 'block' && e.code === 'Escape') { panel.style.display = 'none'; e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
    refreshHomeStatus(); applyAll(); ensureButton();
    setInterval(function () {
      var b = currentHome();
      if (button) button.style.display = b ? 'block' : 'none';
      if (!b && panel && panel.style.display === 'block') { panel.style.display = 'none'; hideGhost(); }
      if (ghostItem) updateGhost();
    }, 250);
    return { placement: placement, open: open, close: function () { if (panel) panel.style.display = 'none'; hideGhost(); },
      applyAll: applyAll, refreshHomeStatus: refreshHomeStatus, _store: store };
  }

  var api = { CATALOG: CATALOG, STORE_KEY: STORE_KEY, MAX_PER_HOME: MAX_PER_HOME, CONTAINER_CAPACITY: CONTAINER_CAPACITY, createStore: createStore, create: create, attach: attach,
    ownershipProof: ownershipProof, effectiveHomeId: effectiveHomeId, isHomeBuilding: isHomeBuilding, normalizeCandidate: normalizeCandidate, accentSpotsFor: accentSpotsFor, defaultCandidates: defaultCandidates };
  root.WorldFurniturePlacement = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
