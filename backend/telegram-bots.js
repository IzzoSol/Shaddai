/* telegram-bots.js — two-bot consolidation (2026-12-04).
 * One shared core, two bots:
 *   main    — Shaddai: agents/platform only (TELEGRAM_BOT_TOKEN)
 *   signals — Shaddai Signals: trading only (TELEGRAM_SIGNALS_BOT_TOKEN)
 * Tokens and the admin id come from env only; nothing secret lives in code.
 * A missing token disables that bot cleanly. Admin controls require
 * SHADDAI_ADMIN_ID (numeric Telegram id, env only). */
'use strict';

const SIGNALS_ONLY = new Set([
  'price', 'p', 'rug', 'rugcheck', 'analysis', 'news', 'pulse', 'elixir', 'prosignals',
  'swarm', 'fish', 'swarmcouncil', 'stats', 'scorecard', 'lb', 'last',
  'last25', 'last50', 'last75', 'last100', 'active', 'live', 'open', 'now',
  'pnl', 'card', 'proofcard', 'callcard', 'dist', 'distribution',
  'performance', 'held', 'holds', 'survivors', 'longterm', 'preset',
  'watch', 'unwatch', 'wallets', 'wallet', 'signals', 'conviction',
  'stake', 'back', 'convict', 'convicted', 'hot', 'heat', 'hotcalls',
  'heatmap',
]);

const MAIN_ONLY = new Set([
  'ask', 'shaddai', 'learn', 'teach', 'ingest', 'boxes', 'knowledge',
  'music', 'song', 'beat', 'track', 'oracle', 'turtle', 'nexus', 'quill',
  'pikadon', 'astro', 'horoscope', 'stars', 'council', 'synthesize',
  'board', 'design', 'turtleimg', 'art', 'image', 'dream', 'generate',
  'pic', 'check', 'url', 'verify', 'scan', 'virtuals', 'acp',
  'marketplace', 'pay', 'upgrade', 'pro', 'pricing', 'menu', 'halls',
  'zones', 'temple', 'about', 'axiom', 'creed', 'doctrine', 'master',
  'hub', 'index', 'everything', 'arena', 'fight', 'duel', 'battle2',
  'grok', 'xai', 'grokai', 'game', 'tggame', 'playx', 'family', 'family2',
  'games', 'arcade2', 'gamex', 'sparks', 'spark', 'gems', 'bonus',
  'refill', 'daily', 'referral', 'invite', 'key', 'refs', 'invites',
  'dice', 'flip', 'roll', 'dart', 'arrows', 'ball', 'hoops', 'bowl',
  'bowling', 'slot', 'reels', 'jackpot', 'footy', 'soccer', 'football2',
  'arcade', 'arcadex', 'battle', 'quest', 'dailyquest', 'quests',
  'digest', 'roundup', 'digest2', 'leaderboard', 'tops', 'scoreboard',
  'podium',
]);

function isAdmin(userId, env) {
  const e = env || process.env;
  const admin = String(e.SHADDAI_ADMIN_ID || '').trim();
  if (!admin || userId == null) return false;
  return String(userId).trim() === admin;
}

// Returns 'ok', or the bot kind the command belongs to ('main' | 'signals').
function routeCommand(kind, cmd) {
  const c = String(cmd || '').toLowerCase();
  if (kind === 'main' && SIGNALS_ONLY.has(c)) return 'signals';
  if (kind === 'signals' && MAIN_ONLY.has(c)) return 'main';
  return 'ok';
}

function tokenFor(kind, env) {
  const e = env || process.env;
  return kind === 'signals'
    ? String(e.TELEGRAM_SIGNALS_BOT_TOKEN || '')
    : String(e.TELEGRAM_BOT_TOKEN || '');
}

function mainMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🤖 Agents', callback_data: 'menu:agents' }, { text: '🏛 Temple', callback_data: 'menu:temple' }],
      [{ text: '🌍 Realm', callback_data: 'menu:realm' }, { text: '🎵 Music', callback_data: 'menu:music' }],
      [{ text: '❓ Help', callback_data: 'menu:help' }, { text: '🔐 Admin', callback_data: 'menu:admin' }],
    ],
  };
}

function signalsMenuKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '🔥 Live calls', callback_data: 'sig:active' }, { text: '🏆 Leaderboard', callback_data: 'sig:lb' }],
      [{ text: '💵 Price', callback_data: 'menu:price' }, { text: '🛡 Rug-check', callback_data: 'menu:rug' }],
      [{ text: '📊 Stats', callback_data: 'sig:stats' }, { text: '📰 News', callback_data: 'menu:news' }],
      [{ text: '⚗️ Elixir', callback_data: 'menu:elixir' }, { text: '⭐ Pro Signals', callback_data: 'menu:prosignals' }],
      [{ text: '❓ Help', callback_data: 'menu:help' }, { text: '🔐 Admin', callback_data: 'menu:admin' }],
    ],
  };
}

function elixirCardText() {
  return (
    '⚗️ <b>ELIXIR</b> — the onchain side of Shaddai Signals\n' +
    '━━━━━━━━━━━━━━━\n' +
    'Elixir lives here as a Signals section: mandate health reads, agent-lane checks, and proof receipts for agent trading on Elysium.\n\n' +
    '• Mandate health — is an agent mandate live and healthy?\n' +
    '• Agent-lane reads — fee and lane status checks\n' +
    '• Proof receipts — every read dated and sourced\n\n' +
    '<i>Reads and proof only here — no live execution from this bot.</i>'
  );
}

function proSignalsCardText() {
  return (
    '⭐ <b>PRO SIGNALS</b> — coming soon\n' +
    '━━━━━━━━━━━━━━━\n' +
    'Pro is the paid tier of Shaddai Signals. Planned includes:\n\n' +
    '• Earlier call alerts\n' +
    '• Deeper PnL and hit-rate breakdowns\n' +
    '• Wallet watch alerts\n' +
    '• Signal filter presets\n\n' +
    'Payments are not live yet. Ask Izzo to get on the list.'
  );
}

function mainStartText(env) {
  const e = env || process.env;
  const web = e.SHADDAI_WEBSITE || 'https://shaddai-g81x.onrender.com';
  return (
    '🛕 <b>SHADDAI</b> — your AI agent office\n' +
    '━━━━━━━━━━━━━━━\n' +
    'Seven specialists, one front door: ORACLE · TURTLE · ZEROX · NEXUS · QUILL · PIKADON · SHADDAI\n\n' +
    'Tap a button below, or try <code>/oracle &lt;question&gt;</code> · <code>/design cat logo</code> · <code>/music lofi</code>\n' +
    'Trading signals live on the Shaddai Signals bot and in the Emerald Lounge.\n\n' +
    '🌐 ' + web + '\nType /help for the full command list.'
  );
}

function signalsStartText(env) {
  const e = env || process.env;
  const lounge = e.SHADDAI_LOUNGE || 'https://t.me/EMERALDLOUNGE';
  return (
    '📡 <b>SHADDAI SIGNALS</b> — live trading calls\n' +
    '━━━━━━━━━━━━━━━\n' +
    'Rug-filtered calls with real PnL tracking. Tap a button below, or try <code>/price SOL</code> · <code>/rug &lt;mint&gt;</code> · <code>/active</code>\n\n' +
    '🌿 Emerald Lounge: ' + lounge + '\n' +
    'Agents and the platform live on the main Shaddai bot.\n\n' +
    '<i>Not financial advice. Always DYOR.</i>'
  );
}

function mainHelpText() {
  return (
    '⬡ <b>SHADDAI</b> — commands\n\n' +
    '🤖 /oracle /turtle /nexus /quill /pikadon — section experts\n' +
    '/shaddai <code>&lt;q&gt;</code> — the orchestrator · /council <code>&lt;q&gt;</code> — all seven\n' +
    '/ask <code>&lt;q&gt;</code> · /learn <code>&lt;url&gt;</code> · /boxes — your knowledge\n' +
    '🎨 /design <code>&lt;prompt&gt;</code> · /music <code>[genre]</code>\n' +
    '🛡 /check <code>&lt;url&gt;</code> — PIKADON vets a link\n' +
    '🎮 /games · /sparks · /quest · /referral\n' +
    '🏛 /temple · /menu · /pay\n\n' +
    'Trading: use the Shaddai Signals bot.'
  );
}

function signalsHelpText() {
  return (
    '📡 <b>SHADDAI SIGNALS</b> — commands\n\n' +
    '🔥 /active — live calls · /lb — leaderboard · /last25 — recent calls\n' +
    '💵 /price <code>&lt;symbol|address&gt;</code> · /pnl <code>&lt;token&gt;</code>\n' +
    '🛡 /rug <code>&lt;mint&gt;</code> — rug-check · /zerox <code>&lt;asset&gt;</code> — market read\n' +
    '📊 /stats · /dist · /held · /preset\n' +
    '📰 /news — market pulse · /watch <code>&lt;wallet&gt;</code>\n\n' +
    '<i>Not financial advice. Always DYOR.</i>'
  );
}

const MAIN_COMMANDS = [
  { command: 'start', description: 'Welcome + menu' },
  { command: 'help', description: 'All commands list' },
  { command: 'oracle', description: 'ORACLE — research, astrology, trends' },
  { command: 'turtle', description: 'TURTLE — design direction, art, music' },
  { command: 'nexus', description: 'NEXUS — code, APIs, scale' },
  { command: 'quill', description: 'QUILL — writing, copy, docs' },
  { command: 'pikadon', description: 'PIKADON — security, audits' },
  { command: 'council', description: 'All seven agents weigh in' },
  { command: 'ask', description: 'Ask a SHADDAI agent anything' },
  { command: 'design', description: 'TURTLE generates art from a prompt' },
  { command: 'music', description: 'Free procedural track' },
  { command: 'check', description: 'PIKADON URL safety check' },
  { command: 'temple', description: 'The Axiom + doors' },
  { command: 'menu', description: 'The 7 sections, one board' },
  { command: 'games', description: 'Arcade hub — dice, slots, battles' },
  { command: 'pay', description: 'Free vs paid tiers' },
  { command: 'admin', description: 'Admin panel (admin only)' },
];

const SIGNALS_COMMANDS = [
  { command: 'start', description: 'Welcome + menu' },
  { command: 'help', description: 'All commands list' },
  { command: 'active', description: 'Live calls right now' },
  { command: 'lb', description: 'Leaderboard — top calls ranked by Xs' },
  { command: 'last25', description: 'Last 25 calls with live PNLs' },
  { command: 'pnl', description: 'PNL card for a token' },
  { command: 'price', description: 'Live DEX price' },
  { command: 'rug', description: 'Rug-check a Solana mint' },
  { command: 'zerox', description: 'ZEROX market analysis + sentiment' },
  { command: 'stats', description: 'Hit-rate + best calls scorecard' },
  { command: 'dist', description: 'Performance distribution breakdown' },
  { command: 'held', description: 'Conviction holds — calls still green' },
  { command: 'news', description: 'Live market pulse' },
  { command: 'preset', description: 'View/switch signal filter presets' },
  { command: 'signals', description: 'Interactive signals hub' },
  { command: 'elixir', description: 'Elixir — mandate health + agent-lane reads' },
  { command: 'prosignals', description: 'Pro Signals — what Pro includes' },
  { command: 'admin', description: 'Admin panel (admin only)' },
];

module.exports = {
  SIGNALS_ONLY, MAIN_ONLY, isAdmin, routeCommand, tokenFor,
  mainMenuKeyboard, signalsMenuKeyboard, mainStartText, signalsStartText,
  mainHelpText, signalsHelpText, elixirCardText, proSignalsCardText,
  MAIN_COMMANDS, SIGNALS_COMMANDS,
};
