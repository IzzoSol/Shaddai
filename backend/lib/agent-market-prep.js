// agent-market-prep.js — paper market prep for agent trading (2026-11-30).
// Feeds the Markets/ProSignals surfaces with transparent, supplied-history
// screening. PAPER only: no orders, no forecasts, no invented returns.
// Real execution stays blocked without PayBox approval + a Sparks cost quote
// shown before charge. Israel's PnL/win rate is never read or published here.
'use strict';

const SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|credential|private[_-]?key|session|cookie)/i;

function hasSecretField(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  for (const k of Object.keys(value)) {
    if (SECRET_KEY.test(k)) return true;
    if (hasSecretField(value[k], seen)) return true;
  }
  return false;
}

function seriesStats(history) {
  const vals = (Array.isArray(history) ? history : []).map(Number).filter(Number.isFinite);
  if (vals.length < 2) return null;
  const first = vals[0], last = vals[vals.length - 1];
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vals.length);
  return {
    count: vals.length, first, last,
    changePct: first ? Math.round(((last - first) / first) * 10000) / 100 : 0,
    volatility: mean ? Math.round((sd / mean) * 10000) / 100 : 0
  };
}

function agentMarketPrep(input = {}) {
  if (hasSecretField(input)) return { ok: false, label: 'PAPER', error: 'secret_field_refused', candidates: [] };
  const items = Array.isArray(input.items) ? input.items : [];
  const candidates = [], rejected = [];
  for (const item of items) {
    const stats = seriesStats(item && item.history);
    if (!stats) { rejected.push({ id: item && item.id, name: item && item.name, why: 'needs at least 2 supplied history points' }); continue; }
    const volume = Number.isFinite(item.volume) ? item.volume : 0;
    const score = Math.max(0, Math.min(100, 50 + stats.changePct * 2 - stats.volatility * 3 + Math.min(10, volume / 1000)));
    candidates.push({
      id: item.id || null, name: item.name || null, score: Math.round(score * 10) / 10, stats,
      reasons: [`supplied-history change ${stats.changePct}%`, `volatility ${stats.volatility}%`],
      label: 'PAPER SCREEN — supplied history only, not a forecast'
    });
  }
  candidates.sort((a, b) => b.score - a.score);
  const spend = Number.isFinite(input.spendSparks) ? input.spendSparks : 0;
  const approved = !!(input.approval && input.approval.approved === true && Number.isFinite(input.approval.costSparks) && input.approval.costSparks >= spend);
  const execution = {
    mode: 'paper', ordersPlaced: 0,
    costShownBeforeCharge: spend > 0 ? (approved ? input.approval.costSparks : null) : 0,
    blocked: spend > 0 && !approved,
    blockers: spend > 0 && !approved ? ['paybox_approval_required'] : [],
    note: 'Prep only. Real execution needs PayBox approval + a Sparks cost quote shown before charge; order placement stays with the host trading seam.'
  };
  return { ok: true, label: 'PAPER', candidates, rejected, execution };
}

module.exports = { agentMarketPrep, seriesStats, hasSecretField };
