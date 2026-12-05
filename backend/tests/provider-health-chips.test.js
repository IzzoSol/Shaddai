'use strict';
/**
 * Provider health chips pins (API tab, 2026-11-27).
 * Chips are built from stubbed providers.status() rows only -
 * no network, no keys, no provider contacted. Latency stays
 * null until measured, TPM caps stay null unless the row
 * carries a real one, last-check dates come from the row, and
 * a never-checked provider reads UNKNOWN, never healthy.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildChip, buildHealthChips, aggregateLatency, stateFromAggregate } = require('../lib/provider-health-chips');

const fresh = { name: 'dexscreener', role: 'discovery', enabled: true, ok: 0, fail: 0, calls: 0, circuitOpen: false, avgMs: 0, lastOk: null, lastFail: null, maxPerMin: 20 };

test('never-checked provider: latency null, UNKNOWN, no check date', () => {
  const c = buildChip(fresh);
  assert.equal(c.state, 'unknown');
  assert.equal(c.stateLabel, 'UNKNOWN');
  assert.equal(c.latencyMs, null);
  assert.equal(c.latencyLabel, '—');
  assert.equal(c.lastCheck, null);
  assert.equal(c.lastCheckLabel, 'Not checked yet');
});

test('measured provider: real latency and last-check date', () => {
  const c = buildChip({ ...fresh, ok: 4, calls: 4, avgMs: 132, lastOk: '2026-11-27T01:02:03.000Z' });
  assert.equal(c.state, 'ok');
  assert.equal(c.latencyMs, 132);
  assert.equal(c.latencyLabel, '132 ms');
  assert.equal(c.lastCheck, '2026-11-27T01:02:03.000Z');
  assert.equal(c.lastCheckLabel, '2026-11-27');
});

test('fail-only provider: degraded, latency still null (never timed a success)', () => {
  const c = buildChip({ ...fresh, fail: 1, calls: 1, lastFail: '2026-11-27T02:00:00.000Z' });
  assert.equal(c.state, 'degraded');
  assert.equal(c.latencyMs, null);
  assert.equal(c.lastCheckLabel, '2026-11-27');
});

test('open circuit reads down; disabled reads disabled', () => {
  assert.equal(buildChip({ ...fresh, circuitOpen: true, lastFail: '2026-11-27T02:00:00.000Z' }).state, 'down');
  assert.equal(buildChip({ ...fresh, enabled: false }).state, 'disabled');
});

test('TPM cap: null unless the row carries a real one; RPM mirrors maxPerMin', () => {
  const noTpm = buildChip(fresh);
  assert.equal(noTpm.tpmCap, null);
  assert.equal(noTpm.tpmLabel, 'TPM —');
  assert.equal(noTpm.rpmCap, 20);
  assert.equal(noTpm.rpmLabel, 'RPM 20');
  const withTpm = buildChip({ ...fresh, tpmCap: 30000 });
  assert.equal(withTpm.tpmCap, 30000);
  assert.equal(withTpm.tpmLabel, 'TPM 30000');
  assert.equal(buildChip({ ...fresh, tpmCap: null, maxPerMin: undefined }).rpmCap, null);
});

test('last check is the newest of ok/fail; bad dates never fabricate one', () => {
  const c = buildChip({ ...fresh, avgMs: 90, lastOk: '2026-11-26T10:00:00.000Z', lastFail: '2026-11-27T09:00:00.000Z' });
  assert.equal(c.lastCheck, '2026-11-27T09:00:00.000Z');
  assert.equal(c.state, 'degraded');
  assert.equal(c.latencyMs, 90);
  assert.equal(buildChip({ ...fresh, lastOk: 'not-a-date' }).state, 'unknown');
});

test('buildHealthChips maps rows and tolerates junk input', () => {
  assert.equal(buildHealthChips([fresh, null]).length, 2);
  assert.equal(buildHealthChips(null).length, 0);
  assert.equal(buildChip(null).state, 'unknown');
});

// Measured-state refill (SIM, 2026-11-27): stubbed recorded rows only -
// no provider contacted, no network, no keys. A recorded success must
// populate the chip; a recorded failure follows the existing
// degraded/down rules; never-measured stays UNKNOWN/null.

test('measured-state SIM: recorded success (lastOk + avgMs) yields ok, populated latency label, lastCheck = lastOk', () => {
  const c = buildChip({ ...fresh, ok: 9, fail: 1, calls: 10, avgMs: 247, lastOk: '2026-11-27T02:10:00.000Z', lastFail: '2026-11-27T01:00:00.000Z' });
  assert.equal(c.state, 'ok');
  assert.equal(c.stateLabel, 'OK');
  assert.equal(c.latencyMs, 247);
  assert.equal(c.latencyLabel, '247 ms');
  assert.notEqual(c.latencyLabel, '—');
  assert.equal(c.lastCheck, '2026-11-27T02:10:00.000Z');
  assert.equal(c.lastCheckLabel, '2026-11-27');
});

test('measured-state SIM: recorded failure after a success yields degraded and lastCheck = lastFail', () => {
  const c = buildChip({ ...fresh, ok: 3, fail: 1, calls: 4, avgMs: 180, lastOk: '2026-11-27T01:00:00.000Z', lastFail: '2026-11-27T02:15:00.000Z', circuitOpen: false });
  assert.equal(c.state, 'degraded');
  assert.equal(c.stateLabel, 'DEGRADED');
  assert.equal(c.latencyMs, 180);
  assert.equal(c.latencyLabel, '180 ms');
  assert.equal(c.lastCheck, '2026-11-27T02:15:00.000Z');
  assert.equal(c.lastCheckLabel, '2026-11-27');
});

test('measured-state SIM: recorded failure with an open circuit yields down', () => {
  const c = buildChip({ ...fresh, ok: 3, fail: 5, calls: 8, avgMs: 180, lastOk: '2026-11-27T01:00:00.000Z', lastFail: '2026-11-27T02:15:00.000Z', circuitOpen: true });
  assert.equal(c.state, 'down');
  assert.equal(c.stateLabel, 'DOWN');
  assert.equal(c.lastCheck, '2026-11-27T02:15:00.000Z');
});

test('measured-state SIM: never-measured row stays unknown with null latency/check even with avgMs 0', () => {
  const c = buildHealthChips([fresh])[0];
  assert.equal(c.state, 'unknown');
  assert.equal(c.stateLabel, 'UNKNOWN');
  assert.equal(c.latencyMs, null);
  assert.equal(c.latencyLabel, '—');
  assert.equal(c.lastCheck, null);
  assert.equal(c.lastCheckLabel, 'Not checked yet');
});

// Latency aggregation refill (SIM, 2026-11-27): measured sample
// fixtures only - no provider contacted, no network, no keys.
// Percentiles are nearest-rank over fresh successful samples, so
// a reported p50/p95 is always a measured value, never invented.

const aggNow = '2026-11-27T03:00:00.000Z';
const aggOpts = { now: aggNow, windowMs: 60 * 60 * 1000 };

test('latency aggregation SIM: empty samples yield nulls and UNKNOWN', () => {
  const a = aggregateLatency([], aggOpts);
  assert.equal(a.state, 'unknown');
  assert.equal(a.stateLabel, 'UNKNOWN');
  assert.equal(a.count, 0);
  assert.equal(a.latencyCount, 0);
  assert.equal(a.failureCount, 0);
  assert.equal(a.errorRate, null);
  assert.equal(a.p50Ms, null);
  assert.equal(a.p95Ms, null);
  assert.equal(a.lastCheck, null);
  assert.equal(a.lastCheckLabel, 'Not checked yet');
  const chip = buildChip({ ...fresh, samples: [] }, aggOpts);
  assert.equal(chip.state, 'unknown');
  assert.equal(chip.latencyAggregate.p50Ms, null);
  assert.equal(chip.latencyAggregate.p95Ms, null);
});

test('latency aggregation SIM: two successful samples are too few for percentiles', () => {
  const a = aggregateLatency([
    { ms: 120, at: '2026-11-27T02:10:00.000Z', ok: true },
    { ms: 240, at: '2026-11-27T02:20:00.000Z', ok: true },
  ], aggOpts);
  assert.equal(a.count, 2);
  assert.equal(a.latencyCount, 2);
  assert.equal(a.errorRate, 0);
  assert.equal(a.p50Ms, null);
  assert.equal(a.p95Ms, null);
  assert.equal(a.lastCheck, '2026-11-27T02:20:00.000Z');
  assert.equal(a.lastCheckLabel, '2026-11-27');
});

test('latency aggregation SIM: three or more successes give nearest-rank p50/p95', () => {
  const samples = [
    { ms: 400, at: '2026-11-27T02:40:00.000Z', ok: true },
    { ms: 100, at: '2026-11-27T02:10:00.000Z', ok: true },
    { ms: 300, at: '2026-11-27T02:30:00.000Z', ok: true },
    { ms: 200, at: '2026-11-27T02:20:00.000Z', ok: true },
  ];
  const a = aggregateLatency(samples, aggOpts);
  assert.equal(a.count, 4);
  assert.equal(a.latencyCount, 4);
  assert.equal(a.p50Ms, 200);
  assert.equal(a.p95Ms, 400);
  assert.equal(a.lastCheck, '2026-11-27T02:40:00.000Z');
  const chip = buildChip({ ...fresh, samples }, aggOpts);
  assert.equal(chip.latencyAggregate.p50Ms, 200);
  assert.equal(chip.latencyAggregate.p95Ms, 400);
});

test('latency aggregation SIM: failures count toward error rate, never toward percentiles', () => {
  const a = aggregateLatency([
    { ms: 100, at: '2026-11-27T02:10:00.000Z', ok: true },
    { ms: 200, at: '2026-11-27T02:20:00.000Z', ok: true },
    { ms: 300, at: '2026-11-27T02:30:00.000Z', ok: true },
    { ms: 9999, at: '2026-11-27T02:40:00.000Z', ok: false },
    { ms: null, at: '2026-11-27T02:50:00.000Z', ok: false },
  ], aggOpts);
  assert.equal(a.count, 5);
  assert.equal(a.latencyCount, 3);
  assert.equal(a.failureCount, 2);
  assert.equal(a.errorRate, 0.4);
  assert.equal(a.p50Ms, 200);
  assert.equal(a.p95Ms, 300);
  assert.equal(a.state, 'degraded');
  assert.equal(a.lastCheck, '2026-11-27T02:50:00.000Z');
});

test('latency aggregation SIM: stale samples are excluded and counted; boundary sample is fresh', () => {
  const a = aggregateLatency([
    { ms: 100, at: '2026-11-27T02:10:00.000Z', ok: true },
    { ms: 200, at: '2026-11-27T02:20:00.000Z', ok: true },
    { ms: 300, at: '2026-11-27T02:00:00.000Z', ok: true },
    { ms: 9999, at: '2026-11-27T01:59:59.000Z', ok: true },
    { ms: null, at: '2026-11-27T01:00:00.000Z', ok: false },
  ], aggOpts);
  assert.equal(a.count, 3);
  assert.equal(a.latencyCount, 3);
  assert.equal(a.failureCount, 0);
  assert.equal(a.errorRate, 0);
  assert.equal(a.staleCount, 2);
  assert.equal(a.p50Ms, 200);
  assert.equal(a.p95Ms, 300);
  assert.equal(a.lastCheck, '2026-11-27T02:20:00.000Z');
});

test('latency aggregation SIM: invalid samples are counted, never converted into measurements', () => {
  const a = aggregateLatency([
    { ms: 100, at: '2026-11-27T02:10:00.000Z', ok: true },
    { ms: 200, at: '2026-11-27T02:20:00.000Z', ok: true },
    { ms: 300, at: '2026-11-27T02:30:00.000Z', ok: true },
    { ms: 50, at: 'not-a-date', ok: true },
    { ms: 60, at: '2026-11-27T04:00:00.000Z', ok: true },
    { ms: null, at: '2026-11-27T02:40:00.000Z', ok: true },
    null,
  ], aggOpts);
  assert.equal(a.receivedCount, 7);
  assert.equal(a.count, 3);
  assert.equal(a.invalidCount, 4);
  assert.equal(a.p50Ms, 200);
  assert.equal(a.p95Ms, 300);
  assert.equal(a.lastCheck, '2026-11-27T02:30:00.000Z');
});

// State-from-aggregate SIM refill (2026-11-27): SIM thresholds
// only - stubbed sample fixtures, no provider contacted, no
// network, no keys. With >= 5 fresh samples: errorRate >= 0.5
// DOWN, >= 0.2 DEGRADED, else OK. Fewer than 5 fresh samples is
// insufficient evidence: aggregate UNKNOWN, chip state
// unchanged. DISABLED always wins. No hysteresis (documented
// in the lib header): the mapping is pure/stateless, so one
// qualifying aggregate sets the state immediately.

function aggSamples(okCount, failCount) {
  const out = [];
  let minute = 10;
  for (let i = 0; i < okCount; i += 1) {
    out.push({ ms: 100 + i * 10, at: '2026-11-27T02:' + String(minute).padStart(2, '0') + ':00.000Z', ok: true });
    minute += 1;
  }
  for (let i = 0; i < failCount; i += 1) {
    out.push({ ms: null, at: '2026-11-27T02:' + String(minute).padStart(2, '0') + ':00.000Z', ok: false });
    minute += 1;
  }
  return out;
}

test('state-from-aggregate SIM: 5 fresh successes read OK on aggregate and chip', () => {
  const samples = aggSamples(5, 0);
  const a = aggregateLatency(samples, aggOpts);
  assert.equal(a.count, 5);
  assert.equal(a.errorRate, 0);
  assert.equal(a.insufficientSamples, false);
  assert.equal(a.state, 'ok');
  assert.equal(a.stateLabel, 'OK');
  const chip = buildChip({ ...fresh, samples }, aggOpts);
  assert.equal(chip.state, 'ok');
  assert.equal(chip.stateLabel, 'OK');
});

test('state-from-aggregate SIM: boundary rates 0.2 DEGRADED, 0.5 DOWN, just below each threshold', () => {
  assert.equal(aggregateLatency(aggSamples(4, 1), aggOpts).errorRate, 0.2);
  assert.equal(aggregateLatency(aggSamples(4, 1), aggOpts).state, 'degraded');
  assert.equal(aggregateLatency(aggSamples(3, 3), aggOpts).errorRate, 0.5);
  assert.equal(aggregateLatency(aggSamples(3, 3), aggOpts).state, 'down');
  assert.equal(aggregateLatency(aggSamples(3, 2), aggOpts).state, 'degraded');
  assert.equal(aggregateLatency(aggSamples(5, 1), aggOpts).state, 'ok');
  assert.equal(buildChip({ ...fresh, samples: aggSamples(4, 1) }, aggOpts).state, 'degraded');
  assert.equal(buildChip({ ...fresh, samples: aggSamples(3, 3) }, aggOpts).state, 'down');
  assert.equal(buildChip({ ...fresh, samples: aggSamples(3, 3) }, aggOpts).stateLabel, 'DOWN');
});

test('state-from-aggregate SIM: fewer than 5 fresh samples is insufficient - aggregate UNKNOWN, chip unchanged', () => {
  const a = aggregateLatency(aggSamples(0, 4), aggOpts);
  assert.equal(a.count, 4);
  assert.equal(a.errorRate, 1);
  assert.equal(a.insufficientSamples, true);
  assert.equal(a.state, 'unknown');
  assert.equal(a.stateLabel, 'UNKNOWN');
  const measuredRow = { ...fresh, ok: 4, calls: 4, avgMs: 132, lastOk: '2026-11-27T01:02:03.000Z', samples: aggSamples(0, 4) };
  assert.equal(buildChip(measuredRow, aggOpts).state, 'ok');
  assert.equal(buildChip({ ...fresh, samples: aggSamples(4, 0) }, aggOpts).state, 'unknown');
  assert.equal(stateFromAggregate({ count: 4, errorRate: 1 }), 'unknown');
  assert.equal(stateFromAggregate(null), 'unknown');
});

test('state-from-aggregate SIM: failures-only aggregate (5 failures) reads DOWN with null percentiles', () => {
  const samples = aggSamples(0, 5);
  const a = aggregateLatency(samples, aggOpts);
  assert.equal(a.count, 5);
  assert.equal(a.latencyCount, 0);
  assert.equal(a.failureCount, 5);
  assert.equal(a.errorRate, 1);
  assert.equal(a.state, 'down');
  assert.equal(a.p50Ms, null);
  assert.equal(a.p95Ms, null);
  const chip = buildChip({ ...fresh, samples }, aggOpts);
  assert.equal(chip.state, 'down');
  assert.equal(chip.stateLabel, 'DOWN');
  assert.equal(chip.latencyMs, null);
});

test('state-from-aggregate SIM: DISABLED wins over a DOWN aggregate', () => {
  const chip = buildChip({ ...fresh, enabled: false, samples: aggSamples(0, 5) }, aggOpts);
  assert.equal(chip.latencyAggregate.state, 'down');
  assert.equal(chip.state, 'disabled');
  assert.equal(chip.stateLabel, 'DISABLED');
  assert.equal(buildChip({ ...fresh, enabled: false, samples: aggSamples(5, 0) }, aggOpts).state, 'disabled');
});

test('state-from-aggregate SIM: no hysteresis - mapping is stateless, one qualifying aggregate improves immediately', () => {
  assert.equal(stateFromAggregate({ count: 5, errorRate: 1 }), 'down');
  assert.equal(stateFromAggregate({ count: 5, errorRate: 0 }), 'ok');
  assert.equal(stateFromAggregate({ count: 5, errorRate: 0.2 }), 'degraded');
  assert.equal(stateFromAggregate({ count: 5, errorRate: 0.5 }), 'down');
  assert.equal(stateFromAggregate({ count: 5, errorRate: null }), 'unknown');
});

test('state-from-aggregate SIM: sufficient aggregate overrides row state; rows without samples keep row rules', () => {
  const degradedRow = { ...fresh, ok: 3, fail: 1, calls: 4, avgMs: 180, lastOk: '2026-11-27T01:00:00.000Z', lastFail: '2026-11-27T02:15:00.000Z', samples: aggSamples(5, 0) };
  assert.equal(buildChip(degradedRow, aggOpts).state, 'ok');
  assert.equal(buildChip({ ...degradedRow, samples: undefined }, aggOpts).state, 'degraded');
  assert.equal(buildChip(fresh, aggOpts).state, 'unknown');
});
