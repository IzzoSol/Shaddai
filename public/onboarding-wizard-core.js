/* ═════════════════════════════════════════════════════════════════════════
   SHADDAI — ONBOARDING WIZARD SLICE 2 · CORE (SIM / local)
   Pure state machine for the first-run journey:
     sign in → key / free lane → model → import-or-forge → skills →
     first workflow → receipt
   No DOM, no network, no secrets: a pasted key is format-checked and
   discarded here; the SIM vault bridge records presence only (provider +
   format-valid flag + timestamp) and the value is never stored, logged,
   or echoed. Live saving must route through the encrypted vault
   (POST /api/vault/key), never the tier-shared plaintext BYOK store.
   Bot import is a paste preview only (SIM): pasted profile text is
   parsed into a draft card after credential-like strings are stripped;
   credentials never transfer and the raw paste is never stored.
   UMD so the browser UI and the Node test suite share one source of truth.
   Label: SIM until a signed-in live run proves it on the deployed site.
   ═════════════════════════════════════════════════════════════════════════ */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SHD_WIZARD_CORE = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = 'wiz2-sim-3';

  /* ── Catalogs: ONE provider/model list for the whole wizard ──────────── */
  var PROVIDERS = [
    { id: 'groq', name: 'Groq', tag: 'EASIEST · FREE', keyPrefix: 'gsk_', keyMin: 20,
      blurb: 'Free, blazing-fast Llama 3.3 70B in the cloud — nothing to install.',
      link: 'https://console.groq.com/keys' },
    { id: 'openrouter', name: 'OpenRouter', tag: 'FREE MODELS', keyPrefix: 'sk-or-', keyMin: 20,
      blurb: 'One free key, dozens of open models in the cloud.',
      link: 'https://openrouter.ai/keys' },
    { id: 'gemini', name: 'Gemini', tag: 'FREE TIER', keyPrefix: '', keyMin: 20,
      blurb: 'Google AI Studio free tier — a key in about a minute.',
      link: 'https://aistudio.google.com/apikey' },
    { id: 'ollama', name: 'Ollama', tag: 'PRIVATE · NO KEY', keyPrefix: null, keyMin: 0,
      blurb: 'Runs on your own computer — no key, no cloud, fully private.',
      link: 'https://ollama.com/download' }
  ];

  var LANES = [
    { id: 'byok', name: 'Bring your own key', blurb: 'Your free quota, your models. SHADDAI never bills you for chat.' },
    { id: 'free', name: 'Free lane', blurb: 'House free stack to get started. Capped — connect a key any time to lift the cap.' },
    { id: 'local', name: 'Local (Ollama)', blurb: 'Private and free forever on your machine. Slower than cloud.' }
  ];

  var MODELS = [
    { id: 'llama-3.3-70b', name: 'Llama 3.3 70B', provider: 'groq', lane: 'byok', note: 'Fast, strong all-rounder' },
    { id: 'llama-3.1-8b', name: 'Llama 3.1 8B', provider: 'groq', lane: 'byok', note: 'Quickest replies' },
    { id: 'or-free-auto', name: 'OpenRouter free (auto)', provider: 'openrouter', lane: 'byok', note: 'Best free model available' },
    { id: 'gemini-flash', name: 'Gemini Flash', provider: 'gemini', lane: 'byok', note: 'Long context, free tier' },
    { id: 'llama3.2-local', name: 'Llama 3.2 (local)', provider: 'ollama', lane: 'local', note: 'Runs on your machine' },
    { id: 'house-free', name: 'House free model', provider: null, lane: 'free', note: 'SIM placeholder for the free stack' }
  ];

  var COUNCIL = ['SHADDAI', 'ZEROX', 'ORACLE', 'NEXUS', 'TURTLE', 'QUILL', 'PIKADON'];

  var SKILL_PACKS = [
    { id: 'research', name: 'Research', blurb: 'Dig, compare, cite sources' },
    { id: 'writing', name: 'Writing', blurb: 'Drafts, posts, polish' },
    { id: 'code', name: 'Code helper', blurb: 'Build and debug with NEXUS' },
    { id: 'planning', name: 'Planning', blurb: 'Goals, schedules, checklists' },
    { id: 'markets-paper', name: 'Market watch (paper)', blurb: 'Paper-only signals — no real trades' },
    { id: 'social', name: 'Social drafts', blurb: 'Captions and content ideas' }
  ];

  var WORKFLOWS = [
    { id: 'morning-brief', name: 'Morning brief', blurb: 'Your day, your goals, one page.', agent: 'SHADDAI', skills: ['planning', 'research'] },
    { id: 'research-memo', name: 'Research memo', blurb: 'A sourced answer to one question.', agent: 'ORACLE', skills: ['research'] },
    { id: 'content-draft', name: 'Content draft', blurb: 'One post, drafted in your voice.', agent: 'QUILL', skills: ['writing', 'social'] },
    { id: 'market-pulse', name: 'Market pulse (paper)', blurb: 'Paper-only market read. No orders.', agent: 'ZEROX', skills: ['markets-paper'] }
  ];

  var STEPS = [
    { id: 'signin', rail: 'Sign in', kicker: 'STEP 1 OF 7', title: 'Who is commanding?' },
    { id: 'lane', rail: 'Lane', kicker: 'STEP 2 OF 7', title: 'Power your agents' },
    { id: 'model', rail: 'Model', kicker: 'STEP 3 OF 7', title: 'Pick your model' },
    { id: 'agent', rail: 'Agent', kicker: 'STEP 4 OF 7', title: 'Import or forge' },
    { id: 'skills', rail: 'Skills', kicker: 'STEP 5 OF 7', title: 'Starter skills' },
    { id: 'workflow', rail: 'Workflow', kicker: 'STEP 6 OF 7', title: 'Your first workflow' },
    { id: 'receipt', rail: 'Receipt', kicker: 'STEP 7 OF 7', title: 'Setup receipt' }
  ];

  /* ── Key handling: format-check only, value never stored ─────────────── */
  function validateKey(providerId, raw) {
    var p = PROVIDERS.filter(function (x) { return x.id === providerId; })[0];
    if (!p) return { ok: false, error: 'unknown_provider' };
    if (p.keyPrefix === null) return { ok: true, keyless: true };
    var key = String(raw == null ? '' : raw).trim();
    if (!key) return { ok: false, error: 'empty' };
    if (/\s/.test(key)) return { ok: false, error: 'contains_space' };
    if (key.length < p.keyMin) return { ok: false, error: 'too_short' };
    if (p.keyPrefix && key.indexOf(p.keyPrefix) !== 0) return { ok: false, error: 'bad_prefix' };
    return { ok: true };
  }

  /* ── State ────────────────────────────────────────────────────────────── */
  function createState(seed) {
    var s = {
      version: VERSION,
      step: 0,
      auth: 'signed-out',
      displayName: '',
      lane: null,
      provider: null,
      keyPresent: false,
      vault: null,
      laneSkipped: false,
      model: null,
      agentMode: null,
      agentName: '',
      agentSource: '',
      importPreview: null,
      importNotice: '',
      lead: 'SHADDAI',
      skills: [],
      skillsSkipped: false,
      workflow: null,
      workflowSkipped: false,
      workflowRun: null,
      destination: 'dash'
    };
    if (seed) Object.keys(seed).forEach(function (k) { if (k in s) s[k] = seed[k]; });
    return s;
  }

  function modelsFor(state) {
    if (!state.lane) return [];
    return MODELS.filter(function (m) {
      if (m.lane !== state.lane) return false;
      if (state.lane === 'byok') return m.provider === state.provider;
      return true;
    });
  }

  function canAdvance(state) {
    var id = STEPS[state.step].id;
    if (id === 'signin') {
      return (state.auth === 'signed-in' || state.auth === 'guest')
        ? { ok: true } : { ok: false, reason: 'sign_in_required' };
    }
    if (id === 'lane') {
      if (!state.lane) return { ok: false, reason: 'lane_required' };
      if (state.lane === 'byok' && !state.keyPresent) return { ok: false, reason: 'key_required' };
      return { ok: true };
    }
    if (id === 'model') {
      if (!state.model) return { ok: false, reason: 'model_required' };
      var valid = modelsFor(state).some(function (m) { return m.id === state.model; });
      return valid ? { ok: true } : { ok: false, reason: 'model_not_in_lane' };
    }
    if (id === 'agent') {
      if (!state.agentMode) return { ok: false, reason: 'agent_required' };
      if (state.agentMode === 'import') {
        if (state.importPreview) {
          if (!String(state.agentName || '').trim()) return { ok: false, reason: 'import_name_required' };
        } else if (!String(state.agentName || '').trim()) return { ok: false, reason: 'import_preview_required' };
      }
      if (state.agentMode === 'forge' && state.auth !== 'signed-in') return { ok: false, reason: 'forge_sign_in_required' };
      if (state.agentMode === 'forge' && !String(state.agentName || '').trim()) return { ok: false, reason: 'forge_name_required' };
      // No agent-pick step (Izzo 2026-12-15): users get all seven council agents;
      // lead stays the SHADDAI default and is never a gate.
      if (COUNCIL.indexOf(state.lead) === -1) state.lead = 'SHADDAI';
      return { ok: true };
    }
    if (id === 'skills') {
      return (state.skills.length > 0 || state.skillsSkipped)
        ? { ok: true } : { ok: false, reason: 'skills_required' };
    }
    if (id === 'workflow') {
      return (state.workflow || state.workflowSkipped)
        ? { ok: true } : { ok: false, reason: 'workflow_required' };
    }
    return { ok: true };
  }

  function next(state) {
    var gate = canAdvance(state);
    if (!gate.ok) return { ok: false, reason: gate.reason, state: state };
    if (state.step < STEPS.length - 1) state.step += 1;
    return { ok: true, state: state };
  }

  function back(state) {
    if (state.step > 0) state.step -= 1;
    return { ok: true, state: state };
  }

  function skipLaneToFree(state) {
    state.lane = 'free'; state.provider = null; state.keyPresent = false; state.vault = null; state.laneSkipped = true;
    if (!modelsFor(state).some(function (m) { return m.id === state.model; })) state.model = 'house-free';
    return state;
  }
  function skipSkills(state) { state.skills = []; state.skillsSkipped = true; return state; }
  function skipWorkflow(state) { state.workflow = null; state.workflowSkipped = true; state.workflowRun = null; return state; }

  function chooseLane(state, lane, provider) {
    state.lane = lane; state.laneSkipped = false;
    if (lane === 'byok') {
      var nextProvider = provider || 'groq';
      if (nextProvider !== state.provider) { state.keyPresent = false; state.vault = null; }
      state.provider = nextProvider;
    }
    else if (lane === 'local') { state.provider = 'ollama'; state.keyPresent = false; state.vault = null; }
    else { state.provider = null; state.keyPresent = false; state.vault = null; }
    var avail = modelsFor(state);
    if (!avail.some(function (m) { return m.id === state.model; })) state.model = avail.length ? avail[0].id : null;
    return state;
  }

  /* SIM vault bridge: the ONLY path a pasted key takes in this wizard.
     Format-checks, then records presence only — provider, format-valid
     flag, timestamp. The value is never stored, logged, or echoed, and
     nothing is sent anywhere. The live wizard must replace this bridge
     with a save through the encrypted vault (POST /api/vault/key); the
     tier-shared plaintext BYOK store must never receive wizard keys. */
  function simVaultBridge(state, providerId, rawKey, nowIso) {
    var v = validateKey(providerId, rawKey);
    if (!v.ok) return v;
    state.provider = providerId; state.keyPresent = true; state.lane = 'byok'; state.laneSkipped = false;
    state.vault = {
      provider: providerId,
      formatValid: true,
      recordedAt: nowIso || null,
      via: 'sim-vault-bridge',
      valueStored: false
    };
    var avail = modelsFor(state);
    if (!avail.some(function (m) { return m.id === state.model; })) state.model = avail.length ? avail[0].id : null;
    return { ok: true, vault: state.vault };
  }

  function presentKey(state, providerId, rawKey, nowIso) {
    return simVaultBridge(state, providerId, rawKey, nowIso);
  }

  /* ── Import preview (SIM): paste a bot profile, get a draft card ───────
     Credentials never transfer. Credential-like strings are stripped
     BEFORE parsing, so no secret substring can reach the draft card,
     state, or receipt; the raw paste itself is never stored. A paste
     that is credentials only is refused outright. */
  var CREDENTIAL_PATTERNS = [
    /\b(?:api[_-]?key|access[_-]?token|private[_-]?key|password|passwd|secret|token)\s*[:=]\s*[^\s,;]+/gi,
    /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}/gi,
    /\bgsk_[A-Za-z0-9_\-]{8,}/g,
    /\bsk-or-[A-Za-z0-9_\-]{8,}/g,
    /\bsk-[A-Za-z0-9_\-]{16,}/g,
    /\bAIza[0-9A-Za-z_\-]{20,}/g,
    /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
    /\bxox[baprs]-[A-Za-z0-9\-]{10,}/g,
    /\b[0-9a-fA-F]{40,}\b/g,
    /\b[A-Za-z0-9_\-]{48,}\b/g
  ];

  function stripCredentialLike(text) {
    var stripped = 0;
    var clean = String(text == null ? '' : text);
    CREDENTIAL_PATTERNS.forEach(function (re) {
      clean = clean.replace(re, function () { stripped += 1; return '[removed]'; });
    });
    return { clean: clean, strippedCount: stripped };
  }

  var SKILL_KEYWORDS = {
    'research': ['research', 'cite', 'source', 'sources', 'dig', 'compare', 'investigate', 'memo'],
    'writing': ['write', 'writing', 'draft', 'copy', 'polish', 'essay'],
    'code': ['code', 'coding', 'debug', 'program', 'programming', 'build apps'],
    'planning': ['plan', 'planning', 'schedule', 'checklist', 'goals', 'organize', 'organise'],
    'markets-paper': ['market', 'markets', 'trading', 'trade', 'signals', 'stocks', 'crypto'],
    'social': ['social', 'caption', 'captions', 'content', 'instagram', 'tiktok', 'posts']
  };

  function suggestSkills(cleanText, explicitText) {
    var hay = (' ' + String(cleanText || '') + ' ' + String(explicitText || '') + ' ').toLowerCase();
    return SKILL_PACKS.filter(function (pack) {
      if (hay.indexOf(pack.id) > -1 || hay.indexOf(pack.name.toLowerCase()) > -1) return true;
      return (SKILL_KEYWORDS[pack.id] || []).some(function (kw) {
        return new RegExp('\\b' + kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(hay);
      });
    }).map(function (pack) { return pack.id; });
  }

  function tidy(text, max) {
    var t = String(text || '').replace(/\[removed\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (max && t.length > max) t = t.slice(0, max).trim() + '…';
    return t;
  }

  function parseImportPaste(rawText) {
    var stripped = stripCredentialLike(rawText);
    var clean = stripped.clean;
    var sections = { name: '', role: '', instructions: '', skills: '' };
    var current = null;
    clean.split(/\r?\n/).forEach(function (line) {
      var m = line.match(/^\s*(name|agent name|bot name|agent|bot|role|description|purpose|job|instructions|instruction|system prompt|prompt|behavior|behaviour|skills|skill packs|abilities)\s*[:\-]\s*(.*)$/i);
      if (m) {
        var label = m[1].toLowerCase();
        if (/name|agent|bot/.test(label)) current = 'name';
        else if (/role|description|purpose|job/.test(label)) current = 'role';
        else if (/skill|abilities/.test(label)) current = 'skills';
        else current = 'instructions';
        sections[current] = (sections[current] ? sections[current] + ' ' : '') + m[2];
      } else if (current) {
        sections[current] += ' ' + line;
      }
    });
    var lines = clean.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var name = tidy(sections.name, 40);
    if (!name && lines.length) {
      var first = lines[0].replace(/^[#*\s]+/, '');
      if (first.length <= 60 && first.indexOf(':') === -1) name = tidy(first, 40);
    }
    if (!name) name = 'Imported bot';
    var roleSummary = tidy(sections.role || sections.instructions, 160);
    if (!roleSummary && lines.length > 1) roleSummary = tidy(lines.slice(1).join(' '), 160);
    return {
      name: name,
      roleSummary: roleSummary,
      instructionsSummary: tidy(sections.instructions, 200),
      skillsSuggested: suggestSkills(clean, sections.skills),
      strippedCount: stripped.strippedCount
    };
  }

  function previewImportPaste(state, rawText, nowIso) {
    var raw = String(rawText == null ? '' : rawText);
    if (!raw.trim()) {
      state.importPreview = null;
      state.importNotice = 'Paste your bot profile text first — nothing was imported.';
      return { ok: false, error: 'empty_paste' };
    }
    var parsed = parseImportPaste(raw);
    var meaningful = stripCredentialLike(raw).clean.replace(/\[removed\]/g, '').trim();
    if (!meaningful) {
      state.importPreview = null;
      state.importNotice = 'That paste looked like credentials only, so it was refused. Credentials never transfer — paste the bot profile (name, role, instructions) instead.';
      return { ok: false, error: 'credentials_only', stripped: true };
    }
    var notice = parsed.strippedCount > 0
      ? 'Credential-like text was removed from your paste and never stored. Review the draft card before continuing.'
      : '';
    state.agentMode = 'import';
    state.agentName = parsed.name;
    state.agentSource = 'paste-SIM';
    state.importPreview = {
      name: parsed.name,
      roleSummary: parsed.roleSummary,
      instructionsSummary: parsed.instructionsSummary,
      skillsSuggested: parsed.skillsSuggested,
      source: 'paste-SIM',
      label: 'SIM',
      stripped: parsed.strippedCount > 0,
      strippedCount: parsed.strippedCount,
      notice: notice,
      parsedAt: nowIso || null,
      valueStored: false
    };
    state.importNotice = notice;
    return { ok: true, preview: state.importPreview };
  }

  function chooseAgentMode(state, mode) {
    state.agentMode = mode;
    if (mode !== 'import') { state.importPreview = null; state.importNotice = ''; }
    if (mode === 'forge') state.agentSource = '';
    return state;
  }

  function runWorkflowSim(state) {
    if (!state.workflow) return { ok: false, reason: 'workflow_required' };
    var wf = WORKFLOWS.filter(function (w) { return w.id === state.workflow; })[0];
    if (!wf) return { ok: false, reason: 'unknown_workflow' };
    var model = MODELS.filter(function (m) { return m.id === state.model; })[0];
    state.workflowRun = {
      status: 'sim-done',
      label: 'SIM',
      workflow: wf.id,
      lines: [
        wf.agent + ' picked up "' + wf.name + '"',
        'Model: ' + (model ? model.name : 'unselected') + ' (' + state.lane + ' lane)',
        'Skills: ' + (state.skills.length ? state.skills.join(', ') : 'none yet'),
        'Output saved to your dashboard (SIM — no live model was called)'
      ]
    };
    return { ok: true, run: state.workflowRun };
  }

  function checksum(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }

  function buildReceipt(state, nowIso) {
    var model = MODELS.filter(function (m) { return m.id === state.model; })[0] || null;
    var wf = WORKFLOWS.filter(function (w) { return w.id === state.workflow; })[0] || null;
    var receipt = {
      kind: 'shaddai-onboarding-receipt',
      label: 'SIM',
      version: VERSION,
      issuedAt: nowIso || null,
      auth: state.auth,
      displayName: state.displayName || '',
      lane: state.lane,
      laneSkipped: !!state.laneSkipped,
      provider: state.provider,
      keyPresent: !!state.keyPresent,
      vault: state.vault ? {
        provider: state.vault.provider,
        formatValid: !!state.vault.formatValid,
        recordedAt: state.vault.recordedAt || null,
        via: state.vault.via || 'sim-vault-bridge',
        valueStored: false
      } : null,
      model: model ? model.id : null,
      agent: {
        mode: state.agentMode,
        name: state.agentMode === 'council' ? state.lead : (state.agentName || ''),
        source: state.agentMode === 'import'
          ? (state.importPreview ? 'paste-SIM' : (state.agentSource || '')) : '',
        lead: state.lead,
        importPreview: (state.agentMode === 'import' && state.importPreview) ? {
          name: state.agentName || state.importPreview.name || '',
          roleSummary: state.importPreview.roleSummary || '',
          skillsSuggested: (state.importPreview.skillsSuggested || []).slice(),
          source: 'paste-SIM',
          label: 'SIM',
          stripped: !!state.importPreview.stripped,
          strippedCount: state.importPreview.strippedCount || 0
        } : null
      },
      skills: state.skills.slice(),
      skillsSkipped: !!state.skillsSkipped,
      workflow: wf ? wf.id : null,
      workflowSkipped: !!state.workflowSkipped,
      workflowRun: state.workflowRun ? state.workflowRun.status : null,
      destination: state.destination || 'dash',
      liveProof: 'pending — signed-in run on the deployed site'
    };
    receipt.checksum = checksum(JSON.stringify(receipt));
    return receipt;
  }

  function persistable(state, nowIso) { return buildReceipt(state, nowIso); }

  return {
    VERSION: VERSION, PROVIDERS: PROVIDERS, LANES: LANES, MODELS: MODELS,
    COUNCIL: COUNCIL, SKILL_PACKS: SKILL_PACKS, WORKFLOWS: WORKFLOWS, STEPS: STEPS,
    validateKey: validateKey, createState: createState, modelsFor: modelsFor,
    canAdvance: canAdvance, next: next, back: back,
    skipLaneToFree: skipLaneToFree, skipSkills: skipSkills, skipWorkflow: skipWorkflow,
    chooseLane: chooseLane, presentKey: presentKey, simVaultBridge: simVaultBridge, runWorkflowSim: runWorkflowSim,
    stripCredentialLike: stripCredentialLike, parseImportPaste: parseImportPaste,
    previewImportPaste: previewImportPaste, chooseAgentMode: chooseAgentMode,
    buildReceipt: buildReceipt, persistable: persistable, checksum: checksum
  };
});
/* WIZ2-CORE-END */
