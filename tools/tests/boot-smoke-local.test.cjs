'use strict';
/* boot-smoke-local.test.cjs — pure-part tests for tools/boot-smoke-local.cjs (2026-11-30 finish loop).
 * Covers argument/config handling, Chrome-path resolution, script-inventory parsing,
 * inventory comparison against the dist-readiness counts, console-error filtering, the
 * exit-code mapping, and the boot-probe diagnostics (load-step summary from __LD /
 * __loadTimings / __loadProgress shapes, HTTP >= 400 recording, bounded sample race
 * with last-good preservation, timeout report). No browser is launched and no repo
 * file is written.
 * Receipts: ~/workspace/realm-finish-loop-2026-11-30/boot-smoke-readiness/RECEIPT.md
 * and ~/workspace/realm-finish-loop-2026-11-30/boot-probe-upgrade/RECEIPT.md
 */
const assert = require('assert');
const path = require('path');
const runner = require(path.join(__dirname, '..', 'boot-smoke-local.cjs'));
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const throws = (fn, m) => { let t = false; try { fn(); } catch { t = true; } ok(t, m); };

/* parseArgs defaults */
const d = runner.parseArgs([], {});
ok(d.query === '', 'default query is empty (bundle mode)');
ok(d.playableTimeoutMs === 180000, 'default playable timeout 180s');
ok(d.gotoTimeoutMs === 120000, 'default goto timeout 120s');
ok(d.minFreeMb === 900, 'default memory floor 900 MB');
ok(d.port === 0, 'default port 0 (ephemeral)');
ok(d.expect.total === 205 && d.expect.template === 170 && d.expect.outside === 35, 'default inventory expectations match dist-readiness receipt (205/170/35)');

/* parseArgs overrides */
const o = runner.parseArgs(['--query', '?bundle=0', '--playable-timeout-ms', '60000', '--min-free-mb', '512', '--port', '3013', '--expect-total', '210'], {});
ok(o.query === '?bundle=0', 'query override kept');
ok(o.playableTimeoutMs === 60000 && o.minFreeMb === 512 && o.port === 3013, 'numeric overrides parsed');
ok(o.expect.total === 210 && o.expect.template === 170, 'expect override is per-field');
ok(runner.parseArgs(['--query', 'bundle=0'], {}).query === '?bundle=0', 'query without ? gets one prepended');
ok(runner.parseArgs([], { CHROME_PATH: '/opt/chrome' }).chrome === '/opt/chrome', 'CHROME_PATH env fills chrome');
ok(runner.parseArgs(['--chrome', '/a'], { CHROME_PATH: '/b' }).chrome === '/a', '--chrome flag beats CHROME_PATH env');
throws(() => runner.parseArgs(['--nope'], {}), 'unknown argument throws');
throws(() => runner.parseArgs(['--port'], {}), 'missing value throws');
throws(() => runner.parseArgs(['--port', 'abc'], {}), 'non-numeric port throws');
throws(() => runner.parseArgs(['--min-free-mb', '-5'], {}), 'negative memory floor throws');

/* resolveChromePath precedence */
const existsIn = (set) => (p) => set.includes(p);
ok(runner.resolveChromePath({ chrome: '/flag/chrome' }, existsIn(['/flag/chrome'])).path === '/flag/chrome', 'explicit chrome path wins when it exists');
ok(runner.resolveChromePath({ chrome: '/missing' }, existsIn([runner.DEFAULT_SHELL])).path === runner.DEFAULT_SHELL, 'falls back to local headless shell when explicit path is missing');
ok(runner.resolveChromePath({ chrome: null }, existsIn([runner.DEFAULT_SHELL])).source === 'local headless shell default', 'default shell source is labelled');
ok(runner.resolveChromePath({ chrome: null }, existsIn([])) === null, 'no chrome anywhere resolves to null (runner reports crash, never guesses)');
ok(!runner.DEFAULT_SHELL.startsWith('C:'), 'default shell path is not a Windows path');

/* parseInventory */
const fixture = [
  '<script src="/pre.js?v=1"></script>',
  '<template id="boot-scripts">',
  '<script src="/a.js"></script>',
  '<script src="/b.js?v=2"></script>',
  '</template>',
  '<script>window.__BOOT_BUNDLES = ["/dist/boot-1.aaa.js","/dist/boot-2.bbb.js"];</script>',
  '<script type="module" src="/main.js?v=x"></script>',
  '<script src="/late.js"></script>',
].join('\n');
const inv = runner.parseInventory(fixture);
ok(inv.total === 5, `fixture total counts classic+module scripts (got ${inv.total})`);
ok(inv.template === 2, 'fixture template count');
ok(inv.outside === 3, 'fixture outside = total - template');
ok(inv.bundles.length === 2 && inv.bundles[0] === '/dist/boot-1.aaa.js', 'fixture bundles parsed');
ok(inv.hasTemplate === true, 'fixture template detected');
const noTpl = runner.parseInventory('<script src="/x.js"></script>');
ok(noTpl.hasTemplate === false && noTpl.template === 0 && noTpl.outside === 1, 'missing template parses as zero template scripts');

/* compareInventory */
ok(runner.compareInventory(inv, { total: 5, template: 2, outside: 3 }).ok === true, 'matching inventory passes');
const drift = runner.compareInventory(inv, { total: 6, template: 2, outside: 4 });
ok(drift.ok === false && drift.drift.length === 2, 'drifted inventory fails with per-field drift lines');
ok(runner.compareInventory(noTpl, { total: 1, template: 0, outside: 1 }).ok === false, 'missing template fails even when counts match');

/* console-error filter (same policy as _boot-smoke.cjs) */
ok(runner.isIgnorableConsoleError('GET http://localhost/api/x 404 (File not found)') === true, '/api/ 404 noise ignored');
ok(runner.isIgnorableConsoleError('Failed to load resource: net::ERR_CONNECTION_REFUSED') === true, 'generic resource noise ignored');
ok(runner.isIgnorableConsoleError('TypeError: window.__w3d is not a function') === false, 'real TypeError is not ignored');

/* exit-code mapping */
ok(runner.exitCodeFor({ refused: true }) === 3, 'refused -> 3');
ok(runner.exitCodeFor({ crash: 'x' }) === 2, 'crash -> 2');
ok(runner.exitCodeFor({ page_loaded: false }) === 1, 'page not loaded -> 1');
ok(runner.exitCodeFor({ page_loaded: true, fatal_errors: ['boom'], inventory: { ok: true }, playable: true }) === 1, 'fatal errors -> 1');
ok(runner.exitCodeFor({ page_loaded: true, fatal_errors: [], inventory: { ok: false }, playable: true }) === 1, 'inventory drift -> 1');
ok(runner.exitCodeFor({ page_loaded: true, fatal_errors: [], inventory: { ok: true }, playable: false }) === 4, 'not playable -> 4 (documented timeout)');
ok(runner.exitCodeFor({ page_loaded: true, fatal_errors: [], inventory: { ok: true }, playable: true }) === 0, 'clean boot -> 0');

/* boot-probe args (bounded sample race + poll) */
ok(d.sampleRaceMs === 8000 && d.pollMs === 1000, 'default sample race 8s and poll 1s (diagnosis rerun procedure)');
const po = runner.parseArgs(['--sample-race-ms', '3000', '--poll-ms', '250', '--playable-timeout-ms', '600000', '--min-free-mb', '2560', '--query', '?warmcap=1000'], {});
ok(po.sampleRaceMs === 3000 && po.pollMs === 250, 'sample-race/poll overrides parsed');
ok(po.playableTimeoutMs === 600000 && po.minFreeMb === 2560 && po.query === '?warmcap=1000', 'quiet-window rerun flags parse (600s, 2.5GB floor, warmcap A/B)');
throws(() => runner.parseArgs(['--sample-race-ms', '0'], {}), 'zero sample race throws (race must be bounded and positive)');
throws(() => runner.parseArgs(['--poll-ms', '0'], {}), 'zero poll interval throws');

/* summarizeLoadSteps: __LD.steps {t0,t1} + __loadTimings + __loadProgress shapes */
const CRITICAL = ['terrain', 'realm-modules', 'buildings', 'canon', 'grid-fabric', 'city-v3', 'sky'];
const sum1 = runner.summarizeLoadSteps({
  ld_present: true, perf_now: 5000, programs: 42, ld_long_count: 5, ld_long_max_ms: 1200,
  ld_steps: { terrain: { t0: 100, t1: 900 }, 'realm-modules': { t0: 200, t1: 300 }, buildings: { t0: 1000, t1: 0 }, sky: { t0: 500, t1: 2000 } },
  ld_plan: [...CRITICAL, 'first-frame', 'fill'], ld_critical: CRITICAL,
  load_timings: [{ step: 'realm-modules', start: 200, ms: 100 }, { step: 'terrain', start: 100, ms: 800 }, { step: 'sky', start: 500, ms: 1500 }],
  load_progress: { done: 3, total: 19, last: 'sky' },
});
ok(sum1.ld_present === true, 'summary sees __LD present');
ok(sum1.completed.join(',') === 'realm-modules,terrain,sky', 'completed steps ordered by t1 (end time), not begin order');
ok(sum1.last_completed === 'sky' && sum1.last_completed_t1_ms === 2000, 'last completed step is the latest t1');
ok(sum1.in_progress_names.join(',') === 'buildings' && sum1.in_progress[0].elapsed_ms === 4000, 'begun-but-not-ended step is in progress with elapsed vs perf_now');
ok(sum1.critical_done === 3 && sum1.critical_total === 7, 'critical progress counts completed critical steps');
ok(sum1.critical_pending.join(',') === 'buildings,canon,grid-fabric,city-v3', 'critical pending keeps critical-list order');
ok(sum1.progress_done === 3 && sum1.progress_total === 19 && sum1.progress_last === 'sky', 'load progress carried through');
ok(sum1.not_started.includes('canon') && !sum1.not_started.includes('buildings'), 'plan steps with no entry are not-started; begun steps are not');
ok(sum1.programs === 42 && sum1.long_count === 5 && sum1.long_max_ms === 1200, 'program count and longtask stats carried through');
const sumEmpty = runner.summarizeLoadSteps({});
ok(sumEmpty.ld_present === false && sumEmpty.last_completed === null && sumEmpty.completed_count === 0, 'missing __LD summarises honestly (no invented step)');
ok(sumEmpty.progress_done === 0 && sumEmpty.progress_total === 0 && sumEmpty.programs === null, 'empty sample progress/programs are zero/null, not guessed');
const sumFallback = runner.summarizeLoadSteps({ ld_steps: {}, load_timings: [{ step: 'terrain', start: 1, ms: 2 }], load_progress: { done: 1, total: 19, last: 'terrain' } });
ok(sumFallback.last_completed === 'terrain', 'last completed falls back to __loadTimings when steps are absent');
const sumBad = runner.summarizeLoadSteps({ ld_steps: { bad: null, also: { t0: 'x', t1: 0 } }, ld_plan: ['bad', 'also'], ld_critical: [] });
ok(sumBad.completed_count === 0 && sumBad.in_progress_names.length === 0, 'malformed step entries are ignored, not counted');

/* HTTP >= 400 recording: full URLs, dedupe counts, cap */
ok(runner.isHttpErrorStatus(399) === false && runner.isHttpErrorStatus(400) === true && runner.isHttpErrorStatus(503) === true, 'HTTP error threshold is >= 400');
const httpErrs = [];
ok(runner.recordHttpError(httpErrs, { url: 'http://127.0.0.1:9/ok.js', status: 200, resource_type: 'script' }) === false && httpErrs.length === 0, 'non-error responses are not recorded');
ok(runner.recordHttpError(httpErrs, { url: 'http://127.0.0.1:9/api/world?x=1', status: 404, resource_type: 'fetch' }) === true, '404 recorded');
ok(httpErrs[0].url === 'http://127.0.0.1:9/api/world?x=1' && httpErrs[0].status === 404 && httpErrs[0].resource_type === 'fetch' && httpErrs[0].count === 1, 'full URL + status + resource type preserved (not basename-only)');
ok(runner.recordHttpError(httpErrs, { url: 'http://127.0.0.1:9/api/world?x=1', status: 404, resource_type: 'fetch' }) === true && httpErrs.length === 1 && httpErrs[0].count === 2, 'repeat 404 dedupes into count');
ok(runner.recordHttpError(httpErrs, { url: 'http://127.0.0.1:9/api/world?x=1', status: 500, resource_type: 'fetch' }) === true && httpErrs.length === 2, 'same URL with a different status is a separate entry');
const capped = [];
runner.recordHttpError(capped, { url: 'http://h/a', status: 404 }, 2);
runner.recordHttpError(capped, { url: 'http://h/b', status: 404 }, 2);
ok(runner.recordHttpError(capped, { url: 'http://h/c', status: 404 }, 2) === false && capped.length === 2, 'new uniques past the cap are dropped (caller counts them)');
ok(runner.recordHttpError(capped, { url: 'http://h/a', status: 404 }, 2) === true && capped[0].count === 2, 'duplicates still count past the cap');

/* sample state: bounded-race results preserve the last good sample */
const st = runner.createSampleState();
const goodSample = { playable: false, ready_state: 'complete', dom_scripts: 12, heap_mb: 100, perf_now: 3000, programs: 10, ld_present: true, ld_steps: { terrain: { t0: 100, t1: 900 } }, ld_plan: CRITICAL, ld_critical: CRITICAL, load_timings: [{ step: 'terrain' }], load_progress: { done: 1, total: 7, last: 'terrain' } };
runner.applySampleResult(st, { ok: true, value: goodSample }, 3100);
ok(st.samples_ok === 1 && st.last_good === goodSample && st.last_summary.last_completed === 'terrain', 'good sample becomes last_good with its summary');
ok(st.stage_changes.length === 1 && st.stage_changes[0].last_completed === 'terrain' && st.stage_changes[0].programs === 10, 'first boot-step state recorded as a stage change');
runner.applySampleResult(st, { ok: true, value: { ...goodSample, perf_now: 4000 } }, 4100);
ok(st.samples_ok === 2 && st.stage_changes.length === 1, 'unchanged boot-step state does not add a stage change');
const preservedGood = st.last_good;
runner.applySampleResult(st, { ok: false, error: 'sample race timeout 8000 ms' }, 12100);
ok(st.samples_failed === 1 && st.last_good === preservedGood && st.last_summary.last_completed === 'terrain', 'timed-out sample preserves last good sample and summary');
ok(st.last_sample_error === 'sample race timeout 8000 ms', 'last sample error recorded');
const stopped = runner.buildStoppedAt(st, 600000);
ok(stopped.includes('last completed boot step=terrain'), 'timeout report names the last completed boot step');
ok(stopped.includes('critical=1/7') && stopped.includes('programs=10') && stopped.includes('samples ok=2 failed=1'), 'timeout report carries critical state, programs, and sample counts');
const stEmpty = runner.createSampleState();
runner.applySampleResult(stEmpty, { ok: false, error: 'Target closed' }, 1000);
ok(runner.buildStoppedAt(stEmpty, 600000).includes('no good sample captured'), 'timeout with no good sample says so instead of inventing a step');

/* bounded race: resolves, rejects, times out, late rejection handled */
(async () => {
  const rOk = await runner.raceTimeout(Promise.resolve(42), 1000);
  ok(rOk.ok === true && rOk.value === 42, 'race returns fast value');
  const rErr = await runner.raceTimeout(Promise.reject(new Error('boom')), 1000);
  ok(rErr.ok === false && rErr.error.includes('boom'), 'race surfaces rejection as sample error');
  const rSlow = await runner.raceTimeout(new Promise(() => {}), 5);
  ok(rSlow.ok === false && rSlow.error === 'sample race timeout 5 ms', 'race times out a hung sample');
  const late = new Promise((_, rej) => setTimeout(() => rej(new Error('late')), 20));
  const rLate = await runner.raceTimeout(late, 5);
  ok(rLate.ok === false && rLate.error === 'sample race timeout 5 ms', 'race wins over a late-rejecting sample');
  await new Promise((r) => setTimeout(r, 40));
  ok(true, 'late rejection after race timeout is handled (no unhandled rejection)');
  console.log(`boot-smoke-local: ${n} passed, 0 failed`);
})().catch((e) => { console.error(e); process.exit(1); });
