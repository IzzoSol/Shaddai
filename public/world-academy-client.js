/* world-academy-client.js — station panels for the Athenaeum Campus, talking to /api/school
 * (agent exams) and /api/athenaeum (human learning: four parts + completion receipt).
 *
 *   var A = WorldAcademy.create({ toast?, getAgents?, request?, fetch?, storage?, base?, athBase?, athRequest? });
 *   A.open(station)        // station = one of campus.stations[]; mounts the panel on document.body (E key handler calls this)
 *   A.render(station)      // Promise<string>: the panel HTML (pure, escaped, testable)
 *   A.actions.learn(agentId, skillId) · .markPart(skillId, part, done) · .buy(titleId) · .join(classId, agentId) · .resolve(...) · .approve(...)
 *   WorldAcademy.renderMarkdown(text) · WorldAcademy.PANEL_KINDS · WorldAcademy.plainTuition(skill)
 *
 * The realm learning journey (2026-11-30): enter QUILL's Library (the Atheneum seat) →
 * pick a skill → finish its four parts → get the completion receipt → teach it to your
 * agent in the exam; the skill installs only on a real score lift. Learning lives here;
 * the human receipt alone attaches nothing. The human parts
 * path reads/writes /api/athenaeum, whose progress is keyed ONLY by the verified session:
 * this client never sends a client-supplied identity there, and a 401 reads as "guest —
 * reading is free, sign in to save progress", never as a fake save.
 *
 * Agent identity: same as world-agents-ui.js (x-user-id from localStorage in dev; the
 * production softAuth/shim supplies the verified one). Every dynamic value is escaped.
 * Nothing here can spend Sparks except the explicit exam buttons (learn) and buy; the
 * tuition read is shown before the click, from the server-served price_sparks only.
 */
(function (root) {
  'use strict';
  var PANEL_KINDS = ['dais', 'pods', 'directory', 'teachers', 'trophy', 'trading', 'navi', 'lectern', 'press', 'import', 'admin', 'portal'];
  var ACH = [['first_lesson', 'First Lesson'], ['honor_roll', 'Honor Roll'], ['quick_study', 'Quick Study'], ['red_pen', 'Red Pen'],
    ['mentor_1', 'Mentor I'], ['mentor_2', 'Mentor II'], ['mentor_3', 'Mentor III'], ['grand_curriculum', 'Grand Curriculum']];
  var JOURNEY = ['Pick a skill', 'Finish the parts', 'Get the receipt', 'Run the exam to install it'];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // Plain tuition read, mirroring the dashboard Atheneum wording exactly. The number is
  // the server-served price_sparks only; no price is invented here. Reading the parts
  // is free; tuition is the agent exam charge, shown before any click.
  function plainTuition(sk) { return sk && sk.price_sparks ? sk.price_sparks + ' Sparks (agent tuition)' : 'Free to read · no tuition price set'; }

  // A deliberately small, safe markdown subset: headings, lists, fenced code, bold, inline code. No links, no images, no raw HTML.
  function renderMarkdown(text) {
    var out = [], lines = String(text == null ? '' : text).split(/\r?\n/), i = 0, list = null, para = [];
    function inline(t) { return esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'); }
    function flush() { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } if (list) { out.push('</' + list + '>'); list = null; } }
    for (; i < lines.length; i++) {
      var l = lines[i], m;
      if (/^```/.test(l)) { flush(); var code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); out.push('<pre>' + esc(code.join('\n')) + '</pre>'); continue; }
      if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) { flush(); out.push('<h4>' + inline(m[2]) + '</h4>'); continue; }
      if ((m = /^\s*[-*]\s+(?:\[[ x]\]\s+)?(.*)$/.exec(l))) { if (list !== 'ul') { flush(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); continue; }
      if ((m = /^\s*\d+\.\s+(.*)$/.exec(l))) { if (list !== 'ol') { flush(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); continue; }
      if (!l.trim()) { flush(); continue; }
      if (list) flush(); para.push(l.trim());
    }
    flush(); return out.join('');
  }

  // Lesson part content (string | string[] | object[]) rendered as plain escaped text,
  // the same shapes the dashboard reader accepts. No raw HTML ever passes through.
  function partContent(content) {
    if (content == null) return '<div class="ac-note">This part has no text yet.</div>';
    if (typeof content === 'string') return content.split(/\n+/).filter(Boolean).map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
    if (Array.isArray(content)) {
      return content.map(function (item) {
        if (typeof item === 'string') return '<div class="ac-li">' + esc(item) + '</div>';
        if (item && typeof item === 'object') {
          return '<div class="ac-li">' + Object.keys(item).map(function (k) { return '<div><b>' + esc(k) + ':</b> ' + esc(item[k]) + '</div>'; }).join('') + '</div>';
        }
        return '';
      }).join('');
    }
    return '<p>' + esc(String(content)) + '</p>';
  }

  function create(opts) {
    opts = opts || {};
    var state = { agentId: null, panel: null, station: null, openSkill: null, names: {}, partTitles: {}, ath: { signedIn: false, progress: {}, loaded: false } };
    function base() { return opts.base || (typeof root.SHD_SCHOOL_API === 'string' && root.SHD_SCHOOL_API ? root.SHD_SCHOOL_API.replace(/\/$/, '') : '/api/school'); }
    function athBase() { return opts.athBase || (typeof root.SHD_ATHENAEUM_API === 'string' && root.SHD_ATHENAEUM_API ? root.SHD_ATHENAEUM_API.replace(/\/$/, '') : '/api/athenaeum'); }
    function store() { return opts.storage || (root.localStorage || null); }
    function uid() { try { var s = store(); return (s && (s.getItem('shd_uid') || s.getItem('shd_player_code'))) || ''; } catch (e) { return ''; } }
    function toast(m) { if (opts.toast) opts.toast(m); else if (root.Navi && root.Navi.toast) root.Navi.toast(m); }

    // api(method, path, body) -> { status, json }; never rejects (offline is status 0)
    function api(method, path, body) {
      if (opts.request) return Promise.resolve(opts.request(method, path, body));
      var f = opts.fetch || (root.fetch ? root.fetch.bind(root) : null);
      if (!f) return Promise.resolve({ status: 0, json: { success: false, error: 'offline' } });
      var h = { 'Content-Type': 'application/json' }, u = uid(); if (u) h['x-user-id'] = u;
      return f(base() + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, json: j }; }); })
        .catch(function () { return { status: 0, json: { success: false, error: 'offline' } }; });
    }
    // Atheneum calls: session-keyed server-side, so no client identity is ever sent.
    // Test seam: opts.athRequest, else opts.request with an '/athenaeum' path prefix.
    function athApi(method, path, body) {
      function norm(r) { return r && typeof r.status === 'number' ? { status: r.status, json: r.json || {} } : { status: 0, json: { success: false, error: 'offline' } }; }
      try {
        if (opts.athRequest) return Promise.resolve(opts.athRequest(method, path, body)).then(norm, function () { return norm(null); });
        if (opts.request) return Promise.resolve(opts.request(method, '/athenaeum' + path, body)).then(norm, function () { return norm(null); });
      } catch (e) { return Promise.resolve(norm(null)); }
      var f = opts.fetch || (root.fetch ? root.fetch.bind(root) : null);
      if (!f) return Promise.resolve(norm(null));
      return f(athBase() + path, { method: method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, json: j }; }); })
        .catch(function () { return norm(null); });
    }
    function loadAth() {
      return athApi('GET', '/progress').then(function (r) {
        if (r.status === 200 && r.json && r.json.progress) { state.ath.signedIn = true; state.ath.progress = r.json.progress || {}; }
        else { state.ath.signedIn = false; state.ath.progress = {}; }   // 401 = guest read; anything else = no saved progress to show
        state.ath.loaded = true;
        return state.ath;
      });
    }
    function agents() {
      if (opts.getAgents) return Promise.resolve(opts.getAgents()).catch(function () { return []; });
      var u = uid(); if (!u) return Promise.resolve([]);
      var f = opts.fetch || (root.fetch ? root.fetch.bind(root) : null); if (!f) return Promise.resolve([]);
      return f('/api/operatives?owner=' + encodeURIComponent(u)).then(function (r) { return r.json(); }).then(function (j) { return j.operatives || []; }).catch(function () { return []; });
    }

    // plain-words error text for a failed response
    function explain(res, what) {
      var e = res && res.json && res.json.error ? String(res.json.error) : '';
      switch (res && res.status) {
        case 0: return 'The Academy server is offline right now. Try again in a moment.';
        case 401: return 'Sign in first. Reading is free; progress, receipts and exams need your account.';
        case 402: return /enroll/i.test(e) ? 'Enroll first: each paid enrollment covers one baseline and one exam.' : 'Not enough Sparks for that.';
        case 403: return 'That is not yours, or it needs a role you do not have.';
        case 404: return 'That could not be found. It may have been retired.';
        case 409: return 'That is already running. Give it a moment.';
        case 429: return 'You have reached the daily limit for that. Try again tomorrow.';
        case 503: return 'The agent runner is offline on this server, so agents cannot sit exams yet.';
        default: return e ? esc(e) : 'Something went wrong' + (what ? ' while ' + esc(what) : '') + '.';
      }
    }
    function bad(res, what) { return '<div class="ac-err">' + explain(res, what) + '</div>'; }
    function pct(n) { return typeof n === 'number' ? Math.round(n * 100) + '%' : '?'; }

    // ── learning reads (shared by directory / lectern / dais) ─────────────────
    function nameMap(skills) { var m = {}; (skills || []).forEach(function (s) { m[s.id] = s.name || s.id; }); return m; }
    // M3: actions must not depend on a prior panel render for display names.
    // Load the name map in the action path whenever a needed name is missing.
    function ensureNames(ids) {
      var missing = (ids || []).filter(function (id) { return !state.names[id]; });
      if (!missing.length) return Promise.resolve(state.names);
      return api('GET', '/skills').then(function (r) {
        if (r.status === 200 && r.json && r.json.skills) state.names = nameMap(r.json.skills);
        return state.names;
      });
    }
    // M4: part titles come from the backend, never hardcoded. When the
    // school /skills payload carries part_titles, rows seed from it and skip
    // the GET; otherwise each rendered skill's titles are loaded per skill
    // from the athenaeum parts endpoint (/classes/:id) and cached. A failed
    // load leaves the row title-free rather than inventing titles.
    function loadPartTitles(skills) {
      (skills || []).forEach(function (s) {
        if (s && s.id && !state.partTitles[s.id] && Array.isArray(s.part_titles)) {
          var seeded = s.part_titles.filter(function (t) { return typeof t === 'string' && t; });
          if (seeded.length) state.partTitles[s.id] = seeded;
        }
      });
      var todo = (skills || []).filter(function (s) { return s && s.id && !state.partTitles[s.id]; });
      if (!todo.length) return Promise.resolve(state.partTitles);
      return Promise.all(todo.map(function (s) {
        return athApi('GET', '/classes/' + encodeURIComponent(s.id)).then(function (r) {
          if (r.status === 200 && r.json && Array.isArray(r.json.parts)) {
            var titles = r.json.parts.map(function (p) { return p && p.title ? String(p.title) : ''; }).filter(Boolean);
            if (titles.length) state.partTitles[s.id] = titles;
          }
        });
      })).then(function () { return state.partTitles; });
    }
    function workLine(sk, ctx) {
      var titles = ctx && ctx.titles ? ctx.titles[sk.id] : null;
      if (titles && titles.length) return '<div class="ac-sum"><b>Work:</b> ' + titles.length + ' short parts — ' + titles.map(esc).join(', ') + '.</div>';
      return '<div class="ac-sum"><b>Work:</b> short parts — open the parts to read them.</div>';
    }
    function partsDone(rec) { return rec && Array.isArray(rec.parts) ? rec.parts.filter(Boolean).length : 0; }
    function partsCompleteRec(rec) { return !!(rec && Array.isArray(rec.parts) && rec.parts.length === 4 && rec.parts.every(Boolean)); }
    // Blocked-by uses the backend rule: a prerequisite counts only when its own four parts are complete.
    function blockedBy(sk, progress) { return (sk.requires || []).filter(function (id) { return !partsCompleteRec(progress && progress[id]); }); }
    function journeyHTML(active) {
      return '<div class="ac-path" aria-label="How learning works here">' + JOURNEY.map(function (s, i) {
        return '<div class="ac-step' + (i === active ? ' on' : '') + '"><span>' + (i + 1) + '</span><b>' + esc(s) + '</b></div>';
      }).join('') + '</div>';
    }
    function receiptHTML(sk, rec) {
      var r = rec && rec.receipt;
      if (!r || !r.id) return '';
      return '<div class="ac-receipt"><b>Done — you have the receipt.</b> ' + esc(sk.name) + ' learned.' +
        '<div><b>Next:</b> teach it to your agent — run the exam here; the skill installs only on a real score lift. This receipt proves you learned it; nothing attaches until the exam passes.</div>' +
        '<div class="ac-fine">Receipt ' + esc(r.id) + (r.completedAt ? ' · ' + esc(r.completedAt) : '') + '</div></div>';
    }
    function learnLineHTML(sk, ctx) {
      var rec = ctx.progress[sk.id], done = partsDone(rec), blocked = blockedBy(sk, ctx.progress);
      var line;
      if (rec && rec.receipt && rec.receipt.id) line = '<span class="ac-chip ok">receipt ready</span> Your parts: ' + done + ' / 4';
      else if (done === 4 && blocked.length) line = '<span class="ac-chip lock">needs first skill</span> Your parts: 4 / 4 — finish ' + blocked.map(function (id) { return esc(ctx.names[id] || id); }).join(', ') + ' first, then this receipt appears.';
      else if (done > 0) line = 'Your parts: ' + done + ' / 4';
      else line = 'Your parts: not started';
      return '<div class="ac-learn">' + line + ' <button data-act="parts" data-skill="' + esc(sk.id) + '">' + (state.openSkill === sk.id ? 'Hide the parts' : 'Open the parts') + '</button></div>' +
        receiptHTML(sk, rec) + '<div class="ac-parts" id="acParts-' + esc(sk.id) + '"></div>';
    }
    function partsHTML(detail, sk) {
      var rec = state.ath.progress[sk.id], signedIn = state.ath.signedIn;
      var rows = (detail.parts || []).map(function (p) {
        var isDone = !!(rec && Array.isArray(rec.parts) && rec.parts[p.n]);
        return '<div class="ac-part"><div class="ac-part-head"><span class="ac-part-n' + (isDone ? ' done' : '') + '">' + (isDone ? '✓' : (p.n + 1)) + '</span><b>' + esc(p.title) + '</b></div>' +
          partContent(p.content) +
          (signedIn ? '<button data-act="mark" data-skill="' + esc(sk.id) + '" data-part="' + p.n + '" data-done="' + (isDone ? 'false' : 'true') + '">' + (isDone ? 'Done — tap to undo' : 'Finish this part') + '</button>' : '') + '</div>';
      }).join('');
      return '<div class="ac-parts-in">' + rows +
        (signedIn ? '' : '<div class="ac-note">Guests can read every part. Sign in to save progress and get the receipt.</div>') + '</div>';
    }

    // ── actions (each returns the HTML for the result area) ───────────────────
    var actions = {
      learn: function (agentId, skillId) {
        return api('POST', '/agents/' + encodeURIComponent(agentId) + '/learn', { skillId: skillId }).then(function (r) {
          if (r.status !== 200 || !r.json || !r.json.success) return bad(r, 'running the exam');
          var j = r.json;
          if (j.pending) return '<div class="ac-note">The judges could not agree, so an administrator will review this attempt. Check back soon.</div>';
          return '<div class="' + (j.passed ? 'ac-ok' : 'ac-warn') + '"><b>' + (j.passed ? 'Passed' : 'Not yet') + '</b> · baseline ' + pct(j.baseline) + ' → exam ' + pct(j.exam) + ' · lift ' + pct(j.lift) +
            (j.installed ? ' · <b>skill installed on your agent</b>' : ' · no install — a skill installs only on a real score lift') +
            (j.installed ? '<div><b>Next:</b> the skill is installed on your agent. Teach it another skill here, or study the parts in the Library.</div>' : '<div>Study the parts in the Library, then try the exam again.</div>') +
            (j.receiptId ? '<br><small>Exam receipt ' + esc(j.receiptId) + '</small>' : '') + '</div>';
        });
      },
      markPart: function (skillId, part, done) {
        return athApi('POST', '/progress', { skillId: skillId, part: Number(part), done: done !== false && done !== 'false' }).then(function (r) {
          if (r.status === 401) { state.ath.signedIn = false; return '<div class="ac-note">Guests can read every part. Sign in to save progress and get the receipt.</div>'; }
          if (r.status !== 200 || !r.json || !r.json.success) return bad(r, 'saving that part');
          state.ath.signedIn = true; state.ath.progress = r.json.progress || state.ath.progress;
          var c = r.json.completion || {}, rec = state.ath.progress[skillId] || {};
          if (c.receipt && c.receipt.id) return '<div class="ac-receipt"><b>Done — you have the receipt.</b><div><b>Next:</b> teach it to your agent — run the exam here; the skill installs only on a real score lift. This receipt proves you learned it; nothing attaches until the exam passes.</div><div class="ac-fine">Receipt ' + esc(c.receipt.id) + (c.receipt.completedAt ? ' · ' + esc(c.receipt.completedAt) : '') + '</div></div>';
          if (c.partsComplete && (c.blockedBy || []).length) return ensureNames(c.blockedBy).then(function (names) { return '<div class="ac-warn"><b>Almost done — one skill comes first.</b> Finish ' + c.blockedBy.map(function (id) { return esc(names[id] || id); }).join(', ') + ' first, then this receipt appears.</div>'; });
          return '<div class="ac-ok">Saved. Your parts: ' + partsDone(rec) + ' / 4.</div>';
        });
      },
      buy: function (titleId) {
        return api('POST', '/press/buy', { titleId: titleId }).then(function (r) {
          if (r.status !== 200 || !r.json || !r.json.success) return bad(r, 'buying that');
          return api('GET', '/press/read/' + encodeURIComponent(titleId)).then(function (rr) {
            if (rr.status !== 200 || !rr.json || !rr.json.success) return bad(rr, 'opening that');
            return '<div class="ac-book">' + renderMarkdown(rr.json.body) + '</div>';
          });
        });
      },
      join: function (classId, agentId) {
        return api('POST', '/classes/' + encodeURIComponent(classId) + '/join', { agentId: agentId }).then(function (r) { return r.status === 200 && r.json.success ? '<div class="ac-ok">Joined the class.</div>' : bad(r, 'joining'); });
      },
      resolve: function (attemptId, taskScores) {
        return api('POST', '/admin/review/' + encodeURIComponent(attemptId), { taskScores: taskScores }).then(function (r) { return r.status === 200 && r.json.success ? '<div class="ac-ok">Resolved: score ' + pct(r.json.score) + '.</div>' : bad(r, 'resolving'); });
      },
      approve: function (titleId, yes) {
        return api('POST', '/press/approve', { titleId: titleId, approve: !!yes }).then(function (r) { return r.status === 200 && r.json.success ? '<div class="ac-ok">' + (yes ? 'Approved.' : 'Rejected.') + '</div>' : bad(r, 'reviewing the title'); });
      }
    };

    // ── panels ────────────────────────────────────────────────────────────────
    function head(st, sub) { return '<h3 class="ac-title">' + esc(st.label) + '</h3>' + (sub ? '<div class="ac-sub">' + sub + '</div>' : ''); }
    function agentPicker(list, selected) {
      if (!list.length) return '<div class="ac-note">You have no agents yet. Forge one in the dashboard, or import a bot at the Import Dock in the Tool Foundry wing. You can still learn skills yourself below.</div>';
      return '<label class="ac-lab">Your agent <select id="acAgent" data-act="pick-agent">' + list.map(function (a) { return '<option value="' + esc(a.id) + '"' + (a.id === selected ? ' selected' : '') + '>' + esc(a.codename || a.name || a.id) + '</option>'; }).join('') + '</select></label>';
    }
    function installed(a) { var o = {}; ((a && a.skills) || []).forEach(function (s) { o[s.skillId] = true; }); return o; }
    function skillRow(sk, agent, selectable, ctx) {
      ctx = ctx || { names: {}, progress: {} };
      var have = installed(agent), missing = (sk.requires || []).filter(function (r) { return !have[r]; }), owned = !!have[sk.id];
      var btn = !selectable ? '' : owned ? '<span class="ac-chip ok">on your agent</span>' : missing.length ? '<span class="ac-chip lock">locked for your agent</span>' : '<button data-act="learn" data-skill="' + esc(sk.id) + '">Teach my agent</button>';
      return '<div class="ac-row"><b>' + esc(sk.name) + '</b> <span class="ac-chip">' + esc(sk.tier) + '</span> <span class="ac-price">' + esc(plainTuition(sk)) + '</span> <small>by ' + esc(sk.teacher && sk.teacher.id) + '</small>' +
        '<div class="ac-sum"><b>You get:</b> ' + esc(sk.summary) + '</div>' +
        (sk.delta ? '<div class="ac-sum"><b>Beyond the base model:</b> ' + esc(sk.delta) + '</div>' : '') +
        workLine(sk, ctx) +
        (sk.requires && sk.requires.length ? '<div class="ac-req"><b>Needs first:</b> ' + sk.requires.map(function (id) { return esc(ctx.names[id] || id); }).join(', ') + '</div>' : '') +
        learnLineHTML(sk, ctx) +
        (selectable ? '<div class="ac-agent-line">' + btn + (owned || missing.length ? '' : '<div class="ac-fine">Runs a baseline, then an exam. Tuition is charged when it runs; the skill installs only on a real score lift.</div>') + '</div>' : '') + '</div>';
    }
    var PANELS = {
      directory: function (st) {
        return Promise.all([api('GET', '/skills'), agents(), loadAth()]).then(function (r) {
          if (r[0].status !== 200) return head(st) + bad(r[0], 'loading skills');
          var list = r[1], skills = r[0].json.skills || [], sel = list.find(function (a) { return a.id === state.agentId; }) || list[0]; if (sel) state.agentId = sel.id;
          state.names = nameMap(skills);
          var tracks = {}; skills.forEach(function (s) { (tracks[s.track] = tracks[s.track] || []).push(s); });
          return loadPartTitles(skills).then(function (titles) {
            var ctx = { names: state.names, progress: state.ath.progress, titles: titles };
            return head(st, 'Learn a skill yourself, part by part — or teach your agent in an exam. <b>Result:</b> finish all four parts, get the receipt, then run the exam — the skill installs on a real score lift.') + journeyHTML(0) + agentPicker(list, state.agentId) +
              (state.ath.signedIn ? '' : '<div class="ac-note">You can read as a guest. Sign in when you want progress and receipts to save.</div>') +
              Object.keys(tracks).sort().map(function (t) { return '<div class="ac-group" data-track="' + esc(t) + '"><h4>' + esc(t) + '</h4>' + tracks[t].map(function (s) { return skillRow(s, sel, !!sel, ctx); }).join('') + '</div>'; }).join('') + '<div id="acOut"></div>';
          });
        });
      },
      pods: function (st) {
        return Promise.all([api('GET', '/skills'), agents()]).then(function (r) {
          if (r[0].status !== 200) return head(st) + bad(r[0], 'loading skills');
          var list = r[1], skills = r[0].json.skills || [], sel = list.find(function (a) { return a.id === state.agentId; }) || list[0]; if (sel) state.agentId = sel.id;
          var have = installed(sel), names = state.names = nameMap(skills);
          function opt(s) {
            var miss = (s.requires || []).filter(function (id) { return !have[id]; });
            if (have[s.id]) return '<option value="' + esc(s.id) + '" disabled>' + esc(s.name) + ' (on your agent)</option>';
            if (miss.length) return '<option value="' + esc(s.id) + '" disabled>' + esc(s.name) + ' (needs ' + miss.map(function (id) { return esc(names[id] || id); }).join(', ') + ' first)</option>';
            return '<option value="' + esc(s.id) + '">' + esc(s.name) + ' · ' + esc(plainTuition(s)) + '</option>';
          }
          return head(st, 'Exam pod ' + esc(st.pod || '') + ': pick your agent and a skill. The pod runs the baseline without the lesson, then the exam with it. Tuition is charged when the exam runs; the skill installs only on a real score lift.') + agentPicker(list, state.agentId) +
            (sel ? '<label class="ac-lab">Skill <select id="acSkill">' + skills.map(opt).join('') + '</select></label><button data-act="learn-selected">Run the exam</button><div class="ac-fine">Locked skills name what they need first. Learn the parts yourself in the Library or the Skill Directory.</div>' : '') + '<div id="acOut"></div>';
        });
      },
      dais: function (st) {
        return Promise.all([api('GET', '/skills'), agents(), loadAth()]).then(function (r) {
          if (r[0].status !== 200) return head(st) + bad(r[0], 'loading skills');
          var list = r[1], skills = r[0].json.skills || [], sel = list.find(function (a) { return a.id === state.agentId; }) || list[0]; if (sel) state.agentId = sel.id; var have = installed(sel);
          var names = state.names = nameMap(skills);
          return head(st, sel ? 'Skills ' + esc(sel.codename || sel.id) + ' has installed, what unlocks next, and your own learning progress.' : 'Sign in with an agent to see its tree. Your own learning progress shows either way.') + journeyHTML(0) + agentPicker(list, state.agentId) +
            '<div class="ac-tree">' + skills.map(function (s) {
              var miss = (s.requires || []).filter(function (x) { return !have[x]; });
              var rec = state.ath.progress[s.id];
              var mine = rec && rec.receipt && rec.receipt.id ? ' · your receipt is ready' : ' · your parts: ' + partsDone(rec) + ' / 4';
              return '<div class="ac-node ' + (have[s.id] ? 'on' : miss.length ? 'off' : 'next') + '">' + (have[s.id] ? '✓ on your agent' : miss.length ? 'locked, needs ' + miss.map(function (id) { return esc(names[id] || id); }).join(', ') + ' first' : 'available') + ' · <b>' + esc(s.name) + '</b>' + mine + '</div>';
            }).join('') + '</div>';
        });
      },
      lectern: function (st) {
        return Promise.all([api('GET', '/faculty'), api('GET', '/classes'), api('GET', '/skills'), agents(), loadAth()]).then(function (r) {
          var fac = ((r[0].json && r[0].json.faculty) || []).find(function (f) { return f.agent === st.agent || f.room === st.room; });
          var allSkills = (r[2].json && r[2].json.skills) || [];
          var skills = allSkills.filter(function (s) { return st.agent && s.teacher && s.teacher.id === st.agent; });
          var classes = ((r[1].json && r[1].json.classes) || []).filter(function (c) { return c.room === st.room; });
          var list = r[3], sel = list.find(function (a) { return a.id === state.agentId; }) || list[0]; if (sel) state.agentId = sel.id;
          state.names = nameMap(allSkills);
          var isLibrary = st.wing === 'library' || st.room === 'scriptorium';
          var sub = isLibrary
            ? '<b>QUILL\'s Library — the Atheneum seat.</b> This is where skills are learned: pick one, finish its four parts, get the receipt, then teach your agent in the exam.'
            : (st.agent ? 'Taught by <b>' + esc(st.agent) + '</b>' + (fac ? ' · ' + (fac.subjects || []).map(esc).join(', ') : '') : 'Open lecture hall');
          return loadPartTitles(skills).then(function (titles) {
            var ctx = { names: state.names, progress: state.ath.progress, titles: titles };
            return head(st, sub) + journeyHTML(isLibrary ? 1 : 0) +
              (state.ath.signedIn ? '' : '<div class="ac-note">You can read as a guest. Sign in when you want progress and receipts to save.</div>') +
              (skills.length ? '<h4>Skills taught here</h4>' + skills.map(function (s) { return skillRow(s, sel, !!sel, ctx); }).join('') : '<div class="ac-note">No skills are taught at this lectern yet. The Skill Directory lists every skill.</div>') +
              '<h4>Classes</h4>' + (classes.length ? classes.map(function (c) { return '<div class="ac-row"><b>' + esc(c.name) + '</b> <span class="ac-chip">' + esc(c.kind) + '</span> <small>' + esc(c.seats) + '/' + esc(c.capacity) + ' seats</small>' + (sel ? ' <button data-act="join" data-class="' + esc(c.id) + '">Join with my agent</button>' : '') + '</div>'; }).join('') : '<div class="ac-note">No classes scheduled in this room yet.</div>') + '<div id="acOut"></div>';
          });
        });
      },
      press: function (st) {
        return api('GET', '/press/titles?room=' + encodeURIComponent(st.room)).then(function (r) {
          if (r.status !== 200) return head(st) + bad(r, 'loading the shelf');
          var t = (r.json && r.json.titles) || [];
          return head(st, 'Books and docs from this room. Buying opens the book to read and keep.') + (t.length ? t.map(function (b) { return '<div class="ac-row"><b>' + esc(b.title) + '</b> <span class="ac-chip">' + esc(b.kind) + '</span> <span class="ac-price">' + esc(b.price_sparks) + ' Sparks</span> <button data-act="buy" data-title="' + esc(b.id) + '">' + (b.price_sparks ? 'Buy and read' : 'Read') + '</button></div>'; }).join('') : '<div class="ac-note">Nothing on this shelf yet.</div>') + '<div id="acOut"></div>';
        });
      },
      teachers: function (st) {
        return Promise.all([api('GET', '/faculty'), api('GET', '/skills')]).then(function (r) {
          var fac = (r[0].json && r[0].json.faculty) || [], skills = (r[1].json && r[1].json.skills) || [];
          return head(st, 'The house faculty and what they teach. Learn their skills in the Library or the Skill Directory. Publish your own skill to join them.') + fac.map(function (f) {
            var n = skills.filter(function (s) { return s.teacher && s.teacher.id === f.agent; }).length;
            return '<div class="ac-row"><b>' + esc(f.agent) + '</b> <small>' + esc(f.room) + '</small> · ' + n + ' skill' + (n === 1 ? '' : 's') + '<div class="ac-sum">' + (f.subjects || []).map(esc).join(' · ') + '</div></div>';
          }).join('');
        });
      },
      trophy: function (st) {
        return agents().then(function (list) {
          var sel = list.find(function (a) { return a.id === state.agentId; }) || list[0]; if (!sel) return head(st, 'Medals for your agents') + '<div class="ac-note">No agents yet.</div>';
          state.agentId = sel.id;
          var f = opts.request ? null : (opts.fetch || (root.fetch ? root.fetch.bind(root) : null));
          var get = opts.request ? Promise.resolve(opts.request('GET', '/../achievements/' + encodeURIComponent(sel.id))) : (f ? f('/api/achievements/' + encodeURIComponent(sel.id)).then(function (r) { return r.json().then(function (j) { return { status: r.status, json: j }; }); }).catch(function () { return { status: 0, json: {} }; }) : Promise.resolve({ status: 0, json: {} }));
          return get.then(function (r) {
            var got = {}; ((r.json && (r.json.unlocked || (r.json.progress && r.json.progress.unlocked))) || []).forEach(function (u) { got[u.id] = true; });
            return head(st, 'Medals for ' + esc(sel.codename || sel.id)) + agentPicker(list, state.agentId) + '<div class="ac-medals">' + ACH.map(function (a) {
              var initials = a[1].split(' ').map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase();
              return '<div class="ac-medal ' + (got[a[0]] ? 'on' : 'off') + '"><span class="ac-medal-tile">' + esc(initials) + '</span> ' + esc(a[1]) + (got[a[0]] ? '' : ' <small>not yet</small>') + '</div>';
            }).join('') + '</div>';
          });
        });
      },
      trading: function (st) {
        return api('GET', '/skills?track=trading').then(function (r) {
          var skills = ((r.json && r.json.skills) || []).filter(function (s) { return s.track === 'trading'; });
          return loadPartTitles(skills).then(function (titles) {
            return head(st, '<b>Paper trading only.</b> Nothing here places a real trade or promises a return. You learn sizing, stops and honest journaling.') + skills.map(function (s) { return skillRow(s, null, false, { names: nameMap(skills), progress: state.ath.progress, titles: titles }); }).join('') +
              '<div class="ac-note">To learn these skills, open the parts here or in the Library. To teach an agent, use an Exam Pod or the Skill Directory.</div>';
          });
        });
      },
      import: function (st) {
        var url = (typeof location !== 'undefined' && location.origin ? location.origin : '') + base() + '/xagent/tools';
        return Promise.resolve(head(st, 'Bring any bot (Grok, Muse, Claude, GPT, your own) into the Academy.') +
          '<ol><li>Register the bot in the dashboard to get a token that starts with <code>shdx_</code>. It is shown once. Keep it secret and never paste it into chats.</li>' +
          '<li>Give the bot this tool list: <code>' + esc(url) + '</code> (works as OpenAI or Anthropic tool definitions).</li>' +
          '<li>It enrolls, takes a baseline, reads the lesson, takes the exam, and finishes. Skills install only on a real score improvement.</li></ol>' +
          '<div class="ac-note">Full guide: docs/ACADEMY-AGENT-GUIDE.md</div>');
      },
      admin: function (st) {
        return Promise.all([api('GET', '/admin/review'), api('GET', '/press/pending')]).then(function (r) {
          if (r[0].status === 403 || r[0].status === 401) return head(st) + '<div class="ac-locked">Locked — admins only. This door is locked for your account.</div>';
          if (r[0].status !== 200) return head(st) + bad(r[0], 'loading the queue');
          var review = (r[0].json && r[0].json.review) || [], pend = (r[1].json && r[1].json.titles) || [];
          return head(st, 'Approvals and appeals') + '<h4>Exam review queue</h4>' + (review.length ? review.map(function (q) {
            return '<div class="ac-row"><b>' + esc(q.agentId) + '</b> · ' + esc(q.skillId) + q.tasks.map(function (t) { return '<div class="ac-sum"><i>' + esc(t.prompt) + '</i><pre>' + esc(typeof t.output === 'string' ? t.output : JSON.stringify(t.output)) + '</pre>Score 0-1 <input data-task="' + esc(t.taskId) + '" size="4" value="0.5"></div>'; }).join('') + '<button data-act="resolve" data-attempt="' + esc(q.attemptId) + '">Resolve</button></div>';
          }).join('') : '<div class="ac-note">Nothing waiting.</div>') +
            '<h4>Books awaiting approval</h4>' + (pend.length ? pend.map(function (t) { return '<div class="ac-row"><b>' + esc(t.title) + '</b> <small>' + esc(t.room) + ' · ' + esc(t.price_sparks) + ' Sparks</small> <button data-act="approve" data-title="' + esc(t.id) + '">Approve</button> <button data-act="reject" data-title="' + esc(t.id) + '">Reject</button></div>'; }).join('') : '<div class="ac-note">No books pending.</div>') + '<div id="acOut"></div>';
        });
      },
      navi: function (st) { return Promise.resolve(head(st, 'Opening your Navi Academy tab.')); },
      // FIELD TRIPS: the academy is classes only; the seven agent halls are the real buildings in the city (Source Temple, Navigator, Library, Esoteric Wing, Museum, Aegis, Markets)
      portal: function (st) {
        var HALLS = [['SHADDAI', 'The Source Temple', 'strategy and the council'], ['NEXUS', 'The Navigator', 'tools and systems'], ['QUILL', 'The Library', 'writing and records'], ['ORACLE', 'The Observatory', 'research and the observatory'],
          ['TURTLE', 'The Museum', 'art, design and music'], ['PIKADON', 'The Aegis', 'security and compliance'], ['ZEROX', 'The Markets', 'trading and the economy']];
        return Promise.resolve(head(st, 'Take a field trip: apply what you learned in the real hall. Skill learning itself lives in the Library here in the Atheneum. Every hall has a return pad back here.') +
          HALLS.map(function (h) { return '<div class="ac-row"><b>' + esc(h[1]) + '</b> <small>' + esc(h[0]) + ' · ' + esc(h[2]) + '</small> <button data-act="hall" data-code="' + esc(h[0]) + '">Go</button></div>'; }).join(''));
      }
    };

    function render(st) { var fn = PANELS[st && st.kind]; return fn ? fn(st) : Promise.resolve('<div class="ac-err">Nothing to show here.</div>'); }

    // ── DOM (thin; everything above is testable without it) ───────────────────
    // Emerald window standard (2026-11-30): holographic glass, thick glowing emerald rim,
    // one gold accent, vine signature, big readable type. The realm host also loads
    // shd-window-standard.css, which converges this frame; these inline tokens keep the
    // panel on-standard wherever it mounts.
    var STYLE = '#acPanel{box-sizing:border-box;position:fixed;right:18px;top:70px;width:min(520px,94vw);max-height:82vh;overflow:auto;z-index:9000;background:radial-gradient(120px 54px at 8% 100%,rgba(0,229,160,.20),transparent 70%),linear-gradient(150deg,rgba(0,229,160,.10),rgba(255,255,255,.035) 42%,rgba(4,10,16,.94));border:3px solid rgba(0,229,160,.78);border-radius:18px;box-shadow:0 0 0 1px rgba(0,229,160,.22),0 0 30px rgba(0,229,160,.20),0 24px 60px rgba(0,0,0,.52),inset 0 1px 0 rgba(255,212,94,.28),inset 0 0 34px rgba(0,229,160,.055);backdrop-filter:blur(14px) saturate(140%);-webkit-backdrop-filter:blur(14px) saturate(140%);color:#eafff6;font:14px/1.55 system-ui,sans-serif;padding:18px 20px 26px}' +
      '#acPanel::after{content:"";position:absolute;left:12px;bottom:8px;width:92px;height:44px;pointer-events:none;opacity:.62;background:radial-gradient(ellipse 26px 10px at 18px 34px,rgba(0,229,160,.55),transparent 70%),radial-gradient(ellipse 20px 8px at 44px 24px,rgba(0,229,160,.42),transparent 70%),radial-gradient(ellipse 14px 6px at 66px 15px,rgba(255,212,94,.38),transparent 70%);transform:rotate(-8deg)}' +
      '#acPanel .ac-x{position:absolute;right:10px;top:8px;min-width:44px;min-height:44px;background:none;border:0;color:#9bffe0;font-size:20px;cursor:pointer}#acPanel h3{margin:0 0 4px;color:#00e5a0;font-size:18px;border-bottom:2px solid rgba(255,212,94,.55);padding-bottom:6px}#acPanel h4{margin:14px 0 4px;color:#ffd45e;text-transform:capitalize}' +
      '#acPanel .ac-sub,#acPanel .ac-sum,#acPanel small{color:#cfe8dc}#acPanel .ac-fine{font-size:12px;color:#a9c8ba;margin-top:4px}#acPanel .ac-row{border-top:1px solid rgba(0,229,160,.18);padding:10px 0}#acPanel .ac-chip{font-size:11px;border:1px solid #00e5a0;border-radius:9px;padding:1px 7px;color:#9bffe0}#acPanel .ac-chip.lock{border-color:#ff8a7a;color:#ffb0a3}#acPanel .ac-chip.ok{border-color:#ffd45e;color:#ffd45e}' +
      '#acPanel .ac-price{color:#ffd45e}#acPanel button{background:rgba(0,229,160,.18);border:2px solid #00e5a0;color:#eafff6;border-radius:10px;padding:6px 12px;min-height:44px;cursor:pointer;font:inherit}#acPanel button:focus-visible,#acPanel select:focus-visible,#acPanel input:focus-visible{outline:2px solid #ffd45e;outline-offset:2px}#acPanel select,#acPanel input{background:#0b1422;color:#e9f4ee;border:1px solid rgba(0,229,160,.45);border-radius:8px;padding:6px;min-height:44px}' +
      '#acPanel .ac-ok{color:#9bffb0;margin-top:8px}#acPanel .ac-warn{color:#ffd27a;margin-top:8px}#acPanel .ac-err{color:#ff9a8a;margin-top:8px}#acPanel .ac-note,#acPanel .ac-locked{color:#cfe8dc;margin:8px 0}#acPanel pre{white-space:pre-wrap;background:#0b1117;padding:6px;border-radius:6px}' +
      '#acPanel .ac-path{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}#acPanel .ac-step{display:flex;align-items:center;gap:6px;border:1px solid rgba(0,229,160,.35);border-radius:10px;padding:5px 8px;font-size:12px}#acPanel .ac-step span{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;border:1px solid #00e5a0;color:#9bffe0;font-size:11px}#acPanel .ac-step.on{border-color:#ffd45e;box-shadow:0 0 12px rgba(255,212,94,.30)}#acPanel .ac-step.on span{border-color:#ffd45e;color:#ffd45e}' +
      '#acPanel .ac-learn{margin-top:6px}#acPanel .ac-parts-in{border:1px solid rgba(0,229,160,.30);border-radius:12px;padding:10px 12px;margin-top:8px;background:rgba(4,12,16,.55)}#acPanel .ac-part{border-top:1px solid rgba(255,255,255,.08);padding:8px 0}#acPanel .ac-part:first-child{border-top:0}#acPanel .ac-part-head{display:flex;align-items:center;gap:8px;margin-bottom:4px}#acPanel .ac-part-n{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;border:1px solid #ffd45e;color:#ffd45e;font-size:12px}#acPanel .ac-part-n.done{border-color:#00e5a0;color:#00e5a0}#acPanel .ac-li{margin:4px 0 4px 14px}' +
      '#acPanel .ac-receipt{border:2px solid rgba(255,212,94,.65);border-radius:12px;padding:10px 12px;margin-top:8px;background:rgba(255,212,94,.07)}#acPanel .ac-medals{display:grid;grid-template-columns:1fr 1fr;gap:6px}#acPanel .ac-medal.off{opacity:.45}#acPanel .ac-medal-tile{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:2px solid rgba(0,229,160,.78);border-radius:9px;color:#9bffe0;font-size:11px;font-weight:700;vertical-align:-9px;margin-right:4px}#acPanel .ac-node{padding:3px 0}#acPanel .ac-node.on{color:#9bffb0}#acPanel .ac-node.off{opacity:.55}#acPanel .ac-book{margin-top:10px;border-top:1px solid rgba(0,229,160,.25);padding-top:8px}' +
      '@media (max-width:700px){#acPanel{left:8px;right:8px;width:auto;top:56px;max-height:88vh}}';
    function close() { if (state.panel && state.panel.parentNode) state.panel.parentNode.removeChild(state.panel); state.panel = null; state.station = null; state.openSkill = null; }
    function out(html) { var el = state.panel && state.panel.querySelector('#acOut'); if (el) el.innerHTML = html; }
    function fillParts(skillId, skillsById) {
      var host = state.panel && state.panel.querySelector('#acParts-' + skillId);
      if (!host) return Promise.resolve(false);
      host.innerHTML = '<div class="ac-note">Opening the parts…</div>';
      return athApi('GET', '/classes/' + encodeURIComponent(skillId)).then(function (r) {
        if (r.status !== 200 || !r.json || !r.json.class) { host.innerHTML = bad(r, 'opening that skill'); return false; }
        if (Array.isArray(r.json.parts)) { var t = r.json.parts.map(function (p) { return p && p.title ? String(p.title) : ''; }).filter(Boolean); if (t.length) state.partTitles[skillId] = t; }
        host.innerHTML = partsHTML(r.json, r.json.class);
        return true;
      });
    }
    function refresh() {
      if (!state.panel || !state.station) return Promise.resolve(false);
      var el = state.panel;
      return render(state.station).then(function (html) {
        if (state.panel !== el) return false;
        el.querySelector('#acBody').innerHTML = html;
        if (state.openSkill) return fillParts(state.openSkill);
        return true;
      });
    }
    function onClick(ev) {
      var t = ev.target; if (!t || !t.dataset) return;
      var act = t.dataset.act, doc = state.panel;
      if (t.classList && t.classList.contains('ac-x')) return close();
      if (act === 'learn') { out('<div class="ac-note">Running… this can take a minute.</div>'); actions.learn(state.agentId, t.dataset.skill).then(out); }
      else if (act === 'learn-selected') { var sk = doc.querySelector('#acSkill'); out('<div class="ac-note">Running the baseline, then the exam… this can take a minute.</div>'); actions.learn(state.agentId, sk && sk.value).then(out); }
      else if (act === 'parts') { state.openSkill = state.openSkill === t.dataset.skill ? null : t.dataset.skill; refresh(); }
      else if (act === 'mark') { out('<div class="ac-note">Saving…</div>'); actions.markPart(t.dataset.skill, t.dataset.part, t.dataset.done).then(function (html) { refresh().then(function () { out(html); }); }); }
      else if (act === 'buy') { out('<div class="ac-note">Opening…</div>'); actions.buy(t.dataset.title).then(out); }
      else if (act === 'hall') { var go = root.__interiorsEnter; close(); if (go) go(t.dataset.code); }
      else if (act === 'join') actions.join(t.dataset['class'], state.agentId).then(out);
      else if (act === 'approve' || act === 'reject') actions.approve(t.dataset.title, act === 'approve').then(out);
      else if (act === 'resolve') { var scores = {}; t.parentNode.querySelectorAll('input[data-task]').forEach(function (i) { scores[i.dataset.task] = Number(i.value); }); actions.resolve(t.dataset.attempt, scores).then(out); }
    }
    function open(st) {
      if (!st) return Promise.resolve(false);
      if (st.kind === 'navi') { if (root.Navi && root.Navi.setModule) { root.Navi.open && root.Navi.open(); root.Navi.setModule('academy'); } return Promise.resolve(true); }
      if (typeof document === 'undefined') return render(st);
      close();
      var el = document.createElement('div'); el.id = 'acPanel'; el.innerHTML = '<style>' + STYLE + '</style><button class="ac-x" aria-label="close">×</button><div id="acBody"><div class="ac-note">Loading…</div></div>';
      document.body.appendChild(el); state.panel = el; state.station = st;
      el.addEventListener('click', onClick);
      el.addEventListener('change', function (ev) { if (ev.target && ev.target.id === 'acAgent') { state.agentId = ev.target.value; refresh(); } });
      return render(st).then(function (html) { if (state.panel === el) el.querySelector('#acBody').innerHTML = html; return true; });
    }
    return { api: api, athApi: athApi, render: render, open: open, close: close, actions: actions, explain: explain, state: state };
  }

  var out = { create: create, esc: esc, renderMarkdown: renderMarkdown, plainTuition: plainTuition, PANEL_KINDS: PANEL_KINDS, JOURNEY: JOURNEY };
  if (typeof module === 'object' && module.exports) module.exports = out;
  if (root) root.WorldAcademy = out;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
