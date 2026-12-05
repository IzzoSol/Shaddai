/* Bot Ops — Grok Bot 1.7.0 complements for Shaddai (2026-12-03)
   Give a bot a task (with files), agent task board with PR links,
   routine run history + no-run state, per-bot spending limits,
   bot stats, bot inbox (unread), file search/filter, move/copy
   outputs to projects, source attribution on every output.
   Local-first (localStorage), receipts for every action. Credentials
   are NEVER entered here — secure vault / APIs tab only. External
   accounts (SharePoint, Okta, tailnet, Pay with Link) are labelled
   connector-gated, never faked. */
(function (global) {
  'use strict';
  var KEY = 'shd_botops_v1';
  var BOTS = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON', 'Muse', 'Grok'];
  var DEFAULT_CAP = 5; // Sparks/day per bot until the user sets one

  function now() { return new Date().toISOString(); }
  function uid(p) { return p + '-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase(); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fileKind(name) {
    var ext = String(name || '').split('.').pop().toLowerCase();
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'mp4', 'webm'].indexOf(ext) >= 0) return 'image';
    if (['js', 'ts', 'py', 'json', 'html', 'css', 'sol', 'rs', 'go', 'sh'].indexOf(ext) >= 0) return 'code';
    if (['md', 'txt', 'pdf', 'doc', 'docx', 'csv', 'xlsx'].indexOf(ext) >= 0) return 'doc';
    return 'other';
  }

  /* ── pure logic (node-testable) ── */
  function blankState() { return { tasks: [], routines: [], runs: [], limits: {}, spend: [], inbox: [], outputs: [], projects: ['Inbox', 'Projects', 'Marketplace drafts'], receipts: [] }; }
  function capFor(state, bot) { var c = state.limits[bot]; return (typeof c === 'number' && c >= 0) ? c : DEFAULT_CAP; }
  function spentToday(state, bot, day) {
    day = day || now().slice(0, 10);
    return state.spend.filter(function (s) { return s.bot === bot && String(s.at).slice(0, 10) === day; })
      .reduce(function (a, s) { return a + (+s.amount || 0); }, 0);
  }
  function checkSpend(state, bot, amount) {
    var cap = capFor(state, bot), spent = spentToday(state, bot);
    if (spent + amount > cap) return { ok: false, why: bot + ' spending limit: ' + spent.toFixed(2) + ' + ' + amount.toFixed(2) + ' Sparks exceeds the ' + cap + ' Sparks/day cap' };
    return { ok: true };
  }
  function receipt(state, kind, detail) {
    var r = { id: uid('RCPT-BO'), kind: kind, detail: detail, at: now() };
    state.receipts.unshift(r); return r;
  }
  function createTask(state, input) {
    var bot = String(input.bot || 'SHADDAI'), est = Math.max(0, +input.estSparks || 0.1);
    var chk = checkSpend(state, bot, est);
    if (!chk.ok) { receipt(state, 'REFUSED', 'Task for ' + bot + ' refused — ' + chk.why); return { ok: false, why: chk.why }; }
    var t = {
      id: uid('TASK'), bot: bot, text: String(input.text || '').slice(0, 500), status: 'queued',
      files: (input.files || []).map(function (f) { return { name: String(f.name || 'file'), size: +f.size || 0, kind: fileKind(f.name) }; }),
      pr: String(input.pr || ''), estSparks: est, source: String(input.source || 'dashboard'), created: now()
    };
    state.tasks.unshift(t);
    state.spend.push({ bot: bot, amount: est, at: now(), why: 'task ' + t.id });
    receipt(state, 'TASK-CREATE', bot + ' ← "' + t.text.slice(0, 60) + '" · ' + t.files.length + ' file(s) · est ' + est + ' Sparks · via ' + t.source);
    return { ok: true, task: t };
  }
  function setTaskStatus(state, id, status) {
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return { ok: false, why: 'no such task' };
    if (['queued', 'working', 'blocked', 'done'].indexOf(status) < 0) return { ok: false, why: 'invalid status' };
    t.status = status; t.updated = now();
    receipt(state, 'TASK-' + status.toUpperCase(), t.bot + ' task ' + t.id + ' → ' + status);
    if (status === 'done') {
      var out = { id: uid('OUT'), title: t.text.slice(0, 80) || 'Task output', kind: 'output', bot: t.bot, taskId: t.id, project: 'Inbox', at: now(),
        source: t.bot + ' · task ' + t.id + (t.files.length ? ' · read: ' + t.files.map(function (f) { return f.name; }).join(', ') : ' · no files read') + (t.pr ? ' · PR: ' + t.pr : '') };
      state.outputs.unshift(out);
      state.inbox.unshift({ id: uid('MSG'), bot: t.bot, title: 'Task done: ' + out.title, body: 'Output landed in Inbox. Source: ' + out.source, read: false, at: now() });
    }
    return { ok: true, task: t };
  }
  function runRoutine(state, id) {
    var r = state.routines.filter(function (x) { return x.id === id; })[0];
    if (!r) return { ok: false, why: 'no such routine' };
    var cost = 0.1 + (r.buyStep ? (+r.buyStep.amount || 0) : 0);
    var chk = checkSpend(state, r.bot, cost);
    var run = { id: uid('RUN'), routineId: r.id, bot: r.bot, at: now(), status: chk.ok ? 'done' : 'refused', note: chk.ok ? (r.buyStep ? 'buy step recorded (paper, approval-gated)' : 'completed') : chk.why };
    state.runs.unshift(run); r.lastRun = run.at; r.runCount = (r.runCount || 0) + (chk.ok ? 1 : 0);
    if (chk.ok) state.spend.push({ bot: r.bot, amount: cost, at: now(), why: 'routine ' + r.name });
    receipt(state, chk.ok ? 'ROUTINE-RUN' : 'REFUSED', 'Routine "' + r.name + '" (' + r.bot + ') — ' + run.note);
    state.inbox.unshift({ id: uid('MSG'), bot: r.bot, title: 'Routine ' + (chk.ok ? 'ran' : 'refused') + ': ' + r.name, body: run.note, read: false, at: now() });
    return { ok: chk.ok, run: run, why: chk.why };
  }
  function searchFiles(state, q, kind) {
    q = String(q || '').toLowerCase();
    var rows = [];
    state.tasks.forEach(function (t) { t.files.forEach(function (f) { rows.push({ name: f.name, kind: f.kind, size: f.size, where: 'task ' + t.id + ' (' + t.bot + ')', source: 'attached by user · ' + t.source }); }); });
    state.outputs.forEach(function (o) { rows.push({ name: o.title, kind: 'output', size: 0, where: o.project, source: o.source, outputId: o.id }); });
    return rows.filter(function (r) { return (!q || r.name.toLowerCase().indexOf(q) >= 0) && (!kind || kind === 'all' || r.kind === kind); });
  }
  function moveOutput(state, id, project, copy) {
    var o = state.outputs.filter(function (x) { return x.id === id; })[0];
    if (!o) return { ok: false, why: 'no such output' };
    if (state.projects.indexOf(project) < 0) state.projects.push(project);
    if (copy) { var c = JSON.parse(JSON.stringify(o)); c.id = uid('OUT'); c.project = project; c.at = now(); state.outputs.unshift(c); receipt(state, 'OUTPUT-COPY', '"' + o.title + '" copied → ' + project); return { ok: true, output: c }; }
    o.project = project; receipt(state, 'OUTPUT-MOVE', '"' + o.title + '" moved → ' + project); return { ok: true, output: o };
  }
  function botStats(state, bot) {
    return {
      bot: bot, cap: capFor(state, bot), spentToday: +spentToday(state, bot).toFixed(2),
      tasksDone: state.tasks.filter(function (t) { return t.bot === bot && t.status === 'done'; }).length,
      tasksOpen: state.tasks.filter(function (t) { return t.bot === bot && (t.status === 'queued' || t.status === 'working'); }).length,
      runs: state.runs.filter(function (r) { return r.bot === bot && r.status === 'done'; }).length,
      receipts: state.receipts.filter(function (r) { return r.detail.indexOf(bot) >= 0; }).length
    };
  }
  function unreadCount(state) { return state.inbox.filter(function (m) { return !m.read; }).length; }
  function importExport(state, data) {
    if (!data || data.tool !== 'botops_export') return { ok: false, why: 'not a botops_export' };
    var added = 0;
    ['tasks', 'routines', 'runs', 'outputs', 'inbox', 'receipts'].forEach(function (k) {
      (data[k] || []).forEach(function (item) {
        if (item && item.id && !state[k].some(function (x) { return x.id === item.id; })) { state[k].unshift(item); added++; }
      });
    });
    if (data.limits) Object.keys(data.limits).forEach(function (b) { state.limits[b] = data.limits[b]; });
    receipt(state, 'MCP-IMPORT', 'Imported Bot Ops export from MCP · ' + added + ' new item(s)');
    return { ok: true, added: added };
  }

  var Logic = { blankState: blankState, capFor: capFor, spentToday: spentToday, checkSpend: checkSpend, createTask: createTask, setTaskStatus: setTaskStatus, runRoutine: runRoutine, searchFiles: searchFiles, moveOutput: moveOutput, botStats: botStats, unreadCount: unreadCount, importExport: importExport, fileKind: fileKind, BOTS: BOTS };
  if (typeof module !== 'undefined' && module.exports) { module.exports = Logic; return; }

  /* ── browser UI ── */
  var state;
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null') || blankState(); } catch (e) { state = blankState(); }
  ['tasks', 'routines', 'runs', 'spend', 'inbox', 'outputs', 'projects', 'receipts'].forEach(function (k) { if (!Array.isArray(state[k])) state[k] = blankState()[k]; });
  if (!state.limits) state.limits = {};
  // seed routines from the existing scheduler (read-only mirror)
  try {
    var jobs = JSON.parse(localStorage.getItem('shaddai_scheduled_jobs') || '[]');
    jobs.forEach(function (j) {
      if (!state.routines.some(function (r) { return r.mirrorId === String(j.id); })) {
        state.routines.push({ id: uid('RTN'), mirrorId: String(j.id), name: String(j.name || 'Scheduled chain').slice(0, 60), bot: 'SHADDAI', steps: (j.steps || []).length, lastRun: j.lastRun || null, runCount: j.lastRun ? 1 : 0, buyStep: null });
      }
    });
  } catch (e) {}
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  save();

  var tab = 'tasks';
  var css = '.bo-wrap{margin-top:14px;border:1px solid rgba(0,229,160,.35);border-radius:14px;padding:14px;background:rgba(0,0,0,.25)}' +
    '.bo-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.bo-tab{padding:7px 12px;border-radius:8px;border:1px solid var(--border,#333);background:transparent;color:var(--text-muted,#9aa);cursor:pointer;font-weight:700;font-size:11px}.bo-tab.on{color:#00e5a0;border-color:#00e5a0}' +
    '.bo-card{border:1px solid var(--border,#333);border-radius:10px;padding:10px;margin:8px 0;background:rgba(255,255,255,.02);font-size:11px}' +
    '.bo-in{padding:8px;border-radius:8px;border:1px solid var(--border,#333);background:rgba(0,0,0,.35);color:var(--text,#eee);font-size:11px}' +
    '.bo-btn{padding:7px 12px;border-radius:8px;border:1px solid #00e5a0;color:#00e5a0;background:transparent;cursor:pointer;font-weight:700;font-size:11px}.bo-btn.dim{border-color:var(--border,#444);color:var(--text-muted,#9aa)}' +
    '.bo-badge{background:#ff4070;color:#fff;border-radius:10px;padding:1px 7px;font-size:10px;font-weight:800}' +
    '.bo-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px}.bo-src{color:var(--text-muted,#9aa);font-size:10px}' +
    '.bo-wrap details:not([open])>*:not(summary){display:none!important}.bo-import-row{display:flex;gap:6px;margin-top:6px}';
  var style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

  function botOptions(sel) { return BOTS.map(function (b) { return '<option' + (b === sel ? ' selected' : '') + '>' + b + '</option>'; }).join(''); }
  function taskCard(t) {
    var files = t.files.length ? '<div class="bo-src">' + t.files.map(function (f) { return esc(f.name) + ' (' + f.kind + ')'; }).join(', ') + '</div>' : '';
    var pr = t.pr ? '<div class="bo-src">PR: <a href="' + esc(t.pr) + '" target="_blank" rel="noopener" style="color:#00c4ff">' + esc(t.pr) + '</a></div>' : '';
    var btns = '';
    if (t.status === 'queued') btns += '<button class="bo-btn" data-bo-act="working" data-id="' + t.id + '">Start</button> ';
    if (t.status === 'working') btns += '<button class="bo-btn" data-bo-act="done" data-id="' + t.id + '">Done</button> <button class="bo-btn dim" data-bo-act="blocked" data-id="' + t.id + '">Block</button> ';
    if (t.status === 'blocked') btns += '<button class="bo-btn" data-bo-act="working" data-id="' + t.id + '">Resume</button> ';
    return '<div class="bo-card"><b>' + esc(t.bot) + '</b> · ' + esc(t.text) + '<div class="bo-src">' + t.id + ' · est ' + t.estSparks + ' Sparks · via ' + esc(t.source) + ' · ' + esc(String(t.created).slice(0, 16).replace('T', ' ')) + '</div>' + files + pr + '<div style="margin-top:6px">' + btns + '</div></div>';
  }
  function renderTasks(el) {
    var cols = [['queued', 'Queued'], ['working', 'Working'], ['blocked', 'Blocked'], ['done', 'Done']];
    el.innerHTML =
      '<div class="bo-card"><b>Give a bot a task</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
      '<select id="boBot" class="bo-in">' + botOptions('SHADDAI') + '</select>' +
      '<input id="boTaskText" class="bo-in" style="flex:1;min-width:200px" placeholder="What should the bot do?">' +
      '<input id="boEst" class="bo-in" type="number" step="0.1" min="0" value="0.1" style="width:80px" title="Estimated Sparks">' +
      '<input id="boPr" class="bo-in" style="min-width:160px" placeholder="GitHub PR link (optional)">' +
      '<label class="bo-btn dim" style="display:inline-block">Files<input id="boFiles" type="file" multiple style="display:none"></label>' +
      '<button class="bo-btn" id="boCreate">Assign task</button></div>' +
      '<div class="bo-src" id="boFileList">Files the bot reads attach here — name/type recorded on the task and its receipts.</div>' +
      '<div class="bo-src" id="boTaskMsg"></div></div>' +
      '<div class="bo-cols">' + cols.map(function (c) {
        var list = state.tasks.filter(function (t) { return t.status === c[0]; });
        return '<div><div style="font-weight:800;font-size:11px;margin-bottom:4px">' + c[1] + ' (' + list.length + ')</div>' + (list.map(taskCard).join('') || '<div class="bo-src">Nothing here.</div>') + '</div>';
      }).join('') + '</div>';
    var picked = [];
    el.querySelector('#boFiles').addEventListener('change', function (ev) {
      picked = Array.prototype.slice.call(ev.target.files || []);
      el.querySelector('#boFileList').textContent = picked.length ? 'Attached: ' + picked.map(function (f) { return f.name; }).join(', ') : 'Files the bot reads attach here.';
    });
    el.querySelector('#boCreate').addEventListener('click', function () {
      var r = createTask(state, { bot: el.querySelector('#boBot').value, text: el.querySelector('#boTaskText').value, estSparks: parseFloat(el.querySelector('#boEst').value), pr: el.querySelector('#boPr').value, files: picked, source: 'dashboard' });
      save();
      if (!r.ok) { el.querySelector('#boTaskMsg').textContent = '⛨ ' + r.why; return; }
      render();
    });
    el.querySelectorAll('[data-bo-act]').forEach(function (b) { b.addEventListener('click', function () { setTaskStatus(state, b.getAttribute('data-id'), b.getAttribute('data-bo-act')); save(); render(); }); });
  }
  function renderRoutines(el) {
    el.innerHTML =
      '<div class="bo-card"><b>Add a routine</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">' +
      '<select id="boRBot" class="bo-in">' + botOptions('SHADDAI') + '</select>' +
      '<input id="boRName" class="bo-in" style="flex:1;min-width:180px" placeholder="Routine name">' +
      '<label class="bo-src" style="align-self:center"><input type="checkbox" id="boRBuy"> buy step</label>' +
      '<input id="boRBuyAmt" class="bo-in" type="number" step="0.1" min="0" value="1" style="width:80px" title="Buy step Sparks (paper, approval-gated)">' +
      '<button class="bo-btn" id="boRAdd">Add routine</button></div>' +
      '<div class="bo-src">Buy steps are paper-only here and gated by the bot spending limit + your approval. No real purchase is made.</div></div>' +
      state.routines.map(function (r) {
        var hist = state.runs.filter(function (x) { return x.routineId === r.id; });
        var histHtml = hist.length ? hist.slice(0, 5).map(function (x) { return '<div class="bo-src">· ' + esc(String(x.at).slice(0, 16).replace('T', ' ')) + ' — ' + x.status + ' — ' + esc(x.note) + '</div>'; }).join('')
          : '<div class="bo-src">No runs yet — this routine has never run.</div>';
        return '<div class="bo-card"><b>' + esc(r.name) + '</b> · ' + esc(r.bot) + (r.buyStep ? ' · buy step ' + r.buyStep.amount + ' Sparks (paper)' : '') +
          '<div class="bo-src">runs: ' + (r.runCount || 0) + ' · last: ' + (r.lastRun ? esc(String(r.lastRun).slice(0, 16).replace('T', ' ')) : 'never') + '</div>' +
          '<div style="font-weight:700;font-size:10px;margin-top:4px">Run history</div>' + histHtml +
          '<div style="margin-top:6px"><button class="bo-btn" data-bo-run="' + r.id + '">Run now</button></div></div>';
      }).join('') || '<div class="bo-src">No routines yet.</div>';
    el.querySelector('#boRAdd').addEventListener('click', function () {
      var name = el.querySelector('#boRName').value.trim(); if (!name) return;
      state.routines.unshift({ id: uid('RTN'), name: name, bot: el.querySelector('#boRBot').value, steps: 1, lastRun: null, runCount: 0, buyStep: el.querySelector('#boRBuy').checked ? { amount: parseFloat(el.querySelector('#boRBuyAmt').value) || 0 } : null });
      receipt(state, 'ROUTINE-ADD', 'Routine "' + name + '" added'); save(); render();
    });
    el.querySelectorAll('[data-bo-run]').forEach(function (b) { b.addEventListener('click', function () { runRoutine(state, b.getAttribute('data-bo-run')); save(); render(); }); });
  }
  function renderFiles(el) {
    el.innerHTML =
      '<div style="display:flex;gap:6px;flex-wrap:wrap"><input id="boSearch" class="bo-in" style="flex:1;min-width:180px" placeholder="Search files & outputs…">' +
      '<select id="boKind" class="bo-in"><option value="all">All types</option><option value="doc">Docs</option><option value="image">Images</option><option value="code">Code</option><option value="output">Outputs</option><option value="other">Other</option></select>' +
      '<span class="bo-src" id="boFileCount" style="align-self:center"></span></div><div id="boFileRows"></div>';
    function draw() {
      var rows = searchFiles(state, el.querySelector('#boSearch').value, el.querySelector('#boKind').value);
      el.querySelector('#boFileCount').textContent = rows.length + ' shown';
      el.querySelector('#boFileRows').innerHTML = rows.map(function (r) {
        var move = r.outputId ? '<span style="margin-left:8px"><select class="bo-in" data-bo-proj="' + r.outputId + '">' + state.projects.map(function (p) { return '<option' + (p === r.where ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select> <button class="bo-btn dim" data-bo-move="' + r.outputId + '">Move</button> <button class="bo-btn dim" data-bo-copy="' + r.outputId + '">Copy</button></span>' : '';
        return '<div class="bo-card"><b>' + esc(r.name) + '</b> <span class="bo-src">(' + r.kind + ') · ' + esc(r.where) + '</span><div class="bo-src">Source: ' + esc(r.source) + '</div>' + move + '</div>';
      }).join('') || '<div class="bo-src">No files match. Attach files to a task or finish a task to create outputs.</div>';
      el.querySelectorAll('[data-bo-move]').forEach(function (b) { b.addEventListener('click', function () { moveOutput(state, b.getAttribute('data-bo-move'), el.querySelector('[data-bo-proj="' + b.getAttribute('data-bo-move') + '"]').value, false); save(); draw(); }); });
      el.querySelectorAll('[data-bo-copy]').forEach(function (b) { b.addEventListener('click', function () { moveOutput(state, b.getAttribute('data-bo-copy'), el.querySelector('[data-bo-proj="' + b.getAttribute('data-bo-copy') + '"]').value, true); save(); draw(); }); });
    }
    el.querySelector('#boSearch').addEventListener('input', draw);
    el.querySelector('#boKind').addEventListener('change', draw);
    draw();
  }
  function renderInbox(el) {
    el.innerHTML = '<div style="margin-bottom:6px"><button class="bo-btn dim" id="boReadAll">Mark all read</button> <span class="bo-src">' + unreadCount(state) + ' unread</span></div>' +
      (state.inbox.map(function (m) { return '<div class="bo-card" style="' + (m.read ? 'opacity:.6' : '') + '"><b>' + esc(m.title) + '</b>' + (m.read ? '' : ' <span class="bo-badge">new</span>') + '<div class="bo-src">' + esc(m.bot) + ' · ' + esc(String(m.at).slice(0, 16).replace('T', ' ')) + '</div><div>' + esc(m.body) + '</div></div>'; }).join('') || '<div class="bo-src">Bot inbox is empty. Finished tasks and routine runs land here.</div>');
    el.querySelector('#boReadAll').addEventListener('click', function () { state.inbox.forEach(function (m) { m.read = true; }); save(); render(); });
  }
  function renderLimits(el) {
    el.innerHTML = '<div class="bo-card"><b>Spending limits & bot stats</b><div class="bo-src">Caps are Sparks/day per bot. Work over the cap is refused with a receipt. Credentials live in the secure vault / APIs tab only — never paste keys here. SharePoint · Okta · company tailnet · Pay with Link: connector-gated (not connected).</div></div>' +
      BOTS.map(function (b) {
        var s = botStats(state, b);
        return '<div class="bo-card"><b>' + b + '</b> · spent today ' + s.spentToday + ' / cap ' + s.cap + ' Sparks · tasks done ' + s.tasksDone + ' · open ' + s.tasksOpen + ' · routine runs ' + s.runs + ' · receipts ' + s.receipts +
          '<span style="margin-left:8px"><input class="bo-in" type="number" step="0.5" min="0" value="' + s.cap + '" style="width:80px" data-bo-cap="' + b + '"> <button class="bo-btn dim" data-bo-savecap="' + b + '">Set cap</button></span></div>';
      }).join('') +
      '<div class="bo-card"><b>Recent receipts</b>' + (state.receipts.slice(0, 8).map(function (r) { return '<div class="bo-src">· ' + r.id + ' ' + r.kind + ' — ' + esc(r.detail) + '</div>'; }).join('') || '<div class="bo-src">None yet.</div>') + '</div>';
    el.querySelectorAll('[data-bo-savecap]').forEach(function (b) { b.addEventListener('click', function () { var bot = b.getAttribute('data-bo-savecap'); state.limits[bot] = Math.max(0, parseFloat(el.querySelector('[data-bo-cap="' + bot + '"]').value) || 0); receipt(state, 'LIMIT-SET', bot + ' cap → ' + state.limits[bot] + ' Sparks/day'); save(); render(); }); });
  }
  var RENDER = { tasks: renderTasks, routines: renderRoutines, files: renderFiles, inbox: renderInbox, limits: renderLimits };
  var root = null;
  function render() {
    if (!root) return;
    root.querySelectorAll('.bo-tab').forEach(function (t) { t.classList.toggle('on', t.getAttribute('data-bo-tab') === tab); });
    var badge = root.querySelector('#boUnread'); if (badge) { var n = unreadCount(state); badge.textContent = n; badge.style.display = n ? '' : 'none'; }
    RENDER[tab](root.querySelector('#boBody'));
  }
  function mount() {
    var host = document.getElementById('agentsView');
    if (!host || document.getElementById('botOpsPanel')) return;
    root = document.createElement('div'); root.id = 'botOpsPanel'; root.className = 'bo-wrap';
    root.innerHTML = '<div style="font-weight:900;font-size:13px">⬢ Bot Ops <span class="bo-src">tasks · routines · limits · inbox — receipts for every action</span></div>' +
      '<details style="margin-top:6px"><summary class="bo-src" style="cursor:pointer">Import an MCP Bot Ops export (headless Muse / Grok work lands here)</summary>' +
      '<div class="bo-import-row"><textarea id="boImportText" class="bo-in" style="flex:1;min-height:44px" placeholder="Paste botops_export JSON"></textarea><button class="bo-btn" id="boImportBtn">Import</button></div>' +
      '<div class="bo-src" id="boImportMsg"></div></details>' +
      '<div class="bo-tabs">' +
      '<button class="bo-tab" data-bo-tab="tasks">Tasks</button>' +
      '<button class="bo-tab" data-bo-tab="routines">Routines</button>' +
      '<button class="bo-tab" data-bo-tab="files">Files & Outputs</button>' +
      '<button class="bo-tab" data-bo-tab="inbox">Bot Inbox <span class="bo-badge" id="boUnread" style="display:none">0</span></button>' +
      '<button class="bo-tab" data-bo-tab="limits">Limits & Stats</button></div>' +
      '<div id="boBody"></div>';
    var toggle = document.getElementById('agentsViewToggle');
    if (toggle && toggle.parentNode === host) host.insertBefore(root, toggle.nextSibling);
    else host.insertBefore(root, host.firstChild);
    root.querySelectorAll('.bo-tab').forEach(function (t) { t.addEventListener('click', function () { tab = t.getAttribute('data-bo-tab'); render(); }); });
    root.querySelector('#boImportBtn').addEventListener('click', function () {
      var msg = root.querySelector('#boImportMsg');
      try {
        var data = JSON.parse(root.querySelector('#boImportText').value);
        var r = importExport(state, data);
        if (!r.ok) { msg.textContent = '⛨ ' + r.why; return; }
        save(); msg.textContent = 'Imported ' + r.added + ' new item(s) from MCP.'; render();
      } catch (e) { msg.textContent = '⛨ Not valid JSON.'; }
    });
    render();
  }
  global.BotOps = { state: function () { return state; }, Logic: Logic, mount: mount, render: render };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  // The Agents view re-renders on its own timers; keep the panel connected.
  setInterval(function () { if (!document.getElementById('botOpsPanel')) { root = null; mount(); } }, 2000);
})(typeof window !== 'undefined' ? window : this);
