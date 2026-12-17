/* SHADDAI onboarding wizard (SIM / local) — UI over onboarding-wizard-core.js.
   Simple 3-step first run (Izzo 2026-12-16):
     1. Forge your agent   2. Add a PayBox wallet if you want (skippable)
     3. Continue
   Users get ALL seven council agents — no choose/pick-your-agent step,
   no gate codes, no wallet addresses shown. SIM-gated: opens only via
   SHD_WIZARD2.open(), ?wizard2=1, or localStorage shd_wiz2_preview=1.
   Never stores key or wallet material; PayBox approval stays in PayBox. */
(function () {
  'use strict';
  var C = window.SHD_WIZARD_CORE;
  if (!C) return;
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var LS = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var GATE_COPY = {
    forge_name_required: 'Give your agent a name — that is the only required bit.'
  };
  var SUBS = {
    forge: 'Name your agent. All seven council agents — SHADDAI, ZEROX, ORACLE, NEXUS, TURTLE, QUILL, PIKADON — are already yours. There is no agent to pick.',
    paybox: 'Optional. Add a PayBox wallet now, or skip it and add one later from Wallet / PayBox. Nothing is charged here, and approval always stays in your own PayBox.',
    continue: 'That is it. Forge, wallet and everything else live in your dashboard whenever you want them.'
  };

  var state = null, overlay = null, uiMsg = null, receiptSaved = false;

  function detectAuth() {
    var mock = window.SHD_WIZ2_MOCK;
    if (mock && mock.auth) return mock.auth;
    var guest = false;
    try { guest = sessionStorage.getItem('shd_guest') === '1'; } catch (e) {}
    if (LS.get('shd_signed_in') === '1') return 'signed-in';
    if (guest) return 'guest';
    return 'signed-out';
  }

  function stepHtml() {
    var id = C.STEPS[state.step].id, h = '';
    if (id === 'forge') {
      h += '<label class="wz2-field"><span>Your agent\'s name</span>' +
        '<input class="wz2-input" data-field="agentName" type="text" maxlength="40" autocomplete="off" value="' + esc(state.agentName) + '" placeholder="e.g. Scout"></label>' +
        '<p class="wz2-note">This name is carried into the Forge on your receipt. Shape its job, skills and body there — saving in the Forge attaches to your account.</p>' +
        '<p class="wz2-note">All seven council agents are yours from the start. No need to pick one, ever.</p>';
    } else if (id === 'paybox') {
      h += '<div class="wz2-row">' +
        '<button type="button" class="wz2-btn pri" data-paybox="add">Add PayBox wallet</button>' +
        '<button type="button" class="wz2-btn" data-paybox="skipped">Skip for now</button></div>' +
        '<p class="wz2-note">' + (state.paybox === 'add'
          ? 'Good — Wallet / PayBox opens when you continue, and you approve everything inside your own PayBox. SHADDAI never holds your keys or your money.'
          : state.paybox === 'skipped'
            ? 'Skipped. You can add a PayBox wallet any time from Wallet / PayBox in the dashboard.'
            : 'Either way is fine. Skipping changes nothing else about your setup.') + '</p>';
    } else if (id === 'continue') {
      var r = C.buildReceipt(state, new Date().toISOString());
      if (!receiptSaved) { LS.set('shd_wiz2_receipt', JSON.stringify(r)); receiptSaved = true; }
      var rows = [
        ['Your agent', state.agentName || '—'],
        ['Council agents', 'all seven granted'],
        ['PayBox wallet', state.paybox === 'add' ? 'add it in Wallet / PayBox' : 'skipped — add it any time'],
        ['Checksum', r.checksum], ['Live proof', r.liveProof]
      ];
      h += '<div class="wz2-receipt" id="wz2Receipt">' + rows.map(function (row) {
        return '<div class="r"><span class="k">' + esc(row[0]) + '</span><span class="v">' + esc(row[1]) + '</span></div>';
      }).join('') + '</div>';
      h += '<div class="wz2-row"><button type="button" class="wz2-btn pri" data-dest="dash">Continue to dashboard</button>' +
        '<button type="button" class="wz2-btn" data-dest="forge">Open the Forge</button>' +
        (state.paybox === 'add' ? '<button type="button" class="wz2-btn" data-dest="wallet">Wallet / PayBox</button>' : '') + '</div>';
    }
    if (uiMsg) h += '<p class="wz2-msg ' + uiMsg.cls + '">' + esc(uiMsg.text) + '</p>';
    return h;
  }

  function render() {
    if (!overlay) return;
    var step = C.STEPS[state.step];
    overlay.querySelectorAll('.wz2-node').forEach(function (n, i) {
      n.classList.toggle('on', i === state.step);
      n.classList.toggle('done', i < state.step);
    });
    overlay.querySelector('.wz2-kicker').textContent = step.kicker;
    overlay.querySelector('.wz2-title').textContent = step.title;
    overlay.querySelector('.wz2-sub').textContent = SUBS[step.id] || '';
    overlay.querySelector('.wz2-content').innerHTML = stepHtml();
    var back = overlay.querySelector('[data-nav="back"]'), next = overlay.querySelector('[data-nav="next"]');
    back.hidden = state.step === 0;
    next.hidden = step.id === 'continue';
    next.textContent = step.id === 'paybox' && state.paybox !== 'add' ? 'Skip & continue' : 'Continue';
    var gate = C.canAdvance(state), gEl = overlay.querySelector('.wz2-gate');
    gEl.textContent = gate.ok ? '← → keys work too' : (GATE_COPY[gate.reason] || 'Finish this step to continue.');
    gEl.classList.toggle('ok', gate.ok);
  }

  function goNext() {
    // Leaving PayBox untouched counts as skipping it — never a gate.
    if (C.STEPS[state.step].id === 'paybox' && state.paybox === 'undecided') C.skipPaybox(state);
    var r = C.next(state);
    if (!r.ok) { uiMsg = { cls: 'err', text: GATE_COPY[r.reason] || 'Finish this step to continue.' }; render(); return; }
    uiMsg = null; render();
  }
  function goBack() { C.back(state); uiMsg = null; render(); }

  function finish(dest) {
    state.destination = dest;
    LS.set('shd_wiz2_receipt', JSON.stringify(C.buildReceipt(state, new Date().toISOString())));
    LS.set('shd_onboarding_handoff', JSON.stringify({
      auth: state.auth, displayName: state.displayName || '',
      agentMode: 'forge', agentName: state.agentName || '',
      agentsGranted: C.COUNCIL.slice(), paybox: state.paybox, destination: dest
    }));
    LS.set('shaddai_onboarded', '1');
    close();
    try { if (typeof showView === 'function') showView(dest); } catch (e) {}
  }

  function onClick(e) {
    var t = e.target.closest('[data-paybox],[data-dest],[data-nav],.wz2-close');
    if (!t) return;
    if (t.classList.contains('wz2-close')) { close(); return; }
    if (t.dataset.nav === 'next') { goNext(); return; }
    if (t.dataset.nav === 'back') { goBack(); return; }
    if (t.dataset.dest) { finish(t.dataset.dest); return; }
    if (t.dataset.paybox) { C.setPaybox(state, t.dataset.paybox); uiMsg = null; render(); return; }
  }

  function onInput(e) {
    var f = e.target.closest('[data-field]');
    if (!f) return;
    state[f.dataset.field] = f.value;
    var gate = C.canAdvance(state), gEl = overlay.querySelector('.wz2-gate');
    if (gEl) { gEl.textContent = gate.ok ? '← → keys work too' : (GATE_COPY[gate.reason] || ''); gEl.classList.toggle('ok', gate.ok); }
  }

  function onKey(e) {
    if (!overlay) return;
    var tag = (e.target.tagName || '').toLowerCase(), typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if (e.key === 'Escape') close();
    else if (!typing && e.key === 'ArrowRight') goNext();
    else if (!typing && e.key === 'ArrowLeft') goBack();
  }

  function open() {
    try {
      if (overlay) return;
      state = C.createState({ auth: detectAuth(), displayName: (window.SHD_WIZ2_MOCK && window.SHD_WIZ2_MOCK.displayName) || LS.get('shd_name') || '' });
      uiMsg = null; receiptSaved = false;
      overlay = document.createElement('div');
      overlay.className = 'wz2-overlay';
      overlay.innerHTML = '<div class="wz2-panel" role="dialog" aria-modal="true" aria-label="SHADDAI setup wizard">' +
        '<div class="wz2-head"><div class="wz2-brand">SHADDAI<i>SETUP</i></div><span class="wz2-sim">SIM</span>' +
        '<button type="button" class="wz2-close" aria-label="Close setup">×</button></div>' +
        '<div class="wz2-rail">' + C.STEPS.map(function (s) { return '<div class="wz2-node">' + esc(s.rail) + '</div>'; }).join('') + '</div>' +
        '<div class="wz2-body"><div class="wz2-kicker"></div><h2 class="wz2-title"></h2><p class="wz2-sub"></p><div class="wz2-content"></div></div>' +
        '<div class="wz2-foot"><button type="button" class="wz2-btn" data-nav="back">Back</button><span class="wz2-gate ok"></span>' +
        '<button type="button" class="wz2-btn pri" data-nav="next">Continue</button></div></div>';
      document.body.appendChild(overlay);
      overlay.addEventListener('click', onClick);
      overlay.addEventListener('input', onInput);
      overlay.addEventListener('change', onInput);
      document.addEventListener('keydown', onKey);
      render();
      var title = overlay.querySelector('.wz2-title');
      if (title) { title.setAttribute('tabindex', '-1'); if (!RM) title.focus({ preventScroll: true }); }
    } catch (e) { /* wizard must never break the dashboard */ }
  }

  function close() {
    if (overlay) { overlay.remove(); overlay = null; }
    document.removeEventListener('keydown', onKey);
  }

  window.SHD_WIZARD2 = { open: open, close: close, version: C.VERSION, state: function () { return state; } };

  function maybeAutoOpen() {
    var q = false;
    try { q = new URLSearchParams(location.search).get('wizard2') === '1'; } catch (e) {}
    if (q || LS.get('shd_wiz2_preview') === '1') open();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', maybeAutoOpen);
  else maybeAutoOpen();
})();
