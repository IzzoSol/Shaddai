/* SHADDAI onboarding wizard slice 2 (SIM / local) — UI over onboarding-wizard-core.js.
   First-run journey: sign in -> key/free lane -> model -> import/forge -> skills ->
   first workflow -> receipt. SIM-gated: opens only via SHD_WIZARD2.open(),
   ?wizard2=1, or localStorage shd_wiz2_preview=1. Never stores key material. */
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
    sign_in_required: 'Sign in, or continue as guest, to proceed.',
    lane_required: 'Pick a lane to continue.',
    key_required: 'Validate a key first — or skip to the free lane.',
    model_required: 'Pick a model to continue.',
    model_not_in_lane: 'That model is not available in your lane.',
    agent_required: 'Choose import, forge, or the council.',
    import_preview_required: 'Paste your bot profile to preview it — or forge a new agent instead.',
    import_name_required: 'Give your imported agent a name.',
    forge_name_required: 'Give your forged agent a name.',
    forge_sign_in_required: 'Sign in before forging — guests can browse, but Forge saves need your account.',
    lead_required: 'Pick a council lead.',
    skills_required: 'Pick at least one skill — or choose "No skills yet".',
    workflow_required: 'Pick a first workflow — or skip for now.'
  };
  var SUBS = {
    signin: 'Your office, your council, your rules. First, confirm who is commanding.',
    lane: 'Agents need a brain. Bring a free key, ride the free lane, or run private on your own machine.',
    model: 'This becomes your default model. Change it any time in Settings.',
    agent: 'Bring a bot you already have, forge a new one, or start with the council of seven.',
    skills: 'Starter skills unlock actions for your agents. Add more any time.',
    workflow: 'Run one small workflow now so your office proves itself on day one.',
    receipt: 'Everything you chose, on one receipt. Nothing here was charged or sent anywhere.'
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

  function tiles(items, attr, selected, extra) {
    return '<div class="wz2-tiles">' + items.map(function (it) {
      var on = typeof selected === 'function' ? selected(it) : selected === it.id;
      return '<button type="button" class="wz2-tile' + (on ? ' on' : '') + '" data-' + attr + '="' + esc(it.id) + '"' +
        (extra ? ' aria-pressed="' + (on ? 'true' : 'false') + '"' : '') + '>' +
        (it.tag ? '<span class="wz2-tag">' + esc(it.tag) + '</span>' : '') +
        '<b>' + esc(it.name) + '</b><small>' + esc(it.blurb || it.note || '') + '</small></button>';
    }).join('') + '</div>';
  }

  function stepHtml() {
    var id = C.STEPS[state.step].id, h = '';
    if (id === 'signin') {
      var status = state.auth === 'signed-in' ? 'Signed in — your office is yours.'
        : state.auth === 'guest' ? 'Guest mode — look around freely; saving needs an account.'
        : 'Not signed in yet.';
      h += '<p class="wz2-msg ok">' + esc(status) + '</p>';
      var who = LS.get('shd_displayName') || LS.get('shd_email') || state.displayName || '';
      if (state.auth === 'signed-in') h += '<p class="wz2-note">Signed in' + (who ? ' as <b>' + esc(who) + '</b>' : '') + '. Your agents, Forge saves, PayBox wallet, workflows, gallery and library stay attached to this account.</p>';
      else h += '<p class="wz2-note">Sign-in is the key to the whole flow: dashboard → Forge → skills → workflow → receipt. Guests can look around, but the Forge stays locked until you sign in.</p>';
      h += '<label class="wz2-field"><span>Your name or alias</span><input class="wz2-input" data-field="displayName" type="text" maxlength="40" autocomplete="off" value="' + esc(state.displayName) + '" placeholder="e.g. Izzo"></label>';
      if (state.auth === 'signed-out') {
        h += '<div class="wz2-row"><button type="button" class="wz2-btn pri" data-act="open-gate">Open sign-in</button>' +
          '<button type="button" class="wz2-btn" data-act="guest">Continue as guest</button></div>' +
          '<p class="wz2-note">Guest mode is a look-around lane. Your receipt will say guest, honestly — and Forge entry will ask you to sign in first.</p>';
      }
    } else if (id === 'lane') {
      h += tiles(C.LANES, 'lane', state.lane);
      if (state.lane === 'byok') {
        var provs = C.PROVIDERS.filter(function (p) { return p.keyPrefix !== null; });
        h += tiles(provs, 'provider', state.provider);
        var p = provs.filter(function (x) { return x.id === state.provider; })[0] || provs[0];
        h += '<label class="wz2-field"><span>' + esc(p.name) + ' key</span><input class="wz2-input" id="wz2Key" type="password" autocomplete="off" spellcheck="false" placeholder="' + esc(p.keyPrefix || 'paste key') + '…"></label>' +
          '<div class="wz2-row"><button type="button" class="wz2-btn pri" data-act="validate-key">Validate key</button>' +
          '<a class="wz2-btn" style="display:inline-flex;align-items:center;text-decoration:none" href="' + esc(p.link) + '" target="_blank" rel="noopener noreferrer">Get a free key</a></div>' +
          '<p class="wz2-note">SIM check: the key is format-checked on this device and discarded. It is never stored or sent by this wizard.</p>';
      } else if (state.lane === 'local') {
        h += '<p class="wz2-note">Install Ollama, run <b>ollama run llama3.2</b>, and SHADDAI finds it automatically. No key, no cloud.</p>';
      } else if (state.lane === 'free') {
        h += '<p class="wz2-note">Free lane is capped in this SIM. Connect a key any time to lift the cap — chat on your own key is never metered.</p>';
      }
      h += '<div class="wz2-row"><button type="button" class="wz2-btn" data-act="skip-lane">Skip — use the free lane</button></div>';
    } else if (id === 'model') {
      var models = C.modelsFor(state);
      h += models.length ? tiles(models, 'model', state.model)
        : '<p class="wz2-msg err">No models in this lane yet — go back and pick a lane.</p>';
    } else if (id === 'agent') {
      h += tiles([
        { id: 'import', name: 'Import my bot', blurb: 'Muse, Grok, or another bot you already use' },
        { id: 'forge', name: 'Forge a new agent', blurb: 'Name it now, shape it in the Forge' },
        { id: 'council', name: 'Start with the council', blurb: 'The seven, ready out of the box' }
      ], 'mode', state.agentMode);
      if (state.agentMode === 'import') {
        h += '<label class="wz2-field"><span>Paste your bot profile (name, role, instructions)</span>' +
          '<textarea class="wz2-textarea" id="wz2Paste" rows="5" autocomplete="off" spellcheck="false" placeholder="Name: Field Bot&#10;Role: Research helper&#10;Instructions: Dig up sources and draft memos"></textarea></label>' +
          '<div class="wz2-row"><button type="button" class="wz2-btn pri" data-act="preview-import">Preview import (SIM)</button></div>' +
          '<p class="wz2-note">SIM preview only: the paste is parsed on this device into a draft card and never stored or sent. Credentials never transfer — credential-like text is removed before parsing.</p>';
        if (state.importNotice) h += '<p class="wz2-msg err">' + esc(state.importNotice) + '</p>';
        if (state.importPreview) {
          var pv = state.importPreview;
          var skillNames = pv.skillsSuggested.map(function (id) {
            var pack = C.SKILL_PACKS.filter(function (p) { return p.id === id; })[0];
            return pack ? pack.name : id;
          });
          h += '<div class="wz2-card" id="wz2ImportCard"><span class="wz2-tag">DRAFT · paste-SIM</span>' +
            '<b>' + esc(state.agentName || pv.name) + '</b>' +
            (pv.roleSummary ? '<small>' + esc(pv.roleSummary) + '</small>' : '') +
            '<small>Suggested skills: ' + esc(skillNames.length ? skillNames.join(', ') : 'none detected') + '</small>' +
            (pv.stripped ? '<small>Credential-like text was removed and never stored.</small>' : '') + '</div>' +
            '<label class="wz2-field"><span>Agent name</span><input class="wz2-input" data-field="agentName" type="text" maxlength="40" value="' + esc(state.agentName) + '"></label>' +
            (pv.skillsSuggested.length ? '<div class="wz2-row"><button type="button" class="wz2-btn" data-act="apply-import-skills">Use suggested skills</button></div>' : '');
        }
      } else if (state.agentMode === 'forge') {
        h += '<label class="wz2-field"><span>Agent name</span><input class="wz2-input" data-field="agentName" type="text" maxlength="40" value="' + esc(state.agentName) + '" placeholder="e.g. Scout"></label>' +
          '<p class="wz2-note">' + (state.auth === 'signed-in' ? 'This name is carried into the dashboard on your receipt. Open the Forge from the dashboard whenever you are ready to give it skills, a body, a job and a PayBox wallet.' : 'Sign in first: Forge entry checks your account before anything can be created or saved.') + '</p>';
      }
      h += '<div class="wz2-field"><span>Council lead</span>' +
        tiles(C.COUNCIL.map(function (n) { return { id: n, name: n, blurb: n === 'SHADDAI' ? 'Commander' : '' }; }), 'lead', state.lead) + '</div>';
    } else if (id === 'skills') {
      h += tiles(C.SKILL_PACKS, 'skill', function (it) { return state.skills.indexOf(it.id) > -1; }, true);
      h += '<div class="wz2-row"><button type="button" class="wz2-btn" data-act="skip-skills">No skills yet</button></div>';
    } else if (id === 'workflow') {
      h += tiles(C.WORKFLOWS, 'workflow', state.workflow);
      var model = C.MODELS.filter(function (m) { return m.id === state.model; })[0];
      h += '<p class="wz2-note">Runs as <b>' + esc(state.agentMode === 'council' ? state.lead : (state.agentName || state.lead)) + '</b> on <b>' +
        esc(model ? model.name : 'your model') + '</b> with ' + (state.skills.length ? esc(state.skills.join(', ')) : 'no starter skills') + '.</p>';
      h += '<div class="wz2-row"><button type="button" class="wz2-btn pri" data-act="run"' + (state.workflow ? '' : ' disabled') + '>Run first workflow (SIM)</button>' +
        '<button type="button" class="wz2-btn" data-act="skip-workflow">Skip for now</button></div>';
      if (state.workflowRun) {
        h += '<div class="wz2-run" id="wz2Run">' + state.workflowRun.lines.map(function (l) { return '<div>✓ ' + esc(l) + '</div>'; }).join('') + '</div>';
      }
    } else if (id === 'receipt') {
      var r = C.buildReceipt(state, new Date().toISOString());
      if (!receiptSaved) { LS.set('shd_wiz2_receipt', JSON.stringify(r)); receiptSaved = true; }
      var rows = [
        ['Auth', r.auth], ['Lane', r.lane + (r.laneSkipped ? ' (skipped to free)' : '')],
        ['Provider', r.provider || '—'], ['Key', r.keyPresent ? 'present (SIM vault bridge \u2014 value never stored)' : 'none'],
        ['Model', r.model || '—'], ['Agent', (r.agent.mode || '—') + ' · ' + (r.agent.name || '—')],
        ['Import', r.agent.importPreview
          ? 'paste-SIM draft · suggested: ' + (r.agent.importPreview.skillsSuggested.join(', ') || 'none') + (r.agent.importPreview.stripped ? ' · credentials removed' : '')
          : '—'],
        ['Lead', r.agent.lead], ['Skills', r.skillsSkipped ? 'none yet (skipped)' : (r.skills.join(', ') || '—')],
        ['Workflow', r.workflowSkipped ? 'skipped' : (r.workflow || '—')],
        ['Run', r.workflowRun || 'not run'], ['Checksum', r.checksum], ['Live proof', r.liveProof]
      ];
      h += '<div class="wz2-receipt" id="wz2Receipt">' + rows.map(function (row) {
        return '<div class="r"><span class="k">' + esc(row[0]) + '</span><span class="v">' + esc(row[1]) + '</span></div>';
      }).join('') + '</div>';
      h += '<div class="wz2-row"><button type="button" class="wz2-btn gold" data-act="download">Download receipt JSON</button>' +
        '<button type="button" class="wz2-btn pri" data-dest="dash">Enter dashboard</button></div>' +
        '<p class="wz2-note">Setup ends here — you enter with your picked agent. The Forge and Automation are in the dashboard whenever you are ready.</p>';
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
    next.hidden = step.id === 'receipt';
    next.textContent = step.id === 'workflow' ? 'See my receipt' : 'Next';
    var gate = C.canAdvance(state), gEl = overlay.querySelector('.wz2-gate');
    gEl.textContent = gate.ok ? '← → keys work too' : (GATE_COPY[gate.reason] || 'Finish this step to continue.');
    gEl.classList.toggle('ok', gate.ok);
  }

  function goNext() {
    var r = C.next(state);
    if (!r.ok) { uiMsg = { cls: 'err', text: GATE_COPY[r.reason] || 'Finish this step to continue.' }; render(); return; }
    uiMsg = null; render();
  }
  function goBack() { C.back(state); uiMsg = null; render(); }

  function finish(dest) {
    if (dest === 'forge' && state.auth !== 'signed-in') {
      uiMsg = { cls: 'err', text: GATE_COPY.forge_sign_in_required };
      state.step = 0;
      render();
      if (window.shdGate && window.shdGate.show) window.shdGate.show();
      return;
    }
    state.destination = dest;
    LS.set('shd_wiz2_receipt', JSON.stringify(C.buildReceipt(state, new Date().toISOString())));
    LS.set('shd_onboarding_handoff', JSON.stringify({
      auth: state.auth, displayName: state.displayName || '', lane: state.lane, provider: state.provider,
      model: state.model, agentMode: state.agentMode, agentName: state.agentName || '', lead: state.lead,
      skills: state.skills || [], workflow: state.workflow || null, destination: dest
    }));
    if (state.displayName) LS.set('shd_name', state.displayName);
    close();
    try { if (typeof showView === 'function') showView(dest); } catch (e) {}
  }

  function onClick(e) {
    var t = e.target.closest('[data-lane],[data-provider],[data-model],[data-mode],[data-lead],[data-skill],[data-workflow],[data-act],[data-dest],[data-nav],.wz2-close');
    if (!t) return;
    if (t.classList.contains('wz2-close')) { close(); return; }
    if (t.dataset.nav === 'next') { goNext(); return; }
    if (t.dataset.nav === 'back') { goBack(); return; }
    if (t.dataset.dest) { finish(t.dataset.dest); return; }
    if (t.dataset.lane) { C.chooseLane(state, t.dataset.lane, state.provider); uiMsg = null; render(); return; }
    if (t.dataset.provider) {
      var prev = state.provider;
      C.chooseLane(state, 'byok', t.dataset.provider);
      if (prev !== t.dataset.provider) { state.keyPresent = false; state.vault = null; }
      uiMsg = null; render(); return;
    }
    if (t.dataset.model) { state.model = t.dataset.model; render(); return; }
    if (t.dataset.mode) { C.chooseAgentMode(state, t.dataset.mode); uiMsg = null; render(); return; }
    if (t.dataset.lead) { state.lead = t.dataset.lead; render(); return; }
    if (t.dataset.skill) {
      var i = state.skills.indexOf(t.dataset.skill);
      if (i > -1) state.skills.splice(i, 1); else state.skills.push(t.dataset.skill);
      state.skillsSkipped = false; render(); return;
    }
    if (t.dataset.workflow) { state.workflow = t.dataset.workflow; state.workflowSkipped = false; state.workflowRun = null; render(); return; }
    var act = t.dataset.act;
    if (act === 'guest') { state.auth = 'guest'; try { sessionStorage.setItem('shd_guest', '1'); } catch (err) {} render(); }
    else if (act === 'open-gate') {
      close();
      try { if (window.SHD_AUTH && typeof window.SHD_AUTH.open === 'function') window.SHD_AUTH.open(); } catch (err) {}
    }
    else if (act === 'skip-lane') { C.skipLaneToFree(state); uiMsg = { cls: 'ok', text: 'Free lane selected — recorded as skipped on your receipt.' }; render(); }
    else if (act === 'validate-key') {
      var inp = overlay.querySelector('#wz2Key');
      var v = C.simVaultBridge(state, state.provider || 'groq', inp ? inp.value : '', new Date().toISOString());
      if (inp) inp.value = '';
      uiMsg = v.ok ? { cls: 'ok', text: 'Key format accepted — SIM vault bridge recorded presence only (value discarded, never stored).' }
        : { cls: 'err', text: 'That key does not look right (' + v.error.replace(/_/g, ' ') + '). Check and retry.' };
      render();
    }
    else if (act === 'preview-import') {
      var paste = overlay.querySelector('#wz2Paste');
      var pv = C.previewImportPaste(state, paste ? paste.value : '', new Date().toISOString());
      if (paste) paste.value = '';
      uiMsg = pv.ok ? { cls: 'ok', text: 'Draft card ready (paste-SIM) — review it, then continue.' }
        : { cls: 'err', text: state.importNotice || 'That paste could not be previewed.' };
      render();
    }
    else if (act === 'apply-import-skills') {
      if (state.importPreview) { state.skills = state.importPreview.skillsSuggested.slice(); state.skillsSkipped = false; }
      uiMsg = { cls: 'ok', text: 'Suggested skills selected — adjust them on the next step.' };
      render();
    }
    else if (act === 'skip-skills') { C.skipSkills(state); render(); }
    else if (act === 'skip-workflow') { C.skipWorkflow(state); render(); }
    else if (act === 'run') {
      var r = C.runWorkflowSim(state);
      uiMsg = r.ok ? { cls: 'ok', text: 'SIM run complete — no live model was called.' } : { cls: 'err', text: 'Pick a workflow first.' };
      render();
    }
    else if (act === 'download') {
      var blob = new Blob([JSON.stringify(C.buildReceipt(state, new Date().toISOString()), null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'shaddai-onboarding-receipt.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    }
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
        '<button type="button" class="wz2-btn pri" data-nav="next">Next</button></div></div>';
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
