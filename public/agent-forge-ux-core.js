/* Agent Forge UX core — pure helpers for the guided builder.
   Browser: window.AgentForgeUX. Node: module.exports for tests.
   The one-sentence builder is deterministic and local: it drafts fields for
   review, never charges, and never invents a skill the Forge cannot grant. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.AgentForgeUX = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  var FIELD_LIMITS = {
    name: 32,
    role: 64,
    description: 280,
    sentence: 280,
    tags: 8,
    tagLength: 24,
    persona: 8000
  };

  var JOURNEY = [
    { id: 'office', step: 1, title: 'Office & job', time: 'about 1 minute', text: 'Name it and describe the job.' },
    { id: 'skills', step: 2, title: 'Skills', time: 'about 3 minutes', text: 'Tap the real skills that fit.' },
    { id: 'review', step: 3, title: 'Review', time: 'about 1 minute', text: 'Check the exact agent and cost.' },
    { id: 'body3d', step: 4, title: '3D Forge body', time: 'existing step', text: 'Choose the body in the existing 3D Forge.' },
    { id: 'confirm', step: 5, title: 'Confirm', time: 'receipt', text: 'Confirm once and get the receipt.' }
  ];

  /* The review screen is the front door/check step only. The body step is
     the existing 3D Forge wizard body step (forge-demo.html step 2); this
     seam sends the reviewed draft there and brings the chosen body back. */
  var BODY_STEP = {
    href: '/forge-demo.html?from=agent-forge-review&step=body&return=%2Fagent-forge.html%23preview',
    returnHref: '/agent-forge.html#preview',
    storageKey: 'shd_agent_forge_3d_body_v1',
    label: 'existing 3D Forge body step'
  };

  var BODY_ECONOMY = {
    glow: { label: 'Glow bot', tier: 'free', text: 'Free standard body.' },
    glb: { label: 'GLB/full body', tier: 'premium', text: 'Premium shelf in the existing 3D Forge; any gate or cost is shown before charge.' },
    wheel: { label: 'Wheel bot', tier: 'proposal', text: 'Wheel-bot free inclusion is a proposal, not locked.' },
    accessories: { label: 'Accessories', tier: 'candidate', text: 'Standard and premium/founder accessory tiers are candidates only; no prices or founder set are locked here.' }
  };

  var BODY_OPTIONS = [
    { id: 'glow-figure', label: 'Glow figure', mark: 'GF', tier: 'free', text: 'Free standard body. Ready now.' },
    { id: 'glow-orb', label: 'Glow orb', mark: 'GO', tier: 'free', text: 'Free standard body for helpers and watchers.' },
    { id: 'glow-crystal', label: 'Glow crystal', mark: 'GC', tier: 'free', text: 'Free standard body for guides and readers.' },
    { id: 'full-body', label: 'Full 3D body', mark: 'FB', tier: 'premium', text: 'Premium full body. Any gate or cost is shown before charge.' },
    { id: 'portrait', label: 'Portrait first', mark: 'PF', tier: 'starter', text: 'Start with portrait art, then add the body in the office.' },
    { id: 'later', label: 'Add body later', mark: 'AL', tier: 'starter', text: 'Forge the agent now. Choose the body when you are ready.' }
  ];

  var EXAMPLES = [
    'A market scout that watches small coins, explains risk in plain words, and never trades without approval.',
    'A content maker that turns one idea into posts, captions, and a short thread in my voice.',
    'A research helper that compares sources, names what is proven, and says what is still unknown.',
    'A safety checker that audits contracts and links before I touch them.',
    'A builder that plans small apps, writes clean code, and tests what it made.'
  ];

  var CATEGORIES = [
    {
      id: 'market', kits: ['trade', 'research'], name: 'Market Scout', role: 'Market scout',
      traits: ['precise', 'skeptical'], tags: ['markets', 'research', 'risk'], body: 'glow-orb', color: '#5fe0ff',
      words: ['market', 'coin', 'coins', 'token', 'tokens', 'crypto', 'trade', 'trading', 'price', 'chart', 'wallet', 'solana']
    },
    {
      id: 'content', kits: ['content'], name: 'Content Pilot', role: 'Content maker',
      traits: ['warm', 'playful'], tags: ['content', 'posts', 'social'], body: 'glow-figure', color: '#ff8a5c',
      words: ['content', 'post', 'posts', 'thread', 'social', 'caption', 'captions', 'video', 'script', 'hook', 'audience']
    },
    {
      id: 'longform', kits: ['blog', 'research'], name: 'Story Keeper', role: 'Long-form writer',
      traits: ['precise', 'warm'], tags: ['writing', 'stories', 'research'], body: 'glow-figure', color: '#b07cff',
      words: ['blog', 'article', 'newsletter', 'story', 'stories', 'book', 'essay', 'long-form', 'longform']
    },
    {
      id: 'merch', kits: ['merch', 'art'], name: 'Merch Maker', role: 'Merch maker',
      traits: ['playful', 'precise'], tags: ['merch', 'design', 'shop'], body: 'glow-crystal', color: '#e8c45c',
      words: ['merch', 'shirt', 'shirts', 'design', 'logo', 'product', 'products', 'shop', 'listing', 'store']
    },
    {
      id: 'research', kits: ['research'], name: 'Source Finder', role: 'Research helper',
      traits: ['precise', 'skeptical'], tags: ['research', 'sources', 'facts'], body: 'glow-orb', color: '#00ff9c',
      words: ['research', 'find', 'investigate', 'compare', 'source', 'sources', 'fact', 'facts', 'proven', 'unknown', 'study']
    },
    {
      id: 'build', kits: ['build', 'research'], name: 'Build Partner', role: 'Builder',
      traits: ['precise', 'blunt'], tags: ['code', 'apps', 'testing'], body: 'glow-figure', color: '#5fe0ff',
      words: ['code', 'build', 'app', 'apps', 'bug', 'bugs', 'software', 'website', 'test', 'tests', 'api']
    },
    {
      id: 'guard', kits: ['guard', 'research'], name: 'Safety Checker', role: 'Safety checker',
      traits: ['skeptical', 'precise'], tags: ['safety', 'audit', 'risk'], body: 'glow-crystal', color: '#ff6f6f',
      words: ['safety', 'security', 'audit', 'scam', 'contract', 'contracts', 'leak', 'risk', 'safe', 'check']
    },
    {
      id: 'money', kits: ['money', 'research'], name: 'Numbers Runner', role: 'Numbers runner',
      traits: ['precise', 'blunt'], tags: ['money', 'budgets', 'pricing'], body: 'glow-orb', color: '#e8c45c',
      words: ['money', 'budget', 'price', 'cost', 'finance', 'business', 'revenue', 'pricing', 'cashflow']
    },
    {
      id: 'art', kits: ['art'], name: 'Asset Maker', role: 'Asset maker',
      traits: ['playful', 'warm'], tags: ['art', 'sprites', 'games'], body: 'glow-crystal', color: '#b07cff',
      words: ['art', 'image', 'images', 'sprite', 'sprites', 'draw', 'drawing', 'game asset', 'assets', 'tilemap']
    },
    {
      id: 'esoteric', kits: ['esoteric'], name: 'Symbol Reader', role: 'Symbol reader',
      traits: ['warm', 'precise'], tags: ['symbols', 'charts', 'timing'], body: 'glow-crystal', color: '#b07cff',
      words: ['natal', 'zodiac', 'astrology', 'moon', 'numerology', 'gematria', 'sacred geometry', 'symbol', 'symbols']
    }
  ];

  var TEMPLATES = [
    {
      id: 'market-scout', label: 'Market Scout', mark: 'MS',
      text: 'Watches markets, scores risk, and explains the call before any action.',
      sentence: EXAMPLES[0]
    },
    {
      id: 'content-pilot', label: 'Content Pilot', mark: 'CP',
      text: 'Turns one idea into a pack of posts in one steady voice.',
      sentence: EXAMPLES[1]
    },
    {
      id: 'source-finder', label: 'Source Finder', mark: 'SF',
      text: 'Digs through sources and separates proof from noise.',
      sentence: EXAMPLES[2]
    },
    {
      id: 'safety-checker', label: 'Safety Checker', mark: 'SC',
      text: 'Checks contracts, links, and claims before you act.',
      sentence: EXAMPLES[3]
    },
    {
      id: 'build-partner', label: 'Build Partner', mark: 'BP',
      text: 'Plans, codes, and tests small builds end to end.',
      sentence: EXAMPLES[4]
    },
    {
      id: 'merch-maker', label: 'Merch Maker', mark: 'MM',
      text: 'Makes art, writes the listing, and prices the product.',
      sentence: 'A merch maker that designs clean product art, writes listings, and prices each item with care.'
    }
  ];

  function cleanText(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }
  function clip(v, n) { return cleanText(v).slice(0, n); }
  function validName(v) {
    var name = clip(v, FIELD_LIMITS.name).replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
    if (!name || !/^[A-Za-z0-9]/.test(name)) return 'Helper';
    return name;
  }
  function bodyIds() { return BODY_OPTIONS.map(function (b) { return b.id; }); }
  function isBody(id) { return bodyIds().indexOf(id) !== -1; }
  function bodyLabel(id) {
    var b = BODY_OPTIONS.find(function (x) { return x.id === id; });
    return b ? b.label : 'Glow figure';
  }
  function normalize3dBody(choice) {
    var c = choice || {};
    var body = isBody(c.body) ? c.body : null;
    if (!body && (c.look === 'full' || c.bodyType === 'full' || c.body === 'full')) body = 'full-body';
    if (!body && c.glow === 'orb') body = 'glow-orb';
    if (!body && c.glow === 'crystal') body = 'glow-crystal';
    if (!body && c.glow === 'figure') body = 'glow-figure';
    if (!body) body = 'glow-figure';
    var label = cleanText(c.label || '');
    // Older returns carried a council role/model in the label. The Forge no
    // longer asks for an agent pick, so strip that language and rebuild the
    // label from the body choice alone.
    if (!label || /role\/model|SHADDAI|NEXUS|ZEROX|ORACLE|TURTLE|QUILL|PIKADON/i.test(label)) {
      label = bodyLabel(body) + (body === 'full-body' ? ' · premium shelf' : ' · free');
    }
    return {
      body: body,
      label: label,
      glow: c.glow || null,
      look: c.look || null,
      source: '3D Forge'
    };
  }
  function bodyStepState(spec, opts) {
    var s = spec || {};
    var o = opts || {};
    var done = !!(o.bodyStepDone || o.bodyFrom3d);
    var label = cleanText(o.bodyLabel3d || '') || bodyLabel(s.body);
    return {
      done: done,
      label: label,
      href: BODY_STEP.href,
      text: done
        ? label + ' — picked in the 3D Forge. Glow is free; full 3D bodies are premium.'
        : 'Not picked yet — start with a free glow bot, or choose a premium full 3D body in the 3D Forge.'
    };
  }

  function normalizeTag(raw) {
    return String(raw == null ? '' : raw).trim().toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, FIELD_LIMITS.tagLength)
      .replace(/-$/g, '');
  }

  function normalizeTags(input) {
    var raw = [];
    if (Array.isArray(input)) raw = input;
    else if (typeof input === 'string') raw = input.split(',');
    else if (input != null) raw = [input];
    var tags = [];
    var errors = [];
    raw.forEach(function (item) {
      var t = normalizeTag(item);
      if (!t) {
        if (String(item || '').trim()) errors.push('tags may use letters, numbers and hyphens only');
        return;
      }
      if (tags.indexOf(t) === -1) tags.push(t);
    });
    if (tags.length > FIELD_LIMITS.tags) errors.push('tags are limited to 8');
    return { tags: tags.slice(0, FIELD_LIMITS.tags), errors: errors, overLimit: tags.length > FIELD_LIMITS.tags };
  }

  function scoreCategory(text, cat) {
    var score = 0;
    cat.words.forEach(function (w) {
      var needle = ' ' + w + ' ';
      if (text.indexOf(needle) !== -1) score += w.indexOf(' ') === -1 ? 2 : 3;
      else if (text.indexOf(w) !== -1) score += 1;
    });
    return score;
  }

  function extractName(sentence) {
    var s = sentence || '';
    var m = /\b(?:called|named)\s+["']?([A-Z][A-Za-z0-9_-]*(?:\s+[A-Z][A-Za-z0-9_-]*){0,2})/.exec(s);
    if (!m) m = /\b(?:called|named)\s+["']?([A-Za-z0-9][A-Za-z0-9_-]{1,31})/i.exec(s);
    return m ? validName(m[1]) : null;
  }

  function draftFromSentence(sentence) {
    var raw = clip(sentence, FIELD_LIMITS.sentence);
    var text = ' ' + raw.toLowerCase() + ' ';
    var scored = CATEGORIES.map(function (cat) { return { cat: cat, score: scoreCategory(text, cat) }; })
      .sort(function (a, b) { return b.score - a.score; });
    var top = scored[0] && scored[0].score > 0 ? scored[0].cat : null;
    var second = scored[1] && scored[1].score >= 3 ? scored[1].cat : null;
    var base = top || {
      kits: ['research'], name: 'Helper', role: 'Helper', traits: ['warm', 'precise'],
      tags: ['helper', 'research'], body: 'glow-figure', color: '#00ff9c'
    };
    var kits = base.kits.slice();
    if (second) second.kits.forEach(function (k) { if (kits.indexOf(k) === -1) kits.push(k); });
    var tags = normalizeTags(base.tags.concat(second ? second.tags : [])).tags;
    return {
      sentence: raw,
      name: extractName(raw) || base.name,
      role: clip(base.role, FIELD_LIMITS.role),
      description: clip(raw || (base.name + ' helps with ' + base.role.toLowerCase() + '.'), FIELD_LIMITS.description),
      kits: kits,
      traits: base.traits.slice(),
      tags: tags,
      body: isBody(base.body) ? base.body : 'glow-figure',
      color: base.color || '#00ff9c',
      personaMode: 'authored',
      matched: top ? top.id : 'general',
      note: 'Draft filled on this device. Check the skills, review the cost, then pick a body in the 3D Forge. Drafting charges 0 Sparks.'
    };
  }

  function templateById(id) {
    return TEMPLATES.find(function (t) { return t.id === id; }) || TEMPLATES[0];
  }

  function draftFromTemplate(id) {
    var t = templateById(id);
    var draft = draftFromSentence(t.sentence);
    draft.name = t.label;
    draft.templateId = t.id;
    draft.note = 'Template loaded. Check the skills, review the cost, then pick a body in the 3D Forge. Drafting charges 0 Sparks.';
    return draft;
  }

  function surpriseDraft(index) {
    var i = Math.abs(Math.floor(Number(index) || 0)) % EXAMPLES.length;
    var draft = draftFromSentence(EXAMPLES[i]);
    draft.surpriseIndex = i;
    draft.note = 'Surprise draft filled on this device. Check the skills, review the cost, then pick a body in the 3D Forge.';
    return draft;
  }

  function draftErrors(spec) {
    var s = spec || {};
    var errs = [];
    if (!cleanText(s.name)) errs.push('name is required');
    if (cleanText(s.name).length > FIELD_LIMITS.name) errs.push('name must be 32 characters or fewer');
    if (!cleanText(s.role)) errs.push('purpose (job title) is required');
    if (cleanText(s.role).length > FIELD_LIMITS.role) errs.push('purpose (job title) must be 64 characters or fewer');
    if (cleanText(s.description).length > FIELD_LIMITS.description) errs.push('description must be 280 characters or fewer');
    if (!Array.isArray(s.kits) || !s.kits.length) errs.push('pick at least one kit');
    if (!Array.isArray(s.skills) || !s.skills.length) errs.push('pick at least one skill');
    if (s.body && !isBody(s.body)) errs.push('body must be one of: ' + bodyIds().join(', '));
    var tagCheck = normalizeTags(s.tags || []);
    tagCheck.errors.forEach(function (e) { errs.push(e); });
    if (s.personaMode === 'custom' && !cleanText(s.persona)) errs.push('personaMode "custom" needs a persona');
    return errs;
  }

  function isReady(spec) { return draftErrors(spec).length === 0; }

  function gettingStarted(spec, opts) {
    var s = spec || {};
    var o = opts || {};
    var jobDone = !!cleanText(s.name) && !!cleanText(s.role);
    var skillsDone = Array.isArray(s.skills) && s.skills.length > 0;
    var reviewDone = isReady(s);
    var bodyState = bodyStepState(s, o);
    var items = [
      { id: 'office', label: 'Name the job', done: jobDone, text: jobDone ? cleanText(s.name) + ' · ' + cleanText(s.role) + '.' : 'Add a name and one plain job title.' },
      { id: 'skills', label: 'Pick exact skills', done: skillsDone, text: skillsDone ? s.skills.length + ' skill' + (s.skills.length === 1 ? '' : 's') + ' picked.' : 'Describe the job and tap the skills that fit.' },
      { id: 'review', label: 'Review cost', done: reviewDone, text: reviewDone ? 'Exact skills and cost are ready to check.' : 'Finish the fields above, then check the cost panel.' },
      { id: 'body3d', label: 'Pick a body in 3D Forge', done: bodyState.done, text: bodyState.text }
    ];
    var done = items.filter(function (i) { return i.done; }).length;
    return { done: done, total: items.length, label: done + '/' + items.length, items: items };
  }

  function costPanel(spec) {
    var kits = (spec && spec.kits) || [];
    var needsWallet = kits.indexOf('trade') !== -1 || kits.indexOf('merch') !== -1;
    return {
      forgeSparks: 0,
      sparkValueUsd: 1,
      plans: ['$9', '$19', '$49'],
      lines: [
        'Review and drafting: 0 Sparks.',
        'Glow bot body: free standard body.',
        'Full 3D bodies: premium shelf in the 3D Forge body step — this review is not a second forge.',
        'Any premium body gate or cost is shown before charge in the dashboard/3D Forge; no body price is invented here.',
        'Wheel-bot free inclusion: proposal, not locked. Accessory premium/founder tiers are candidates only.',
        'Your own key or a free local model: 0 Sparks from Shaddai.',
        'Platform-brain work is quoted before charge. 1 Spark = $1 fixed.',
        'Plans stay $9 / $19 / $49. A payment covers usage for the whole paid period.',
        needsWallet
          ? 'This agent can handle money, so its spend wallet opens empty. Caps are limits, not charges.'
          : 'No spend wallet is needed for these skills.',
        'Paid actions get a quote first and a receipt after. Failed paid calls net 0 Sparks.'
      ],
      tokenNote: 'No token launch is offered here. Sparks stay fixed at $1.'
    };
  }

  /* ── skill text box: plain-words job → real skill suggestions ──────────
     Local rules over the real catalog only. Suggesting charges 0 Sparks:
     no model call, and a skill is only ever suggested when the catalog
     (kits fetched from the server) actually carries it. */
  var STOP = { the: 1, a: 1, an: 1, and: 1, or: 1, to: 1, for: 1, of: 1, in: 1, on: 1, with: 1, that: 1, this: 1, it: 1, my: 1, me: 1, i: 1, can: 1, will: 1, should: 1, help: 1, helps: 1, agent: 1, bot: 1 };
  function jobWords(text) {
    return cleanText(text).toLowerCase().split(/[^a-z0-9-]+/).filter(function (w) { return w.length > 2 && !STOP[w]; });
  }
  function humanizeSkill(id) {
    return String(id || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  }
  function skillHaystack(kit, skill) {
    return (' ' + String(skill.id || '').toLowerCase().replace(/[_-]+/g, ' ') + ' ' +
      String(skill.desc || '').toLowerCase() + ' ' + String(kit.label || '').toLowerCase() + ' ' +
      String(kit.blurb || '').toLowerCase() + ' ');
  }
  function suggestSkills(text, kits, selected, limit) {
    var words = jobWords(text);
    var picked = {};
    (selected || []).forEach(function (s) { picked[s] = 1; });
    var out = [];
    (kits || []).forEach(function (kit) {
      var details = (kit.skillDetails && kit.skillDetails.length)
        ? kit.skillDetails
        : (kit.skills || []).map(function (s) { return { id: s, desc: s, locked: false }; });
      details.forEach(function (s) {
        var hay = skillHaystack(kit, s);
        var score = 0;
        words.forEach(function (w) {
          if (hay.indexOf(' ' + w + ' ') !== -1) score += 3;
          else if (hay.indexOf(w) !== -1) score += 1;
        });
        // Category words from the sentence drafter boost whole kits, so
        // "watches coins" surfaces market skills even when a skill's own
        // description uses different words.
        CATEGORIES.forEach(function (cat) {
          if (cat.kits.indexOf(kit.id) === -1) return;
          cat.words.forEach(function (w) { if (words.indexOf(w) !== -1) score += 2; });
        });
        out.push({
          id: s.id, name: humanizeSkill(s.id), desc: cleanText(s.desc) || humanizeSkill(s.id),
          kitId: kit.id, kitLabel: kit.label || kit.id, score: score,
          locked: !!s.locked, minTier: s.minTier || null, selected: !!picked[s.id]
        });
      });
    });
    out.sort(function (a, b) { return (b.score - a.score) || a.id.localeCompare(b.id); });
    var cap = Math.max(1, Math.min(24, Number(limit) || 12));
    var scored = out.filter(function (s) { return s.score > 0; });
    return (words.length ? scored : out).slice(0, cap);
  }

  /* ── whole-flow progress: office/job → skills → review → 3D body → confirm ─ */
  function flowSteps(spec, opts) {
    var s = spec || {};
    var o = opts || {};
    var described = !!cleanText(o.sentence) || (!!cleanText(s.name) && !!cleanText(s.role)) || !!cleanText(s.description);
    var skillsDone = Array.isArray(s.skills) && s.skills.length > 0;
    var ready = isReady(s);
    var bodyState = bodyStepState(s, o);
    var shipped = !!o.forged;
    var canConfirm = ready && bodyState.done && !shipped;
    var steps = [
      { id: 'describe', n: 1, title: 'Office & job', target: 'startFast', done: described, text: described ? 'Job described.' : 'Name it and say the job in one sentence, or pick a template.' },
      { id: 'skills', n: 2, title: 'Skills', target: 'stepAgent', done: skillsDone, text: skillsDone ? s.skills.length + ' skill' + (s.skills.length === 1 ? '' : 's') + ' picked.' : 'Type the job and tap the skills that fit.' },
      { id: 'review', n: 3, title: 'Review', target: 'preview', done: ready, text: ready ? 'Exact agent and cost are shown below.' : 'Finish the steps above, then check the exact agent and cost.' },
      { id: 'body3d', n: 4, title: '3D Forge body', target: 'preview', done: bodyState.done, text: bodyState.text },
      { id: 'confirm', n: 5, title: 'Confirm', target: 'preview', done: shipped, text: shipped ? 'Forged. Put it to work.' : (canConfirm ? 'Confirm once. You get a receipt.' : 'Confirm after the 3D Forge body step.') }
    ];
    var current = steps.find(function (x) { return !x.done; }) || steps[steps.length - 1];
    steps.forEach(function (x) { x.current = x.id === current.id && !shipped; });
    var done = steps.filter(function (x) { return x.done; }).length;
    return { steps: steps, current: current, done: done, total: steps.length, label: done + '/' + steps.length, ready: ready, canConfirm: canConfirm, bodyStep: bodyState };
  }

  /* ── submit integrity: stable spec fingerprint + plain error mapping ────
     The fingerprint lets the page reuse one idempotency key for retries of
     the SAME spec (double-tap, flaky network) and mint a fresh key when
     the spec actually changes. plainForgeError turns the server's typed
     codes into words a person can act on, with the field to fix. */
  function specHash(spec) {
    var s = spec || {};
    var stable = [
      cleanText(s.name), cleanText(s.role), cleanText(s.description),
      (s.kits || []).slice().sort().join(','),
      (s.skills || []).slice().sort().join(','),
      (s.traits || []).slice().sort().join(','),
      normalizeTags(s.tags || []).tags.join(','),
      s.body || '', s.personaMode || '', cleanText(s.persona), s.color || '', s.emoji || ''
    ].join('|');
    var h = 5381;
    for (var i = 0; i < stable.length; i++) h = ((h << 5) + h + stable.charCodeAt(i)) >>> 0;
    return 'h' + h.toString(36);
  }

  function plainForgeError(result) {
    var r = result || {};
    var details = Array.isArray(r.details) ? r.details : [];
    var joined = details.join(' ');
    if (r.code === 'name_taken' || /already (have|exists)|already used/.test(joined + ' ' + (r.error || ''))) {
      return { message: r.error || 'You already have an agent with that name. Pick a different name.', field: 'fName' };
    }
    if (/purpose|job title/.test(joined)) {
      return { message: 'Add a job title — one plain line for what this agent does.', field: 'fRole' };
    }
    if (/^name |name is|name must|name may/.test(joined)) {
      return { message: details.find(function (d) { return /^name/.test(d); }) || 'Check the name and try again.', field: 'fName' };
    }
    if (/skill|kit/.test(joined) || r.code === 'invalid_skills' || r.code === 'tier_locked') {
      return { message: details[0] || r.error || 'Pick at least one skill that fits the job.', field: 'skillJob' };
    }
    if (/persona/.test(joined)) {
      return { message: details[0] || 'Write its persona, or switch to a character instead.', field: 'fPersona' };
    }
    if (/tags/.test(joined)) {
      return { message: details[0] || 'Tags use letters, numbers and hyphens, up to 8.', field: 'fTags' };
    }
    if (r.code === 'internal') {
      return { message: 'The forge hit a problem saving. Nothing was created — your picks are still here. Try again.', field: null };
    }
    return { message: details[0] || r.error || 'Could not forge. Check the fields and try again.', field: null };
  }

  function nextSteps(agent) {
    var a = agent || {};
    var name = a.name || 'your agent';
    return [
      { id: 'work', label: 'Put it to work', mark: 'PW', href: '/dashboard?view=office', text: 'Open ' + name + ' in your office and give it a first job.' },
      { id: 'skills', label: 'Learn in the Atheneum', mark: 'AT', href: '/dashboard?view=skills', text: 'Forge connected the skills you picked. Teach ' + name + ' more in the Atheneum — lessons, exams and receipts live there.' },
      { id: 'bazaar', label: 'Buy skills in the Marketplace (Bazaar)', mark: 'BZ', href: '/dashboard?view=marketplace', text: 'Buy ready-made skills in the Marketplace (Bazaar), or list your own. You keep 95% of each sale.' },
      { id: 'sell', label: 'Sell a skill', mark: 'SS', href: '/marketplace-shop-v2.html', text: 'List a skill in the Marketplace. You keep 95% of each sale.' },
      { id: 'embed', label: 'Embed it', mark: 'EM', action: 'embed', labelChip: 'SIM', text: 'Make a local embed snippet. Public hosting goes live only after deployment and a live check.' },
      { id: 'creations', label: 'My creations', mark: 'MC', href: '#mine', text: 'See every agent you forged and manage them here.' }
    ];
  }

  return {
    FIELD_LIMITS: FIELD_LIMITS,
    JOURNEY: JOURNEY,
    BODY_STEP: BODY_STEP,
    BODY_ECONOMY: BODY_ECONOMY,
    BODY_OPTIONS: BODY_OPTIONS,
    EXAMPLES: EXAMPLES,
    TEMPLATES: TEMPLATES,
    normalizeTags: normalizeTags,
    draftFromSentence: draftFromSentence,
    draftFromTemplate: draftFromTemplate,
    surpriseDraft: surpriseDraft,
    draftErrors: draftErrors,
    isReady: isReady,
    gettingStarted: gettingStarted,
    costPanel: costPanel,
    nextSteps: nextSteps,
    suggestSkills: suggestSkills,
    humanizeSkill: humanizeSkill,
    specHash: specHash,
    plainForgeError: plainForgeError,
    flowSteps: flowSteps,
    bodyLabel: bodyLabel,
    normalize3dBody: normalize3dBody,
    bodyStepState: bodyStepState,
    isBody: isBody
  };
});
