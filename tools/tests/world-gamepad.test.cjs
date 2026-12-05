// world-gamepad.test.cjs — controller mapping, prompts, menu nav (2026-11-30)
const assert = require('assert');
const G = require('../../public/world-gamepad.js');
const P = G.pure;
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

// deadzone: inside -> zero; rescaled outside; full deflection -> mag 1
ok(P.deadzone(0.05, 0.05).mag === 0, 'inside deadzone is zero');
const half = P.deadzone(0.6, 0); ok(half.mag > 0.4 && half.mag < 0.65, 'rescaled mid deflection');
ok(Math.abs(P.deadzone(1, 0).mag - 1) < 1e-9, 'full deflection mag 1');
ok(P.deadzone(2, 0).mag === 1, 'over-range clamps to 1');

// mapPad: standard indices, edges, stick direction (up = forward)
const pad = (axes, pressedIdx) => ({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressedIdx.includes(i), value: pressedIdx.includes(i) ? 1 : 0 })) });
let s = P.mapPad(pad([0, -1, 0.5, 0], [0, 7]), {});
ok(s.move.y > 0.99 && s.move.mag > 0.99, 'stick up = forward');
ok(s.held.a && s.held.rt && !s.held.b, 'button indices map to standard names');
ok(s.pressed.includes('a') && s.pressed.includes('rt'), 'press edges fire');
ok(s.look.x > 0.3, 'right stick look reads');
let s2 = P.mapPad(pad([0, 0, 0, 0], []), s.held);
ok(s2.released.includes('a') && s2.released.includes('rt'), 'release edges fire');
ok(s2.move.mag === 0 && !s2.active, 'centred pad is inactive');
let s3 = P.mapPad(pad([0, 0, 0, 0], [9, 12]), {});
ok(s3.held.start && s3.held.up, 'start + dpad-up map');
ok(P.mapPad(null, {}).move.mag === 0, 'null pad fails safe');

// actions: every action has glyphs for all three input kinds; prompts switch
for (const [id, a] of Object.entries(P.ACTIONS)) {
  ok(a.keyboard && a.gamepad && a.touch, 'glyphs for ' + id);
  ok(a.label, 'label for ' + id);
}
ok(P.promptFor('interact', 'keyboard') === 'E' && P.promptFor('interact', 'gamepad') === 'Y', 'interact prompt switches');
ok(P.promptFor('jump', 'gamepad') === 'A' && P.promptFor('menu', 'gamepad') === 'Start', 'jump/menu pad glyphs');
ok(P.promptFor('nope', 'gamepad') === '', 'unknown action is empty');
for (const id of P.PLAY_PROMPTS.concat(P.MENU_PROMPTS)) ok(P.ACTIONS[id], 'prompt action exists: ' + id);
// pad-bound actions dispatch real keyboard codes the host already handles
for (const [id, a] of Object.entries(P.ACTIONS)) {
  if (a.mode === 'tap' || a.mode === 'hold' || a.mode === 'latch') ok(/^Key[A-Z]$|^Space$|^ShiftLeft$|^Backslash$|^Escape$/.test(a.code), 'real code for ' + id);
}
ok(P.ACTIONS.roll.mode === 'latch' && P.ACTIONS.extra.mode === 'latch', 'keys[]-polled roll/dive latch');
ok(P.LATCH_FRAMES >= 1, 'latch spans at least one host frame');
ok(P.ACTIONS.lockon.mode === 'lockon' && P.ACTIONS.lockon.pad === 'r3' && P.ACTIONS.lockon.combo === 'l3', 'lock-on chord mapped');
ok(P.promptFor('lockon', 'keyboard') === 'Tab' && P.promptFor('lockon', 'gamepad') === 'L3+R3', 'lock-on prompts name the Tab equivalent');
ok(P.ACTIONS.ride.code === 'KeyO', 'hoverboard O mapped');
ok(!Object.values(P.ACTIONS).some(a => a.code === 'KeyH'), 'KeyH is not pad-mapped');

// nav repeat: immediate step, delay, then repeats; release resets
const st = { dir: 0, t: 0 };
ok(P.navStep(st, 1, 0.016) === true, 'first nav step immediate');
ok(P.navStep(st, 1, 0.1) === false, 'no repeat before delay');
ok(P.navStep(st, 1, 0.3) === true, 'repeat after delay');
ok(P.navStep(st, 0, 0.016) === false && st.dir === 0, 'release resets');
ok(P.navStep(st, -1, 0.016) === true, 'direction change steps immediately');

// ── Binder harness: fake window/document prove host-seam behavior ──
function matchesOne(el, sel) {
  sel = sel.trim();
  if (sel[0] === '#') return el.id === sel.slice(1);
  if (sel[0] === '[') {
    const m = /^\[([\w-]+)(?:(\$)?="([^"]*)")?\](?::not\(\[([\w-]+)="([^"]*)"\]\))?$/.exec(sel);
    if (!m) return false;
    const val = m[1] === 'id' ? el.id : el.getAttribute(m[1]);
    if (m[3] === undefined) { if (val == null) return false; }
    else if (m[2] === '$') { if (!val || !val.endsWith(m[3])) return false; }
    else if (val !== m[3]) return false;
    if (m[4] && (m[4] === 'id' ? el.id : el.getAttribute(m[4])) === m[5]) return false;
    return true;
  }
  return el.tagName === sel.toUpperCase();
}
const matchesSelector = (el, sel) => sel.split(',').some(s => matchesOne(el, s));
class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.ownerDocument = doc; this.id = ''; this.children = []; this.parentElement = null;
    this.style = {}; this.dataset = {}; this.attrs = {}; this.disabled = false; this.hidden = false; this.clicked = 0;
    this.rect = { width: 100, height: 40, left: 0, top: 0, right: 100, bottom: 40 };
  }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  descendants() { const out = []; const walk = el => el.children.forEach(c => { out.push(c); walk(c); }); walk(this); return out; }
  querySelectorAll(sel) { return this.descendants().filter(el => matchesSelector(el, sel)); }
  contains(el) { let n = el; while (n) { if (n === this) return true; n = n.parentElement; } return false; }
  getBoundingClientRect() { return this.rect; }
  focus() { this.ownerDocument.activeElement = this; }
  click() { this.clicked++; }
  scrollIntoView() {}
}
class FakeDoc {
  constructor() { this.body = new FakeEl('body', this); this.documentElement = new FakeEl('html', this); this.activeElement = this.body; }
  createElement(tag) { return new FakeEl(tag, this); }
  querySelectorAll(sel) { return this.body.descendants().filter(el => matchesSelector(el, sel)); }
}
const fakeDoc = new FakeDoc();
const win = {
  innerWidth: 1000, innerHeight: 800, navigator: {}, listeners: {}, events: [], hostKeys: {}, raf: null,
  KeyboardEvent: class { constructor(type, o) { this.type = type; this.code = o.code; this.key = o.key; this.bubbles = o.bubbles; this.isTrusted = false; this.preventDefault = () => {}; this.stopPropagation = () => {}; } },
  MouseEvent: class { constructor(type, o) { this.type = type; this.button = o.button; this.bubbles = o.bubbles; this.isTrusted = false; this.preventDefault = () => {}; } },
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
  dispatchEvent(ev) { this.events.push(ev); if (ev.type === 'keydown') this.hostKeys[ev.code] = true; if (ev.type === 'keyup') this.hostKeys[ev.code] = false; (this.listeners[ev.type] || []).slice().forEach(fn => fn(ev)); return true; },
  requestAnimationFrame(cb) { this.raf = cb; return 1; },
  getComputedStyle(el) { return { display: el.style.display || 'block', visibility: el.style.visibility || 'visible', position: el.style.position || 'static', zIndex: el.style.zIndex || 'auto' }; }
};
let currentPad = null, play = true, enterCalls = 0, exitCalls = 0; const lookCalls = [], toasts = [];
const inst = G.create({ root: win, document: fakeDoc, getPads: () => currentPad ? [currentPad] : [], isPlayMode: () => play, onEnterPlay: () => { play = true; enterCalls++; }, onExitPlay: () => { play = false; exitCalls++; }, onLook: (dx, dy) => lookCalls.push([dx, dy]), toast: msg => toasts.push(msg) });
const realSetInterval = global.setInterval; global.setInterval = () => 0; inst.boot(); global.setInterval = realSetInterval;
let clockMs = 0; const step = p => { currentPad = p; clockMs += 16; inst._test.pollOnce(clockMs); };
const emptyPad = () => pad([0, 0, 0, 0], []);
const keyCount = (type, code) => win.events.filter(e => e.type === type && e.code === code).length;
const mouseCount = button => win.events.filter(e => e.type === 'mousedown' && e.button === button).length;

// move + look: analog vector, WASD key, and host look callback all fire
step(pad([0, -1, 1, 0], []));
ok(inst.analog().y > 0.99 && inst.analog().mag > 0.99, 'binder analog move is full forward');
ok(win.hostKeys.KeyW === true, 'binder move writes KeyW');
ok(lookCalls.length === 1 && lookCalls[0][0] > 0, 'binder look feeds host callback');
// attack: X is the host mousedown seam; synthetic mouse does not flap kind
step(pad([0, 0, 0, 0], [2]));
ok(mouseCount(0) === 1, 'binder X dispatches attack mousedown');
ok(inst.kind() === 'gamepad', 'synthetic attack does not flap prompts to keyboard');
// roll: LT latches KeyC across host frames, then releases once
step(pad([0, 0, 0, 0], [6]));
const hostSawRoll = win.hostKeys.KeyC === true;
ok(hostSawRoll, 'host frame can observe latched roll');
step(emptyPad());
ok(win.hostKeys.KeyC === true, 'roll stays down across the next module poll');
step(emptyPad());
ok(win.hostKeys.KeyC === false, 'roll releases after the latch');
ok(keyCount('keydown', 'KeyC') === 1 && keyCount('keyup', 'KeyC') === 1, 'roll emits one keydown/keyup pair');
// dive: D-pad right latches KeyX the same way
step(pad([0, 0, 0, 0], [15]));
ok(win.hostKeys.KeyX === true, 'host frame can observe latched dive');
step(emptyPad());
ok(win.hostKeys.KeyX === true, 'dive stays down across the next module poll');
step(emptyPad());
ok(win.hostKeys.KeyX === false, 'dive releases after the latch');
// lock-on: R3 alone is view; hold L3 + R3 is the middle-click lock-on seam
step(pad([0, 0, 0, 0], [11]));
ok(keyCount('keydown', 'KeyV') === 1 && mouseCount(1) === 0, 'R3 alone toggles view, not lock-on');
step(emptyPad());
step(pad([0, 0, 0, 0], [10]));
ok(win.hostKeys.ShiftLeft === true && mouseCount(1) === 0, 'L3 alone sprints without lock-on');
step(pad([0, 0, 0, 0], [10, 11]));
ok(mouseCount(1) === 1, 'L3+R3 dispatches lock-on middle-click');
ok(keyCount('keydown', 'KeyV') === 1, 'lock-on chord does not also toggle view');
step(emptyPad());
ok(win.hostKeys.ShiftLeft === false, 'sprint releases with L3');
// prompt kind: only trusted input changes glyphs
inst._test.setKind('gamepad');
win.dispatchEvent({ type: 'keydown', code: 'KeyA', isTrusted: false });
ok(inst.kind() === 'gamepad', 'synthetic keydown does not flap to keyboard');
win.dispatchEvent({ type: 'mousedown', button: 0, isTrusted: false });
ok(inst.kind() === 'gamepad', 'synthetic mousedown does not flap to keyboard');
win.dispatchEvent({ type: 'keydown', code: 'KeyA', isTrusted: true });
ok(inst.kind() === 'keyboard', 'trusted keydown switches to keyboard');
win.dispatchEvent({ type: 'touchstart', isTrusted: false });
ok(inst.kind() === 'keyboard', 'synthetic touch does not flap kind');
win.dispatchEvent({ type: 'touchstart', isTrusted: true });
ok(inst.kind() === 'touch', 'trusted touch switches kind');
// menus: focus stays inside the recognized open panel; stale focus cannot click out
play = false;
const hudBtn = fakeDoc.createElement('button'); hudBtn.id = 'hudBtn'; fakeDoc.body.appendChild(hudBtn);
const panel = fakeDoc.createElement('div'); panel.id = 'testPanel'; panel.style.position = 'fixed'; panel.style.zIndex = '9300'; panel.rect = { width: 300, height: 200, left: 10, top: 10, right: 310, bottom: 210 }; fakeDoc.body.appendChild(panel);
const p1 = fakeDoc.createElement('button'); p1.id = 'p1'; panel.appendChild(p1);
const p2 = fakeDoc.createElement('button'); p2.id = 'p2'; panel.appendChild(p2);
const closedPanel = fakeDoc.createElement('div'); closedPanel.id = 'closedPanel'; closedPanel.style.display = 'none'; fakeDoc.body.appendChild(closedPanel);
const closedBtn = fakeDoc.createElement('button'); closedBtn.id = 'closedBtn'; closedPanel.appendChild(closedBtn);
ok(inst._test.scope() === panel, 'menu scope is the open panel');
ok(inst._test.focusables().map(e => e.id).join(',') === 'p1,p2', 'menu focusables exclude HUD and closed panels');
step(pad([0, 0, 0, 0], [13])); ok(inst._test.focus() === p1, 'd-pad down focuses first panel button');
step(emptyPad()); step(pad([0, 0, 0, 0], [13])); ok(inst._test.focus() === p2, 'd-pad down moves inside panel');
step(emptyPad()); step(pad([0, 0, 0, 0], [13])); ok(inst._test.focus() === p1, 'panel focus wraps without leaving scope');
step(emptyPad()); step(pad([0, 0, 0, 0], [0])); ok(p1.clicked === 1 && hudBtn.clicked === 0, 'A activates panel focus only');
step(emptyPad()); inst._test.moveFocus(0, 1); panel.style.display = 'none'; inst._test.activateFocus();
ok(p2.clicked === 0 && inst._test.focus() === hudBtn, 'stale panel focus is re-scoped, not clicked');
step(pad([0, 0, 0, 0], [1])); ok(keyCount('keydown', 'Escape') === 1 && keyCount('keyup', 'Escape') === 1, 'B backs out with Escape');
step(pad([0, 0, 0, 0], [9])); ok(play === true && enterCalls === 1, 'Start enters play through host seam');
step(emptyPad()); step(pad([0, 0, 0, 0], [9])); ok(play === false && exitCalls === 1, 'Start exits play through host seam');

console.log('world-gamepad: ' + n + ' passed, 0 failed');
