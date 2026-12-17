'use strict';
/**
 * Provider health chips (API tab, 2026-11-27).
 *
 * The API tab showed binary ok/fail dots while providers.status()
 * reported avgMs: 0 for providers that had never been measured -
 * an unmeasured provider read identically to a measured 0 ms one,
 * with no rate caps and no last-check date. These chips are the
 * honest surface:
 *   - latencyMs is null until a provider has a recorded success
 *     (lastOk); never a fabricated 0;
 *   - tpmCap is null unless the registry row carries a real
 *     tokens-per-minute cap; rpmCap mirrors maxPerMin when known;
 *   - lastCheck is the newest of lastOk/lastFail as an ISO date,
 *     or null when the provider has never been checked;
 *   - state is 'unknown' until first check, then ok / degraded /
 *     down (circuit open) / disabled - unknown is never dressed
 *     up as healthy.
 * Pure and dependency-free; input rows are providers.status()
 * shaped. SIM/local: no provider is contacted to build a chip.
 *
 * Latency aggregation (SIM, 2026-11-27): aggregateLatency() works
 * only from measured samples shaped { ms, at, ok }. Percentiles
 * use nearest-rank over fresh successful samples, so a reported
 * p50/p95 is always an actually measured value. Fewer than 3
 * successful samples in the window means p50/p95 stay null -
 * never interpolated or invented. Failed samples never enter the
 * percentiles; they are counted in the error rate. Samples older
 * than the window are excluded from count/percentiles/error rate
 * and reported as staleCount; lastCheck remains the newest valid
 * sample timestamp (a factual check time, even if it is stale).
 *
 * State from aggregate (SIM, 2026-11-27): with at least 5 fresh
 * samples, errorRate >= 0.5 reads DOWN, >= 0.2 reads DEGRADED,
 * otherwise OK. Fewer than 5 fresh samples is insufficient
 * evidence: the aggregate state stays UNKNOWN and a chip keeps
 * its row-based state unchanged - a state is never invented
 * from too little data. DISABLED rows stay DISABLED regardless
 * of any aggregate. These thresholds are SIM-only fixtures for
 * local verification, not live provider measurements.
 * No hysteresis (documented choice): this layer is pure and
 * stateless, so a single qualifying aggregate sets the state
 * immediately in either direction; requiring 2 consecutive
 * qualifying aggregates to improve would need persisted
 * consecutive-aggregate history, which the SIM layer does not
 * keep. Live wiring must revisit hysteresis before these
 * thresholds drive a real surface.
 */

function isoOrNull(v) {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const DEFAULT_LATENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MIN_PERCENTILE_SAMPLES = 3;
const MIN_STATE_SAMPLES = 5;
const DEGRADED_ERROR_RATE = 0.2;
const DOWN_ERROR_RATE = 0.5;

/**
 * Map an aggregate to a chip state (SIM thresholds, no
 * hysteresis - see header). Fewer than MIN_STATE_SAMPLES fresh
 * samples, or a missing error rate, is insufficient evidence
 * and reads 'unknown'; callers keep their prior state then.
 */
function stateFromAggregate(aggregate) {
  const a = aggregate && typeof aggregate === 'object' ? aggregate : null;
  const count = a && typeof a.count === 'number' && Number.isFinite(a.count) ? a.count : 0;
  const errorRate = a && typeof a.errorRate === 'number' && Number.isFinite(a.errorRate) ? a.errorRate : null;
  if (count < MIN_STATE_SAMPLES || errorRate === null) return 'unknown';
  if (errorRate >= DOWN_ERROR_RATE) return 'down';
  if (errorRate >= DEGRADED_ERROR_RATE) return 'degraded';
  return 'ok';
}

function timeMsOrNull(v) {
  if (v instanceof Date) {
    const t = v.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

function nearestRank(sortedAsc, percentile) {
  const rank = Math.ceil((percentile / 100) * sortedAsc.length);
  return sortedAsc[Math.max(0, rank - 1)];
}

/**
 * Aggregate measured latency samples. SIM/local and pure: the
 * caller supplies samples; nothing is fetched or timed here.
 *
 * samples: array of { ms, at, ok } measured records. A successful
 * sample must carry a finite, non-negative numeric ms; a failed
 * sample's ms (if any) is ignored. options.now pins the window
 * end (Date, epoch ms, or ISO string; default: current time) and
 * options.windowMs sets the freshness window (default 24h). A
 * sample exactly on the window boundary counts as fresh; a
 * future-dated sample is invalid, never a check that happened.
 */
function aggregateLatency(samples, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowMs = timeMsOrNull(opts.now) ?? Date.now();
  const windowMs = typeof opts.windowMs === 'number' && Number.isFinite(opts.windowMs) && opts.windowMs >= 0
    ? opts.windowMs
    : DEFAULT_LATENCY_WINDOW_MS;
  const cutoffMs = nowMs - windowMs;

  const list = Array.isArray(samples) ? samples : [];
  const latencies = [];
  let count = 0;
  let failureCount = 0;
  let staleCount = 0;
  let invalidCount = 0;
  let lastCheckMs = null;

  for (const sample of list) {
    const s = sample && typeof sample === 'object' ? sample : null;
    const atMs = s ? timeMsOrNull(s.at) : null;
    const ok = s ? s.ok : undefined;
    const msValid = s && typeof s.ms === 'number' && Number.isFinite(s.ms) && s.ms >= 0;
    if (!s || atMs === null || atMs > nowMs || (ok !== true && ok !== false) || (ok === true && !msValid)) {
      invalidCount += 1;
      continue;
    }
    if (lastCheckMs === null || atMs > lastCheckMs) lastCheckMs = atMs;
    if (atMs < cutoffMs) {
      staleCount += 1;
      continue;
    }
    count += 1;
    if (ok) latencies.push(s.ms);
    else failureCount += 1;
  }

  latencies.sort((a, b) => a - b);
  const latencyCount = latencies.length;
  const enough = latencyCount >= MIN_PERCENTILE_SAMPLES;
  const lastCheck = lastCheckMs === null ? null : new Date(lastCheckMs).toISOString();
  const errorRate = count === 0 ? null : failureCount / count;
  const state = stateFromAggregate({ count, errorRate });

  return {
    state,
    stateLabel: state === 'unknown' ? 'UNKNOWN' : state.toUpperCase(),
    insufficientSamples: count < MIN_STATE_SAMPLES,
    count,
    latencyCount,
    failureCount,
    errorRate,
    staleCount,
    invalidCount,
    receivedCount: list.length,
    p50Ms: enough ? nearestRank(latencies, 50) : null,
    p95Ms: enough ? nearestRank(latencies, 95) : null,
    lastCheck,
    lastCheckLabel: lastCheck ? lastCheck.slice(0, 10) : 'Not checked yet',
    windowMs,
  };
}

function buildChip(row, options) {
  const r = row && typeof row === 'object' ? row : {};
  const lastOk = isoOrNull(r.lastOk);
  const lastFail = isoOrNull(r.lastFail);
  const lastCheck = lastOk && lastFail
    ? (lastOk >= lastFail ? lastOk : lastFail)
    : (lastOk || lastFail);

  // Latency exists only once a success has actually been timed.
  const latencyMs = lastOk ? finiteOrNull(r.avgMs) : null;

  const tpmCap = finiteOrNull(r.tpmCap);
  const rpmCap = finiteOrNull(r.maxPerMin);

  const latencyAggregate = aggregateLatency(r.samples, options);

  let rowState;
  if (r.enabled === false) rowState = 'disabled';
  else if (!lastCheck) rowState = 'unknown';
  else if (r.circuitOpen) rowState = 'down';
  else if (lastFail && (!lastOk || lastFail > lastOk)) rowState = 'degraded';
  else rowState = 'ok';

  // State from aggregate (SIM thresholds): a sufficient fresh
  // aggregate (>= 5 samples) sets the state; insufficient
  // evidence leaves the row-based state unchanged. DISABLED
  // always wins. Rows without samples keep the row rules.
  let state;
  if (rowState === 'disabled') state = 'disabled';
  else if (!latencyAggregate.insufficientSamples) state = latencyAggregate.state;
  else state = rowState;

  return {
    name: String(r.name || 'unknown'),
    role: r.role ? String(r.role) : null,
    state,
    latencyMs,
    latencyLabel: latencyMs === null ? '—' : latencyMs + ' ms',
    tpmCap,
    tpmLabel: tpmCap === null ? 'TPM —' : 'TPM ' + tpmCap,
    rpmCap,
    rpmLabel: rpmCap === null ? 'RPM —' : 'RPM ' + rpmCap,
    lastCheck,
    lastCheckLabel: lastCheck ? lastCheck.slice(0, 10) : 'Not checked yet',
    stateLabel: state === 'unknown' ? 'UNKNOWN' : state.toUpperCase(),
    // Sample-based aggregation reads only measured samples on
    // the row (r.samples). It sets the chip state only when it
    // carries sufficient fresh evidence (see above); latency
    // rules are unchanged. No samples = empty aggregate with
    // null percentiles.
    latencyAggregate,
  };
}

function buildHealthChips(rows, options) {
  return (Array.isArray(rows) ? rows : []).map((row) => buildChip(row, options));
}

module.exports = { buildChip, buildHealthChips, aggregateLatency, stateFromAggregate };
