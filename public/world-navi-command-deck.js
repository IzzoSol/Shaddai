/* world-navi-command-deck.js — Navi command deck HUD (2026-11-30).
   A phone-first panel grid over the existing Navi: Map/Radar, Inventory,
   Chat, Marketplace, PayBox, Radio, Bots, Academy.
   Every panel reads a real source or says plainly that it is not connected.
   PayBox approval stays in PayBox. The PayBox panel also starts PAPER
   trade proposals through the same Agent Markets path as the dashboard
   (mandate/Gate check → PayBox approval → paper fill → hash-chained
   receipt in the shared Agent Markets state): PAPER only, no keys, no
   custody, unknown quote = refused with receipt. Marketplace prices come
   only from Marketplace records returned by /api/bazaar/list. */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function plain(v, fallback) { var s = String(v == null ? '' : v).trim(); return s || fallback; }
  function itemName(id) { return String(id || '').replace(/[-_]/g, ' '); }

  function summarizeMap(deps) {
    deps = deps || {};
    var navi = deps.Navi || null;
    var state = deps.NaviState || {};
    var pins = [];
    try { pins = navi && navi.pins ? navi.pins() : []; } catch (e) { pins = []; }
    var player = deps.playerPos || null;
    var view = navi && navi.mapView ? navi.mapView() : 'radar';
    var wp = state.waypoint || null;
    var lines = [];
    lines.push(view === 'map' ? 'Showing the realm map.' : 'Showing radar around you.');
    lines.push(player ? 'Your position is connected.' : 'Your position is not connected yet.');
    lines.push(wp ? 'Waypoint: ' + plain(wp.label, 'marked place') + '.' : 'No waypoint set.');
    lines.push(pins.length ? pins.length + ' known place' + (pins.length === 1 ? '' : 's') + ' on this screen.' : 'No known places on this screen yet.');
    return { id: 'map', title: 'Map / Radar', status: player ? 'Connected' : 'Position not connected', view: view, pins: pins, player: player, waypoint: wp, lines: lines, source: 'Navi map and radar' };
  }

  function summarizeInventory(deps) {
    deps = deps || {};
    var inv = deps.ShdInv || null;
    if (!inv || typeof inv.all !== 'function') {
      return { id: 'inventory', title: 'Inventory', status: 'Not connected', lines: ['Your bag is not connected in this view.'], items: [], source: 'Bag' };
    }
    var all = {};
    try { all = inv.all() || {}; } catch (e) { all = {}; }
    var items = Object.keys(all).filter(function (k) { return num(all[k]) > 0; }).map(function (k) {
      return { id: k, name: itemName(k), count: num(all[k]) };
    }).sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
    var units = items.reduce(function (s, x) { return s + x.count; }, 0);
    var lines = [items.length ? items.length + ' kind' + (items.length === 1 ? '' : 's') + ', ' + units + ' item' + (units === 1 ? '' : 's') + ' in your bag.' : 'Your bag is empty.'];
    try {
      var last = typeof inv.lastReceipt === 'function' ? inv.lastReceipt() : null;
      if (last && last.type) lines.push('Last bag receipt: ' + itemName(last.type) + '.');
    } catch (e) {}
    return { id: 'inventory', title: 'Inventory', status: 'Connected', lines: lines, items: items.slice(0, 6), totalKinds: items.length, totalUnits: units, source: 'Your bag' };
  }

  function summarizeChat(deps) {
    deps = deps || {};
    var state = deps.NaviState || {};
    var chat = state.chat || {};
    var log = Array.isArray(chat.log) ? chat.log : [];
    var name = '';
    try { name = deps.Navi && deps.Navi.chatName ? deps.Navi.chatName() : ''; } catch (e) { name = ''; }
    var lines = [];
    lines.push('Channel: ' + plain(chat.channel, 'Nearby') + '.');
    lines.push(name ? 'You are signed in as ' + name + '.' : 'Chat name not set yet. Open Chat to set your name.');
    if (!log.length) lines.push('No messages in this channel yet.');
    return {
      id: 'chat', title: 'Chat', status: name ? 'Connected' : 'Name not set', lines: lines,
      messages: log.slice(-4).map(function (m) { return { who: plain(m.who, 'Someone'), text: plain(m.text, ''), channel: plain(m.channel, chat.channel || 'Nearby') }; }),
      canSend: !!name, source: 'Navi chat'
    };
  }

  function summarizeBazaar(remote) {
    remote = remote || {};
    if (remote.state === 'loading') return { id: 'marketplace', title: 'Marketplace', status: 'Checking', lines: ['Checking the Marketplace now.'], listings: [], source: 'Marketplace' };
    if (remote.state !== 'ready' || !remote.data || remote.data.ok !== true) {
      return { id: 'marketplace', title: 'Marketplace', status: 'Not connected', lines: ['The Marketplace list is not connected right now.'], listings: [], source: 'Marketplace' };
    }
    var listings = Array.isArray(remote.data.listings) ? remote.data.listings : [];
    var lines = [listings.length ? listings.length + ' live listing' + (listings.length === 1 ? '' : 's') + ' in the Marketplace.' : 'No live Marketplace listings right now.'];
    return {
      id: 'marketplace', title: 'Marketplace', status: 'Connected', lines: lines,
      listings: listings.slice(0, 4).map(function (x) {
        return { name: plain(x.name, 'Untitled listing'), kind: plain(x.kind, 'item'), price: num(x.price), seller: plain(x.seller, 'seller not shown'), status: plain(x.status, 'live') };
      }),
      source: 'Marketplace list'
    };
  }

  // Paper trading summary from the shared Agent Markets state (the same
  // localStorage record the dashboard Wallet/Agent Markets read). Null when
  // the module is not loaded in this view — the panel says so plainly.
  function paperSummary(deps) {
    deps = deps || {};
    var AM = deps.AgentMarkets || null;
    if (!AM || typeof AM.state !== 'function' || typeof AM.proposeSwap !== 'function') return null;
    var s = null;
    try { s = AM.state(); } catch (e) { s = null; }
    if (!s) return null;
    var pending = (Array.isArray(s.proposals) ? s.proposals : []).filter(function (p) { return p.status === 'pending-paybox'; })
      .map(function (p) { return { id: p.id, agent: plain(p.agent, 'agent'), venue: plain(p.venue, ''), pair: plain(p.pair, ''), usd: num(p.usd), price: num(p.price), source: plain(p.source, 'live read') }; });
    var rcpts = (Array.isArray(s.receipts) ? s.receipts : []).slice(0, 3)
      .map(function (r) { return { id: r.id, kind: plain(r.kind, ''), detail: plain(r.detail, '') }; });
    return { cash: num(s.cash), pending: pending, receipts: rcpts, feedOk: !!(AM.feed && AM.feed.ok) };
  }

  // Live trading stays gated in this pass. These blockers render on the
  // surface; the Live control cannot execute while any of them stand.
  var LIVE_BLOCKERS = [
    'Venue eligibility not verified for your region',
    'Verified write path pending',
    'Mandate must be set and approved',
    'Live lock is off'
  ];
  function validPayBoxAddress(a) {
    a = String(a || '').trim();
    return /^0x[0-9a-fA-F]{40}$/.test(a) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
  }
  function shortAddress(a) { a = String(a || ''); return a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : a; }
  // Connect-your-PayBox state: a public address only. Keys never enter
  // Shaddai; approval stays in the user's PayBox; Shaddai holds no funds.
  function payboxConnection(deps) {
    deps = deps || {};
    var raw = deps.PayBoxConnection || null;
    if (!raw) {
      try { raw = JSON.parse(root.localStorage.getItem('shd.paybox.connection.v1') || 'null'); } catch (e) { raw = null; }
    }
    var address = raw && validPayBoxAddress(raw.address) ? String(raw.address).trim() : '';
    return { connected: !!address, address: address, addressShort: address ? shortAddress(address) : '' };
  }

  function summarizePayBox(remote, deps) {
    remote = remote || {};
    var paper = paperSummary(deps);
    var connection = payboxConnection(deps);
    // One clear status line — the paper engine, the feed, and mandates.
    // The remote approval-state read never contradicts a working paper path.
    var statusLine = paper
      ? 'PAPER connected · Feed ' + (paper.feedOk ? 'PROVEN' : 'UNKNOWN') + ' · Mandates enforced'
      : 'Paper trading is not connected in this view';
    var lines = [statusLine, 'Approval stays in PayBox.'];
    if (paper) lines.push('Paper cash: $' + paper.cash.toFixed(2) + '.');
    var perms = remote.state === 'ready' && remote.permissions && Array.isArray(remote.permissions.permissions) ? remote.permissions.permissions : [];
    var active = perms.filter(function (p) { return String(p.status || '').toLowerCase() === 'active'; }).length;
    var receipts = remote.state === 'ready' && remote.receipts && Array.isArray(remote.receipts.receipts) ? remote.receipts.receipts : [];
    return {
      id: 'paybox', title: 'PayBox', status: paper ? 'PAPER connected' : 'Not connected',
      statusLine: statusLine, lines: lines, activePermissions: active, receiptCount: receipts.length,
      paper: paper, connection: connection, liveBlockers: LIVE_BLOCKERS.slice(), source: 'PayBox'
    };
  }

  function summarizeRadio(remote, deps) {
    remote = remote || {}; deps = deps || {};
    var radio = deps._radio || null;
    var open = false;
    try { open = !!(radio && radio.isOpen && radio.isOpen()); } catch (e) { open = false; }
    if (remote.state === 'loading') return { id: 'radio', title: 'Radio', status: 'Checking', lines: ['Checking the radio rotation.'], tracks: [], source: 'Radio' };
    if (remote.state !== 'ready' || !remote.data || remote.data.ok !== true) {
      return { id: 'radio', title: 'Radio', status: radio ? 'Player ready' : 'Not connected', lines: [radio ? 'The radio player is ready. The track list is not connected right now.' : 'Radio is not connected in this view.'], tracks: [], playerOpen: open, source: 'Radio' };
    }
    var tracks = Array.isArray(remote.data.tracks) ? remote.data.tracks : [];
    var lines = [tracks.length ? tracks.length + ' track' + (tracks.length === 1 ? '' : 's') + ' in the radio rotation.' : 'No tracks in the radio rotation yet.'];
    lines.push(open ? 'Radio player is open.' : 'Radio player is closed.');
    return {
      id: 'radio', title: 'Radio', status: 'Connected', lines: lines, playerOpen: open,
      tracks: tracks.slice(0, 3).map(function (t) { return { title: plain(t.title, 'Untitled track'), artist: plain(t.artist, 'artist not shown') }; }),
      source: 'Radio rotation'
    };
  }

  function summarizeBots(deps) {
    deps = deps || {};
    var wb = deps.WorldBots || null;
    if (!wb || typeof wb.state !== 'function') return { id: 'bots', title: 'Bots', status: 'Not connected', lines: ['Bot status is not connected in this view.'], bots: [], source: 'Bots' };
    var st = {};
    try { st = wb.state() || {}; } catch (e) { st = {}; }
    var owned = Array.isArray(st.owned) ? st.owned : [];
    var roster = Array.isArray(wb.ROSTER) ? wb.ROSTER : [];
    var bots = owned.map(function (r) {
      var def = {};
      try { def = wb.def ? (wb.def(r.id) || {}) : {}; } catch (e) { def = {}; }
      return {
        id: r.id, name: plain(def.name, r.id), kind: plain(def.kind, 'bot'), bodyState: plain(r.bodyState, 'stowed'),
        follow: plain(r.follow, 'follow'), hp: r.hp == null ? null : num(r.hp), skills: Array.isArray(r.skills) ? r.skills.length : 0,
        storage: Array.isArray(r.storage) ? r.storage.length : 0, active: st.active === r.id
      };
    });
    var lines = [owned.length ? owned.length + ' bot' + (owned.length === 1 ? '' : 's') + ' owned.' : 'No bots owned yet.'];
    if (st.active) {
      var act = bots.filter(function (b) { return b.id === st.active; })[0];
      lines.push(act ? 'Active bot: ' + act.name + ' (' + act.bodyState + ').' : 'Active bot record is missing.');
    } else lines.push('No active bot selected.');
    if (roster.length) lines.push((roster.length - owned.length) + ' roster bot' + ((roster.length - owned.length) === 1 ? '' : 's') + ' not owned yet.');
    return { id: 'bots', title: 'Bots', status: 'Connected', lines: lines, bots: bots.slice(0, 5), source: 'Bot roster' };
  }

  function summarizeAcademy(deps) {
    deps = deps || {};
    var codeApi = deps.ShdAcademyCode || null;
    var link = deps.WorldLink || null;
    var lines = [];
    var code = '', left = null;
    try { code = codeApi && codeApi.current ? codeApi.current() : ''; } catch (e) { code = ''; }
    try { left = codeApi && codeApi.secondsLeft ? codeApi.secondsLeft() : null; } catch (e) { left = null; }
    if (code) lines.push('Sign-in code: ' + code + (left == null ? '.' : ' — refreshes in ' + Math.max(0, Math.round(left)) + ' seconds.'));
    else lines.push('Academy sign-in code is not connected in this view.');
    var prog = null;
    try { prog = link && link.progress ? link.progress() : null; } catch (e) { prog = null; }
    if (!prog) lines.push('Atheneum progress is not connected in this view.');
    else if (prog.state === 'ready') lines.push('Atheneum progress is connected. ' + ((prog.agents || []).length) + ' agent record' + (((prog.agents || []).length) === 1 ? '' : 's') + ' shown.');
    else if (prog.state === 'loading') lines.push('Atheneum progress is loading.');
    else lines.push('Atheneum progress is offline right now.');
    return { id: 'academy', title: 'Academy', status: code ? 'Code ready' : 'Not connected', lines: lines, code: code, secondsLeft: left, source: 'Atheneum' };
  }

  function buildState(deps, remote) {
    deps = deps || {}; remote = remote || {};
    return {
      map: summarizeMap(deps),
      inventory: summarizeInventory(deps),
      chat: summarizeChat(deps),
      marketplace: summarizeBazaar(remote.bazaar),
      paybox: summarizePayBox(remote.paybox, deps),
      radio: summarizeRadio(remote.radio, deps),
      bots: summarizeBots(deps),
      academy: summarizeAcademy(deps)
    };
  }

  var ICONS = {
    map: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
    inventory: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 8a3 3 0 0 1 6 0"/></svg>',
    chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8M8 12h5"/></svg>',
    marketplace: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9l1-4h14l1 4M5 9v11h14V9M9 20v-6h6v6"/></svg>',
    paybox: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="6" width="16" height="13" rx="2"/><path d="M4 10h16M8 15h4"/></svg>',
    radio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11a7 7 0 0 1 14 0M8 11a4 4 0 0 1 8 0"/><circle cx="12" cy="12" r="1.6"/><path d="M12 14v6"/></svg>',
    bots: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="8" width="14" height="10" rx="2"/><path d="M12 8V4M8 13h.01M16 13h.01M9 20v-2M15 20v-2"/></svg>',
    academy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9l9-5 9 5-9 5-9-5Z"/><path d="M7 11v5c3 2 7 2 10 0v-5"/></svg>'
  };

  function linesHtml(p) {
    return '<div class="nd-lines">' + (p.lines || []).map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div>';
  }
  function panelShell(p, body, foot) {
    return '<section class="nd-panel shd-window" data-panel="' + esc(p.id) + '">' +
      '<header><span class="nd-ic">' + (ICONS[p.id] || '') + '</span><h3>' + esc(p.title) + '</h3><span class="nd-status">' + esc(p.status) + '</span></header>' +
      body + (foot || '') + '<div class="nd-source">Source: ' + esc(p.source || 'live state') + '</div></section>';
  }
  function action(label, act) { return '<button type="button" class="nd-btn" data-a="' + esc(act) + '">' + esc(label) + '</button>'; }

  function panelHtml(p) {
    var body = linesHtml(p), foot = '';
    if (p.id === 'map') {
      body += '<canvas class="nd-map" width="360" height="220" aria-label="Map and radar view"></canvas>';
      foot = '<div class="nd-actions"><button type="button" class="nd-btn' + (p.view === 'radar' ? ' on' : '') + '" data-a="view:radar">Radar</button><button type="button" class="nd-btn' + (p.view === 'map' ? ' on' : '') + '" data-a="view:map">Map</button>' + action('Open map', 'open:map') + '</div>';
    } else if (p.id === 'inventory') {
      if (p.items && p.items.length) body += '<ul class="nd-list">' + p.items.map(function (x) { return '<li><span>' + esc(x.name) + '</span><b>x' + x.count + '</b></li>'; }).join('') + '</ul>';
      foot = '<div class="nd-actions">' + action('Open bag', 'open:inv') + '</div>';
    } else if (p.id === 'chat') {
      if (p.messages && p.messages.length) body += '<div class="nd-chat">' + p.messages.map(function (m) { return '<p><b>' + esc(m.who) + ':</b> ' + esc(m.text) + '</p>'; }).join('') + '</div>';
      body += '<div class="nd-send"><input class="nd-input" data-chat-input placeholder="Message" maxlength="180" aria-label="Chat message"><button type="button" class="nd-btn" data-a="chat-send">Send</button></div>';
      foot = '<div class="nd-actions">' + action('Open chat', 'open:chat') + '</div>';
    } else if (p.id === 'marketplace') {
      if (p.listings && p.listings.length) body += '<ul class="nd-list">' + p.listings.map(function (x) { return '<li><span>' + esc(x.name) + '<small>' + esc(x.kind) + ' · ' + esc(x.seller) + '</small></span><b>' + x.price + ' Sparks</b></li>'; }).join('') + '</ul>';
      foot = '<div class="nd-actions">' + action('Refresh Marketplace', 'refresh') + '</div>';
    } else if (p.id === 'paybox') {
      // Trading terminal: one status line, connect card, trade card,
      // approval card, receipt card, gated live card. Same surface from
      // the Navi terminal and the home office — doorLabel names the door.
      var conn = p.connection || { connected: false, addressShort: '' };
      body = '<div class="nd-term">' +
        '<div class="nd-term-status" role="status">' +
        '<span class="nd-chip' + (p.paper ? ' on' : '') + '">' + (p.paper ? 'PAPER connected' : 'PAPER not connected') + '</span>' +
        (p.paper ? '<span class="nd-chip">Feed ' + (p.paper.feedOk ? 'PROVEN' : 'UNKNOWN') + '</span><span class="nd-chip">Mandates enforced</span><span class="nd-chip gold">Paper cash $' + p.paper.cash.toFixed(2) + '</span>' : '') +
        '<span class="nd-chip door">' + esc(doorLabel) + '</span></div>';
      // Connect your PayBox — address/approval only.
      if (conn.connected) {
        body += '<div class="nd-card nd-connect"><div class="nd-card-t">Your PayBox</div>' +
          '<p class="nd-big">Connected · ' + esc(conn.addressShort) + '</p>' +
          '<p>Approval stays in PayBox. Shaddai never holds your funds.</p>' +
          '<div class="nd-actions"><button type="button" class="nd-btn" data-a="pb-disconnect">Disconnect</button></div></div>';
      } else {
        body += '<div class="nd-card nd-connect"><div class="nd-card-t">Connect your PayBox</div>' +
          '<p>Address only — keys never enter Shaddai. Approval stays in PayBox, and Shaddai never holds your funds.</p>' +
          '<div class="nd-pb-form"><label>PayBox wallet address <input class="nd-input nd-pb-addr" data-pb-addr type="text" autocomplete="off" spellcheck="false" placeholder="0x… or Solana address" aria-label="PayBox wallet address"></label>' +
          '<button type="button" class="nd-btn big" data-a="pb-connect">Connect PayBox</button></div></div>';
      }
      if (p.paper) {
        body += '<div class="nd-card nd-trade"><div class="nd-card-t">Paper trade</div>' +
          '<div class="nd-pb-form">' +
          '<label>Agent <select class="nd-select" data-pb-agent aria-label="Paper trade agent"><option>ZEROX</option><option>Muse</option><option>Grok</option><option>Forged Agent</option></select></label>' +
          '<label>Venue <select class="nd-select" data-pb-venue aria-label="Paper trade venue"><option value="solana">Solana</option><option value="evm">EVM (ETH)</option><option value="elysium">Elysium (TROY)</option></select></label>' +
          '<label>Pair <select class="nd-select" data-pb-pair aria-label="Paper trade pair"><option>SOL</option><option>JUP</option><option>ETH</option><option>TROY</option></select></label>' +
          '<label>Paper USD <input class="nd-input nd-pb-usd" data-pb-usd type="number" min="1" value="100" aria-label="Paper trade size in USD"></label>' +
          '<button type="button" class="nd-btn big" data-a="pb-propose">Propose (PAPER)</button></div>' +
          '<p class="nd-pb-msg" data-pb-msg role="status">Mandate check first, then PayBox approval. Unknown quote = refused with receipt.</p></div>';
        if (p.paper.pending.length) {
          body += p.paper.pending.map(function (x) {
            return '<div class="nd-card nd-approve"><div class="nd-card-t">PayBox approval needed</div>' +
              '<p class="nd-big">' + esc(x.agent) + ' · ' + esc(x.venue.toUpperCase()) + ' buy ' + esc(x.pair) + '</p>' +
              '<p class="nd-price">$' + x.usd.toFixed(2) + ' @ $' + x.price.toFixed(2) + ' <small>' + esc(x.source) + '</small></p>' +
              '<p>Mandate check passed. Your tap is the approval.</p>' +
              '<div class="nd-actions"><button type="button" class="nd-btn big gold" data-a="pb-approve:' + esc(x.id) + '">Approve (PAPER)</button>' +
              '<button type="button" class="nd-btn big" data-a="pb-reject:' + esc(x.id) + '">Reject</button></div></div>';
          }).join('');
        } else body += '<div class="nd-card"><p>No paper proposals waiting in PayBox.</p></div>';
        if (p.paper.receipts.length) {
          body += '<div class="nd-card nd-receipts"><div class="nd-card-t">Receipts</div><ul class="nd-list">' +
            p.paper.receipts.map(function (r) { return '<li><span>' + esc(r.id) + ' · ' + esc(r.kind) + '<small>' + esc(r.detail) + '</small></span></li>'; }).join('') + '</ul></div>';
        }
      } else {
        body += '<div class="nd-card"><p>Paper trading is not connected in this view.</p><p class="nd-pb-msg" data-pb-msg role="status"></p></div>';
      }
      // Live path: visible, gated, cannot execute in this pass.
      body += '<div class="nd-card nd-live"><div class="nd-card-t">Live trading · GATED</div>' +
        '<p>Paper is the working default. Live opens only when every blocker clears:</p><ul class="nd-blockers">' +
        (p.liveBlockers || []).map(function (b) { return '<li>' + esc(b) + '</li>'; }).join('') + '</ul>' +
        '<div class="nd-actions"><button type="button" class="nd-btn big" disabled aria-disabled="true">Live unavailable</button></div></div>';
      body += '</div>';
      foot = '<div class="nd-actions">' + action('Open PayBox', 'open:wallet') + '</div>';
    } else if (p.id === 'radio') {
      if (p.tracks && p.tracks.length) body += '<ul class="nd-list">' + p.tracks.map(function (t) { return '<li><span>' + esc(t.title) + '<small>' + esc(t.artist) + '</small></span></li>'; }).join('') + '</ul>';
      foot = '<div class="nd-actions">' + action('Open radio', 'radio-open') + '</div>';
    } else if (p.id === 'bots') {
      if (p.bots && p.bots.length) body += '<ul class="nd-list">' + p.bots.map(function (b) { return '<li><span>' + esc(b.name) + '<small>' + esc(b.kind) + ' · ' + esc(b.bodyState) + ' · ' + esc(b.follow) + '</small></span><b>' + (b.hp == null ? '' : b.hp + ' HP') + '</b></li>'; }).join('') + '</ul>';
      foot = '<div class="nd-actions">' + action('Open bots', 'open:bots') + '</div>';
    } else if (p.id === 'academy') {
      foot = '<div class="nd-actions">' + action('Open Academy', 'open:academy') + '</div>';
    }
    return panelShell(p, body, foot);
  }

  function deckHtml(state) {
    var order = ['map', 'inventory', 'chat', 'marketplace', 'paybox', 'radio', 'bots', 'academy'];
    return '<div class="nd-shell" role="dialog" aria-label="Navi command deck">' +
      '<header class="nd-head"><div><h2>Navi Command Deck</h2><p>Real state only. If a source is not connected, the panel says so.</p></div><button type="button" class="nd-close" data-a="close" aria-label="Close command deck">Close</button></header>' +
      '<div class="nd-grid">' + order.map(function (id) { return panelHtml(state[id]); }).join('') + '</div></div>';
  }

  var remote = { bazaar: { state: 'idle' }, paybox: { state: 'idle' }, radio: { state: 'idle' } };
  // One PayBox surface, two doors: the Navi terminal and the home office.
  var doorLabel = 'Navi terminal';
  var rootEl = null, openState = false, refreshTimer = 0;

  function deps() {
    var player = null;
    try { player = root.__w3dDebug && root.__w3dDebug.playerPos ? root.__w3dDebug.playerPos() : null; } catch (e) { player = null; }
    return {
      Navi: root.Navi || null, NaviState: root.NaviState || {}, ShdInv: root.ShdInv || null,
      WorldBots: root.WorldBots || null, WorldLink: root.WorldLink || null,
      ShdAcademyCode: root.ShdAcademyCode || null, _radio: root._radio || null, playerPos: player,
      AgentMarkets: root.shdAgentMarkets || null
    };
  }
  function authHeaders() {
    var h = { 'Content-Type': 'application/json' };
    try { var t = root.localStorage && root.localStorage.getItem('shd_token'); if (t) h.Authorization = 'Bearer ' + t; } catch (e) {}
    return h;
  }
  function getJson(url, headers) {
    if (!root.fetch) return Promise.reject(new Error('fetch unavailable'));
    return root.fetch(url, { credentials: 'same-origin', headers: headers || {} }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error('HTTP ' + r.status); return j; });
    });
  }
  function refreshRemote() {
    remote.bazaar = { state: 'loading' }; remote.paybox = { state: 'loading' }; remote.radio = { state: 'loading' };
    render();
    var jobs = [
      getJson('/api/bazaar/list?kind=all').then(function (j) { remote.bazaar = { state: 'ready', data: j }; }).catch(function () { remote.bazaar = { state: 'offline' }; }),
      Promise.all([
        getJson('/api/paybox/permissions', authHeaders()).catch(function () { return null; }),
        getJson('/api/paybox/loop-receipts', authHeaders()).catch(function () { return null; })
      ]).then(function (parts) {
        remote.paybox = (parts[0] || parts[1]) ? { state: 'ready', permissions: parts[0] || {}, receipts: parts[1] || {} } : { state: 'offline' };
      }),
      getJson('/api/radio/tracks').then(function (j) { remote.radio = { state: 'ready', data: j }; }).catch(function () { remote.radio = { state: 'offline' }; })
    ];
    return Promise.all(jobs).then(function () { render(); return buildState(deps(), remote); });
  }

  function drawMapCanvas(state) {
    if (!rootEl) return;
    var cv = rootEl.querySelector('.nd-map');
    if (!cv || !cv.getContext) return;
    var map = state.map;
    if (map.view === 'map' && root.Navi && root.Navi.drawRealmMap) {
      try { root.Navi.drawRealmMap(cv); return; } catch (e) {}
    }
    var g = cv.getContext('2d'); if (!g) return;
    var w = cv.width, h = cv.height, cx = w / 2, cy = h / 2;
    g.clearRect(0, 0, w, h); g.fillStyle = '#04120d'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,229,160,.45)'; g.lineWidth = 2;
    [34, 68, 100].forEach(function (r) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); });
    g.strokeStyle = 'rgba(255,212,94,.35)'; g.beginPath(); g.moveTo(cx, 8); g.lineTo(cx, h - 8); g.moveTo(8, cy); g.lineTo(w - 8, cy); g.stroke();
    var px = map.player ? num(map.player.x) : 0, pz = map.player ? num(map.player.z) : 0, scale = 100 / 1800;
    (map.pins || []).slice(0, 80).forEach(function (p) {
      var dx = (num(p.x) - px) * scale, dz = (num(p.z) - pz) * scale;
      var d = Math.hypot(dx, dz); if (d > 100) { dx = dx / d * 100; dz = dz / d * 100; }
      g.fillStyle = p.kind === 'quest' ? '#ffd45e' : '#00e5a0'; g.beginPath(); g.arc(cx + dx, cy + dz, 4, 0, Math.PI * 2); g.fill();
    });
    if (map.waypoint) {
      var wx = (num(map.waypoint.x) - px) * scale, wz = (num(map.waypoint.z) - pz) * scale;
      g.strokeStyle = '#ffd45e'; g.lineWidth = 3; g.beginPath(); g.arc(cx + wx, cy + wz, 9, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = '#eafff6'; g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#a9c8ba'; g.font = '700 13px sans-serif'; g.fillText(map.view === 'map' ? 'REALM MAP' : 'RADAR', 12, 20);
  }

  function render() {
    if (!rootEl || !openState) return;
    var state = buildState(deps(), remote);
    rootEl.innerHTML = deckHtml(state);
    drawMapCanvas(state);
    return state;
  }

  // Paper trade actions ride the dashboard Agent Markets module directly:
  // proposeSwap runs the mandate/Gate check and live quote (unknown quote =
  // REFUSED receipt); decideProposal is the PayBox approval tap. Receipts
  // land in the shared Agent Markets state the dashboard reads.
  function paperSay(t) {
    var el = rootEl && rootEl.querySelector('[data-pb-msg]');
    if (el) el.textContent = t;
  }
  function paperAction(a) {
    var AM = root.shdAgentMarkets || null;
    if (!AM || typeof AM.proposeSwap !== 'function') { paperSay('Paper trading is not connected in this view.'); return; }
    if (a === 'pb-propose') {
      var agent = (rootEl.querySelector('[data-pb-agent]') || {}).value || 'ZEROX';
      var venue = (rootEl.querySelector('[data-pb-venue]') || {}).value || 'solana';
      var pair = (rootEl.querySelector('[data-pb-pair]') || {}).value || 'SOL';
      var usd = parseFloat((rootEl.querySelector('[data-pb-usd]') || {}).value) || 0;
      paperSay('Checking mandate and live quote…');
      AM.proposeSwap(AM.state(), agent, venue, pair, usd).then(function (res) {
        render();
        paperSay(res.refused ? ('REFUSED — ' + res.refused) : ('Proposal ' + res.proposal.id + ' waiting in PayBox — approve to fill (PAPER).'));
      });
    } else {
      var approve = a.indexOf('pb-approve:') === 0;
      var res = AM.decideProposal(AM.state(), a.slice(a.indexOf(':') + 1), approve);
      render();
      paperSay(res.refused ? ('REFUSED — ' + res.refused) : (approve ? ('Filled (PAPER) · receipt ' + res.receipt.id) : ('Rejected in PayBox · receipt ' + (res.receipt ? res.receipt.id : ''))));
    }
  }

  function openNaviModule(id) {
    close();
    if (root.Navi) { if (root.Navi.open) root.Navi.open(); if (root.Navi.setModule) root.Navi.setModule(id); }
  }
  function onClick(ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('[data-a]') : null;
    if (!btn) return;
    var a = btn.getAttribute('data-a') || '';
    if (a === 'close') close();
    else if (a === 'refresh') refreshRemote();
    else if (a.indexOf('view:') === 0) { if (root.Navi && root.Navi.setMapView) root.Navi.setMapView(a.slice(5)); render(); }
    else if (a.indexOf('open:') === 0) openNaviModule(a.slice(5));
    else if (a === 'radio-open') { if (root._radio && root._radio.show) root._radio.show(); else openNaviModule('radio'); }
    else if (a === 'pb-propose' || a.indexOf('pb-approve:') === 0 || a.indexOf('pb-reject:') === 0) paperAction(a);
    else if (a === 'pb-connect') {
      var addr = String(((rootEl && rootEl.querySelector('[data-pb-addr]')) || {}).value || '').trim();
      if (!validPayBoxAddress(addr)) { paperSay('Enter a valid wallet address — address only, never a key or seed.'); return; }
      try { root.localStorage.setItem('shd.paybox.connection.v1', JSON.stringify({ address: addr, connectedAt: new Date().toISOString() })); } catch (e) {}
      render();
      paperSay('PayBox connected · ' + shortAddress(addr) + '. Approval stays in your PayBox.');
    }
    else if (a === 'pb-disconnect') {
      try { root.localStorage.removeItem('shd.paybox.connection.v1'); } catch (e) {}
      render();
      paperSay('PayBox disconnected. Paper trading still works.');
    }
    else if (a === 'chat-send') {
      var input = rootEl && rootEl.querySelector('[data-chat-input]');
      var text = input ? String(input.value || '').trim() : '';
      if (!text) return;
      var sent = false;
      try { sent = !!(root.NaviHooks && root.NaviHooks.sendChat && root.NaviHooks.sendChat(text)); } catch (e) { sent = false; }
      if (sent) { input.value = ''; setTimeout(render, 80); }
      else if (root.Navi && root.Navi.toast) root.Navi.toast('Chat send is not connected here. Open Chat to send.');
    }
  }

  function ensureDom() {
    if (!root.document || rootEl) return rootEl;
    var css = document.createElement('style');
    css.textContent =
      '#naviDeck{position:fixed;inset:0;z-index:9200;display:none;background:rgba(1,8,7,.72);font-family:"Chakra Petch",Rajdhani,"Segoe UI",sans-serif;color:#eafff6;overflow:auto;padding:14px;box-sizing:border-box}' +
      '#naviDeck.on{display:block}' +
      '#naviDeck .nd-shell{max-width:1180px;margin:0 auto;padding:16px;border:3px solid rgba(0,229,160,.78);border-radius:22px;background:linear-gradient(150deg,rgba(0,229,160,.12),rgba(255,255,255,.035) 42%,rgba(4,10,16,.94));box-shadow:0 0 0 1px rgba(0,229,160,.22),0 0 34px rgba(0,229,160,.22),0 24px 60px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,212,94,.28);backdrop-filter:blur(14px) saturate(140%)}' +
      '#naviDeck .nd-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;border-bottom:1px solid rgba(0,229,160,.34);padding-bottom:12px;margin-bottom:14px}' +
      '#naviDeck h2{margin:0;font-size:30px;line-height:1.1;letter-spacing:.04em;color:#00e5a0}' +
      '#naviDeck .nd-head p{margin:6px 0 0;font-size:17px;line-height:1.45;color:#d8f5e8}' +
      '#naviDeck .nd-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}' +
      '#naviDeck .nd-panel{padding:16px;min-height:230px;display:flex;flex-direction:column;gap:10px}' +
      '#naviDeck .nd-panel header{display:flex;align-items:center;gap:10px}' +
      '#naviDeck .nd-ic{width:34px;height:34px;color:#00e5a0;display:inline-flex;flex:0 0 auto}#naviDeck .nd-ic svg{width:34px;height:34px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
      '#naviDeck h3{margin:0;font-size:21px;line-height:1.15;color:#eafff6;flex:1}' +
      '#naviDeck .nd-status{font-size:13px;font-weight:800;letter-spacing:.06em;color:#ffd45e;text-transform:uppercase;text-align:right}' +
      '#naviDeck .nd-lines p,#naviDeck .nd-chat p{margin:0 0 7px;font-size:16px;line-height:1.45;color:#eafff6}' +
      '#naviDeck .nd-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}' +
      '#naviDeck .nd-list li{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;border:1px solid rgba(0,229,160,.28);border-radius:12px;padding:9px 10px;background:rgba(0,229,160,.06);font-size:16px;line-height:1.35}' +
      '#naviDeck .nd-list small{display:block;color:#a9c8ba;font-size:13px;margin-top:2px}' +
      '#naviDeck .nd-list b{color:#ffd45e;white-space:nowrap}' +
      '#naviDeck .nd-map{width:100%;height:auto;border:2px solid rgba(0,229,160,.5);border-radius:14px;background:#04120d}' +
      '#naviDeck .nd-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:auto}' +
      '#naviDeck .nd-btn,#naviDeck .nd-close{min-height:46px;padding:10px 14px;border:2px solid rgba(0,229,160,.65);border-radius:13px;background:rgba(0,229,160,.10);color:#eafff6;font:800 15px "Chakra Petch",sans-serif;cursor:pointer}' +
      '#naviDeck .nd-btn.on{border-color:#ffd45e;box-shadow:0 0 16px rgba(255,212,94,.32)}' +
      '#naviDeck .nd-send{display:flex;gap:8px}#naviDeck .nd-input{flex:1;min-width:0;min-height:46px;border:2px solid rgba(0,229,160,.5);border-radius:13px;background:rgba(4,12,16,.8);color:#eafff6;padding:10px 12px;font-size:16px}' +
      '#naviDeck .nd-pb-form{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}#naviDeck .nd-pb-form label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#a9c8ba}' +
      '#naviDeck .nd-select{min-height:46px;border:2px solid rgba(0,229,160,.5);border-radius:13px;background:rgba(4,12,16,.8);color:#eafff6;padding:10px 12px;font-size:16px}' +
      '#naviDeck .nd-pb-usd{flex:none;width:110px}#naviDeck .nd-pb-msg{font-size:14px;line-height:1.45;color:#d8f5e8;margin:0}' +
      '#naviDeck .nd-source{font-size:13px;color:#a9c8ba;margin-top:2px}' +
      '#naviDeck .nd-panel[data-panel="paybox"]{grid-column:span 2;border:3px solid rgba(0,229,160,.85);border-radius:20px;background:linear-gradient(160deg,rgba(0,229,160,.14),rgba(255,255,255,.04) 45%,rgba(4,12,16,.92));box-shadow:0 0 0 1px rgba(0,229,160,.25),0 0 30px rgba(0,229,160,.20),inset 0 1px 0 rgba(255,212,94,.35)}' +
      '#naviDeck .nd-panel[data-panel="paybox"].nd-focus{box-shadow:0 0 0 2px rgba(255,212,94,.55),0 0 42px rgba(0,229,160,.35),inset 0 1px 0 rgba(255,212,94,.35)}' +
      '#naviDeck .nd-term{display:flex;flex-direction:column;gap:12px}' +
      '#naviDeck .nd-term-status{display:flex;flex-wrap:wrap;gap:8px}' +
      '#naviDeck .nd-chip{font-size:14px;font-weight:800;letter-spacing:.04em;padding:7px 12px;border-radius:999px;border:2px solid rgba(0,229,160,.45);color:#d8f5e8;background:rgba(0,229,160,.07)}' +
      '#naviDeck .nd-chip.on{border-color:#00e5a0;color:#04120d;background:#00e5a0}' +
      '#naviDeck .nd-chip.gold{border-color:rgba(255,212,94,.7);color:#ffd45e}' +
      '#naviDeck .nd-chip.door{border-color:rgba(255,212,94,.45);color:#ffe9a8}' +
      '#naviDeck .nd-card{border:2px solid rgba(0,229,160,.35);border-radius:16px;padding:14px;background:rgba(4,16,12,.55)}' +
      '#naviDeck .nd-card-t{font-size:14px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#00e5a0;margin-bottom:8px}' +
      '#naviDeck .nd-card p{margin:0 0 8px;font-size:16px;line-height:1.45;color:#eafff6}' +
      '#naviDeck .nd-big{font-size:22px!important;font-weight:800}' +
      '#naviDeck .nd-price{font-size:20px!important;font-weight:800;color:#ffd45e!important}' +
      '#naviDeck .nd-price small{display:block;font-size:13px;font-weight:600;color:#a9c8ba}' +
      '#naviDeck .nd-btn.big{min-height:56px;padding:12px 20px;font-size:17px}' +
      '#naviDeck .nd-btn.gold{border-color:#ffd45e;background:rgba(255,212,94,.16);color:#ffe9a8}' +
      '#naviDeck .nd-btn[disabled]{opacity:.45;cursor:not-allowed}' +
      '#naviDeck .nd-approve{border-color:rgba(255,212,94,.65)}' +
      '#naviDeck .nd-live{border-color:rgba(255,212,94,.4)}' +
      '#naviDeck .nd-blockers{margin:0 0 10px;padding-left:20px;font-size:15px;line-height:1.5;color:#d8f5e8}' +
      '#naviDeck .nd-pb-addr{flex:1;min-width:220px}' +
      '#naviDeckBtn{position:fixed;right:14px;top:142px;z-index:8000;padding:9px 13px;font:700 12px "Chakra Petch",sans-serif;letter-spacing:.16em;color:#00e5a0;background:rgba(5,20,16,.88);border:2px solid rgba(0,229,160,.65);border-radius:10px;cursor:pointer;box-shadow:0 0 14px rgba(0,229,160,.28)}' +
      '#navi .nd-open{position:absolute;right:2.2%;bottom:12%;z-index:6;min-height:46px;padding:10px 14px;border:2px solid rgba(0,229,160,.65);border-radius:13px;background:rgba(0,229,160,.12);color:#eafff6;font:800 15px "Chakra Petch",sans-serif;cursor:pointer}' +
      '@media(max-width:900px){#naviDeck .nd-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
      '@media(max-width:620px){#naviDeck{padding:8px}#naviDeck .nd-shell{padding:12px;border-radius:18px}#naviDeck .nd-grid{grid-template-columns:1fr}#naviDeck .nd-panel[data-panel="paybox"]{grid-column:span 1}#naviDeck h2{font-size:25px}#naviDeck .nd-panel{min-height:0}#naviDeck .nd-head{flex-direction:column}#naviDeck .nd-close{width:100%}}';
    document.head.appendChild(css);
    rootEl = document.createElement('div');
    rootEl.id = 'naviDeck';
    rootEl.setAttribute('aria-hidden', 'true');
    rootEl.addEventListener('click', onClick);
    document.body.appendChild(rootEl);
    var btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'naviDeckBtn'; btn.textContent = 'DECK';
    btn.setAttribute('aria-label', 'Open Navi command deck');
    btn.onclick = function () { open(); };
    document.body.appendChild(btn);
    var stage = document.querySelector('#navi .stage');
    if (stage) {
      var inBtn = document.createElement('button');
      inBtn.type = 'button'; inBtn.className = 'nd-open'; inBtn.textContent = 'Command Deck';
      inBtn.onclick = function () { open(); };
      stage.appendChild(inBtn);
    }
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && openState) close();
    });
    return rootEl;
  }

  function open() {
    ensureDom();
    openState = true;
    if (rootEl) { rootEl.classList.add('on'); rootEl.setAttribute('aria-hidden', 'false'); }
    render();
    refreshRemote();
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = setInterval(function () { if (openState) render(); }, 5000);
    return buildState(deps(), remote);
  }
  function close() {
    openState = false;
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = 0; }
    if (rootEl) { rootEl.classList.remove('on'); rootEl.setAttribute('aria-hidden', 'true'); }
  }
  function toggle() { return openState ? (close(), false) : (open(), true); }
  // The home-office door and the Navi door open the same PayBox surface
  // on the same shared state; only the door label differs.
  function openPayBox(door) {
    doorLabel = door === 'home-office' ? 'Home office terminal' : 'Navi terminal';
    var state = open();
    if (rootEl) {
      var panel = rootEl.querySelector('[data-panel="paybox"]');
      if (panel) {
        panel.classList.add('nd-focus');
        if (panel.scrollIntoView) panel.scrollIntoView({ block: 'start' });
      }
    }
    return state;
  }

  var api = {
    open: open, close: close, toggle: toggle, openPayBox: openPayBox, refresh: refreshRemote, render: render,
    state: function () { return buildState(deps(), remote); },
    buildState: buildState, deckHtml: deckHtml, panelHtml: panelHtml,
    summarizeMap: summarizeMap, summarizeInventory: summarizeInventory, summarizeChat: summarizeChat,
    summarizeBazaar: summarizeBazaar, summarizePayBox: summarizePayBox, summarizeRadio: summarizeRadio,
    summarizeBots: summarizeBots, summarizeAcademy: summarizeAcademy,
    _setRemoteForTest: function (r) { remote = r || remote; },
    isOpen: function () { return openState; }
  };
  root.WorldNaviCommandDeck = api;
  if (root.Navi && !root.Navi.openDeck) root.Navi.openDeck = open;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', ensureDom);
    else ensureDom();
  }
})(typeof window !== 'undefined' ? window : globalThis);
