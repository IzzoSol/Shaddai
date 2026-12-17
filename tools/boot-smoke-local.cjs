'use strict';
/* tools/boot-smoke-local.cjs — LOCAL boot smoke for SHADDAI-WORLD-3D.html (2026-11-30 finish loop).
 *
 * Why this exists: the older boot tools (_boot-smoke.cjs, _boot-ab.cjs, _boot-timings.cjs,
 * _shot.cjs and ~100 siblings) hardcode the Windows Chrome path
 * 'C:/Program Files/Google/Chrome/Application/chrome.exe' and need an externally started
 * static server, so they cannot run on this Linux VM. This runner is self-contained:
 * it serves public/ itself (raw files, NO boot-dist-guard — worldHtml() can auto-build
 * and write dist/HTML, which a read-only smoke must never do), launches the local
 * puppeteer chrome-headless-shell, and asserts the boot contract.
 *
 * Usage:
 *   node tools/boot-smoke-local.cjs [--query '?bundle=0'] [--playable-timeout-ms 180000]
 *     [--goto-timeout-ms 120000] [--min-free-mb 900] [--port 0] [--chrome /path]
 *     [--expect-total 205] [--expect-template 170] [--expect-outside 35]
 *     [--sample-race-ms 8000] [--poll-ms 1000]
 *
 * Assertions (each reported in the JSON verdict):
 *   1. page loads (HTTP 200 + DOMContentLoaded)
 *   2. no fatal page errors (pageerror events; non-/api/ failed script requests)
 *   3. window.__loadPlayable becomes true within the playable timeout
 *   4. script inventory parsed from the HTML matches the expected counts
 *      (defaults: dist-readiness inventory 2026-11-30 — 205 external = 170 in
 *      #boot-scripts + 35 outside)
 *
 * Diagnostics (2026-11-30 boot-probe upgrade; boot-stall-diagnosis receipt):
 * each poll samples the pre-playable load instruments — window.__LD.steps /
 * __loadTimings / __loadProgress (world-main.js:615-668) — plus the renderer
 * program count via __w3dDebug.renderer.info.programs when readable, under a
 * bounded per-sample race (default 8 s) that preserves the last good sample
 * when the renderer wedges. window.__bootTimings is a post-entry instrument
 * (empty before playable by design) and is kept only as a compat field.
 * Every response with status >= 400 is logged with its full URL in
 * http_errors (deduped with counts, capped; diagnostic only — script
 * failures stay fatal through failed_scripts). A not-playable run reports
 * the last completed boot step, steps in progress, and critical-step state
 * at timeout instead of faking a pass.
 *
 * Bounded + honest: refuses to start below the free-memory floor (exit 3), every wait
 * has a timeout, the renderer heap is capped.
 * Software GL (swiftshader) on a contended VM is slow: timings are not GPU timings.
 *
 * Exit codes: 0 pass · 1 assertion failure · 2 runner crash · 3 refused (memory)
 *             4 not playable within timeout (documented timeout, boot state attached)
 * Scratch (browser profile) lives under ~/tmp, never /tmp. Local only; writes nothing
 * to the repo. Receipts: ~/workspace/realm-finish-loop-2026-11-30/boot-smoke-readiness/RECEIPT.md
 * and ~/workspace/realm-finish-loop-2026-11-30/boot-probe-upgrade/RECEIPT.md
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const HOST_FILE = 'SHADDAI-WORLD-3D.html';
const DEFAULT_SHELL = path.join(os.homedir(), 'tmp', 'pptr-own', 'chrome-headless-shell-linux64', 'chrome-headless-shell');
const EXPECT_DEFAULTS = { total: 205, template: 170, outside: 35 }; // dist-readiness RECEIPT.md, 2026-11-30

/* ---------------- pure parts (unit-tested) ---------------- */

function parseArgs(argv, env) {
  const cfg = {
    query: '',
    playableTimeoutMs: 180000,
    gotoTimeoutMs: 120000,
    sampleRaceMs: 8000,
    pollMs: 1000,
    minFreeMb: 900,
    port: 0,
    chrome: null,
    expect: { ...EXPECT_DEFAULTS },
  };
  const num = (v, name) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`invalid number for ${name}: ${v}`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${a}`);
      return argv[++i];
    };
    if (a === '--query') cfg.query = next();
    else if (a === '--playable-timeout-ms') cfg.playableTimeoutMs = num(next(), a);
    else if (a === '--goto-timeout-ms') cfg.gotoTimeoutMs = num(next(), a);
    else if (a === '--sample-race-ms') cfg.sampleRaceMs = num(next(), a);
    else if (a === '--poll-ms') cfg.pollMs = num(next(), a);
    else if (a === '--min-free-mb') cfg.minFreeMb = num(next(), a);
    else if (a === '--port') cfg.port = num(next(), a);
    else if (a === '--chrome') cfg.chrome = next();
    else if (a === '--expect-total') cfg.expect.total = num(next(), a);
    else if (a === '--expect-template') cfg.expect.template = num(next(), a);
    else if (a === '--expect-outside') cfg.expect.outside = num(next(), a);
    else if (a === '--help' || a === '-h') cfg.help = true;
    else throw new Error(`unknown argument: ${a}`);
  }
  if (!(cfg.sampleRaceMs > 0)) throw new Error(`invalid number for --sample-race-ms: ${cfg.sampleRaceMs} (must be > 0)`);
  if (!(cfg.pollMs > 0)) throw new Error(`invalid number for --poll-ms: ${cfg.pollMs} (must be > 0)`);
  if (env && env.CHROME_PATH && !cfg.chrome) cfg.chrome = env.CHROME_PATH;
  if (cfg.query && !cfg.query.startsWith('?')) cfg.query = '?' + cfg.query;
  return cfg;
}

function resolveChromePath(cfg, exists) {
  const candidates = [];
  if (cfg.chrome) candidates.push({ path: cfg.chrome, source: cfg.chrome === (process.env.CHROME_PATH || '') ? 'CHROME_PATH env' : '--chrome flag' });
  candidates.push({ path: DEFAULT_SHELL, source: 'local headless shell default' });
  for (const c of candidates) {
    if (exists(c.path)) return c;
  }
  return null;
}

/* Count external scripts: every real <script ... src="..."> tag (classic + module).
 * Inline script bodies are stripped first: the bundle loader's inline script builds
 * tags from a string ('<script src="' + s + '">'), which is not a real external
 * script tag and must not be counted (the dist-readiness inventory counts real
 * tags only). Template scripts are those inside <template id="boot-scripts">…</template>. */
function parseInventory(html) {
  const srcRe = /<script\b[^>]*\bsrc="([^"]+)"/g;
  const withoutInlineBodies = html.replace(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g, '');
  const all = [...withoutInlineBodies.matchAll(srcRe)].map((m) => m[1]);
  const tpl = html.match(/<template id="boot-scripts">([\s\S]*?)<\/template>/);
  const inTpl = tpl ? [...tpl[1].matchAll(srcRe)].map((m) => m[1]) : [];
  const bundlesMatch = html.match(/window\.__BOOT_BUNDLES\s*=\s*\[([^\]]*)\]/);
  const bundles = bundlesMatch ? [...bundlesMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : [];
  return { total: all.length, template: inTpl.length, outside: all.length - inTpl.length, bundles, hasTemplate: !!tpl };
}

function compareInventory(inv, expect) {
  const drift = [];
  for (const k of ['total', 'template', 'outside']) {
    if (inv[k] !== expect[k]) drift.push(`${k}: expected ${expect[k]}, found ${inv[k]}`);
  }
  if (!inv.hasTemplate) drift.push('missing <template id="boot-scripts">');
  if (inv.template + inv.outside !== inv.total) drift.push(`partition broken: ${inv.template}+${inv.outside} != ${inv.total}`);
  return { ok: drift.length === 0, drift };
}

/* Console errors that are expected noise on a static server (same policy as _boot-smoke.cjs). */
function isIgnorableConsoleError(text) {
  return /\/api\/|favicon|404 \(File not found\)|Failed to load resource/.test(String(text || ''));
}

function exitCodeFor(v) {
  if (v.refused) return 3;
  if (v.crash) return 2;
  if (!v.page_loaded) return 1;
  if (v.fatal_errors && v.fatal_errors.length) return 1;
  if (v.inventory && !v.inventory.ok) return 1;
  if (!v.playable) return 4;
  return 0;
}

/* Boot-probe diagnostics (pure; unit-tested). The pre-playable record is
 * window.__LD (steps: name -> {t0, t1}, t1 = 0 until _ldEnd; plan/critical
 * name lists), window.__loadTimings (one row per ended step) and
 * window.__loadProgress ({done, total, last}) — world-main.js:615-668.
 * summarizeLoadSteps turns one raw page sample into the boot-step state the
 * verdict reports; it tolerates a missing __LD (sample taken before the
 * module executed) and never invents a completed step. */
const HTTP_ERROR_CAP = 60;
const STAGE_CHANGE_CAP = 80;

function isHttpErrorStatus(status) {
  return Number(status) >= 400;
}

/* Record one HTTP >= 400 response with its full URL (the rerun probe kept
 * only console text, so the ~20 404s could not be named). Dedupes by
 * url+status with a count and caps unique entries so the verdict stays
 * bounded; returns false for non-errors and for new uniques past the cap
 * (the caller counts those as dropped). Diagnostic only: boot-chain 404s
 * are all caught in page code, so this never feeds the fatal path. */
function recordHttpError(errors, entry, cap = HTTP_ERROR_CAP) {
  if (!Array.isArray(errors) || !entry || !isHttpErrorStatus(entry.status)) return false;
  const url = String(entry.url || '').slice(0, 300);
  if (!url) return false;
  const status = Number(entry.status);
  const existing = errors.find((e) => e.url === url && e.status === status);
  if (existing) { existing.count = (existing.count || 1) + 1; return true; }
  if (errors.length >= cap) return false;
  errors.push({ url, status, resource_type: entry.resource_type ? String(entry.resource_type) : null, count: 1 });
  return true;
}

function summarizeLoadSteps(sample) {
  const s = sample || {};
  const steps = (s.ld_steps && typeof s.ld_steps === 'object' && !Array.isArray(s.ld_steps)) ? s.ld_steps : {};
  const plan = Array.isArray(s.ld_plan) ? s.ld_plan : [];
  const critical = Array.isArray(s.ld_critical) ? s.ld_critical : [];
  const timings = Array.isArray(s.load_timings) ? s.load_timings : [];
  const progress = (s.load_progress && typeof s.load_progress === 'object') ? s.load_progress : null;
  const perfNow = Number.isFinite(s.perf_now) ? s.perf_now : null;
  const planIdx = new Map(plan.map((k, i) => [k, i]));
  const completed = [];
  const inProgress = [];
  for (const [name, st] of Object.entries(steps)) {
    if (!st || typeof st !== 'object') continue;
    const t0 = Number(st.t0) || 0;
    const t1 = Number(st.t1) || 0;
    if (t1 > 0) completed.push({ name, t0, t1 });
    else if (t0 > 0) inProgress.push({ name, t0, elapsed_ms: perfNow != null ? Math.max(0, Math.round(perfNow - t0)) : null });
  }
  const byPlan = (a, b) => ((planIdx.has(a.name) ? planIdx.get(a.name) : 999) - (planIdx.has(b.name) ? planIdx.get(b.name) : 999));
  completed.sort((a, b) => (a.t1 - b.t1) || byPlan(a, b));
  inProgress.sort((a, b) => (a.t0 - b.t0) || byPlan(a, b));
  let lastCompleted = completed.length ? completed[completed.length - 1].name : null;
  const lastCompletedT1 = completed.length ? Math.round(completed[completed.length - 1].t1) : null;
  if (!lastCompleted && timings.length) {
    const lt = timings[timings.length - 1];
    if (lt && lt.step) lastCompleted = String(lt.step);
  }
  if (!lastCompleted && progress && progress.last) lastCompleted = String(progress.last);
  const completedSet = new Set(completed.map((c) => c.name));
  const criticalPending = critical.filter((k) => !completedSet.has(k));
  return {
    ld_present: !!s.ld_present || Object.keys(steps).length > 0 || plan.length > 0,
    completed: completed.map((c) => c.name),
    completed_count: completed.length,
    in_progress: inProgress,
    in_progress_names: inProgress.map((x) => x.name),
    not_started: plan.filter((k) => !steps[k]),
    last_completed: lastCompleted,
    last_completed_t1_ms: lastCompletedT1,
    critical_done: critical.length - criticalPending.length,
    critical_total: critical.length,
    critical_pending: criticalPending,
    progress_done: progress && Number.isFinite(progress.done) ? progress.done : completed.length,
    progress_total: progress && Number.isFinite(progress.total) ? progress.total : plan.length,
    progress_last: progress && progress.last ? String(progress.last) : null,
    ld_done: !!s.ld_done,
    long_count: Number.isFinite(s.ld_long_count) ? s.ld_long_count : null,
    long_max_ms: Number.isFinite(s.ld_long_max_ms) ? s.ld_long_max_ms : null,
    programs: Number.isFinite(s.programs) ? s.programs : null,
  };
}

/* Bounded per-sample race: a wedged renderer must not hang the poll loop or
 * overwrite the last good sample (both rerun runs lost final_state that
 * way). Handlers are attached to the wrapped promise either way, so a late
 * rejection after a race timeout is never unhandled. */
function raceTimeout(promise, ms) {
  return Promise.race([
    Promise.resolve(promise).then(
      (v) => ({ ok: true, value: v }),
      (e) => ({ ok: false, error: String(e && e.message || e).slice(0, 200) }),
    ),
    new Promise((r) => setTimeout(r, ms)).then(() => ({ ok: false, error: `sample race timeout ${ms} ms` })),
  ]);
}

function createSampleState() {
  return { last_good: null, last_summary: null, samples_ok: 0, samples_failed: 0, last_sample_error: null, stage_changes: [], last_key: null };
}

/* Fold one race result into the sample state. A failed/timed-out sample
 * only bumps the failure counters — last_good and last_summary are
 * preserved untouched. Stage changes are recorded on boot-step transitions
 * (completed count / last completed / in-progress set / playable), capped. */
function applySampleResult(state, result, atMs) {
  if (result && result.ok) {
    state.samples_ok++;
    const s = result.value || {};
    s.at_ms = atMs;
    const summary = summarizeLoadSteps(s);
    state.last_good = s;
    state.last_summary = summary;
    const key = `${s.playable ? 1 : 0}|${summary.completed_count}|${summary.last_completed || ''}|${summary.in_progress_names.join(',')}`;
    if (key !== state.last_key) {
      state.last_key = key;
      if (state.stage_changes.length < STAGE_CHANGE_CAP) {
        state.stage_changes.push({
          at_ms: atMs, perf_now: Number.isFinite(s.perf_now) ? s.perf_now : null,
          playable: !!s.playable, last_completed: summary.last_completed,
          completed_count: summary.completed_count, in_progress: summary.in_progress_names,
          critical_done: summary.critical_done, critical_total: summary.critical_total,
          programs: summary.programs, heap_mb: Number.isFinite(s.heap_mb) ? s.heap_mb : null,
        });
      }
    }
    return summary;
  }
  state.samples_failed++;
  state.last_sample_error = result && result.error ? String(result.error) : 'unknown sample error';
  return state.last_summary;
}

/* Timeout report: names the last completed boot step (the rerun verdicts
 * could only say boot_stages=0 because they sampled the post-entry
 * __bootTimings). Falls back honestly when no sample ever succeeded. */
function buildStoppedAt(state, playableTimeoutMs) {
  if (state && state.last_good) {
    const s = state.last_good;
    const sm = state.last_summary || summarizeLoadSteps(s);
    return `not playable after ${playableTimeoutMs} ms — last completed boot step=${sm.last_completed || '(none)'}, in progress=${sm.in_progress_names.length ? sm.in_progress_names.join(', ') : '(none)'}, critical=${sm.critical_done}/${sm.critical_total}${sm.critical_pending.length ? ` (pending: ${sm.critical_pending.join(', ')})` : ''}, progress=${sm.progress_done}/${sm.progress_total}, programs=${sm.programs == null ? 'unreadable' : sm.programs}, readyState=${s.ready_state}, DOM scripts=${s.dom_scripts}, heap=${s.heap_mb} MB, samples ok=${state.samples_ok} failed=${state.samples_failed}${state.last_sample_error ? ` (last sample error: ${state.last_sample_error})` : ''}, last good sample at ${s.at_ms} ms (page perf_now=${Number.isFinite(s.perf_now) ? s.perf_now : '?'} ms)`;
  }
  return `not playable after ${playableTimeoutMs} ms — no good sample captured (samples failed=${state ? state.samples_failed : 0}; last sample error: ${state && state.last_sample_error ? state.last_sample_error : 'no sample'})`;
}

/* ---------------- runtime parts ---------------- */

function memAvailableMb() {
  try {
    const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s*(\d+)\s*kB/);
    if (m) return Math.round(Number(m[1]) / 1024);
  } catch { /* fall through */ }
  return Math.round(os.freemem() / 1048576);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.ktx2': 'image/ktx2', '.txt': 'text/plain' };

function startServer(port) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let p;
      try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(PUB, p);
      if (!f.startsWith(PUB)) { res.writeHead(403); return res.end(); }
      fs.stat(f, (e, st) => {
        if (e || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-cache' });
        fs.createReadStream(f).pipe(res);
      });
    });
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => resolve(srv));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const cfg = parseArgs(process.argv.slice(2), process.env);
  if (cfg.help) {
    console.log('usage: node tools/boot-smoke-local.cjs [--query "?bundle=0"] [--playable-timeout-ms N] [--min-free-mb N] [--chrome PATH] [--expect-total N] [--expect-template N] [--expect-outside N] [--sample-race-ms N] [--poll-ms N]');
    return 0;
  }
  const t0 = Date.now();
  const verdict = {
    tool: 'boot-smoke-local', date: new Date().toISOString(), host_file: HOST_FILE, query: cfg.query || '(default bundle mode)',
    playable_timeout_ms: cfg.playableTimeoutMs, sample_race_ms: cfg.sampleRaceMs, poll_ms: cfg.pollMs,
    page_loaded: false, playable: false, playable_ms: null,
    fatal_errors: [], console_errors: [], failed_scripts: [], script_requests: 0, stopped_at: null,
    http_errors: [], http_error_total: 0, http_errors_dropped: 0,
    samples_ok: 0, samples_failed: 0, last_sample_error: null,
    stage_changes: [], boot_summary: null, last_completed_step: null, final_state: null,
  };

  const inv = parseInventory(fs.readFileSync(path.join(PUB, HOST_FILE), 'utf8'));
  verdict.inventory = { ...inv, ...compareInventory(inv, cfg.expect), expect: cfg.expect };

  const chrome = resolveChromePath(cfg, (p) => fs.existsSync(p));
  if (!chrome) {
    verdict.crash = `no Chrome found (tried --chrome/CHROME_PATH and ${DEFAULT_SHELL})`;
    console.log(JSON.stringify(verdict, null, 1));
    return exitCodeFor(verdict);
  }
  verdict.chrome = chrome;

  const freeMb = memAvailableMb();
  verdict.mem_available_mb_at_start = freeMb;
  if (freeMb < cfg.minFreeMb) {
    verdict.refused = true;
    verdict.refusal_reason = `MemAvailable ${freeMb} MB < floor ${cfg.minFreeMb} MB — refusing to boot the full world under memory pressure`;
    console.log(JSON.stringify(verdict, null, 1));
    return exitCodeFor(verdict);
  }

  const puppeteer = require('puppeteer-core');
  const srv = await startServer(cfg.port);
  const port = srv.address().port;
  const profileDir = path.join(os.homedir(), 'tmp', `boot-smoke-local-${process.pid}`);
  let browser = null;
  try {
    browser = await puppeteer.launch({
      executablePath: chrome.path,
      headless: true,
      protocolTimeout: 120000,
      userDataDir: profileDir,
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--max-old-space-size=1024'],
    });
    verdict.chrome_version = await browser.version();
    const page = await browser.newPage();
    await page.setViewport({ width: 900, height: 520 });
    page.on('pageerror', (e) => verdict.fatal_errors.push(String(e && e.message || e).slice(0, 200)));
    page.on('console', (m) => { if (m.type() === 'error' && !isIgnorableConsoleError(m.text())) verdict.console_errors.push(m.text().slice(0, 200)); });
    page.on('request', (r) => { if (r.resourceType() === 'script') verdict.script_requests++; });
    page.on('requestfailed', (r) => { if (r.resourceType() === 'script' && !/\/api\//.test(r.url())) verdict.failed_scripts.push(`${r.url().split('/').pop()} (${r.failure() && r.failure().errorText})`); });
    page.on('response', (r) => {
      const status = r.status();
      if (isHttpErrorStatus(status)) {
        verdict.http_error_total++;
        if (!recordHttpError(verdict.http_errors, { url: r.url(), status, resource_type: r.request().resourceType() })) verdict.http_errors_dropped++;
      }
      if (r.request().resourceType() === 'script' && status >= 400 && !/\/api\//.test(r.url())) verdict.failed_scripts.push(`${r.url().split('/').pop()} HTTP ${status}`);
    });

    const url = `http://127.0.0.1:${port}/${HOST_FILE}${cfg.query}`;
    const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: cfg.gotoTimeoutMs });
    verdict.http_status = resp ? resp.status() : null;
    verdict.page_loaded = !!resp && resp.status() === 200;
    verdict.domcontentloaded_ms = Date.now() - t0;

    const deadline = Date.now() + cfg.playableTimeoutMs;
    const sampleState = createSampleState();
    while (Date.now() < deadline) {
      const r = await raceTimeout(page.evaluate(() => {
        const LD = window.__LD || null;
        const steps = {};
        if (LD && LD.steps) {
          for (const name of (LD.order || Object.keys(LD.steps)).slice(0, 40)) {
            const st = LD.steps[name];
            if (st) steps[name] = { t0: Math.round(st.t0 || 0), t1: Math.round(st.t1 || 0) };
          }
        }
        let longMax = null;
        let longTail = [];
        if (LD && Array.isArray(LD.long)) {
          longMax = LD.long.reduce((a, e) => Math.max(a, e[1] || 0), 0);
          longTail = LD.long.slice(-8).map((e) => [Math.round(e[0] || 0), Math.round(e[1] || 0)]);
        }
        let programs = null;
        try {
          const rend = window.__w3dDebug && window.__w3dDebug.renderer;
          if (rend && rend.info && rend.info.programs) programs = rend.info.programs.length;
        } catch { programs = null; }
        const stages = window.__bootTimings || [];
        return {
          playable: !!window.__loadPlayable,
          ready_state: document.readyState,
          dom_scripts: document.querySelectorAll('script').length,
          canvases: document.querySelectorAll('canvas').length,
          perf_now: Math.round(performance.now()),
          ld_present: !!LD,
          ld_steps: steps,
          ld_order: LD && Array.isArray(LD.order) ? LD.order.slice(0, 40) : [],
          ld_plan: LD && Array.isArray(LD.plan) ? LD.plan.slice(0, 40) : [],
          ld_critical: LD && Array.isArray(LD.critical) ? LD.critical.slice(0, 20) : [],
          ld_done: !!(LD && LD.done),
          ld_gate_passed: !!(LD && LD.gatePassed),
          ld_long_count: LD && Array.isArray(LD.long) ? LD.long.length : null,
          ld_long_max_ms: longMax == null ? null : Math.round(longMax),
          ld_long_tail: longTail,
          load_timings: (window.__loadTimings || []).slice(0, 40).map((e) => ({ step: e.step || null, start: e.start != null ? e.start : null, ms: e.ms != null ? e.ms : null, longTaskMs: e.longTaskMs != null ? e.longTaskMs : null, maxTaskMs: e.maxTaskMs != null ? e.maxTaskMs : null })),
          load_progress: window.__loadProgress ? { done: window.__loadProgress.done, total: window.__loadProgress.total, last: window.__loadProgress.last || null } : null,
          world_built: !!window.__worldBuilt,
          mapv4_failed: !!window.__mapV4Failed,
          programs,
          boot_stages: stages.length,
          last_stage: stages.length ? (stages[stages.length - 1].name || stages[stages.length - 1][0] || null) : null,
          heap_mb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
          title: document.title || null,
        };
      }), cfg.sampleRaceMs);
      const atMs = Date.now() - t0;
      applySampleResult(sampleState, r, atMs);
      if (r.ok && r.value && r.value.playable) { verdict.playable = true; verdict.playable_ms = atMs; break; }
      await sleep(cfg.pollMs);
    }
    verdict.final_state = sampleState.last_good;
    verdict.boot_summary = sampleState.last_summary;
    verdict.last_completed_step = sampleState.last_summary ? sampleState.last_summary.last_completed : null;
    verdict.samples_ok = sampleState.samples_ok;
    verdict.samples_failed = sampleState.samples_failed;
    verdict.last_sample_error = sampleState.last_sample_error;
    verdict.stage_changes = sampleState.stage_changes;
    if (!verdict.playable) verdict.stopped_at = buildStoppedAt(sampleState, cfg.playableTimeoutMs);
    verdict.mem_available_mb_at_end = memAvailableMb();
    verdict.elapsed_ms = Date.now() - t0;
    verdict.fatal_errors = verdict.fatal_errors.slice(0, 8);
    verdict.console_errors = verdict.console_errors.slice(0, 8);
    verdict.failed_scripts = verdict.failed_scripts.slice(0, 12);
    if (verdict.failed_scripts.length && !verdict.fatal_errors.length) verdict.fatal_errors.push(`${verdict.failed_scripts.length} script request(s) failed`);
    console.log(JSON.stringify(verdict, null, 1));
    return exitCodeFor(verdict);
  } finally {
    if (browser) await browser.close().catch(() => {});
    srv.close();
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().then((code) => process.exit(code)).catch((e) => {
    console.log(JSON.stringify({ tool: 'boot-smoke-local', crash: String(e && e.message || e).slice(0, 300), date: new Date().toISOString() }, null, 1));
    process.exit(2);
  });
}

module.exports = { parseArgs, resolveChromePath, parseInventory, compareInventory, isIgnorableConsoleError, exitCodeFor, isHttpErrorStatus, recordHttpError, summarizeLoadSteps, raceTimeout, createSampleState, applySampleResult, buildStoppedAt, EXPECT_DEFAULTS, DEFAULT_SHELL, HTTP_ERROR_CAP, STAGE_CHANGE_CAP };
