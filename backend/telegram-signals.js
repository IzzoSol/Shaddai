/* ══════════════════════════════════════════════════════════════════════════
   telegram-signals.js — public DEX signals feed.
   Polls the FREE DexScreener API for trending/boosted tokens and posts fresh
   "signals" to a public Telegram channel via the Telegram Bot API.

   SECURITY: reads ALL secrets from the environment — nothing hardcoded.
     TELEGRAM_BOT_TOKEN   the bot token from @BotFather (SECRET — Render env only)
     TELEGRAM_CHANNEL     the public channel, e.g. "@ShaddaiSignals" (bot must be admin)
   Optional tuning:
     TG_SIGNALS_CHAINS    comma list, default "solana"        (solana,base,ethereum,…)
     TG_SIGNALS_INTERVAL  ms between polls, default 300000 (5m)
     TG_SIGNALS_MIN_LIQ   min pair liquidity USD, default 15000
     TG_SIGNALS_MAX_PER   max posts per poll, default 3

   Fail-safe: if the token/channel are unset, the worker is a NO-OP (never throws,
   never blocks server boot). Not financial advice — a disclaimer footer is added.
   ══════════════════════════════════════════════════════════════════════════ */
'use strict';

const core = require('./telegram-core');   // shared broadcast (channel + every chat the bot is in)
const pnl = require('./telegram-pnl');     // call performance tracker (entry → Xs)
const wallets = require('./telegram-wallets');  // tracked wallet cross-reference + ape alerts
const callCard = require('./lib/call-card');    // SHADDAI Labs branded signal card (SVG→PNG)
const brandBg = require('./lib/brand-bg');      // 6-hour rotating FLUX background
const path = require('path');
const fs = require('fs');

// bot banner images — used as fallback when a token has no DexScreener imageUrl
// (2026-10-12: new AI-generated brand set — img-1..img-10.jpg; the old png set
// lives in old-basic/ as backup)
const _BOT_IMG_DIR = path.join(__dirname, '../public/assets/bot');
const _BOT_IMGS = (() => {
  try { return fs.readdirSync(_BOT_IMG_DIR).filter(f => /^img-.*\.(png|jpe?g)$/i.test(f)).sort().map(f => path.join(_BOT_IMG_DIR, f)); }
  catch (e) { return []; }
})();
function _randomBotImg() { return _BOT_IMGS.length ? _BOT_IMGS[Math.floor(Math.random() * _BOT_IMGS.length)] : null; }
const TG_API = (token, method) => `https://api.telegram.org/bot${token}/${method}`;
// log the full feature fingerprint of a posted call → token-db (powers ZEROX winner/loser analysis)
function _logFeatures(o) { try { require('./token-db').recordOutcome(o); } catch (e) { console.warn('[token-db] _logFeatures error:', e.message); } }
const DS_BOOSTS = 'https://api.dexscreener.com/token-boosts/latest/v1';
// TOP boosts = the tokens sitting highest on DexScreener right now (ranked by total boost).
// This is what the TREND feed reads. Previously _pollOnce read DS_BOOSTS (latest) — the exact
// same endpoint _pollBoosts uses — so "trending" and "boosted" were the same data under two
// names. TREND now means "top of DexScreener right now (with rank)", BOOST means "just got
// a boost", which is what those labels are supposed to mean.
const DS_BOOSTS_TOP = 'https://api.dexscreener.com/token-boosts/top/v1';
const DS_TOKEN = (chain, addr) => `https://api.dexscreener.com/latest/dex/tokens/${addr}`;
// pump.fun graduated ("bonded") coins — unofficial public API, best-effort.
const PF_COINS = 'https://frontend-api-v3.pump.fun/coins?offset=0&limit=50&sort=created_timestamp&order=DESC&includeNsfw=false';
// advanced pump.fun API — richer graduated data (holders, snipers, dev%, ATH, bonding progress)
const PF_GRADUATED = 'https://advanced-api-v2.pump.fun/coins/graduated?limit=50';
const PF_HEADERS = { accept: 'application/json', origin: 'https://pump.fun', 'user-agent': 'Mozilla/5.0 (SHADDAI-signals)' };

const _seen = new Set();          // trending token addresses already posted (dedupe)
const _seenBond = new Set();      // bonded mints already posted (dedupe)
const _boostMap = new Map();      // tokenAddress → { amount, totalAmount, description, links } — DexScreener paid boosts
let _bondSeeded = false;          // first bonded poll only SEEDS (no dump of existing graduates)
let _trendSeeded = false;         // first trending poll only SEEDS (prevents re-post spree on restart)
const _SEEN_CAP = 4000;

// ── PRE-POSTING CALL VALIDATOR ─────────────────────────────────────────────
// Comprehensive validation before signal is posted. Returns { pass, reason, riskScore, viabilityScore }
function _validateCall(callData, cfg) {
  const reasons = [];
  let riskOk = true;

  // Must have minimum data
  if (!callData.mint || !callData.entryFdv || callData.entryFdv <= 0) {
    return { pass: false, reason: 'insufficient_data', data: {} };
  }

  // FDV gates — hard floor + hard cap (both un-bypassable)
  const effMin = _effectiveMinFdv(cfg);
  if (callData.entryFdv < effMin) {
    reasons.push(`FDV ${callData.entryFdv} below min ${effMin}`);
  }
  if (callData.entryFdv > HARD_FDV_CAP_MAX) {
    reasons.push(`FDV ${callData.entryFdv} exceeds hard cap ${HARD_FDV_CAP_MAX}`);
  }

  // Rug score minimum
  if (callData.rugScore != null && callData.rugScore < RUG_MIN_SCORE) {
    reasons.push(`Rug score ${callData.rugScore} below ${RUG_MIN_SCORE}`);
  }

  // Top 10 concentration
  const top10 = callData.top10Pct || 0;
  if (cfg.maxTop10Pct && top10 > cfg.maxTop10Pct) {
    reasons.push(`Top 10 ${top10}% exceeds max ${cfg.maxTop10Pct}%`);
  }

  // Holder requirements
  const holders = callData.holders || 0;
  if (cfg.minHolders && holders < cfg.minHolders) {
    reasons.push(`${holders} holders below min ${cfg.minHolders}`);
  }

  // LP lock requirement
  const lpPct = callData.lpPct || 0;
  if (cfg.requireLocked && lpPct < 80) {
    reasons.push(`LP only ${lpPct}% locked, need 80%+`);
  }

  // Liquidity ratio
  const liqRatio = callData.liq > 0 && callData.entryFdv > 0 ? (callData.liq / callData.entryFdv * 100) : 0;
  if (cfg.minLiqRatio && liqRatio < cfg.minLiqRatio) {
    reasons.push(`Liq ratio ${liqRatio.toFixed(1)}% below ${cfg.minLiqRatio}%`);
  }

  // Insider/sniper/bundler checks
  if (cfg.rejectInsiders && callData.insiders > 0) {
    reasons.push(`${callData.insiders} insiders detected`);
  }
  if (cfg.rejectSnipers && callData.snipers) {
    reasons.push(`Snipers detected`);
  }
  if (cfg.rejectBundlers && callData.bundlers) {
    reasons.push(`Bundlers detected`);
  }

  // Age gate
  if (callData.ts && !_passesAgeGate(callData.ts)) {
    reasons.push(`Token too fresh: ${(Date.now() - callData.ts) / 1000}s old`);
  }

  // Calculate scores
  const pnl = require('./telegram-pnl');
  const riskScore = pnl._calcRiskScore ? pnl._calcRiskScore(callData) : 50;
  const viabilityScore = pnl._calcViabilityScore ? pnl._calcViabilityScore(callData) : 50;

  // Risk score gate
  if (cfg.maxRiskScore && riskScore > cfg.maxRiskScore) {
    reasons.push(`Risk score ${riskScore} exceeds max ${cfg.maxRiskScore}`);
  }

  const pass = reasons.length === 0;

  return {
    pass,
    reason: pass ? 'approved' : reasons[0],
    reasons,
    riskScore,
    viabilityScore,
    metrics: {
      fdv: callData.entryFdv,
      holders,
      lpPct,
      liqRatio: liqRatio.toFixed(2),
      top10Pct: top10,
      rugScore: callData.rugScore || 'unchecked',
      insiders: callData.insiders || 0,
      bundlers: callData.bundlers || false,
      snipers: callData.snipers || false
    }
  };
}

// ── CALL TRACKING & VALIDATION ──────────────────────────────────────────
// Reads the REAL call log (backend/data/tg-calls.json, written by telegram-pnl.js's
// recordCall() from every polling path — trending/bonded/pre_bonding/helius/boosted/
// pipeline — and kept live-updated with curMult/peakMult by its tracker tick).
// A parallel signal-calls-history.json store used to exist here but nothing ever
// wrote to it (_recordCallHistory/_updateCallPerformance had zero callers), so
// _analyzeDeadCoins()/_sourceScore() always saw empty data and _qualityMult()'s
// win-rate-based gate tightening silently never fired. Fixed by reading the one
// real store instead of maintaining a second that nothing feeds.
function _loadCallHistory(opts) {
  try { return require('./telegram-pnl').callsJson(Object.assign({ limit: 2000 }, opts || {})); }
  catch (e) { return []; }
}

// ── DEAD COIN ANALYZER ──────────────────────────────────────────────────
// Learn from failed calls to improve future filtering.
// "Dead" = currentMult < 0.5 (down 50%+ from entry). "Winner" = peakMult >= 5 (mooned).
// Only considers calls old enough to have had a chance to move (>30 min) so fresh
// calls aren't misclassified as dead before the tracker has re-priced them.
function _analyzeDeadCoins() {
  const all = _loadCallHistory();
  const aged = all.filter(c => (Date.now() - (c.ts || 0)) > 30 * 60 * 1000);
  if (aged.length === 0) return null;

  const deadCoins = aged.filter(c => (c.currentMult || 1) < 0.5);
  const winners = aged.filter(c => (c.peakMult || 1) >= 5);

  if (deadCoins.length === 0 && winners.length === 0) return null;

  const analysis = {
    deadCount: deadCoins.length,
    winCount: winners.length,
    winRate: (winners.length / aged.length * 100).toFixed(1) + '%',
    topFailPatterns: [],
    topWinPatterns: []
  };

  // Analyze dead coin patterns
  const deadBySource = {};
  deadCoins.forEach(c => {
    deadBySource[c.source] = (deadBySource[c.source] || 0) + 1;
  });
  analysis.topFailPatterns = Object.entries(deadBySource)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([src, cnt]) => `${src}: ${cnt} deaths`);

  // Analyze winning patterns
  const winBySource = {};
  winners.forEach(c => {
    winBySource[c.source] = (winBySource[c.source] || 0) + 1;
  });
  analysis.topWinPatterns = Object.entries(winBySource)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([src, cnt]) => `${src}: ${cnt} wins`);

  return analysis;
}
// DexScreener free tiers: ~60 req/min (boosts/profiles), ~300 req/min (tokens/pairs).
// Stay FAR under: 1 boosts call + a capped number of token lookups per poll.
const _ENRICH_CAP = 18;           // max token-detail fetches per trending poll (DexScreener 300 req/min, well within limit)

// ZEROX corpus: block only pre-graduation bonding curve (no liq/vol anyway) + confirmed-dead DEX types
// Venues with 0% 5x+ win rate in 7-day corpus (1642 calls):
//   pumpswap:417, pump-fun:314 — pump.fun's own AMM/bonding; not Raydium graduates
//   pancakeswap:43 — BSC DEX leaking into Solana feed; zero wins
//   meteora-dbc:36, meteora-damm-v2:9, raydium-launchlab:3 — historically dead
// venue:unknown (818 calls, 21% win rate) = real Raydium pairs — intentionally NOT blocked
const _BAD_VENUES = new Set(['pancakeswap', 'meteora-dbc', 'meteora-damm-v2', 'raydium-launchlab']);

// Scam symbol + name blocklist. Strip non-alphanumeric before testing.
// Patterns confirmed 0% win rate over 700+ calls in corpus:
//   US[A-Z0-9]{2,} = entire fake stablecoin/nation family (USOR/USOP/USOV/USDT-fake/USDC-fake/USWR etc)
//   AOR*/XUS* = fake stablecoin relaunchers
//   USOS/TNOS/NTFS/GDWR = persistent scam relaunchers
//   OIL*/RESERVE*/USSR*/UNITED* = commodity/nation impersonators (>90% rug)
//   Non-ASCII dominant = targeting foreign communities with rug tokens
const _SCAM_SYM_RE = /^(US[A-Z0-9]{2,}|AOR[A-Z0-9]+|XUS[A-Z0-9]+|TNOS|USOS|NTFS|GDWR|OIL[A-Z0-9]*|RESERVE[A-Z0-9]*|USSR[A-Z0-9]*|UNITED[A-Z0-9]*)$/i;
function _isScamSym(sym) {
  if (!sym) return false;
  const s = String(sym).replace(/[^A-Z0-9]/gi, '');
  if (_SCAM_SYM_RE.test(s)) return true;
  // Block non-ASCII dominant symbols (Chinese/Japanese chars etc.) — consistently rug
  const nonAscii = (String(sym).match(/[^\x00-\x7F]/g) || []).length;
  if (nonAscii > 0 && nonAscii >= String(sym).length * 0.4) return true;
  return false;
}
// Name-level scam check for token full names (catches "United States Dollar", "Oil Reserve", etc.)
const _SCAM_NAME_RE = /\b(reserve|united|ussr|soviet|petroleum|crude oil|federal|treasury|central bank)\b/i;
function _isScamName(name) { return !!(name && _SCAM_NAME_RE.test(String(name))); }
// Symbol cooldown: block same symbol if already called within 2h (stops TNOS x3 relaunches)
// Symbol cooldown — persisted to disk so Render deploys don't reset it.
// Prevents MODA/USOH/AORP relaunches from spamming every restart.
const _SYM_CD_FILE = path.join(__dirname, 'data', 'tg-sym-cooldown.json');
const _SYM_CD_TTL = 24 * 60 * 60 * 1000;  // 24h cooldown per symbol (was 4h — generic meme tickers like KIRBY/PEPE clones relaunch under a new mint every few hours and kept re-qualifying as "new")
function _loadSymCooldown() {
  try { const raw = JSON.parse(fs.readFileSync(_SYM_CD_FILE, 'utf8')); const now = Date.now(); const m = new Map(); for (const [k,v] of Object.entries(raw)) { if (now - v < _SYM_CD_TTL) m.set(k, v); } return m; } catch (e) { return new Map(); }
}
function _saveSymCooldown(m) {
  try { const now = Date.now(); const obj = {}; for (const [k,v] of m.entries()) { if (now - v < _SYM_CD_TTL) obj[k] = v; } fs.writeFileSync(_SYM_CD_FILE, JSON.stringify(obj)); } catch (e) {}
}
const _recentSymbols = _loadSymCooldown();
function _symCooldownOk(sym) {
  if (!sym) return true;
  const s = sym.toUpperCase();
  const last = _recentSymbols.get(s);
  return !(last && Date.now() - last < _SYM_CD_TTL);
}
function _trackSym(sym) {
  if (!sym) return;
  _recentSymbols.set(sym.toUpperCase(), Date.now());
  if (_recentSymbols.size > 500) { const f = _recentSymbols.keys().next().value; _recentSymbols.delete(f); }
  _saveSymCooldown(_recentSymbols);
}

// look up DexScreener boost info for a token address — returns null if not boosted
function _boostInfo(addr) { return _boostMap.get(addr) || null; }

// Rejection logger — rolling 200-entry file so we can audit why trending tokens get filtered
const _REJECT_LOG_FILE = path.join(__dirname, 'data', 'tg-rejected.json');
let _rejectLog = [];
try { _rejectLog = JSON.parse(fs.readFileSync(_REJECT_LOG_FILE, 'utf8')); if (!Array.isArray(_rejectLog)) _rejectLog = []; } catch (e) { _rejectLog = []; }
function _logReject(reason, sym, fdv, extra, mint) {
  _rejectLog.push({ ts: Date.now(), reason, sym: sym || '?', fdv: Math.round(fdv || 0), ...extra });
  if (_rejectLog.length > 200) _rejectLog = _rejectLog.slice(-200);
  try { fs.writeFileSync(_REJECT_LOG_FILE, JSON.stringify(_rejectLog)); } catch (e) {}
  // Persist hard rug/scam rejects so a restart doesn't re-evaluate and re-call them.
  if (mint && /^(rug_score|lp_not_locked|top10_bundlers_snipers|top10_bundlers_snipers_flex_fail|scam_sym|scam_name)$/.test(reason)) _markBadMint(mint);
}

// ── PERSISTED "DO-NOT-CALL" CACHE (rug/scam rejects, 48h TTL) ────────────────
// In-memory _seen sets reset on every restart, so a rug rejected once could be
// re-evaluated (and re-called) after each deploy. This survives restarts.
const _BAD_MINT_FILE = path.join(__dirname, 'data', 'tg-bad-mints.json');
const _BAD_MINT_TTL = 48 * 60 * 60 * 1000;
let _badMints = new Map();
try { const _raw = JSON.parse(fs.readFileSync(_BAD_MINT_FILE, 'utf8')); const _now = Date.now(); for (const [k, v] of Object.entries(_raw)) { if (_now - v < _BAD_MINT_TTL) _badMints.set(k, v); } } catch (e) { _badMints = new Map(); }
function _markBadMint(mint) {
  const k = String(mint == null ? '' : mint).toLowerCase(); if (!k) return;
  _badMints.set(k, Date.now());
  if (_badMints.size > 3000) { const f = _badMints.keys().next().value; _badMints.delete(f); }
  try { fs.writeFileSync(_BAD_MINT_FILE, JSON.stringify(Object.fromEntries(_badMints))); } catch (e) {}
}
function _badMint(mint) {
  const k = String(mint == null ? '' : mint).toLowerCase(); if (!k) return false;
  const ts = _badMints.get(k); return !!(ts && Date.now() - ts < _BAD_MINT_TTL);
}

// ── TIME-QUALITY TIERS ────────────────────────────────────────────────────────
// Calibrated from 886-call all-time corpus (2026-08-05):
//   PEAK:  20h=37%(9×5x), 21h=31%(5×5x), 14h=33%(5×5x), 00h=34%, 23h=30% → loosen gates
//   DEAD:  17h=8%, 15-16h=11%, 07-10h=14-15% → tighten gates hard
//   NORMAL: everything else (16-25% win rate)
function _utcHour() { return new Date().getUTCHours(); }
function _isWeekend() { const d = new Date().getUTCDay(); return d === 0 || d === 6; }
function _isPeakHour() {
  const h = _utcHour();
  // Corpus (886 calls): 19-21h UTC = 21-31% 3x rate (best window) + 14h breakout
  return h === 19 || h === 20 || h === 21 || h === 14 || h === 4 || h === 8;
}
function _isDeadHour() {
  const h = _utcHour();
  // Corpus: 09h=0%, 13h=0%, 15h=0%, 22h=3% — confirmed dead on 20+ call samples
  return h === 9 || h === 13 || h === 15 || h === 22;
}
function _sourceScore(source) {
  // Calculates 0-100 source quality score from real call history (peakMult >= 2 = win)
  const hist = _loadCallHistory();
  const sourceCalls = hist.filter(c => (c.source || '').toLowerCase() === (source || '').toLowerCase());
  if (sourceCalls.length < 3) return 50;  // Need minimum calls to score

  const winners = sourceCalls.filter(c => (c.peakMult || 1) >= 2).length;
  const rate = (winners / sourceCalls.length) * 100;

  // Score = win rate % (0-100) with min/max bounds
  return Math.max(15, Math.min(95, Math.round(rate)));
}

function _qualityMult() {
  // Use analytics to improve quality multiplier based on historical performance
  const analysis = _analyzeDeadCoins();
  let mult = 1.0;

  if (_isPeakHour()) mult = 0.8;  // peak: LOOSEN gates 20%
  if (_isDeadHour()) mult = 2.0;  // dead: TIGHTEN hard
  if (_isWeekend()) mult = 0.85;  // weekend: slight loosening
  if (!_isPeakHour() && !_isDeadHour() && !_isWeekend()) mult = 1.25;

  // If we have analysis, boost multiplier if win rate is good
  if (analysis) {
    const winRate = parseFloat(analysis.winRate);
    if (winRate < 25) mult *= 1.5;  // Poor win rate? tighten HARD
    else if (winRate > 40) mult *= 0.9;  // Good win rate? loosen slightly
  }

  return mult;
}
function _hourLabel() {
  if (_isPeakHour()) return _isWeekend() ? '🌙⭐ WEEKEND PEAK' : '⭐ PEAK HOUR';
  if (_isDeadHour()) return '⚠️ LOW VOL WINDOW';
  if (_isWeekend()) return '📅 WEEKEND';
  return null;
}
// Per-source FDV caps handle quality control (bonded ≤$20K, new_pools $5-10K, trending ≤$150K).
// ── HARD QUALITY FLOOR ─────────────────────────────────────────────────────
// A global minFdv floor that CANNOT be lowered from the dashboard. The old config
// let minFdv drop to $1K, so we were calling $2K-MC micro-caps that mostly died.
// Tuned from the live 243-call corpus (2026-08-30):
//   - win rate by entry FDV: <2K→high death · 2-15K→36-44% · 15-50K→31% · 50K+→17-18%
// So we KEEP the winning low-FDV recovery band (2-15K) and CUT the under-performing
// high-FDV band (50K+) via maxFdv. The floor only removes the $2K-level trash.
//   weekday normal → $5K
//   weekday peak → $3K      (strong momentum windows can catch fast micro-cap 2-5x)
//   weekend → $5K
const HARD_MIN_FDV = {
  peak:   3000,   // strong momentum windows still catch micro-cap 2-5x
  weekend:5000,
  normal: 5000,   // weekday off-peak: kill $2K-level trash, keep the winning 5-15K band
};
function _effectiveMinFdv(cfg) {
  const hard = _isWeekend()
    ? HARD_MIN_FDV.weekend
    : (_isPeakHour() ? HARD_MIN_FDV.peak : HARD_MIN_FDV.normal);
  const configured = Number(cfg.minFdv) || 0;
  return Math.max(hard, configured);   // floor is never below the hard floor
}

// ── VOLUME ACCELERATION CHECK ─────────────────────────────────────────────────
// h1 volume at > 1.5x the h24 hourly average = token is accelerating RIGHT NOW.
// From data: most winners were called during active momentum, not stale accumulation.
function _isAccelerating(pair) {
  const h24 = Number(pair && pair.volume && pair.volume.h24) || 0;
  const h1  = Number(pair && pair.volume && pair.volume.h1)  || 0;
  if (!h24 || !h1) return false;
  return (h1 * 24) > (h24 * 1.5);   // current-hour pace > 1.5x daily average
}

// ── BUY PRESSURE (from DexScreener pair.txns — zero extra API calls) ──────────
// Uses buy/sell tx counts across m5+h1 windows to measure accumulation vs dump.
// Returns { ratio: 0-1, label, bullish }  where ratio > 0.55 = net buying.
function _buyPressure(pair) {
  const t = pair && pair.txns;
  if (!t) return { ratio: 0.5, label: '', bullish: null };
  const m5B = Number(t.m5 && t.m5.buys) || 0;
  const m5S = Number(t.m5 && t.m5.sells) || 0;
  const h1B = Number(t.h1 && t.h1.buys) || 0;
  const h1S = Number(t.h1 && t.h1.sells) || 0;
  // Weight 5-min heavier (most recent sentiment)
  const buys = h1B + m5B * 3;
  const total = buys + h1S + m5S * 3;
  if (total < 3) return { ratio: 0.5, label: '', bullish: null };
  const ratio = buys / total;
  const pct = Math.round(ratio * 100);
  const label = ratio >= 0.65
    ? `🟢 ${pct}% buys` : ratio >= 0.55
    ? `🟡 ${pct}% buys` : ratio <= 0.35
    ? `🔴 ${pct}% buys (dump)` : `⚪ ${pct}% buys`;
  return { ratio, label, bullish: ratio >= 0.55 };
}

// Raw buy/sell counts + derived supply for the signal card (paired with _buyPressure).
function _buySellSupply(pair) {
  const t = (pair && pair.txns) || {};
  const h1B = Number(t.h1 && t.h1.buys) || 0;
  const h1S = Number(t.h1 && t.h1.sells) || 0;
  const m5B = Number(t.m5 && t.m5.buys) || 0;
  const m5S = Number(t.m5 && t.m5.sells) || 0;
  const buys = h1B + m5B;         // raw counts (h1 already contains most of m5; additive is fine for display)
  const sells = h1S + m5S;
  const totalTx = buys + sells;
  const ratio = totalTx > 0 ? buys / totalTx : 0.5;
  // Supply = FDV ÷ price (derived, no extra call). Guard against price=0/NaN.
  const fdv = Number(pair && (pair.fdv || pair.marketCap)) || 0;
  const price = Number(pair && pair.priceUsd) || 0;
  const supply = (fdv > 0 && price > 0) ? fdv / price : 0;
  return { buys, sells, ratio, supply };
}

// ── PUMP.FUN COIN DETAIL (free, no key) ───────────────────────────────────────
// Extra fields vs the list API: twitter, website, reply_count, last_reply,
// ath_market_cap, ath_market_cap_timestamp, is_banned, nsfw, created_timestamp.
// Fail-open: returns null if not found or network error.
async function _pumpDetail(mint) {
  if (!mint) return null;
  try {
    const r = await fetch(`https://frontend-api-v3.pump.fun/coins/${mint}`, {
      headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000)
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

// ── RAYDIUM POOL TVL + PRICE RANGE (free, no key) ────────────────────────────
// Provides: tvl, day/week/month volume, price min/max (volatility), fee APR.
// Only meaningful for Raydium pools (pump.fun graduates).
async function _raydiumPool(mint) {
  if (!mint) return null;
  try {
    const url = `https://api-v3.raydium.io/pools/info/mint?mint1=${mint}&poolType=all&poolSortField=liquidity&sortType=desc&pageSize=1&page=1`;
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return null;
    const j = await r.json();
    const pool = (j.data && j.data.data && j.data.data[0]) || (j.data && Array.isArray(j.data) && j.data[0]);
    if (!pool) return null;
    const d = pool.day || {}; const w = pool.week || {};
    return {
      tvl:      Number(pool.tvl) || 0,
      dayVol:   Number(d.volume) || 0,
      weekVol:  Number(w.volume) || 0,
      dayPriceMin: Number(d.priceMin) || 0,
      dayPriceMax: Number(d.priceMax) || 0,
      feeApr:   Number(d.feeApr) || 0,
      poolType: pool.type || '',
    };
  } catch (e) { return null; }
}

function _cfg() {
  const cc = core.getConfig();   // dashboard-editable filter params + feed toggles
  return {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    channel: process.env.TELEGRAM_CHANNEL || '',
    // Record-only mode: when no TELEGRAM_BOT_TOKEN is set (e.g. Render free tier),
    // still scan the DEX feeds and log calls to tg-calls.json so the Signals tab
    // stays live — but skip Telegram broadcasts. Force off with TG_RECORD_ONLY=0.
    recordOnly: !!((process.env.TG_RECORD_ONLY || '1') !== '0' && !process.env.TELEGRAM_BOT_TOKEN),
    chains: String(cc.chains || 'solana').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    // HARD FLOORS: $10K min liquidity + $5K min FDV — enforced for every poller feed.
    // Config can only raise these, never lower them below the hard floor.
    minLiq: Math.max(10000, Number(cc.minLiq) || 0),
    minVol24h: Number(cc.minVol24h) || 0,
    minFdv: Math.max(5000, Number(cc.minFdv) || 0),
    maxFdv: Number(cc.maxFdv) || 0,
    maxPer: Math.max(1, parseInt(cc.maxPer, 10) || 3),
    signals: cc.signals !== false,
    bonded: cc.bonded !== false,
    newpools: cc.newpools !== false,
    trending: cc.trending !== false,
    // DexScreener paid boosts — OFF by default (2026-10-11). The 683-call
    // backtest: boosted = 79% of slots, >=2x rate indistinguishable from
    // baseline (p=0.62), while trending/seed hit 47-62% (p<0.02). Its poller
    // also hard-fails on timeout spam. Re-enable: "boosted": true in tg-config.json.
    boosted: cc.boosted === true,
    rugFilter: cc.rugFilter !== false,
    rugMinScore: Number(cc.rugMinScore) || 60,
    minHolders: Number(cc.minHolders) || 40,
    minLiqPct: Number(cc.minLiqPct) || 3,
    bullishOnly: cc.bullishOnly !== false,
    // social requirements
    requireWebsite: cc.requireWebsite === true,
    requireTwitter: cc.requireTwitter === true,
    requireSocial: cc.requireSocial === true,
    requireLocked: cc.requireLocked === true,
    minSocialScore: Number(cc.minSocialScore) || 0,
    // holder/sniper requirements
    maxTop10Pct: Number(cc.maxTop10Pct) || 100,
    minTop10Pct: Number(cc.minTop10Pct) || 0,
    maxBundlerPct: Number(cc.maxBundlerPct) || 12,
    maxSnipersPct: Number(cc.maxSnipersPct) || 0,
    maxInsiders: Number(cc.maxInsiders) || 3,     // insider/sniper wallet COUNT cap (X consensus: 0-3)
    devMaxPct: Number(cc.devMaxPct) || 7,         // launch/dev wallet % of supply (Photon base: 5-7%)
    minVolM5: Number(cc.minVolM5) || 0,
    requireNoSnipers: cc.requireNoSnipers === true,
    requireNoBundlers: cc.requireNoBundlers === true,
    preBonding: cc.preBonding !== false,   // pre-bonding curve feed (pump.fun tokens approaching graduation)
    helius: cc.helius !== false,           // Helius DAS fresh-mint scan (needs HELIUS_RPC_URL / HELIUS_API_KEY)
    brain: cc.brain !== false,             // brain-grounded insight line on signal cards (needs BRAIN_URL reachable)
    // poll cadences (env-tunable) — balanced for free tier rate limits
    interval: Math.max(120000, parseInt(process.env.TG_SIGNALS_INTERVAL || '300000', 10) || 300000),      // 5 min default (DexScreener: ~60 req/min free)
    bondedInterval: Math.max(60000, parseInt(process.env.TG_BONDED_INTERVAL || '120000', 10) || 120000), // 2 min default (pump.fun: generous)
    geckoInterval: Math.max(120000, parseInt(process.env.TG_GECKO_INTERVAL || '180000', 10) || 180000),  // 3 min default (GeckoTerminal: generous)
  };
}
// FDV gate — weekend/weekday-aware min, hard max cap
// Weekend: floor drops to $1K (post-grad dip recoveries win at 45% on weekends)
// Weekday non-peak: floor rises to $15K (5K-15K weekday = 0% win rate in ZEROX data)
// HARD CAP at $2M for trending (tighter than bonded); reject pump-bait coins
const HARD_FDV_CAP = 5000000;  // $5M absolute ceiling
const HARD_FDV_CAP_MAX = HARD_FDV_CAP;  // alias — used by validator/audit endpoint
const HARD_FDV_CAP_TRENDING = 2000000;  // $2M for trending (tighter filter)
const RUG_MIN_SCORE = 60;               // default cfg.rugMinScore floor (matches _cfg() default)
const AGE_GATE_SECONDS = 300;           // matches _passesAgeGate's 5-minute minimum (product spec 2026-10-12)
const MULTIPLIER_CAP_DISCOVERY = 3;     // matches _passesMultiplierGate's 3x cap
const LP_LOCK_PERCENT_MINIMUM = 80;     // matches _lpLockedOk's 80% requirement
const BUNDLE_MAX_PERCENT = 12;          // matches _cfg() default maxBundlerPct
function _passesFdv(cfg, fdv) {
  if (fdv >= HARD_FDV_CAP) return false;  // reject established coins >= $5M
  const effMin = _effectiveMinFdv(cfg);
  if (effMin && fdv < effMin) return false;
  if (cfg.maxFdv && fdv > cfg.maxFdv) return false;
  return true;
}
// over the max-mcap cap? allowed only if it's a premium-safety coin (fits all params)
function _overCap(cfg, fdv, rs) { return cfg.maxFdv && fdv > cfg.maxFdv && !(rs && rs.checked && rs.score >= 80); }
// liquidity must "match" the token — at least minLiqPct% of mcap (thin book vs big mcap = red flag)
function _liqMatches(cfg, liq, fdv) { if (!fdv || !cfg.minLiqPct) return true; return (Number(liq) || 0) >= (cfg.minLiqPct / 100) * fdv; }
// Multiplier gate — reject coins that have already gone 3x+ from discovery (prevents NEMNEM/trumpcat/cats rug-bait)
// Uses coin-tracker baseline: if curFdv / entryFdv > 3, the coin has already pumped significantly
function _passesMultiplierGate(curFdv, entryFdv) {
  if (!curFdv || !entryFdv || curFdv <= 0 || entryFdv <= 0) return true;  // no data = allow
  const mult = curFdv / entryFdv;
  return mult <= 3;  // reject if already 3x+
}
// Age gate — reject tokens created < 5 minutes ago (product spec 2026-10-12:
// the first minutes of a pool are the most rug-dense window, and a signal
// channel subscriber needs 1-2 minutes just to open the chart)
function _passesAgeGate(createdAtMs) {
  if (!createdAtMs || createdAtMs <= 0) return true;  // no timestamp = allow
  const ageMs = Date.now() - createdAtMs;
  return ageMs >= 300000;  // require at least 5 minutes old
}
// holders gate — must clear the minimum when we have the data
function _holdersOk(cfg, rs) { return !(rs && rs.checked && rs.holders && rs.holders < cfg.minHolders); }
// top10 concentration gate — must be under the max
function _top10Ok(cfg, rs) { return !(rs && rs.checked && rs.top10Pct && cfg.maxTop10Pct && rs.top10Pct > cfg.maxTop10Pct); }
// locked LP gate — LP must be ≥80% locked (with grace: new pools re-checked next cycle)
function _lpLockedOk(cfg, rs) {
  if (!cfg.requireLocked) return true;
  if (!rs || !rs.checked) return false;   // no data = reject
  return rs.lp >= 80;
}
// BIG-bundler gate — a small bundle is fine, but a bundle holding more than
// maxBundlerPct (default 12%) of supply will dump. Reject only the big ones.
function _bundlersOk(cfg, rs) {
  if (!rs || !rs.checked || !cfg.maxBundlerPct) return true;
  return !(rs.hasBundlers && (rs.bundlePct || 0) > cfg.maxBundlerPct);
}
// sniper/bundler gate — reject if snipers+bundlers combined ≥ 10% of holders,
// or if the insider-wallet COUNT exceeds maxInsiders (X consensus: 0-3).
function _snipersOk(cfg, rs) {
  if (!rs || !rs.checked) return true;  // fail-open if no data
  if (cfg.maxInsiders && rs.insiders != null && rs.insiders > cfg.maxInsiders) return false;
  if (!cfg.maxSnipersPct) return true;
  const total = rs.holders || 100;
  const bad = (rs.hasSnipers ? 1 : 0) + (rs.hasBundlers ? 1 : 0);
  const pct = total > 0 ? (bad / total * 100) : 0;
  return pct < cfg.maxSnipersPct;
}

// dev/launch-wallet concentration gate (spec 2026-10-12: dev ≤ 5-7%, Photon
// popular base 0-7%). A launch wallet holding more than devMaxPct % of supply
// can dump the book at will — hard reject. Fail-open when no holder data.
function _devOk(cfg, rs) {
  try {
    const lw = wallets.analyzeLaunchWallet((rs && rs.topHolders) || [], rs);
    if (lw && lw.pct > (Number(cfg.devMaxPct) || 7)) return false;
  } catch (e) {}
  return true;
}

// ── GOPLUS SECURITY (Solana, free, no key) ────────────────────────────────────
// Detects: mintable supply, sell tax (honeypot), hidden owner, transfer pause.
// Fail-open: brand-new tokens may not be indexed yet → no-op, don't block.
// Returns { ok, mintable, sellTax, buyTax, hiddenOwner, pausable, label }
async function _goplusCheck(mint) {
  const CLEAN = { ok: true, mintable: false, sellTax: 0, buyTax: 0, hiddenOwner: false, pausable: false, label: '' };
  if (!mint) return CLEAN;
  try {
    const r = await fetch(`https://api.gopluslabs.io/api/v1/token_security/solana?contract_addresses=${mint}`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return CLEAN;
    const j = await r.json();
    const d = j && j.result && (j.result[mint] || j.result[mint.toLowerCase()]);
    if (!d) return CLEAN;
    const mintable = d.is_mintable === '1';
    const sellTax = Math.round(Number(d.sell_tax || 0) * 100);   // 0.05 → 5%
    const buyTax = Math.round(Number(d.buy_tax || 0) * 100);
    const hiddenOwner = d.hidden_owner === '1' || d.can_take_back_ownership === '1';
    const pausable = d.transfer_pausable === '1';
    const flags = [];
    if (mintable)    flags.push('⚠️ MINTABLE');
    if (sellTax > 5) flags.push(`⚠️ SELL TAX ${sellTax}%`);
    if (buyTax > 5)  flags.push(`⚠️ BUY TAX ${buyTax}%`);
    if (hiddenOwner) flags.push('⚠️ HIDDEN OWNER');
    if (pausable)    flags.push('⚠️ PAUSABLE');
    const isRisky = mintable || sellTax > 10 || hiddenOwner || pausable;
    return { ok: !isRisky, mintable, sellTax, buyTax, hiddenOwner, pausable, label: flags.join('  ') };
  } catch (e) { return CLEAN; }
}

// rugcheck.xyz (Solana only, free) — safety gate + label. Returns {risky, label, checked}.
// Fail-open: if the API errors/rate-limits, we DON'T block the call (checked=false).
async function _rugCheck(mint) {
  if (!mint) return { risky: false, label: '', checked: false };
  try {
    const r = await fetch('https://api.rugcheck.xyz/v1/tokens/' + mint + '/report/summary', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return { risky: false, label: '', checked: false };
    const j = await r.json();
    const risks = (j && j.risks) || [];
    const danger = risks.some(x => String(x.level || '').toLowerCase() === 'danger');
    const score = (j && (j.score_normalised != null ? j.score_normalised : j.score));
    const top = risks.slice(0, 2).map(x => x.name).filter(Boolean).join(', ');
    const label = danger
      ? `⚠️ <b>RUGCHECK: HIGH RISK</b>${top ? ' — ' + _esc(top) : ''}`
      : `🛡 RugCheck: ${score != null ? 'score ' + _esc(String(score)) : 'no major flags'}`;
    return { risky: danger, label, checked: true, score };
  } catch (e) { return { risky: false, label: '', checked: false }; }
}
// extract a Solana mint from a GeckoTerminal base_token id like "solana_<mint>"
function _mintFromGecko(p) { try { const id = p.relationships && p.relationships.base_token && p.relationships.base_token.data && p.relationships.base_token.data.id; if (id && id.startsWith('solana_')) return id.slice(7); } catch (e) {} return null; }

// ── HOLDER CONVICTION SCORE (0-100) — separate bullish signal dimension ──────
// Evaluates: holder count, whale conviction, distribution quality, whale stability
// High scores = strong holder base with conviction = more bullish
function _holderConvictionScore(topHolders, totalHolders, cfg) {
  const th = topHolders || [];
  const result = { score: 0, label: '', signals: [] };

  // ── SIGNAL 1: HOLDER COUNT (0-25 pts) ──────────────────────────────────
  const hc = totalHolders || th.length;
  let holderPts = 0;
  if (hc >= 200) holderPts = 25;
  else if (hc >= 100) holderPts = 20;
  else if (hc >= 50) holderPts = 15;
  else if (hc >= 20) holderPts = 10;
  else if (hc >= 10) holderPts = 5;
  result.score += holderPts;
  if (hc >= 100) result.signals.push('👥 ' + hc + ' holders');

  // ── SIGNAL 2: WHALE CONVICTION (0-30 pts) ─────────────────────────────
  // Large single holder = early believer with skin in the game
  const topHolder = th[0] || {};
  const topPct = Number(topHolder.pct) || 0;
  let whalePts = 0;
  if (topPct >= 50) { whalePts = 30; result.signals.push('🐋 whale ' + topPct.toFixed(1) + '%'); }
  else if (topPct >= 30) { whalePts = 20; result.signals.push('🐋 whale ' + topPct.toFixed(1) + '%'); }
  else if (topPct >= 15) { whalePts = 10; result.signals.push('🐋 whale ' + topPct.toFixed(1) + '%'); }
  result.score += whalePts;

  // ── SIGNAL 3: HOLDER DISTRIBUTION (0-25 pts) ──────────────────────────
  // Even spread = healthier token ecosystem
  const top10Pct = th.slice(0, 10).reduce((sum, h) => sum + (Number(h.pct) || 0), 0);
  let distPts = 0;
  if (top10Pct < 70) distPts = 25;
  else if (top10Pct < 85) distPts = 15;
  else distPts = 5;
  result.score += distPts;
  result.signals.push('📊 top10 ' + top10Pct.toFixed(1) + '%');

  // ── SIGNAL 4: WHALE STABILITY (0-20 pts) ──────────────────────────────
  // Clean/round amounts = real holders; bot-like amounts = dump risk
  const amounts = th.slice(0, 10).map(h => Number(h.amount) || 0).filter(a => a > 0);
  let stableWhales = 0;
  for (const amt of amounts) {
    // Real holders tend to have round-ish amounts (not exact bot multiples)
    const isRound = amt % 1000000 === 0 || amt % 500000 === 0 || amt % 100000 === 0;
    const isBot = amounts.filter(a => Math.abs(a - amt) / Math.max(amt, 1) < 0.05).length >= 3;
    if (isRound && !isBot) stableWhales++;
  }
  let stablePts = 0;
  if (stableWhales >= 5) stablePts = 20;
  else if (stableWhales >= 3) stablePts = 15;
  else if (stableWhales >= 1) stablePts = 10;
  result.score += stablePts;
  if (stableWhales >= 3) result.signals.push('💎 ' + stableWhales + ' stable whales');

  result.score = Math.min(100, result.score);
  result.label = result.signals.length ? result.signals.join(' · ') : '';
  return result;
}

// ── RUG SCORE (Solana, rugcheck.xyz full report) — 0..100 ─────────────────────
// Owner params: LP must be 100% locked; top holder < 30% (unless LP locked);
// danger/warn flags penalise. Borderline coins still pass but score lower.
// Fail-open: if the API errors, return a neutral score so good calls aren't lost.
// SNIPER/BUNDLER DETECTION: top10 concentration, insider flags, similar amounts
async function _rugScore(mint) {
  if (!mint) return { checked: false, score: 0, label: '', top10Pct: 0, hasSnipers: false, hasBundlers: false };
  try {
    const r = await fetch('https://api.rugcheck.xyz/v1/tokens/' + mint + '/report', { signal: AbortSignal.timeout(9000) });
    if (!r.ok) return { checked: false, score: 0, label: '', top10Pct: 0, hasSnipers: false, hasBundlers: false };
    const j = await r.json();
    let score = 100; const notes = [];
    // LP locked %
    let lp = 0;
    try { const m = (j.markets || [])[0]; const L = m && m.lp; lp = Number((L && (L.lpLockedPct != null ? L.lpLockedPct : L.lpLocked)) || 0); } catch (e) {}
    if (lp >= 99) notes.push('🔒 LP 100%');
    else if (lp >= 50) { score -= 25; notes.push('🔓 LP ' + lp.toFixed(0) + '%'); }
    else { score -= 55; notes.push('🔓 LP unlocked'); }
    // top holder concentration — CRITICAL for anti-sniper
    let topPct = 0;
    let top10Pct = 0;
    let hasSnipers = false;
    let hasBundlers = false;
    let bundlePct = 0;        // combined supply % held by a detected bundle cluster
    let lockedHeldPct = 0;    // % of top holders that are LP/lock/burn (NOT dumping whales)
    let insiders = 0;
    try {
      const th = j.topHolders || [];
      // Lock/burn/LP holders aren't whales that dump. A project that BURNS or LOCKS a big
      // chunk of supply shows up as "high top-holder concentration" but is actually safer.
      // Exclude those from the concentration metrics so they don't trip the whale gate.
      const BURN_RE = /1nc1nerator|^1{20,}$|dead0000|burn/i;
      const LOCK_RE = /lp|amm|pool|lock|burn|vault|market|escrow|stream|raydium|meteora|orca/i;
      const isLocked = (h) => { const o = String(h.owner || h.address || ''); return BURN_RE.test(o) || LOCK_RE.test(o); };
      insiders = th.filter(h => h.insider).length;
      const ranked = th.slice(0, 10);
      lockedHeldPct = ranked.filter(isLocked).reduce((s, h) => s + (Number(h.pct) || 0), 0);
      top10Pct = ranked.filter(h => !isLocked(h)).reduce((s, h) => s + (Number(h.pct) || 0), 0);
      // Bundler detection over REAL (non-lock) holders: a cluster of ≥3 near-equal amounts
      // = a bundle. Sum their supply % → bundlePct. Small bundles are fine; big ones dump.
      const real = th.filter(h => !isLocked(h)).slice(0, 12)
        .map(h => ({ amt: Number(h.amount) || 0, pct: Number(h.pct) || 0 })).filter(a => a.amt > 0)
        .sort((a, b) => b.amt - a.amt);
      if (real.length >= 3) {
        const bundle = new Set();
        for (let i = 0; i < real.length - 1; i++) {
          const ratio = real[i].amt > 0 ? real[i + 1].amt / real[i].amt : 0;
          if (ratio > 0.85 && ratio < 1.15) { bundle.add(i); bundle.add(i + 1); }
        }
        if (bundle.size >= 3) { hasBundlers = true; bundlePct = [...bundle].reduce((s, i) => s + real[i].pct, 0); }
      }
      hasSnipers = insiders > 0;
      const nonLp = th.filter(h => !isLocked(h) && !h.insider);
      topPct = (nonLp[0] && Number(nonLp[0].pct)) || 0;
    } catch (e) {}
    if (topPct > 30) { score -= (lp >= 99 ? 8 : 25); notes.push('🐋 top ' + topPct.toFixed(0) + '%'); }
    if (top10Pct > 50) { score -= 15; notes.push('👥 top10 ' + top10Pct.toFixed(0) + '%'); }
    if (hasSnipers) { score -= 10; notes.push('🔫 ' + insiders + ' insider(s)'); }
    if (hasBundlers) { score -= (bundlePct > 12 ? 20 : 8); notes.push('📦 bundle ' + bundlePct.toFixed(0) + '%'); }
    if (lockedHeldPct >= 10) notes.push('🔐 ' + lockedHeldPct.toFixed(0) + '% locked/burned');
    // holders — must have some
    let holders = Number(j.totalHolders || (j.token && j.token.holders) || 0);
    if (holders) { notes.push('👥 ' + holders); if (holders < 40) score -= 30; }
    // risk flags
    const risks = j.risks || [];
    const danger = risks.filter(x => String(x.level || '').toLowerCase() === 'danger').length;
    const warn = risks.filter(x => String(x.level || '').toLowerCase() === 'warn').length;
    score -= danger * 25 + warn * 8;
    score = Math.max(0, Math.min(100, Math.round(score)));
    const badge = score >= 80 ? '🟢' : score >= 50 ? '🟡' : '🔴';
    // compute holder conviction score (separate bullish signal)
    const conviction = _holderConvictionScore(j.topHolders || [], holders, {});
    return { checked: true, score, lp, topPct, top10Pct, holders, hasSnipers, hasBundlers, bundlePct, lockedHeldPct, insiders,
      conviction: conviction.score, convictionLabel: conviction.label, convictionSignals: conviction.signals,
      risks: risks,
      // wallet-grade data: trimmed top holders (owner wallet + pct + uiAmount + insider).
      // Feeds the Pro-Signals Wallet Intelligence panel + fixes the _holderConvictionScore
      // call that was receiving [] (the rug report already had these).
      topHolders: (j.topHolders || []).slice(0, 20).map(h => ({
        owner: String(h.owner || h.address || '').slice(0, 64),
        pct: Math.round((Number(h.pct) || 0) * 100) / 100,
        uiAmount: Number(h.uiAmount) || 0,
        insider: !!h.insider,
      })),
      label: `🛡 Safety ${badge} <b>${score}/100</b>${notes.length ? '  ·  ' + notes.join(' ') : ''}` };
  } catch (e) { return { checked: false, score: 0, label: '', top10Pct: 0, hasSnipers: false, hasBundlers: false }; }
}

// ── SOCIAL SCORE (website, X, TG, Discord, Instagram, locked) — 0..10 ────────
// Returns { score, has, label } where has = { website, twitter, telegram, discord, instagram, locked }
// Enriched from: pump.fun coin data, DexScreener pair.info (socials + websites), rugcheck LP lock
async function _socialScore(pumpData, mint, pairData) {
  const has = { website: false, twitter: false, telegram: false, discord: false, instagram: false, locked: false };
  let score = 0;
  if (pumpData) {
    if (pumpData.website) { has.website = true; score += 2; }
    if (pumpData.twitter) { has.twitter = true; score += 2; }
    if (pumpData.telegram) { has.telegram = true; score += 1; }
    if (pumpData.discord) { has.discord = true; score += 1; }
  }
  // Enrich from DexScreener pair.info (covers bonded tokens + tokens with DexScreener profiles)
  if (pairData) {
    const pairSocials = (pairData.info && pairData.info.socials) || [];
    const pairWebsites = (pairData.info && pairData.info.websites) || [];
    if (!has.website && pairWebsites.some(w => w && w.url)) { has.website = true; score += 2; }
    for (const s of pairSocials) {
      const t = String(s && s.type || '').toLowerCase();
      if (!has.twitter && (t === 'twitter' || t === 'x')) { has.twitter = true; score += 2; }
      else if (!has.telegram && t === 'telegram') { has.telegram = true; score += 1; }
      else if (!has.discord && t === 'discord') { has.discord = true; score += 1; }
      else if (!has.instagram && t === 'instagram') { has.instagram = true; score += 1; }
    }
  }
  // Check locked supply via rugcheck if we have mint
  if (mint && !has.locked) {
    try {
      const r = await fetch('https://api.rugcheck.xyz/v1/tokens/' + mint + '/report/summary', { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const j = await r.json();
        const m = (j.markets || [])[0];
        const lp = m && m.lp;
        const lockedPct = Number((lp && (lp.lpLockedPct != null ? lp.lpLockedPct : lp.lpLocked)) || 0);
        if (lockedPct >= 50) { has.locked = true; score += 2; }
        else if (lockedPct >= 25) { score += 1; }
        has.lockedPct = lockedPct;
      }
    } catch (e) {}
  }
  const tags = [];
  if (has.website) tags.push('🌐');
  if (has.twitter) tags.push('𝕏');
  if (has.telegram) tags.push('📱');
  if (has.discord) tags.push('💬');
  if (has.instagram) tags.push('📸');
  if (has.locked) tags.push('🔒');
  const label = tags.length ? tags.join(' ') : '';
  return { score, has, label };
}

function _passesSocial(cfg, social) {
  if (!social) return true;  // fail-open if no social data
  if (cfg.requireWebsite && !social.has.website) return false;
  if (cfg.requireTwitter && !social.has.twitter) return false;
  if (cfg.requireSocial && social.score < 3) return false;
  if (cfg.requireLocked && !social.has.locked) return false;
  if (cfg.minSocialScore && social.score < cfg.minSocialScore) return false;
  return true;
}

function _fmtUsd(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + v.toFixed(2);
}

// escape for Telegram HTML parse mode
function _esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// ── BRAIN-GROUNDED INSIGHT ────────────────────────────────────────────────
// Pulls ONE relevant knowledge hit from the SHADDAI brain (BRAIN_URL, default
// http://localhost:8787) for a signal, chosen by the token's actual metrics
// ("angle"). Renders a short attributed line on the card so subscribers get
// on-topic context, not generic filler. FAIL-OPEN: any error, timeout, low
// score, or off-topic hit → null (card posts normally without the line).
const _BRAIN_TIMEOUT_MS = 4000;
const _BRAIN_MIN_SCORE = 0.24;
const _BRAIN_KEYWORDS = /\b(crypto|token|liquidity|risk|volume|rug|scam|market|holder|whale|pump|trade|trading|price|chart|capital|invest|fund|profit|loss|protocol|dex|pool|curve|bond|mint|supply|honeypot|momentum|breakout|signal|buy|sell|position|money|sell)\b/i;
// auto-generated / junk titles like ". - fpN5vkPQq_k" (no real title) — not worth quoting
const _BRAIN_BAD_TITLE = /^[\s.\-–—]*$|\.?\s*[-–—]\s*[A-Za-z0-9_-]{8,}\s*$/;

function _brainAngle(ctx) {
  if (!ctx) return 'discipline';
  if (ctx.source === 'pre_bonding') return 'pre_bond';
  if (ctx.boosted) return 'boost';
  if (ctx.top10Pct != null && ctx.top10Pct >= 40) return 'concentration';
  if (ctx.liqPct != null && ctx.liqPct > 0 && ctx.liqPct < 5) return 'liquidity';
  if (ctx.fdv != null && ctx.fdv > 0 && ctx.fdv < 15000) return 'micro';
  if (ctx.volAccel) return 'momentum';
  return 'discipline';
}

const _BRAIN_ANGLES = {
  liquidity:     'how to assess token liquidity depth, why low liquidity relative to market cap increases dump risk',
  concentration: 'top holders whales concentrated supply whale dumps price risk token distribution',
  momentum:      'volume momentum breakout confirmation, accelerating volume, early entry timing in trading',
  boost:         'paid promotion of a crypto token, dexscreener boost, scam or real signal, evaluating paid marketing',
  micro:         'micro cap token fundamental analysis, tokenomics, high risk high reward, position sizing',
  pre_bond:      'pump fun bonding curve graduation mechanics, what happens after a token graduates',
  discipline:    'trading discipline, position sizing, risk management, protect capital',
};

async function _brainInsight(ctx) {
  try {
    if (_cfg().brain === false) return null;
    const angle = _brainAngle(ctx);
    const q = _BRAIN_ANGLES[angle] || _BRAIN_ANGLES.discipline;
    const r = await fetch(`${process.env.BRAIN_URL || 'http://localhost:8787'}/api/search?q=${encodeURIComponent(q)}&k=4`, { signal: AbortSignal.timeout(_BRAIN_TIMEOUT_MS) });
    if (!r.ok) return null;
    const d = await r.json();
    for (const hit of (d.results || []).slice(0, 4)) {
      if (!hit || !hit.text) continue;
      if (Number(hit.score) < _BRAIN_MIN_SCORE) continue;
      const snip = String(hit.text).replace(/\s+/g, ' ').trim();
      const title = String(hit.title || '').replace(/\s+/g, ' ').trim();
      if (!_BRAIN_KEYWORDS.test(snip + ' ' + title)) continue;   // drop vector noise (off-topic hits)
      if (_BRAIN_BAD_TITLE.test(title)) continue;                // drop ". - videoId" junk titles
      const cut = _sentenceCut(snip, 120);
      return `\n🧠 <b>BRAIN</b> <i>${_esc(title.slice(0, 60))}</i> — ${_esc(cut)}${cut.length < snip.length ? '…' : ''}`;
    }
    return null;
  } catch (e) { return null; }
}
// cut a snippet at the nearest sentence boundary within `max` chars (cleaner than a hard slice)
function _sentenceCut(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const b = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '), cut.lastIndexOf(', '));
  return b > 40 ? cut.slice(0, b + 1) : cut;
}

async function _send(cfg, html) {
  try {
    const r = await fetch(TG_API(cfg.token, 'sendMessage'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.channel, text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    if (!r.ok) { const t = await r.text().catch(() => ''); console.warn('[tg-signals] send failed', r.status, t.slice(0, 160)); return false; }
    return true;
  } catch (e) { console.warn('[tg-signals] send error', e && e.message); return false; }
}

// clean 24h change chip — just a dot + %, no cheesy labels
function _chgStr(pct) {
  if (pct == null || pct === '') return '';
  const v = Number(pct); if (!isFinite(v)) return '';
  const e = v >= 100 ? '🔥' : v > 0 ? '🟢' : v === 0 ? '⚪' : '🔴';
  return e + ' ' + (v >= 0 ? '+' : '') + v.toFixed(0) + '%';
}
function _ageStr(ms) {
  if (!ms || ms < 0) return '';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return '<1m';
  if (mins < 60) return mins + 'm';
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs + 'h' + (mins % 60 ? (mins % 60) + 'm' : '');
  const days = Math.floor(hrs / 24);
  return days + 'd' + (hrs % 24 ? (hrs % 24) + 'h' : '');
}

function _fmtPrice(n) {
  if (!n || !isFinite(n)) return '';
  if (n >= 1000) return '$' + n.toLocaleString('en', { maximumFractionDigits: 2 });
  if (n >= 1) return '$' + n.toFixed(4);
  if (n >= 0.01) return '$' + n.toFixed(6);
  const decs = Math.min(Math.max(2 - Math.floor(Math.log10(n)), 4), 12);
  return '$' + n.toFixed(decs);
}

function _signalCard(chain, pair, socialLabel) {
  const b = pair.baseToken || {};
  const sym = _esc(b.symbol || 'TOKEN');
  const nm = _esc(b.name || '');
  const liqNum = Number(pair.liquidity && pair.liquidity.usd) || 0;
  const fdvNum = Number(pair.fdv || pair.marketCap) || 0;
  const volNum = Number(pair.volume && pair.volume.h24) || 0;
  const vol1hNum = Number(pair.volume && pair.volume.h1) || 0;
  const liqPct = fdvNum > 0 ? (liqNum / fdvNum * 100) : 0;
  const volLiq = liqNum > 0 ? volNum / liqNum : 0;
  const liqTag = liqPct >= 10 ? '🟢' : liqPct >= 5 ? '🟡' : '🔴';
  const volTag = volLiq > 10 ? '🟢' : volLiq > 3 ? '🟡' : '⚪';
  const chg24 = _chgStr(pair.priceChange && pair.priceChange.h24);
  const chg1h = _chgStr(pair.priceChange && pair.priceChange.h1);
  const price = pair.priceUsd ? _esc(_fmtPrice(Number(pair.priceUsd))) : '';
  const age = pair.pairCreatedAt ? _ageStr(Date.now() - pair.pairCreatedAt) : '';
  const boost = _boostInfo(b.address || '');
  const chainLabel = chain === 'solana' ? '◎ SOL' : chain === 'ethereum' ? 'Ξ ETH' : chain === 'bsc' ? '⬡ BSC' : _esc(chain.toUpperCase());
  const venueLabel = pair.dexId ? _esc(pair.dexId.replace(/-/g, ' ').toUpperCase()) : '';
  const title = nm && nm.toLowerCase() !== sym.toLowerCase()
    ? `⚡ <b>$${sym}</b>  <i>${nm}</i>`
    : `⚡ <b>$${sym}</b>`;
  const metaParts = [chainLabel];
  if (venueLabel) metaParts.push(venueLabel);
  if (age) metaParts.push('⏱ ' + age);
  if (chg24) metaParts.push(chg24);
  if (chg1h) metaParts.push('1h ' + chg1h);
  if (socialLabel) metaParts.push(socialLabel);
  let out = title + '\n' + metaParts.join('  ·  ') + '\n';
  if (boost && boost.amount > 0) out += `\n🚀 <b>BOOSTED</b> — ${boost.amount} DexScreener credits\n`;
  out += `\n━━ 📊 MARKET ━━\n`;
  out += `💰 MCap   <b>${_fmtUsd(fdvNum)}</b>\n`;
  out += `💧 Liq    <b>${_fmtUsd(liqNum)}</b>  ${liqTag} ${liqPct >= 1 ? liqPct.toFixed(0) : liqPct.toFixed(1)}% of MC\n`;
  out += `📈 Vol    <b>${_fmtUsd(volNum)}</b> 24h  /  <b>${_fmtUsd(vol1hNum)}</b> 1h\n`;
  out += `${volTag} Vol/Liq <b>${volLiq.toFixed(1)}x</b>`;
  if (price) out += `   💵 <b>${price}</b>`;
  return out;
}

const _profileMap = new Map();   // tokenAddress → {icon, description, links, cto, hasDescription}
const DS_PROFILES = 'https://api.dexscreener.com/token-profiles/latest/v1';

// Build the SHADDAI Labs branded signal card PNG (crisp text over the 6h FLUX bg).
// Uses only data already in scope at broadcast time — pair (price/mc/vol/liq/supply/age),
// rs (rugScore: top10%, holders, insiders=fresh wallets, bundlers, score), social.
async function _signalCardImage(chain, pair, rs, social, _extra) {
  try {
    const b = pair.baseToken || {};
    const fdv = Number(pair.fdv || pair.marketCap) || 0;
    const priceUsd = Number(pair.priceUsd) || 0;
    const enriched = {
      symbol: b.symbol || 'TOKEN',
      name: b.name || '',
      imageUrl: (pair.info && pair.info.imageUrl) || null,
      priceUsd,
      mc: fdv,
      volume24h: Number(pair.volume && pair.volume.h24) || 0,
      volume1h: Number(pair.volume && pair.volume.h1) || 0,
      liq: Number(pair.liquidity && pair.liquidity.usd) || 0,
      supply: (_extra && _extra.supply) || null,
      chg1h: pair.priceChange && pair.priceChange.h1 != null ? Number(pair.priceChange.h1) : null,
      chg24h: pair.priceChange && pair.priceChange.h24 != null ? Number(pair.priceChange.h24) : null,
      ageMs: pair.pairCreatedAt ? (Date.now() - pair.pairCreatedAt) : null,
      top10Pct: rs && rs.top10Pct,
      topPct: rs && rs.topPct,
      holders: rs && rs.holders,
      freshWallets: rs && rs.insiders,
      bundlers: !!(rs && rs.hasBundlers),
      snipers: !!(rs && rs.hasSnipers),
      bundlePct: rs && rs.bundlePct,
      lpPct: rs && rs.lp,
      rugScore: rs && rs.score,
      dexPaid: !!(pair && pair.info && pair.info.isBought),
      buySell: (_extra && _extra.buySell) || null,
      chg5m: pair.priceChange && pair.priceChange.h5 != null ? Number(pair.priceChange.h5) : null,
      rank: (_extra && _extra.rank) || 0,
      boostAmount: (_boostInfo(b.address || '') || {}).amount || 0,
      socials: social && social.has,
      dexId: pair.dexId,
      chain,
    };
    const bg = brandBg.current();
    return await callCard.renderSignalCard(enriched, { background: bg });
  } catch (e) { return null; }
}
async function _refreshProfiles() {
  try {
    const r = await fetch(DS_PROFILES);
    if (!r.ok) return;
    const items = await r.json();
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (item && item.tokenAddress) {
        _profileMap.set(item.tokenAddress, {
          icon: item.icon || '',
          header: item.header || '',
          description: item.description || '',
          links: item.links || [],
          cto: !!item.cto,
          hasDescription: !!(item.description && item.description.length > 5),
        });
      }
    }
  } catch (e) {}
}

async function _pollOnce() {
  const cfg = _cfg();
  if ((!cfg.token && !cfg.recordOnly) || !cfg.signals) return;   // disabled or trending feed toggled off
  // Refresh profiles in parallel (free data — enhances images + social data)
  _refreshProfiles().catch(() => {});
  let boosts;
  try {
    const r = await fetch(DS_BOOSTS_TOP);   // TREND feed = top of DexScreener right now
    if (!r.ok) return;
    boosts = await r.json();
  } catch (e) { return; }
  if (!Array.isArray(boosts)) return;
  // Rank = position in DexScreener's top list at call time. Only the top 25 count as
  // "trending"; past that it's just a boosted token and _pollBoosts' job.
  const _rankOf = new Map();
  boosts.slice(0, 25).forEach((it, i) => { if (it && it.tokenAddress) _rankOf.set(it.tokenAddress, i + 1); });
  boosts = boosts.slice(0, 25);
  // populate boost map — every boosted token gets tracked (for cards + PnL)
  for (const item of boosts) {
    if (item && item.tokenAddress) {
      _boostMap.set(item.tokenAddress, {
        amount: Number(item.amount) || 0,
        totalAmount: Number(item.totalAmount) || 0,
        description: item.description || '',
        icon: item.icon || '',
        links: item.links || [],
      });
    }
  }
  // First poll seeds only tokens already alerted (persistent file-based dedup).
  // Previously seeded ALL boosts which killed legitimate new boosts on every Render deploy.
  // Now only tokens in tg-alerted.json (already posted) are seeded — fresh boosts still fire.
  if (!_trendSeeded) {
    for (const item of boosts) {
      if (item && item.tokenAddress && core.wasAlerted(item.tokenAddress)) {
        _seen.add(item.tokenAddress);
      }
    }
    _trendSeeded = true;
    // Don't return — fall through so this poll cycle can still call fresh boosts
  }

  // Peak hours (20-21h,14h UTC = 33-37% win rate): allow up to +3 extra calls. Dead: cap 1. Weekend: +3.
  const _effMaxPer = _isDeadHour() ? 1 : (_isPeakHour() ? Math.min(cfg.maxPer + 3, 10) : _isWeekend() ? Math.min(cfg.maxPer + 3, 10) : cfg.maxPer);
  let posted = 0, enrich = 0;
  for (const item of boosts) {
    if (posted >= _effMaxPer) break;
    if (enrich >= _ENRICH_CAP) break;              // rate safety: cap token-detail fetches per poll
    const chain = String(item.chainId || '').toLowerCase();
    const addr = item.tokenAddress;
    if (!addr || !cfg.chains.includes(chain)) continue;
    if (_seen.has(addr)) continue;

    // enrich → best pair for this token
    let pair = null;
    enrich++;
    try {
      const r = await fetch(DS_TOKEN(chain, addr));
      if (!r.ok) continue;
      const j = await r.json();
      const pairs = (j && j.pairs) || [];
      pair = pairs.filter(p => (p.liquidity && p.liquidity.usd || 0) >= cfg.minLiq
                            && (p.volume && p.volume.h24 || 0) >= cfg.minVol24h
                            && _passesFdv(cfg, p.fdv || p.marketCap || 0)
                            && (Number(p.fdv || p.marketCap || 0) <= HARD_FDV_CAP_TRENDING)
                            && !_BAD_VENUES.has(p.dexId)
                            && (!cfg.minVolM5 || (p.volume && p.volume.m5 || 0) >= cfg.minVolM5))
                  .sort((a, b) => (b.liquidity.usd || 0) - (a.liquidity.usd || 0))[0];
    } catch (e) { continue; }
    if (!pair) { _seen.add(addr); continue; }   // mark seen even if below threshold (don't recheck forever)
    if (cfg.bullishOnly && pair.priceChange && Number(pair.priceChange.h24) < -10) { _seen.add(addr); continue; }   // skip bearish (funnel)
    // DUMP REJECTION — the #1 bad-call source. If on-chain txs show clear net
    // selling (< 35% buys), the dump already started; calling it is a losing entry.
    // This is what separated winners (called during accumulation) from losers in the corpus.
    {
      const _bps = _buySellSupply(pair);
      if (_bps.buys + _bps.sells >= 5 && _bps.ratio < 0.35) { _logReject('dumping', pair.baseToken && pair.baseToken.symbol, Number(pair.fdv || pair.marketCap || 0), { buysPct: Math.round(_bps.ratio * 100) }, addr); _seen.add(addr); continue; }
    }
    if (core.wasAlerted(addr)) { _seen.add(addr); continue; }   // GLOBAL de-dupe — already called on another feed
    if (_badMint(addr)) { _seen.add(addr); continue; }          // persisted rug/scam reject cache
    if (!_passesAgeGate(pair.pairCreatedAt)) { _logReject('too_fresh', _tSym2, _tFdv2, { age: Date.now() - pair.pairCreatedAt }); _seen.add(addr); continue; }
    // TIME-QUALITY GATE: dead hours require 2x vol momentum; cap maxPer to 1 during dead windows
    const _qm = _qualityMult();
    if (_qm > 1) {
      const h1Vol = Number(pair.volume && pair.volume.h1) || 0;
      const m5Vol = Number(pair.volume && pair.volume.m5) || 0;
      const minH1 = (cfg.minVol24h / 24) * _qm;   // scaled hourly minimum
      const minM5 = (cfg.minVolM5 || 0) * _qm;
      if (h1Vol < minH1 || (minM5 && m5Vol < minM5)) { _seen.add(addr); continue; }
    }

    // social scoring — always compute to display icons; also enforce config-gated requirements
    let social = null;
    try {
      social = await _socialScore(null, addr, pair);  // enriches from pair.info + rugcheck LP
    } catch (e) {}
    if (social && (cfg.requireWebsite || cfg.requireTwitter || cfg.requireSocial || cfg.requireLocked || cfg.minSocialScore)) {
      if (!_passesSocial(cfg, social)) { _seen.add(addr); continue; }
    }

    let card = _signalCard(chain, pair, social ? social.label : '');
    const _rank = _rankOf.get(addr);
    if (_rank) card = `📈 <b>#${_rank} TRENDING ON DEXSCREENER</b>\n` + card;
    let rs = null;
    if (cfg.rugFilter && chain === 'solana') rs = await _rugScore(addr);
    // STRICT rug bar for trending: no half-off bonus. Trending often has worse fundamentals.
    const _trendRugMin = Math.max(50, cfg.rugMinScore);
    const _tSym2 = pair.baseToken && pair.baseToken.symbol;
    const _tFdv2 = Number(pair.fdv || pair.marketCap || 0);
    if (rs && rs.checked && rs.score < _trendRugMin) { _logReject('rug_score', _tSym2, _tFdv2, { score: rs.score, min: _trendRugMin }, addr); _seen.add(addr); continue; }
    if (!_holdersOk(cfg, rs)) { _logReject('min_holders', _tSym2, _tFdv2, { holders: rs && rs.holders }); _seen.add(addr); continue; }
      // 2026-10-14 LP-DEFER: unvetted (rugcheck not indexed yet) must not
      // permanently skip a token — plain continue retries next poll.
      if (!_lpLockedOk(cfg, rs)) {
        if (rs && rs.checked) { _logReject('lp_not_locked', _tSym2, _tFdv2, {}, addr); _seen.add(addr); continue; }   // vetted: genuinely unlocked
        continue;   // unvetted — re-check next poll
      }
    // REJECT paid boosts that don't meet core gates (no flex bonus for poor holders/distribution)
    let _isDexFlex = false;
    if (!_top10Ok(cfg, rs) || !_snipersOk(cfg, rs) || !_bundlersOk(cfg, rs)) {
      const _boost = _boostInfo(addr);
      if (_boost && _boost.amount > 0) {
        const _fc = Object.assign({}, cfg, {
          maxTop10Pct:   (cfg.maxTop10Pct   || 55) - 10,
          maxBundlerPct: (cfg.maxBundlerPct  || 3)  - 2,
          maxSnipersPct: (cfg.maxSnipersPct  || 5)  - 3,
        });
        if (_top10Ok(_fc, rs) && _snipersOk(_fc, rs) && _bundlersOk(_fc, rs)) _isDexFlex = true;
        else { _logReject('top10_bundlers_snipers_flex_fail', _tSym2, _tFdv2, { top10: rs && rs.top10Pct, bundlers: rs && rs.hasBundlers, snipers: rs && rs.hasSnipers }, addr); _seen.add(addr); continue; }
      } else { _logReject('top10_bundlers_snipers', _tSym2, _tFdv2, { top10: rs && rs.top10Pct, bundlers: rs && rs.hasBundlers, snipers: rs && rs.hasSnipers }, addr); _seen.add(addr); continue; }
    }
    if (!_liqMatches(cfg, Number(pair.liquidity && pair.liquidity.usd || 0), _tFdv2)) { _logReject('liq_mismatch', _tSym2, _tFdv2, { liq: Number(pair.liquidity && pair.liquidity.usd || 0) }); _seen.add(addr); continue; }
    if (_overCap(cfg, _tFdv2, rs)) { _logReject('over_fdv_cap', _tSym2, _tFdv2, {}); _seen.add(addr); continue; }
    // ≥1 real social (spec 2026-10-12) — measured score floor, fail-open on API loss
    if (!_passesSocial(cfg, social)) { _logReject('social_fail', _tSym2, _tFdv2, { social: social && social.score }); _seen.add(addr); continue; }
    // dev/launch wallet ≤ devMaxPct of supply
    if (!_devOk(cfg, rs)) { _logReject('dev_concentration', _tSym2, _tFdv2, {}); _seen.add(addr); continue; }
    // wallet cross-reference disabled (wallet tracker turned off — too many rug alerts from seeded wallets)
    const walletLine = '';
    // launch wallet / dev analysis
    let launchLine = '';
    try { const lw = wallets.analyzeLaunchWallet((rs && rs.topHolders) || [], rs); if (lw && lw.pct > 3) launchLine = `\n⚠️ <b>Dev wallet</b> ${_esc(lw.shortAddr)} holds ${lw.pct.toFixed(1)}%`; } catch (e) {}
    // scam filter — symbol + name patterns + cooldown
    const _sym = pair.baseToken && pair.baseToken.symbol;
    const _tName = pair.baseToken && pair.baseToken.name;
    if (_sym && _isScamSym(_sym)) { _logReject('scam_sym', _sym, _tFdv2, {}, addr); _seen.add(addr); continue; }
    if (_tName && _isScamName(_tName)) { _logReject('scam_name', _sym, _tFdv2, { name: _tName }, addr); _seen.add(addr); continue; }
    if (!_symCooldownOk(_sym)) { _logReject('sym_cooldown', _sym, _tFdv2, {}); _seen.add(addr); continue; }
    const _accel = _isAccelerating(pair) ? '\n⚡ <b>MOMENTUM</b> — h1 vol accelerating above daily avg' : '';
    const _bs = _buySellSupply(pair);
    const _extra = { liq: Number(pair.liquidity && pair.liquidity.usd || 0), fdv: Number(pair.fdv || pair.marketCap || 0), mint: addr, url: pair.url || '', createdAt: pair.pairCreatedAt || 0, vol24: Number(pair.volume && pair.volume.h24) || 0, vol1h: Number(pair.volume && pair.volume.h1) || 0, entryPrice: Number(pair.priceUsd || 0), websites: (pair.info && pair.info.websites) || [], socialLinks: (pair.info && pair.info.socials) || [], buySell: _bs, supply: _bs.supply, rank: _rank || 0 };
    const _hourTag = _hourLabel() ? '\n' + _hourLabel() : '';
    const _flexLine = _isDexFlex ? '\n\n🟡 <b>DEX FLEX</b> — paid boost · metrics slightly outside standard gates · verify extra carefully' : '';
    const _profData = _profileMap.get(addr);
    const _ctoTag = (_profData && _profData.cto) ? '\n👥 <b>CTO</b> — community takeover project' : '';
    // GoPlus: HARD BLOCK on mintable supply / hidden owner / pausable / sell tax
    // (spec 2026-10-12: clean contract permissions + no honeypot. Warn-only let
    // dev-controlled supply through on the highest-volume feed.)
    let _gpTrendLabel = '';
    if (chain === 'solana') {
      try {
        const _gpT = await _goplusCheck(addr);
        if (_gpT && !_gpT.ok) { _logReject('goplus_block', _tSym2, _tFdv2, { flags: _gpT.label }); _seen.add(addr); continue; }
        if (_gpT && _gpT.label) _gpTrendLabel = '\n' + _gpT.label;
      } catch (e) {}
    }
    const _boostData = _boostInfo(addr);
    const _brainTrend = await _brainInsight({ top10Pct: rs && rs.top10Pct, liqPct: _tFdv2 > 0 ? (Number(pair.liquidity && pair.liquidity.usd || 0) / _tFdv2 * 100) : 0, boosted: !!_boostData, volAccel: !!_accel, fdv: _tFdv2, source: 'trending' });
    const _msg = '🆕 <b>NEW SIGNAL</b> · <i>TRENDING</i>\n' + card + _detailBlock(rs, social, _extra) + (_brainTrend || '') + walletLine + launchLine + _gpTrendLabel + _accel + _hourTag + _ctoTag + _flexLine;
    // Image priority: SHADDAI LABS branded card (FLUX bg + crisp text) > profile icon > pair image
    const _imgUrl = (_profData && _profData.icon) || (_boostData && _boostData.icon) || (pair.info && pair.info.imageUrl) || _randomBotImg();
    let _cardBuf = null;
    let _cardPath = '';
    try { _cardBuf = await _signalCardImage(chain, pair, rs, social, _extra); } catch (e) {}
    if (_cardBuf) { try { _cardPath = path.join(require('os').tmpdir(), 'shd-sig-' + Date.now() + '.png'); fs.writeFileSync(_cardPath, _cardBuf); } catch (e) { _cardPath = ''; } }
    const _btns = core.buildButtons(addr, chain, pair.url);
    const _tSym = pair.baseToken && pair.baseToken.symbol;
    let ok;
    if (cfg.recordOnly) {
      ok = true;
    } else {
      if (_cardPath) {
        ok = await core.broadcastPhoto(_cardPath, _msg, _btns);
        try { fs.unlinkSync(_cardPath); } catch (e) {}
        if (!ok) ok = await core.broadcastPhoto(_imgUrl, _msg, _btns);
        if (!ok) ok = await core.broadcast(_msg, { buttons: _btns });
      } else if (_imgUrl) {
        ok = await core.broadcastPhoto(_imgUrl, _msg, _btns);
        if (!ok) ok = await core.broadcast(_msg, { buttons: _btns });
      } else {
        ok = await core.broadcast(_msg, { buttons: _btns });
      }
      ok = ok > 0;
      if (!ok) console.warn('[tg-signals] signal broadcast failed for', _tSym || addr);
    }
    _seen.add(addr);
    if (ok) { _trackSym(_sym); core.markAlerted(addr); posted++; try { pnl.recordCall({ source: 'trending', chain, mint: addr, name: pair.baseToken && pair.baseToken.name, symbol: pair.baseToken && pair.baseToken.symbol, entryFdv: Number(pair.fdv || pair.marketCap || 0), entryPrice: Number(pair.priceUsd || 0), holders: (rs && rs.holders) || 0, vol1h: Number(pair.volume && pair.volume.h1) || 0, vol24: Number(pair.volume && pair.volume.h24) || 0, liq: Number(pair.liquidity && pair.liquidity.usd) || 0, rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), rank: _rank || 0, topHolders: (rs && rs.topHolders) || [] }); } catch (e) {}
      _logFeatures({ mint: addr, chain, name: pair.baseToken && pair.baseToken.name, symbol: pair.baseToken && pair.baseToken.symbol, source: 'trending', entryFdv: Number(pair.fdv || pair.marketCap || 0), entryPrice: Number(pair.priceUsd || 0), top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, holders: (rs && rs.holders) || 0, locked: !!(rs && rs.lp >= 80), venue: pair.dexId || '', vol24h: Number(pair.volume && pair.volume.h24) || 0, liquidity: Number(pair.liquidity && pair.liquidity.usd) || 0, sourceCount: 1 }); }
    if (_seen.size > _SEEN_CAP) { const first = _seen.values().next().value; _seen.delete(first); }
  }
}

// ── BONDED (pump.fun graduation) — "as soon as a token bonds" ──────────────
function _bondCard(c, socialLabel, opts) {
  const o = opts || {};
  const name = _esc(c.name || 'Token');
  const sym = _esc(c.symbol || '');
  const mc = c.usdMc ? _fmtUsd(c.usdMc) : '';
  const ath = c.athUsd ? _fmtUsd(c.athUsd) : '';
  const liq = c.liq ? _fmtUsd(c.liq) : '';
  const vol24 = c.vol24h ? _fmtUsd(c.vol24h) : '';
  const vol1h = o.vol1h ? _fmtUsd(o.vol1h) : '';
  const price = o.price ? _fmtPrice(o.price) : '';
  const mint = c.mint || c.address || '';
  const url = mint ? 'https://pump.fun/' + mint : '';
  const bpLabel = o.buyPressure || '';
  const statRow = [];
  if (c.holders) statRow.push('👥 ' + c.holders + ' holders');
  if (c.devPct != null && c.devPct > 0) statRow.push('👨‍💻 dev ' + Number(c.devPct).toFixed(0) + '%');
  if (c.snipers != null && c.snipers > 0) statRow.push('🔫 ' + c.snipers + ' snipers');
  return (
    `🎓 <b>$${sym || name}</b>${sym && name && name !== sym ? '  <i>' + name + '</i>' : ''} — BONDED\n` +
    `Graduated → Raydium${price ? '   💵 ' + _esc(price) : ''}\n` +
    `━━━━━━━━━━━━━\n` +
    (mc ? `💰 MC  <b>${mc}</b>${ath ? `   🏔 ATH <b>${ath}</b>` : ''}\n` : '') +
    (liq ? `💧 Liq  <b>${liq}</b>\n` : '') +
    (vol24 ? `📊 Vol  <b>${vol24}</b> 24h${vol1h ? `   <b>${vol1h}</b> 1h` : ''}\n` : '') +
    (bpLabel ? bpLabel + '\n' : '') +
    (statRow.length ? statRow.join('   ') + '\n' : '') +
    (o.bannerLabel ? o.bannerLabel + (socialLabel ? '   ' + socialLabel : '') + '\n' : (socialLabel ? socialLabel + '\n' : '')) +
    (mint ? `\n<code>${_esc(mint)}</code>\n` : '') +
    (url ? `🔗 <a href="${_esc(url)}">pump.fun</a>` : '') +
    `\n\n<i>NFA · rug-check first</i>`
  );
}
async function _pollBonded() {
  const cfg = _cfg();
   if (!cfg.token || !cfg.bonded) return;
   // ── 2026-10-14: pump.fun's unofficial APIs are DEAD ─────────────────────
   // advanced-api-v2 → Cloudflare error 1016 (zone gone); frontend-api-v3 →
   // bot-challenge 403 on every poll. The bonded feed now reads FRESH
   // GRADUATIONS from DexScreener instead: a new PumpSwap pair = a pump.fun
   // token that just graduated to the AMM. Same gates as always; the
   // pump.fun-native extras (snipers/dev% from the advanced API) are gone —
   // rugcheck's composite covers those signals. The PRE-BOND feed (curve
   // tokens approaching graduation) has no non-pump.fun data source and is
   // paused via config until one exists.
   let list = [];
   try {
     // 2026-10-14 v2: gecko new_pools is the graduation source — every fresh
     // pumpswap pool creation IS a graduation, and pump.fun mints end in
     // "pump" by design. DexScreener search never surfaces brand-new pairs
     // (ranks by relevance, not freshness), which is why the first rewire
     // saw zero. The 2026-10-14 forensic (SAINDRA 7x, CYBERAXE live) showed
     // EVERY path to these tokens was closed; this is the dedicated lane.
     const pools = await geckoPools('new_pools');
     const nowMs = Date.now();
     list = pools
       .filter(p => p.mint && p.mint.endsWith('pump') &&
                    (p.fdv || 0) >= 15000 && (p.fdv || 0) <= 80000 &&
                    p.createdAt && (nowMs - p.createdAt) < 2 * 3600 * 1000)
       .map(p => ({ mint: p.mint, name: p.name || '', symbol: p.symbol || '', pumpMc: p.fdv || 0, holders: 0, devPct: 0, snipers: 0, imageUri: '' }));
   } catch (e) {}
   if (!_bondSeeded && !list.length) console.warn('[tg-signals] bonded feed: no fresh pump.fun graduations in band this poll');
   // SURGE WATCHLIST: every in-band graduation sighting is recorded — called
   // or not — so the surge watcher can alert when one runs to 100k+ later.
   if (list.length) { for (const g of list) { try { pnl.recordGraduation({ mint: g.mint, symbol: g.symbol, name: g.name, gradFdv: g.pumpMc || 0 }); } catch (e) {} } }
  const _bondEffMaxPer = _isDeadHour() ? 1 : (_isPeakHour() ? Math.min(cfg.maxPer + 3, 10) : _isWeekend() ? Math.min(cfg.maxPer + 3, 10) : cfg.maxPer);
  // Always sort low-FDV first: <$5K bonded = 54% 5x rate (9.5x avg). Guarantees micro plays
  // get first slot in the _bondEffMaxPer budget before higher-FDV tokens consume it.
  if (list.some(c => c.pumpMc > 0)) {
    list = [...list].sort((a, b) => (a.pumpMc || Infinity) - (b.pumpMc || Infinity));
  }
  let posted = 0;
  for (const c of list) {
    if (posted >= _bondEffMaxPer) break;
    const mint = c.mint;
    if (!mint || _seenBond.has(mint)) continue;
    _seenBond.add(mint);
    if (_seenBond.size > _SEEN_CAP) { const f = _seenBond.values().next().value; _seenBond.delete(f); }
    if (!_bondSeeded) continue;                       // first poll only seeds (no dump on restart)
    if (core.wasAlerted(mint)) continue;              // global de-dupe
    if (_badMint(mint)) continue;                     // persisted rug/scam reject cache
    // SCAM CHECK FIRST — before any enrichment/API calls, block known scam symbol/name patterns.
    // Done early so USOX/USUR/AORP/UNITED*/OIL*/RESERVE* can't slip through downstream.
    const _earlyBondSym = c.symbol;
    const _earlyBondName = c.name;
    if (_isScamSym(_earlyBondSym)) { _seenBond.add(mint); continue; }
    if (_isScamName(_earlyBondName)) { _seenBond.add(mint); continue; }
    if (!_symCooldownOk(_earlyBondSym)) { _seenBond.add(mint); continue; }
    // pump's own rich data as early gates (owner rules), when present
    if (c.holders && cfg.minHolders && c.holders < cfg.minHolders) continue;
    if (c.devPct && c.devPct > 25) continue;          // tightened: dev holding >25% = rug risk (was 30%)
    // ENRICH via DexScreener for reliable USD mcap/liq + confirm it's live on Raydium (else too fresh → next poll)
    let pair = null;
    try {
      const r = await fetch(DS_TOKEN('solana', mint));
      if (r.ok) { const j = await r.json(); pair = ((j && j.pairs) || []).sort((a, b) => (b.liquidity && b.liquidity.usd || 0) - (a.liquidity && a.liquidity.usd || 0))[0]; }
    } catch (e) {}
    if (!pair) continue;                              // not indexed/tradeable yet — catch it next poll
    if (_BAD_VENUES.has(pair.dexId)) { _seenBond.add(mint); continue; }   // 0% win rate per ZEROX corpus
    const usdMc = Number(pair.fdv || pair.marketCap) || 0;
    const liq = Number(pair.liquidity && pair.liquidity.usd) || 0;
    if (usdMc <= 0 || liq <= 0) continue;
    // $5K-$15K FDV shows 67% 2x rate (12-call corpus) — worth calling even with 0% 5x.
    // Removed dead-zone block: subscribers doubling 2 out of 3 times is profitable.
    // HIGH-FDV HOLDER GATE: only apply at $50K+ FDV. Fresh graduates ($15K-$50K) often have 60-99 holders
    // right at graduation and are exactly the early plays we want (PORK $29K 5x, ROPE $29K 3.7x, SUB $25K 18x).
    // At $50K+ it's been trading long enough that low holders = red flag (low distribution = whale dump risk).
    if (usdMc >= 50000 && c.holders > 0 && c.holders < 100) { _seenBond.add(mint); continue; }
    // 5-min momentum gate — for micro-FDV (<$5K) use relative check (5% of mcap) instead of
    // absolute $10K which is physically impossible for a just-graduated $1.5K token.
    // Data: micro-FDV bonded tokens with low holders = 52-72% win rate, 15-18x avg.
    const _m5Vol = Number(pair.volume && pair.volume.m5) || 0;
    if (usdMc >= 15000) {
      if (cfg.minVolM5 && _m5Vol < cfg.minVolM5) continue;
    } else {
      // micro-FDV (<$15K): absolute minVolM5 is physically impossible — use relative (5% of FDV, min $50)
      if (_m5Vol < Math.max(50, usdMc * 0.05)) continue;
    }
    if (!_liqMatches(cfg, liq, usdMc)) continue;      // owner rule: liq must match mcap
    // TIME-QUALITY GATE: during dead hours (UTC 11-17), require 2x momentum (volume accel must exist)
    const _bQm = _qualityMult();
    if (_bQm > 1) {
      const bH1 = Number(pair.volume && pair.volume.h1) || 0;
      const bM5 = _m5Vol;
      const bMinH1 = (cfg.minVol24h / 24) * _bQm;
      const bMinM5 = (usdMc >= 15000 ? (cfg.minVolM5 || 0) : Math.max(50, usdMc * 0.05)) * _bQm;
      if (bH1 < bMinH1 || (bMinM5 && bM5 < bMinM5)) continue;
    }
    c.usdMc = usdMc; c.liq = liq; c.vol24h = Number(pair.volume && pair.volume.h24) || 0;                     // reliable USD numbers for card + PNL entry
    // Social presence — enriched from pump.fun coin data AND DexScreener pair.info.
    // Socials are a BULLISH INDICATOR displayed on the card, not a hard gate.
    // Having Twitter/X, website, Discord, Telegram, or Instagram = more committed project.
    const _bondSocial = await _socialScore(c, mint, pair);
    // Banner status check (for card display)
    const _bondProfChk = _profileMap.get(mint);
    const _bondHasBanner = !!(_bondProfChk && _bondProfChk.header) || !!(pair.info && pair.info.header);
    const _bondBannerLabel = usdMc >= 15000 ? (_bondHasBanner ? '✅ DEX BANNER' : '❌ no banner') : '';
    // Buy pressure from DexScreener pair.txns (zero extra API calls)
    const _bp = _buyPressure(pair);
    // DUMP FILTER: if m5+h1 txns are clearly net selling (< 35% buys), skip — dump already underway
    if (_bp.bullish === false && _bp.ratio < 0.35) { _seenBond.add(mint); continue; }
    // Run enrichment APIs in parallel: rugScore + GoPlus + pump.fun detail + Raydium pool
    let gp = null; let rs = null; let pumpDet = null; let raydPool = null;
    if (cfg.rugFilter) {
      [rs, gp, pumpDet, raydPool] = await Promise.all([_rugScore(mint), _goplusCheck(mint), _pumpDetail(mint), _raydiumPool(mint)]);
      // HARD BLOCKS from GoPlus: mintable supply, hidden owner, pausable transfers, sell tax >10%
      if (gp && !gp.ok) { _seenBond.add(mint); continue; }
    } else {
      [gp, pumpDet, raydPool] = await Promise.all([_goplusCheck(mint), _pumpDetail(mint), _raydiumPool(mint)]);
      if (gp && !gp.ok) { _seenBond.add(mint); continue; }
    }
    // pump.fun detail enrichment: ban check, better socials, ATH pump-era MC, reply activity
    if (pumpDet && pumpDet.is_banned) { _seenBond.add(mint); continue; }
    if (pumpDet && pumpDet.nsfw)      { _seenBond.add(mint); continue; }
    // Enrich social with pump.fun detail fields if we didn't already get them
    if (pumpDet) {
      if (!_bondSocial.has.twitter && pumpDet.twitter) { _bondSocial.has.twitter = true; _bondSocial.score += 2; _bondSocial.label = (_bondSocial.label + ' 𝕏').trim(); }
      if (!_bondSocial.has.website && pumpDet.website) { _bondSocial.has.website = true; _bondSocial.score += 2; _bondSocial.label = (_bondSocial.label + ' 🌐').trim(); }
    }
    const _gpLabel = (gp && gp.label) ? '\n' + gp.label : '';
    // Raydium TVL label — confirms DexScreener liq with an independent source
    const _raydLabel = raydPool && raydPool.tvl > 500 ? `\n📊 Raydium TVL <b>${_fmtUsd(raydPool.tvl)}</b>${raydPool.weekVol ? `  7d vol <b>${_fmtUsd(raydPool.weekVol)}</b>` : ''}` : '';
    let card = _bondCard(c, _bondSocial.label, { vol1h: Number(pair.volume && pair.volume.h1) || 0, hasBanner: _bondHasBanner, price: Number(pair.priceUsd) || 0, bannerLabel: _bondBannerLabel, buyPressure: _bp.label });
    if (cfg.rugFilter) {
      if (rs.checked && rs.score < cfg.rugMinScore) { _markBadMint(mint); continue; }
      // Bonded band cap: was a $20K hard cap (old corpus: $25-75K bonded = 52%
      // rug — measured PRE-tightening, before vetted gates and the banner
      // rule existed). 2026-10-12: the audit showed bonded was the BEST real
      // source (60% 2x+, 27% 5x+, n=15) and the $20K cap made bonded
      // impossible under the $20K global floor (only exactly-$20K coins could
      // pass = zero calls). Cap is now the band top; every gate still applies,
      // INCLUDING the $200-banner requirement at $30-75K.
      if (usdMc > (cfg.maxFdv || 80000)) { _seenBond.add(mint); continue; }
      if (_overCap(cfg, usdMc, rs)) continue;         // standard maxFdv check (catches anything above global maxFdv)
      if (!_holdersOk(cfg, rs)) continue;
      // 2026-10-14 LP-DEFER: a minutes-old pool is often not in rugcheck yet —
      // missing LP-lock data reads as "unlocked" and the old code PERMANENTLY
      // bad-minted the token for it, banning exactly the fast graduations this
      // feed exists to catch. Unvetted now defers (retry next poll, give up
      // after 6 ≈ 12 min); vetted-but-unlocked is a real fail and still bans.
      if (!_lpLockedOk(cfg, rs)) {
        if (rs && rs.checked) { _markBadMint(mint); continue; }   // vetted: LP genuinely unlocked
        c._lpRetries = (c._lpRetries || 0) + 1;
        _seenBond.delete(mint);
        if (c._lpRetries >= 6) { _seenBond.add(mint); continue; }
        continue;   // rugcheck hasn't indexed this fresh pool yet — re-check next poll
      }
      // No paid-boost flex on concentration/sniper/bundler checks (removed 2026-08-27):
      // live data showed 'bonded' scoring 15/100 (worst of all real sources) — a paid boost
      // does not make a concentrated/sniped/bundled token safer, so it no longer earns
      // headroom on these checks. Same standard bar for everyone.
      if (!_top10Ok(cfg, rs)) continue;
      if (!_snipersOk(cfg, rs)) continue;
      if (!_bundlersOk(cfg, rs)) continue;
      if (!_devOk(cfg, rs)) continue;                                  // dev/launch wallet ≤7% (spec 2026-10-12)
      if (!_passesFdv(cfg, usdMc)) { _seenBond.add(mint); continue; }   // enforce the $20k floor — bonded never checked a minimum before (spec 2026-10-12)
    }
    // BANNER REQUIRED at $30K–$75K FDV: DexScreener banners cost ~$200 to publish.
    // Projects that paid for a banner at this MC are committed — rugs don't pay $200 to brand
    // a token they're about to dump. No banner in this FDV range = major red flag.
    // Boost is NOT required — banner only. Check profileMap (global profiles endpoint) and
    // pair.info.header (pairs endpoint) so we catch it from either data source.
    if (usdMc >= 30000 && usdMc <= 75000) {
      const _prof = _profileMap.get(mint);
      const _hasBanner = (_prof && _prof.header) || (pair.info && pair.info.header);
      if (!_hasBanner) { _seenBond.add(mint); continue; }
    }
    // scam filter — block impostor stablecoin symbol patterns + name patterns + relaunch cooldown
    const _bondSym = c.symbol || (pair.baseToken && pair.baseToken.symbol);
    const _bondName = c.name || (pair.baseToken && pair.baseToken.name);
    if (_bondSym && _isScamSym(_bondSym)) { _markBadMint(mint); continue; }
    if (_bondName && _isScamName(_bondName)) { _markBadMint(mint); continue; }
    if (!_symCooldownOk(_bondSym)) continue;
    // Merge social links: DexScreener + pump.fun detail socials
    const _pumpSocials = [];
    if (pumpDet && pumpDet.twitter && !_bondSocial.has.twitter) _pumpSocials.push({ type: 'twitter', url: pumpDet.twitter });
    if (pumpDet && pumpDet.website && !_bondSocial.has.website) _pumpSocials.push({ type: 'website', url: pumpDet.website });
    const _bondExtra = {
      liq, fdv: usdMc, mint, url: pair.url || '', entryPrice: Number(pair.priceUsd || 0),
      createdAt: (pumpDet && pumpDet.created_timestamp) || pair.pairCreatedAt || 0,
      vol24: Number(pair.volume && pair.volume.h24) || 0,
      vol1h: Number(pair.volume && pair.volume.h1) || 0,
      websites: [...(pair.info && pair.info.websites || []), ...(pumpDet && pumpDet.website ? [{ url: pumpDet.website }] : [])],
      socialLinks: [...(pair.info && pair.info.socials || []), ..._pumpSocials],
      pumpReplies: pumpDet && pumpDet.reply_count > 0 ? pumpDet.reply_count : 0,
      pumpAth: pumpDet && pumpDet.ath_market_cap ? pumpDet.ath_market_cap : 0,
      buySell: _buySellSupply(pair),
    };
    _bondExtra.supply = _bondExtra.buySell.supply;
    const _bondAccel = _isAccelerating(pair) ? '\n⚡ <b>MOMENTUM</b> — h1 vol accelerating above daily avg' : '';
    const _bondHourTag = _hourLabel() ? '\n' + _hourLabel() : '';
    // Confidence tier: based on corpus win rates. Shows subscribers how to size their position.
    const _tierLabel = usdMc < 5000
      ? '\n🔥 <b>MICRO ALPHA</b> — corpus: 54% 5x rate, avg 9.5x peak'
      : usdMc < 15000
        ? '\n⚡ <b>EARLY PLAY</b> — corpus: 67% 2x rate'
        : usdMc < 50000
          ? '\n📡 <b>SOLID CALL</b> — corpus: 22% 2x rate, occasional 10x+'
          : '';
    const _bondDevWarn = (c.devPct === 0 && c.snipers > 15) ? '\n⚠️ Dev hold 0% + high snipers — dev may have sold at launch' : '';
    // pump.fun community activity line
    const _pumpCommunity = pumpDet && pumpDet.reply_count >= 10
      ? `\n💬 <b>${pumpDet.reply_count}</b> pump.fun replies — active community`
      : (pumpDet && pumpDet.reply_count >= 3 ? `\n💬 ${pumpDet.reply_count} replies` : '');
    const _bondBrain = await _brainInsight({ top10Pct: rs && rs.top10Pct, liqPct: usdMc > 0 ? (liq / usdMc * 100) : 0, boosted: !!_boostInfo(mint), volAccel: !!_bondAccel, fdv: usdMc, source: 'bonded' });
    const _bondMsg = card + _detailBlock(rs, _bondSocial, _bondExtra) + _gpLabel + _raydLabel + _bondAccel + _pumpCommunity + _tierLabel + _bondHourTag + _bondDevWarn + (_bondBrain || '');
    const _bondProf = _profileMap.get(mint);
    const _bondBoost = _boostInfo(mint);
    const _bondImg = (_bondProf && _bondProf.icon) || (_bondBoost && _bondBoost.icon) || (pair.info && pair.info.imageUrl) || c.imageUri || _randomBotImg();
    const _bondBtns = core.buildButtons(mint, 'solana', pair.url);
    const _bondMsgFull = '🆕 <b>NEW SIGNAL — BONDED</b>\n' + _bondMsg;
    // One obvious signal: the full card as text (guaranteed), image attached when
    // available, plain-text fallback if the photo fails. No cryptic bare CA line.
    let ok = (_bondImg
      ? await core.broadcastPhoto(_bondImg, _bondMsgFull, _bondBtns)
      : await core.broadcast(_bondMsgFull, { buttons: _bondBtns })) > 0;
    if (!ok) ok = (await core.broadcast(_bondMsgFull, { buttons: _bondBtns })) > 0;
    ok = ok > 0;
    if (ok) {
      _trackSym(_bondSym); core.markAlerted(mint); posted++;
      try { pnl.recordCall({ source: 'bonded', chain: 'solana', mint, name: c.name, symbol: c.symbol, entryFdv: usdMc, entryPrice: Number(pair.priceUsd) || 0, holders: c.holders || 0, vol1h: Number(pair.volume && pair.volume.h1) || 0, vol24: Number(pair.volume && pair.volume.h24) || 0, liq: Number(pair.liquidity && pair.liquidity.usd) || 0, rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: (c.snipers > 0) || !!(rs && rs.hasSnipers), topHolders: (rs && rs.topHolders) || [] }); } catch (e) {}
      _logFeatures({ mint, chain: 'solana', name: c.name, symbol: c.symbol, source: 'bonded', entryFdv: usdMc, entryPrice: Number(pair.priceUsd) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: (c.snipers > 0) || !!(rs && rs.hasSnipers), rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, holders: c.holders || (rs && rs.holders) || 0, locked: !!(rs && rs.lp >= 80), devPct: c.devPct || 0, venue: pair.dexId || 'pump', vol24h: Number(pair.volume && pair.volume.h24) || 0, liquidity: liq, sourceCount: 1 });
    }
  }
  _bondSeeded = true;   // subsequent polls only post NEWLY-bonded tokens
}

// ── PRE-BONDING FEED (pump.fun bonding curve — approaching graduation) ────────
// Watches the hottest NON-graduated pump.fun tokens. Posts when they're approaching
// graduation ($45K-$68K MC) with strong volume + community, before the bond-dump crowd.
const PF_VOLUME_HOT = 'https://frontend-api-v3.pump.fun/coins?offset=0&limit=50&sort=market_cap&order=DESC&includeNsfw=false';
const _seenPreBond = new Set();
const _preBondBannerAlerted = new Set();  // track which pre-bond mints we've sent a "DEX BANNER PAID" alert for
let _preBondSeeded = false;

function _preBondCard(c) {
  const sym = _esc(c.symbol || '');
  const name = _esc(c.name || 'Token');
  const mc = c.usd_market_cap ? _fmtUsd(c.usd_market_cap) : '';
  const replies = c.reply_count || 0;
  const mint = c.mint || '';
  return (
    `🆕 <b>NEW SIGNAL</b> ⚡ <b>$${sym || name}</b>${sym && name && name !== sym ? '  ' + name : ''} — PRE-BOND\n` +
    `Still in bonding curve · approaching graduation\n` +
    `━━━━━━━━━━━━━\n` +
    (mc ? `💰 MC <b>${mc}</b>  <i>(graduation ~$69K)</i>\n` : '') +
    (c.holder_count ? `👥 <b>${c.holder_count}</b> holders\n` : '') +
    (replies ? `💬 <b>${replies}</b> replies\n` : '') +
    (mint ? `\n<code>${_esc(mint)}</code>\n` : '') +
    (mint ? `🔗 <a href="https://pump.fun/${_esc(mint)}">pump.fun</a>` : '') +
    `\n\n⚡ <b>HIGH RISK</b> — pre-graduation, can fail · NFA`
  );
}

async function _pollPreBonded() {
  const cfg = _cfg();
  if (!cfg.token || !cfg.preBonding) return;
  try {
    const r = await fetch(PF_VOLUME_HOT, { headers: PF_HEADERS });
    if (!r.ok) return;
    const coins = await r.json();
    const arr = Array.isArray(coins) ? coins : (coins && coins.coins) || [];
    // Filter: NOT graduated, approaching graduation ($40K-$68K MC), some community
    const candidates = arr.filter(c =>
      !c.complete && !c.raydium_pool &&
      (c.usd_market_cap || 0) >= 40000 &&
      (c.usd_market_cap || 0) < 68500 &&
      (c.reply_count || 0) >= 5 &&
      c.mint
    );
    if (!_preBondSeeded) {
      for (const c of candidates) _seenPreBond.add(c.mint);
      _preBondSeeded = true;
      return;
    }
    let posted = 0;
    // BANNER UPGRADE ALERT: check if any already-seeded pre-bond token just got a DexScreener banner/profile
    // (project paid for branding BEFORE graduation = strong commitment signal → high-priority alert)
    for (const c of candidates) {
      if (posted >= 1) break;
      const mint = c.mint;
      if (!_seenPreBond.has(mint)) continue;         // only for already-seeded tokens
      if (_preBondBannerAlerted.has(mint)) continue; // already sent this alert
      const prof = _profileMap.get(mint);
      if (!prof || !prof.header) continue;            // no banner yet
      _preBondBannerAlerted.add(mint);
      const sym = c.symbol || c.ticker || '';
      const fdv = Number(c.usd_market_cap) || 0;
      const fdvLabel = fdv ? _fmtUsd(fdv) : '';
      const bannerMsg = (
        `🚨 <b>DEX BANNER PAID — PRE-BOND</b>\n` +
        `$${_esc(sym)}${c.name && c.name !== sym ? '  <i>' + _esc(c.name) + '</i>' : ''} just paid for a DexScreener banner BEFORE graduation.\n` +
        `${fdvLabel ? `💰 MC <b>${fdvLabel}</b>  ` : ''}${c.holder_count ? `👥 <b>${c.holder_count}</b> holders  ` : ''}⚡ approaching graduation\n` +
        `This is a strong commitment signal — teams that pay ~$200 pre-bond believe in their token.\n` +
        `\n<code>${_esc(mint)}</code>\n` +
        `🔗 <a href="https://pump.fun/${_esc(mint)}">pump.fun</a>  📊 <a href="https://dexscreener.com/solana/${_esc(mint)}">DexScreener</a>\n` +
        `\n<i>NFA · still in bonding curve · can fail to graduate</i>`
      );
      const imgUrl = (prof && prof.icon) || c.image_uri || _randomBotImg();
      const btns = core.buildButtons(mint, 'solana', 'https://dexscreener.com/solana/' + mint);
      if (imgUrl) await core.broadcastPhoto(imgUrl, bannerMsg, btns);
      else await core.broadcast(bannerMsg, { buttons: btns });
      posted++;
    }
    for (const c of candidates) {
      if (posted >= 2) break;
      const mint = c.mint;
      if (_seenPreBond.has(mint) || core.wasAlerted(mint)) continue;
      if (_badMint(mint)) continue;   // persisted rug/scam reject cache
      _seenPreBond.add(mint);
      const sym = c.symbol || '';
      if (sym && _isScamSym(sym)) continue;
      if (!_symCooldownOk(sym)) continue;

      // ── SAFETY GATES (2026-10-12): this feed previously posted on community
      // replies ALONE — no rugcheck, no holders, no dev, no insiders. That was
      // an accuracy hole, not a speed feature. Curve tokens are naturally
      // exempt from the LP-lock gate (the pump.fun bonding curve IS the pool;
      // no AMM LP exists pre-graduation), but every other gate applies.
      if (cfg.rugFilter) {
        const rs = await _rugScore(mint);
        if (rs && rs.checked && rs.score < cfg.rugMinScore) { _markBadMint(mint); continue; }
        if (!_holdersOk(cfg, rs)) continue;
        if (!_top10Ok(cfg, rs)) continue;
        if (!_snipersOk(cfg, rs)) continue;
        if (!_bundlersOk(cfg, rs)) continue;
        if (!_devOk(cfg, rs)) continue;
      }

      const card = _preBondCard(c);
      const _preBondBrain = await _brainInsight({ fdv: Number(c.usd_market_cap) || 0, source: 'pre_bonding' });
      const _preBondMsg = card + (_preBondBrain || '');
      // CA first so trading bots can parse the address immediately
      await core.broadcast(`🆕 <b>NEW SIGNAL</b> — $${_esc(sym || c.name)} — PRE-BOND ◎ SOL\n<code>${_esc(mint)}</code>`);
      const imgUrl = c.image_uri || _randomBotImg();
      const btns = core.buildButtons(mint, 'solana', 'https://pump.fun/' + mint);
      const ok = (imgUrl
        ? await core.broadcastPhoto(imgUrl, _preBondMsg, btns)
        : await core.broadcast(_preBondMsg, { buttons: btns })
      ) > 0;
      if (ok) {
        _trackSym(sym); core.markAlerted(mint); posted++;
        try { pnl.recordCall({ source: 'pre_bonding', chain: 'solana', mint, name: c.name || sym, symbol: sym, entryFdv: Number(c.usd_market_cap) || 0, entryPrice: 0, holders: Number(c.holder_count) || 0, vol1h: 0, vol24: 0, liq: 0 }); } catch (e) {}
      }
    }
    if (_seenPreBond.size > 2000) { const f = _seenPreBond.values().next().value; _seenPreBond.delete(f); }
  } catch (e) { console.warn('[tg-signals] pre-bond poll error:', e && e.message); }
}

// ── GECKOTERMINAL (free, no key) — brand-new pools + trending pools ──────────
const GT_NET = { solana: 'solana', sol: 'solana', base: 'base', eth: 'eth', ethereum: 'eth', bsc: 'bsc', bnb: 'bsc', polygon: 'polygon_pos', arbitrum: 'arbitrum', avax: 'avax' };
const GT = (net, kind, page) => `https://api.geckoterminal.com/api/v2/networks/${net}/${kind}?page=${page || 1}`;
const _seenPool = new Set();
let _poolSeeded = false;

function _poolCard(net, kind, a, addr) {
  const name = _esc(a.name || 'Pool');
  const price = a.base_token_price_usd ? '$' + Number(a.base_token_price_usd).toPrecision(4) : 'n/a';
  const liq = _fmtUsd(a.reserve_in_usd);
  const vol = _fmtUsd(a.volume_usd && a.volume_usd.h24);
  const vol1h = _fmtUsd(a.volume_usd && a.volume_usd.h1);
  const fdv = a.fdv_usd ? _fmtUsd(a.fdv_usd) : '';
  const url = a.address ? `https://www.geckoterminal.com/${net}/pools/${a.address}` : '';
  const tag = kind === 'new_pools' ? '🆕 NEW SIGNAL' : '🔥 NEW SIGNAL — HOT';
  const chg = _chgStr(a.price_change_percentage && (a.price_change_percentage.h24 || a.price_change_percentage.h1));
  const age = a.pool_created_at ? _ageStr(Date.now() - new Date(a.pool_created_at).getTime()) : '';
  const volLiqRatio = (Number(a.volume_usd && a.volume_usd.h24) || 0) / Math.max(Number(a.reserve_in_usd) || 1, 1);
  const volHealth = volLiqRatio > 10 ? '🟢' : volLiqRatio > 3 ? '🟡' : '⚪';
  return (
    `${tag}  <b>${name}</b>\n` +
    `${_esc(net.toUpperCase())}${chg ? '   ' + chg : ''}${age ? '   ⏱ ' + age : ''}\n` +
    `━━━━━━━━━━━━━\n` +
    (fdv ? `💰 MC <b>${fdv}</b>   ` : '') + `💧 Liq <b>${liq}</b>\n` +
    `📊 Vol24h <b>${vol}</b>   Vol1h <b>${vol1h}</b>\n` +
    `💵 <b>${_esc(price)}</b>   ${volHealth} Vol/Liq ${volLiqRatio.toFixed(1)}x\n` +
    (addr ? `\n<code>${_esc(addr)}</code>\n` : '') +
    (url ? `🔗 <a href="${_esc(url)}">Chart</a>` : '')
  );
}

// ── RICH DETAIL BLOCK — appends deep coin intel to any signal card ──────────
// Pulls from rugScore, social, and pool data. Safe to call with nulls.
function _detailBlock(rs, social, extra) {
  const e = extra || {};
  const parts = [];

  // ── CONTRACT + FLOW — only what the base card does NOT already show ───
  // MC / Liq / Vol live in the base card (_signalCard / _poolCard / _bondCard).
  // Repeating them here in a second format made every card state the same
  // number twice, differently ("$150.0K" and "FDV: $0.2M" for one token).
  // Holders lives in the SAFETY block below, not here.
  parts.push('\n━━ 📋 DATA ━━');
  if (e.mint) parts.push(`<code>${_esc(e.mint)}</code>`);
  // SUPPLY — derived from FDV ÷ price (no extra API call). Shows the full minted supply
  // so subscribers see dilution potential: a huge supply with tiny FDV = micro-cap dump risk.
  if (e.supply != null && Number(e.supply) > 0) {
    const s = Number(e.supply);
    parts.push(`<b>Supply:</b> ${s >= 1e9 ? (s/1e9).toFixed(2)+'B' : s >= 1e6 ? (s/1e6).toFixed(2)+'M' : s >= 1e3 ? (s/1e3).toFixed(1)+'K' : s.toFixed(0)}`);
  }
  // BUY/SELL PRESSURE — live tx counts (h1 + weighted m5). Net buying = accumulation,
  // net selling = dump underway. This is the single most predictive "dip or rip" signal.
  if (e.buySell != null) {
    const bs = e.buySell;
    const icon = bs.ratio >= 0.65 ? '🟢' : bs.ratio >= 0.55 ? '🟡' : bs.ratio <= 0.35 ? '🔴' : '⚪';
    parts.push(`${icon} <b>Buys ${bs.buys}</b>  ·  <b>Sells ${bs.sells}</b>  (${Math.round(bs.ratio*100)}% buys)`);
  }

  // ── PLAN — the discipline the model portfolio actually follows ─────────
  // The old block printed "TP 1.5x / 3x / 5x, SL -15%" that nothing executed:
  // the PNL tracker announces 2x/5x/10x milestone wins (never stop-outs), the
  // 683-call backtest showed a 9.8% median capture of peak, and a -15% stop on
  // micro-caps is fantasy (they gap through it in minutes). This is the real
  // plan: ladder at the levels the channel celebrates, trail the runner,
  // stop at 0.50x. Paper-tracked by the PNL engine from the moment it posts.
  if (e.entryPrice && typeof e.entryPrice === 'number' && e.entryPrice > 0) {
    const entry = e.entryPrice;
    parts.push('\n━━ 🎯 PLAN ━━');
    parts.push(`📍 Entry <b>${_fmtPrice(entry)}</b>`);
    parts.push(`🪜 Ladder <b>2x→20% · 3x→20% · 5x→25% · 10x→25%</b> of the book, 10% runner`);
    parts.push(`🧵 Runner trails −25% from peak (arms at 1.5x) · ⛔ stop <b>${_fmtPrice(entry * 0.5)}</b> (0.50x)`);
  }

  // ── SAFETY BLOCK ──────────────────────────────────────────────────────
  if (rs && rs.checked) {
    parts.push('\n━━ 🛡 SAFETY ━━');
    const badge = rs.score >= 80 ? '🟢' : rs.score >= 50 ? '🟡' : '🔴';
    parts.push(`Score    ${badge} <b>${rs.score}/100</b>`);
    // LP lock
    if (rs.lp >= 99)      parts.push(`LP Lock  🔒 <b>100%</b>`);
    else if (rs.lp >= 80) parts.push(`LP Lock  🔐 <b>${rs.lp.toFixed(0)}%</b>`);
    else if (rs.lp > 0)   parts.push(`LP Lock  ⚠️ <b>${rs.lp.toFixed(0)}%</b> — unlocked`);
    else                  parts.push(`LP Lock  ⚠️ unknown`);
    // Holders + top10 concentration
    if (rs.holders) {
      const top10badge = rs.top10Pct < 30 ? '🟢' : rs.top10Pct < 50 ? '🟡' : '🔴';
      let h = `Holders  <b>${rs.holders}</b>`;
      if (rs.top10Pct) h += `   Top10 ${top10badge} <b>${rs.top10Pct.toFixed(0)}%</b>`;
      if (rs.insiders)  h += `   🕵️ ${rs.insiders}`;
      parts.push(h);
    }
    // Bundlers / Snipers status
    const bSt = rs.hasBundlers ? `📦 ${rs.bundlePct ? rs.bundlePct.toFixed(0) + '%' : 'yes'}` : '✅ clean';
    const sSt = rs.hasSnipers  ? `🔫 ${rs.insiders || '?'} insider(s)` : '✅ clean';
    parts.push(`Bundlers ${bSt}   Snipers ${sSt}`);
    // Whale conviction + social commitment composite
    if (rs.convictionLabel || (social && social.score > 0)) {
      let convLine = '';
      if (rs.convictionLabel) convLine = `🐋 Conviction  <b>${rs.convictionLabel}</b>`;
      if (social && social.score >= 3) {
        const socialStr = `🔗 Socials ${social.score >= 6 ? '🟢' : '🟡'} <b>${social.label}</b>`;
        convLine = convLine ? convLine + '   ' + socialStr : socialStr;
      } else if (social && social.score > 0 && social.label) {
        convLine = (convLine ? convLine + '   ' : '') + `🔗 <b>${social.label}</b>`;
      }
      if (convLine) parts.push(convLine);
    }
    // Top risk flags (max 2)
    if (rs.risks && rs.risks.length) {
      const topR = rs.risks.slice(0, 2).map(r => r.name).filter(Boolean);
      if (topR.length) parts.push(`⚠️ ${topR.join('  ·  ')}`);
    }
  }

  // ── LINKS BLOCK ───────────────────────────────────────────────────────
  const sites = e.websites || [];
  const socials = e.socialLinks || [];
  const linkParts = [];
  for (const w of sites) if (w.url) linkParts.push(`🌐 <a href="${_esc(w.url)}">${_esc(w.label || 'Website')}</a>`);
  for (const s of socials) {
    const icon = s.type === 'twitter' || s.type === 'x' ? '𝕏' : s.type === 'telegram' ? '📱' : s.type === 'discord' ? '💬' : s.type === 'instagram' ? '📸' : '🔗';
    if (s.url) linkParts.push(`${icon} <a href="${_esc(s.url)}">${_esc(s.type || 'social')}</a>`);
  }
  if (!linkParts.length && social && social.has) {
    if (social.has.website) linkParts.push('🌐 Web');
    if (social.has.twitter) linkParts.push('𝕏 Twitter');
    if (social.has.telegram) linkParts.push('📱 TG');
    if (social.has.discord) linkParts.push('💬 Discord');
  }
  if (e.url) linkParts.push(`📊 <a href="${_esc(e.url)}">Chart</a>`);
  if (linkParts.length) parts.push('\n' + linkParts.join('  '));

  // ── FOOTER ────────────────────────────────────────────────────────────
  // One honest line. These calls are paper-tracked by the PNL engine
  // (recordCall -> 2x/5x/10x milestone wins) and the PLAN block above is
  // what the model portfolio follows — subscribers deserve to know both.
  // The old card ended with a 3-line "PNL TRACKING / ZEROX SIGNALS" promo
  // block plus a repeated CA; neither earned its channel space.
  parts.push('\n<i>🧪 Model portfolio · ladder-tracked · not financial advice</i>');

  return '\n' + parts.join('\n');
}

// ── MASTER PROMPT FOR PERFECT PNL IMAGES ────────────────────────────────
const PNL_IMAGE_MASTER_PROMPT = `You are creating a PROFESSIONAL TRADING CARD for ZEROX SIGNALS, an AI-powered crypto trading intelligence platform.

DESIGN SPECIFICATIONS:
- **Card Type**: Premium crypto trading performance card
- **Style**: Modern, sleek, professional (like Bloomberg Terminal meets crypto dashboards)
- **Colors**: Dark background (obsidian #0a0e27), accent colors based on performance (green=winning, red=losing)
- **Layout**: Clean, minimalist, professional trading UI aesthetic

CONTENT TO INCLUDE (in order of visual hierarchy):
1. **Token Symbol** (top, large, golden): $\${SYMBOL}
2. **Main Multiplier Display** (center-large, color-coded, bold): \${MULTIPLIER}×
   - If >5x: BRIGHT GREEN (#00ff41) with glow
   - If 3-5x: GOLD (#e8a020)
   - If 2-3x: ORANGE (#ffc84a)
   - If 1-2x: YELLOW (#ffaa00)
   - If <1x: RED (#ff3c3c)
3. **PnL Percentage** (large): \${PNL_PCT}% \${ARROW}
4. **Entry Price**: Entry: $\${ENTRY_PRICE}
5. **Current Price**: Current: $\${CURRENT_PRICE}
6. **Timestamp**: \${TIMESTAMP}
7. **Branding Footer**: "⚡ ZEROX SIGNALS ⚡" or "ZEROX TRADING INTELLIGENCE"
8. **Status Badge**: "🚀 WINNING" or "📉 TRACKING" or "🔴 ALERT"

VISUAL ELEMENTS:
- Use grid/graph background pattern (subtle)
- Add glowing neon accent around multiplier
- Include professional shadows and depth
- Modern sans-serif font (clean, readable)
- Professional trading UI vibes
- Minimal text, maximum impact

TONE: Professional, trustworthy, data-focused. This is for serious traders.`;

// ── PNL IMAGE GENERATOR ────────────────────────────────────────────────
// Creates PROFESSIONAL branded PNL images using HuggingFace + master prompt
async function _generatePnLImage(symbol, entryPrice, currentPrice, mult, timestamp, holders, fdv) {
  if (!entryPrice || !currentPrice) return null;
  try {
    const pnlPct = ((currentPrice - entryPrice) / entryPrice) * 100;
    const arrow = pnlPct > 0 ? '📈' : '📉';
    const status = mult >= 5 ? '🚀 WINNING' : mult >= 3 ? '✅ STRONG' : mult >= 2 ? '⚡ ACTIVE' : '🔴 WATCH';

    // Build dynamic prompt with actual values
    const dynamicPrompt = PNL_IMAGE_MASTER_PROMPT
      .replace('${SYMBOL}', symbol)
      .replace('${MULTIPLIER}', mult.toFixed(1))
      .replace('${PNL_PCT}', (pnlPct > 0 ? '+' : '') + pnlPct.toFixed(1))
      .replace('${ARROW}', arrow)
      .replace('${ENTRY_PRICE}', entryPrice.toFixed(6))
      .replace('${CURRENT_PRICE}', currentPrice.toFixed(6))
      .replace('${TIMESTAMP}', new Date(timestamp).toLocaleString());

    // Try HuggingFace Flux (text-to-image) through the shared key pool.
    // The previous code hit `api-inference.huggingface.co` directly — a retired
    // provider that returns 410 Gone — and then called response.buffer(), which
    // is node-fetch v2 API that native fetch does not have. Two reasons it could
    // never have produced an image. The pool routes to a live provider instead.
    try {
      const hfPool = require('./lib/hf-keys');
      if (hfPool.keys().length) {
        const out = await hfPool.generateSafe(dynamicPrompt, { width: 1024, height: 1024 });
        if (out.buffer) return `data:image/png;base64,${out.buffer.toString('base64')}`;
      }
    } catch (e) {
      console.warn('[PnL] HF image failed, falling back to SVG:', e.message);
    }

    // FALLBACK: Premium SVG card matching master prompt spec
    const color = mult >= 5 ? '#00ff41' : mult >= 3 ? '#e8a020' : mult >= 2 ? '#ffc84a' : mult >= 1 ? '#ffaa00' : '#ff3c3c';
    const bgColor = mult >= 5 ? 'rgba(0,255,65,0.05)' : 'rgba(232,160,32,0.05)';

    const svg = `<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:#0a0e27;stop-opacity:1" />
          <stop offset="100%" style="stop-color:#1a1f3a;stop-opacity:1" />
        </linearGradient>
        <filter id="glow">
          <feGaussianBlur stdDeviation="4" result="coloredBlur"/>
          <feMerge>
            <feMergeNode in="coloredBlur"/>
            <feMergeNode in="SourceGraphic"/>
          </feMerge>
        </filter>
      </defs>
      <rect width="800" height="600" fill="url(#grad)"/>
      <rect width="800" height="600" fill="${bgColor}"/>

      <!-- Grid Background -->
      <g stroke="rgba(100,200,255,0.1)" stroke-width="1">
        <line x1="0" y1="150" x2="800" y2="150"/><line x1="0" y1="300" x2="800" y2="300"/><line x1="0" y1="450" x2="800" y2="450"/>
      </g>

      <!-- Token Symbol -->
      <text x="400" y="80" font-size="36" font-weight="bold" text-anchor="middle" fill="#e8a020" font-family="monospace">$${symbol}</text>

      <!-- Main Multiplier -->
      <text x="400" y="240" font-size="120" font-weight="bold" text-anchor="middle" fill="${color}" font-family="monospace" filter="url(#glow)">${mult.toFixed(1)}×</text>

      <!-- PnL % -->
      <text x="400" y="320" font-size="44" font-weight="bold" text-anchor="middle" fill="${color}">${arrow} ${(pnlPct > 0 ? '+' : '')}${pnlPct.toFixed(1)}%</text>

      <!-- Entry/Current Prices -->
      <text x="100" y="420" font-size="14" fill="#9ca3af">Entry: <tspan fill="${color}" font-weight="bold">$${entryPrice.toFixed(6)}</tspan></text>
      <text x="100" y="450" font-size="14" fill="#9ca3af">Current: <tspan fill="${color}" font-weight="bold">$${currentPrice.toFixed(6)}</tspan></text>

      <!-- Status Badge -->
      <rect x="500" y="400" width="220" height="50" fill="${bgColor}" stroke="${color}" stroke-width="2" rx="8"/>
      <text x="610" y="435" font-size="20" font-weight="bold" text-anchor="middle" fill="${color}">${status}</text>

      <!-- Footer -->
      <text x="400" y="560" font-size="16" font-weight="bold" text-anchor="middle" fill="#00ff9c" font-family="monospace">⚡ ZEROX SIGNALS ⚡</text>
      <text x="400" y="590" font-size="11" text-anchor="middle" fill="#9ca3af">${new Date(timestamp).toLocaleString()}</text>
    </svg>`;

    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  } catch (e) {
    console.error('[PnL] image gen error:', e.message);
    return null;
  }
}
async function _pollGecko() {
  const cfg = _cfg();
  if ((!cfg.token && !cfg.recordOnly) || (!cfg.newpools && !cfg.trending)) return;
  const kinds = []; if (cfg.newpools) kinds.push('new_pools'); if (cfg.trending) kinds.push('trending_pools');
  const _geckoMaxPer = _isDeadHour() ? 1 : (_isPeakHour() ? Math.min(cfg.maxPer + 3, 10) : _isWeekend() ? Math.min(cfg.maxPer + 3, 10) : cfg.maxPer);
  let posted = 0;
  for (const chain of cfg.chains) {
    const net = GT_NET[chain]; if (!net) continue;
    for (const kind of kinds) {
      if (posted >= _geckoMaxPer) break;
      let data;
      try { const r = await fetch(GT(net, kind, 1), { headers: { accept: 'application/json' } }); if (!r.ok) continue; const j = await r.json(); data = (j && j.data) || []; } catch (e) { continue; }
      for (const p of data) {
        if (posted >= _geckoMaxPer) break;
        const a = p && p.attributes; const id = p && p.id; if (!a || !id) continue;
        if (_seenPool.has(id)) continue;
        const liq = Number(a.reserve_in_usd) || 0, vol = Number(a.volume_usd && a.volume_usd.h24) || 0, fdv = Number(a.fdv_usd) || 0;
        const _bt = (p.relationships && p.relationships.base_token && p.relationships.base_token.data && p.relationships.base_token.data.id) || '';
        const _taddr = _bt.indexOf('_') >= 0 ? _bt.slice(_bt.indexOf('_') + 1) : _bt;
        // new_pools FDV gates (corpus audit 2026-08-06):
        // <$5K = 2% 3x rate — let bonded handle micro-FDV via pump.fun graduation
        // $10-25K = 48% rug rate, 23% 2x — net negative, skip. Sweet spot is $5-10K (27% 2x, 25% rug).
        // 2026-10-14 CURATED LAUNCHPAD ALLOWLIST (owner spec): pump + stonkfun
        // ONLY — other launchpads "don't float but dump even after running up,
        // no room to take profit" (owner). pump.fun mints are identified by
        // the definitive "pump" suffix; non-pump candidates get ONE Jupiter
        // launchpad lookup (cached 60s) and pass only if launchpad === stonkfun.
        // Fail-closed: unknown launchpad = not allowed.
        let _isPumpGrad = false;
        if (fdv >= 15000 && fdv <= 100000 && _taddr) {
          if (_taddr.endsWith('pump')) _isPumpGrad = true;
          else {
            try {
              const jr = await fetch('https://lite-api.jup.ag/tokens/v2/search?query=' + encodeURIComponent(_taddr), { signal: AbortSignal.timeout(8000) });
              if (jr.ok) {
                const jup = await jr.json();
                const t0 = Array.isArray(jup) && jup[0];
                if (t0 && t0.launchpad === 'stonkfun') _isPumpGrad = true;
              }
            } catch (e) {}
          }
        }
        if (kind === 'new_pools' && fdv > 0 && fdv < 5000) { _seenPool.add(id); continue; }
        if (kind === 'new_pools' && fdv > 10000 && !_isPumpGrad) { _seenPool.add(id); continue; }
        // allowlisted graduation sighting -> surge watchlist (called or not)
        if (_isPumpGrad) { try { pnl.recordGraduation({ mint: _taddr, symbol: (a.name || '').split('/')[0].trim(), name: a.name || '', gradFdv: fdv }); } catch (e) {} }
        // Age gate: reject tokens < 5 minutes old (too fresh for safe entry)
        const createdAtMs = a.pool_created_at ? new Date(a.pool_created_at).getTime() : 0;
        if (createdAtMs > 0 && !_passesAgeGate(createdAtMs)) { _seenPool.add(id); continue; }
        // Micro-FDV relative volume gate: tokens under $15K FDV cannot have $15K+ 24h vol by definition.
        // Use vol/fdv ratio instead — Debt($7K,36x), speedun($9K,10x) had ~3-5x daily turnover.
        // 2026-10-14 FRESH-POOL VOLUME FIX: a minutes-old pool CANNOT have $20k of 24h
        // volume — the flat vol24 floor here is how fresh graduations silently died
        // before any real gate ran (zero reject-log entries for 4 days while coins
        // bonded). Pools < 90 min old now need only vol1h >= $2,000.
        const _poolAgeMin = createdAtMs > 0 ? (Date.now() - createdAtMs) / 60000 : null;
        const _volOk = fdv > 0 && fdv < 15000
          ? (vol / fdv) >= 1.5
          : (_poolAgeMin !== null && _poolAgeMin < 90)
            ? (Number(a.volume_usd && a.volume_usd.h1) || 0) >= 2000
            : vol >= cfg.minVol24h;
        if (liq < cfg.minLiq || !_volOk || !_passesFdv(cfg, fdv)) continue;
        const _chg = Number(a.price_change_percentage && a.price_change_percentage.h24);
        if (cfg.bullishOnly && isFinite(_chg) && _chg < -10) continue;   // skip bearish (funnel)
        const _dk = _taddr || id;   // dedupe key: token address if present, else the pool id (always present)
        if (core.wasAlerted(_dk)) continue;   // GLOBAL persistent de-dupe (fixes GeckoTerminal repeats)
        if (_badMint(_dk)) continue;          // persisted rug/scam reject cache
        // SCAM FILTER — extract base token symbol from pair name ("USOR / SOL" → "USOR")
        // This was missing from gecko path — USOR/USOP/USOV type tokens were slipping through here.
        const _gSym = (a.name || '').split('/')[0].trim().replace(/[^A-Z0-9]/gi, '');
        const _gName = a.name || '';
        if (_gSym && _isScamSym(_gSym)) { _markBadMint(_dk); _seenPool.add(id); continue; }
        if (_isScamName(_gName)) { _seenPool.add(id); continue; }
        if (_gSym && !_symCooldownOk(_gSym)) { _seenPool.add(id); continue; }
        if (_poolSeeded) {
          // For new_pools on Solana: only call tokens that graduated from pump.fun.
          // Direct Raydium launches (no pump.fun history) have a near-zero win rate vs pump.fun graduates.
          if (kind === 'new_pools' && net === 'solana' && _taddr) {
            const _pumpCheck = await _pumpDetail(_taddr);
            if (!_pumpCheck) { _seenPool.add(id); continue; }   // not pump.fun origin — skip silently
            if (_pumpCheck.is_banned || _pumpCheck.nsfw) { _seenPool.add(id); continue; }
          }
          let card = _poolCard(net, kind, a, _taddr);
          // Sleeper revival detection: pool/token created >30 days ago but showing fresh momentum.
          // Old tokens that have been dormant then suddenly spike 15%+ = high-asymmetry recovery play.
          const _poolCreatedAt = a.pool_created_at ? new Date(a.pool_created_at).getTime() : 0;
          const _poolAgeMs = _poolCreatedAt > 0 ? Date.now() - _poolCreatedAt : 0;
          const _isRevival = _poolAgeMs > 30 * 86400000 && isFinite(_chg) && _chg >= 15;
          if (_isRevival) {
            const _ageLabel = _ageStr(_poolAgeMs);
            card = `🌅 <b>REVIVAL PLAY</b> — ${_ageLabel} old · +${Math.round(_chg)}% today\n` + card;
          }
          // social scoring for gecko pools
          let social = null;
          if (cfg.requireWebsite || cfg.requireTwitter || cfg.requireSocial || cfg.requireLocked || cfg.minSocialScore) {
            social = await _socialScore(null, _taddr);
            if (!_passesSocial(cfg, social)) continue;
          }
          let rs = null;
          if (cfg.rugFilter && net === 'solana') { const mint = _mintFromGecko(p); if (mint) rs = await _rugScore(mint); }
          if (rs && rs.checked && rs.score < cfg.rugMinScore) { _markBadMint(_dk); continue; }   // below safety floor
          if (!_holdersOk(cfg, rs)) continue;                            // must have holders
          if (!_top10Ok(cfg, rs)) continue;                              // top10 concentration
          if (!_lpLockedOk(cfg, rs)) { if (rs && rs.checked) _markBadMint(_dk); continue; }    // LP must be locked ≥80% (transient API blip = retry next cycle, NOT a permanent bad-mint)
          if (!_snipersOk(cfg, rs)) continue;                            // no snipers/bundlers
          if (!_bundlersOk(cfg, rs)) continue;                           // no BIG bundles (>maxBundlerPct)
          if (!_devOk(cfg, rs)) continue;                               // dev/launch wallet ≤7% (spec 2026-10-12)
          if (cfg.rugFilter) { const gp = await _goplusCheck(_taddr || _dk); if (gp && !gp.ok) continue; }  // no honeypot / mintable / hidden owner
          if (!_liqMatches(cfg, liq, fdv)) continue;                     // liq must match mcap
          if (_overCap(cfg, fdv, rs)) continue;                          // >maxFdv unless premium safety
          const _u = a.address ? `https://www.geckoterminal.com/${net}/pools/${a.address}` : '';
          // CA-first so trading bots (Phanes etc.) can auto-buy before the full card lands
          if (!cfg.recordOnly && _taddr) await core.broadcast(`🆕 <b>NEW SIGNAL</b> — ${_esc(a.name || kind)} — ${kind === 'new_pools' ? 'NEW' : 'HOT'} ◎ SOL\n<code>${_esc(_taddr)}</code>`).catch(() => {});
          const _geckoBrain = await _brainInsight({ top10Pct: rs && rs.top10Pct, liqPct: fdv > 0 ? (liq / fdv * 100) : 0, volAccel: !!_isRevival, fdv, source: kind });
          const _detail = _detailBlock(rs, social, { liq, fdv, mint: _taddr || _dk, url: _u, entryPrice: Number(a.base_token_price_usd || 0), createdAt: a.pool_created_at ? new Date(a.pool_created_at).getTime() : 0, vol24: Number(a.volume_usd && a.volume_usd.h24) || 0, vol1h: Number(a.volume_usd && a.volume_usd.h1) || 0 }) + (_geckoBrain || '');
          const ok = cfg.recordOnly ? true : (await core.broadcast(card + _detail, { buttons: core.buildButtons(_taddr || _dk, net, _u) })) > 0;
          if (ok) {
            core.markAlerted(_dk);
            _seenPool.add(id);   // mark seen ONLY after successful post — rejected pools re-evaluate next cycle
            posted++;
            try { pnl.recordCall({ source: kind, chain: net, mint: _taddr || _dk, name: a.name, entryFdv: fdv, entryPrice: Number(a.base_token_price_usd) || 0, holders: (rs && rs.holders) || 0, liq, vol24: vol, vol1h: Number(a.volume_usd && a.volume_usd.h1) || 0, rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), topHolders: (rs && rs.topHolders) || [] }); } catch (e) {}
            const _venue = (p.relationships && p.relationships.dex && p.relationships.dex.data && p.relationships.dex.data.id) || '';
            _logFeatures({ mint: _taddr || _dk, chain: net, name: a.name, source: kind, entryFdv: fdv, entryPrice: Number(a.base_token_price_usd) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, holders: (rs && rs.holders) || 0, locked: !!(rs && rs.lp >= 80), venue: _venue, vol24h: vol, liquidity: liq, sourceCount: 1 });
          }
        }
        // cap _seenPool size (only posted pools are in here now, so this rarely triggers)
        if (_seenPool.size > _SEEN_CAP) { const f = _seenPool.values().next().value; _seenPool.delete(f); }
      }
    }
  }
  _poolSeeded = true;   // first poll only seeds — then post only NEW pools
}

// ── HELIUS SOURCE — on-chain VERIFIED fresh SPL mints (free, keyed) ──────────
// Discovery: pump.fun's newest-coins feed (guaranteed-fresh SPL mints, sorted by
// created_timestamp desc — Helius DAS searchAssets sorted by created returns only
// Meteora/Sorare NFTs, and SPL mints carry no createdAt metadata, so the mint list
// must come from an SPL-native source).
// Verification: each candidate is checked with Helius DAS getAsset BEFORE we trust
// it — must resolve on-chain as FungibleToken with 0 royalty, not locked, not burnt,
// not frozen, not compressed. Then DexScreener cross-checks real price/FDV/liquidity
// and the exact same safety pipeline runs as every other source.
// Requires HELIUS_RPC_URL (or HELIUS_API_KEY → mainnet.helius-rpc.com/?api-key=).
const _heliusSeen = new Set();
let _heliusRpcUrl = null;
let _heliusWarned = false;
function _heliusRpc() {
  if (_heliusRpcUrl) return _heliusRpcUrl;
  _heliusRpcUrl = process.env.HELIUS_RPC_URL ||
    (process.env.HELIUS_API_KEY ? 'https://mainnet.helius-rpc.com/?api-key=' + process.env.HELIUS_API_KEY : null);
  return _heliusRpcUrl;
}
async function _pollHelius() {
  const cfg = _cfg();
  if (!cfg.token || cfg.helius === false) return;
  const rpc = _heliusRpc();
  if (!rpc) {
    if (!_heliusWarned) { _heliusWarned = true; console.log('[tg-signals] helius source off — set HELIUS_RPC_URL or HELIUS_API_KEY'); }
    return;
  }
  if (!cfg.chains.includes('solana')) return;   // Helius scan is Solana-native
  // One batch per poll; keep the DexScreener cross-check well under its free cap.
  const maxPost = _isDeadHour() ? 1 : Math.min(cfg.maxPer, 3);
  let posted = 0;

  // Fresh SPL mints straight from pump.fun (newest first). Helius then verifies
  // each one on-chain before we consider it — that is the source's edge.
  let coins = [];
  try {
    const r = await fetch(PF_COINS, { headers: PF_HEADERS, signal: AbortSignal.timeout(12000) });
    const j = await r.json();
    coins = Array.isArray(j) ? j : [];
  } catch (e) { return; }

  for (const c of coins) {
    if (posted >= maxPost) break;
    const mint = c && c.mint;
    if (!mint || String(mint).length < 32) continue;
    const sym = String(c.symbol || '').trim();
    const name = String(c.name || '').trim();
    if (!sym) continue;
    if (_heliusSeen.has(mint) || core.wasAlerted(mint) || _badMint(mint)) continue;
    if (_isScamSym(sym) || _isScamName(name)) { _markBadMint(mint); _heliusSeen.add(mint); continue; }
    if (!_symCooldownOk(sym)) { _heliusSeen.add(mint); continue; }

    // Helius DAS getAsset — the mint must actually exist on-chain and be a clean
    // fungible token (0 royalty, unlocked, not burnt/frozen/compressed). Mints that
    // fail DAS resolution or look altered are skipped without burning alert credits.
    let asset = null;
    try {
      const r = await fetch(rpc, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'shaddai-helius', method: 'getAsset', params: { id: mint } }),
        signal: AbortSignal.timeout(15000)
      });
      const j = await r.json();
      if (j.error || !j.result) { _heliusSeen.add(mint); continue; }
      asset = j.result;
    } catch (e) { _heliusSeen.add(mint); continue; }

    if (asset.interface && asset.interface !== 'FungibleToken') { _heliusSeen.add(mint); continue; }
    const royalty = asset.royalty || {};
    if (royalty.basis_points > 0 || royalty.locked) { _heliusSeen.add(mint); continue; }
    if (asset.burnt || asset.frozen || asset.compressed) { _heliusSeen.add(mint); continue; }

    // Free DexScreener cross-check → real price/FDV/liquidity + chart + info.
    let pair = null;
    try {
      const r = await fetch(DS_TOKEN('solana', mint), { signal: AbortSignal.timeout(12000) });
      const j = await r.json();
      const pairs = (j && j.pairs) || [];
      // Prefer Raydium (pump.fun graduates) with the deepest book.
      pair = pairs
        .filter(p => p && p.chainId === 'solana' && p.liquidity && Number(p.liquidity.usd) > 0)
        .sort((x, y) => {
          const a = x.dexId === 'raydium' ? 1 : 0, b = y.dexId === 'raydium' ? 1 : 0;
          if (a !== b) return b - a;
          return (Number(y.liquidity.usd) || 0) - (Number(x.liquidity.usd) || 0);
        })[0] || null;
    } catch (e) { }
    if (!pair) { _heliusSeen.add(mint); continue; }

    const liq = Number(pair.liquidity.usd) || 0;
    const vol = Number(pair.volume && pair.volume.h24) || 0;
    const fdv = Number(pair.fdv) || 0;
    const chg = Number(pair.priceChange && pair.priceChange.h24) || 0;
    if (liq < cfg.minLiq) { _heliusSeen.add(mint); continue; }
    // Micro-FDV relative volume gate (same rule as gecko new_pools).
    const volOk = fdv > 0 && fdv < 15000 ? (vol / fdv) >= 1.5 : vol >= cfg.minVol24h;
    if (!volOk || !_passesFdv(cfg, fdv)) { _heliusSeen.add(mint); continue; }
    if (cfg.bullishOnly && isFinite(chg) && chg < -10) { _heliusSeen.add(mint); continue; }

    // pump.fun origin gate — direct Raydium launches historically win far less.
    if (_poolSeeded) {
      const pc = await _pumpDetail(mint);
      if (!pc || pc.is_banned || pc.nsfw) { _heliusSeen.add(mint); continue; }
    }

    // Safety + social gates shared with the other sources.
    let social = null;
    if (cfg.requireWebsite || cfg.requireTwitter || cfg.requireSocial || cfg.requireLocked || cfg.minSocialScore) {
      social = await _socialScore(null, mint, pair);
      if (!_passesSocial(cfg, social)) { _heliusSeen.add(mint); continue; }
    }
    let rs = null;
    if (cfg.rugFilter) rs = await _rugScore(mint);
    if (rs && rs.checked && rs.score < cfg.rugMinScore) { _markBadMint(mint); _heliusSeen.add(mint); continue; }
    if (!_holdersOk(cfg, rs) || !_top10Ok(cfg, rs)) { _heliusSeen.add(mint); continue; }
    if (!_lpLockedOk(cfg, rs)) { _markBadMint(mint); _heliusSeen.add(mint); continue; }
    if (!_snipersOk(cfg, rs) || !_bundlersOk(cfg, rs)) { _heliusSeen.add(mint); continue; }
    if (!_devOk(cfg, rs)) { _heliusSeen.add(mint); continue; }               // dev/launch wallet ≤7% (spec 2026-10-12)
    if (cfg.rugFilter) { const gp = await _goplusCheck(mint); if (gp && !gp.ok) { _heliusSeen.add(mint); continue; } }  // no honeypot / mintable / hidden owner
    if (!_liqMatches(cfg, liq, fdv) || _overCap(cfg, fdv, rs)) { _heliusSeen.add(mint); continue; }

    // Gecko-shaped card data so _poolCard/_detailBlock reuse the exact same rendering.
    const a = {
      name: (pair.baseToken && pair.baseToken.symbol ? pair.baseToken.symbol : sym) + ' / SOL',
      address: pair.pairAddress || '',
      base_token_price_usd: pair.priceUsd || '0',
      reserve_in_usd: String(liq),
      fdv_usd: fdv ? String(fdv) : '',
      volume_usd: { h24: String(vol), h1: String(pair.volume && pair.volume.h1 || 0) },
      price_change_percentage: { h24: String(chg), h1: String(pair.priceChange && pair.priceChange.h1 || 0) },
      pool_created_at: pair.pairCreatedAt ? new Date(pair.pairCreatedAt).toISOString() : null,
    };
    const chartUrl = pair.url || ('https://dexscreener.com/solana/' + mint);
    // CA-first so trading bots can auto-buy before the full card lands.
    await core.broadcast(`🆕 <b>NEW SIGNAL</b> — ${_esc(sym)} — ${_esc(name)} ◎ SOL\n<code>${_esc(mint)}</code>`).catch(() => {});
    const helBrain = await _brainInsight({ top10Pct: rs && rs.top10Pct, liqPct: fdv > 0 ? (liq / fdv * 100) : 0, volAccel: chg >= 15, fdv, source: 'helius' });
    const card = '🔭 <b>ON-CHAIN VERIFIED</b> — Helius getAsset scan\n' + _poolCard('solana', 'helius', a, mint);
    const ok = (await core.broadcast(card + _detailBlock(rs, social, { liq, fdv, mint, url: chartUrl, entryPrice: Number(pair.priceUsd || 0), createdAt: pair.pairCreatedAt ? new Date(pair.pairCreatedAt).getTime() : 0, vol24: vol, vol1h: Number(pair.volume && pair.volume.h1) || 0 }) + (helBrain || ''), { buttons: core.buildButtons(mint, 'solana', chartUrl) })) > 0;
    if (ok) {
      core.markAlerted(mint);
      _heliusSeen.add(mint);
      posted++;
      try { pnl.recordCall({ source: 'helius', chain: 'solana', mint, name: sym, symbol: sym, entryFdv: fdv, entryPrice: Number(pair.priceUsd) || 0, holders: (rs && rs.holders) || 0, vol1h: Number(pair.volume && pair.volume.h1) || 0, vol24: vol, liq, rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), topHolders: (rs && rs.topHolders) || [] }); } catch (e) {}
      _logFeatures({ mint, chain: 'solana', name: sym, symbol: sym, source: 'helius', entryFdv: fdv, entryPrice: Number(pair.priceUsd) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, holders: (rs && rs.holders) || 0, locked: !!(rs && rs.lp >= 80), venue: pair.dexId || '', vol24h: vol, liquidity: liq, sourceCount: 1 });
    }
    if (_heliusSeen.size > _SEEN_CAP) { const f = _heliusSeen.values().next().value; _heliusSeen.delete(f); }
  }
}

// ── BOOST WATCHER — DexScreener paid boosts with real volume ─────────────────
// Catches tokens that paid for DexScreener promotion AND are actively pumping.
// These are missed by the trending path which watches the trending endpoint, not boosts.
// Win condition: paid boost (skin in game) + 1h volume spike + passing rug/scam checks.
const _seenBoost = new Set();
let _boostWatchSeeded = false;
async function _pollBoosts() {
  const cfg = _cfg();
  if (!cfg.token || !cfg.signals) return;
  try {
    const r = await fetch('https://api.dexscreener.com/token-boosts/latest/v1', { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return;
    const items = await r.json();
    if (!Array.isArray(items)) return;
    const sol = items.filter(i => String(i.chainId || '').toLowerCase() === 'solana');
    let posted = 0;
    for (const t of sol) {
      if (posted >= 3) break;
      const mint = t.tokenAddress;
      if (!mint || _seenBoost.has(mint)) continue;
      _seenBoost.add(mint);
      if (_seenBoost.size > _SEEN_CAP) { const f = _seenBoost.values().next().value; _seenBoost.delete(f); }
      if (!_boostWatchSeeded) continue;   // first run only seeds the seen set
      if (core.wasAlerted(mint)) continue;
      if (_badMint(mint)) continue;   // persisted rug/scam reject cache
      // Early scam/name check
      const _bSym = (t.description || '').split(' ')[0].replace(/[^A-Z0-9]/gi, '') || '';
      if (_bSym && _isScamSym(_bSym)) continue;
      if (!_symCooldownOk(_bSym)) continue;
      // Must have real volume — fetch pair data
      let pair = null;
      try {
        const r2 = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${mint}`, { signal: AbortSignal.timeout(6000) });
        if (r2.ok) {
          const j2 = await r2.json();
          const pairs = (j2 && j2.pairs) || [];
          pair = pairs
            .filter(p => !_BAD_VENUES.has(p.dexId) && (p.liquidity && p.liquidity.usd || 0) >= cfg.minLiq)
            .sort((a, b) => (b.liquidity && b.liquidity.usd || 0) - (a.liquidity && a.liquidity.usd || 0))[0];
        }
      } catch (e) { continue; }
      if (!pair) continue;
      const sym  = pair.baseToken && pair.baseToken.symbol || '?';
      const name = pair.baseToken && pair.baseToken.name   || '';
      if (_isScamSym(sym)) continue;
      if (_isScamName(name)) continue;
      if (!_symCooldownOk(sym)) continue;
      const fdv   = Number(pair.fdv || pair.marketCap) || 0;
      const liq   = Number(pair.liquidity && pair.liquidity.usd) || 0;
      const vol1h = Number(pair.volume && pair.volume.h1) || 0;
      const vol24 = Number(pair.volume && pair.volume.h24) || 0;
      const chg1h = Number(pair.priceChange && pair.priceChange.h1) || 0;
      // Gate: must have real 1h volume AND be pumping
      if (vol1h < 8000) continue;          // at least $8K in last hour
      if (chg1h < 10) continue;            // must be up at least 10% in last hour
      if (fdv < cfg.minFdv) continue;
      // FDV ceiling tightened $500K -> $150K (2026-08-27, live data: 'boosted' was the single
      // worst-performing source — score 26/100, 38 deaths vs. 6 wins on aged calls — while also
      // being the highest-volume source, dragging overall win rate down the most). A paid
      // DexScreener boost signals marketing budget, not fundamentals — high-FDV boosted plays
      // are disproportionately late-stage pumps bought as exit liquidity.
      if (fdv > (cfg.maxFdv || 100000)) continue;   // 2026-10-14: band top (re-enabled by owner under full gates)
      if (liq < cfg.minLiq) continue;
      // Buy pressure check — skip if clearly dumping
      const _bp = _buyPressure(pair);
      if (_bp.bullish === false && _bp.ratio < 0.40) continue;
      // Rug check — NO discount for paid boosts (previously halved to ~30 vs the standard 60;
      // a token's owner paying for exposure says nothing about its fundamentals, and the
      // discount correlated with 'boosted' being the worst-scoring live source).
      let rs = null;
      if (cfg.rugFilter) rs = await _rugScore(mint);
      if (rs && rs.checked && rs.score < cfg.rugMinScore) continue;
      if (!_holdersOk(cfg, rs)) continue;
      // Concentration/insider checks — boosted previously had NONE of these (trending and
      // bonded both did). A paid boost cannot buy past top10 concentration, sniper presence,
      // or bundler risk; no flex loophole here either, for the same reason as above.
      if (!_top10Ok(cfg, rs)) continue;
      if (!_snipersOk(cfg, rs)) continue;
      if (!_bundlersOk(cfg, rs)) continue;
      if (!_lpLockedOk(cfg, rs)) { if (rs && rs.checked) _markBadMint(mint); continue; }   // vetted-unlocked bans; unvetted (not indexed yet) retries next poll
      // GoPlus hard block
      const gp = await _goplusCheck(mint);
      if (gp && !gp.ok) continue;
      // Social
      const social = await _socialScore(null, mint, pair);
      const _profData = _profileMap.get(mint);
      const _gpLabel  = gp && gp.label ? '\n' + gp.label : '';
      const _bpLabel  = _bp.label || '';
      const _boostAmt = Number(t.totalAmount || t.amount || 0);
      const _extra = { liq, fdv, mint, url: pair.url || '', entryPrice: Number(pair.priceUsd || 0), createdAt: pair.pairCreatedAt || 0, vol24, vol1h, websites: (pair.info && pair.info.websites) || [], socialLinks: (pair.info && pair.info.socials) || [] };
      const card =
        `🆕 <b>NEW SIGNAL</b> 🚀 <b>$${_esc(sym)}</b>${name && name !== sym ? ` — ${_esc(name)}` : ''}\n` +
        `DEX Boosted · ${_esc(String(chg1h.toFixed(0)))}% last hour\n` +
        `━━━━━━━━━━━━━\n` +
        `💰 MC  <b>${_fmtUsd(fdv)}</b>   💧 Liq  <b>${_fmtUsd(liq)}</b>\n` +
        `📊 Vol  <b>${_fmtUsd(vol24)}</b> 24h   <b>${_fmtUsd(vol1h)}</b> 1h\n` +
        (_bpLabel ? `${_bpLabel}\n` : '') +
        (social && social.label ? `${social.label}\n` : '');
      const _boostBrain = await _brainInsight({ top10Pct: rs && rs.top10Pct, liqPct: fdv > 0 ? (liq / fdv * 100) : 0, boosted: true, volAccel: chg1h >= 10, fdv, source: 'boosted' });
      const msg = card + _detailBlock(rs, social, _extra) + _gpLabel + (_boostBrain || '');
      const imgUrl = (t.icon) || (_profData && _profData.icon) || (pair.info && pair.info.imageUrl) || '';
      await core.broadcast(`🆕 <b>NEW SIGNAL</b> — $${_esc(sym)} — BOOSTED ◎ SOL\n<code>${_esc(mint)}</code>`);
      const ok = (imgUrl
        ? await core.broadcastPhoto(imgUrl, msg, core.buildButtons(mint, 'solana', pair.url || ''))
        : await core.broadcast(msg, { buttons: core.buildButtons(mint, 'solana', pair.url || '') })
      ) > 0;
      if (ok) {
        _trackSym(sym);
        core.markAlerted(mint);
        posted++;
        try { pnl.recordCall({ source: 'boosted', chain: 'solana', mint, name, symbol: sym, entryFdv: fdv, entryPrice: Number(pair.priceUsd || 0), holders: (rs && rs.holders) || 0, liq, vol1h, vol24, topHolders: (rs && rs.topHolders) || [], rugScore: (rs && rs.score) || 0, lpPct: (rs && rs.lp) || 0, top10Pct: (rs && rs.top10Pct) || 0, insiders: (rs && rs.insiders) || 0, bundlers: !!(rs && rs.hasBundlers), snipers: !!(rs && rs.hasSnipers), locked: !!(rs && rs.lp >= 80), venue: pair.dexId || '' }); } catch (e) {}
      }
    }
    _boostWatchSeeded = true;
  } catch (e) { console.warn('[tg-boosts] poll error:', e.message); }
}

let _timer = null, _bondTimer = null, _geckoTimer = null, _pipelineTimer = null, _boostTimer = null, _heliusTimer = null;
function startTelegramSignals() {
  // 6-hour rotating FLUX brand background (feeds the SHADDAI Labs signal card)
  try { brandBg.start(); } catch (e) {}
  const cfg = _cfg();
  if (!cfg.token && !cfg.recordOnly) {
    console.log('[tg-signals] disabled — set TELEGRAM_BOT_TOKEN to enable the DEX signals feed (broadcasts to the channel + every chat the bot is in).');
    return;
  }
  if (_timer) return;
  if (cfg.recordOnly) {
    // No Telegram token (Render free tier etc.): scan the DEX feeds and log fresh
    // calls to tg-calls.json so the Signals tab stays populated — no broadcasts.
    console.log(`[tg-signals] RECORD-ONLY mode — no TELEGRAM_BOT_TOKEN: scanning DEX feeds, logging calls to tg-calls.json for the Signals tab (no Telegram broadcasts). trending/${Math.round(cfg.interval / 1000)}s · gecko=${Math.round(cfg.geckoInterval / 1000)}s`);
    setTimeout(() => { _pollOnce().catch(() => {}); }, 6000);
    _timer = setInterval(() => { _pollOnce().catch(() => {}); }, cfg.interval);
    if (_timer.unref) _timer.unref();
    setTimeout(() => { _pollGecko().catch(() => {}); }, 9000);
    _geckoTimer = setInterval(() => { _pollGecko().catch(() => {}); }, cfg.geckoInterval);
    if (_geckoTimer.unref) _geckoTimer.unref();
    return;
  }
  if (!core.acquireBroadcastLock()) { console.log('[tg-signals] another instance owns broadcasting — signals not started here (prevents duplicate sends).'); return; }
  console.log(`[tg-signals] ENABLED → ${cfg.channel || '(no channel — DM chats only)'} · chains=${cfg.chains.join(',')} · trending/${Math.round(cfg.interval / 1000)}s · bonded=${cfg.bonded ? Math.round(cfg.bondedInterval / 1000) + 's' : 'off'}`);

  // Start token-db auto-save
  try { require('./token-db').startAutoSave(); } catch (e) {}

  // Wallet watcher disabled — ape alerts from seeded RAC-cluster wallets were flagging rugs
  // Re-enable: wallets.startWalletWatcher() here when better wallet sources are identified

  // Pipeline: 4-stage discovery → confirm → validate → enrich (20s cycle)
  const pipeline = require('./pipeline');
  console.log('[tg-signals] pipeline armed — 4-stage discovery cycle');
  setTimeout(() => { _pipelineCycle(pipeline).catch(() => {}); }, 10000);
  _pipelineTimer = setInterval(() => { _pipelineCycle(pipeline).catch(() => {}); }, 20000);
  if (_pipelineTimer.unref) _pipelineTimer.unref();

  // ZEROX learning: every 30 min re-analyze call outcomes → weights + failure patterns + auto-tune suggestions
  const _learnTimer = setInterval(() => {
    try {
      const tokenDb = require('./token-db');
      tokenDb.analyzeOutcomes();
      tokenDb.analyzeFailures();
      tokenDb.autoTune();
    } catch (e) {}
  }, 30 * 60000);
  if (_learnTimer.unref) _learnTimer.unref();

  // trending feed (DexScreener boosts) — first run after a short delay so it doesn't fight boot
  setTimeout(() => { _pollOnce().catch(() => {}); }, 8000);
  _timer = setInterval(() => { _pollOnce().catch(() => {}); }, cfg.interval);
  if (_timer.unref) _timer.unref();
  // bonded feed (pump.fun graduations) — seed first (no dump), then post only NEW bonds
  if (cfg.bonded) {
    setTimeout(() => { _pollBonded().catch(() => {}); }, 4000);
    _bondTimer = setInterval(() => { _pollBonded().catch(() => {}); }, cfg.bondedInterval);
    if (_bondTimer.unref) _bondTimer.unref();
  }
  // pre-bonding feed (pump.fun tokens approaching graduation — early entry before the bond)
  if (cfg.preBonding) {
    setTimeout(() => { _pollPreBonded().catch(() => {}); }, 5000);
    const _preBondTimer = setInterval(() => { _pollPreBonded().catch(() => {}); }, 3 * 60000);   // every 3 min
    if (_preBondTimer.unref) _preBondTimer.unref();
  }
  // Boost watcher — DexScreener paid boosts with active 1h volume spike.
  // Toggled OFF by default 2026-10-11: worst-performing source in the record
  // (38 deaths vs 6 wins on aged calls, per the 2026-08-27 tightening note)
  // and the poller was timing out on every pass. Config: "boosted": true.
  if (cfg.boosted) {
    setTimeout(() => { _pollBoosts().catch(() => {}); }, 7000);
    _boostTimer = setInterval(() => { _pollBoosts().catch(() => {}); }, 5 * 60000);   // every 5 min
    if (_boostTimer.unref) _boostTimer.unref();
  } else {
    console.log('[tg-signals] boosted feed OFF — worst source in the backtest; re-enable with "boosted": true in tg-config.json');
  }
  // GeckoTerminal new/trending pools — seed first, then post only NEW pools
  setTimeout(() => { _pollGecko().catch(() => {}); }, 6000);
  _geckoTimer = setInterval(() => { _pollGecko().catch(() => {}); }, cfg.geckoInterval);
  if (_geckoTimer.unref) _geckoTimer.unref();
  // Helius DAS fresh-mint scan — newly-created SPL tokens (needs HELIUS_RPC_URL / HELIUS_API_KEY)
  if (cfg.helius && _heliusRpc()) {
    setTimeout(() => { _pollHelius().catch(() => {}); }, 9000);
    _heliusTimer = setInterval(() => { _pollHelius().catch(() => {}); }, cfg.geckoInterval);
    if (_heliusTimer.unref) _heliusTimer.unref();
  }
}

// Pipeline cycle: run 4 stages, post enriched candidates
async function _pipelineCycle(pipeline) {
  try {
    const enriched = await pipeline._cycle();
    if (!enriched || !enriched.length) return;
    const cfg = _cfg();
    let regime = null; try { regime = await require('./providers').marketRegime(); } catch (e) {}
    const _pipeMaxPer = _isDeadHour() ? 1 : (_isPeakHour() ? Math.min(cfg.maxPer + 3, 10) : _isWeekend() ? Math.min(cfg.maxPer + 3, 10) : cfg.maxPer);
    let posted = 0;
    for (const c of enriched) {
      if (posted >= _pipeMaxPer) break;
      if (core.wasAlerted(c.mint)) continue;
      if (_badMint(c.mint)) continue;   // persisted rug/scam reject cache
      // build signal card
      const socialLabel = c.sourceNames ? '📡 ' + c.sourceNames.join('+') : '';
      let card = _signalCard(c.chain, { baseToken: { symbol: c.symbol, name: c.name, address: c.mint }, priceUsd: c.metrics.price, fdv: c.metrics.fdv, marketCap: c.metrics.fdv, liquidity: { usd: c.metrics.liq }, volume: { h24: c.metrics.vol24h }, priceChange: { h24: c.metrics.change24h }, url: c.metrics.url }, socialLabel);
      if (c.conviction && c.conviction.score) { try { card += '\n' + require('./lib/conviction').convictionLine(c.conviction); } catch (e) {} }
      // risk/quality flag chips — show subscribers WHY this scored where it did
      const m = c.metrics || {}, flags = [];
      if (m.lpPct >= 99) flags.push('🔒 LP');
      if (m.goplus && m.goplus.trusted) flags.push('✅ trusted');
      if (m.goplus && m.goplus.mintable) flags.push('⚠️ mintable');
      if (m.goplus && m.goplus.freezable) flags.push('⚠️ freezable');
      if (m.bundlers) flags.push('📦 bundlers');
      if ((m.insiders || 0) > 0) flags.push('🔫 ' + m.insiders + ' insider');
      if (flags.length) card += '\n' + flags.join('  ');
      if (c.confidence > 0) card += `\n🎯 Confidence: <b>+${c.confidence}</b>`;
      if (regime && regime.label) card += `\n🌐 Market: ${regime.label} (${regime.mcapChg >= 0 ? '+' : ''}${regime.mcapChg.toFixed(1)}%)`;
      const _pipeBrain = await _brainInsight({ top10Pct: m.top10Pct, liqPct: m.fdv > 0 ? (m.liq / m.fdv * 100) : 0, boosted: false, volAccel: false, fdv: m.fdv, source: 'pipeline' });
      if (_pipeBrain) card += _pipeBrain;
      const ok = (await core.broadcast(card, { buttons: core.buildButtons(c.mint, c.chain, c.metrics.url) })) > 0;
      if (ok) {
        core.markAlerted(c.mint);
        pipeline.addCooldown(c.mint);
        posted++;
        try {
          const tokenDb = require('./token-db');
          tokenDb.recordOutcome({
            mint: c.mint, chain: c.chain, name: c.name, symbol: c.symbol,
            source: 'pipeline', entryFdv: c.metrics.fdv, entryPrice: c.metrics.price,
            sourceCount: c.sourceCount, sources: c.sourceNames,
            socialScore: c.confidence, hasWebsite: false, hasTwitter: false,
            locked: c.metrics.lpPct >= 99, top10Pct: c.metrics.top10Pct || 0,
            insiders: c.metrics.insiders || 0, bundlers: c.metrics.bundlers || false, snipers: (c.metrics.insiders || 0) > 0,
            rugScore: c.metrics.rugScore || 0, lpPct: c.metrics.lpPct || 0,
            holders: c.metrics.holders || 0, vol24h: c.metrics.vol24h, liquidity: c.metrics.liq,
          });
          pnl.recordCall({ source: 'pipeline', chain: c.chain, mint: c.mint, name: c.name, symbol: c.symbol, entryFdv: c.metrics.fdv, entryPrice: c.metrics.price, holders: c.metrics.holders || 0 });
        } catch (e) {}
      }
    }
  } catch (e) { console.warn('[pipeline] cycle error:', e.message); }
}

module.exports = {
  startTelegramSignals,
  _pollOnce, _pollBonded, _pollGecko, _pollHelius, _pollBoosts,
  _signalCard, _detailBlock, _chgStr, _fmtUsd, _fmtPrice,
  _socialScore, _passesSocial, _brainInsight, _brainAngle,
  // Analytics exports for /api/signals/analytics endpoint
  _analyzeDeadCoins,
  _loadCallHistory,
  _sourceScore,
  // Validation exports for /api/signals/validate endpoint
  _validateCall,
  // Config exports for /api/signals/audit endpoint
  HARD_FDV_CAP_TRENDING,
  HARD_FDV_CAP_MAX,
  RUG_MIN_SCORE,
  AGE_GATE_SECONDS,
  MULTIPLIER_CAP_DISCOVERY,
  LP_LOCK_PERCENT_MINIMUM,
  BUNDLE_MAX_PERCENT
};
