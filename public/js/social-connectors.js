/* Social Connectors — reels feed, engagement inbox, connector audit.
   Data comes from the connector export (social_export MCP tool / social-export.cjs),
   imported by the owner and kept in localStorage. Nothing here posts or replies:
   drafts and intents only, every send passes the platform approval card. */
(function () {
  'use strict';
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  window.socExportData = function () {
    try { var d = JSON.parse(localStorage.getItem('shaddai_social_export') || 'null'); return (d && d.connector) ? d.connector : d; } catch (e) { return null; }
  };
  function drafts() { try { return JSON.parse(localStorage.getItem('shaddai_soc_drafts') || '{}'); } catch (e) { return {}; } }
  function saveDrafts(d) { localStorage.setItem('shaddai_soc_drafts', JSON.stringify(d)); }

  /* ── import ── */
  window.socImportExport = function () {
    var box = el('socImportBox'); if (!box) return;
    var raw = (box.value || '').trim(); if (!raw) { notify('Paste the social export JSON first'); return; }
    try {
      var d = JSON.parse(raw);
      if (!d.platforms && !(d.connector && d.connector.platforms)) { notify('That JSON has no platform data'); return; }
      localStorage.setItem('shaddai_social_export', raw);
      notify('Social data imported — reels, engagement and connectors updated');
      socRenderAll();
    } catch (e) { notify('Import failed: not valid JSON'); }
  };

  /* ── connector audit cards ── */
  window.socRenderAudit = function () {
    var wrap = el('socAuditCards'); if (!wrap) return;
    var d = socExportData();
    if (!d || !d.platforms) {
      wrap.innerHTML = '<div class="soc-empty">No connector data yet. Run the social export, then paste it below — this fills with your real accounts.</div>';
      return;
    }
    wrap.innerHTML = d.platforms.map(function (p) {
      var caps = [];
      if (p.can_publish) caps.push('Post');
      if (p.can_schedule) caps.push('Schedule');
      if (p.can_reply) caps.push('Reply');
      return '<div class="soc-acard' + (p.connected ? ' live' : '') + '">' +
        '<div class="soc-acard-head"><b>' + esc(p.label) + '</b><span class="soc-astate">' + (p.connected ? '● connected' : '○ not connected') + '</span></div>' +
        (p.accounts && p.accounts.length ? '<div class="soc-acard-accts">' + p.accounts.map(esc).join(' · ') + '</div>' : '') +
        '<div class="soc-acaps">' + (caps.length ? caps.map(function (c) { return '<span class="soc-cap">' + c + '</span>'; }).join('') : '<span class="soc-cap off">no posting path</span>') + '</div>' +
        (p.schedule_note ? '<div class="soc-anote">' + esc(p.schedule_note) + '</div>' : '') +
        (p.note ? '<div class="soc-anote">' + esc(p.note) + '</div>' : '') +
        '</div>';
    }).join('') + '<div class="soc-anote" style="margin-top:6px">Checked ' + esc(String(d.checked_at || '').slice(0, 16).replace('T', ' ')) + ' · every publish still passes the platform approval card.</div>';
  };

  /* ── reels timeline: watch right here ──
     Sources, labelled on every card: his own connected accounts (export reels),
     clipper outputs (export clips / session clips), and public platform embeds
     for anything else. Native video plays in-app; Instagram uses its public
     embed player with an honest open-on-Instagram fallback. No fake playback. */
  var OWN_ACCTS = { 'shaddai.ai': 1, 'shaddaisignals': 1, 'izzo.cnc': 1 };
  var sessionClips = [];
  var feedMuted = true;
  /* feed prefs: sources on/off, filter, sort, hidden, pinned — saved per user */
  function reelPrefs() {
    try { var p = JSON.parse(localStorage.getItem('shaddai_reels_prefs') || '{}'); return { off: p.off || {}, filter: p.filter || 'all', sort: p.sort || 'new', hidden: p.hidden || {}, pinned: p.pinned || {} }; }
    catch (e) { return { off: {}, filter: 'all', sort: 'new', hidden: {}, pinned: {} }; }
  }
  function savePrefs(p) { localStorage.setItem('shaddai_reels_prefs', JSON.stringify(p)); }
  function reelKey(r) { return r.url || (r.platform + ':' + (r.label || '') + ':' + (r.date || '')); }
  function sourceKey(r) { return r.platform === 'clipper' || r.session ? 'clipper' : (r.platform + ':' + String(r.account || '').toLowerCase()); }
  function allItems() {
    var d = socExportData();
    var items = [];
    ((d && d.reels) || []).forEach(function (r) { items.push(r); });
    ((d && d.clips) || []).forEach(function (c) { items.push({ platform: 'clipper', account: 'your clips', label: c.label || 'Ready clip', video: c.video || c.url || '', thumb: c.thumb || '', date: c.date || '', ready: true }); });
    sessionClips.forEach(function (c) { items.unshift(c); });
    return items;
  }
  function feedItems() {
    var p = reelPrefs();
    var items = allItems().filter(function (r) {
      if (p.off[sourceKey(r)]) return false;
      if (p.hidden[reelKey(r)]) return false;
      if (p.filter === 'clipper') return sourceKey(r) === 'clipper';
      if (p.filter === 'posted') return sourceKey(r) !== 'clipper';
      if (p.filter !== 'all') return sourceKey(r) === p.filter;
      return true;
    });
    items.sort(function (a, b) {
      var pa = p.pinned[reelKey(a)] ? 0 : 1, pb = p.pinned[reelKey(b)] ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (p.sort === 'best') return ((b.likes || 0) + (b.comments || 0)) - ((a.likes || 0) + (a.comments || 0));
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
    return items;
  }
  window.socReelPref = function (kind, val) {
    var p = reelPrefs();
    if (kind === 'filter') p.filter = val;
    if (kind === 'sort') p.sort = val;
    if (kind === 'source') { if (p.off[val]) delete p.off[val]; else p.off[val] = 1; }
    if (kind === 'unhide') p.hidden = {};
    savePrefs(p); socRenderReels();
  };
  window.socReelHide = function (i) {
    var r = feedItems()[i]; if (!r) return;
    var p = reelPrefs(); p.hidden[reelKey(r)] = 1; savePrefs(p);
    socRenderReels(); notify('Hidden — undo anytime in the feed controls');
  };
  window.socReelPin = function (i) {
    var r = feedItems()[i]; if (!r) return;
    var p = reelPrefs(); var k = reelKey(r);
    if (p.pinned[k]) { delete p.pinned[k]; notify('Unpinned'); } else { p.pinned[k] = 1; notify('Pinned to top 📌'); }
    savePrefs(p); socRenderReels();
  };
  function renderControls() {
    var box = el('socReelControls'); if (!box) return;
    var p = reelPrefs();
    var sources = {};
    allItems().forEach(function (r) { sources[sourceKey(r)] = r.platform === 'clipper' || r.session ? '🎬 Clipper' : '@' + (r.account || ''); });
    var chips = '<button class="soc-chip' + (p.filter === 'all' ? ' on' : '') + '" onclick="socReelPref(\'filter\',\'all\')">All</button>' +
      Object.keys(sources).map(function (k) {
        return '<button class="soc-chip' + (p.filter === k ? ' on' : '') + '" onclick="socReelPref(\'filter\',\'' + esc(k) + '\')">' + esc(sources[k]) + '</button>';
      }).join('') +
      '<button class="soc-chip' + (p.filter === 'posted' ? ' on' : '') + '" onclick="socReelPref(\'filter\',\'posted\')">Posted</button>';
    var srcToggles = Object.keys(sources).map(function (k) {
      return '<button class="soc-chip' + (!p.off[k] ? ' on' : '') + '" onclick="socReelPref(\'source\',\'' + esc(k) + '\')" title="Toggle source">' + (p.off[k] ? '○ ' : '● ') + esc(sources[k]) + '</button>';
    }).join('');
    var hiddenN = Object.keys(p.hidden).length;
    box.innerHTML = '<div class="soc-ctl-row">' + chips + '</div>' +
      '<div class="soc-ctl-row"><span class="soc-ctl-lab">Sort</span>' +
      '<button class="soc-chip' + (p.sort === 'new' ? ' on' : '') + '" onclick="socReelPref(\'sort\',\'new\')">Newest</button>' +
      '<button class="soc-chip' + (p.sort === 'best' ? ' on' : '') + '" onclick="socReelPref(\'sort\',\'best\')">Best performing</button>' +
      (hiddenN ? '<button class="soc-chip" onclick="socReelPref(\'unhide\')">Show hidden (' + hiddenN + ')</button>' : '') +
      '<details class="soc-src-details"><summary class="soc-chip">Sources on/off</summary><div class="soc-ctl-row" style="margin-top:6px">' + srcToggles + '</div></details></div>' +
      '<div class="soc-ctl-row"><button class="soc-chip on" onclick="socShareFeed()">🔗 Share this feed</button>' +
      '<button class="soc-chip" onclick="socLoadModeration()">💬 Review comments</button><span class="soc-anote" id="socShareNote"></span></div>' +
      '<div id="socModeration"></div>';
  }
  window.socShareFeed = function () {
    var items = feedItems().map(function (r) { return { platform: r.platform, account: r.account, label: r.label, url: r.url || '', video: r.session ? '' : (r.video || ''), date: r.date, likes: r.likes, comments: r.comments }; });
    fetch('/api/reels-share/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Izzo reels', items: items }) })
      .then(function (r) { return r.json(); }).then(function (d) {
        var note = el('socShareNote');
        if (!d.ok) { if (note) note.textContent = 'Share needs the signed-in backend'; notify('Share failed: sign in first'); return; }
        var link = location.origin + d.link;
        if (note) note.textContent = link;
        if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { notify('Share link copied 🔗'); }, function () { notify('Share link ready'); });
        else notify('Share link ready');
      }).catch(function () { notify('Share failed: backend unreachable'); });
  };
  window.socLoadModeration = function () {
    var box = el('socModeration'); if (!box) return;
    fetch('/api/reels-comments/pending').then(function (r) { return r.json(); }).then(function (d) {
      if (!d.ok) { box.innerHTML = '<div class="soc-anote">Sign in to review comments.</div>'; return; }
      if (!d.comments.length) { box.innerHTML = '<div class="soc-anote">No comments waiting 🎉</div>'; return; }
      box.innerHTML = d.comments.map(function (c) {
        return '<div class="soc-ecard"><div class="soc-ehead"><b>' + esc(c.name) + '</b><span class="soc-eplat">waiting for review</span></div>' +
          '<div class="soc-etext">' + esc(c.text) + '</div>' +
          '<div class="soc-eacts"><button class="btn btn-accent soc-qbtn" onclick="socModerate(\'' + esc(c.id) + '\',\'approve\')">Approve</button>' +
          '<button class="btn btn-ghost soc-qbtn" onclick="socModerate(\'' + esc(c.id) + '\',\'hide\')">Hide</button></div></div>';
      }).join('');
    }).catch(function () { box.innerHTML = '<div class="soc-anote">Backend unreachable.</div>'; });
  };
  window.socModerate = function (id, action) {
    fetch('/api/reels-comments/moderate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id, action: action }) })
      .then(function (r) { return r.json(); }).then(function (d) { notify(d.ok ? (action === 'approve' ? 'Approved ✓' : 'Hidden') : 'Moderation failed'); socLoadModeration(); });
  };
  function igCode(url) { var m = String(url || '').match(/instagram\.com\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/); return m ? m[1] : ''; }
  function sourceBadge(r) {
    if (r.platform === 'clipper' || r.session) return '🎬 Your clip · ready to post';
    var own = OWN_ACCTS[String(r.account || '').toLowerCase()];
    var plat = r.platform === 'facebook' ? 'Facebook' : 'Instagram';
    return (own ? '● ' : '○ ') + plat + ' · @' + esc(r.account || '') + (own ? ' · your post' : ' · public embed');
  }
  window.socRenderReels = function () {
    var wrap = el('socReelsFeed'); if (!wrap) return;
    renderControls();
    var items = feedItems();
    if (!items.length) {
      wrap.innerHTML = '<div class="soc-empty">No reels yet. Import your social export in Connect and your real reels land here — or add a clip below.</div>' + addClipHtml();
      return;
    }
    wrap.innerHTML = items.map(function (r, i) {
      var grad = ['#0f3d2e,#00e5a0', '#2a1a4d,#a78bfa', '#3d2a0f,#ffb020', '#0f2a3d,#54a0ff'][i % 4];
      var media = '';
      if (r.video) media = '<video class="soc-reel-video" src="' + esc(r.video) + '" playsinline loop muted preload="metadata"' + (r.thumb ? ' poster="' + esc(r.thumb) + '"' : '') + '></video>';
      else if (igCode(r.url)) media = '<div class="soc-reel-embed" data-code="' + esc(igCode(r.url)) + '"></div>';
      else if (r.thumb) media = '<img class="soc-reel-img" src="' + esc(r.thumb) + '" alt="" loading="lazy" onerror="this.remove()">';
      return '<article class="soc-reel" data-i="' + i + '" style="--rg:linear-gradient(160deg,' + grad + ')">' + media +
        '<div class="soc-reel-shade"></div>' +
        '<div class="soc-reel-src">' + sourceBadge(r) + '</div>' +
        ((r.video || igCode(r.url)) ? '<button class="soc-reel-play" aria-label="Play or pause" onclick="socReelToggle(' + i + ')">▶</button>' : '') +
        '<div class="soc-reel-state" id="socReelState-' + i + '">' + (!r.video && !igCode(r.url) && r.url ? 'Opens on Instagram — no in-app player for this one' : '') + '</div>' +
        '<div class="soc-reel-meta"><div class="soc-reel-acct">@' + esc(r.account || '') + (r.date ? ' · ' + esc(r.date) : '') + '</div>' +
        '<div class="soc-reel-label">' + esc(r.label || 'Reel') + '</div>' +
        (r.platform !== 'clipper' ? '<div class="soc-reel-stats">♥ ' + (r.likes || 0) + ' &nbsp; 💬 ' + (r.comments || 0) + '</div>' : '') + '</div>' +
        '<div class="soc-reel-acts">' +
        (r.video ? '<button class="soc-reel-btn" onclick="socReelMute(' + i + ')">🔇 Sound</button>' : '') +
        (r.url ? '<a class="soc-reel-btn" href="' + esc(r.url) + '" target="_blank" rel="noopener">Open on ' + (r.platform === 'facebook' ? 'Facebook' : 'Instagram') + '</a>' : '') +
        '<button class="soc-reel-btn" onclick="socReelToComposer(' + i + ')">Remix caption</button>' +
        '<button class="soc-reel-btn" onclick="socReelQueue(' + i + ')">Queue</button>' +
        '<button class="soc-reel-btn" onclick="socReelPin(' + i + ')">' + (reelPrefs().pinned[reelKey(r)] ? '📌 Pinned' : '📌 Pin') + '</button>' +
        '<button class="soc-reel-btn" onclick="socReelHide(' + i + ')">Hide</button>' +
        '</div></article>';
    }).join('') + addClipHtml();
    watchFeed(wrap);
  };
  function addClipHtml() {
    return '<div class="soc-reel-add"><label class="soc-reel-btn" for="socClipFile">＋ Add a clip to watch</label>' +
      '<input id="socClipFile" type="file" accept="video/*" style="display:none" onchange="socAddClipFile(this)">' +
      '<div class="soc-anote">Plays right here, this session only — nothing uploads.</div></div>';
  }
  window.socAddClipFile = function (input) {
    var f = input && input.files && input.files[0]; if (!f) return;
    sessionClips.unshift({ platform: 'clipper', session: true, account: 'your clips', label: f.name, video: URL.createObjectURL(f), date: new Date().toISOString().slice(0, 10) });
    socRenderReels(); notify('Clip added — tap play 🎬');
  };
  function cardAt(i) { return document.querySelector('.soc-reel[data-i="' + i + '"]'); }
  function setState(i, txt) { var s = el('socReelState-' + i); if (s) s.textContent = txt || ''; }
  function playNative(card, i) {
    var v = card.querySelector('video'); if (!v) return;
    v.muted = feedMuted;
    var p = v.play(); if (p && p.catch) p.catch(function () { setState(i, 'Tap ▶ to play'); });
    var btn = card.querySelector('.soc-reel-play'); if (btn) btn.textContent = '⏸';
    setState(i, '▶ playing here');
  }
  function pauseNative(card) {
    var v = card.querySelector('video'); if (v && !v.paused) v.pause();
    var btn = card.querySelector('.soc-reel-play'); if (btn) btn.textContent = '▶';
  }
  function loadEmbed(card, i) {
    var box = card.querySelector('.soc-reel-embed'); if (!box || box.dataset.loaded) return;
    box.dataset.loaded = '1';
    setState(i, 'Loading Instagram player…');
    var done = false;
    var frame = document.createElement('iframe');
    frame.className = 'soc-reel-frame';
    frame.src = 'https://www.instagram.com/reel/' + box.dataset.code + '/embed/';
    frame.setAttribute('allowfullscreen', ''); frame.setAttribute('loading', 'lazy');
    frame.title = 'Instagram reel player';
    frame.onload = function () { done = true; setState(i, 'Instagram player loaded — tap it to play · blank? use Open on Instagram'); };
    box.appendChild(frame);
    setTimeout(function () {
      if (!done) setState(i, 'Instagram player did not load here — use Open on Instagram');
    }, 7000);
  }
  window.socReelToggle = function (i) {
    var card = cardAt(i); if (!card) return;
    var v = card.querySelector('video');
    if (v) { if (v.paused) playNative(card, i); else { pauseNative(card); setState(i, 'Paused'); } return; }
    loadEmbed(card, i);
  };
  window.socReelMute = function (i) {
    feedMuted = !feedMuted;
    document.querySelectorAll('.soc-reel video').forEach(function (v) { v.muted = feedMuted; });
    notify(feedMuted ? 'Muted' : 'Sound on 🔊');
  };
  var feedObs = null;
  function watchFeed(wrap) {
    if (feedObs) feedObs.disconnect();
    if (!('IntersectionObserver' in window)) return;
    feedObs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var i = Number(e.target.dataset.i);
        if (e.intersectionRatio >= 0.6) { playNative(e.target, i); loadEmbed(e.target, i); }
        else pauseNative(e.target);
      });
    }, { root: wrap, threshold: [0.6] });
    wrap.querySelectorAll('.soc-reel').forEach(function (c) { feedObs.observe(c); });
  }
  window.socReelToComposer = function (i) {
    var r = feedItems()[i]; if (!r) return;
    var out = el('socialOutput'); if (out) { out.value = r.label || ''; out._lastResult = out.value; }
    switchSocTab('compose'); if (typeof renderPreview === 'function') renderPreview();
    notify('Caption loaded — make it yours, then Queue');
  };
  window.socReelQueue = function (i) {
    var r = feedItems()[i]; if (!r) return;
    var text = (r.label || '').trim(); if (!text) { notify('This reel has no caption to queue'); return; }
    var plat = (r.platform === 'facebook') ? 'facebook' : 'instagram';
    var q; try { q = JSON.parse(localStorage.getItem('shaddai_post_queue') || '[]'); } catch (e) { q = []; }
    q.push({ id: Date.now() + Math.floor(Math.random() * 1000), text: text, content: text, platform: plat, format: 'Instagram caption', date: new Date().toISOString().slice(0, 10), time: '', status: 'draft', hash: '', added: new Date().toLocaleTimeString() });
    localStorage.setItem('shaddai_post_queue', JSON.stringify(q));
    if (typeof renderPostQueue === 'function') renderPostQueue();
    notify('Draft queued — approve it in the Queue tab');
  };

  /* ── engagement inbox ── */
  var QUICK = ['Appreciate you! 🙏', 'Great question — here you go:', 'Thanks for watching! More coming 🔥'];
  window.socRenderEngagement = function () {
    var wrap = el('socEngageList'); if (!wrap) return;
    var d = socExportData();
    var items = (d && d.engagement) || [];
    var dr = drafts();
    if (!items.length) {
      wrap.innerHTML = '<div class="soc-empty">All caught up 🎉 No comments or mentions waiting. New ones land here after the next export.</div>';
      return;
    }
    wrap.innerHTML = items.map(function (e, i) {
      var key = e.platform + ':' + e.from + ':' + (e.date || '');
      return '<div class="soc-ecard">' +
        '<div class="soc-ehead"><b>@' + esc(e.from) + '</b><span class="soc-eplat">' + esc(e.platform) + ' · ' + esc(e.kind || 'comment') + (e.date ? ' · ' + esc(e.date) : '') + '</span></div>' +
        '<div class="soc-etext">' + esc(e.text || '') + '</div>' +
        '<div class="soc-equick">' + QUICK.map(function (q, qi) { return '<button class="soc-qchip" onclick="socDraftQuick(' + i + ',' + qi + ')">' + esc(q) + '</button>'; }).join('') + '</div>' +
        '<textarea class="input soc-edraft" id="soc-draft-' + i + '" rows="2" placeholder="Draft a reply… (drafts only — sending needs your approval)">' + esc(dr[key] || '') + '</textarea>' +
        '<div class="soc-eacts"><button class="btn btn-accent soc-qbtn" onclick="socDraftSave(' + i + ')">Save draft</button>' +
        (e.post_url ? '<a class="btn btn-ghost soc-qbtn" href="' + esc(e.post_url) + '" target="_blank" rel="noopener">Open post</a>' : '') +
        '<span class="soc-enote">Hide/spam actions run through the connector with your tap.</span></div></div>';
    }).join('');
  };
  function engageKey(i) { var d = socExportData(); var e = d && d.engagement && d.engagement[i]; return e ? e.platform + ':' + e.from + ':' + (e.date || '') : null; }
  window.socDraftQuick = function (i, qi) { var t = el('soc-draft-' + i); if (t) { t.value = QUICK[qi]; t.focus(); } };
  window.socDraftSave = function (i) {
    var key = engageKey(i); var t = el('soc-draft-' + i); if (!key || !t) return;
    var dr = drafts(); dr[key] = t.value; saveDrafts(dr);
    notify('Draft saved — nothing sent');
  };

  window.socRenderAll = function () { socRenderAudit(); socRenderReels(); socRenderEngagement(); if (typeof socCheckConnections === 'function') socCheckConnections(); };
  function init() {
    socRenderAll();
    var _orig = window.switchSocTab;
    if (typeof _orig === 'function' && !_orig._socConnWrapped) {
      window.switchSocTab = function (tab) {
        _orig(tab);
        if (tab === 'reels') socRenderReels();
        if (tab === 'engagement') socRenderEngagement();
        if (tab === 'connect') socRenderAudit();
      };
      window.switchSocTab._socConnWrapped = true;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
