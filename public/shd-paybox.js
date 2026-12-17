/* SHADDAI V119 — PAYBOX WALLETS. Replaces the Solana Pay card. Each agent shows its own PAYBOX wallet balance (credits) from
   GET /api/paybox/agent-wallets. Solana and Hyperliquid are shown as coming soon; nothing here touches a chain.
   "Add funds" asks PAYBOX for a checkout link for that agent (only agents with a funded-and-ready wallet have one),
   "Tip" moves credits from your balance to the agent's PAYBOX ledger through /api/paybox/agent-tip. */
(function () {
  'use strict';
  var ROLE = { SHADDAI: ['Orchestrator', '#f0b429'], ZEROX: ['Wealth', '#00e5a0'], ORACLE: ['Research', '#a78bfa'], NEXUS: ['Backend', '#00b4ff'], TURTLE: ['Design', '#2dd4bf'], QUILL: ['Writing', '#fb923c'], PIKADON: ['Security', '#f43f5e'] };
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'class') e.className = attrs[k]; else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] != null) e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function hdr(json) { var o = {}; if (json) o['Content-Type'] = 'application/json'; try { var t = localStorage.getItem('shd_token'); if (t) o.Authorization = 'Bearer ' + t; } catch (e) { /* ignore */ } return o; }
  function api(method, path, body, extra) { var hh = hdr(!!body); if (extra) Object.keys(extra).forEach(function (k) { hh[k] = extra[k]; }); return fetch(path, { method: method, headers: hh, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d._s = r.status; return d; }); }).catch(function () { return { _s: 0, _offline: true }; }); }
  function uid() { try { return localStorage.getItem('shd_userid') || ''; } catch (e) { return ''; } }
  function fmt(n) { return (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

  var mount, grid, tiles, status, msg, timer, loopMsg, loopState, permList, currentPermission = null, currentQuote = null;
  function say(t) { if (msg) msg.textContent = t || ''; }
  function chip(txt, cls) { return h('span', { class: 'pbw-chip ' + (cls || ''), text: txt }); }
  /* Cap matches the PayBox route's own extra-agent limit (20 in
     lib/paybox-agent-wallets.js) so forged wallets 13-20 are not hidden. */
  function forgedNames() { return api('GET', '/api/operatives').then(function (d) { var l = (d && (d.operatives || (d.data && d.data.operatives))) || []; return l.map(function (o) { return o.codename || o.name; }).filter(Boolean).slice(0, 20); }); }

  function card(a) {
    var meta = ROLE[a.agent] || ['Forged agent', '#00e5a0'], color = meta[1];
    var note = { set textContent(t) { say(t); } };
    var amt = h('input', { class: 'pbw-amt', type: 'number', min: '1', max: '1000', step: '1', value: '1', inputmode: 'numeric', 'aria-label': 'Credits to tip ' + a.agent });
    var fund = h('button', { type: 'button', class: 'pbw-btn ghost', text: 'Add funds', onclick: function () {
      note.textContent = 'Asking PAYBOX…';
      api('GET', '/api/paybox/tip-link?agent=' + encodeURIComponent(a.agent)).then(function (d) {
        var u = d && (d.checkout_url || d.checkoutUrl); if (u) { window.open(u, '_blank', 'noopener'); note.textContent = 'Checkout opened in a new tab.'; return; }
        note.textContent = d._offline ? "Can't reach the server right now." : (d._s === 404 ? a.agent + "'s wallet isn't ready for funding yet." : (d.error || 'Funding is not available yet.'));
      }); } });
    var tip = h('button', { type: 'button', class: 'pbw-btn', text: 'Tip', onclick: function () {
      if (!uid()) { note.textContent = 'Sign in first.'; return; }
      var v = Number(amt.value); if (!(Number.isInteger(v) && v >= 1 && v <= 1000)) { note.textContent = 'Enter a whole number from 1 to 1000.'; return; }
      var key = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
      tip.disabled = true; note.textContent = 'Sending…';
      api('POST', '/api/paybox/agent-tip', { agentCodename: a.agent, amountCredits: v }, { 'Idempotency-Key': 'tip_' + key }).then(function (d) {
        tip.disabled = false;
        if (d.ok) { note.textContent = 'Sent ' + fmt(v) + ' credits. Net to ' + a.agent + ': ' + fmt(d.net != null ? d.net : v) + '.'; load(); return; }
        note.textContent = d._offline ? "Can't reach the server right now." : (d.error === 'INSUFFICIENT_CREDITS' ? 'Not enough credits.' : (d._s === 401 ? 'Sign in first.' : (d._s === 429 ? 'Too many tips. Try again in a minute.' : ((d.reasons && d.reasons[0]) || d.error || 'Could not send.'))));
      }); } });
    return h('div', { class: 'pbw-card', style: '--c:' + color }, [
      h('div', { class: 'pbw-name', text: a.agent }), h('div', { class: 'pbw-role', text: meta[0] }),
      h('div', { class: 'pbw-bal' }, [h('b', { text: fmt(a.balance) }), h('small', { text: ' credits' })]),
      h('div', { class: 'pbw-note', text: 'Spend wallet opens empty · caps are limits, not charges · permission required' }),
      h('div', { class: 'pbw-row' }, [amt, tip, fund])]);
  }

  function centsOf(v) { var n = Math.round(Number(v) * 100); return n > 0 ? n : 0; }
  function loopSay(t) { if (loopMsg) loopMsg.textContent = t || ''; }
  function renderLoop() {
    if (!loopState) return;
    var lines = [];
    if (currentPermission) lines.push('Permission ' + currentPermission.id + ' · ' + currentPermission.agentId + ' · ' + currentPermission.status + ' · cap $' + fmt(currentPermission.conditions.perCallCapCents / 100) + '/call');
    if (currentQuote) lines.push('Quote ' + currentQuote.id + ' · $' + fmt(currentQuote.amountUsd) + ' · ' + currentQuote.status + ' · buyer ' + currentQuote.buyerAgentId + ' → checkout ' + currentQuote.checkoutOwnerId);
    loopState.textContent = lines.length ? lines.join('  |  ') : 'No permission yet. Create one, then quote → PayBox approval → execute → webhook receipt.';
  }
  function loadLoop() {
    return api('GET', '/api/paybox/permissions').then(function (d) {
      if (permList) {
        permList.textContent = '';
        if (!d || !d.ok || !d.permissions || !d.permissions.length) permList.appendChild(h('div', { class: 'pbw-note', text: d && d._offline ? "Can't reach the permission service right now." : 'No active permission yet.' }));
        else d.permissions.forEach(function (p) { permList.appendChild(h('div', { class: 'pbw-note', text: p.agentId + ' · ' + p.status + ' · wallet ref ' + p.walletRef + ' · approval stays in PayBox' })); });
      }
      if (d && d.ok && d.permissions && d.permissions.length) currentPermission = d.permissions[d.permissions.length - 1];
      renderLoop();
      return api('GET', '/api/paybox/loop-receipts');
    }).then(function (d) {
      if (d && d.ok && d.receipts && d.receipts.length) loopSay('Latest receipt ' + d.receipts[d.receipts.length - 1].id + ' · chain ' + (d.verification && d.verification.ok ? 'verified' : 'check needed') + ' · SIM, no money moved.');
    });
  }
  function buildLoop() {
    var agentIn = h('input', { class: 'pbw-amt pbw-wide', value: 'ZEROX', 'aria-label': 'Agent ID' });
    var walletIn = h('input', { class: 'pbw-amt pbw-wide', value: 'paybox-wallet-ref', 'aria-label': 'Wallet reference' });
    var capIn = h('input', { class: 'pbw-amt', type: 'number', min: '0.01', step: '0.01', value: '25', 'aria-label': 'Per-call cap USD' });
    var dailyIn = h('input', { class: 'pbw-amt', type: 'number', min: '0.01', step: '0.01', value: '50', 'aria-label': 'Daily cap USD' });
    var thresholdIn = h('input', { class: 'pbw-amt', type: 'number', min: '0.01', step: '0.01', value: '10', 'aria-label': 'Approval threshold USD' });
    var sellerIn = h('input', { class: 'pbw-amt pbw-wide', value: 'seller-agent', 'aria-label': 'Checkout owner' });
    var amountIn = h('input', { class: 'pbw-amt', type: 'number', min: '0.01', step: '0.01', value: '12', 'aria-label': 'Quote amount USD' });
    var createPerm = h('button', { type: 'button', class: 'pbw-btn', text: 'Create permission', onclick: function () {
      loopSay('Creating permission…');
      api('POST', '/api/paybox/permissions', { agentId: agentIn.value, walletRef: walletIn.value, scopes: ['wallet:read', 'quote:create', 'checkout:request', 'checkout:execute', 'commerce:paylink', 'commerce:deposit', 'commerce:subscription'], conditions: { perCallCapCents: centsOf(capIn.value), dailyCapCents: centsOf(dailyIn.value), approvalThresholdCents: centsOf(thresholdIn.value), allowedRails: ['paybox', 'moonpay-widget'], allowedActions: ['buy', 'resell', 'paylink', 'deposit', 'subscription'] } }).then(function (d) {
        if (d.ok) { currentPermission = d.permission; loopSay('Permission active. Agent sees no keys; approval stays in PayBox.'); } else loopSay(d.error || 'Permission failed.');
        renderLoop(); loadLoop();
      });
    } });
    var createQuote = h('button', { type: 'button', class: 'pbw-btn ghost', text: 'Quote', onclick: function () {
      if (!currentPermission) { loopSay('Create a permission first.'); return; }
      api('POST', '/api/paybox/quotes', { permissionId: currentPermission.id, buyerAgentId: currentPermission.agentId, checkoutOwnerId: sellerIn.value, checkoutOwnerType: 'seller', action: 'buy', rail: 'paybox', amountCents: centsOf(amountIn.value), itemRef: 'market-listing' }).then(function (d) {
        if (d.quote) currentQuote = d.quote;
        loopSay(d.ok ? 'Quote ready: cost shown before charge.' : ('Quote blocked: ' + ((d.blockers || []).join(', ') || d.error || 'blocked')));
        renderLoop();
      });
    } });
    var approve = h('button', { type: 'button', class: 'pbw-btn ghost', text: 'Approve in PayBox (SIM)', onclick: function () {
      if (!currentQuote) { loopSay('Create a quote first.'); return; }
      api('POST', '/api/paybox/quotes/' + encodeURIComponent(currentQuote.id) + '/approve', { approvalSource: 'paybox-sim', approvalRef: 'sim-approval-' + currentQuote.id }).then(function (d) {
        if (d.ok) { currentQuote = d.quote; loopSay('Approved in PayBox SIM. Shaddai only routed and cap-checked.'); } else loopSay(d.error || 'Approval failed.');
        renderLoop();
      });
    } });
    var execute = h('button', { type: 'button', class: 'pbw-btn ghost', text: 'Execute SIM', onclick: function () {
      if (!currentQuote) { loopSay('Create a quote first.'); return; }
      api('POST', '/api/paybox/quotes/' + encodeURIComponent(currentQuote.id) + '/execute', {}).then(function (d) {
        if (d.ok) { currentQuote = d.quote; loopSay('Executed in SIM. Waiting for HMAC webhook receipt; no money moved.'); } else loopSay(d.error || 'Execution blocked.');
        renderLoop();
      });
    } });
    loopMsg = h('div', { class: 'pbw-note', role: 'status', 'aria-live': 'polite' });
    loopState = h('div', { class: 'pbw-loop-state', text: 'No permission yet.' });
    permList = h('div', { class: 'pbw-perms' });
    return h('section', { class: 'pbw-loop', 'aria-label': 'PayBox permission loop' }, [
      h('div', { class: 'pbw-loop-head' }, [h('div', null, [h('div', { class: 'pbw-kick', text: 'PERMISSION LAYER' }), h('h3', { class: 'pbw-h', text: 'Agent can pay — inside your limits' }), h('p', { class: 'pbw-sub', text: 'Quote → PayBox approval → execute → webhook receipt. Buyer agent never owns checkout. MoonPay Platform headless is proposal until a provider account is wired.' })]), chip('SIM · no money moves', 'live')]),
      h('div', { class: 'pbw-loop-grid' }, [
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Agent' }), agentIn]),
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Wallet ref' }), walletIn]),
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Per-call cap $' }), capIn]),
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Daily cap $' }), dailyIn]),
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Approval over $' }), thresholdIn]),
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Checkout owner' }), sellerIn]),
        h('label', { class: 'pbw-field' }, [h('span', { text: 'Quote $' }), amountIn])
      ]),
      h('div', { class: 'pbw-row' }, [createPerm, createQuote, approve, execute, h('button', { type: 'button', class: 'pbw-btn ghost', text: 'Check receipt', onclick: loadLoop })]),
      loopState, loopMsg, permList
    ]);
  }

  var lastLoad = 0;
  function load() {
    if (!mount) return; lastLoad = Date.now();
    forgedNames().then(function (names) {
      return api('GET', '/api/paybox/agent-wallets' + (names.length ? '?agents=' + encodeURIComponent(names.join(',')) : ''));
    }).then(function (d) {
      grid.textContent = ''; tiles.textContent = '';
      if (!d || !d.ok) { grid.appendChild(h('div', { class: 'pbw-empty', text: d && d._offline ? "Can't reach PAYBOX right now." : 'Wallets are not available yet.' })); status.textContent = 'PAYBOX · offline'; return; }
      status.textContent = 'PAYBOX · SIM'; var total = 0, funded = 0; d.agents.forEach(function (a) { total += a.balance; if (a.balance > 0) funded++; grid.appendChild(card(a)); });
      [['Total balance', fmt(total) + ' cr'], ['Wallets funded', funded + ' / ' + d.agents.length], ['Agents', String(d.agents.length)]].forEach(function (t) { tiles.appendChild(h('div', { class: 'pbw-tile' }, [h('b', { text: t[1] }), h('small', { text: t[0] })])); });
    });
  }
  function build(host) {
    status = chip('PAYBOX · …', 'live'); msg = h('div', { class: 'pbw-note pbw-msg', role: 'status', 'aria-live': 'polite' }); tiles = h('div', { class: 'pbw-tiles' }); grid = h('div', { class: 'pbw-grid' }, [h('div', { class: 'pbw-empty', text: 'Loading wallets…' })]);
    mount = h('section', { class: 'pbw', 'aria-label': 'PAYBOX wallets' }, [
      h('div', { class: 'pbw-head' }, [h('div', null, [h('div', { class: 'pbw-kick', text: 'PAYBOX' }), h('h3', { class: 'pbw-h', text: 'Agent wallets' }), h('p', { class: 'pbw-sub', text: "PayBox is MoonPay's non-custodial wallet — not ours. Approval stays in your PayBox; Shaddai only routes, cap-checks and receipts. No custody, no signing." })]),
        h('div', { class: 'pbw-chips' }, [status, chip('MoonPay Platform · proposal'), chip('Solana · coming soon'), chip('Hyperliquid · coming soon'), h('button', { type: 'button', class: 'pbw-btn ghost', text: 'Refresh', onclick: load })])]),
      msg, tiles, grid, buildLoop()]);
    host.appendChild(mount); load(); loadLoop();
    /* say plainly whether real money can move: off (default), test mode (dry-run), or live */
    api('GET', '/api/paybox/status').then(function (st) {
      var m = st && st.mode, label = m === 'live' ? 'Live payments' : (m === 'dry-run' ? 'Test mode · no money moves' : 'Agent payments off');
      var c = chip(label, m === 'live' ? 'live' : ''); c.title = m === 'live' ? ('Caps: $' + st.per_call_cap_usd + ' per call, $' + st.daily_budget_usd + ' per day; above $' + st.approval_threshold_usd + ' needs your approval.') : 'Agents cannot spend real money right now.';
      var chips = mount.querySelector('.pbw-chips'); if (chips) chips.insertBefore(c, chips.children[1] || null);
    });
    /* refresh whenever the panel scrolls or tabs into view, so a balance is never stale when you look at it */
    try { new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; }) && Date.now() - lastLoad > 8000) load(); }).observe(mount); } catch (e) { /* ignore */ } clearInterval(timer); timer = setInterval(function () { if (!document.hidden && mount && mount.offsetParent) load(); }, 60000);
  }
  function init() { var host = document.getElementById('shdPayboxMount'); if (host && !host.dataset.on) { host.dataset.on = '1'; build(host); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.shdPaybox = { refresh: load };
})();
