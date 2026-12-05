/* SHADDAI window tools — frontend only. No backend calls, no uploads.
   - Drag tabs/items into groups or reorder; layout persists in localStorage.
   - Empire worlds minimize to a dock pill and restore.
   - Record Screen uses the browser's own capture permission; the file
     downloads locally and is never uploaded.
   - World play: in-dashboard or pop-out window, user's choice.
   - Markets Wallet: PAPER trading only (simulated, labelled), agent
     proposals need the user's approval, every sell writes a receipt. */
(function () {
  'use strict';
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function toast(m) { try { if (typeof window.notify === 'function') window.notify(m); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /* ── draggable tabs into groups (persisted, backend untouched) ── */
  var LKEY = 'shd.layout.v1';
  function itemKey(el) {
    var oc = el.getAttribute('onclick') || '';
    var tx = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return (oc.slice(0, 60) + '|' + tx);
  }
  function containers() {
    var list = [];
    $all('.wm-grid').forEach(function (g, i) { list.push({ el: g, key: 'wm:' + (g.closest('.wm-group') ? g.closest('.wm-group').getAttribute('data-wm-group') : i) }); });
    var nav = $('#mainNav') || $('.topnav') || null;
    if (nav) list.push({ el: nav, key: 'nav' });
    return list;
  }
  function saveLayout() {
    try {
      var out = {};
      containers().forEach(function (c) {
        out[c.key] = $all('.worlds-item,.nav-btn', c.el).map(itemKey);
      });
      localStorage.setItem(LKEY, JSON.stringify(out));
    } catch (e) {}
  }
  function applyLayout() {
    try {
      var saved = JSON.parse(localStorage.getItem(LKEY) || '{}');
      containers().forEach(function (c) {
        var order = saved[c.key]; if (!order) return;
        var items = $all('.worlds-item,.nav-btn', c.el);
        var byKey = {}; items.forEach(function (el) { byKey[itemKey(el)] = el; });
        order.forEach(function (k) { if (byKey[k]) c.el.appendChild(byKey[k]); });
      });
    } catch (e) {}
  }
  function makeDraggable() {
    $all('.worlds-item,.nav-btn').forEach(function (el) {
      if (el.getAttribute('data-shd-drag')) return;
      el.setAttribute('data-shd-drag', '1');
      el.setAttribute('draggable', 'true');
      el.title = (el.title || '') + ' Drag to regroup or reorder.';
      el.addEventListener('dragstart', function (e) {
        el.classList.add('shd-dragging');
        try { e.dataTransfer.setData('text/plain', itemKey(el)); e.dataTransfer.effectAllowed = 'move'; } catch (err) {}
        window._shdDragEl = el;
      });
      el.addEventListener('dragend', function () { el.classList.remove('shd-dragging'); window._shdDragEl = null; saveLayout(); });
    });
    containers().forEach(function (c) {
      if (c.el.getAttribute('data-shd-drop')) return;
      c.el.setAttribute('data-shd-drop', '1');
      c.el.addEventListener('dragover', function (e) {
        var d = window._shdDragEl; if (!d) return;
        e.preventDefault();
        var after = $all('.worlds-item,.nav-btn', c.el).filter(function (x) { return x !== d; }).find(function (x) {
          var r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2 && e.clientX < r.left + r.width;
        });
        if (after) c.el.insertBefore(d, after); else c.el.appendChild(d);
      });
      c.el.addEventListener('drop', function (e) { e.preventDefault(); saveLayout(); toast('Layout saved on this device.'); });
    });
  }

  /* ── minimize empire worlds to a dock pill ── */
  function dock() {
    var d = $('#shdMinDock');
    if (!d) {
      d = document.createElement('div'); d.id = 'shdMinDock';
      d.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:4000;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end';
      document.body.appendChild(d);
    }
    return d;
  }
  function minimizeEl(el, label) {
    if (!el) return;
    el.setAttribute('data-shd-min-prev', el.style.display || '');
    el.style.display = 'none';
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost';
    b.textContent = '▸ ' + label; b.title = 'Restore ' + label;
    b.onclick = function () { el.style.display = el.getAttribute('data-shd-min-prev') || ''; b.remove(); };
    dock().appendChild(b);
  }
  function addMinimize() {
    var menu = $('#worldsMenu');
    if (menu && !$('#shdWmMin')) {
      var b = document.createElement('button'); b.id = 'shdWmMin'; b.type = 'button'; b.className = 'btn btn-ghost';
      b.textContent = '— Minimize worlds'; b.style.cssText = 'width:100%;margin-bottom:8px';
      b.onclick = function () { minimizeEl(menu, 'Empire worlds'); };
      menu.insertBefore(b, menu.firstChild);
    }
    var grid = $('#gridView');
    if (grid && !$('#shdWorldMin')) {
      var w = document.createElement('button'); w.id = 'shdWorldMin'; w.type = 'button'; w.className = 'btn btn-ghost';
      w.textContent = '— Minimize world'; w.style.cssText = 'position:absolute;top:10px;right:120px;z-index:60';
      w.onclick = function () { minimizeEl(grid, '3D World'); };
      grid.appendChild(w);
    }
  }

  /* ── record screen (local only, browser permission) ── */
  var rec = null, chunks = [];
  function recordSupported() { return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && window.MediaRecorder); }
  function toggleRecord(btn) {
    if (rec && rec.state !== 'inactive') { rec.stop(); return; }
    if (!recordSupported()) { toast('Screen recording is not supported in this browser. Nothing was recorded.'); return; }
    navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }).then(function (stream) {
      chunks = [];
      rec = new MediaRecorder(stream);
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        var blob = new Blob(chunks, { type: 'video/webm' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = 'shaddai-recording-' + new Date().toISOString().replace(/[:.]/g, '-') + '.webm';
        document.body.appendChild(a); a.click(); a.remove();
        if (btn) btn.textContent = '⏺ Record Screen';
        toast('Recording saved to your device. It was not uploaded.');
      };
      rec.start();
      if (btn) btn.textContent = '⏹ Stop recording';
      toast('Recording — your browser asked permission first. Stop to save locally.');
    }).catch(function () { toast('Recording cancelled or permission denied. Nothing was recorded.'); });
  }
  function addRecordButtons() {
    var spec = $('[data-wm-group="spectate"] .wm-grid');
    if (spec && !$('#shdRecSpectate')) {
      var b = document.createElement('button'); b.id = 'shdRecSpectate'; b.type = 'button'; b.className = 'worlds-item'; b.style.setProperty('--wm-c', '#ff5f7a');
      b.innerHTML = '<span class="wm-ic">⏺</span><span class="wm-tx">Record Screen<small>local file · your permission</small></span>';
      b.onclick = function () { toggleRecord(b.querySelector('.wm-tx') ? b : b); };
      spec.appendChild(b);
    }
    var grid = $('#gridView');
    if (grid && !$('#shdRecWorld')) {
      var w = document.createElement('button'); w.id = 'shdRecWorld'; w.type = 'button'; w.className = 'btn btn-ghost';
      w.textContent = '⏺ Record Screen'; w.style.cssText = 'position:absolute;top:58px;right:16px;z-index:60';
      w.onclick = function () { toggleRecord(w); };
      grid.appendChild(w);
    }
  }

  /* ── world play: in dashboard or pop out ── */
  function addPopout() {
    var enter = $('[data-wm-group="enter"] .wm-grid');
    if (enter && !$('#shdWorldPopout')) {
      var b = document.createElement('button'); b.id = 'shdWorldPopout'; b.type = 'button'; b.className = 'worlds-item'; b.style.setProperty('--wm-c', '#5fe0ff');
      b.innerHTML = '<span class="wm-ic">▦</span><span class="wm-tx">3D World — pop out<small>own window · dashboard stays</small></span>';
      b.onclick = function () { window.open('/index.html?view=world', 'shdWorld', 'width=1280,height=860,noopener'); };
      enter.appendChild(b);
    }
  }

  /* ── Markets Wallet tab: PAPER trading + agent proposals + receipts ── */
  var WKEY = 'shd.paperWallet.v1';
  var PRICES = { HYPE: 69.14, SOL: 172.40, ETH: 3420.00 }; /* PAPER demo prices, labelled as such */
  function wallet() {
    try { var w = JSON.parse(localStorage.getItem(WKEY) || 'null'); if (w) return w; } catch (e) {}
    return { cash: 10000, positions: {}, receipts: [] };
  }
  function saveWallet(w) { try { localStorage.setItem(WKEY, JSON.stringify(w)); } catch (e) {} }
  function receipt(w, kind, sym, qty, price, extra) {
    var r = { id: 'RCPT-' + Date.now().toString(36).toUpperCase(), time: new Date().toISOString(), kind: kind, symbol: sym, qty: qty, price: price, total: +(qty * price).toFixed(2), mode: 'PAPER', source: (extra && extra.source) || 'dashboard', context: (extra && extra.context) || null };
    w.receipts.unshift(r); return r;
  }
  /* Honest signal context: read what the Sentiment/News surfaces already
     rendered. Nothing is invented — absent data reads "unknown". */
  function signalContext() {
    var lines = [];
    var score = ($('#sentimentScore') || {}).textContent || '';
    var fgLabel = ($('#fearGreedLabel') || {}).textContent || '';
    var ly = ($('#lyFG') || {}).textContent || '';
    var fg = (score && score !== '…' && score !== '--') ? score : (ly && ly !== '--' ? ly : '');
    if (fg) lines.push('Sentiment: Fear & Greed ' + fg + (fgLabel && fgLabel !== 'LOADING' ? ' (' + fgLabel + ')' : '') + ' · source: Sentiment tab · freshness: as rendered, verify on Sentiment tab');
    else lines.push('Sentiment: unknown — open the Sentiment tab to load Fear & Greed');
    var items = window._newsItems || [];
    var status = ($('#newsStatus') || {}).textContent || '';
    if (items.length) {
      lines.push('News: ' + items.length + ' headlines loaded' + (status ? ' (' + status + ')' : '') + ' · source: News tab feeds');
      items.slice(0, 2).forEach(function (n) { lines.push('· ' + String(n.title || '').slice(0, 90) + (n.source ? ' — ' + n.source : '')); });
    } else lines.push('News: unknown — open the News tab to load headlines');
    var ns = ($('#newsSentiment') || {}).textContent || '';
    if (ns && ns.trim()) lines.push('News sentiment: ' + ns.replace(/\s+/g, ' ').trim().slice(0, 120) + ' · source: News tab local analysis');
    return lines;
  }
  function importExternal(text) {
    var d; try { d = JSON.parse(text); } catch (e) { return 'Import failed: not valid JSON from an MCP export.'; }
    var w = wallet(); var added = 0;
    var rows = d.receipts || d.trades || d.outputs || [];
    rows.forEach(function (t) {
      var id = t.id || ('RCPT-EXT-' + Date.now().toString(36).toUpperCase());
      if (w.receipts.some(function (r) { return r.id === id; })) return;
      w.receipts.unshift({ id: id, time: t.time || t.closed || new Date().toISOString(), kind: t.kind || 'MCP-TRADE', symbol: t.symbol || '?', qty: t.qty || 0, price: t.price || t.exit || 0, total: +(t.total != null ? t.total : ((t.qty || 0) * (t.exit || t.price || 0))).toFixed(2), mode: 'PAPER', source: d.source || 'shaddai-mcp', context: t.context || null });
      added++;
    });
    w.external = { source: d.source || 'shaddai-mcp', tool: d.tool || 'zerox_paper_dashboard_export', account: d.account || 'main', cash: d.cash, positions: d.positions || [], at: new Date().toISOString() };
    saveWallet(w);
    var host = $('#shdWalletHost'); if (host) renderWallet(host);
    if (Array.isArray(d.outputs) && d.outputs.length) {
      var landed = [];
      d.outputs.forEach(function (o) {
        if (o.kind === 'gallery') {
          try {
            if (typeof S !== 'undefined') { if (!S.media) S.media = []; S.media.unshift({ id: Date.now() + Math.floor(Math.random() * 1000), type: 'text', content: String(o.body || ''), prompt: String(o.title || 'Headless output'), time: new Date().toISOString() }); if (typeof save === 'function') save(); if (typeof renderMedia === 'function') renderMedia(); }
          } catch (e) {}
          landed.push('Gallery');
        } else if (o.kind === 'projects') { landed.push('Projects'); }
        else if (o.kind === 'bazaar') { landed.push('Marketplace (draft)'); }
        else if (o.kind === 'wallet') { landed.push('Wallet'); }
      });
      try { localStorage.setItem('shd.headlessOutputs', JSON.stringify(d.outputs)); } catch (e) {}
      if (typeof window.showView === 'function') { try { window.showView(d.outputs[0].kind === 'gallery' ? 'media' : d.outputs[0].kind === 'projects' ? 'projects' : 'pipeline'); } catch (e) {} }
      return 'Headless output landed in ' + landed.join(', ') + ' from ' + w.external.source + '.';
    }
    if (d.navigate && d.navigate.view && typeof window.showView === 'function') {
      try { window.showView(d.navigate.view); if (d.navigate.station && window.MK) window.MK.focus(d.navigate.station); } catch (e) {}
      return 'Opened ' + d.navigate.view + (d.navigate.station ? ' → ' + d.navigate.station : '') + ' from ' + w.external.source + '.';
    }
    return 'Imported ' + added + ' external PAPER receipt(s) from ' + w.external.source + ' into the Wallet tab.';
  }
  var WMODE_KEY = 'shd.walletMode.v1';
  function walletMode() { try { return localStorage.getItem(WMODE_KEY) === 'live' ? 'live' : 'paper'; } catch (e) { return 'paper'; } }
  function renderWallet(root) {
    var w = wallet();
    var mode = walletMode();
    var modeBar = '<div class="shd-whead"><b>⬣ Wallet</b><span>' +
      '<button type="button" class="btn btn-ghost' + (mode === 'paper' ? ' on' : '') + '" data-shd-mode="paper" aria-pressed="' + (mode === 'paper') + '">Paper</button> ' +
      '<button type="button" class="btn btn-ghost' + (mode === 'live' ? ' on' : '') + '" data-shd-mode="live" aria-pressed="' + (mode === 'live') + '">Live</button></span></div>';
    var rcpts = w.receipts.slice(0, 12).map(function (r) {
      return '<div class="shd-wrow"><span>✓ ' + esc(r.id) + ' · ' + esc(r.kind) + ' ' + esc(r.qty) + ' ' + esc(r.symbol) + ' @ $' + (+r.price).toFixed(2) + (r.source && r.source !== 'dashboard' ? ' · via ' + esc(r.source) : '') + '</span><span>$' + (+r.total).toFixed(2) + ' · ' + esc(r.mode || 'PAPER') + '</span></div>';
    }).join('') || '<p class="fine">No receipts yet. Every sell writes one here as proof.</p>';
    var body;
    if (mode === 'live') {
      body = '<div class="shd-wrow"><span><b>LIVE</b> — no wallet connected here. Approval stays in your PayBox; Shaddai never holds keys.</span><span class="shd-paper">LIVE · not connected</span></div>' +
        '<div class="shd-wrow"><span>Live cash</span><b>unknown</b></div>' +
        '<div class="shd-wrow"><span>Live positions</span><span>unknown — connect your PayBox to see them</span></div>' +
        '<div class="shd-wrow"><span>Live buy / sell</span><span><button type="button" class="btn btn-ghost" disabled title="Connect your PayBox first">Buy (LIVE)</button> <button type="button" class="btn btn-ghost" disabled title="Connect your PayBox first">Sell (LIVE)</button></span></div>';
    } else {
      var posRows = Object.keys(w.positions).filter(function (s) { return w.positions[s] > 0; }).map(function (s) {
        var q = w.positions[s], p = PRICES[s];
        return '<div class="shd-wrow"><span><b>' + s + '</b> ' + q + ' @ $' + p.toFixed(2) + ' PAPER</span><span>$' + (q * p).toFixed(2) + '</span>' +
          '<button type="button" class="btn btn-ghost" data-shd-sell="' + s + '">Sell 1</button></div>';
      }).join('') || '<p class="fine">No paper positions yet. Buy below to start — simulated money only.</p>';
      body = '<div class="shd-wrow"><span>Paper cash</span><b>$' + w.cash.toFixed(2) + '</b></div>' + posRows +
        '<div class="shd-wrow"><span>Buy</span><span>' + Object.keys(PRICES).map(function (s) { return '<button type="button" class="btn btn-ghost" data-shd-buy="' + s + '">Buy 1 ' + s + '</button>'; }).join(' ') + '</span></div>' +
        '<div class="shd-wrow"><span id="shdAgentProposal">ZEROX proposal: none yet.</span><span><button type="button" class="btn btn-ghost" id="shdPropose">Ask ZEROX</button> <button type="button" class="btn btn-ghost" id="shdApprove" disabled>Approve</button></span></div>';
    }
    root.innerHTML = modeBar + body +
      '<div class="shd-whead"><b>✓ Receipts</b><span class="shd-paper">proof of trading sells</span></div>' + rcpts +
      '<div class="shd-wrow"><span style="font-size:11px;color:var(--text-muted)">Signals live in Pro Signals · external bots trade via MCP — their receipts land here.</span></div>' +
      '<details class="shd-wrow" style="display:block"><summary style="cursor:pointer;font-size:11px;color:var(--text-muted)">Import an MCP export</summary>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><textarea id="shdMcpImport" rows="2" style="flex:1;min-width:240px;background:rgba(0,0,0,.3);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);padding:6px" placeholder="Paste zerox_paper_dashboard_export JSON"></textarea><button type="button" class="btn btn-ghost" id="shdMcpImportBtn">Import</button></div></details>';
    $all('[data-shd-mode]', root).forEach(function (b) { b.onclick = function () { try { localStorage.setItem(WMODE_KEY, b.getAttribute('data-shd-mode')); } catch (e) {} renderWallet(root); }; });
    $all('[data-shd-buy]', root).forEach(function (b) { b.onclick = function () { var s = b.getAttribute('data-shd-buy'); var w2 = wallet(); if (w2.cash < PRICES[s]) { toast('Not enough paper cash.'); return; } w2.cash -= PRICES[s]; w2.positions[s] = (w2.positions[s] || 0) + 1; receipt(w2, 'BUY', s, 1, PRICES[s]); saveWallet(w2); renderWallet(root); }; });
    $all('[data-shd-sell]', root).forEach(function (b) { b.onclick = function () { var s = b.getAttribute('data-shd-sell'); var w2 = wallet(); if (!w2.positions[s]) return; w2.positions[s] -= 1; w2.cash += PRICES[s]; var r = receipt(w2, 'SELL', s, 1, PRICES[s]); saveWallet(w2); renderWallet(root); toast('Paper sell receipt ' + r.id + ' saved in Wallet.'); }; });
    var prop = $('#shdPropose', root), appr = $('#shdApprove', root), out = $('#shdAgentProposal', root);
    var pending = null;
    if (prop) prop.onclick = function () {
      var syms = Object.keys(PRICES); var s = syms[Math.floor(Math.random() * syms.length)];
      pending = { sym: s, qty: 1, price: PRICES[s], context: signalContext() };
      out.textContent = 'ZEROX proposes: BUY 1 ' + s + ' @ $' + PRICES[s].toFixed(2) + ' (PAPER). Nothing runs until you approve.';
      appr.disabled = false;
    };
    if (appr) appr.onclick = function () {
      if (!pending) return; var w2 = wallet();
      if (w2.cash < pending.price) { toast('Not enough paper cash for that proposal.'); return; }
      w2.cash -= pending.price; w2.positions[pending.sym] = (w2.positions[pending.sym] || 0) + pending.qty;
      var r = receipt(w2, 'AGENT-BUY (approved)', pending.sym, pending.qty, pending.price, { context: pending.context });
      saveWallet(w2); pending = null; renderWallet(root); toast('Approved paper trade receipt ' + r.id + '.');
    };
    var imp = $('#shdMcpImportBtn', root);
    if (imp) imp.onclick = function () { var ta = $('#shdMcpImport', root); toast(importExternal(ta ? ta.value : '')); };
  }
  function addWalletTab() {
    var pv = $('#pipelineView'); if (!pv || $('#shdWalletTab')) return;
    var tab = document.createElement('div'); tab.id = 'shdWalletTab'; tab.className = 'card';
    tab.style.cssText = 'margin:12px;padding:14px';
    var host = document.createElement('div'); host.id = 'shdWalletHost';
    tab.appendChild(host);
    /* Separate Wallet tab: live inside the Markets station room when present. */
    var station = $('#mkStation-wallet');
    if (station) station.appendChild(tab);
    else pv.insertBefore(tab, pv.firstChild);
    renderWallet(host);
  }
  function refreshWallet() { var host = $('#shdWalletHost'); if (host) renderWallet(host); }

  /* API tab: split the long scroll into sub-tab screens (Connect / Browse / Status). */
  function apiSubTabs() {
    var view = $('#apisView'); if (!view || $('#shdApiSubTabs')) return;
    var heads = $all('.api-sec-head', view); if (heads.length < 2) return;
    var bar = document.createElement('div'); bar.id = 'shdApiSubTabs'; bar.className = 'shd-subtabs';
    var panels = [];
    heads.forEach(function (h, i) {
      var panel = document.createElement('div'); panel.className = 'shd-subpanel'; panel.dataset.sub = String(i);
      h.parentNode.insertBefore(panel, h);
      var node = h;
      while (node && !(node !== h && node.classList && node.classList.contains('api-sec-head'))) {
        var next = node.nextSibling; panel.appendChild(node); node = next;
      }
      panels.push(panel);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost'; b.textContent = h.textContent.trim();
      b.onclick = function () { panels.forEach(function (p, j) { p.style.display = j === i ? '' : 'none'; }); $all('button', bar).forEach(function (x, j) { x.classList.toggle('on', j === i); }); };
      bar.appendChild(b);
    });
    var banner = $('.view-banner', view);
    if (banner && banner.nextSibling) view.insertBefore(bar, banner.nextSibling); else view.insertBefore(bar, view.firstChild);
    panels.forEach(function (p, j) { p.style.display = j === 0 ? '' : 'none'; });
    var first = $('button', bar); if (first) first.classList.add('on');
  }

  function css() {
    if ($('#shdWindowToolsCss')) return;
    var s = document.createElement('style'); s.id = 'shdWindowToolsCss';
    s.textContent = '.shd-dragging{opacity:.45;outline:2px dashed #00e5a0}.shd-whead{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:10px 0 6px}.shd-paper{font-size:10px;letter-spacing:.08em;color:#e8c45c;border:1px solid rgba(232,196,92,.45);border-radius:999px;padding:2px 8px}.shd-wrow{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:12px}.shd-subtabs{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}.shd-subtabs button.on,.shd-whead button.on{border-color:#00e5a0;color:#00e5a0;box-shadow:0 0 10px rgba(0,229,160,.25)}.shd-subpanel{min-height:60vh}';
    document.head.appendChild(s);
  }
  function firstRun() {
    try {
      if (localStorage.getItem('shd.firstrun.done')) return;
      var host = document.querySelector('#dashView .empire-grid, #dashView .cmd-grid, #dashView');
      if (!host || document.getElementById('shdFirstRun')) return;
      var bar = document.createElement('div'); bar.id = 'shdFirstRun';
      bar.innerHTML = '<span class="fr-title">START HERE</span>' +
        '<button data-fr="forge">1 · Forge or import a bot</button>' +
        '<button data-fr="agents">2 · Give it a task</button>' +
        '<button data-fr="wallet">3 · See your receipt</button>' +
        '<button class="fr-x" data-fr="x" aria-label="Dismiss">✕</button>';
      host.parentNode.insertBefore(bar, host);
      setInterval(function () { var dv = document.getElementById('dashView'); var on = dv && dv.offsetParent !== null; bar.style.display = on ? '' : 'none'; }, 600);
      bar.addEventListener('click', function (e) {
        var k = e.target && e.target.dataset && e.target.dataset.fr; if (!k) return;
        if (k === 'x') { localStorage.setItem('shd.firstrun.done', '1'); bar.remove(); return; }
        if (typeof showView === 'function') showView(k);
      });
    } catch (e) {}
  }
  function boot() { css(); makeDraggable(); applyLayout(); addMinimize(); addRecordButtons(); addPopout(); addWalletTab(); apiSubTabs(); firstRun(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  setTimeout(boot, 1500);
  window.shdWindowTools = { saveLayout: saveLayout, toggleRecord: toggleRecord, wallet: wallet, renderWallet: refreshWallet, signalContext: signalContext, importExternal: importExternal };
})();
