/* Automation tab — unified workflow surface (SIM/local).
   One surface for: Build a Chain, Saved Chains, Workflow Center,
   Task Management, Simple/Pro engine, Automation Workflow Gallery.
   Flow: pick workflow -> pick agent -> Run SIM, chain workflows, Add to Project.
   Reuses existing hooks, never duplicates their engines:
   - Gallery catalog: window.SHADDAI_WF.catalog (workflow-gallery.js)
   - Workflow Center panes: window.wcSwivel('scheduled'|'webhooks'|'chains')
   - Task Management card: showView('workflow') + #taskManagementCard
   - Results Inbox: window.deliverToInbox(...) when present
   - Forge loadout: window.SHADDAI_FORGE_SKILLS (equipped = skill unlocked)
   - Projects: SIM draft in localStorage 'shaddai_sim_project_drafts'
   SIM only: never calls /api/workflows/run or /api/agent/run.
   Tier gates are SIM until a billing-derived tier source is wired.
   Locked pricing: $9 / $19 / $49. */
(function () {
  'use strict';
  if (typeof window !== 'undefined' && window.__SHD_AUTOMATION_UNIFIED__) return;
  if (typeof window !== 'undefined') window.__SHD_AUTOMATION_UNIFIED__ = true;

  var TIERS = {
    free: { label: 'Free', price: 0, maxSteps: 4, runBudget: 4000, cap: 12000, parallel: false },
    pro: { label: 'Pro $9', price: 9, maxSteps: 8, runBudget: 20000, cap: 120000, parallel: true },
    studio: { label: 'Studio $19', price: 19, maxSteps: 12, runBudget: 60000, cap: 400000, parallel: true },
    everything: { label: 'Everything $49', price: 49, maxSteps: 20, runBudget: 150000, cap: 1500000, parallel: true }
  };
  var AGENTS = [
    { id: 'SHADDAI', role: 'Decide & route', saves: 'Results Inbox' },
    { id: 'ZEROX', role: 'Money & markets', saves: 'Library: market note' },
    { id: 'ORACLE', role: 'Research', saves: 'Library: research' },
    { id: 'NEXUS', role: 'Build', saves: 'Results: build pack' },
    { id: 'TURTLE', role: 'Design & media', saves: 'Gallery' },
    { id: 'QUILL', role: 'Write', saves: 'Library' },
    { id: 'PIKADON', role: 'Security', saves: 'Vault: audit note' }
  ];
  var QUICK = [
    { id: 'qa-picture', label: 'Make a picture', agent: 'TURTLE', saves: 'Gallery: image', prompt: 'Make a picture: {input}', skill: 'image-studio' },
    { id: 'qa-song', label: 'Make a song', agent: 'TURTLE', saves: 'Library: song', prompt: 'Make a song about: {input}', skill: 'music-studio' },
    { id: 'qa-post', label: 'Write a post', agent: 'QUILL', saves: 'Library: post draft', prompt: 'Write a post about: {input}', skill: 'social-writer' },
    { id: 'qa-coin', label: 'Research a coin', agent: 'ORACLE', saves: 'Library: coin research', prompt: 'Research this coin: {input}. Not financial advice.', skill: 'coin-research' }
  ];
  /* Skills visibly unlock tools. Equipped via Forge loadout when present;
     otherwise the SIM toggle below equips locally (labelled SIM). */
  var SKILLS = [
    { id: 'image-studio', label: 'Image Studio', unlocks: 'Make a picture', agent: 'TURTLE', learnAt: 'Atheneum/Marketplace', tierAccess: 'Exact connected skill required' },
    { id: 'music-studio', label: 'Music Studio', unlocks: 'Make a song', agent: 'TURTLE', learnAt: 'Atheneum/Marketplace', tierAccess: 'Exact connected skill required' },
    { id: 'social-writer', label: 'Social Writer', unlocks: 'Write a post', agent: 'QUILL', learnAt: 'Atheneum/Marketplace', tierAccess: 'Exact connected skill required' },
    { id: 'coin-research', label: 'Coin Research', unlocks: 'Research a coin', agent: 'ORACLE', learnAt: 'Atheneum/Marketplace', tierAccess: 'Exact connected skill required' },
    { id: 'chain-runner', label: 'Chain Runner', unlocks: 'Multi-workflow chains', agent: 'NEXUS', learnAt: 'Atheneum/Marketplace', tierAccess: 'Exact connected skill required' },
    { id: 'security-audit', label: 'Security Audit', unlocks: 'PIKADON review step', agent: 'PIKADON', learnAt: 'Atheneum/Marketplace', tierAccess: 'Exact connected skill required' }
  ];
  var SKILL_TIER_NOTE = 'Active-skill cap: not settled — exact connected skills only';
  var FALLBACK = [
    { cat: 'Research', items: [{ id: 'market', title: 'Market Research', desc: 'Trend analysis', chain: [{ agent: 'ORACLE', prompt: 'Research: {input}' }] }] },
    { cat: 'Writing', items: [{ id: 'newsletter', title: 'Newsletter Creator', desc: 'Ready-to-send newsletter', chain: [{ agent: 'ORACLE', prompt: 'Gather points: {input}' }, { agent: 'QUILL', prompt: 'Write newsletter: {prev}' }] }] }
  ];
  var SAVE_BY_AGENT = { TURTLE: 'Gallery', QUILL: 'Library', ORACLE: 'Library: research', ZEROX: 'Library: market note', NEXUS: 'Results: build pack', PIKADON: 'Vault: audit note', SHADDAI: 'Results Inbox' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]; }); }
  function tokens(s) { s = String(s || '').trim(); return s ? Math.max(1, Math.ceil(s.length / 4)) : 0; }
  function compress(s) {
    var before = String(s || '').replace(/\s+/g, ' ').trim();
    var seen = {}, out = [];
    before.split(/(?<=[.!?])\s+/).forEach(function (part) {
      var clean = part.replace(/\b(please|just|like|um|uh|you know|basically|actually|really)\b/gi, '').replace(/\b(i want to|i need to|can you|could you|help me to)\b/gi, '').replace(/\s+/g, ' ').trim();
      var key = clean.toLowerCase();
      if (clean && !seen[key]) { seen[key] = 1; out.push(clean); }
    });
    var after = out.join(' ') || before;
    return { beforeTokens: tokens(before), afterTokens: tokens(after), saved: Math.max(0, tokens(before) - tokens(after)), after: after, label: 'SIM Aura estimate' };
  }
  function hash(str) { var h = 0; for (var i = 0; i < str.length; i++) { h = ((h << 5) - h + str.charCodeAt(i)) | 0; } return 'sim-' + (h >>> 0).toString(16); }

  function galleryCatalog() {
    try { if (typeof window !== 'undefined' && window.SHADDAI_WF && Array.isArray(window.SHADDAI_WF.catalog) && window.SHADDAI_WF.catalog.length) return { catalog: window.SHADDAI_WF.catalog, source: 'Workflow Gallery catalog' }; } catch (e) {}
    return { catalog: FALLBACK, source: 'SIM fallback catalog (Gallery not loaded)' };
  }
  function equippedSkills(extra) {
    var set = {};
    try { (window.SHADDAI_FORGE_SKILLS || []).forEach(function (id) { set[String(id)] = 1; }); } catch (e) {}
    (extra || []).forEach(function (id) { set[String(id)] = 1; });
    return set;
  }
  function workflowLabels(w) {
    w = w || {};
    var needsAccount = !!(w.requiresAccount || w.needsAccount || w.accountBound || (Array.isArray(w.credentials) && w.credentials.length));
    var source = String(w.source || w.engine || 'agent-chain').toLowerCase();
    var runLabel = needsAccount ? 'NEEDS-ACCOUNT' : (source.indexOf('n8n') >= 0 ? 'SIM' : 'SIM in Automation');
    if (w.live === true && !needsAccount) runLabel = 'LIVE';
    if (w.proposal === true) runLabel = 'PROPOSAL';
    return {
      runLabel: runLabel,
      accountLabel: needsAccount ? 'NEEDS-ACCOUNT — connect the account before a live run' : 'No extra account needed for this agent chain',
      promptLabel: 'Prompt lives in this workflow chain',
      costLabel: 'Token/Sparks quote shown before run'
    };
  }
  function workflows(extraSkills) {
    var g = galleryCatalog();
    var eq = equippedSkills(extraSkills);
    var list = QUICK.map(function (q) { var w = { id: q.id, title: q.label, cat: 'Gallery quick actions', saves: q.saves, skill: q.skill, unlocked: !!eq[q.skill], chain: [{ agent: q.agent, prompt: q.prompt }], source: 'agent-chain' }; w.labels = workflowLabels(w); return w; });
    g.catalog.forEach(function (group) {
      (group.items || []).forEach(function (w) {
        if (w && w.id && Array.isArray(w.chain) && w.chain.length) {
          var item = { id: w.id, title: w.title || w.id, desc: w.desc || '', cat: group.cat || 'Workflows', skill: w.skill || null, unlocked: w.skill ? !!eq[w.skill] : true, chain: w.chain, source: w.source || w.engine || 'agent-chain', requiresAccount: !!(w.requiresAccount || w.needsAccount || w.accountBound), credentials: w.credentials || [], live: w.live === true, proposal: w.proposal === true };
          item.labels = workflowLabels(item);
          list.push(item);
        }
      });
    });
    return { list: list, source: g.source, equipped: eq };
  }
  function find(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function knownSkill(id) { return SKILLS.some(function (s) { return s.id === id; }); }
  function knownAgent(id) { return AGENTS.some(function (a) { return a.id === String(id || '').toUpperCase(); }); }

  /* Pure plan builder — same semantics as Lane 9 workflow-center core. */
  function buildPlan(opts) {
    opts = opts || {};
    var wf = workflows(opts.skills);
    var validation = { ok: true, errors: [] };
    var primary = find(wf.list, opts.workflowId);
    if (!primary) { validation.ok = false; validation.errors.push('Unknown workflow: ' + String(opts.workflowId || '(missing)')); primary = wf.list[0]; }
    var picked = String(opts.agent || '').toUpperCase();
    if (picked && !knownAgent(picked)) { validation.ok = false; validation.errors.push('Unknown agent: ' + picked); }
    (opts.skills || []).forEach(function (id) { if (!knownSkill(String(id))) { validation.ok = false; validation.errors.push('Unknown skill rejected: ' + String(id)); } });
    var input = String(opts.input || '').trim();
    var tier = TIERS[opts.tier] || TIERS.free;
    var used = Number(opts.used || 0);
    var aura = compress(input);
    var chainIds = (opts.chainIds || []).slice();
    var agentSteps = (opts.agentSteps || []).slice(); /* Build a Chain: click-an-agent steps */
    agentSteps.forEach(function (id) { if (!knownAgent(id)) { validation.ok = false; validation.errors.push('Unknown agent step: ' + String(id)); } });
    var chainWorkflows = chainIds.map(function (id) { var w = find(wf.list, id); if (!w) { validation.ok = false; validation.errors.push('Unknown chained workflow: ' + String(id)); } return w; }).filter(Boolean);
    var all = [primary].concat(chainWorkflows);
    var steps = [];
    all.forEach(function (w, wi) {
      w.chain.forEach(function (s, si) {
        var agent = (wi === 0 && si === 0 && picked) ? picked : String(s.agent || 'SHADDAI').toUpperCase();
        var prompt = String(s.prompt || '{input}').replace(/\{input\}/g, aura.after || input || '(no input yet)').replace(/\{prev\}/g, steps.length ? 'previous step output' : (aura.after || input || 'none yet'));
        var order = steps.length + 1;
        if (!knownAgent(agent)) { validation.ok = false; validation.errors.push('Unknown workflow agent: ' + agent); }
        steps.push({ order: order, workflowId: w.id, workflowTitle: w.title, agent: agent, prompt: prompt, promptLivesIn: w.title + ' chain', labels: w.labels || workflowLabels(w), est: tokens(prompt) + (agent === 'PIKADON' ? 500 : 650), outputTo: (w.saves && si === 0) ? w.saves : (SAVE_BY_AGENT[agent] || 'Results Inbox'), locked: order > tier.maxSteps, skillLocked: w.skill ? !w.unlocked : false });
      });
    });
    agentSteps.forEach(function (agentId) {
      var agent = String(agentId || 'SHADDAI').toUpperCase();
      var prompt = agent + ' step: ' + (aura.after || input || '(no input yet)');
      var order = steps.length + 1;
      steps.push({ order: order, workflowId: 'build-a-chain', workflowTitle: 'Build a Chain', agent: agent, prompt: prompt, promptLivesIn: 'Build a Chain step', labels: workflowLabels({ source: 'agent-chain' }), est: tokens(prompt) + (agent === 'PIKADON' ? 500 : 650), outputTo: SAVE_BY_AGENT[agent] || 'Results Inbox', locked: order > tier.maxSteps, skillLocked: false });
    });
    var runnable = steps.filter(function (s) { return !s.locked && !s.skillLocked; });
    var spend = runnable.reduce(function (n, s) { return n + s.est; }, 0);
    var remaining = Math.max(0, tier.cap - used);
    var hasLocked = steps.some(function (s) { return s.locked || s.skillLocked; });
    var status = (!validation.ok || hasLocked) ? 'blocked' : ((spend > tier.runBudget || spend > remaining) ? 'pause' : ((used + spend >= tier.cap * 0.8) ? 'warn' : 'ok'));
    var costQuote = {
      tokens: spend,
      sparksCharged: 0,
      sparksLabel: status === 'blocked' ? '0 Sparks — blocked before charge' : (status === 'pause' ? '0 Sparks — paused before charge' : '0 Sparks in SIM; live run quotes exact Sparks before charge'),
      tokensLabel: 'Estimated tokens before run (SIM)',
      brokenChainSpendsZero: true
    };
    var promptAccess = steps.map(function (s) { return { order: s.order, agent: s.agent, workflowId: s.workflowId, prompt: s.prompt, livesIn: s.promptLivesIn, cost: 'Included in the chain quote before run', receipt: 'Step receipt after run' }; });
    return { wfSource: wf.source, primary: primary, picked: picked || (steps[0] && steps[0].agent) || 'SHADDAI', input: input, tier: tier, tierId: opts.tier || 'free', used: used, aura: aura, chainIds: chainIds, agentSteps: agentSteps, steps: steps, spend: spend, costQuote: costQuote, promptAccess: promptAccess, validation: validation, remaining: remaining, status: status, parallel: tier.parallel, saves: steps.map(function (s) { return s.outputTo; }).concat(['Results Inbox: receipt']) };
  }

  function runSimPlan(plan) {
    if (plan.status === 'pause') return { status: 'paused', tokensSpent: 0, sparksSpent: 0, receipts: [{ kind: 'workflow-paused', hash: hash('pause' + plan.primary.id), prevHash: 'GENESIS', label: 'SIM/local' }], finalHash: hash('pause' + plan.primary.id) };
    if (plan.status === 'blocked') return { status: 'blocked', tokensSpent: 0, sparksSpent: 0, receipts: [{ kind: 'workflow-blocked', errors: (plan.validation && plan.validation.errors) || [], hash: hash('blocked' + plan.primary.id), prevHash: 'GENESIS', label: 'SIM/local' }], finalHash: hash('blocked' + plan.primary.id) };
    var prev = 'GENESIS', spent = 0, receipts = [];
    plan.steps.forEach(function (s) {
      if (s.locked || s.skillLocked) { var lh = hash(prev + s.order + s.agent + 'locked'); receipts.push({ kind: s.skillLocked ? 'step-skill-locked' : 'step-locked', order: s.order, agent: s.agent, hash: lh, prevHash: prev, label: 'SIM/local' }); prev = lh; return; }
      spent += s.est;
      var h = hash(prev + s.order + s.agent + s.workflowId + s.est);
      receipts.push({ kind: 'step-complete', order: s.order, agent: s.agent, outputTo: s.outputTo, tokens: s.est, hash: h, prevHash: prev, label: 'SIM/local' });
      prev = h;
    });
    var fh = hash(prev + plan.primary.id + spent);
    receipts.push({ kind: 'workflow-complete', hash: fh, prevHash: prev, label: 'SIM/local' });
    return { status: 'complete', tokensSpent: spent, sparksSpent: 0, receipts: receipts, finalHash: fh };
  }

  function planFrom(root) {
    return buildPlan({
      workflowId: root.querySelector('[data-au-workflow]').value,
      agent: root.querySelector('[data-au-agent]').value,
      input: root.querySelector('[data-au-input]').value,
      tier: root.querySelector('[data-au-tier]').value,
      used: root.querySelector('[data-au-used]').value,
      chainIds: root.__chain || [],
      agentSteps: root.__agentSteps || [],
      skills: root.__skills || []
    });
  }
  function deliver(title, text, agent) {
    try { if (typeof window.deliverToInbox === 'function') { window.deliverToInbox('AUTOMATION-SIM', title, text, agent, { sim: true }); return 'Delivered to Results Inbox (existing hook).'; } } catch (e) {}
    return 'Results Inbox hook not present on this page; receipt kept in this SIM panel.';
  }
  function loadJSON(key, fb) { try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(fb)); } catch (e) { return fb; } }
  function saveJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {} }

  function render(root) {
    var plan = planFrom(root); root.__plan = plan;
    var pro = root.__mode === 'pro';
    root.querySelector('[data-au-proonly]').style.display = pro ? 'block' : 'none';
    root.querySelectorAll('[data-au-agentbtn]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-au-agentbtn') === plan.picked); });
    root.querySelector('[data-au-assignments]').innerHTML = plan.steps.map(function (s) {
      var labels = s.labels || workflowLabels({});
      return '<div class="shd-au-item"><strong>' + s.order + '. ' + esc(s.agent) + '</strong> — ' + esc(s.workflowTitle) + '<div class="shd-au-meta"><span class="shd-au-pill">' + esc(labels.runLabel) + '</span><span class="shd-au-pill">' + esc(labels.accountLabel) + '</span><span class="shd-au-pill">Saves to ' + esc(s.outputTo) + '</span><span class="shd-au-pill">Est. ' + s.est + ' tokens</span>' + (s.locked ? '<span class="shd-au-pill lock">Tier-locked (SIM gate)</span>' : '') + (s.skillLocked ? '<span class="shd-au-pill lock">Skill locked — learn/connect in Atheneum/Marketplace</span>' : '') + '</div><small>Prompt access: ' + esc(s.promptLivesIn) + ' · ' + esc(s.prompt) + '</small></div>';
    }).join('') || '<div class="shd-au-item">No steps yet.</div>';
    root.querySelector('[data-au-budget]').innerHTML =
      '<div class="shd-au-stat"><b>' + plan.costQuote.tokens + '</b><span>' + esc(plan.costQuote.tokensLabel) + '</span></div>' +
      '<div class="shd-au-stat"><b>0 Sparks</b><span>' + esc(plan.costQuote.sparksLabel) + '</span></div>' +
      '<div class="shd-au-stat"><b>' + plan.aura.saved + '</b><span>' + plan.aura.label + ' saved</span></div>' +
      '<div class="shd-au-stat"><b>' + plan.remaining + '</b><span>Tokens remaining before run</span></div>' +
      '<div class="shd-au-stat"><b>' + esc(plan.status.toUpperCase()) + '</b><span>' + (plan.status === 'blocked' ? 'Blocked before charge — broken chains spend 0' : plan.status === 'pause' ? 'Paused before usage burns out' : plan.status === 'warn' ? 'Close to cap — warn' : 'Inside cap') + ' · run budget ' + plan.tier.runBudget + ' · cap ' + plan.tier.cap + (plan.parallel ? ' · chains run together (SIM)' : ' · one at a time') + '</span></div>' +
      (plan.validation && !plan.validation.ok ? '<div class="shd-au-stat"><b>Fix first</b><span>' + esc(plan.validation.errors.join('; ')) + '</span></div>' : '');
    root.querySelector('[data-au-aura]').textContent = plan.aura.label + ': ' + plan.aura.beforeTokens + ' -> ' + plan.aura.afterTokens + ' tokens. Workflow source: ' + plan.wfSource + '.';
    root.querySelector('[data-au-chainlist]').innerHTML = (plan.chainIds.length || plan.agentSteps.length)
      ? plan.chainIds.map(function (id, i) { return '<span class="shd-au-pill">' + esc(id) + ' <button type="button" data-au-unchain="' + i + '">×</button></span>'; }).join(' ') + plan.agentSteps.map(function (a, i) { return ' <span class="shd-au-pill">' + esc(a) + ' step <button type="button" data-au-unstep="' + i + '">×</button></span>'; }).join('')
      : '<span class="shd-au-pill">No chained workflows yet</span>';
    root.querySelectorAll('[data-au-unchain]').forEach(function (b) { b.addEventListener('click', function () { root.__chain.splice(Number(b.getAttribute('data-au-unchain')), 1); render(root); }); });
    root.querySelectorAll('[data-au-unstep]').forEach(function (b) { b.addEventListener('click', function () { root.__agentSteps.splice(Number(b.getAttribute('data-au-unstep')), 1); render(root); }); });
    /* Skills: visible unlock state */
    var eq = equippedSkills(root.__skills || []);
    root.querySelector('[data-au-skills]').innerHTML = SKILLS.map(function (sk) {
      var on = !!eq[sk.id];
      return '<div class="shd-au-item shd-au-skill"><span><strong>' + esc(sk.label) + '</strong><br><small>' + esc(sk.agent) + ' · unlocks: ' + esc(sk.unlocks) + ' · learn/connect: ' + esc(sk.learnAt) + ' · ' + esc(sk.tierAccess) + '</small></span><span class="shd-au-pill' + (on ? '' : ' lock') + '">' + (on ? 'Connected' : 'Not connected') + '</span><button type="button" class="shd-au-btn" data-au-skill="' + esc(sk.id) + '">' + (on ? 'Disconnect (SIM)' : 'Connect (SIM)') + '</button></div>';
    }).join('');
    root.querySelectorAll('[data-au-skill]').forEach(function (b) { b.addEventListener('click', function () { var id = b.getAttribute('data-au-skill'); var i = root.__skills.indexOf(id); if (i >= 0) root.__skills.splice(i, 1); else root.__skills.push(id); render(root); }); });
    /* Saved Chains (SIM local) */
    var saved = loadJSON('shaddai_sim_saved_chains', []);
    root.querySelector('[data-au-saved]').innerHTML = saved.length ? saved.map(function (c, i) { return '<div class="shd-au-item shd-au-task"><span><strong>' + esc(c.name) + '</strong><br><small>' + esc(c.workflowId) + (c.chainIds && c.chainIds.length ? ' + ' + esc(c.chainIds.join(', ')) : '') + ' · ' + esc(c.agent) + '</small></span><button type="button" class="shd-au-btn" data-au-loadchain="' + i + '">Load</button></div>'; }).join('') : '<div class="shd-au-item">No saved chains yet — build one, then Save Chain (SIM).</div>';
    root.querySelectorAll('[data-au-loadchain]').forEach(function (b) { b.addEventListener('click', function () { var c = saved[Number(b.getAttribute('data-au-loadchain'))]; if (!c) return; root.querySelector('[data-au-workflow]').value = c.workflowId; root.querySelector('[data-au-agent]').value = c.agent; root.querySelector('[data-au-input]').value = c.input || ''; root.__chain = (c.chainIds || []).slice(); root.__agentSteps = (c.agentSteps || []).slice(); render(root); }); });
    /* Tasks (SIM strip; full Task Management stays on Workflow tab) */
    var tasks = loadJSON('shaddai_sim_tasks', []);
    root.querySelector('[data-au-tasks]').innerHTML = tasks.length ? tasks.slice(-6).map(function (t) { return '<div class="shd-au-item shd-au-task"><span>' + esc(t.title) + '</span><span class="shd-au-pill">' + esc(t.agent) + ' · ' + esc(t.status) + '</span></div>'; }).join('') : '<div class="shd-au-item">No SIM tasks yet — Run SIM creates one here.</div>';
    root.querySelector('[data-au-run]').disabled = plan.status === 'pause' || plan.status === 'blocked' || !plan.input;
    return plan;
  }

  function runSim(root) {
    var plan = root.__plan || render(root);
    var run = runSimPlan(plan);
    var out = root.querySelector('[data-au-output]');
    if (run.status === 'paused' || run.status === 'blocked') { out.innerHTML = '<div class="shd-au-item shd-au-receipt">SIM ' + run.status + ' before run. Tokens spent: 0. Sparks spent: 0. ' + plan.aura.label + ' saved: ' + plan.aura.saved + '.\nLabel: SIM/local — no real engine call made</div>'; return; }
    var lines = run.receipts.map(function (r) { return 'Receipt ' + r.kind + (r.order ? ' #' + r.order + ' ' + r.agent : '') + (r.outputTo ? ' → ' + r.outputTo : '') + (r.tokens ? ' · ' + r.tokens + ' tokens' : '') + ' · hash ' + r.hash + ' · prev ' + r.prevHash; });
    var receipt = 'SIM automation receipt\nWorkflow: ' + plan.primary.title + ' (' + plan.primary.id + ')\nPicked agent: ' + plan.picked + '\nChained: ' + (plan.chainIds.join(', ') || 'none') + '\nAgent steps: ' + (plan.agentSteps.join(', ') || 'none') + '\nTokens spent (SIM): ' + run.tokensSpent + '\n' + plan.aura.label + ' saved: ' + plan.aura.saved + '\nSaves: ' + plan.saves.join('; ') + '\nFinal hash: ' + run.finalHash + '\nLabel: SIM/local — no real engine call made';
    var tasks = loadJSON('shaddai_sim_tasks', []); tasks.push({ title: plan.primary.title + ' run', agent: plan.picked, status: 'done (SIM)', at: new Date().toISOString() }); saveJSON('shaddai_sim_tasks', tasks);
    out.innerHTML = '<div class="shd-au-item shd-au-receipt">' + esc(lines.join('\n')) + '\n\n' + esc(receipt) + '\n' + esc(deliver('SIM automation: ' + plan.primary.title, receipt, plan.picked)) + '</div>';
    render(root);
  }
  function addToProject(root) {
    var plan = root.__plan || render(root);
    var title = plan.primary.title + ' project';
    var draft = 'SIM project draft\nTitle: ' + title + '\nWorkflow: ' + plan.primary.id + '\nChained: ' + (plan.chainIds.join(', ') || 'none') + '\nPicked agent: ' + plan.picked + '\nInput: ' + plan.input + '\nEstimated tokens (SIM): ' + plan.spend + '\nLabel: SIM/local — open Projects to continue';
    var drafts = loadJSON('shaddai_sim_project_drafts', []); drafts.push({ title: title, workflowId: plan.primary.id, chain: plan.chainIds, agentSteps: plan.agentSteps, input: plan.input, at: new Date().toISOString() }); saveJSON('shaddai_sim_project_drafts', drafts);
    root.querySelector('[data-au-output]').innerHTML = '<div class="shd-au-item shd-au-receipt">' + esc(draft) + '\n' + esc(deliver('SIM project draft: ' + title, draft, plan.picked)) + '</div>';
  }
  function saveChain(root) {
    var plan = root.__plan || render(root);
    var saved = loadJSON('shaddai_sim_saved_chains', []);
    saved.push({ name: plan.primary.title + ' chain ' + (saved.length + 1), workflowId: plan.primary.id, chainIds: plan.chainIds, agentSteps: plan.agentSteps, agent: plan.picked, input: plan.input, at: new Date().toISOString() });
    saveJSON('shaddai_sim_saved_chains', saved);
    root.querySelector('[data-au-output]').innerHTML = '<div class="shd-au-item shd-au-receipt">Saved Chain (SIM/local): ' + esc(saved[saved.length - 1].name) + '\nStored locally only — durable storage + owner binding still owed before LIVE.</div>';
    render(root);
  }

  function mount(target) {
    if (!target || target.querySelector('.shd-au')) return false;
    var wf = workflows([]);
    var root = document.createElement('section'); root.className = 'shd-au'; root.__chain = []; root.__agentSteps = []; root.__skills = ['image-studio', 'social-writer']; root.__mode = 'simple';
    var opts = wf.list.map(function (w) { return '<option value="' + esc(w.id) + '">' + esc(w.cat) + ' · ' + esc(w.title) + '</option>'; }).join('');
    root.innerHTML =
      '<div class="shd-au-top"><div><h2>Automation — one workflow surface</h2><p>Pick a workflow, pick an agent, run. Chain workflows together or Add to Project. Gallery, Build a Chain, Saved Chains, Workflow Center, Task Management and Simple/Pro live here now.</p></div><span class="shd-au-badge">SIM/local</span></div>' +
      '<div class="shd-au-modes"><button type="button" class="shd-au-mode on" data-au-mode="simple">Simple</button><button type="button" class="shd-au-mode" data-au-mode="pro">Pro — Build a Chain</button><button type="button" class="shd-au-chip" data-au-goto="workflow">Open Task Management</button><button type="button" class="shd-au-chip" data-au-pane="scheduled">Scheduled</button><button type="button" class="shd-au-chip" data-au-pane="webhooks">Webhooks</button></div>' +
      '<div class="shd-au-quick">' + QUICK.map(function (q) { return '<button type="button" class="shd-au-chip" data-au-quick="' + esc(q.id) + '" data-au-quick-agent="' + esc(q.agent) + '">' + esc(q.label) + ' · ' + esc(q.agent) + '</button>'; }).join('') + '</div>' +
      '<h3 style="margin-top:14px">Click an agent to do the task</h3><div class="shd-au-agents">' + AGENTS.map(function (a) { return '<button type="button" class="shd-au-agent" data-au-agentbtn="' + esc(a.id) + '">' + esc(a.id) + '<small>' + esc(a.role) + ' · saves: ' + esc(a.saves) + '</small></button>'; }).join('') + '</div>' +
      '<div class="shd-au-grid"><div class="shd-au-card"><h3>1 · Pick workflow → agent</h3><label>Workflow (Gallery)</label><select data-au-workflow>' + opts + '</select><label>Agent</label><select data-au-agent>' + AGENTS.map(function (a) { return '<option value="' + a.id + '">' + a.id + '</option>'; }).join('') + '</select><label>Your input</label><textarea data-au-input>make a picture of a neon owl</textarea><label>Plan tier (SIM gate)</label><select data-au-tier><option value="free">Free</option><option value="pro" selected>Pro $9</option><option value="studio">Studio $19</option><option value="everything">Everything $49</option></select><label>Tokens already used</label><input data-au-used type="number" value="0" min="0">' +
      '<div data-au-proonly style="display:none"><div class="shd-au-actions"><button type="button" class="shd-au-btn" data-au-addchain>Add workflow to chain</button><button type="button" class="shd-au-btn" data-au-addstep>Add picked agent as chain step</button></div><p data-au-chainlist></p></div>' +
      '<div class="shd-au-actions"><button type="button" class="shd-au-btn primary" data-au-run>Run SIM</button><button type="button" class="shd-au-btn" data-au-project>Add to Project</button><button type="button" class="shd-au-btn" data-au-savechain>Save Chain</button></div></div>' +
      '<div class="shd-au-card"><h3>2 · Assignments & budget</h3><div class="shd-au-list" data-au-assignments></div><h3 style="margin-top:14px">Token budget before run</h3><div class="shd-au-budget" data-au-budget></div><p data-au-aura></p></div></div>' +
      '<div class="shd-au-grid"><div class="shd-au-card"><h3>Skills unlock tools</h3><p>Skill learning lives in Atheneum/Marketplace. ' + SKILL_TIER_NOTE + '.</p><div class="shd-au-list" data-au-skills></div></div><div class="shd-au-card"><h3>Saved Chains</h3><div class="shd-au-list" data-au-saved></div><h3 style="margin-top:14px">Tasks</h3><div class="shd-au-list" data-au-tasks></div></div></div>' +
      '<div class="shd-au-card" style="margin-top:14px"><h3>3 · Receipts & save destinations</h3><div class="shd-au-list" data-au-output><div class="shd-au-item">Run SIM, Save Chain, or Add to Project to see receipts, save destinations, Aura savings and spend.</div></div></div>';
    var banner = target.querySelector('.view-banner');
    if (banner && banner.nextSibling) target.insertBefore(root, banner.nextSibling); else target.insertBefore(root, target.firstChild);
    root.querySelector('[data-au-run]').addEventListener('click', function () { runSim(root); });
    root.querySelector('[data-au-project]').addEventListener('click', function () { addToProject(root); });
    root.querySelector('[data-au-savechain]').addEventListener('click', function () { saveChain(root); });
    root.querySelector('[data-au-addchain]').addEventListener('click', function () { root.__chain.push(root.querySelector('[data-au-workflow]').value); render(root); });
    root.querySelector('[data-au-addstep]').addEventListener('click', function () { root.__agentSteps.push(root.querySelector('[data-au-agent]').value); render(root); });
    root.querySelectorAll('[data-au-mode]').forEach(function (b) { b.addEventListener('click', function () { root.__mode = b.getAttribute('data-au-mode'); root.querySelectorAll('[data-au-mode]').forEach(function (x) { x.classList.toggle('on', x === b); }); render(root); }); });
    root.querySelectorAll('[data-au-agentbtn]').forEach(function (b) { b.addEventListener('click', function () { root.querySelector('[data-au-agent]').value = b.getAttribute('data-au-agentbtn'); render(root); }); });
    root.querySelectorAll('[data-au-quick]').forEach(function (b) { b.addEventListener('click', function () { root.querySelector('[data-au-workflow]').value = b.getAttribute('data-au-quick'); root.querySelector('[data-au-agent]').value = b.getAttribute('data-au-quick-agent'); render(root); }); });
    root.querySelectorAll('[data-au-pane]').forEach(function (b) { b.addEventListener('click', function () { try { if (typeof window.showView === 'function') window.showView('workflow'); if (typeof window.wcSwivel === 'function') window.wcSwivel(b.getAttribute('data-au-pane')); } catch (e) {} }); });
    root.querySelector('[data-au-goto]').addEventListener('click', function () { try { if (typeof window.showView === 'function') window.showView('workflow'); var el = document.getElementById('taskManagementCard'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth' }); } catch (e) {} });
    ['input', 'change'].forEach(function (ev) { root.addEventListener(ev, function () { render(root); }); });
    root.querySelector('[data-au-agent]').value = 'TURTLE';
    render(root);
    return true;
  }
  function boot() { mount(document.getElementById('automationView')); }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
    setInterval(boot, 1500);
  }
  var api = { mount: mount, workflows: workflows, workflowLabels: workflowLabels, buildPlan: buildPlan, runSimPlan: runSimPlan, compress: compress, TIERS: TIERS, QUICK: QUICK, SKILLS: SKILLS, SKILL_TIER_NOTE: SKILL_TIER_NOTE, AGENTS: AGENTS };
  if (typeof window !== 'undefined') window.SHD_AUTOMATION_UNIFIED = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
