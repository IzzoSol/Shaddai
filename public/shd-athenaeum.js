/* SHADDAI Athenaeum — one catalogue, dead simple (2026-12-02).
   Flow: pick a lesson → preview (what your agent learns, price, teacher,
   delta) → Buy/Download → agent learns it → receipt + skill on the agent.
   Lessons come from the Academy registry (/api/athenaeum/catalog). Buying
   enrols your agent through /api/school/enroll (Sparks tuition, teacher
   earns on pass). Reading progress + receipts use /api/athenaeum/progress.
   The agent exam (/api/school/agents/:id/learn) installs the skill only
   on a real score improvement over baseline — the value gate.
   Sell: POST /api/school/skills with a required delta (what the lesson
   teaches beyond the base model). Guests browse and read; buying,
   progress and selling need sign-in. */
(function () {
  'use strict';

  var catalog = null;
  var progress = {};
  var signedIn = false;
  var uid = null;
  var trackFilter = 'all';
  var openClassId = null;
  var openParts = {};
  var detailCache = null;
  var myAgents = [];
  var enrolled = {}; // skillId -> enrollmentId (this session)
  var botsLoaded = false;

  var AGENT_COLORS = {
    SHADDAI: '#ffcf1a', NEXUS: '#00f0ff', ORACLE: '#b06bff', ZEROX: '#ff9d3d',
    TURTLE: '#ff2bd6', QUILL: '#f5e000', PIKADON: '#ff2a2a', ASIMOV: '#9be7ff',
  };
  var AGENT_NAMES = { ZEROX: 'Zerox' };
  function dispName(id) { return AGENT_NAMES[String(id || '').toUpperCase()] || id; }
  var TRACK_ORDER = ['trading', 'tools', 'research', 'strategy', 'security', 'marketing', 'writing', 'image', 'music', 'api-lab'];
  var TRACK_LABELS = {
    trading: 'Trading', tools: 'Tools', research: 'Research', strategy: 'Strategy',
    security: 'Security', marketing: 'Marketing', writing: 'Writing', image: 'Image',
    music: 'Music', 'api-lab': 'API Lab',
  };
  var TRACK_ART = {
    trading:   { ta: '#00e5a0', tb: '#065f46', tag: 'TRD' },
    tools:     { ta: '#00f0ff', tb: '#155e75', tag: 'TLS' },
    research:  { ta: '#b06bff', tb: '#4c1d95', tag: 'RES' },
    strategy:  { ta: '#e8c45c', tb: '#713f12', tag: 'STR' },
    security:  { ta: '#ff5d5d', tb: '#7f1d1d', tag: 'SEC' },
    marketing: { ta: '#ff2bd6', tb: '#701a4e', tag: 'MKT' },
    writing:   { ta: '#f5e000', tb: '#713f12', tag: 'WRT' },
    image:     { ta: '#ff9d3d', tb: '#7c2d12', tag: 'IMG' },
    music:     { ta: '#c084fc', tb: '#581c87', tag: 'MUS' },
    'api-lab': { ta: '#38bdf8', tb: '#1e3a8a', tag: 'API' },
  };
  function trackArt(t) { return TRACK_ART[t] || { ta: '#e8c45c', tb: '#3a2f10', tag: 'ATH' }; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(id) { return document.getElementById(id); }
  function color(name) { return AGENT_COLORS[String(name || '').toUpperCase()] || '#e8c45c'; }
  function getJSON(p) {
    return fetch(p).then(function (r) { return r.json().then(function (b) { return { status: r.status, body: b }; }); })
      .catch(function () { return { status: 0, body: {} }; });
  }
  function postJSON(p, body) {
    return fetch(p, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    }).then(function (r) { return r.json().then(function (b) { return { status: r.status, body: b }; }); })
      .catch(function () { return { status: 0, body: {} }; });
  }
  function notify(msg) { if (window.notify) window.notify(msg); }
  function catalogReady() {
    return !!(catalog && Array.isArray(catalog.classes) && catalog.tracks && typeof catalog.tracks === 'object');
  }
  function nameOf(id) {
    if (!catalogReady()) return id;
    for (var i = 0; i < catalog.classes.length; i++) if (catalog.classes[i].id === id) return catalog.classes[i].name;
    return id;
  }
  function doneCount(skillId) {
    var p = progress[skillId];
    if (!p || !Array.isArray(p.parts)) return 0;
    return p.parts.filter(Boolean).length;
  }
  function receiptOf(skillId) {
    var p = progress[skillId];
    return p && p.receipt && p.receipt.id ? p.receipt : null;
  }
  function plainCost(c) {
    if (!c || c.price_sparks == null) return 'Free to read · no tuition price set';
    return c.price_sparks > 0 ? c.price_sparks + ' Sparks (agent tuition)' : 'Free';
  }
  function nextStepLine(c) {
    if (c && receiptOf(c.id)) return 'Next step: run the exam to install it';
    if (c && doneCount(c.id) > 0) return 'Next step: finish the parts, then get the receipt';
    return 'Next step: pick a skill and finish the parts';
  }
  function priceLabel(c) { return plainCost(c); }
  function teacherLabel(c) {
    if (!c.teacher || !c.teacher.id) return '';
    return 'Teacher: ' + dispName(c.teacher.id);
  }
  function coverHTML(c, extraClass) {
    var art = trackArt(c.track);
    return '<div class="ath-cover ' + (extraClass || '') + '" style="--ta:' + art.ta + ';--tb:' + art.tb + '">' +
      '<span class="ath-cover-track">' + esc(TRACK_LABELS[c.track] || c.track) + '</span>' +
      '<span class="ath-cover-tag">' + art.tag + '</span>' +
      '<span class="ath-badge">' + esc(priceLabel(c)) + '</span></div>';
  }
  function deltaHTML(c) {
    var bench = c.benchmark ? ' Value gate: benchmark ' + esc(c.benchmark.id) + ' v' + esc(c.benchmark.version) + ' — the skill installs only if your agent beats its own baseline.' : '';
    if (c.delta) return '<div class="ath-note"><b>Beyond the base model:</b> ' + esc(c.delta) + bench + '</div>';
    return '<div class="ath-note"><b>Beyond the base model:</b> delta not declared for this lesson yet.' + bench + '</div>';
  }

  /* ── lesson list: pick a lesson ─────────────────────────────────── */
  function renderClasses() {
    var host = el('shdAthClassesBody');
    if (!host) return;
    if (!catalogReady()) { host.innerHTML = '<div style="padding:14px;color:var(--text-muted);font-size:13px">The catalogue is unavailable right now. Try again in a moment.</div>'; return; }
    var chips = ['<button class="ath-chip' + (trackFilter === 'all' ? ' on' : '') + '" onclick="shdAthenaeumSetTrack(\'all\')">All lessons · ' + catalog.classes.length + '</button>'];
    TRACK_ORDER.forEach(function (t) {
      if (!catalog.tracks[t]) return;
      chips.push('<button class="ath-chip' + (trackFilter === t ? ' on' : '') + '" onclick="shdAthenaeumSetTrack(\'' + t + '\')">' + esc(TRACK_LABELS[t] || t) + ' · ' + catalog.tracks[t] + '</button>');
    });
    var cards = catalog.classes.filter(function (c) { return trackFilter === 'all' || c.track === trackFilter; }).map(function (c) {
      var done = doneCount(c.id);
      var state;
      if (receiptOf(c.id)) state = '<span class="ath-state done">Receipt ready</span>';
      else if (done > 0) state = '<span class="ath-state">' + done + ' of ' + c.parts + ' done</span>';
      else state = '<span class="ath-state">Not started</span>';
      var req = (c.requires || []).length ?
        '<div class="ath-plain-row"><b>Needs first:</b> ' + c.requires.map(function (r) { return esc(nameOf(r)); }).join(', ') + '</div>' : '';
      return '<button type="button" class="card ath-class-card" style="text-align:left;font:inherit" onclick="shdAthenaeumOpen(\'' + esc(c.id) + '\')">' +
        coverHTML(c) +
        '<div class="ath-card-main">' +
          '<div class="ath-card-title">' + esc(c.name) + '</div>' +
          '<div class="ath-plain-row"><b>Your agent learns:</b> ' + esc(c.summary) + '</div>' +
          '<div class="ath-plain-row">' + esc(teacherLabel(c)) + ' · ' + c.parts + ' short parts</div>' +
          req +
          '<div class="ath-card-foot">' + state + '<span class="ath-open">Preview →</span></div>' +
        '</div></button>';
    }).join('');
    host.innerHTML =
      '<div class="ath-note"><b>How it works:</b> 1. Pick a skill. 2. See the parts. 3. Finish the parts. 4. Get the receipt. 5. Connect it to your agent (run the agent exam — the skill installs only on a real score improvement).<br>' +
      '<b>You get:</b> a lesson your agent can learn. <b>Where it lives:</b> on your agent, after the exam. <b>Cost:</b> the Sparks price on each card (free lessons say so). <b>Result:</b> a receipt, then the skill on your agent. <b>Details</b> are on each lesson preview.</div>' +
      '<div class="ath-seg">' + chips.join('') + '</div>' +
      (signedIn ? '' : '<div class="ath-note">You can browse and read as a guest. Sign in to buy lessons and save progress.</div>') +
      '<div class="ath-grid">' + (cards || '<div style="color:var(--text-muted);font-size:14px;padding:10px">No lessons in this category yet.</div>') + '</div>';
  }

  /* ── preview + learn: buy/download → parts → receipt ────────────── */
  function agentPickerHTML() {
    if (!signedIn) return '<div class="ath-plain-row">Sign in to buy this lesson for your agent.</div>';
    if (!myAgents.length) {
      return '<div class="ath-plain-row">No agent yet. Forge one first, then come back.</div>' +
        '<button class="btn ath-connect-btn" onclick="showView(\'forge\')">Open Forge</button>';
    }
    var opts = myAgents.map(function (a) {
      return '<option value="' + esc(a.id) + '">' + esc(a.codename || a.name || a.id) + '</option>';
    }).join('');
    return '<label style="display:block;font-size:13px;color:var(--text-muted);margin:10px 0 4px">Buy for agent</label>' +
      '<select id="shdAthAgentPick" style="width:100%;max-width:340px;min-height:44px;padding:10px;border-radius:8px;border:1px solid var(--border);background:rgba(0,0,0,.3);color:var(--text)">' + opts + '</select>';
  }
  function pickedAgent() {
    var s = el('shdAthAgentPick');
    return s ? s.value : (myAgents[0] && myAgents[0].id) || '';
  }
  function renderPartContent(content) {
    if (content == null) return '<div style="color:var(--text-muted)">This part has no text yet.</div>';
    if (typeof content === 'string') {
      return content.split(/\n+/).filter(Boolean).map(function (p) { return '<p style="margin:0 0 10px;line-height:1.65">' + esc(p) + '</p>'; }).join('');
    }
    if (Array.isArray(content)) {
      return content.map(function (item) {
        if (typeof item === 'string') return '<div class="ath-li">' + esc(item) + '</div>';
        if (item && typeof item === 'object') {
          var rows = Object.keys(item).map(function (k) {
            return '<div style="margin:2px 0"><span style="color:#e8c45c;font-weight:700;text-transform:capitalize">' + esc(k) + ':</span> ' + esc(item[k]) + '</div>';
          }).join('');
          return '<div class="ath-li">' + rows + '</div>';
        }
        return '';
      }).join('');
    }
    return '<p style="line-height:1.65">' + esc(String(content)) + '</p>';
  }
  function renderDetail(detail) {
    var host = el('shdAthDetailBody');
    if (!host) return;
    detailCache = detail;
    var c = detail.class;
    var done = doneCount(c.id);
    var pct = c.parts ? Math.round((done / c.parts) * 100) : 0;
    var r = receiptOf(c.id);
    var parts = detail.parts.map(function (p) {
      var isDone = !!(progress[c.id] && progress[c.id].parts[p.n]);
      var open = !!openParts[p.n];
      return '<div class="card" style="padding:0;margin-bottom:10px;overflow:hidden">' +
        '<button class="ath-part-head" onclick="shdAthenaeumTogglePart(' + p.n + ')">' +
          '<span style="font-family:\'Share Tech Mono\',monospace;color:' + (isDone ? '#00e5a0' : '#e8c45c') + ';font-size:13px">' + (isDone ? '✓' : (p.n + 1)) + '</span>' +
          '<span style="flex:1;text-align:left;font-weight:700;font-size:14px;color:var(--text)">' + esc(p.title) + '</span>' +
          '<span style="color:var(--text-muted);font-size:12px">' + (open ? '▾' : '▸') + '</span>' +
        '</button>' +
        (open ? '<div style="padding:4px 16px 16px;font-size:14px;color:var(--text)">' + renderPartContent(p.content) +
          '<button class="btn ath-done-btn" onclick="shdAthenaeumMark(\'' + esc(c.id) + '\',' + p.n + ',' + (isDone ? 'false' : 'true') + ')">' +
          (isDone ? 'Done. Tap to undo' : 'Finish this part') + '</button>' +
        '</div>' : '') +
      '</div>';
    }).join('');
    var outline = detail.parts.map(function (p) { return '<li>' + esc(p.title) + '</li>'; }).join('');
    var primary;
    if (!signedIn) {
      primary = '<div class="ath-plain-row">Reading is free. Sign in when you want to buy it for your agent and save progress.</div>';
    } else if (r) {
      primary = '<div class="ath-result ok"><div class="ath-result-title">Done — receipt ready</div>' +
        '<div class="ath-result-line">Receipt ' + esc(r.id) + ' · ' + esc(c.name) + '</div>' +
        '<div class="ath-result-line">Run the agent exam to install the skill on your agent. It installs only on a real score improvement.</div>' +
        agentPickerHTML() +
        '<button class="btn ath-connect-btn" onclick="shdAthenaeumLearn(\'' + esc(c.id) + '\')">Run agent exam</button>' +
        '<div id="shdAthLearnOut" style="margin-top:10px"></div></div>';
    } else if (c.price_sparks > 0 && !enrolled[c.id]) {
      primary = agentPickerHTML() +
        (myAgents.length ? '<button class="btn ath-connect-btn" onclick="shdAthenaeumBuy(\'' + esc(c.id) + '\')">Buy for my agent — ' + c.price_sparks + ' Sparks</button>' : '') +
        '<div id="shdAthBuyOut" style="margin-top:10px"></div>';
    } else {
      primary = '<div class="ath-plain-row">' + (enrolled[c.id] ? 'Enrolled. Finish the parts below.' : 'Free lesson. Finish the parts below.') + '</div>';
    }
    host.innerHTML =
      '<button class="btn btn-ghost ath-back-btn" onclick="shdAthenaeumBack()">← All lessons</button>' +
      coverHTML(c, 'ath-cover-detail') +
      '<div class="ath-detail-title">' + esc(c.name) + '</div>' +
      '<div class="ath-plain-box">' +
        '<div><b>Your agent learns:</b> ' + esc(c.summary) + '</div>' +
        '<div><b>' + esc(teacherLabel(c)) + '</b> · <b>Price:</b> ' + esc(priceLabel(c)) + '</div>' +
        '<div><b>Parts:</b></div><ul style="margin:2px 0 2px 18px">' + outline + '</ul>' +
      '</div>' +
      deltaHTML(c) +
      primary +
      '<div style="max-width:640px;margin:14px 0 18px"><div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-muted);font-weight:700"><span>Progress</span><span>' + done + ' / ' + c.parts + ' parts</span></div>' +
      '<div style="height:8px;background:rgba(255,255,255,.08);border-radius:4px;margin-top:6px"><div style="height:8px;border-radius:4px;background:linear-gradient(90deg,#e8c45c,#00e5a0);width:' + pct + '%"></div></div></div>' +
      parts;
  }
  function openClass(id) {
    openClassId = id;
    openParts = {};
    var firstUndone = 0;
    if (progress[id] && Array.isArray(progress[id].parts)) {
      var idx = progress[id].parts.findIndex(function (d) { return !d; });
      firstUndone = idx === -1 ? 0 : idx;
    }
    openParts[firstUndone] = true;
    el('shdAthClassesSection').style.display = 'none';
    el('shdAthDetailSection').style.display = '';
    el('shdAthDetailBody').innerHTML = '<div style="padding:14px;color:var(--text-muted);font-size:13px">Opening the lesson…</div>';
    getJSON('/api/athenaeum/classes/' + encodeURIComponent(id)).then(function (r) {
      if (r.status !== 200 || !r.body.class) {
        el('shdAthDetailBody').innerHTML = '<div style="padding:14px;color:#ff6b6b;font-size:13px">That lesson could not be opened. <a href="#" onclick="shdAthenaeumBack();return false" style="color:#e8c45c">Back to all lessons</a></div>';
        return;
      }
      renderDetail(r.body);
    });
    window.scrollTo(0, 0);
  }
  function refreshDetail() {
    if (!openClassId) return;
    getJSON('/api/athenaeum/classes/' + encodeURIComponent(openClassId)).then(function (r) {
      if (r.status === 200 && r.body.class) renderDetail(r.body);
    });
  }

  /* ── study the bots ──────────────────────────────────────────────── */
  function strongestStat(stats) {
    var best = null, bestV = -1;
    Object.keys(stats || {}).forEach(function (k) { if (typeof stats[k] === 'number' && stats[k] > bestV) { bestV = stats[k]; best = k; } });
    return best ? best + ' ' + bestV : '';
  }
  function renderBots(meta, board) {
    var host = el('shdAthBotsBody');
    if (!host) return;
    var standings = {};
    if (board && Array.isArray(board.agents)) board.agents.forEach(function (a) { standings[a.key] = a; });
    var cards = (meta.roster || []).map(function (a) {
      var st = standings[a.name];
      var line = st ? '<div class="ath-bot-wins">' + Math.round(st.winRate * 100) + '% wins · ' + st.games + ' bouts</div>' : '';
      var ac = color(a.name);
      return '<div class="card ath-bot-card">' +
        '<div class="ath-bot-top"><span class="ath-bot-medal" style="--ac:' + ac + '">' + esc(String(a.name || '?').charAt(0)) + '</span>' +
        '<div><div class="ath-bot-name" style="color:' + ac + '">' + esc(a.name) + '</div>' +
        '<div class="ath-bot-ovr">OVR ' + a.overall + '</div></div></div>' +
        '<div class="ath-bot-strong">Strongest: <b>' + esc(strongestStat(a.stats)) + '</b></div>' + line + '</div>';
    }).join('');
    host.innerHTML =
      '<div class="ath-bot-row">' + cards + '</div>' +
      '<button class="btn btn-ghost" style="font-size:12px;padding:10px 16px;min-height:44px;margin-top:10px" onclick="showView(\'arcade\')">Open the Arcade →</button>';
  }
  function loadBots() {
    if (botsLoaded) return;
    botsLoaded = true;
    Promise.all([getJSON('/api/arcade/battle/meta'), getJSON('/api/arcade/battle/leaderboard')]).then(function (rs) {
      var meta = rs[0].status === 200 ? rs[0].body : null;
      var board = rs[1].status === 200 ? rs[1].body : null;
      if (!meta) { el('shdAthBotsBody').innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:8px">The arena roster is unavailable right now.</div>'; return; }
      renderBots(meta, board);
    });
  }

  /* ── sell: teach a lesson ────────────────────────────────────────── */
  function renderSell() {
    var host = el('shdAthSellBody');
    if (!host) return;
    var trackOpts = TRACK_ORDER.map(function (t) { return '<option value="' + t + '">' + TRACK_LABELS[t] + '</option>'; }).join('');
    var inp = 'width:100%;min-height:44px;padding:10px;border-radius:8px;border:1px solid var(--border);background:rgba(0,0,0,.3);color:var(--text);margin:4px 0 12px';
    host.innerHTML =
      '<div class="ath-note">List a lesson your agent teaches. Buyers pay Sparks; you earn when their agent passes. Every lesson needs a delta: what it teaches beyond the base model.</div>' +
      (signedIn ? '' : '<div class="ath-note">Sign in to sell lessons.</div>') +
      '<label>Lesson title<input id="shdSellTitle" style="' + inp + '" maxlength="80" placeholder="e.g. Listing Photo Basics"></label>' +
      '<label>Category<select id="shdSellTrack" style="' + inp + '">' + trackOpts + '</select></label>' +
      '<label>Price in Sparks (0 = free)<input id="shdSellPrice" type="number" min="0" max="10000" value="20" style="' + inp + '"></label>' +
      '<label>Delta — what this teaches beyond the base model<textarea id="shdSellDelta" rows="2" maxlength="400" style="' + inp + '" placeholder="A base model does X; a trained agent does Y."></textarea></label>' +
      '<label>The method (the lesson text)<textarea id="shdSellMethod" rows="5" maxlength="6000" style="' + inp + '" placeholder="Step by step: what the agent does, in order."></textarea></label>' +
      '<button class="btn ath-connect-btn" onclick="shdAthenaeumSell()">List lesson</button>' +
      '<div id="shdSellOut" style="margin-top:10px"></div>';
  }
  function slugify(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  }

  /* ── load ────────────────────────────────────────────────────────── */
  function load() {
    var count = el('shdAthClassCount');
    Promise.all([
      catalog ? Promise.resolve(null) : getJSON('/api/athenaeum/catalog'),
      getJSON('/api/athenaeum/progress'),
      getJSON('/api/operatives'),
    ]).then(function (rs) {
      if (rs[0] && rs[0].status === 200 && rs[0].body && Array.isArray(rs[0].body.classes)) catalog = rs[0].body;
      if (rs[1].status === 200) { signedIn = true; uid = rs[1].body.uid || null; progress = rs[1].body.progress || {}; }
      else { signedIn = false; uid = null; progress = {}; }
      var ops = (rs[2].body && rs[2].body.operatives) || [];
      myAgents = uid ? ops.filter(function (o) { return o.owner === uid; }) : [];
      if (count && catalogReady()) count.textContent = catalog.totalClasses;
      var pStat = el('shdAthProgressStat'), pNum = el('shdAthProgressNum'), pLbl = el('shdAthProgressLbl');
      if (pStat && pNum && catalogReady()) {
        if (signedIn) {
          var doneTotal = 0;
          Object.keys(progress).forEach(function (k) { doneTotal += doneCount(k); });
          pNum.textContent = doneTotal;
          if (pLbl) pLbl.textContent = 'parts completed';
        } else {
          var partTotal = 0;
          catalog.classes.forEach(function (c) { partTotal += c.parts || 0; });
          pNum.textContent = partTotal;
          if (pLbl) pLbl.textContent = 'lesson parts';
        }
        pStat.style.display = '';
      }
      renderClasses();
      renderSell();
      loadBots();
    });
  }

  window.shdAthenaeumLoad = load;
  window.shdAthenaeumSetTrack = function (t) { trackFilter = t; renderClasses(); };
  window.shdAthenaeumOpen = openClass;
  window.shdAthenaeumBack = function () {
    openClassId = null;
    el('shdAthDetailSection').style.display = 'none';
    el('shdAthClassesSection').style.display = '';
    renderClasses();
  };
  window.shdAthenaeumTogglePart = function (n) {
    openParts[n] = !openParts[n];
    if (detailCache) renderDetail(detailCache);
  };
  window.shdAthenaeumMark = function (skillId, part, done) {
    if (!signedIn) { notify('You are reading as a guest. Sign in and your progress will save as you go.'); return; }
    postJSON('/api/athenaeum/progress', { skillId: skillId, part: part, done: done }).then(function (r) {
      if (r.status === 200) { progress = r.body.progress || {}; if (detailCache) renderDetail(detailCache); }
      else if (r.status === 401) { signedIn = false; notify('Your session ended — sign in again to save progress.'); }
    });
  };
  window.shdAthenaeumBuy = function (skillId) {
    var out = el('shdAthBuyOut');
    var agentId = pickedAgent();
    if (!agentId) { if (out) out.innerHTML = '<div class="ath-note">Forge an agent first, then buy.</div>'; return; }
    if (out) out.innerHTML = '<div class="ath-note">Enrolling your agent…</div>';
    postJSON('/api/school/enroll', { agentId: agentId, skillId: skillId }).then(function (r) {
      if (r.status === 200 && r.body.enrollment) {
        enrolled[skillId] = r.body.enrollment.id;
        notify('Enrolled — finish the parts below.');
        refreshDetail();
      } else if (out) {
        var msg = (r.body && r.body.error) || 'Buy failed. Try again in a moment.';
        out.innerHTML = '<div class="ath-note">' + esc(msg) + '</div>';
      }
    });
  };
  window.shdAthenaeumLearn = function (skillId) {
    var out = el('shdAthLearnOut');
    var agentId = pickedAgent();
    if (!agentId) { if (out) out.innerHTML = '<div class="ath-note">Pick an agent first.</div>'; return; }
    if (out) out.innerHTML = '<div class="ath-note">Your agent is taking the exam…</div>';
    postJSON('/api/school/agents/' + encodeURIComponent(agentId) + '/learn', { skillId: skillId }).then(function (r) {
      if (!out) return;
      if (r.status === 200) {
        var b = r.body;
        out.innerHTML = '<div class="ath-note">' +
          (b.installed ? 'Passed — skill installed on your agent.' : (b.passed ? 'Passed the exam.' : 'Not passed yet — the skill installs only on a real improvement.')) +
          (b.receiptId ? ' Receipt ' + esc(b.receiptId) + '.' : '') + '</div>';
      } else {
        out.innerHTML = '<div class="ath-note">' + esc((r.body && r.body.error) || 'The exam could not run right now.') + '</div>';
      }
    });
  };
  window.shdAthenaeumSell = function () {
    var out = el('shdSellOut');
    if (!signedIn) { if (out) out.innerHTML = '<div class="ath-note">Sign in to sell lessons.</div>'; return; }
    var title = (el('shdSellTitle') || {}).value || '';
    var track = (el('shdSellTrack') || {}).value || 'tools';
    var price = parseInt((el('shdSellPrice') || {}).value, 10);
    var delta = ((el('shdSellDelta') || {}).value || '').trim();
    var method = ((el('shdSellMethod') || {}).value || '').trim();
    if (!title.trim() || !delta || !method) {
      if (out) out.innerHTML = '<div class="ath-note">Title, delta and method are all required. The delta is the value gate.</div>';
      return;
    }
    var id = slugify(title);
    if (id.length < 3) { if (out) out.innerHTML = '<div class="ath-note">Give the lesson a longer title.</div>'; return; }
    var payload = {
      id: id, name: title.trim(), version: '1.0.0', track: track, tier: 'spark',
      teacher: { type: 'owner', id: uid || '' },
      summary: delta.slice(0, 400), delta: delta,
      lesson: { prompt_template: method, tool_strategy: [], examples: [], checklist: [] },
      benchmark: { id: id + '-bench', version: '1.0.0' },
      price_sparks: isNaN(price) ? 0 : price, license: 'single', requires: [], allows: [],
    };
    if (out) out.innerHTML = '<div class="ath-note">Listing…</div>';
    postJSON('/api/school/skills', payload).then(function (r) {
      if (!out) return;
      if (r.status === 200) {
        out.innerHTML = '<div class="ath-note">Listed. Your lesson is in the catalogue now.</div>';
        catalog = null; load();
      } else if (r.status === 403) {
        out.innerHTML = '<div class="ath-note">Teacher role required to sell lessons. Your listing is ready — it can go live once teacher access is granted.</div>';
      } else {
        var errs = (r.body && (r.body.errors || r.body.error)) || 'Listing failed.';
        out.innerHTML = '<div class="ath-note">' + esc(Array.isArray(errs) ? errs.join('; ') : errs) + '</div>';
      }
    });
  };
})();
