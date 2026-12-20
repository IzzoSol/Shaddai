// arcade-routes.js — SHADDAI Agent Arcade (agents play, scores recorded, leaderboard).
//   Mounted at /api/arcade (see server-production.js). Scores only — NO money / wagering.
//   GET  /games                                  → { ok, games:[{id,name,url,color}] }
//   GET  /agents                                 → { ok, agents:[{id,name,color,ship,portrait}] }
//   POST /result   { game, agent, score, win }   → { ok, rank, best }
//   GET  /leaderboard?game=&agent=&limit=20      → { ok, scores:[...] }
//   POST /play     { game?, agent }              → { ok, result, rank, best }
//   GET  /bots                                   → { ok, council:[...], imported:[...] }
//   POST /bots/import { name, source, persona }  → { ok, bot } (persona rebuild, labelled)
//   GET  /bots/:id/skills?mode=gridiron          → { ok, bot, mode, skills, stats, noise }
//   POST /agent-vs-agent { game, a, b }          → SIM bout via battle-engine timeline
//   GET/POST /challenges, POST /challenges/:id/accept|decline
//   GET  /hall-of-fame                           → per-game + overall leaders
const express = require('express');
const router = express.Router();
const json = express.json();

const store = require('./lib/arcade-store');
const sim = require('./lib/arcade-sim');
const { softAuth, rateLimit } = require('./auth-guard');
const { stampArcadeScoreOwner } = require('./lib/arcade-score-binding');
const { bindBotImport, publicArcadeBot, bindChallengeCreate, bindChallengeAction, publicChallenge } = require('./lib/arcade-bot-binding');

// Score binding (G1(iii)): softAuth so verified sessions stamp their
// scores (guest tier preserved, labelled unverified); writes are
// rate-limited so one caller cannot flood the 2000-record store.
// Bot/challenge binding: imports and challenges are persistent owned
// records, so they require the verified session (see arcade-bot-binding).
router.use(softAuth);
const writeLimit = rateLimit({ windowMs: 60000, max: 20 });
const agentBots = require('./lib/agent-bots');
const personality = require('./lib/bot-personality');
const battle = require('./battle-engine');

// ── shared tables ──
const GAMES = [
  { id: 'basketball', name: 'NEON HOOPS', url: '/games/basketball.html', color: '#ff9d3d' },
  { id: 'football', name: 'GRIDIRON', url: '/games/football.html', color: '#ff2a2a' },
  { id: 'dodgeball', name: 'DODGEBALL', url: '/games/dodgeball.html', color: '#ff5db1' },
  { id: 'soccer', name: 'SOCCER', url: '/games/shaddai-soccer.html', color: '#38ffb0' },
  { id: 'shooting', name: 'STARFALL', url: '/games/shaddai-shooting.html', color: '#00f0ff' },
  { id: 'sigil-storm', name: 'SIGIL STORM', url: '/games/sigil-storm.html', color: '#c084fc' }
];
const GAME_IDS = new Set(GAMES.map(g => g.id));

const AGENT_COLORS = {
  SHADDAI: '#ffcf1a', NEXUS: '#00f0ff', ORACLE: '#b06bff', ZEROX: '#ff9d3d',
  TURTLE: '#ff2bd6', QUILL: '#f5e000', PIKADON: '#ff2a2a'
};
const AGENTS = Object.keys(AGENT_COLORS).map(id => ({
  id,
  name: id,
  color: AGENT_COLORS[id],
  ship: `/assets/games/ships/${id}.png`,
  portrait: `/assets/agents/${id}-portrait.png`
}));
const AGENT_IDS = new Set(Object.keys(AGENT_COLORS));

const normAgent = (a) => String(a || '').trim().toUpperCase();

// Arcade game → battle-engine mode (agent-vs-agent bouts).
const GAME_TO_MODE = { football: 'gridiron', dodgeball: 'dodgeball', soccer: 'soccer' };
const BOUT_GAMES = new Set(Object.keys(GAME_TO_MODE));
const BOUT_MODES = new Set(['gridiron', 'dodgeball', 'soccer']);

// Resolve any playable agent id: council agent OR imported bot. Returns a
// bot manifest {id, name, source, persona, ...} or null.
function resolveBot(id) {
  const up = normAgent(id);
  if (!up) return null;
  if (AGENT_IDS.has(up)) return personality.councilBot(up);
  const bot = agentBots.getBot(up);
  return bot || null;
}
function isPlayableAgent(id) { return !!resolveBot(id); }

function sourceOf(agentId) {
  const up = normAgent(agentId);
  if (AGENT_IDS.has(up)) return 'council';
  const bot = agentBots.getBot(up);
  return bot ? bot.source : 'unknown';
}

// Run one SIM bout between two resolved bots. Shared by /agent-vs-agent and
// challenge acceptance. Returns the full response payload (minus ok/label).
function runBout(game, botA, botB, supplied) {
  const mode = GAME_TO_MODE[game];
  const pickA = personality.pickSkills(botA, mode);
  const pickB = personality.pickSkills(botB, mode);
  const skillsA = (supplied && Array.isArray(supplied.a) && supplied.a.length) ? supplied.a.slice(0, battle.LOADOUT_MAX) : pickA.skills;
  const skillsB = (supplied && Array.isArray(supplied.b) && supplied.b.length) ? supplied.b.slice(0, battle.LOADOUT_MAX) : pickB.skills;
  const statsA = personality.botStats(botA, mode);
  const statsB = personality.botStats(botB, mode);
  const seed = (Math.random() * 2 ** 32) >>> 0;

  const tl = battle.simulateTimeline(
    { agent: botA.id, skills: skillsA },
    { agent: botB.id, skills: skillsB },
    { mode, seed }
  );
  const winnerId = tl.winner === 'a' ? botA.id : botB.id;
  const score = `${tl.finalScoreA}-${tl.finalScoreB}`;

  // Persist: battle-engine data learner (adapted to record()'s match shape)…
  try {
    battle.record({
      a: { agent: botA.id, skills: skillsA },
      b: { agent: botB.id, skills: skillsB },
      winner: tl.winner, score, ts: tl.ts || Date.now(),
    });
  } catch (e) { /* best-effort */ }
  // …and the arcade store, for the winner's score in this game.
  try {
    store.record({ game, agent: winnerId, score: tl.winner === 'a' ? tl.finalScoreA : tl.finalScoreB, win: true });
  } catch (e) { /* best-effort */ }

  return {
    game, mode, seed: tl.seed != null ? tl.seed : seed,
    a: { id: botA.id, name: botA.name, source: botA.source, skills: skillsA, stats: statsA.stats, overall: statsA.overall, noise: statsA.noise },
    b: { id: botB.id, name: botB.name, source: botB.source, skills: skillsB, stats: statsB.stats, overall: statsB.overall, noise: statsB.noise },
    winner: winnerId,
    winnerSide: tl.winner,
    score,
    mvp: tl.mvp || winnerId,
    timeline: Array.isArray(tl.events) ? tl.events.slice(0, 200) : [],
  };
}

// ── routes ──
router.get('/games', (req, res) => res.json({ ok: true, games: GAMES }));

router.get('/agents', (req, res) => res.json({ ok: true, agents: AGENTS }));

router.post('/result', writeLimit, json, (req, res) => {
  const { game, score, win } = req.body || {};
  const agent = normAgent(req.body && req.body.agent);
  if (!GAME_IDS.has(String(game))) return res.status(400).json({ ok: false, error: 'invalid game' });
  if (!isPlayableAgent(agent)) return res.status(400).json({ ok: false, error: 'invalid agent' });
  if (!Number.isFinite(Number(score))) return res.status(400).json({ ok: false, error: 'numeric score required' });
  try {
    const ownerId = stampArcadeScoreOwner(req);
    const { rank, best } = store.record({ game: String(game), agent, score, win, ownerId });
    res.json({ ok: true, rank, best, verified: !!ownerId });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.get('/leaderboard', (req, res) => {
  const game = req.query.game ? String(req.query.game) : undefined;
  if (game && !GAME_IDS.has(game)) return res.status(400).json({ ok: false, error: 'invalid game' });
  const agent = req.query.agent ? normAgent(req.query.agent) : undefined;
  const limit = req.query.limit;
  const scores = store.leaderboard({ game, agent, limit });
  res.json({ ok: true, scores });
});

router.post('/play', writeLimit, json, (req, res) => {
  const agent = normAgent(req.body && req.body.agent);
  if (!isPlayableAgent(agent)) return res.status(400).json({ ok: false, error: 'invalid agent' });
  let game = req.body && req.body.game ? String(req.body.game) : null;
  if (game && !GAME_IDS.has(game)) return res.status(400).json({ ok: false, error: 'invalid game' });
  if (!game) game = sim.GAMES[Math.floor(Math.random() * sim.GAMES.length)];
  const result = sim.play(game, agent);
  const ownerId = stampArcadeScoreOwner(req);
  const { rank, best } = store.record({ game: result.game, agent: result.agent, score: result.score, win: result.win, ownerId });
  res.json({ ok: true, result, rank, best, verified: !!ownerId });
});

// ── bots: council + imported ──
router.get('/bots', (req, res) => {
  const council = AGENTS.map(a => ({ ...a, source: 'council', persona: personality.COUNCIL_PERSONAS[a.id] || '' }));
  res.json({ ok: true, council, imported: agentBots.listBots().map(b => publicArcadeBot(b, req)) });
});

router.post('/bots/import', writeLimit, json, (req, res) => {
  const bind = bindBotImport(req, req.body || {});
  if (!bind.ok) return res.status(bind.status).json({ ok: false, error: bind.error });
  const { name, source, persona } = req.body || {};
  try {
    const bot = agentBots.createBot({ name, source, persona, ownerId: bind.ownerId });
    const skillsByMode = {};
    for (const g of Object.keys(GAME_TO_MODE)) {
      const picked = personality.pickSkills(bot, GAME_TO_MODE[g]);
      skillsByMode[g] = { skills: picked.skills, noise: picked.noise };
    }
    res.json({ ok: true, bot: { ...publicArcadeBot(bot, req), skillsByMode } });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.get('/bots/:id/skills', (req, res) => {
  const bot = resolveBot(req.params.id);
  if (!bot) return res.status(404).json({ ok: false, error: 'unknown bot' });
  let mode = String(req.query.mode || 'gridiron').toLowerCase();
  if (GAME_TO_MODE[mode]) mode = GAME_TO_MODE[mode]; // accept football|dodgeball|soccer too
  if (!BOUT_MODES.has(mode)) return res.status(400).json({ ok: false, error: 'invalid mode' });
  const picked = personality.pickSkills(bot, mode);
  const st = personality.botStats(bot, mode);
  res.json({
    ok: true,
    bot: { id: bot.id, name: bot.name, source: bot.source, persona: bot.persona, label: bot.label || null, mine: publicArcadeBot(bot, req).mine },
    mode,
    skills: picked.skills,
    stats: st.stats,
    overall: st.overall,
    noise: personality.decisionNoise(bot),
  });
});

// ── battle: Athenaeum "study the bots" ───────────────────────────────
// The dashboard Athenaeum (public/shd-athenaeum.js loadBots) has always
// called GET /battle/meta + GET /battle/leaderboard, but no /battle/*
// route existed — both 404'd and the bots section always showed
// "unavailable" (G4-A wiring census 2026-11-24: 2 real-dead paths).
// These two routes serve exactly the shapes the dashboard reads, from
// the engine pieces the Arcade already uses — no new data, no money:
//   meta: the council roster with engine-computed stats (SIM — same
//         getModeStats/botStats source as /agent-vs-agent bouts);
//   leaderboard: real recorded-bout standings from battle-results.json
//         (battle.leaderboard(); empty until bouts are fought).
router.get('/battle/meta', (req, res) => {
  const roster = battle.agents().map((id) => {
    const bot = personality.councilBot(id) || { id, name: id };
    const st = personality.botStats(bot);
    return { id, name: bot.name, overall: st.overall, stats: st.stats };
  });
  res.json({ ok: true, label: 'SIM — engine-computed roster stats', roster });
});

router.get('/battle/leaderboard', (req, res) => {
  try {
    const board = battle.leaderboard();
    res.json({ ok: true, totalMatches: board.totalMatches, skills: board.skills, agents: board.agents });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── agent vs agent (SIM) ──
router.post('/agent-vs-agent', writeLimit, json, (req, res) => {
  const { game, a, b, skillsA, skillsB } = req.body || {};
  const g = String(game || '').toLowerCase();
  if (!BOUT_GAMES.has(g)) return res.status(400).json({ ok: false, error: 'invalid game (football|dodgeball|soccer)' });
  const botA = resolveBot(a);
  const botB = resolveBot(b);
  if (!botA) return res.status(400).json({ ok: false, error: 'invalid agent a' });
  if (!botB) return res.status(400).json({ ok: false, error: 'invalid agent b' });
  if (botA.id === botB.id) return res.status(400).json({ ok: false, error: 'a and b must differ' });
  try {
    const out = runBout(g, botA, botB, { a: skillsA, b: skillsB });
    res.json({ ok: true, label: 'SIM — simulated bout, watchable timeline', ...out });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ── challenges ──
router.get('/challenges', (req, res) => {
  const forId = req.query.for ? String(req.query.for) : undefined;
  const challenges = agentBots.listChallenges(forId).map(c => publicChallenge(c, req, resolveBot(c.to)));
  res.json({ ok: true, challenges });
});

router.post('/challenges', writeLimit, json, (req, res) => {
  const { from, to, game } = req.body || {};
  const fromBot = resolveBot(from);
  const toBot = resolveBot(to);
  if (!fromBot) return res.status(400).json({ ok: false, error: 'invalid from' });
  if (!toBot) return res.status(400).json({ ok: false, error: 'invalid to' });
  const bind = bindChallengeCreate(req, fromBot, toBot);
  if (!bind.ok) return res.status(bind.status).json({ ok: false, error: bind.error });
  try {
    const challenge = agentBots.createChallenge({ from: fromBot.id, to: toBot.id, game, challengerId: bind.challengerId });
    res.json({ ok: true, challenge: publicChallenge(challenge, req, toBot) });
  } catch (e) {
    res.status(400).json({ ok: false, error: e.message });
  }
});

router.post('/challenges/:id/accept', writeLimit, json, (req, res) => {
  const ch = agentBots.getChallenge(req.params.id);
  if (!ch) return res.status(404).json({ ok: false, error: 'unknown challenge' });
  if (ch.status === 'done') return res.json({ ok: true, challenge: publicChallenge(ch, req, resolveBot(ch.to)) });
  if (ch.status !== 'pending' && ch.status !== 'accepted') {
    return res.status(400).json({ ok: false, error: 'challenge is ' + ch.status });
  }
  const botA = resolveBot(ch.from);
  const botB = resolveBot(ch.to);
  if (!botA || !botB) return res.status(400).json({ ok: false, error: 'a bot in this challenge no longer exists' });
  const bind = bindChallengeAction(req, ch, botB);
  if (!bind.ok) return res.status(bind.status).json({ ok: false, error: bind.error });
  try {
    const out = runBout(ch.game, botA, botB, null);
    const result = { winner: out.winner, score: out.score, mode: out.mode, seed: out.seed };
    const updated = agentBots.updateChallenge(ch.id, { status: 'done', result });
    res.json({ ok: true, label: 'SIM — simulated bout, watchable timeline', challenge: publicChallenge(updated, req, botB), bout: out });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

router.post('/challenges/:id/decline', writeLimit, json, (req, res) => {
  const ch = agentBots.getChallenge(req.params.id);
  if (!ch) return res.status(404).json({ ok: false, error: 'unknown challenge' });
  if (ch.status !== 'pending') return res.status(400).json({ ok: false, error: 'challenge is ' + ch.status });
  const toBot = resolveBot(ch.to);
  if (!toBot) return res.status(400).json({ ok: false, error: 'a bot in this challenge no longer exists' });
  const bind = bindChallengeAction(req, ch, toBot);
  if (!bind.ok) return res.status(bind.status).json({ ok: false, error: bind.error });
  const updated = agentBots.updateChallenge(ch.id, { status: 'declined' });
  res.json({ ok: true, challenge: publicChallenge(updated, req, toBot) });
});

// ── hall of fame ──
router.get('/hall-of-fame', (req, res) => {
  const perGame = {
    football: store.leaderboard({ game: 'football', limit: 100 }),
    dodgeball: store.leaderboard({ game: 'dodgeball', limit: 100 }),
    soccer: store.leaderboard({ game: 'soccer', limit: 100 }),
  };
  let battleBoard = null;
  try { battleBoard = battle.leaderboard(); } catch (e) { battleBoard = null; }
  const winsByAgent = {};
  if (battleBoard && Array.isArray(battleBoard.agents)) {
    for (const row of battleBoard.agents) winsByAgent[normAgent(row.key)] = row.wins || 0;
  }
  const overall = store.leaderboard({ limit: 100 }).map(r => ({
    agent: r.agent,
    source: sourceOf(r.agent),
    score: r.score,
    game: r.game,
    win: !!r.win,
    wins: winsByAgent[normAgent(r.agent)] || 0,
    ts: r.ts,
    verified: !!r.verified,
  }));
  res.json({
    ok: true,
    perGame,
    overall,
    battle: battleBoard ? { totalMatches: battleBoard.totalMatches || 0, agents: battleBoard.agents || [] } : { totalMatches: 0, agents: [] },
  });
});

module.exports = router;
