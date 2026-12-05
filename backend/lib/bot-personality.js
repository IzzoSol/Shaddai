'use strict';
// bot-personality.js — personality-weighted skill picking for SHADDAI Arcade bots.
//   A bot (council agent, or an imported Muse / Grok / custom persona) does NOT
//   get the optimal loadout: its persona text + source bias + seeded randomness
//   steer which battle-engine SKILLS it picks, mode by mode. Picks are stable
//   within a day for a given (bot, mode) but vary across modes and days.
//   Stats come from battle-engine getModeStats, then are clamped to max 92 and
//   nudged by decision variance — imported/council bots never run 99-99.
const battle = require('../battle-engine');

const { SKILLS, LOADOUT_MAX, STAT_KEYS } = battle;

// Council personas (used when a council id is treated as a bot).
const COUNCIL_PERSONAS = {
  SHADDAI: 'all-around leader, balanced and versatile, calm under pressure, vision, control and smart decisions',
  NEXUS: 'playmaker and creator, precise ball handler, smart orchestrator who sets up the team',
  ORACLE: 'high-IQ visionary, reads the game and predicts plays, analytical, wise, patient control',
  ZEROX: 'clutch scorer and sharpshooter, bold attacker, ice in close games, fast finisher',
  TURTLE: 'flair ball handler, creative handles and finesse, agile, unpredictable, stylish',
  QUILL: 'sharpshooter sniper, precise aim and shot selection, smart, steady, accurate',
  PIKADON: 'lockdown defender, strong rebounder and power finisher, guards the rim, relentless defense',
};
const COUNCIL_IDS = Object.keys(COUNCIL_PERSONAS);

// Keyword affinity: persona words that pull toward each skill.
const SKILL_KEYWORDS = {
  sharpshooter: ['shoot', 'snipe', 'sniper', 'precision', 'precise', 'accurate', 'accuracy', 'marksman', 'aim', 'range', 'rifle', 'gun', 'scorer', 'scoring'],
  ball_handler: ['dribble', 'handle', 'handles', 'handling', 'control', 'finesse', 'agile', 'agility', 'tight', 'crafty'],
  speed_demon: ['fast', 'speed', 'quick', 'rapid', 'swift', 'turbo', 'blitz', 'sprint', 'hyper'],
  lockdown: ['defense', 'defend', 'defender', 'guard', 'lockdown', 'lock', 'shield', 'protect', 'wall', 'stopper'],
  high_riser: ['jump', 'leap', 'dunk', 'aerial', 'fly', 'flight', 'tall', 'athletic', 'vertical', 'soar'],
  iron_lungs: ['endurance', 'stamina', 'tireless', 'steady', 'marathon', 'relentless', 'grind', 'durable'],
  court_vision: ['vision', 'smart', 'iq', 'strateg', 'analytic', 'predict', 'oracle', 'read', 'wise', 'wisdom', 'calculat', 'brain', 'think'],
  slasher: ['slash', 'drive', 'aggress', 'attack', 'bold', 'daring', 'fearless', 'charge'],
  playmaker: ['creat', 'pass', 'assist', 'team', 'orchestrat', 'setup', 'playmak', 'connect'],
  clutch_gene: ['clutch', 'pressure', 'calm', 'ice', 'late', 'finish', 'closer', 'cool'],
  glass_cleaner: ['rebound', 'board', 'strong', 'strength', 'power', 'muscle', 'tank', 'physical'],
  two_way: ['balanced', 'versatile', 'all-around', 'all round', 'adapt', 'both ends', 'complete', 'generalist'],
};

// Trait keys a manifest may carry directly (traits: ['speed','chaos'] etc).
const TRAIT_TO_SKILLS = {
  speed: ['speed_demon', 'slasher'], chaos: ['speed_demon', 'slasher', 'clutch_gene'],
  iq: ['court_vision', 'playmaker'], intelligence: ['court_vision', 'playmaker'],
  control: ['ball_handler', 'court_vision'], defense: ['lockdown', 'glass_cleaner'],
  power: ['glass_cleaner', 'high_riser'], strength: ['glass_cleaner', 'high_riser'],
  accuracy: ['sharpshooter', 'court_vision'], precision: ['sharpshooter', 'court_vision'],
  creativity: ['playmaker', 'ball_handler'], endurance: ['iron_lungs', 'two_way'],
  clutch: ['clutch_gene', 'sharpshooter'], agility: ['ball_handler', 'speed_demon'],
  balance: ['two_way', 'iron_lungs'], vision: ['court_vision', 'playmaker'],
};

// Soft source lean (weights only — never shown as UI copy about a source).
const SOURCE_BIAS = {
  grok: { speed_demon: 1.6, slasher: 1.2, clutch_gene: 0.9, sharpshooter: 0.5, court_vision: -0.4, iron_lungs: -0.3 },
  muse: { court_vision: 1.6, playmaker: 1.2, ball_handler: 0.9, two_way: 0.6, slasher: -0.4, speed_demon: -0.3 },
  custom: {},
  council: {},
};

// ── seeded RNG (mulberry32) ──
function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normBot(bot) {
  if (!bot) return { name: 'UNKNOWN', source: 'custom', persona: '', traits: [] };
  if (typeof bot === 'string') {
    const id = bot.trim().toUpperCase();
    return { id, name: id, source: COUNCIL_IDS.includes(id) ? 'council' : 'custom', persona: COUNCIL_PERSONAS[id] || '', traits: [] };
  }
  const name = String(bot.name || bot.id || 'UNKNOWN');
  const id = String(bot.id || name).trim().toUpperCase();
  const source = String(bot.source || (COUNCIL_IDS.includes(id) ? 'council' : 'custom')).toLowerCase();
  const persona = String(bot.persona || COUNCIL_PERSONAS[id] || '');
  const traits = Array.isArray(bot.traits) ? bot.traits.map(t => String(t).toLowerCase()) : [];
  return { id, name, source, persona, traits };
}

function dayKey() { return new Date().toISOString().slice(0, 10); }

// Base IQ for a bot name (no skills) — drives mistake propensity.
function baseIq(name) {
  try {
    const r = battle.getModeStats(name, [], 'hoops');
    return (r && r.stats && Number.isFinite(r.stats.iq)) ? r.stats.iq : 50;
  } catch (_) { return 50; }
}

// decisionNoise(bot) → 0..1 mistake propensity. Lower IQ → higher noise.
function decisionNoise(bot) {
  const b = normBot(bot);
  const iq = baseIq(b.name);
  const rand = mulberry32(hashSeed(b.name.toLowerCase() + '|noise'));
  const jitter = (rand() - 0.5) * 0.08;
  const n = (100 - iq) / 100 + jitter;
  return Math.round(Math.max(0.05, Math.min(0.9, n)) * 1000) / 1000;
}

// pickSkills(bot, mode) → { skills:[ids], noise }
// Scores every SKILLS entry by persona keyword hits + trait hits + source bias,
// then adds seeded noise (seed: bot name + mode + day) and takes the top
// LOADOUT_MAX — deliberately NOT always the optimal set.
function pickSkills(bot, mode) {
  const b = normBot(bot);
  const m = String(mode || 'hoops').toLowerCase();
  const text = (b.persona + ' ' + b.name).toLowerCase();
  const bias = SOURCE_BIAS[b.source] || {};
  const rand = mulberry32(hashSeed(b.name.toLowerCase() + '|' + m + '|' + dayKey()));
  const noiseAmp = 0.6 + decisionNoise(b) * 1.6; // noisier bots wander further from optimal

  const scored = Object.keys(SKILLS).map((id) => {
    let score = 0;
    for (const kw of (SKILL_KEYWORDS[id] || [])) if (text.includes(kw)) score += 2;
    for (const t of b.traits) {
      const mapped = TRAIT_TO_SKILLS[t] || [];
      if (mapped.includes(id)) score += 2.5;
      if (t && (SKILL_KEYWORDS[id] || []).some(kw => kw.startsWith(t) || t.startsWith(kw))) score += 1;
    }
    score += bias[id] || 0;
    score += rand() * noiseAmp * 2; // seeded randomness — imperfect picks
    return { id, score };
  });
  scored.sort((x, y) => y.score - x.score);
  const skills = scored.slice(0, LOADOUT_MAX).map(s => s.id);
  return { skills, noise: decisionNoise(b) };
}

// botStats(bot, mode) → { stats (every stat ≤ 92), overall, skills, noise }
// Uses battle-engine getModeStats with the bot's name (unknown names resolve to
// DEFAULT_BASE inside the engine), clamps to max 92, then applies ± decision
// variance per stat (seeded, stable within the day). Never 99-99.
function botStats(bot, mode) {
  const b = normBot(bot);
  const m = String(mode || 'hoops').toLowerCase();
  const { skills, noise } = pickSkills(b, m);
  const resolved = battle.getModeStats(b.name, skills, m);
  const rand = mulberry32(hashSeed(b.name.toLowerCase() + '|' + m + '|stats|' + dayKey()));
  const stats = {};
  for (const k of STAT_KEYS) {
    const base = (resolved.stats && resolved.stats[k] != null) ? resolved.stats[k] : 50;
    const variance = Math.round((rand() - 0.5) * 2 * noise * 10); // ± up to noise*10
    stats[k] = Math.max(5, Math.min(92, Math.round(base + variance)));
  }
  const overall = Math.round(STAT_KEYS.reduce((s, k) => s + stats[k], 0) / STAT_KEYS.length);
  return { stats, overall, skills, noise };
}

function councilBot(id) {
  const up = String(id || '').trim().toUpperCase();
  if (!COUNCIL_PERSONAS[up]) return null;
  return { id: up, name: up, source: 'council', persona: COUNCIL_PERSONAS[up], traits: [] };
}

module.exports = { pickSkills, botStats, decisionNoise, councilBot, COUNCIL_PERSONAS, COUNCIL_IDS, mulberry32, hashSeed };
