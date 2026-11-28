/* ══════════════════════════════════════════════════════════════════
   SHADDAI — GOAL-FIRST ONBOARDING WIZARD (onboarding-wizard.js)
   Eight steps, saved per user on the server (/api/onboarding):
     1 who you are · 2 goal · 3 readiness · 4 recommended agents
     5 first agent (7 fields) · 6 connect existing agents · 7 first run · 8 next step
   Opens by itself for a signed-in person who has not finished it
   (once per browser session if dismissed). SHDOnboarding.open() reopens it.
   Self-contained, no deps. Theme: obsidian #06080b / emerald #00ff9c / gold #e8c45c.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  if (window.SHDOnboarding) return;

  var TITLES = ['', 'Who are you?', 'What do you want?', 'Quick readiness check', 'Your starting team',
                'Set up your first agent', 'Connect what you already have', 'Your first run', 'What comes next'];
  var opts = null, me = null, step = 1, root = null, busy = false, msg = '', runResult = '', draft = {};

  function hdr() {
    var h = { 'Accept': 'application/json', 'Content-Type': 'application/json' };
    try { if (window.SHD_AUTH && SHD_AUTH.token) h['Authorization'] = 'Bearer ' + SHD_AUTH.token; } catch (e) {}
    try { var u = localStorage.getItem('shd_userid'); if (u && u.indexOf('guest') !== 0 && u !== 'local') h['x-user-id'] = u; } catch (e) {}
    return h;
  }
  function api(path, method, body) {
    return fetch('/api/onboarding' + path, { method: method || 'GET', headers: hdr(), body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { j.__status = r.status; return j; }); });
  }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) for (var k in attrs) { if (k === 'text') n.textContent = attrs[k]; else if (k === 'class') n.className = attrs[k]; else if (k.slice(0, 2) === 'on') n[k] = attrs[k]; else n.setAttribute(k, attrs[k]); }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function css() {
    if (document.getElementById('shdObCss')) return;
    var s = document.createElement('style'); s.id = 'shdObCss';
    s.textContent =
      '#shdOb{position:fixed;inset:0;z-index:100080;display:grid;place-items:center;background:rgba(6,8,11,.92);backdrop-filter:blur(10px);font-family:"Chakra Petch","IBM Plex Mono",sans-serif;color:#e9fff5}' +
      '#shdOb .box{width:min(720px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;border:1px solid rgba(232,196,92,.4);border-radius:18px;background:linear-gradient(160deg,#0d1612,#06080b);padding:26px 26px 22px;box-shadow:0 0 70px rgba(0,255,156,.1)}' +
      '#shdOb .bar{display:flex;gap:5px;margin-bottom:18px}#shdOb .bar i{flex:1;height:4px;border-radius:3px;background:rgba(255,255,255,.1)}#shdOb .bar i.on{background:linear-gradient(90deg,#e8c45c,#00ff9c)}' +
      '#shdOb .kick{font:700 10px/1 "IBM Plex Mono",monospace;letter-spacing:.16em;text-transform:uppercase;color:#e8c45c;margin-bottom:8px}' +
      '#shdOb h2{font-size:24px;margin:0 0 6px;background:linear-gradient(90deg,#e8c45c,#00ff9c);-webkit-background-clip:text;background-clip:text;color:transparent}' +
      '#shdOb p.sub{color:#8fb3a4;font-size:13px;line-height:1.55;margin:0 0 16px}' +
      '#shdOb .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px;margin-bottom:14px}' +
      '#shdOb .card{border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px 14px;background:rgba(255,255,255,.03);cursor:pointer;text-align:left;color:inherit;font:inherit;font-size:13px}' +
      '#shdOb .card:hover{border-color:rgba(0,255,156,.5)}#shdOb .card.sel{border-color:#00ff9c;background:rgba(0,255,156,.08)}' +
      '#shdOb .card b{display:block;font-size:14px;margin-bottom:3px}#shdOb .card span{color:#8fb3a4;font-size:12px}' +
      '#shdOb label{display:block;font-size:12px;color:#8fb3a4;margin:12px 0 4px}' +
      '#shdOb input,#shdOb textarea,#shdOb select{width:100%;box-sizing:border-box;background:#0a110e;border:1px solid rgba(255,255,255,.16);border-radius:9px;color:#e9fff5;padding:9px 11px;font:inherit;font-size:13px}' +
      '#shdOb textarea{min-height:64px;resize:vertical}' +
      '#shdOb .q{margin-bottom:14px}#shdOb .q .t{font-size:13px;margin-bottom:6px}#shdOb .opts{display:flex;gap:8px;flex-wrap:wrap}' +
      '#shdOb .row{display:flex;gap:10px;justify-content:space-between;align-items:center;margin-top:18px;flex-wrap:wrap}' +
      '#shdOb button.go{font-weight:700;font-size:14px;padding:11px 22px;border-radius:10px;border:none;cursor:pointer;background:linear-gradient(100deg,#e8c45c,#00ff9c);color:#06080b}' +
      '#shdOb button.go[disabled]{opacity:.5;cursor:wait}' +
      '#shdOb button.ghost{background:none;border:1px solid rgba(232,196,92,.4);color:#8fb3a4;border-radius:10px;padding:10px 16px;cursor:pointer;font:inherit;font-size:13px}' +
      '#shdOb .err{color:#ff7a7a;font-size:12px;min-height:16px;margin-top:8px}' +
      '#shdOb .note{border-left:3px solid #e8c45c;background:rgba(232,196,92,.07);padding:10px 12px;border-radius:0 8px 8px 0;font-size:13px;line-height:1.5;margin:10px 0}' +
      '#shdOb pre{white-space:pre-wrap;background:#0a110e;border:1px solid rgba(255,255,255,.12);border-radius:9px;padding:11px;font-size:12px;max-height:220px;overflow:auto}' +
      '#shdOb .score{font-size:34px;font-weight:700;color:#00ff9c}';
    document.head.appendChild(s);
  }

  function setMsg(t) { msg = t || ''; var e = root && root.querySelector('.err'); if (e) e.textContent = msg; }

  function put(n, data, then) {
    if (busy) return; busy = true; render();
    api('/step/' + n, 'PUT', { data: data }).then(function (j) {
      busy = false;
      if (j.ok) { me = j; msg = ''; then ? then(j) : go(next(n)); }
      else { msg = j.error || Object.keys(j.errors || {}).map(function (k) { return k + ': ' + j.errors[k]; }).join(' · ') || 'Could not save'; render(); }
    }).catch(function () { busy = false; msg = 'Network problem — try again'; render(); });
  }
  function next(n) { return n + 1; }
  function go(n) { step = n; msg = ''; render(); }

  /* ── steps ─────────────────────────────────────────────────────── */
  function choiceGrid(map, current, onPick) {
    var g = el('div', { class: 'grid' });
    Object.keys(map).forEach(function (k) {
      g.appendChild(el('button', { class: 'card' + (current === k ? ' sel' : ''), type: 'button', onclick: function () { onPick(k); } },
        [el('b', { text: map[k].label }), map[k].work ? el('span', { text: map[k].work }) : null]));
    });
    return g;
  }

  function stepProfile(box) {
    var s = (me.state && me.state.profile) || {};
    box.appendChild(el('p', { class: 'sub', text: 'Tell us what you do so the first things you see fit your work.' }));
    box.appendChild(choiceGrid(opts.verticals, draft.vertical || s.vertical, function (k) { draft.vertical = k; render(); }));
    box.appendChild(el('label', { text: 'Your role (for example: owner, solo coach, team lead)' }));
    var inp = el('input', { maxlength: '60', value: draft.role || s.role || '' });
    inp.oninput = function () { draft.role = inp.value; };
    box.appendChild(inp);
    return function () { put(1, { vertical: draft.vertical || s.vertical, role: (draft.role !== undefined ? draft.role : s.role) || '' }); };
  }

  function stepGoal(box) {
    var s = (me.state && me.state.goal) || {};
    box.appendChild(el('p', { class: 'sub', text: 'Pick the one that matters most right now. You can change it later.' }));
    box.appendChild(choiceGrid(opts.goals, draft.goal || s.goal, function (k) { draft.goal = k; render(); }));
    return function () { put(2, { goal: draft.goal || s.goal }); };
  }

  function stepReadiness(box) {
    var s = (me.state && me.state.readiness) || {};
    var ans = draft.answers || (s.answers ? s.answers.slice() : [null, null, null, null, null]);
    draft.answers = ans;
    box.appendChild(el('p', { class: 'sub', text: 'Five quick questions. There are no wrong answers — this just sets the right pace.' }));
    opts.readinessQuestions.forEach(function (q, qi) {
      var row = el('div', { class: 'opts' });
      q.options.forEach(function (o, oi) {
        row.appendChild(el('button', { class: 'card' + (ans[qi] === oi ? ' sel' : ''), type: 'button', onclick: function () { ans[qi] = oi; render(); } }, [el('b', { text: o })]));
      });
      box.appendChild(el('div', { class: 'q' }, [el('div', { class: 't', text: (qi + 1) + '. ' + q.text }), row]));
    });
    return function () {
      if (ans.some(function (a) { return a === null; })) { msg = 'Answer all five to continue'; render(); return; }
      put(3, { answers: ans });
    };
  }

  function stepRecommend(box) {
    var rd = me.state.readiness, rec = me.recommendations;
    box.appendChild(el('div', { class: 'kick', text: 'Readiness' }));
    box.appendChild(el('div', { class: 'score', text: rd.score + ' / ' + rd.max }));
    box.appendChild(el('div', { class: 'note', text: rd.note }));
    box.appendChild(el('div', { class: 'kick', text: 'Agents we suggest for you' }));
    var g = el('div', { class: 'grid' });
    rec.agents.forEach(function (a) { g.appendChild(el('div', { class: 'card', style: 'cursor:default' }, [el('b', { text: a.agent }), el('span', { text: a.title + ' — ' + a.blurb })])); });
    box.appendChild(g);
    box.appendChild(el('div', { class: 'kick', text: 'Starter prompts (tap one to use it for your first run)' }));
    rec.starterPrompts.forEach(function (p) {
      box.appendChild(el('button', { class: 'card' + (draft.prompt === p ? ' sel' : ''), type: 'button', style: 'width:100%;margin-bottom:8px', onclick: function () { draft.prompt = p; render(); } }, [el('span', { text: p })]));
    });
    return function () { step = 5; msg = ''; render(); };
  }

  function stepAgent(box) {
    var s = (me.state && me.state.agent) || {};
    box.appendChild(el('p', { class: 'sub', text: 'These seven things are what only you can bring to an agent. Keep them short and plain.' }));
    var vals = {};
    opts.agentFields.forEach(function (f) {
      box.appendChild(el('label', { text: f.label + (f.required ? ' *' : '') }));
      var cur = (draft['f_' + f.key] !== undefined ? draft['f_' + f.key] : s[f.key]) || '';
      var inp;
      if (f.enum) {
        inp = el('select'); ['', ].concat(f.enum).forEach(function (o) { var op = el('option', { value: o, text: o || 'Choose…' }); if (o === cur) op.selected = true; inp.appendChild(op); });
        inp.onchange = function () { draft['f_' + f.key] = inp.value; };
      } else {
        inp = el('textarea', { maxlength: String(f.max) }); inp.value = cur;
        inp.oninput = function () { draft['f_' + f.key] = inp.value; };
      }
      box.appendChild(inp); vals[f.key] = inp;
    });
    if (!draft.f_vision && !s.vision && draft.prompt) { vals.vision.value = ''; }
    return function () {
      var out = {};
      opts.agentFields.forEach(function (f) { out[f.key] = vals[f.key].value; });
      put(5, out);
    };
  }

  function stepBridge(box) {
    box.appendChild(el('p', { class: 'sub', text: 'Optional. If you already use agents in Claude, Grok or elsewhere, SHADDAI can see which ones are reachable. We never store your keys here — connect them from Settings when you are ready.' }));
    var s = (me.state && me.state.bridge) || {};
    var inp = el('input', { placeholder: 'Names of agents you already use, separated by commas (optional)', value: (s.linkedAgents || []).join(', ') });
    box.appendChild(inp);
    var skip = el('button', { class: 'ghost', type: 'button', onclick: function () { put(6, { skipped: true, linkedAgents: [] }); } }, []);
    skip.textContent = 'Skip for now';
    box.__extra = skip;
    return function () { put(6, { linkedAgents: inp.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean) }); };
  }

  function pickAgent() {
    var rec = me.recommendations; return (rec && rec.agents[0] && rec.agents[0].agent) || 'QUILL';
  }
  function stepFirstRun(box) {
    var a = (me.state && me.state.agent) || {};
    var rec = me.recommendations;
    box.appendChild(el('p', { class: 'sub', text: 'One real task, with a result you can read. Edit the request or use a starter prompt.' }));
    var ta = el('textarea', { maxlength: '1200' });
    ta.value = draft.prompt || (rec && rec.starterPrompts[0]) || '';
    ta.oninput = function () { draft.prompt = ta.value; };
    box.appendChild(ta);
    box.appendChild(el('div', { class: 'note', text: 'Goal for this agent: ' + (a.vision || '—') + '  ·  You review: ' + (a.audit || '—') }));
    if (runResult) { box.appendChild(el('div', { class: 'kick', text: 'Result' })); box.appendChild(el('pre', { text: runResult })); }
    var run = function () {
      if (busy) return;
      var task = (draft.prompt || '').trim(); if (!task) { msg = 'Write or pick a request first'; render(); return; }
      busy = true; msg = ''; render();
      fetch('/api/agents/task', { method: 'POST', headers: hdr(), body: JSON.stringify({ agentName: pickAgent(), task: task, context: { source: 'onboarding', instructions: a.instructions || '', preferences: a.preferences || '', audit: a.audit || '' } }) })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          var text = j && (j.result && (j.result.text || j.result.output || (typeof j.result === 'string' ? j.result : '')) || j.output || j.message || j.error) || '';
          if (!text) text = JSON.stringify(j, null, 2).slice(0, 1200);
          if (typeof text !== 'string') text = JSON.stringify(text, null, 2);
          runResult = text.slice(0, 1500); busy = false; render();
        }).catch(function () { busy = false; msg = 'The agent could not be reached — try again'; render(); });
    };
    if (!runResult) return run;
    box.__alt = el('button', { class: 'ghost', type: 'button', onclick: run }); box.__alt.textContent = 'Run again';
    return function () { put(7, { taskId: null, summary: runResult }, function () { api('/complete', 'POST').then(function (j) { if (j.ok) { me = j; go(8); } else { msg = j.error || 'Could not finish'; render(); } }); }); };
  }

  function stepNext(box) {
    var nx = me.next || {};
    box.appendChild(el('div', { class: 'note', text: 'You finished setup: a goal, a starting team, a first agent and a first result.' }));
    box.appendChild(el('div', { class: 'card sel', style: 'cursor:default' }, [el('b', { text: nx.title || 'Keep going' }), el('span', { text: nx.body || '' })]));
    return function () {
      close(true);
      try {
        if (nx.id === 'upgrade') window.open('/pricing.html', '_blank', 'noopener');
        else if (window.SHDStage) window.SHDStage.lock('client_portal');
      } catch (e) {}
    };
  }

  var BUILDERS = { 1: stepProfile, 2: stepGoal, 3: stepReadiness, 4: stepRecommend, 5: stepAgent, 6: stepBridge, 7: stepFirstRun, 8: stepNext };
  var CTA = { 1: 'Continue', 2: 'Continue', 3: 'See my results', 4: 'Set up my agent', 5: 'Save agent', 6: 'Continue', 7: 'Run it', 8: nxtCta() };
  function nxtCta() { return 'Open next step'; }

  function render() {
    css();
    if (!root) {
      root = el('div', { id: 'shdOb' });
      document.body.appendChild(root);
    }
    root.textContent = '';
    var box = el('div', { class: 'box' });
    var bar = el('div', { class: 'bar' });
    for (var i = 1; i <= 8; i++) bar.appendChild(el('i', { class: i <= step ? 'on' : '' }));
    box.appendChild(bar);
    box.appendChild(el('div', { class: 'kick', text: 'Step ' + step + ' of 8' }));
    box.appendChild(el('h2', { text: TITLES[step] }));
    var onNext = BUILDERS[step](box);
    box.appendChild(el('div', { class: 'err', text: msg }));
    var row = el('div', { class: 'row' });
    var left = el('div');
    if (step > 1 && step < 8) left.appendChild(el('button', { class: 'ghost', type: 'button', onclick: function () { go(step - 1); } }, [])).textContent = 'Back';
    if (box.__extra) left.appendChild(box.__extra);
    if (box.__alt) left.appendChild(box.__alt);
    if (step === 1 || step === 2 || step === 3 || step === 4 || step === 5 || step === 6 || step === 7) {
      var later = el('button', { class: 'ghost', type: 'button', onclick: function () { close(false); } }); later.textContent = 'Finish later'; left.appendChild(later);
    }
    var cta = el('button', { class: 'go', type: 'button', onclick: onNext }); cta.textContent = busy ? 'Working…' : (step === 7 && runResult ? 'Save and finish' : CTA[step]);
    if (busy) cta.disabled = true;
    row.appendChild(left); row.appendChild(cta);
    box.appendChild(row);
    root.appendChild(box);
  }

  function close(done) {
    if (root) { root.remove(); root = null; }
    try { if (!done) sessionStorage.setItem('shd_ob_dismissed', '1'); } catch (e) {}
  }

  function resumeStep(j) {
    var s = j.state || {};
    if (j.completed) return 8;
    if (!s.profile) return 1; if (!s.goal) return 2; if (!s.readiness) return 3;
    if (!s.agent) return 4; if (!s.bridge) return 6; return 7;
  }

  function open(force) {
    return Promise.all([opts ? Promise.resolve({ ok: true, ...opts }) : api('/options'), api('/me')]).then(function (r) {
      if (!r[0].ok || !r[1].ok) return;
      opts = r[0]; me = r[1];
      if (!force && me.completed) return;
      step = resumeStep(me); draft = {}; runResult = ''; msg = ''; render();
    }).catch(function () {});
  }

  function auto() {
    try { if (sessionStorage.getItem('shd_ob_dismissed')) return; } catch (e) {}
    if (!window.SHDStage || window.SHDStage.state().stage === 'guest') return;
    open(false);
  }
  window.addEventListener('shd-stage', auto);

  window.SHDOnboarding = { open: function () { return open(true); }, close: function () { close(false); } };
})();
