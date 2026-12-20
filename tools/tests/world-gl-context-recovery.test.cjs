// world-gl-context-recovery.test.cjs — GL context-loss auto-downgrade + restore
// (2026-12-20 realm crash lane: EPIC/ULTRA-peak load died "Building the Grid"
// ~54% on a graphics reset; no restored handler, reload rebuilt at same peak).
// Extracts the recovery block + lost/restored handlers from the shipped
// world-main.js and runs them against stubs — no copy of the logic lives here.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-main.js'), 'utf8');

let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }

// static wiring guards
check('restored listener registered', src.includes("addEventListener('webglcontextrestored'"));
check('cap enforced in _applyQualityTier', /if\(_GL_RECOVER && idx > _glRec\.cap\) idx = _glRec\.cap;/.test(src));
check('animate skips render while lost', src.includes('if(window.__glLost) return;'));
check('intro warming skips render while lost', src.includes('if(_introWarming && !window.__glLost)'));
check('initial tier respects cap', src.includes('if(_GL_RECOVER && _Q.tier > _glRec.cap) _Q.tier = _glRec.cap;'));
check('desktop no longer allocates at 1.5 by default', !src.includes('Math.min(devicePixelRatio,1.5)'));
check('opt-out flag present', src.includes('glrecover=0'));

function extract(start, end) {
  const a = src.indexOf(start); const b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('extract failed: ' + start);
  return src.slice(a, b);
}
const recBlock = extract('const _GL_RECOVER', '// WAVE4 C-3');
const handlers = extract("canvas.addEventListener('webglcontextlost'", 'renderer.setSize(innerWidth, innerHeight);');

function runScenario(stored, search) {
  const store = {};
  if (stored) store['shd_gl_ctx_lost_v1'] = JSON.stringify(stored);
  const listeners = {};
  const els = {};
  const sandbox = {
    console: { warn() {}, log() {} },
    location: { search: search || '' },
    sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
    canvas: { addEventListener: (ev, fn) => { listeners[ev] = fn; } },
    document: {
      getElementById: (id) => els[id] || null,
      createElement: () => ({ id: '', style: {}, innerHTML: '' }),
      body: { appendChild: (el) => { els[el.id] = el; } },
    },
    setTimeout: () => 0,
    Event: class { constructor(type) { this.type = type; } },
    renderer: { compileAsync: () => Promise.resolve() },
    scene: {}, camera: {},
  };
  sandbox.window = sandbox;
  sandbox.__isMobile = false;
  sandbox.dispatchEvent = () => true;
  vm.createContext(sandbox);
  vm.runInContext('const _MOBILE_LITE = false;\n' + recBlock + '\n' + handlers, sandbox);
  return { sandbox, listeners, els, store };
}
const ev = () => ({ prevented: false, preventDefault() { this.prevented = true; } });

// fresh session: uncapped
let r = runScenario(null);
check('fresh session uncapped (cap 4, count 0)', r.sandbox.__glRecovery.cap === 4 && r.sandbox.__glRecovery.count === 0);

// first loss: preventDefault, card shown, cap LOW, persisted
let e1 = ev(); r.listeners['webglcontextlost'](e1);
check('loss preventDefault (restore allowed)', e1.prevented === true);
check('loss sets __glLost', r.sandbox.__glLost === true);
check('first loss caps at LOW (1)', r.sandbox.__glRecovery.cap === 1 && r.sandbox.__glRecovery.count === 1);
check('loss persisted to sessionStorage', JSON.parse(r.store['shd_gl_ctx_lost_v1']).count === 1);
check('glLost card shown', !!r.els['glLost'] && r.els['glLost'].style.display === 'flex');

// restore: clears card + stale gfxPaused, re-applies capped tier
r.els['gfxPaused'] = { style: { display: 'flex' } };
let applied = null;
r.sandbox.__getQualityTier = () => 4;
r.sandbox.__setQualityTier = (i, cd) => { applied = [i, cd]; };
r.listeners['webglcontextrestored']();
check('restore clears __glLost', r.sandbox.__glLost === false);
check('restore hides glLost + gfxPaused', r.els['glLost'].style.display === 'none' && r.els['gfxPaused'].style.display === 'none');
check('restore re-applies capped tier LOW with hold', applied && applied[0] === 1 && applied[1] === 20);

// second loss: cap POTATO
r.listeners['webglcontextlost'](ev());
check('second loss caps at POTATO (0)', r.sandbox.__glRecovery.cap === 0 && r.sandbox.__glRecovery.count === 2);

// reload after 1 loss (recent): starts capped LOW; stale (>30m) ignored
r = runScenario({ count: 1, at: Date.now() });
check('reload after 1 loss starts capped LOW', r.sandbox.__glRecovery.cap === 1);
r = runScenario({ count: 3, at: Date.now() });
check('reload after 3 losses starts capped POTATO', r.sandbox.__glRecovery.cap === 0);
r = runScenario({ count: 2, at: Date.now() - 31 * 60 * 1000 });
check('stale loss record (>30m) ignored', r.sandbox.__glRecovery.cap === 4 && r.sandbox.__glRecovery.count === 0);

// ?glrecover=0: previous behaviour (no counting/cap)
r = runScenario({ count: 2, at: Date.now() }, '?glrecover=0');
r.listeners['webglcontextlost'](ev());
check('?glrecover=0 disables counting/cap', r.sandbox.__glRecovery.count === 0 && r.sandbox.__glRecovery.cap === 4);

console.log(`world-gl-context-recovery: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
