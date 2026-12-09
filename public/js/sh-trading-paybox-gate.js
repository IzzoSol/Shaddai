/* ═══ SHADDAI TRADING → PAYBOX GATE (2026-12-08) ═══
 * The honest gate between a Markets/Chart trade ticket and any live
 * execution through a PayBox wallet.
 *
 * State of the world (verified 2026-12-08):
 *  - PayBox is NOT CONNECTED (paybox whoami: auth "none", canSign false).
 *  - Live execution is DISABLED until Izzo signs in to PayBox, connects
 *    the wallet, and approves. This module never enables it — even a
 *    connected + canSign + approved report stays LIVE · GATED here,
 *    because wiring a live order path is a separate, named decision.
 *  - Paper-first: a paper (SIM) fill may proceed only inside the agent
 *    mandate cap, on a quote that carries its source + timestamp and is
 *    no older than 60 seconds (ZEROX rule). Older, undated, unsourced,
 *    or unknown quotes are refused — fail-closed, with a receipt.
 *  - No sign-in attempt, no keys, no custody, no live order, no fake fill.
 *
 * Wiring into public/index.html is flagged for Izzo's review (receipt);
 * this slice ships the gate + harness only.
 * ════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (typeof window !== 'undefined' && window.shTradingPayboxGate) return;

  var MAX_QUOTE_AGE_SEC = 60;
  var MAX_CLOCK_SKEW_SEC = 5;

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function hash(str) { /* FNV-1a, receipt chaining only — not security */
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  /* Quote verdict: price + source + timestamp, age checked against `now`
   * (ms epoch; injectable for tests). Fail-closed on anything unknown. */
  function quoteVerdict(quote, now) {
    var at = fin(now) ? now : Date.now();
    if (!quote || !fin(quote.price) || quote.price <= 0) {
      return { ok: false, ageSec: null, reason: 'Quote price unknown — no trade (fail-closed).' };
    }
    if (typeof quote.source !== 'string' || !quote.source.trim()) {
      return { ok: false, ageSec: null, reason: 'Quote source unknown — no trade (fail-closed).' };
    }
    var t = Date.parse(quote.fetchedAt);
    if (!isFinite(t)) {
      return { ok: false, ageSec: null, reason: 'Quote timestamp unknown — no trade (fail-closed).' };
    }
    var ageSec = (at - t) / 1000;
    if (ageSec < -MAX_CLOCK_SKEW_SEC) {
      return { ok: false, ageSec: ageSec, reason: 'Quote timestamp is in the future — no trade (fail-closed).' };
    }
    if (ageSec > MAX_QUOTE_AGE_SEC) {
      return { ok: false, ageSec: ageSec, reason: 'Quote is ' + Math.floor(ageSec) + 's old (limit ' + MAX_QUOTE_AGE_SEC + 's) — stale quote refused.' };
    }
    return { ok: true, ageSec: Math.max(0, ageSec), reason: '' };
  }

  /* Live gate: always disabled in this slice. The label says why. */
  function liveGate(connection) {
    var connected = !!(connection && connection.connected === true);
    var canSign = !!(connection && connection.canSign === true);
    if (!connected) {
      return { enabled: false, connected: false, canSign: false, label: 'LIVE · PAYBOX NOT CONNECTED',
        reason: 'PayBox is not connected. Live execution stays disabled until Izzo signs in, connects the wallet, and approves.' };
    }
    if (!canSign) {
      return { enabled: false, connected: true, canSign: false, label: 'LIVE · GATED',
        reason: 'PayBox reports connected but cannot sign yet. Live execution stays disabled.' };
    }
    return { enabled: false, connected: true, canSign: true, label: 'LIVE · GATED',
      reason: 'Live execution is not wired in this slice. Enabling it needs Izzo\'s separate approval after PayBox login + connect.' };
  }

  /* Full ticket verdict. Paper may proceed only if every check passes;
   * live never proceeds here. Returns refusals so the ticket can show
   * exactly what blocked it, plus the receipt fields to record. */
  function evaluate(input) {
    input = input || {};
    var now = fin(input.now) ? input.now : Date.now();
    var refusals = [];
    var q = quoteVerdict(input.quote, now);
    if (!q.ok) refusals.push(q.reason);
    if (input.side !== 'long' && input.side !== 'short') refusals.push('Side must be long or short — no trade (fail-closed).');
    if (!fin(input.amountUsd) || input.amountUsd <= 0) refusals.push('Amount unknown — no trade (fail-closed).');
    var m = input.mandate;
    if (!m || !fin(m.maxSizeUsd) || m.maxSizeUsd < 0) refusals.push('Mandate cap unknown — no trade (fail-closed).');
    else if (m.killSwitch === true) refusals.push('Mandate kill-switch is ON — no trade.');
    else if (fin(input.amountUsd) && input.amountUsd > m.maxSizeUsd) {
      refusals.push('Amount $' + input.amountUsd + ' exceeds mandate max $' + m.maxSizeUsd + ' — refused.');
    }
    var live = liveGate(input.connection);
    return {
      paper: { allowed: refusals.length === 0, label: 'PAPER · SIM', refusals: refusals },
      live: live,
      quote: { ok: q.ok, ageSec: q.ageSec, maxAgeSec: MAX_QUOTE_AGE_SEC,
        source: input.quote && typeof input.quote.source === 'string' ? input.quote.source : '',
        fetchedAt: input.quote && typeof input.quote.fetchedAt === 'string' ? input.quote.fetchedAt : '',
        price: input.quote && fin(input.quote.price) ? input.quote.price : null,
        symbol: input.quote && typeof input.quote.symbol === 'string' ? input.quote.symbol : '' },
      evaluatedAt: new Date(now).toISOString()
    };
  }

  /* Receipt for a gate decision — paper fill, refusal, or live-blocked.
   * Hash-chained to `prev` when supplied. Never claims a live fill. */
  function receipt(verdict, input, prev) {
    input = input || {};
    var kind = verdict.paper.allowed ? 'PAPER-ALLOWED · SIM' : 'REFUSED';
    var body = [kind, input.agent || 'ZEROX', input.side || '?',
      verdict.quote.symbol || '?', String(input.amountUsd),
      verdict.quote.source || 'source unknown', verdict.quote.fetchedAt || 'time unknown',
      verdict.live.label, verdict.evaluatedAt, prev || 'genesis'].join('|');
    return {
      kind: kind, agent: input.agent || 'ZEROX', side: input.side || null,
      symbol: verdict.quote.symbol || null, amountUsd: fin(input.amountUsd) ? input.amountUsd : null,
      quoteSource: verdict.quote.source || null, quoteAt: verdict.quote.fetchedAt || null,
      quoteAgeSec: verdict.quote.ageSec, liveLabel: verdict.live.label,
      detail: verdict.paper.allowed
        ? 'Paper (SIM) only; live not executed — ' + verdict.live.reason
        : verdict.paper.refusals.join(' '),
      at: verdict.evaluatedAt, prev: prev || 'genesis', hash: hash(body)
    };
  }

  /* ── Surface ──────────────────────────────────────────────────────────
   * Medallion treatment matching the chart ticket / dashboard icon set:
   * gold rim, emerald neon, engraved depth. PAPER · SIM and the live
   * state are on the surface at all times; the live button is disabled. */
  function css() {
    return '' +
      '.shpg{position:relative;border:1px solid rgba(201,168,106,.72);border-radius:14px;overflow:hidden;color:#f2ecd8;' +
        'background:radial-gradient(900px 320px at 18% -80px,rgba(31,157,32,.20),transparent 60%),linear-gradient(180deg,#0b1410,#050907);' +
        'box-shadow:0 0 0 1px rgba(0,229,160,.16),inset 0 0 0 1px rgba(192,197,207,.16),inset 0 1px 0 rgba(255,233,168,.22),0 18px 44px rgba(0,0,0,.55);' +
        'font-family:Rajdhani,system-ui,sans-serif;padding:16px 18px}' +
      '.shpg:before{content:"";position:absolute;inset:5px;border:1px solid rgba(201,168,106,.20);border-radius:10px;pointer-events:none}' +
      '.shpg-head{display:flex;align-items:center;gap:13px;flex-wrap:wrap}' +
      '.shpg-medal{width:48px;height:48px;flex:0 0 48px;border-radius:50%;display:grid;place-items:center;color:#ffe9a8;' +
        'background:radial-gradient(circle at 35% 28%,#33523e,#0b1410 62%,#030604);border:2px solid #c9a86a;' +
        'box-shadow:0 0 0 2px #0b1410,0 0 0 3px rgba(192,197,207,.65),0 0 18px rgba(0,229,160,.42),inset 0 0 14px rgba(0,229,160,.28)}' +
      '.shpg-medal svg{width:27px;height:27px;filter:drop-shadow(0 1px 2px #000)}' +
      '.shpg-title{font-size:16px;font-weight:800;letter-spacing:.16em;color:#f7efcf;text-shadow:0 1px 0 #000}' +
      '.shpg-sub{font-size:11.5px;color:#b9c4b4;letter-spacing:.04em;margin-top:1px}' +
      '.shpg-chips{display:flex;gap:7px;flex-wrap:wrap;margin-left:auto}' +
      '.shpg-chip{border-radius:999px;padding:4px 10px;font-size:9.5px;font-weight:800;letter-spacing:.11em;border:1px solid rgba(201,168,106,.65);color:#ffe9a8;background:linear-gradient(180deg,rgba(201,168,106,.16),rgba(0,0,0,.28));box-shadow:inset 0 0 0 1px rgba(192,197,207,.18)}' +
      '.shpg-chip.paper{border-color:rgba(0,229,160,.72);color:#7dffcf;box-shadow:0 0 12px rgba(0,229,160,.18),inset 0 0 0 1px rgba(192,197,207,.14)}' +
      '.shpg-chip.off{border-color:rgba(255,183,112,.72);color:#ffc38f}' +
      '.shpg-rows{margin-top:14px;display:grid;gap:7px;font-size:13px}' +
      '.shpg-row{display:flex;justify-content:space-between;gap:16px;border-bottom:1px solid rgba(201,168,106,.14);padding-bottom:6px}' +
      '.shpg-row span{color:#b9c4b4;letter-spacing:.06em}.shpg-row b{color:#f7efcf;text-align:right}' +
      '.shpg-note{margin-top:12px;font-size:12.5px;line-height:1.45;color:#ffe2c4;border:1px solid rgba(255,183,112,.45);border-radius:10px;padding:10px 12px;background:linear-gradient(160deg,rgba(255,183,112,.08),rgba(0,0,0,.28))}' +
      '.shpg-note.good{color:#c9ffe9;border-color:rgba(0,229,160,.48)}' +
      '.shpg-live{margin-top:13px;width:100%;min-height:44px;border-radius:10px;font:800 13px Rajdhani,system-ui,sans-serif;letter-spacing:.13em;' +
        'border:1px solid rgba(192,197,207,.38);background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(0,0,0,.34));color:#8d968a;cursor:not-allowed;box-shadow:inset 0 1px 0 rgba(255,255,255,.10)}';
  }

  function render(el, verdict, input) {
    if (!el || !verdict) return;
    input = input || {};
    var age = verdict.quote.ageSec == null ? 'unknown' : Math.floor(verdict.quote.ageSec) + 's (limit ' + MAX_QUOTE_AGE_SEC + 's)';
    var note = verdict.paper.allowed
      ? '<div class="shpg-note good">Paper (SIM) may proceed inside the mandate. ' + esc(verdict.live.reason) + '</div>'
      : '<div class="shpg-note">' + esc(verdict.paper.refusals.join(' ')) + '</div>';
    el.innerHTML =
      '<style>' + css() + '</style>' +
      '<section class="shpg" aria-label="Trading to PayBox gate">' +
        '<div class="shpg-head">' +
          '<div class="shpg-medal" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="M9.5 12l2 2 3.5-4"/></svg></div>' +
          '<div><div class="shpg-title">TRADING → PAYBOX GATE</div>' +
          '<div class="shpg-sub">Agent executes via PayBox wallet — only after login, connect, and approval</div></div>' +
          '<div class="shpg-chips"><span class="shpg-chip paper">PAPER · SIM</span>' +
          '<span class="shpg-chip off">' + esc(verdict.live.label) + '</span></div>' +
        '</div>' +
        '<div class="shpg-rows">' +
          '<div class="shpg-row"><span>Ticket</span><b>' + esc((input.agent || 'ZEROX') + ' ' + (input.side || '?') + ' ' + (verdict.quote.symbol || '?') + ' · $' + (fin(input.amountUsd) ? input.amountUsd : '—')) + '</b></div>' +
          '<div class="shpg-row"><span>Quote</span><b>' + esc((verdict.quote.source || 'source unknown') + ' · ' + (verdict.quote.fetchedAt || 'time unknown')) + '</b></div>' +
          '<div class="shpg-row"><span>Quote age</span><b>' + esc(age) + '</b></div>' +
          '<div class="shpg-row"><span>Mandate cap</span><b>' + esc(input.mandate && fin(input.mandate.maxSizeUsd) ? '$' + input.mandate.maxSizeUsd : 'unknown') + '</b></div>' +
          '<div class="shpg-row"><span>PayBox wallet</span><b>' + esc(verdict.live.connected ? 'connected (live still gated)' : 'not connected') + '</b></div>' +
        '</div>' + note +
        '<button type="button" class="shpg-live" data-shpg-live disabled>' + esc(verdict.live.label) + ' — LIVE EXECUTION DISABLED</button>' +
      '</section>';
  }

  var api = { MAX_QUOTE_AGE_SEC: MAX_QUOTE_AGE_SEC, quoteVerdict: quoteVerdict,
    liveGate: liveGate, evaluate: evaluate, receipt: receipt, render: render };
  if (typeof window !== 'undefined') window.shTradingPayboxGate = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
