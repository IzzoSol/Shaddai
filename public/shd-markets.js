/* SHADDAI V119 — MARKETS INTELLIGENCE DESK. Under the five stations (Markets, Chart, Council, Pro Signals, TUFISH) the page used to stack
   eight modules in one long scroll. They are now separate full-width pages with a tab bar: Overview, Signals, Council, Whales, News, Chart.
   Nothing is moved or rebuilt: each module is tagged by its own title and the others are hidden, so every module keeps working. A module
   whose title is not recognised stays visible on every tab (so nothing can go missing). */
(function () {
  'use strict';
  var TABS = [['overview', 'Overview', 'chart'], ['signals', 'Signals', 'bolt'], ['council', 'Council', 'chip'], ['whales', 'Whales', 'globe'], ['news', 'News', 'news'], ['chart', 'Chart analysis', 'search'], ['trade', 'Trade · PayBox', 'bolt']];
  var RULES = [[/ON-CHAIN/i, 'overview'], [/FEAR\s*&\s*GREED/i, 'overview'], [/MARKET SIGNALS/i, 'signals'], [/7-AGENT|NEURAL VOTE/i, 'council'], [/WHALE/i, 'whales'], [/NEWS FEED/i, 'news'], [/ORACLE CHART|CHART ANALYSIS/i, 'chart']];
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'class') e.className = attrs[k]; else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] != null) e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function ic(n) { return window.shdIcons ? window.shdIcons.icon(n, 15) : ''; }
  function cur() { try { var t = localStorage.getItem('shd_mk_tab'); if (TABS.some(function (x) { return x[0] === t; })) return t; } catch (e) { /* ignore */ } return 'overview'; }
  function tag(root) {
    [].forEach.call(root.children, function (c) {
      if (!/^DIV$/.test(c.tagName) || c.classList.contains('mk-subtabs')) return;
      var kids = [].filter.call(c.children, function (k) { return k.tagName === 'DIV'; });
      // Fast path: once a container is classified, only untagged kids need work.
      // textContent (not innerText) avoids forcing layout on every mutation.
      var isGrid = c.hasAttribute('data-mk-grid') || (kids.length > 1 && getComputedStyle(c).display === 'grid');
      if (isGrid) { c.setAttribute('data-mk-grid', '1'); kids.forEach(function (k) { if (k.hasAttribute('data-mk-mod')) return; var txt = (k.textContent || '').slice(0, 120), r = RULES.filter(function (x) { return x[0].test(txt); })[0]; if (r) k.setAttribute('data-mk-mod', r[1]); }); }
      else if (!c.hasAttribute('data-mk-mod')) { var txt2 = (c.textContent || '').slice(0, 120), r2 = RULES.filter(function (x) { return x[0].test(txt2); })[0]; if (r2) c.setAttribute('data-mk-mod', r2[1]); }
    });
  }
  var _tagQueued = false;
  function queueTag(root) {
    if (_tagQueued) return; _tagQueued = true;
    requestAnimationFrame(function () { _tagQueued = false; tag(root); markGrids(root, root.getAttribute('data-mk-tab') || cur()); });
  }
  function markGrids(root, t) {
    // Replaces a CSS :has() rule (style-recalc cost on every mutation):
    // a grid is empty when none of its tagged kids belong to the active tab.
    [].forEach.call(root.querySelectorAll('[data-mk-grid]'), function (g) {
      var any = [].some.call(g.children, function (k) { return !k.hasAttribute('data-mk-mod') || k.getAttribute('data-mk-mod') === t; });
      if (any) g.removeAttribute('data-mk-empty'); else g.setAttribute('data-mk-empty', '1');
    });
  }
  function select(root, bar, t) {
    root.setAttribute('data-mk-tab', t); if (tradePanel) tradePanel.style.display = t === 'trade' ? '' : 'none'; try { localStorage.setItem('shd_mk_tab', t); } catch (e) { /* ignore */ }
    markGrids(root, t);
    [].forEach.call(bar.querySelectorAll('button'), function (b) { var on = b.getAttribute('data-t') === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; });
  }
  function build() {
    var root = document.getElementById('pipelineSentiment'); if (!root || root.dataset.mk) return; root.dataset.mk = '1';
    var bar = h('nav', { class: 'mk-subtabs', role: 'tablist', 'aria-label': 'Market intelligence' });
    TABS.forEach(function (t) { var b = h('button', { type: 'button', role: 'tab', class: 'mk-tab', 'data-t': t[0], onclick: function () { select(root, bar, t[0]); } }); b.innerHTML = ic(t[2]) + '<span></span>'; b.querySelector('span').textContent = t[1]; bar.appendChild(b); });
    bar.addEventListener('keydown', function (e) { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; var bs = [].slice.call(bar.querySelectorAll('button')), i = bs.indexOf(document.activeElement); if (i < 0) return; var n = bs[(i + (e.key === 'ArrowRight' ? 1 : bs.length - 1)) % bs.length]; n.focus(); n.click(); });
    root.parentNode.insertBefore(bar, root); buildTrade(bar); tag(root); select(root, bar, cur());
    try { new MutationObserver(function () { queueTag(root); }).observe(root, { childList: true, subtree: false }); } catch (e) { /* ignore */ }
  }

  /* Trade · PayBox (SIM): intent -> cap check -> PayBox approval -> receipt.
     PayBox is MoonPay's non-custodial wallet, not ours; approval stays in
     your PayBox. Shaddai routes/displays/cap-checks/receipts — no custody,
     no signing, no live order. Venue copy mirrors the server registry. */
  var VENUE_COPY = {
    kalshi: 'Kalshi is a US venue. SIM intent only — no live order is placed.',
    hyperliquid: 'Hyperliquid is not available to US persons. We do not route around that. SIM intent only.',
    jupiter: 'Jupiter is spot swap here and has no NVDA perp. SIM intent only.'
  };
  var tradePanel = null, tradeQuote = null, tradePerm = null;
  function tapi(method, path, body) {
    var hd = { 'Content-Type': 'application/json' };
    try { var t = localStorage.getItem('shd_token'); if (t) hd.Authorization = 'Bearer ' + t; } catch (e) { /* ignore */ }
    return fetch(path, { method: method, headers: hd, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d._s = r.status; return d; }); })
      .catch(function () { return { _s: 0, _offline: true }; });
  }
  function buildTrade(bar) {
    if (tradePanel) return tradePanel;
    var say = h('div', { class: 'mk-trade-note', role: 'status', 'aria-live': 'polite', text: 'Sign in, create a PayBox permission (PayBox tab), then place a SIM trade intent. Cost is shown before any charge; caps are limits, not charges.' });
    var venue = h('select', { 'aria-label': 'Venue' }, Object.keys(VENUE_COPY).map(function (v) { return h('option', { value: v, text: v }); }));
    var instrument = h('select', { 'aria-label': 'Instrument' }, ['event-contract', 'perp', 'spot', 'spot-swap'].map(function (v) { return h('option', { value: v, text: v }); }));
    var symbol = h('input', { value: 'BTC', 'aria-label': 'Symbol' });
    var side = h('select', { 'aria-label': 'Side' }, ['buy', 'sell'].map(function (v) { return h('option', { value: v, text: v }); }));
    var amount = h('input', { type: 'number', min: '0.01', step: '0.01', value: '5', 'aria-label': 'Max cost USD' });
    var region = h('input', { value: 'US', maxlength: '2', 'aria-label': 'Your region (2-letter)' });
    var copy = h('p', { class: 'mk-trade-note', text: VENUE_COPY.kalshi });
    venue.addEventListener('change', function () { copy.textContent = VENUE_COPY[venue.value]; });
    function intent(initiatedBy) {
      tapi('GET', '/api/paybox/permissions').then(function (d) {
        var perms = (d && d.permissions || []).filter(function (x) { return x.status === 'active'; });
        tradePerm = perms[perms.length - 1] || null;
        if (!tradePerm) { say.textContent = d && d._s === 401 ? 'Sign in first.' : 'No active PayBox permission yet — create one in the PayBox tab first.'; return; }
        var cents = Math.round(Number(amount.value) * 100);
        say.textContent = 'Max cost $' + (cents / 100).toFixed(2) + ' shown before any charge. Checking caps…';
        return tapi('POST', '/api/paybox/markets/trade-intents', {
          permissionId: tradePerm.id, agentId: tradePerm.agentId, initiatedBy: initiatedBy,
          venue: venue.value, instrument: instrument.value, symbol: symbol.value, side: side.value,
          amountCents: cents, userRegion: region.value
        }).then(function (r) {
          tradeQuote = r.intent && r.intent.quote;
          say.textContent = r.ok
            ? ('Intent ' + tradeQuote.id + ' · ' + tradeQuote.status + ' · max $' + (r.intent.maxCostCents / 100).toFixed(2) + ' · ' + r.intent.nextStep)
            : ('Blocked: ' + ((r.blockers || []).join(', ') || r.error || 'blocked') + ' — nothing charged.');
        });
      });
    }
    var approve = h('button', { type: 'button', class: 'mk-tab', text: 'Approve in PayBox (SIM)', onclick: function () {
      if (!tradeQuote) { say.textContent = 'Create an intent first.'; return; }
      tapi('POST', '/api/paybox/markets/trade-intents/' + encodeURIComponent(tradeQuote.id) + '/approve',
        { approvalSource: 'paybox-sim', approvalRef: 'sim-approval-' + tradeQuote.id }).then(function (r) {
        if (r.ok) { tradeQuote = r.quote; say.textContent = 'Approved in PayBox SIM. Shaddai only routed and cap-checked.'; }
        else say.textContent = r.error || 'Approval failed — execution stays blocked.';
      });
    } });
    var execute = h('button', { type: 'button', class: 'mk-tab', text: 'Execute SIM + receipt', onclick: function () {
      if (!tradeQuote) { say.textContent = 'Create an intent first.'; return; }
      tapi('POST', '/api/paybox/markets/trade-intents/' + encodeURIComponent(tradeQuote.id) + '/execute', {}).then(function (r) {
        say.textContent = r.ok
          ? ('SIM executed · receipt ' + (r.receipt ? r.receipt.id : 'pending webhook') + ' · no money moved.')
          : ('Execution blocked: ' + (r.error || (r.blockers || []).join(', ') || 'not approved') + ' — nothing charged.');
      });
    } });
    tradePanel = h('section', { class: 'mk-trade', 'aria-label': 'Trade with PayBox (SIM)', style: 'display:none' }, [
      h('h3', { text: 'Trade with your agent · PayBox (SIM)' }),
      h('p', { class: 'mk-trade-note', text: "PayBox is MoonPay's non-custodial wallet — not ours. Approval stays in your PayBox; Shaddai routes, displays, cap-checks and receipts. No custody, no signing, no live trades yet." }),
      copy,
      h('div', { class: 'mk-trade-row' }, [venue, instrument, symbol, side, amount, region]),
      h('div', { class: 'mk-trade-row' }, [
        h('button', { type: 'button', class: 'mk-tab', text: 'Trade intent', onclick: function () { intent('user'); } }),
        h('button', { type: 'button', class: 'mk-tab', text: 'Agent intent (within caps)', onclick: function () { intent('agent'); } }),
        approve, execute
      ]),
      say
    ]);
    bar.parentNode.insertBefore(tradePanel, bar.nextSibling);
    return tradePanel;
  }
  function boot() { build(); var t = 0, iv = setInterval(function () { build(); if (document.getElementById('pipelineSentiment') && document.getElementById('pipelineSentiment').dataset.mk || ++t > 60) clearInterval(iv); }, 500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.shdMarkets = { select: function (t) { var r = document.getElementById('pipelineSentiment'), b = document.querySelector('.mk-subtabs'); if (r && b) select(r, b, t); } };
})();
