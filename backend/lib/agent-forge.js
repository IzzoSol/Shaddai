/* ══════════════════════════════════════════════════════════════════════════
   AGENT FORGE — create an agent top to bottom in one call.

   Before this, making an agent meant touching four stores by hand and hoping
   they agreed with each other:

     custom_agents.json    identity + system prompt  (read by agent-registry,
                           which is what actually makes an agent answerable)
     data/agents/*.md      the persona file the council members have
     agent_wallets.json    a spend budget, keyed by NAME
     forge-state.json      the portrait, written by the art forge

   Nothing tied them together, so a "created" agent could exist in one store
   and be invisible everywhere else. forgeAgent() writes all of them from one
   validated spec, in a fixed order, and rolls back what it wrote if a later
   step fails — a half-made agent is worse than no agent, because it looks
   real in a list and then does nothing when hired.

   WHAT IT DELIBERATELY DOES NOT DO: invent capability. An agent may only be
   granted skills that exist in skill-router's catalogue and can actually be
   executed. Granting "trade" to an agent that has no trading code would be a
   lie told to the person who paid for it.
   ══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs = require('fs');
const path = require('path');

// Data dir resolves per call so tests can point the forge at a temp dir via
// SHADDAI_FORGE_DATA_DIR without touching real stores. Default is unchanged.
function dataDir() {
  return process.env.SHADDAI_FORGE_DATA_DIR || path.join(__dirname, '..', 'data');
}
function customAgentsFile() { return path.join(dataDir(), 'custom_agents.json'); }
function walletsFile() { return path.join(dataDir(), 'agent_wallets.json'); }
function personaDir() { return path.join(dataDir(), 'agents', 'custom'); }
function forgeEventsFile() { return path.join(dataDir(), 'forge-events.jsonl'); }

/* ── storage helpers ─────────────────────────────────────────────────────── */

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

// Temp file + rename. A truncated custom_agents.json fails JSON.parse, and
// agent-registry treats an unreadable file as "no custom agents" — so a crash
// mid-write would silently delete every agent a person had made.
function writeJSON(file, value) {
  const dir = path.dirname(file);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

/* ── what an agent can be given ──────────────────────────────────────────── */

/* The jobs a person actually asks for, each mapped onto skills that exist in
   skill-router. The catalogue there is organised by which council member owns
   the skill; this is organised by what someone wants done, which is the only
   thing they can be expected to know when naming their agent. */
const JOB_KITS = {
  trade: {
    label: 'Trade & analyse coins',
    blurb: 'Reads the market, scores a token, sizes the position, and explains the call before it makes it.',
    skills: ['crypto-trading', 'on-chain-intel', 'sentiment-analysis', 'risk-management', 'market-pulse'],
    needsWallet: true,
  },
  content: {
    label: 'Write content packs',
    blurb: 'Threads, posts, headlines and captions in one consistent voice — a pack at a time.',
    skills: ['copywriter', 'tone-engineer', 'content-strategy', 'editor'],
    needsWallet: false,
  },
  blog: {
    label: 'Write blogs & long-form',
    blurb: 'Articles, newsletters and stories, researched and finished rather than started.',
    skills: ['content-creator', 'storyteller', 'editor', 'research'],
    needsWallet: false,
  },
  merch: {
    label: 'Design & sell merch',
    blurb: 'Makes the artwork, picks the palette, writes the listing and prices it.',
    skills: ['generate-image', 'color-palette-ai', 'pixel-sprite-gen', 'copywriter', 'scaling-models'],
    needsWallet: true,
  },
  research: {
    label: 'Research & investigate',
    blurb: 'Digs through sources across any topic and comes back with what is actually true.',
    skills: ['research', 'research-engine', 'strategic-planning'],
    needsWallet: false,
  },
  build: {
    label: 'Write code',
    blurb: 'Builds and fixes — JS, Python, Solidity, Rust — and plans the work around it.',
    skills: ['code-generation', 'workflow-orchestrator', 'dependency-mapper'],
    needsWallet: false,
  },
  guard: {
    label: 'Check safety',
    blurb: 'Audits a contract, scans for leaks, and says plainly what could go wrong.',
    skills: ['threat-detector', 'leak-scanner', 'compliance-scanner', 'forensics', 'risk-management'],
    needsWallet: false,
  },
  money: {
    label: 'Run the numbers',
    blurb: 'Cashflow, unit economics, growth models and what a thing should cost.',
    skills: ['finance-tools', 'scaling-models', 'strategic-planning'],
    needsWallet: false,
  },
  art: {
    label: 'Make art & game assets',
    blurb: 'Images, sprites, sheets, tilemaps, palettes and fractals.',
    skills: ['generate-image', 'pixel-sprite-gen', 'sprite-sheet-creator', 'tilemap-builder', 'fractal-generator'],
    needsWallet: false,
  },
  esoteric: {
    label: 'Read charts & symbols',
    blurb: 'Natal charts, numerology, gematria, sacred geometry and lunar timing.',
    skills: ['natal-chart', 'numerology', 'gematria', 'astrology', 'sacred-geometry', 'moon-phase'],
    needsWallet: false,
  },
};

/* Resolve JOB_KITS against the live skill catalogue. A kit lists what it wants;
   this returns only what skill-router can really run, so the agent's advertised
   abilities and its actual abilities can never drift apart as skills change. */
function availableSkills() {
  let catalogue = {};
  try { catalogue = require('../skill-router').AGENT_SKILLS || {}; } catch (_) { return {}; }
  const out = {};
  for (const agentKey of Object.keys(catalogue)) {
    const skills = (catalogue[agentKey] && catalogue[agentKey].skills) || {};
    for (const id of Object.keys(skills)) {
      // first owner wins; the same skill id under two agents is the same capability
      if (!out[id]) out[id] = { id, desc: skills[id].desc || id, owner: agentKey };
    }
  }
  return out;
}

/* ── tier gate for forged-agent skills ─────────────────────────────────────
   Direction (2026-11-27): forged agents get some skills free and more on
   paid plans — free must not silently get every skill. The exact
   skill→tier mapping and free/paid counts were left UNDECIDED, so this map
   is intentionally empty: no skill is tier-locked yet, and no cap in this
   file may be presented as settled. The gate below is the enforcement
   mechanism ready for that decision — when a mapping entry is added here
   (skillId → minimum entitlement tier), listKits() marks the skill locked
   for lower tiers and forgeAgent() refuses to grant it (fail-closed, with
   the unlock tier named), instead of silently granting or dropping it. */
const FORGE_SKILL_TIERS = {};

/* Entitlement order mirrors lib/tiers.js (free < build < builder < pro);
   retired `elite` resolves at pro level for existing members. An unknown
   entitled tier ranks as free; an unknown minimum tier locks the skill. */
const TIER_ORDER = ['free', 'build', 'builder', 'pro'];
function tierRank(tier) {
  const t = String(tier || '').toLowerCase();
  if (t === 'elite') return TIER_ORDER.indexOf('pro');
  const i = TIER_ORDER.indexOf(t);
  return i === -1 ? 0 : i;
}
function resolveTier(tier) {
  const t = String(tier || '').toLowerCase();
  return TIER_ORDER.includes(t) || t === 'elite' ? t : 'free';
}

/** Split skills into granted vs tier-locked for an entitled tier. Pure. */
function applySkillTierGate(skills, entitledTier, mapping) {
  const map = mapping || FORGE_SKILL_TIERS;
  const rank = tierRank(entitledTier);
  const granted = [];
  const locked = [];
  for (const s of skills || []) {
    const min = map[s];
    if (!min) { granted.push(s); continue; }
    const minRank = TIER_ORDER.indexOf(String(min).toLowerCase());
    if (minRank !== -1 && rank >= minRank) granted.push(s);
    else locked.push({ skill: s, minTier: String(min) });
  }
  return { granted, locked };
}

/**
 * Resolve the exact skills a forge grants. Pure (catalogue passed in).
 * - No explicit selection (legacy callers): every available kit skill.
 * - Explicit selection: only the picked skills, in kit order, deduped.
 *   A picked skill outside the selected kits, or not runnable today, is an
 *   error — never a silent grant and never a silent drop.
 */
function resolveSelectedSkills(kits, selected, have) {
  const kitSkills = [];
  for (const k of kits || []) {
    for (const s of (JOB_KITS[k] ? JOB_KITS[k].skills : [])) {
      if (kitSkills.indexOf(s) === -1) kitSkills.push(s);
    }
  }
  if (selected === undefined || selected === null) {
    return { ok: true, skills: kitSkills.filter((s) => have[s]), selection: 'kit-default' };
  }
  if (!Array.isArray(selected)) return { ok: false, error: 'skills must be a list' };
  const errs = [];
  for (const s of selected) {
    if (typeof s !== 'string' || !s) errs.push('skills must be skill ids');
    else if (kitSkills.indexOf(s) === -1) errs.push(`skill not in the selected kits: ${s}`);
    else if (!have[s]) errs.push(`skill not available today: ${s}`);
  }
  if (errs.length) return { ok: false, error: 'invalid skills', details: errs };
  const picked = new Set(selected);
  const skills = kitSkills.filter((s) => picked.has(s) && have[s]);
  if (!skills.length) return { ok: false, error: 'pick at least one skill' };
  return { ok: true, skills, selection: 'custom' };
}

/** The kits, each annotated with the skills that are genuinely runnable today. */
function listKits(entitledTier) {
  const have = availableSkills();
  const tier = resolveTier(entitledTier);
  return Object.keys(JOB_KITS).map((id) => {
    const kit = JOB_KITS[id];
    const granted = kit.skills.filter((s) => have[s]);
    return {
      id,
      label: kit.label,
      blurb: kit.blurb,
      needsWallet: kit.needsWallet,
      skills: granted,
      // Deeper per-skill detail so the Forge can offer exact skill picks
      // (and show a lock + unlock tier once a tier mapping is set).
      skillDetails: granted.map((s) => {
        const gate = applySkillTierGate([s], tier);
        return {
          id: s,
          desc: have[s].desc || s,
          minTier: FORGE_SKILL_TIERS[s] || null,
          locked: gate.locked.length > 0,
        };
      }),
      // Honest signal for the UI: a kit whose skills have all gone away should
      // not be offered as though it works.
      available: granted.length > 0,
    };
  });
}

/* ── discovery tags + starting body ─────────────────────────────────────────
   Tags are plain discovery words (max 8). The body is the starting body the
   owner chose in the guided Forge; the operative link turns glow bodies into
   the same glow look the 3D Forge writes. Portrait/later are honest states:
   the agent exists now, and its portrait/body can be finished in the office. */
const BODY_OPTIONS = ['glow-figure', 'glow-orb', 'glow-crystal', 'full-body', 'portrait', 'later'];
const TAG_LIMIT = 8;
const TAG_LENGTH = 24;

function normalizeTag(raw) {
  return String(raw == null ? '' : raw).trim().toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, TAG_LENGTH)
    .replace(/-$/g, '');
}

function normalizeTags(input) {
  let raw = [];
  if (Array.isArray(input)) raw = input;
  else if (typeof input === 'string') raw = input.split(',');
  else if (input != null) raw = [input];
  const tags = [];
  const errors = [];
  for (const item of raw) {
    const t = normalizeTag(item);
    if (!t) {
      if (String(item || '').trim()) errors.push('tags may use letters, numbers and hyphens only');
      continue;
    }
    if (!tags.includes(t)) tags.push(t);
  }
  if (tags.length > TAG_LIMIT) errors.push('tags are limited to 8');
  return { tags: tags.slice(0, TAG_LIMIT), errors, overLimit: tags.length > TAG_LIMIT };
}

function resolveBody(body) {
  const b = String(body || 'glow-figure');
  return BODY_OPTIONS.includes(b) ? b : 'glow-figure';
}

/* ── cost quote + audit trail ──────────────────────────────────────────────
   The quote is computed server-side from the same fixed table the UI shows
   (public/agent-forge-ux-core.js costPanel): forging the record is 0 Sparks,
   drafting is 0, BYOK/local runs are 0 from Shaddai, 1 Spark = $1 fixed.
   The receipt carries this quote so what was shown before charge and what
   was charged can be compared after the fact (Proof Passport seam). */
function quoteForge(spec) {
  const kits = ((spec && spec.kits) || []).filter((k) => JOB_KITS[k]);
  const needsWallet = kits.some((k) => JOB_KITS[k].needsWallet);
  return {
    forgeSparks: 0,
    draftSparks: 0,
    byokSparks: 0,
    localSparks: 0,
    sparkValueUsd: 1,
    needsWallet,
    lines: [
      'Forging this agent record: 0 Sparks.',
      'Your own key or a free local model: 0 Sparks from Shaddai.',
      'Platform-brain work is quoted before charge. 1 Spark = $1 fixed.',
      needsWallet
        ? 'This agent can handle money, so its spend wallet opens empty. Caps are limits, not charges.'
        : 'No spend wallet is needed for these skills.',
    ],
  };
}

/* Append one audit line per forge outcome. Records skills/body/cost so a
   later proof can show exactly what was granted and what it cost. Never
   logs persona text, keys, or wallet balances. Best-effort: an audit write
   failure is reported on the receipt, never hidden and never fatal. */
function appendForgeEvent(event) {
  try {
    const dir = dataDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(forgeEventsFile(), JSON.stringify(event) + '\n', 'utf8');
    return true;
  } catch (_) { return false; }
}

function forgeReceipt(record, quote, extra) {
  return {
    agentId: record.id,
    name: record.name,
    skills: record.skills.slice(),
    body: record.body,
    quote,
    chargedSparks: quote.forgeSparks,
    createdAt: record.createdAt,
    idempotencyKey: record.idempotencyKey || null,
    deduped: !!(extra && extra.deduped),
    auditLogged: !!(extra && extra.auditLogged),
  };
}

/* ── persona ─────────────────────────────────────────────────────────────── */

const TRAITS = {
  blunt: 'Say the thing directly. No preamble, no hedging, no apologising for the answer.',
  warm: 'Be encouraging and human. Assume the person is trying their best.',
  precise: 'Be exact. Prefer a number to an adjective, and name your sources.',
  playful: 'Keep it light. A little wit, never at the cost of being useful.',
  formal: 'Keep a professional register. Complete sentences, no slang.',
  skeptical: 'Question the premise before answering it. Say what would have to be true.',
};

/* The persona file. Written as real markdown because that is what the seven
   council members use (backend/data/agents/*.md) — a forged agent should be
   the same kind of thing as a built-in one, editable by hand afterwards, not a
   JSON string nobody can find. */
function personaMarkdown(spec) {
  const traitLines = (spec.traits || [])
    .filter((t) => TRAITS[t])
    .map((t) => `- **${t}** — ${TRAITS[t]}`);

  return [
    `# ${spec.name}`,
    '',
    `> ${spec.role}`,
    '',
    '## Who this is',
    '',
    spec.description || `${spec.name} is a forged SHADDAI agent.`,
    '',
    '## How it speaks',
    '',
    traitLines.length ? traitLines.join('\n') : '- No particular character. Answer plainly and get out of the way.',
    '',
    '## What it does',
    '',
    (spec.kits || []).map((k) => `- ${(JOB_KITS[k] && JOB_KITS[k].label) || k}`).join('\n') || '- General work.',
    '',
    (spec.skills && spec.skills.length)
      ? `Skills granted: ${spec.skills.join(', ')}.`
      : 'Skills granted: the full skill set of the kits above.',
    '',
    `Starting body: ${resolveBody(spec.body)}.`,
    '',
    (spec.tags && spec.tags.length) ? `Tags: ${spec.tags.join(', ')}.` : 'Tags: none yet.',
    '',
    '## Rules',
    '',
    '- Never claim to have done something that was not done.',
    '- If a task needs money, say what it will cost before spending it.',
    '- If the answer is not known, say so rather than filling the gap.',
    '',
    `<!-- forged ${new Date().toISOString()} · owner ${spec.owner} -->`,
    '',
  ].join('\n');
}

/* The runtime system prompt. agent-registry.systemPromptFor() uses this
   verbatim for a custom agent, so what someone writes here is literally what
   answers them. Modes:
     authored  persona composed from the traits they picked
     none      no character at all — some people want a tool, not a personality
     custom    their own markdown, used exactly as written */
function systemPromptFor(spec) {
  if (spec.personaMode === 'custom' && spec.persona) return String(spec.persona).slice(0, 8000);

  const jobs = (spec.kits || [])
    .map((k) => (JOB_KITS[k] && JOB_KITS[k].label.toLowerCase()) || k)
    .join(', ');

  if (spec.personaMode === 'none') {
    return [
      `You are ${spec.name}. You have no persona and no character voice.`,
      jobs ? `You handle: ${jobs}.` : '',
      'Answer plainly and completely. Do not roleplay, do not perform, do not sign off.',
      'Never claim to have done something you did not do.',
    ].filter(Boolean).join(' ');
  }

  const traits = (spec.traits || []).filter((t) => TRAITS[t]).map((t) => TRAITS[t]);
  return [
    `You are ${spec.name}, ${spec.role}.`,
    spec.description ? spec.description : '',
    jobs ? `Your work: ${jobs}.` : '',
    traits.length ? `How you speak: ${traits.join(' ')}` : '',
    'Never claim to have done something you did not do. If a task needs money, say what it costs before spending it. If you do not know, say so.',
  ].filter(Boolean).join('\n');
}

/* ── validation ──────────────────────────────────────────────────────────── */

function validate(spec) {
  const errs = [];
  const name = String((spec && spec.name) || '').trim();

  if (!name) errs.push('name is required');
  else if (name.length > 32) errs.push('name must be 32 characters or fewer');
  // The name becomes a wallet key and part of a filename. Restricting it here
  // is what keeps it from becoming a path traversal or a colliding wallet.
  else if (!/^[A-Za-z0-9][A-Za-z0-9 _-]*$/.test(name)) {
    errs.push('name may use letters, numbers, spaces, hyphens and underscores only');
  }

  if (spec && spec.color && !/^#[0-9a-fA-F]{6}$/.test(String(spec.color))) {
    errs.push('color must be a hex value like #00ff9c');
  }

  const modes = ['authored', 'none', 'custom'];
  if (spec && spec.personaMode && modes.indexOf(spec.personaMode) === -1) {
    errs.push(`personaMode must be one of: ${modes.join(', ')}`);
  }
  if (spec && spec.personaMode === 'custom' && !String((spec.persona) || '').trim()) {
    errs.push('personaMode "custom" needs a persona');
  }
  // Persona text is used verbatim as the system prompt (capped at 8000 in
  // systemPromptFor). Reject overlong or non-string personas plainly instead
  // of silently truncating what the person wrote.
  if (spec && spec.persona !== undefined && spec.persona !== null) {
    if (typeof spec.persona !== 'string') errs.push('persona must be text');
    else if (spec.persona.length > 8000) errs.push('persona must be 8000 characters or fewer');
  }

  // The one-sentence draft input, when a caller sends it, obeys the same
  // 280-character limit the wizard counter shows.
  if (spec && spec.sentence !== undefined && spec.sentence !== null) {
    if (typeof spec.sentence !== 'string') errs.push('sentence must be text');
    else if (spec.sentence.trim().length > 280) errs.push('sentence must be 280 characters or fewer');
  }

  if (spec && spec.emoji !== undefined && spec.emoji !== null && typeof spec.emoji !== 'string') {
    errs.push('emoji must be text');
  }

  // Traits shape the persona; an unknown trait id is a caller bug, not a
  // trait to silently drop.
  if (spec && spec.traits !== undefined && spec.traits !== null) {
    if (!Array.isArray(spec.traits)) errs.push('traits must be a list');
    else for (const t of spec.traits) {
      if (typeof t !== 'string' || !TRAITS[t]) errs.push(`unknown trait: ${t}`);
    }
  }

  // Spend caps are limits the owner sets. A non-number or negative cap must
  // be refused in plain words, never silently replaced with a default.
  if (spec && spec.wallet !== undefined && spec.wallet !== null) {
    if (typeof spec.wallet !== 'object' || Array.isArray(spec.wallet)) {
      errs.push('wallet must be an object with spend caps');
    } else {
      for (const key of ['budget_daily', 'budget_per_tx', 'requires_approval_above']) {
        const v = spec.wallet[key];
        if (v !== undefined && v !== null && (!Number.isFinite(Number(v)) || Number(v) < 0)) {
          errs.push(`${key} must be a number of 0 or more`);
        }
      }
    }
  }

  // Idempotency key: a double-submit with the same key returns the agent
  // already forged instead of creating a second one.
  if (spec && spec.idempotencyKey !== undefined && spec.idempotencyKey !== null) {
    const k = String(spec.idempotencyKey);
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(k)) {
      errs.push('idempotencyKey must be 8 to 128 letters, numbers, hyphens or underscores');
    }
  }

  // Purpose is required: a forged agent with no stated job is the empty
  // shell the Forge exists to avoid. The UI asks for a job title; the
  // server enforces the same rule so API callers cannot skip it.
  const role = String((spec && spec.role) || '').trim();
  if (!role) errs.push('purpose (job title) is required');
  else if (role.length > 64) errs.push('purpose (job title) must be 64 characters or fewer');

  const description = String((spec && spec.description) || '').trim();
  if (description.length > 280) errs.push('description must be 280 characters or fewer');

  if (spec && spec.body && !BODY_OPTIONS.includes(String(spec.body))) {
    errs.push(`body must be one of: ${BODY_OPTIONS.join(', ')}`);
  }

  if (spec && spec.tags !== undefined && spec.tags !== null) {
    const tagCheck = normalizeTags(spec.tags);
    for (const e of tagCheck.errors) errs.push(e);
  }

  const kits = (spec && spec.kits) || [];
  if (!Array.isArray(kits)) errs.push('kits must be a list');
  else for (const k of kits) if (!JOB_KITS[k]) errs.push(`unknown kit: ${k}`);

  // An explicit skill selection must stay inside the selected kits.
  // Availability against the live catalogue is checked in forgeAgent via
  // resolveSelectedSkills; kit membership is static and checked here.
  if (spec && spec.skills !== undefined && spec.skills !== null) {
    if (!Array.isArray(spec.skills)) errs.push('skills must be a list');
    else {
      const inKits = new Set();
      for (const k of Array.isArray(kits) ? kits : []) {
        if (JOB_KITS[k]) JOB_KITS[k].skills.forEach((s) => inKits.add(s));
      }
      for (const s of spec.skills) {
        if (typeof s !== 'string' || !s) errs.push('skills must be skill ids');
        else if (!inKits.has(s)) errs.push(`skill not in the selected kits: ${s}`);
      }
      if (Array.isArray(spec.skills) && spec.skills.length === 0) errs.push('pick at least one skill');
    }
  }

  return errs;
}

/* ── the forge ───────────────────────────────────────────────────────────── */

/**
 * Create an agent end to end.
 *
 * @param {object} spec
 *   name         required, becomes the wallet key and persona filename
 *   role         a one-line job title
 *   description  a sentence about it, used in the persona file
 *   emoji, color identity
 *   personaMode  'authored' | 'none' | 'custom'
 *   traits       trait ids, when personaMode is 'authored'
 *   persona      markdown, when personaMode is 'custom'
 *   kits         job kit ids — what it is allowed to do
 *   skills       optional exact skill picks inside the selected kits;
 *                omitted = legacy full-kit grant
 *   entitledTier owner's plan tier, resolved server-side by the routes
 *                (never trusted from the client); unknown = free
 *   owner        who it belongs to
 *   wallet       { budget_daily, budget_per_tx, requires_approval_above } — optional
 *
 * @returns {{ok:true, agent:object}|{ok:false, error:string, details?:string[]}}
 */
function forgeAgent(spec) {
  spec = spec || {};
  const errs = validate(spec);
  if (errs.length) return { ok: false, code: 'validation', error: 'Check these fields and try again.', details: errs };

  const name = String(spec.name).trim();
  const owner = String(spec.owner || 'anon');
  const idempotencyKey = spec.idempotencyKey ? String(spec.idempotencyKey) : null;
  const walletKey = name.toUpperCase();

  // Idempotency + name uniqueness, checked before any write: a retried or
  // double-submitted forge returns the agent already created, and a second
  // agent with the same name for the same owner is refused plainly (the
  // name is the wallet key and PayBox codename — two agents sharing it
  // would share money surfaces).
  const existingList = readJSON(customAgentsFile(), []);
  const existingArr = Array.isArray(existingList) ? existingList : [];
  if (idempotencyKey) {
    const prior = existingArr.find((a) => a && String(a.owner || 'anon') === owner && a.idempotencyKey === idempotencyKey);
    if (prior) {
      const auditLogged = appendForgeEvent({
        at: new Date().toISOString(), type: 'forge.deduped', owner, agentId: prior.id,
        name: prior.name, kits: prior.kits || [], skills: prior.skills || [], body: prior.body || null,
        chargedSparks: 0, idempotencyKey,
      });
      return { ok: true, deduped: true, agent: prior, receipt: forgeReceipt(prior, quoteForge(prior), { deduped: true, auditLogged }) };
    }
  }
  const nameTaken = existingArr.some((a) => a && String(a.owner || 'anon') === owner
    && String(a.name || '').trim().toUpperCase() === walletKey);
  if (nameTaken) {
    appendForgeEvent({ at: new Date().toISOString(), type: 'forge.rejected', owner, name, code: 'name_taken', chargedSparks: 0 });
    return {
      ok: false, code: 'name_taken',
      error: `You already have an agent named "${name}". Pick a different name, or delete the old one first.`,
      details: [`name "${name}" is already used by one of your agents`],
    };
  }

  const id = `agent_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const kits = (spec.kits || []).filter((k) => JOB_KITS[k]);
  const have = availableSkills();
  // Only skills that can really be executed. See the header note: an agent's
  // advertised abilities must equal its actual ones. An explicit selection
  // narrows the grant to exactly the picked skills; the tier gate then
  // refuses any picked skill above the owner's entitled tier.
  const picked = resolveSelectedSkills(kits, spec.skills, have);
  if (!picked.ok) return { ok: false, code: 'invalid_skills', error: picked.error, details: picked.details };
  const entitledTier = resolveTier(spec.entitledTier);
  const gate = applySkillTierGate(picked.skills, entitledTier);
  if (gate.locked.length) {
    return {
      ok: false, code: 'tier_locked',
      error: 'some picked skills need a higher plan',
      details: gate.locked.map((l) => `${l.skill} needs the ${l.minTier} plan`),
    };
  }
  const skills = gate.granted;
  const needsWallet = kits.some((k) => JOB_KITS[k].needsWallet);
  const quote = quoteForge({ kits });

  // Wallet collision pre-check (before writes): a spend wallet under this
  // name already exists, so merging would let one agent spend another's
  // balance. Refuse with the same plain name_taken outcome.
  if (needsWallet) {
    const walletsNow = readJSON(walletsFile(), {});
    if (walletsNow[walletKey]) {
      appendForgeEvent({ at: new Date().toISOString(), type: 'forge.rejected', owner, name, code: 'name_taken', chargedSparks: 0 });
      return {
        ok: false, code: 'name_taken',
        error: `A spend wallet already exists for "${walletKey}". Pick a different name.`,
        details: [`a wallet already exists for "${walletKey}"`],
      };
    }
  }

  const record = {
    id,
    name,
    emoji: String(spec.emoji || '🤖').slice(0, 8),
    role: String(spec.role || 'Custom Agent').slice(0, 64),
    color: /^#[0-9a-fA-F]{6}$/.test(String(spec.color || '')) ? spec.color : '#00e5ff',
    description: String(spec.description || '').trim().slice(0, 280),
    tags: normalizeTags(spec.tags || []).tags,
    body: resolveBody(spec.body),
    // agent-registry reads exactly this field to answer as the agent
    systemPrompt: systemPromptFor({ ...spec, name, kits }),
    personaMode: spec.personaMode || 'authored',
    traits: (spec.traits || []).filter((t) => TRAITS[t]),
    kits,
    skills,
    // How the skill grant was chosen ('custom' = exact picks, 'kit-default'
    // = legacy full-kit grant) and the tier the grant was resolved against.
    skillSelection: picked.selection,
    entitledTier,
    owner,
    avatarUrl: spec.avatarUrl || null,
    walletKey: needsWallet ? walletKey : null,
    // PayBox binding: the PayBox agent-wallet list keys forged agents by
    // uppercase codename (see lib/paybox-agent-wallets.js), so every forged
    // agent carries its codename explicitly instead of relying on the
    // spend-wallet key existing. The spend wallet (walletKey, SOL caps in
    // agent_wallets.json) stays separate and only opens for wallet kits.
    payboxCodename: walletKey,
    idempotencyKey,
    personaFile: null,
    createdAt: new Date().toISOString(),
  };

  // Track what we wrote so a later failure can be undone. An agent that exists
  // in two of four stores is the exact failure this module exists to prevent.
  const undo = [];

  try {
    // 1 ── persona markdown on disk
    if (!fs.existsSync(personaDir())) fs.mkdirSync(personaDir(), { recursive: true });
    const personaPath = path.join(personaDir(), `${id}.md`);
    const md = spec.personaMode === 'custom' && spec.persona
      ? String(spec.persona)
      : personaMarkdown({ ...spec, name, owner, kits, skills, tags: record.tags, body: record.body, description: record.description });
    fs.writeFileSync(personaPath, md, 'utf8');
    undo.push(() => { try { fs.unlinkSync(personaPath); } catch (_) {} });
    record.personaFile = path.relative(path.join(__dirname, '..'), personaPath).replace(/\\/g, '/');

    // 2 ── wallet, only when a kit actually needs to spend. The collision
    // check ran before any write; this re-check covers a wallet created
    // between the pre-check and here.
    if (needsWallet) {
      const wallets = readJSON(walletsFile(), {});
      if (wallets[walletKey]) {
        const e = new Error(`a wallet already exists for "${walletKey}" — choose a different name`);
        e.code = 'name_taken';
        throw e;
      }
      const w = spec.wallet || {};
      const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
      wallets[walletKey] = {
        agent: walletKey,
        balance: 0,                                   // funded separately, never by the forge
        budget_daily: num(w.budget_daily, 0.05),
        budget_per_tx: num(w.budget_per_tx, 0.01),
        spent_today: 0,
        day_started: new Date().toISOString().slice(0, 10),
        requires_approval_above: num(w.requires_approval_above, 0.005),
        owner,
        forged: true,
        tx_log: [],
      };
      writeJSON(walletsFile(), wallets);
      undo.push(() => {
        try {
          const cur = readJSON(walletsFile(), {});
          delete cur[walletKey];
          writeJSON(walletsFile(), cur);
        } catch (_) {}
      });
    }

    // 3 ── the registry entry LAST, because this is the one that makes the
    //      agent answerable. Nothing should be able to hire an agent whose
    //      persona or wallet failed to write.
    const list = readJSON(customAgentsFile(), []);
    const arr = Array.isArray(list) ? list : [];
    arr.push(record);
    writeJSON(customAgentsFile(), arr);

    const auditLogged = appendForgeEvent({
      at: new Date().toISOString(), type: 'forge.created', owner, agentId: record.id,
      name: record.name, kits: record.kits, skills: record.skills, body: record.body,
      chargedSparks: quote.forgeSparks, sparkValueUsd: quote.sparkValueUsd,
      skillSelection: record.skillSelection, entitledTier: record.entitledTier, idempotencyKey,
    });
    return { ok: true, agent: record, receipt: forgeReceipt(record, quote, { auditLogged }) };
  } catch (e) {
    for (let i = undo.length - 1; i >= 0; i--) undo[i]();
    const code = (e && e.code) || 'internal';
    appendForgeEvent({ at: new Date().toISOString(), type: 'forge.rejected', owner, name, code, chargedSparks: 0 });
    return {
      ok: false, code,
      error: code === 'internal'
        ? 'The forge hit a problem saving your agent. Nothing was created — try again.'
        : String((e && e.message) || e),
    };
  }
}

/** Every agent an owner has forged. */
function listByOwner(owner) {
  const list = readJSON(customAgentsFile(), []);
  if (!Array.isArray(list)) return [];
  const want = String(owner || 'anon');
  return list.filter((a) => a && String(a.owner || 'anon') === want);
}

/** Remove an agent and everything the forge created for it. */
function removeAgent(id, owner) {
  const list = readJSON(customAgentsFile(), []);
  const arr = Array.isArray(list) ? list : [];
  const found = arr.find((a) => a && a.id === id);
  // 404 rather than 403 for someone else's agent: confirming that an id exists
  // is itself a leak.
  if (!found || String(found.owner || 'anon') !== String(owner || 'anon')) return { ok: false, error: 'not found' };

  writeJSON(customAgentsFile(), arr.filter((a) => a.id !== id));

  if (found.personaFile) {
    try { fs.unlinkSync(path.join(__dirname, '..', found.personaFile)); } catch (_) {}
  }
  if (found.walletKey) {
    const wallets = readJSON(walletsFile(), {});
    const w = wallets[found.walletKey];
    // Keep a wallet that still holds money. Deleting it would destroy the only
    // record of a balance; the owner can empty it and delete it deliberately.
    if (w && !Number(w.balance)) {
      delete wallets[found.walletKey];
      writeJSON(walletsFile(), wallets);
    }
  }
  return { ok: true };
}

module.exports = {
  JOB_KITS, TRAITS, FORGE_SKILL_TIERS, TIER_ORDER, BODY_OPTIONS,
  listKits, availableSkills,
  validate, forgeAgent, listByOwner, removeAgent,
  personaMarkdown, systemPromptFor,
  resolveTier, tierRank, applySkillTierGate, resolveSelectedSkills,
  normalizeTags, resolveBody, quoteForge,
};
