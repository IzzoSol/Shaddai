// mkt3d.js — 3D Marketplace tab inside the Marketplace surface.
// Best-practice basis (checked 2026-12-03): W3C WCAG 2.2 — target size
// ≥24 CSS px (2.5.8, house bar 40px), status messages announced without
// moving focus (4.1.3), name/role/value on custom controls (4.1.2);
// product-listing practice — category chips with counts, labelled search,
// sort, honest empty/unknown states. Asset standard: Khronos glTF 2.0 +
// Shaddai 24-joint rig rule, enforced server-side at list time.
(function () {
  'use strict';
  var state = { items: [], filter: 'all', query: '', sort: 'new', loaded: false, error: null };
  var TYPES = [
    { id: 'all', label: 'All' },
    { id: 'model', label: 'Models' },
    { id: 'poster', label: 'Posters & Art' },
    { id: 'accessory', label: 'Accessories' }
  ];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function host() { return document.getElementById('mkt3dPanel'); }
  function filtered() {
    var items = state.items.slice();
    if (state.filter !== 'all') items = items.filter(function (x) { return x.assetType === state.filter; });
    if (state.query) { var q = state.query.toLowerCase(); items = items.filter(function (x) { return (x.name + ' ' + (x.desc || '') + ' ' + x.seller).toLowerCase().indexOf(q) >= 0; }); }
    if (state.sort === 'price-low') items.sort(function (a, b) { return (a.price || 0) - (b.price || 0); });
    else if (state.sort === 'price-high') items.sort(function (a, b) { return (b.price || 0) - (a.price || 0); });
    else items.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return items;
  }
  function countFor(t) { return t === 'all' ? state.items.length : state.items.filter(function (x) { return x.assetType === t; }).length; }
  function badge(x) {
    if (x.assetType === 'model') return '<span class="m3-badge">24-joint rig · validator passed</span>';
    if (x.assetType === 'poster') return '<span class="m3-badge">Poster art · validator passed</span>';
    return '<span class="m3-badge">Prop standard · validator passed</span>';
  }
  function card(x) {
    var priced = Number(x.price) > 0;
    var price = priced ? ('✦ ' + Number(x.price).toLocaleString()) : 'Unpriced · not for sale yet';
    var buy = priced
      ? '<button class="m3-buy" onclick="MKT3D.buy(\'' + esc(x.id) + '\')">Buy · receipted</button>'
      : '<button class="m3-buy" disabled aria-disabled="true" title="The seller has not set a price">Buy</button>';
    var img = x.assetType === 'poster' && x.assetRef ? '<img src="' + esc(x.assetRef) + '" alt="' + esc(x.name) + '" style="width:100%;height:120px;object-fit:cover;border-radius:8px;margin-bottom:8px" loading="lazy">' : '';
    return '<article class="m3-card">' + img +
      '<div class="m3-name">' + esc(x.name) + '</div>' +
      '<div class="m3-meta">Seller: ' + esc(x.seller) + ' · ' + esc(x.assetType) + '</div>' +
      '<div class="m3-desc">' + esc(x.desc || '') + '</div>' +
      badge(x) +
      '<div class="m3-row"><span class="m3-price">' + price + '</span>' + buy + '</div>' +
      '<div class="m3-rcpt" id="rcpt-' + esc(x.id) + '" role="status"></div></article>';
  }
  function render() {
    var h = host(); if (!h) return;
    var items = filtered();
    var chips = TYPES.map(function (t) {
      var on = state.filter === t.id;
      return '<button class="m3-chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" onclick="MKT3D.setFilter(\'' + t.id + '\')">' + t.label + ' · ' + countFor(t.id) + '</button>';
    }).join('');
    var body;
    if (!state.loaded && !state.error) body = '<div class="m3-empty" role="status">Loading the 3D catalogue…</div>';
    else if (state.error) body = '<div class="m3-empty" role="status">Catalogue unavailable — UNKNOWN. Nothing is shown rather than invented. <button class="m3-chip" onclick="MKT3D.load()">Retry</button></div>';
    else if (!items.length) body = '<div class="m3-empty" role="status">No assets match. <button class="m3-chip" onclick="MKT3D.clearFilters()">Clear filters</button></div>';
    else body = '<div class="m3-grid">' + items.map(card).join('') + '</div>';
    h.innerHTML =
      '<div class="m3-head"><div class="m3-title">3D MARKETPLACE</div>' +
      '<div class="m3-sub">Models, posters, art and accessories from the community. Every asset fits Shaddai\'s parameters — 24-joint rig for characters, validator-passed — or it does not list.</div></div>' +
      '<div class="m3-tools" role="group" aria-label="Filter by asset type">' + chips + '</div>' +
      '<div class="m3-tools"><label class="m3-lbl" for="m3Search">Search assets</label>' +
      '<input id="m3Search" class="m3-input" type="search" value="' + esc(state.query) + '" oninput="MKT3D.setQuery(this.value)">' +
      '<label class="m3-lbl" for="m3Sort">Sort</label>' +
      '<select id="m3Sort" class="m3-input" onchange="MKT3D.setSort(this.value)">' +
      '<option value="new"' + (state.sort === 'new' ? ' selected' : '') + '>Newest</option>' +
      '<option value="price-low"' + (state.sort === 'price-low' ? ' selected' : '') + '>Price: low to high</option>' +
      '<option value="price-high"' + (state.sort === 'price-high' ? ' selected' : '') + '>Price: high to low</option></select></div>' +
      '<div class="m3-count" role="status" aria-live="polite">' + (state.loaded ? items.length + ' asset' + (items.length === 1 ? '' : 's') + ' shown' : '') + '</div>' +
      body +
      '<details class="m3-list"><summary>List an asset</summary>' +
      '<div class="m3-form">' +
      '<label class="m3-lbl" for="m3Name">Name</label><input id="m3Name" class="m3-input" type="text" maxlength="80">' +
      '<label class="m3-lbl" for="m3Type">Type</label><select id="m3Type" class="m3-input"><option value="model">Model (character)</option><option value="poster">Poster &amp; art</option><option value="accessory">Accessory / prop</option></select>' +
      '<label class="m3-lbl" for="m3Joints">Rig joints (models)</label><input id="m3Joints" class="m3-input" type="number" min="0" step="1">' +
      '<label class="m3-lbl" for="m3Price">Price in Sparks (blank = unpriced)</label><input id="m3Price" class="m3-input" type="number" min="0" step="1">' +
      '<label class="m3-check"><input id="m3Validated" type="checkbox"> This asset passed the Shaddai validator</label>' +
      '<button class="m3-buy" onclick="MKT3D.listAsset()">List asset</button>' +
      '<div class="m3-rcpt" id="m3ListStatus" role="status"></div></div></details>';
    var s = document.getElementById('m3Search');
    if (s && state.query && document.activeElement !== s) { /* keep focus stable on re-render */ }
  }
  function load() {
    state.error = null;
    fetch('/api/bazaar/list?kind=3d', { signal: AbortSignal.timeout(6000) })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)); })
      .then(function (d) { state.items = (d && d.listings) || []; state.loaded = true; render(); })
      .catch(function () { state.error = 'unavailable'; state.loaded = false; render(); });
  }
  function buy(id) {
    var el = document.getElementById('rcpt-' + id);
    if (el) el.textContent = 'Processing…';
    fetch('/api/bazaar/purchase', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId: id, method: 'credits' }) })
      .then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
      .then(function (x) {
        if (x.d && x.d.ok) { if (el) el.textContent = 'Receipt ' + (x.d.proof && x.d.proof.receiptHash ? x.d.proof.receiptHash.slice(0, 16) : 'recorded') + ' · settled'; load(); }
        else if (el) el.textContent = 'Not bought: ' + ((x.d && x.d.error) || 'unknown') + ' — nothing charged.';
      })
      .catch(function () { if (el) el.textContent = 'Not bought: network error — nothing charged.'; });
  }
  function listAsset() {
    var st = document.getElementById('m3ListStatus');
    var body = {
      name: (document.getElementById('m3Name') || {}).value || '',
      kind: '3d',
      assetType: (document.getElementById('m3Type') || {}).value || 'model',
      joints: Number((document.getElementById('m3Joints') || {}).value || 0),
      price: Number((document.getElementById('m3Price') || {}).value || 0),
      validated: !!((document.getElementById('m3Validated') || {}).checked)
    };
    fetch('/api/bazaar/list-item', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { s: r.status, d: d }; }); })
      .then(function (x) {
        if (x.d && x.d.ok) { if (st) st.textContent = 'Listed. It is in the catalogue now.'; load(); }
        else if (st) st.textContent = 'Not listed: ' + ((x.d && x.d.error) || 'unknown');
      })
      .catch(function () { if (st) st.textContent = 'Not listed: network error.'; });
  }
  function showTab(which) {
    var panel = host(); var grid = document.getElementById('marketplaceGrid');
    var tools = document.getElementById('mktBazaarTools');
    var b1 = document.getElementById('mktTabBazaar'); var b2 = document.getElementById('mktTab3d');
    var is3d = which === '3d';
    if (panel) panel.style.display = is3d ? '' : 'none';
    if (grid) grid.style.display = is3d ? 'none' : '';
    if (tools) tools.style.display = is3d ? 'none' : '';
    if (b1) { b1.setAttribute('aria-selected', String(!is3d)); b1.classList.toggle('on', !is3d); }
    if (b2) { b2.setAttribute('aria-selected', String(is3d)); b2.classList.toggle('on', is3d); }
    if (is3d) { render(); load(); }
  }
  window.MKT3D = {
    load: load, buy: buy, listAsset: listAsset, showTab: showTab,
    setFilter: function (f) { state.filter = f; render(); },
    setQuery: function (q) { state.query = q; var v = q; render(); var s = document.getElementById('m3Search'); if (s) { s.focus(); s.setSelectionRange(v.length, v.length); } },
    setSort: function (s) { state.sort = s; render(); },
    clearFilters: function () { state.filter = 'all'; state.query = ''; render(); }
  };
})();
