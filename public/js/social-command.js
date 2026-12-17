/* Social Command — full flow: pick platforms → write/generate → per-platform
   preview → save / queue / schedule → calendar → analytics → connect.
   Posting stays user-approved: nothing here auto-posts. Queue items publish
   only when the user clicks Publish. */
(function () {
  'use strict';
  var PLATFORMS = [
    { key: 'instagram', label: 'Instagram', box: 'postToInstagram', dot: 'soc-dot-instagram', status: 'soc-status-instagram', limit: 2200, color: '#e1306c' },
    { key: 'threads', label: 'Threads', box: 'postToThreads', dot: 'soc-dot-threads', status: 'soc-status-threads', limit: 500, color: '#a78bfa' },
    { key: 'facebook', label: 'Facebook', box: 'postToFacebook', dot: 'soc-dot-facebook', status: 'soc-status-facebook', limit: 0, color: '#1877f2' },
    { key: 'telegram', label: 'Telegram', box: 'postToTelegram', dot: 'soc-dot-telegram', status: 'soc-status-telegram', limit: 4096, color: '#229ed9' },
    { key: 'discord', label: 'Discord', box: 'postToDiscord', dot: 'soc-dot-discord', status: 'soc-status-discord', limit: 2000, color: '#5865f2' },
    { key: 'x', label: 'X / Twitter', box: 'postToTwitter', dot: 'soc-dot-twitter', status: 'soc-status-twitter', limit: 280, color: '#1d9bf0' }
  ];
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function store() { try { return JSON.parse(localStorage.getItem('shaddai_post_queue') || '[]'); } catch (e) { return []; } }
  function saveStore(a) { localStorage.setItem('shaddai_post_queue', JSON.stringify(a)); try { _socPostQueue = a; } catch (e) {} }
  function posted() { try { return JSON.parse(localStorage.getItem('shaddai_soc_posted') || '[]'); } catch (e) { return []; } }
  function draftText() { var o = el('socialOutput'); return o ? (o.value != null ? o.value : o.textContent || '').trim() : ''; }
  function selected() { return PLATFORMS.filter(function (p) { var b = el(p.box); return b && b.checked; }); }
  function connected(p) {
    if (p.key === 'telegram') return !!(localStorage.getItem('shaddai_tg_token') || localStorage.getItem('shaddai_tg_chatid'));
    if (p.key === 'discord') return !!localStorage.getItem('shaddai_discord_webhook');
    if (p.key === 'x') return !!localStorage.getItem('shaddai_x_api_key');
    // Connector platforms: connected state comes from the imported connector export.
    var d = (typeof socExportData === 'function') ? socExportData() : null;
    if (!d || !d.platforms) return false;
    var row = d.platforms.filter(function (x) { return x.key === p.key; })[0];
    return !!(row && row.connected);
  }
  function soHash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(16); }
  function receipts() { try { return JSON.parse(localStorage.getItem('shaddai_soc_receipts') || '[]'); } catch (e) { return []; } }
  function addReceipt(kind, detail) {
    var r = receipts(); var rec = { id: 'RCPT-SO-' + Date.now().toString(36).toUpperCase(), kind: kind, detail: detail, at: new Date().toISOString() };
    r.unshift(rec); localStorage.setItem('shaddai_soc_receipts', JSON.stringify(r.slice(0, 50))); return rec;
  }
  function todayStr() { return new Date().toISOString().slice(0, 10); }

  /* ── platform cards ── */
  function buildCards() {
    var wrap = el('socPlatformCards'); if (!wrap || wrap._built) return; wrap._built = true;
    PLATFORMS.forEach(function (p) {
      var card = document.createElement('button');
      card.type = 'button'; card.className = 'soc-pcard'; card.id = 'soc-card-' + p.key;
      card.style.setProperty('--pc', p.color);
      card.innerHTML = '<span class="soc-pcard-name">' + p.label + '</span>' +
        '<span class="soc-pcard-state" id="soc-cardstate-' + p.key + '">not connected</span>' +
        '<span class="soc-pcard-limit">' + (p.limit > 0 ? p.limit.toLocaleString() + ' chars' : 'long-form') + '</span>';
      card.addEventListener('click', function () {
        var b = el(p.box); if (b) { b.checked = !b.checked; }
        syncCards(); renderPreview();
      });
      wrap.appendChild(card);
    });
    syncCards();
  }
  function syncCards() {
    PLATFORMS.forEach(function (p) {
      var card = el('soc-card-' + p.key), b = el(p.box), st = el('soc-cardstate-' + p.key);
      if (card) card.classList.toggle('on', !!(b && b.checked));
      if (st) st.textContent = connected(p) ? 'connected' : 'not connected';
      if (card) card.classList.toggle('live', connected(p));
    });
  }

  /* ── preview + counts ── */
  function renderPreview() {
    var pv = el('socPreview'); if (!pv) return;
    var text = draftText();
    var cc = el('socCharCount'); if (cc) cc.textContent = text.length + ' chars';
    var sel = selected();
    if (!text) { pv.innerHTML = '<div class="soc-pv-empty">Write or generate a post — the preview for each platform appears here.</div>'; return; }
    if (!sel.length) { pv.innerHTML = '<div class="soc-pv-empty">Pick a platform above to preview how this post lands there.</div>'; return; }
    pv.innerHTML = sel.map(function (p) {
      var over = p.limit > 0 && text.length > p.limit;
      var shown = over ? text.slice(0, p.limit) + '…' : text;
      var count = p.limit > 0 ? (text.length + ' / ' + p.limit + (over ? ' — over limit, will be cut' : '')) : (text.length + ' chars · long-form OK');
      return '<div class="soc-pv-card" style="--pc:' + p.color + '">' +
        '<div class="soc-pv-head"><b>' + p.label + '</b><span class="' + (over ? 'soc-over' : 'soc-ok') + '">' + count + '</span></div>' +
        '<div class="soc-pv-body">' + esc(shown) + '</div></div>';
    }).join('');
  }

  /* ── generate / save / copy ── */
  window.socGenerate = async function () {
    var topic = (el('socialTopic') || {}).value || ''; topic = topic.trim();
    if (!topic) { notify('Enter a topic first'); return; }
    var out = el('socialOutput'); var btn = el('socGenerateBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Crafting…'; }
    var platform = (el('socialPlatform') || {}).value || 'Twitter/X thread';
    var tone = (el('socialTone') || {}).value || 'professional';
    var agent = (el('socialAgent') || {}).value || 'QUILL';
    var sel = selected().map(function (p) { return p.label; }).join(', ') || platform;
    var q = 'Write a ' + platform + ' post about: "' + topic + '"\nTone: ' + tone + '\nDestination: ' + sel + '\nInclude relevant hashtags and a clear call to action. Respect the destination character limit.';
    try {
      var result = await getResp(q, agent);
      if (out) { out.value = result; out._lastResult = result; }
      renderPreview(); log('Social post generated', 'ok', agent);
    } catch (e) { notify('Generate failed: ' + e.message); }
    if (btn) { btn.disabled = false; btn.textContent = '⚡ Generate'; }
  };
  window.socCopy = function () {
    var t = draftText(); if (!t) { notify('Nothing to copy yet'); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { notify('Copied'); }, function () { notify('Copy blocked by the browser'); });
    else notify('Clipboard unavailable here');
  };
  window.socSave = function () {
    var t = draftText(); if (!t) { notify('Generate content first'); return; }
    S.notes.unshift({ id: Date.now(), text: '[SOCIAL CONTENT]\n\n' + t, cat: 'ref', agent: 'QUILL', time: new Date().toISOString() });
    save(); if (typeof renderNotes === 'function') renderNotes(); notify('Saved to Notes');
  };

  /* ── queue / schedule ── */
  function queueItem(date, time) {
    var t = draftText(); if (!t) { notify('Generate content first'); return null; }
    var sel = selected(); if (!sel.length) { notify('Pick at least one platform'); return null; }
    var over = sel.filter(function (p) { return p.limit > 0 && t.length > p.limit; });
    if (over.length) { notify('Too long for ' + over.map(function (p) { return p.label; }).join(', ') + ' — shorten it or unpick that platform'); return null; }
    var fmt = (el('socialPlatform') || {}).value || '';
    var q = store();
    sel.forEach(function (p) {
      q.push({ id: Date.now() + Math.floor(Math.random() * 1000), text: t, content: t, platform: p.key, format: fmt, date: date || todayStr(), time: time || '', status: 'draft', hash: soHash(p.key + '|' + t), added: new Date().toLocaleTimeString() });
    });
    addReceipt('QUEUE-ADD', sel.length + ' draft(s) queued — not approved, nothing posts');
    saveStore(q); renderPostQueue(); refreshSocialAnalytics(); renderQueueSummary();
    if (typeof renderSocCalendar === 'function') renderSocCalendar();
    return sel.length;
  }
  window.socQueue = function () {
    var n = queueItem(todayStr(), '');
    if (n) { notify(n + ' post(s) queued'); switchSocTab('queue'); }
  };
  window.socSchedule = function () {
    var d = (el('socSchedDate') || {}).value || ''; var tm = (el('socSchedTime') || {}).value || '';
    if (!d) { notify('Pick a date to schedule'); return; }
    var n = queueItem(d, tm);
    if (n) { notify(n + ' post(s) scheduled for ' + d); switchSocTab('calendar'); }
  };
  window.renderPostQueue = function () {
    var list = el('postQueueList'); if (!list) return;
    var q = store();
    if (!q.length) { list.innerHTML = '<div class="soc-empty">Queue is empty — write a post in Compose and hit Queue or Schedule.</div>'; return; }
    list.innerHTML = '';
    q.forEach(function (item, idx) {
      var p = PLATFORMS.filter(function (x) { return x.key === item.platform; })[0];
      var st = item.status || 'draft';
      var div = document.createElement('div'); div.className = 'soc-qcard';
      var acts = '';
      if (st === 'draft') acts = '<button class="btn btn-accent soc-qbtn" onclick="socQueueApprove(' + idx + ')">✓ Approve</button>';
      if (st === 'approved') acts = '<button class="btn btn-accent soc-qbtn" onclick="socQueueSchedule(' + idx + ')">Schedule it</button><button class="btn btn-ghost soc-qbtn" onclick="socQueuePostOne(' + idx + ')">Post now</button>';
      if (st === 'intent') acts = '<button class="btn btn-ghost soc-qbtn" onclick="socQueueCancelIntent(' + idx + ')">Cancel schedule</button>';
      div.innerHTML = '<div class="soc-qmain"><div class="soc-qtext">' + esc(item.text || item.content || '') + '</div>' +
        '<div class="soc-qmeta"><span class="soc-qplat" style="--pc:' + (p ? p.color : '#888') + '">' + esc(p ? p.label : (item.platform || '')) + '</span>' +
        '<span>' + esc(item.date || '') + (item.time ? ' · ' + esc(item.time) : '') + '</span><span class="soc-qstatus">' + esc(st) + (item.hash ? ' · #' + esc(item.hash) : '') + '</span></div></div>' +
        '<div class="soc-qacts">' + acts +
        '<button class="btn btn-ghost soc-qbtn" onclick="socQueueEdit(' + idx + ')">Edit</button>' +
        '<button class="btn btn-ghost soc-qbtn soc-danger" onclick="removeFromQueue(' + idx + ')">Remove</button></div>';
      list.appendChild(div);
    });
    var rl = el('socReceiptList');
    if (rl) {
      var rs = receipts();
      rl.innerHTML = rs.length ? '<div class="soc-chart-title">Receipts</div>' + rs.slice(0, 10).map(function (r) {
        return '<div class="soc-hist-row soc-rcpt-row"><span>' + esc(r.kind) + ' — ' + esc(r.detail) + '</span><span>' + esc(r.id) + '</span></div>';
      }).join('') : '';
    }
  };
  window.socQueueApprove = function (idx) {
    var q = store(); var item = q[idx]; if (!item) return;
    item.status = 'approved'; item.hash = soHash(item.platform + '|' + (item.text || '') + '|' + (item.date || '') + '|' + (item.time || ''));
    var rec = addReceipt('APPROVED', item.platform + ' post approved (#' + item.hash + ') — exact copy/time locked');
    saveStore(q); renderPostQueue(); notify('Approved ✓ receipt ' + rec.id);
  };
  window.socQueueSchedule = function (idx) {
    var q = store(); var item = q[idx]; if (!item) return;
    if (item.status !== 'approved') { addReceipt('REFUSED', 'Schedule refused — not approved'); renderPostQueue(); notify('Approve it first — nothing scheduled'); return; }
    item.status = 'intent';
    var how = item.platform === 'instagram' ? 'Instagram native schedule' : item.platform === 'facebook' ? 'Facebook Page schedule' : item.platform === 'threads' ? 'Threads fires at its time' : 'connector publish at its time';
    var rec = addReceipt('INTENT', item.platform + ' schedule intent (#' + item.hash + ') via ' + how + ' — no post sent yet');
    saveStore(q); renderPostQueue(); notify('Scheduled ✓ ' + how + ' · receipt ' + rec.id);
  };
  window.socQueueCancelIntent = function (idx) {
    var q = store(); var item = q[idx]; if (!item) return;
    item.status = 'approved'; addReceipt('INTENT-CANCELLED', item.platform + ' schedule cancelled before publish');
    saveStore(q); renderPostQueue(); notify('Schedule cancelled — nothing posted');
  };
  window.socQueueEdit = function (idx) {
    var q = store(); var item = q[idx]; if (!item) return;
    q.splice(idx, 1); saveStore(q); renderPostQueue(); /* move, not copy — Queue again saves the edit */
    var out = el('socialOutput'); if (out) { out.value = item.text || item.content || ''; out._lastResult = out.value; }
    PLATFORMS.forEach(function (p) { var b = el(p.box); if (b) b.checked = p.key === item.platform; });
    var d = el('socSchedDate'); if (d) d.value = item.date || '';
    syncCards(); renderPreview(); switchSocTab('compose');
    notify('Loaded into the composer — Queue again to save changes');
  };
  window.socQueuePostOne = async function (idx) {
    var q = store(); var item = q[idx]; if (!item) return;
    if (item.status !== 'approved') { notify('Approve it first — nothing posted'); return; }
    var ok = await publishOne(item);
    if (ok === 'intent') { item.status = 'intent'; saveStore(q); renderPostQueue(); notify('Ready — approve the exact post on the ' + item.platform + ' card to publish'); return; }
    if (ok) { q.splice(idx, 1); saveStore(q); recordPosted(item.platform); }
    renderPostQueue(); refreshSocialAnalytics(); renderQueueSummary();
    notify(ok ? 'Posted to ' + item.platform : 'Post failed — kept in the queue (check Connect)');
  };
  function recordPosted(platform) {
    var p = posted(); p.push({ platform: platform || 'x', count: 1, time: new Date().toISOString() });
    localStorage.setItem('shaddai_soc_posted', JSON.stringify(p));
  }
  async function publishOne(item) {
    var text = item.content || item.text || ''; var platform = (item.platform || 'x').toLowerCase();
    if (!text) return false;
    // Connector platforms publish through their connector approval card, never silently from the page.
    if (platform === 'instagram' || platform === 'threads' || platform === 'facebook') {
      addReceipt('INTENT', platform + ' publish intent (#' + (item.hash || soHash(platform + '|' + text)) + ') — awaiting connector approval card');
      return 'intent';
    }
    try {
      if (platform === 'discord') {
        var wh = localStorage.getItem('shaddai_discord_webhook') || '';
        if (!wh) return false;
        var dr = await fetch(wh, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text.slice(0, 2000) }), signal: AbortSignal.timeout(8000) });
        return dr.ok || dr.status === 204;
      }
      var r = await fetch(PROXY + '/api/social/post', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platform: platform, content: text }), signal: AbortSignal.timeout(12000) });
      var d = await r.json().catch(function () { return {}; });
      if (d.status === 'posted' || d.status === 'sent') return true;
      if (d.intentUrl) { window.open(d.intentUrl, '_blank'); return true; }
      return false;
    } catch (e) { return false; }
  }
  window.publishAllQueued = async function () {
    var q = store(); if (!q.length) { notify('Queue is empty'); return; }
    var ready = q.filter(function (i) { return i.status === 'approved'; });
    var held = q.filter(function (i) { return i.status !== 'approved'; });
    if (!ready.length) { addReceipt('REFUSED', 'Publish All refused — no approved posts (' + held.length + ' held)'); renderPostQueue(); notify('Nothing approved yet — approve posts in the Queue first'); return; }
    notify('Publishing ' + ready.length + ' approved post(s)…');
    var failed = held.slice(), ok = 0, intents = 0;
    for (var i = 0; i < ready.length; i++) {
      var r = await publishOne(ready[i]);
      if (r === 'intent') { ready[i].status = 'intent'; intents++; failed.push(ready[i]); }
      else if (r) { ok++; recordPosted(ready[i].platform); } else failed.push(ready[i]);
    }
    saveStore(failed); renderPostQueue(); refreshSocialAnalytics(); renderQueueSummary();
    notify(ok + ' published' + (intents ? ' · ' + intents + ' awaiting platform approval' : '') + (held.length ? ' · ' + held.length + ' not approved, held' : ''));
  };
  window.removeFromQueue = function (idx) { var q = store(); q.splice(idx, 1); saveStore(q); renderPostQueue(); refreshSocialAnalytics(); renderQueueSummary(); if (typeof renderSocCalendar === 'function') renderSocCalendar(); };
  window.clearPostQueue = function () { saveStore([]); renderPostQueue(); refreshSocialAnalytics(); renderQueueSummary(); if (typeof renderSocCalendar === 'function') renderSocCalendar(); };
  function renderQueueSummary() {
    var s = el('socQueueSummary'); if (!s) return;
    var q = store(); var upcoming = q.filter(function (i) { return (i.date || '') >= todayStr(); }).length;
    s.textContent = q.length ? (q.length + ' in queue · ' + upcoming + ' upcoming') : 'Queue empty';
  }
  window.socPostTelegram = function () { var t = draftText(); if (!t) { notify('Generate content first'); return; } if (!window.confirm('Post this exact text to Telegram now?\n\n' + t.slice(0, 280))) { notify('Not posted'); return; } addReceipt('APPROVED', 'Telegram direct post approved at send (#' + soHash('telegram|' + t) + ')'); var o = el('socialOutput'); if (o) o._lastResult = t; if (typeof sendAlphaToTelegram === 'function') sendAlphaToTelegram(); };
  window.socPostX = function () { var t = draftText(); if (t.length < 10) { notify('No content to post'); return; } if (!window.confirm('Post this exact text to X now?\n\n' + t.slice(0, 280))) { notify('Not posted'); return; } addReceipt('APPROVED', 'X direct post approved at send (#' + soHash('x|' + t) + ')'); if (typeof postToX === 'function') postToX(t); };

  /* ── analytics: real local state, charted ── */
  window.refreshSocialAnalytics = function () {
    var p = posted(), q = store();
    var total = p.reduce(function (s, x) { return s + (x.count || 1); }, 0);
    var weekAgo = Date.now() - 7 * 864e5;
    var thisWeek = p.filter(function (x) { return new Date(x.time) > weekAgo; }).reduce(function (s, x) { return s + (x.count || 1); }, 0);
    var conn = PLATFORMS.filter(connected).length;
    var set = function (id, v) { var e = el(id); if (e) e.textContent = v; };
    set('socStatPosts', total); set('socStatQueued', q.length); set('socStatPlatforms', conn); set('socStatWeek', thisWeek);
    var anote = el('socAnalyticsNote'); if (anote) anote.textContent = conn ? 'Counts come from your real queue and posts here. Platform reach lands with each social export (Connect tab).' : 'Connect platforms in the Connect tab for live reach & engagement data';
    var chart = el('socAnalyticsChart');
    if (chart) {
      var days = [];
      for (var i = 6; i >= 0; i--) {
        var d = new Date(Date.now() - i * 864e5); var ds = d.toISOString().slice(0, 10);
        var n = p.filter(function (x) { return String(x.time).slice(0, 10) === ds; }).reduce(function (s, x) { return s + (x.count || 1); }, 0);
        days.push({ label: d.toLocaleDateString('en-US', { weekday: 'short' }), n: n });
      }
      var max = Math.max(1, Math.max.apply(null, days.map(function (d) { return d.n; })));
      chart.innerHTML = '<div class="soc-chart-title">Posts published — last 7 days</div><div class="soc-chart">' +
        days.map(function (d) { return '<div class="soc-bar-wrap"><div class="soc-bar" style="height:' + Math.round(d.n / max * 100) + '%"></div><div class="soc-bar-n">' + d.n + '</div><div class="soc-bar-l">' + d.label + '</div></div>'; }).join('') + '</div>' +
        (total ? '' : '<div class="soc-empty">No posts published yet — publish from the Queue and this fills with real activity.</div>');
    }
    var hist = el('socAnalyticsHistory');
    if (hist) {
      hist.innerHTML = p.length ? '<div class="soc-chart-title">Recent activity</div>' + p.slice(-10).reverse().map(function (x) {
        return '<div class="soc-hist-row"><span>' + esc(x.platform || 'post') + ' · ' + (x.count || 1) + ' post(s)</span><span>' + new Date(x.time).toLocaleString() + '</span></div>';
      }).join('') : '';
    }
  };

  /* ── connections ── */
  window.socCheckConnections = function () {
    PLATFORMS.forEach(function (p) {
      var on = connected(p);
      var dot = el(p.dot); if (dot) dot.style.background = on ? '#00ff88' : '#444';
      var st = el(p.status); if (st) { st.textContent = on ? 'CONFIGURED' : 'NOT SET'; st.style.color = on ? '#00ff88' : '#888'; }
    });
    syncCards();
  };

  /* ── init ── */
  function init() {
    buildCards(); renderPreview(); renderQueueSummary(); socCheckConnections();
    var out = el('socialOutput');
    if (out && !out._socWired) { out._socWired = true; out.addEventListener('input', renderPreview); }
    var grid = el('socialCalendarGrid');
    if (grid && !grid._socWired) {
      grid._socWired = true;
      grid.addEventListener('click', function (e) {
        var cell = e.target.closest('.soc-cal-day'); if (!cell) return;
        var ds = cell.dataset && cell.dataset.date;
        if (!ds) { var cells = Array.prototype.slice.call(grid.querySelectorAll('.soc-cal-day')); var idx = cells.indexOf(cell); if (idx < 0) return; var d = new Date(); d.setDate(d.getDate() + idx + ((typeof _calOffset !== 'undefined' ? _calOffset : 0) * 7)); ds = d.toISOString().slice(0, 10); }
        var inp = el('socSchedDate'); if (inp) inp.value = ds;
        switchSocTab('compose'); notify('Scheduling for ' + ds + ' — write it, then Schedule');
      });
    }
    var _origSwitch = window.switchSocTab;
    if (typeof _origSwitch === 'function' && !_origSwitch._socWrapped) {
      window.switchSocTab = function (tab) {
        _origSwitch(tab);
        if (tab === 'queue') renderPostQueue();
        if (tab === 'analytics') refreshSocialAnalytics();
        if (tab === 'connect') socCheckConnections();
        if (tab === 'compose') { syncCards(); renderPreview(); renderQueueSummary(); }
      };
      window.switchSocTab._socWrapped = true;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
