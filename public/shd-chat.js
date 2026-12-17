/* SHADDAI V119 — COMMAND CHAT. One chat for everything you work with:
     Council (7)     answers from each agent's knowledge base            POST /api/bridge/ask
     Forged agents   same, speaking as your agent (borrowing its council model's knowledge)
     Outside bots    a real two-way channel with Grok Bot / Muse / any MCP bot   /api/bridge/chat/threads/:id
   Slash commands run real workflows and skills on the server and show progress, results and approvals inline.
   History is kept in this browser; bot messages and runs live on the server. Restore the old chat: localStorage.shd_legacy_nav = '1'. */
(function () {
  'use strict';
  var COUNCIL = [['SHADDAI', 'Orchestrator'], ['NEXUS', 'Architect'], ['ZEROX', 'Markets'], ['ORACLE', 'Research'], ['TURTLE', 'Creative'], ['QUILL', 'Writing'], ['PIKADON', 'Security']];
  var COMMANDS = [
    { c: '/price', d: 'Live prices', arg: 'btc eth' },
    { c: '/news', d: 'Crypto news + Hacker News' },
    { c: '/research', d: 'Web + Wikipedia on a topic', arg: 'mangroves' },
    { c: '/report', d: 'Your account: agents, plots, balance, classes' },
    { c: '/mood', d: 'Fear & greed right now' },
    { c: '/weather', d: 'Weather for a city', arg: 'london' },
    { c: '/define', d: 'Define a word', arg: 'garden' },
    { c: '/calc', d: 'Do some math', arg: '12 * (3 + 4)' },
    { c: '/run', d: 'Run anything by name (fuzzy)', arg: 'crypto analysis' },
    { c: '/learn', d: 'Teach this agent a skill: it runs it free forever', arg: 'price pulse' },
    { c: '/library', d: 'Browse 180+ ready-made workflows', arg: 'search' },
    { c: '/skills', d: 'List the skills you can run' },
    { c: '/clear', d: 'Clear this conversation' }
  ];
  var legacy = function () { return document.documentElement.classList.contains('shd-legacy-nav'); };
  var root, railEl, headEl, msgsEl, inputEl, sendEl, menuEl, hintEl, targets = [], cur = null, busy = false, pollTimer = null, botSeq = 0, skillsCache = null;

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'class') e.className = attrs[k]; else if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] != null) e.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function uid() { try { return localStorage.getItem('shd_userid') || ''; } catch (e) { return ''; } }
  function hdr(json) { var o = {}; if (json) o['Content-Type'] = 'application/json'; try { var t = localStorage.getItem('shd_token') || (window.SHD_AUTH && window.SHD_AUTH.token) || ''; if (t) o.Authorization = 'Bearer ' + t; } catch (e) { /* ignore */ } return o; }
  function api(method, path, body) {
    return fetch(path, { method: method, headers: hdr(!!body), credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { d._s = r.status; return d; }); });
  }
  function toast(m) { try { if (typeof window.notify === 'function') window.notify(m); } catch (e) { /* ignore */ } }
  function key(t) { return t.type + ':' + t.id; }

  /* ── agent icons: sleek glyph set + your own upload, stored in this browser ── */
  var ACCENT = { SHADDAI: '#00e5a0', NEXUS: '#5fe0ff', ZEROX: '#e8c45c', ORACLE: '#b06aff', TURTLE: '#7ee787', QUILL: '#ff8fb2', PIKADON: '#ff5a6a' };
  var GLYPHS = {
    orb: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6"/>',
    bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6z"/>',
    eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    leaf: '<path d="M5 19C5 10 12 4 20 4c0 8-6 15-15 15z"/><path d="M5 19c3-6 7-9 11-11"/>',
    feather: '<path d="M20 4c-6 0-12 6-13 13l-2 3 3-2C15 17 20 11 20 4z"/><path d="M7 17 17 7"/>',
    shield: '<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    moon: '<path d="M20 14A8 8 0 1 1 10 4a6.5 6.5 0 0 0 10 10z"/>',
    flame: '<path d="M12 3c1 4-4 6-4 10a4.5 4.5 0 0 0 9 0c0-2-1-3.5-2-5 0 2-1 3-2 3 .5-3 0-6-1-8z"/>',
    wave: '<path d="M2 9c3-3 6-3 9 0s6 3 9 0M2 15c3-3 6-3 9 0s6 3 9 0"/>',
    gem: '<path d="M7 3h10l4 6-9 12L3 9z"/><path d="M3 9h18M12 21L8.5 9 12 3l3.5 6"/>',
    key: '<circle cx="8" cy="15" r="4.5"/><path d="M11.5 11.5 20 3M16 7l3 3"/>',
    crown: '<path d="M3 18h18M4 18 3 8l6 4 3-7 3 7 6-4-1 10z"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5 13 13l-4.5 2.5L11 11z"/>',
    spark: '<path d="M12 2v6M12 16v6M2 12h6M16 12h6M5 5l4 4M15 15l4 4M19 5l-4 4M9 15l-4 4"/>'
  };
  function iconStore() { try { return JSON.parse(localStorage.getItem('shd_agent_icons') || '{}'); } catch (e) { return {}; } }
  function iconFor(t) { return iconStore()[key(t)] || null; }
  function accentFor(t) { return ACCENT[(t.type === 'council' ? t.id : t.model || '')] || '#00e5a0'; }
  function glyphSvg(name, color) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', color || 'currentColor'); s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = GLYPHS[name] || GLYPHS.orb; return s;
  }
  function setIcon(t, choice) {
    var s = iconStore(); if (choice) s[key(t)] = choice; else delete s[key(t)];
    try { localStorage.setItem('shd_agent_icons', JSON.stringify(s)); } catch (e) { toast('That image is too large to keep here.'); return; }
    rail(); if (cur && key(cur) === key(t)) select(cur);
    try { document.querySelectorAll('.agent-3d-card[data-agent="' + t.name + '"] .agent-3d-avatar').forEach(function (el) { el.textContent = ''; el.appendChild(avatar(t)); }); } catch (e) { /* cards not on screen */ }
  }
  function iconPicker(t) {
    var old = document.getElementById('cxPick'); if (old) { old.remove(); return; }
    var panel = h('div', { id: 'cxPick', class: 'cx-pick', role: 'dialog', 'aria-label': 'Choose an icon for ' + t.name });
    panel.appendChild(h('div', { class: 'cx-pick-h' }, [h('b', { text: t.name + ' icon' }), h('button', { type: 'button', class: 'cx-pick-x', text: '✕', 'aria-label': 'Close', onclick: function () { panel.remove(); } })]));
    panel.appendChild(h('button', { type: 'button', class: 'cx-pick-portrait', text: 'Use portrait', onclick: function () { setIcon(t, null); panel.remove(); } }));
    var grid = h('div', { class: 'cx-pick-grid' });
    Object.keys(GLYPHS).forEach(function (g) {
      var b = h('button', { type: 'button', class: 'cx-pick-glyph', 'aria-label': g + ' icon', style: 'color:' + accentFor(t), onclick: function () { setIcon(t, { kind: 'glyph', value: g }); panel.remove(); } });
      b.appendChild(glyphSvg(g)); grid.appendChild(b);
    });
    panel.appendChild(grid);
    var file = h('input', { type: 'file', accept: 'image/*', class: 'cx-pick-file', 'aria-label': 'Upload your own icon image' });
    file.addEventListener('change', function () {
      var f = file.files && file.files[0]; if (!f) return;
      var img = new Image(); img.onload = function () {
        var c = document.createElement('canvas'); c.width = c.height = 128; var x = c.getContext('2d');
        var s = Math.min(img.width, img.height); x.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128);
        setIcon(t, { kind: 'upload', value: c.toDataURL('image/png') }); panel.remove();
      }; img.src = URL.createObjectURL(f);
    });
    panel.appendChild(h('label', { class: 'cx-pick-up' }, ['Upload your own', file]));
    headEl.parentNode.insertBefore(panel, headEl.nextSibling);
  }
  window.shdAgentIcon = { get: function (name) { return iconStore()['council:' + String(name).toUpperCase()] || null; }, glyphs: Object.keys(GLYPHS) };

  /* ── safe markdown-lite (no innerHTML): code fences, inline code, bold, links ── */
  function inline(parent, text) {
    var re = /(`[^`\n]+`|\*\*[^*\n]+\*\*|https?:\/\/[^\s<>)]+)/g, last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var t = m[0];
      if (t[0] === '`') parent.appendChild(h('code', { text: t.slice(1, -1) }));
      else if (t[0] === '*') parent.appendChild(h('strong', { text: t.slice(2, -2) }));
      else parent.appendChild(h('a', { href: t, target: '_blank', rel: 'noopener noreferrer', text: t.length > 48 ? t.slice(0, 47) + '…' : t }));
      last = m.index + t.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }
  function rich(text) {
    var box = h('div', { class: 'cx-rich' }), parts = String(text).split(/```/);
    parts.forEach(function (p, i) {
      if (i % 2 === 1) {
        var code = p.replace(/^[a-zA-Z0-9_-]*\n/, '');
        box.appendChild(h('div', { class: 'cx-code' }, [h('button', { type: 'button', class: 'cx-copy', text: 'Copy', onclick: function (e) { try { navigator.clipboard.writeText(code); e.target.textContent = 'Copied'; setTimeout(function () { e.target.textContent = 'Copy'; }, 1200); } catch (x) { /* ignore */ } } }), h('pre', null, [h('code', { text: code })])]));
      } else p.split(/\n{2,}/).forEach(function (para) { if (!para.trim()) return; var d = h('p'); para.split('\n').forEach(function (line, j) { if (j) d.appendChild(h('br')); inline(d, line); }); box.appendChild(d); });
    });
    return box;
  }

  /* ── history (this browser) ── */
  function load(t) { try { return JSON.parse(localStorage.getItem('shd_chat2_' + key(t)) || '[]'); } catch (e) { return []; } }
  function save(t, list) { try { localStorage.setItem('shd_chat2_' + key(t), JSON.stringify(list.slice(-60))); } catch (e) { /* ignore */ } }
  var convo = [];
  function push(m) { convo.push(m); if (cur && cur.type !== 'bot') save(cur, convo.filter(function (x) { return x.kind !== 'run'; })); draw(m); scroll(); }
  function scroll() { msgsEl.scrollTop = msgsEl.scrollHeight; }

  /* ── bubbles ── */
  function who(m) { return m.role === 'user' ? 'You' : (m.name || (cur && cur.name) || 'Agent'); }
  function draw(m) {
    if (m.kind === 'run') return; // run cards are drawn by their own poller
    var me = m.role === 'user', b = h('div', { class: 'cx-msg ' + (me ? 'me' : m.role === 'sys' ? 'sys' : 'ai'), 'data-id': m.id || '' });
    if (m.role !== 'sys') b.appendChild(h('div', { class: 'cx-who' }, [h('b', { text: who(m) }), m.at ? h('span', { text: new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) : null]));
    b.appendChild(m.role === 'user' ? h('div', { class: 'cx-rich' }, [h('p', { text: m.text })]) : rich(m.text));
    if (m.sources && m.sources.length) b.appendChild(h('div', { class: 'cx-src' }, m.sources.slice(0, 4).map(function (s) { return h('i', { text: s }); })));
    if (m.role === 'assistant') { var t = targetByName(m.name || (cur && cur.name)); var row = h('div', { class: 'cx-rowmsg' }, [t ? avatar(t) : null, b]); msgsEl.appendChild(row); }
    else msgsEl.appendChild(b);
  }
  function sys(text) { push({ role: 'sys', text: text }); }
  function typing(on) { var t = document.getElementById('cxTyping'); if (t) t.remove(); if (on) { msgsEl.appendChild(h('div', { id: 'cxTyping', class: 'cx-msg ai typing' }, [h('span'), h('span'), h('span')])); scroll(); } }

  /* ── run cards (workflows / skills) ── */
  function summarize(out) { var t = String(out || ''); try { var j = JSON.parse(t); t = JSON.stringify(j, null, 1); } catch (e) { /* plain */ } return t.length > 900 ? t.slice(0, 900) + '\n…' : t; }
  function runCard(run, title) {
    var card = h('div', { class: 'cx-run' }), head = h('div', { class: 'cx-run-h' }, [h('b', { text: title }), h('i', { text: 'queued' })]), steps = h('div', { class: 'cx-run-steps' }), out = h('div', { class: 'cx-run-out' }), act = h('div', { class: 'cx-run-act' });
    card.appendChild(head); card.appendChild(steps); card.appendChild(act); card.appendChild(out); msgsEl.appendChild(card); scroll();
    var tries = 0;
    (function poll() {
      api('GET', '/api/bridge/runs').then(function (d) {
        var r = ((d && d.runs) || []).filter(function (x) { return x.run_id === run.run_id; })[0];
        if (!r) { head.lastChild.textContent = 'not found'; return; }
        head.lastChild.textContent = r.status.replace('_', ' '); head.className = 'cx-run-h s-' + r.status;
        steps.textContent = ''; r.progress.forEach(function (s) { steps.appendChild(h('span', { class: 'cx-step ' + s.status, text: s.name.replace(/^\d+\.\s*/, '') })); });
        act.textContent = '';
        if (r.status === 'awaiting_approval') { act.appendChild(h('button', { type: 'button', class: 'cx-btn', text: 'Approve', onclick: function () { api('POST', '/api/bridge/runs/' + encodeURIComponent(r.run_id) + '/approve').then(poll); } })); act.appendChild(h('button', { type: 'button', class: 'cx-btn ghost', text: 'Deny', onclick: function () { api('POST', '/api/bridge/runs/' + encodeURIComponent(r.run_id) + '/deny').then(poll); } })); }
        if (r.outputs) { out.textContent = ''; Object.keys(r.outputs).forEach(function (k) { out.appendChild(h('details', null, [h('summary', { text: k.replace(/^\d+\.\s*/, '') }), h('pre', { text: summarize(r.outputs[k]) })])); }); }
        if (['succeeded', 'failed', 'cancelled', 'expired'].indexOf(r.status) > -1) { if (r.error) out.appendChild(h('div', { class: 'cx-err', text: r.error })); scroll(); return; }
        if (++tries < 80) setTimeout(poll, 1500); else head.lastChild.textContent = 'still running…';
      });
    })();
  }
  function startRun(wf, params, title) {
    var body = { workflow_id: wf, params: params || {}, idempotency_key: 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) };
    if (cur && cur.type === 'forged') body.agent_id = cur.id;
    api('POST', '/api/bridge/run', body).then(function (d) { if (!d.ok) { sys('Could not start: ' + (d.error || d._s)); return; } runCard(d.run, title); });
  }
  function parseKV(parts) { var o = {}; parts.forEach(function (p) { var i = p.indexOf('='); if (i > 0) o[p.slice(0, i)] = p.slice(i + 1); }); return o; }
  function slash(text) {
    var parts = text.trim().split(/\s+/), cmd = parts[0].toLowerCase(), rest = text.trim().slice(parts[0].length).trim();
    if (cmd === '/clear') { convo = []; save(cur, []); msgsEl.textContent = ''; empty(); return true; }
    if (cmd === '/skills') { loadSkills().then(function (l) { sys(l.length ? 'Runnable skills (' + l.length + '): ' + l.slice(0, 40).map(function (s) { return s.skill + (s.required_input.length ? ' [' + s.required_input.join(',') + ']' : ''); }).join(', ') + (l.length > 40 ? ' …' : '') + '\nRun one with  /skill <id> key=value' : 'No skills available on this server.'); }); return true; }
    if (cmd === '/learn') {
      if (!cur || cur.type !== 'forged') { sys('Open one of YOUR agents first (left list), then /learn <skill or workflow>. Council agents already know their own craft.'); return true; }
      if (!window.shdWords) { sys('The word engine is not loaded.'); return true; }
      window.shdWords.find(rest).then(function (r) { if (!r.ok) { sys(r.message); return; } var body = { agent_id: cur.id }; if (r.kind === 'skill') body.skill = r.id; else body.workflow = r.id;
        api('POST', '/api/bridge/learn', body).then(function (d) { sys(d.ok ? (d.already ? cur.name + ' already knows ' + r.title + '.' : cur.name + ' learned ' + r.title + (d.tuition_sparks && d.tuition_sparks !== '0.00' ? ' (tuition ' + d.tuition_sparks + ' Sparks)' : '') + '. It now runs it free, forever, and it will not use your hourly allowance.') : (d._s === 402 ? 'Out of Sparks. Top up, then try again.' : 'Could not learn that: ' + (d.error || d._s))); }); });
      return true;
    }
    if (cmd === '/library') { api('GET', '/api/bridge/library?q=' + encodeURIComponent(rest) + '&limit=12').then(function (d) { var l = (d && d.workflows) || []; sys(l.length ? 'Workflow library (' + (d.total || l.length) + ' ready-made). ' + l.map(function (w) { return w.workflow_id.replace(/^lib\./, '') + (w.needs_context.length ? ' [' + w.needs_context.join(',') + ']' : ''); }).join(', ') + '\nRun one with  /wf <id> key=value' : 'No workflows match that search.'); }); return true; }
    if (cmd === '/wf') { if (!parts[1]) { sys('Usage: /wf <id> key=value …  (see /library)'); return true; } startRun('lib.' + parts[1].replace(/^lib\./, ''), { context: parseKV(parts.slice(2)) }, 'workflow · ' + parts[1]); return true; }
    if (cmd === '/skill') { if (!parts[1]) { sys('Usage: /skill <skill-id> key=value …  (see /skills)'); return true; } startRun('skill.run', { skill: parts[1], input: parseKV(parts.slice(2)) }, 'skill · ' + parts[1]); return true; }
    if (window.shdWords) { window.shdWords.resolve(text).then(function (r) { if (r.ok) startRun(r.wf, r.params, r.title); else sys(r.message + (r.suggestions && r.suggestions.length ? '\n' + r.suggestions.map(function (x) { return '/' + x.say; }).join('   ·   ') : '')); }); return true; }
    return false;
  }
  function loadSkills() { return skillsCache ? Promise.resolve(skillsCache) : api('GET', '/api/bridge/skills').then(function (d) { skillsCache = (d && d.skills) || []; return skillsCache; }).catch(function () { return []; }); }

  /* ── sending ── */
  function send() {
    var text = inputEl.value.trim(); if (!text || busy || !cur) return;
    inputEl.value = ''; autosize(); menu(false);
    if (text[0] === '/' && cur.type !== 'bot') { push({ role: 'user', text: text, at: Date.now() }); if (slash(text)) return; sys('Unknown command. Type / to see the list.'); return; }
    push({ role: 'user', text: text, at: Date.now() });
    if (cur.type === 'bot') {
      api('POST', '/api/bridge/chat/threads/' + encodeURIComponent(cur.id), { text: text }).then(function (d) {
        if (!d.ok) sys(d._s === 403 ? 'This bot was not given the chat permission. Create it with chat:talk to talk to it.' : (d.error || 'Could not send'));
        else { botSeq = Math.max(botSeq, d.message.seq); hint('Sent. The bot reads this the next time it checks in.'); }
      }); return;
    }
    busy = true; sendEl.disabled = true; typing(true);
    var hist = convo.filter(function (m) { return m.role === 'user' || m.role === 'assistant'; }).slice(-7, -1).map(function (m) { return { role: m.role, text: m.text }; });
    // Broadcast ALL: ask every council agent the same question.
    if (window.S && S._broadcastMode && cur.type !== 'bot') {
      var names = COUNCIL.map(function (c) { return c[0]; });
      var done = 0;
      names.forEach(function (nm) {
        api('POST', '/api/bridge/ask', { agent: nm, question: text, history: hist }).then(function (d) {
          if (d.ok) push({ role: 'assistant', name: nm, text: d.answer || '(no answer)', sources: d.sources, at: Date.now() });
          else sys(nm + ': ' + (d._s === 401 ? 'Sign in to chat.' : d._s === 429 ? 'hourly chat limit reached.' : (d.error || 'could not answer right now.')));
        }).catch(function () { sys(nm + ': could not reach the server.'); }).then(function () {
          done++; if (done === names.length) { typing(false); busy = false; sendEl.disabled = false; inputEl.focus(); }
        });
      });
      return;
    }
    var body = { agent: cur.type === 'forged' ? (cur.model || 'SHADDAI') : cur.id, question: text, history: hist }; if (cur.type === 'forged') body.as = cur.id;
    api('POST', '/api/bridge/ask', body).then(function (d) {
      typing(false); busy = false; sendEl.disabled = false;
      if (d.ok) push({ role: 'assistant', name: cur.name, text: d.answer || '(no answer)', sources: d.sources, at: Date.now() });
      else sys(d._s === 401 ? 'Sign in to chat.' : d._s === 429 ? 'You have reached the hourly chat limit. Try again later.' : (d.error || 'That agent could not answer right now.'));
      inputEl.focus();
    }).catch(function () { typing(false); busy = false; sendEl.disabled = false; sys('Could not reach the server.'); });
  }
  function hint(t) { hintEl.textContent = t; clearTimeout(hint._t); hint._t = setTimeout(function () { hintEl.textContent = ''; }, 3500); }
  function autosize() { inputEl.style.height = 'auto'; inputEl.style.height = Math.min(140, inputEl.scrollHeight) + 'px'; }
  function suggestNames(rest) { var l = window.shdWords.suggest(rest); menuEl.textContent = ''; if (!l.length) { menuEl.style.display = 'none'; return; } l.forEach(function (x) { menuEl.appendChild(h('button', { type: 'button', class: 'cx-cmd', onclick: function () { inputEl.value = '/' + x.say + ' '; inputEl.focus(); menu(false); } }, [h('b', { text: '/' + x.say }), h('span', { text: x.title })])); }); menuEl.style.display = 'block'; }
  function menu(show, q) {
    menuEl.textContent = ''; if (!show || !cur || cur.type === 'bot') { menuEl.style.display = 'none'; return; }
    var list = COMMANDS.filter(function (c) { return c.c.indexOf(q || '/') === 0; }); if (!list.length) { menuEl.style.display = 'none'; return; }
    list.forEach(function (c) { menuEl.appendChild(h('button', { type: 'button', class: 'cx-cmd', onclick: function () { inputEl.value = c.c + ' '; inputEl.focus(); menu(false); } }, [h('b', { text: c.c }), h('span', { text: c.d + (c.arg ? ' · ' + c.arg : '') })])); });
    menuEl.style.display = 'block';
  }

  /* ── targets + rail ── */
  function avatar(t) {
    var ic = iconFor(t);
    if (ic && ic.kind === 'upload') return h('img', { class: 'cx-av', alt: '', src: ic.value });
    if (ic && ic.kind === 'glyph') { var g = h('span', { class: 'cx-av glyph', style: 'color:' + accentFor(t) }); g.appendChild(glyphSvg(ic.value)); return g; }
    if (t.type === 'council' || (t.type === 'forged' && t.model)) return h('img', { class: 'cx-av', alt: '', src: '/assets/agents/' + (t.type === 'council' ? t.id : t.model) + '-portrait.png', onerror: function (e) { var g2 = h('span', { class: 'cx-av glyph', style: 'color:' + accentFor(t) }); g2.appendChild(glyphSvg('orb')); e.target.replaceWith(g2); } });
    return h('span', { class: 'cx-av bot', text: (t.name || '?').charAt(0).toUpperCase() });
  }
  function targetByName(name) { return targets.filter(function (t) { return t.name === name; })[0] || cur; }
  function rail() {
    railEl.textContent = '';
    function sec(title, items, extra) {
      if (!items.length && !extra) return;
      railEl.appendChild(h('div', { class: 'cx-sec', text: title }));
      items.forEach(function (t) { railEl.appendChild(h('button', { type: 'button', class: 'cx-t' + (cur && key(cur) === key(t) ? ' on' : ''), onclick: function () { select(t); } }, [avatar(t), h('span', { class: 'cx-tn' }, [h('b', { text: t.name }), h('i', { text: t.sub || '' })]), t.unread ? h('em', { class: 'cx-badge', text: String(t.unread) }) : null])); });
      if (extra) railEl.appendChild(extra);
    }
    sec('Council', targets.filter(function (t) { return t.type === 'council'; }));
    sec('Your agents', targets.filter(function (t) { return t.type === 'forged'; }));
    sec('Outside bots', targets.filter(function (t) { return t.type === 'bot'; }), h('button', { type: 'button', class: 'cx-t cx-add', onclick: function () { try { showView('worlds'); setTimeout(function () { window.switchWorldsTab && window.switchWorldsTab('space'); }, 60); } catch (e) { /* ignore */ } } }, [h('span', { class: 'cx-av bot', text: '+' }), h('span', { class: 'cx-tn' }, [h('b', { text: 'Connect a bot' }), h('i', { text: 'Grok Bot · Muse · any MCP bot' })])]));
  }
  function refreshTargets() {
    var base = COUNCIL.map(function (c) { return { type: 'council', id: c[0], name: c[0], sub: c[1] }; });
    var u = uid();
    return Promise.all([api('GET', '/api/operatives' + (u ? '?owner=' + encodeURIComponent(u) : '')).catch(function () { return {}; }), api('GET', '/api/bridge/chat/threads').catch(function () { return {}; })]).then(function (r) {
      var ops = (r[0] && (r[0].operatives || (r[0].data && r[0].data.operatives))) || (Array.isArray(r[0]) ? r[0] : []);
      var forged = ops.map(function (o) { return { type: 'forged', id: o.id, name: o.name || o.id, model: String(o.model || 'SHADDAI').toUpperCase(), sub: 'thinks with ' + String(o.model || 'SHADDAI').toUpperCase() }; });
      var bots = ((r[1] && r[1].threads) || []).map(function (t) { return { type: 'bot', id: t.thread, name: t.name, sub: t.can_chat ? (t.last ? t.last.text : 'say hello') : 'chat permission off', unread: t.unread, canChat: t.can_chat }; });
      targets = base.concat(forged, bots); if (cur) { var again = targets.filter(function (t) { return key(t) === key(cur); })[0]; if (again) cur = again; } rail();
    });
  }
  function empty() {
    if (msgsEl.childNodes.length) return;
    var t = cur; if (!t) return;
    var tips = t.type === 'bot' ? ['Write a message. Your bot reads it the next time it checks in and answers here.', t.canChat ? '' : 'This bot was created without the chat permission.'] : [t.type === 'forged' ? t.name + ' answers with ' + t.model + '\'s knowledge.' : t.name + ' answers from its knowledge base.', 'Type / for commands: /market, /news, /research, /report, /skill.'];
    msgsEl.appendChild(h('div', { class: 'cx-empty' }, [h('b', { text: t.name }), h('p', { text: tips[0] }), tips[1] ? h('p', { text: tips[1] }) : null]));
  }
  function select(t) {
    cur = t; stopPoll(); rail(); busy = false; sendEl.disabled = false; msgsEl.textContent = ''; botSeq = 0;
    headEl.textContent = ''; headEl.appendChild(avatar(t)); headEl.appendChild(h('div', { class: 'cx-hn' }, [h('b', { text: t.name }), h('span', { text: t.type === 'bot' ? 'outside bot · two-way channel' : t.type === 'forged' ? 'your agent · thinks with ' + t.model : 'council · ' + t.sub })]));
    headEl.appendChild(h('button', { type: 'button', class: 'cx-btn ghost cx-iconbtn', text: 'Icon', 'aria-label': 'Choose an icon for ' + t.name, onclick: function () { iconPicker(t); } }));
    if (t.type !== 'bot' && window.shdAgentViewer) headEl.appendChild(h('button', { type: 'button', class: 'cx-btn ghost', text: 'View body', onclick: function () { window.shdAgentViewer.open({ name: t.name, model: t.model || t.id, forged: t.type === 'forged' }); } }));
    headEl.appendChild(h('button', { type: 'button', class: 'cx-btn ghost', text: 'Export', onclick: exportMd }));
    inputEl.placeholder = t.type === 'bot' ? 'Message ' + t.name + '…' : 'Ask ' + t.name + ', or type / for commands…';
    if (t.type === 'bot') { convo = []; fetchBot(true); startPoll(); }
    else { convo = load(t); convo.forEach(draw); empty(); scroll(); }
  }
  function fetchBot(first) {
    if (!cur || cur.type !== 'bot') return;
    api('GET', '/api/bridge/chat/threads/' + encodeURIComponent(cur.id) + '?after=' + botSeq).then(function (d) {
      if (!d.ok || !cur || cur.type !== 'bot') return;
      if (first) { msgsEl.textContent = ''; }
      (d.messages || []).forEach(function (m) { botSeq = Math.max(botSeq, m.seq); if (!document.querySelector('[data-id="' + m.id + '"]')) { var x = { id: m.id, role: m.from === 'owner' ? 'user' : 'assistant', name: cur.name, text: m.text, at: m.at }; convo.push(x); draw(x); } });
      if (first && !(d.messages || []).length) empty(); scroll();
    });
  }
  function startPoll() { stopPoll(); pollTimer = setInterval(function () { if (!root.offsetParent || document.hidden) return; fetchBot(false); }, 3000); }
  function stopPoll() { clearInterval(pollTimer); }
  function exportMd() {
    var md = '# Chat with ' + cur.name + '\n\n' + convo.filter(function (m) { return m.role !== 'sys'; }).map(function (m) { return '**' + who(m) + '**: ' + m.text; }).join('\n\n');
    var a = h('a', { href: URL.createObjectURL(new Blob([md], { type: 'text/markdown' })), download: 'chat-' + cur.name.toLowerCase() + '.md' }); document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }

  /* ── build + wiring ── */
  function build() {
    var view = document.getElementById('chatView'); if (!view || document.getElementById('shdChat') || legacy()) return !!document.getElementById('shdChat');
    railEl = h('div', { class: 'cx-rail', role: 'list' }); headEl = h('div', { class: 'cx-head' }); msgsEl = h('div', { class: 'cx-msgs', 'aria-live': 'polite' });
    inputEl = h('textarea', { class: 'cx-in', rows: '1', placeholder: 'Message…', 'aria-label': 'Message' }); sendEl = h('button', { type: 'button', class: 'cx-send', 'aria-label': 'Send', text: 'Send', onclick: send });
    menuEl = h('div', { class: 'cx-menu', style: 'display:none' }); hintEl = h('div', { class: 'cx-hint' });
    inputEl.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } if (e.key === 'Escape') menu(false); });
    inputEl.addEventListener('input', function () { autosize(); var v = inputEl.value; if (v[0] === '/' && v.indexOf(' ') < 0) menu(true, v.toLowerCase()); else if (/^\/(run|do)\s+\S/i.test(v) && window.shdWords) { window.shdWords.load().then(function () { suggestNames(v.replace(/^\/(run|do)\s+/i, '')); }); } else menu(false); });
    root = h('div', { id: 'shdChat', class: 'cx' }, [railEl, h('div', { class: 'cx-main' }, [headEl, msgsEl, h('div', { class: 'cx-comp' }, [menuEl, hintEl, h('div', { class: 'cx-row' }, [inputEl, sendEl])])])]);
    view.appendChild(root); return true;
  }
  function open() {
    if (legacy() || !build()) return;
    refreshTargets().then(function () { if (!cur) select(targets[0]); else select(cur); });
    clearInterval(open._t); open._t = setInterval(function () { if (root.offsetParent && !document.hidden) refreshTargets(); }, 15000);
  }
  function wrapShow() {
    var sv = window.showView; if (typeof sv !== 'function' || sv._cx) return;
    window.showView = function (v) { var r = sv.apply(this, arguments); if (v === 'chat') setTimeout(open, 40); else stopPoll(); return r; }; window.showView._cx = true;
    var cw = window.chatWithAgent; if (typeof cw === 'function' && !cw._cx) { window.chatWithAgent = function (name) { var r = cw.apply(this, arguments); setTimeout(function () { open(); var t = targets.filter(function (x) { return x.type === 'council' && x.id === String(name).toUpperCase(); })[0]; if (t) select(t); }, 120); return r; }; window.chatWithAgent._cx = true; }
  }
  wrapShow(); window.addEventListener('load', function () { wrapShow(); setTimeout(wrapShow, 800); });
  window.shdChat = { open: open, select: select, _targets: function () { return targets; } };
})();
