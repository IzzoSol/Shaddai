/* world-gamepad.js — CONTROLLER-READY: full gamepad support for the whole game.
 *
 * Standard-mapping pads (Xbox / PlayStation / Switch Pro all report the W3C
 * "standard" layout in modern browsers) drive the SAME input paths keyboard,
 * mouse and touch already use, so every existing mechanic works from a pad:
 *   • held buttons dispatch real keydown/keyup events (the world-touch-buttons
 *     pattern), so combat (Q/F/K/Z), interact (E), hoverboard (O), Navi (Y)
 *     and every other mapped key handler fire unchanged. KeyH (dragon mount)
 *     is NOT pad-mapped; it remains keyboard-only.
 *   • actions the host reads from polled keys[] state (roll KeyC, dive KeyX)
 *     are latched down across module polls, so a host frame can observe them;
 *     event-handler taps stay same-task.
 *   • the left stick also writes WASD keys past a threshold (legacy movement
 *     branch) and exposes an analog vector the host feeds the player
 *     controller (analog speed: gentle push walks, full push runs);
 *   • the right stick feeds the host's smoothed look targets;
 *   • X dispatches the same mousedown the attack handler listens for;
 *     L3+R3 dispatches the middle-click lock-on seam (the Tab equivalent
 *     that does not also trip the host's Tab mode-swap handler); while the
 *     host reports a lock held, holding L3 and flicking the right stick
 *     dispatches the host's wheel seam to cycle targets (flick right =
 *     next, flick left = previous). Cycling only fires while the host lock
 *     reads active; the host still decides whether a cycle applies.
 * Menus: in cursor mode the d-pad / left stick move a visible focus inside
 * the open panel scope the module can recognize, A activates, B backs out
 * (Escape). Start swaps play ⇄ cursor. On-screen prompts switch glyphs with
 * the active input kind (keyboard / gamepad / touch), tracked from trusted
 * input activity only — synthetic events never flap the glyphs. Prompts are
 * capability-aware: when the connected pad lacks a control an action needs
 * (no Start, no sticks), that chip shows the keyboard glyph — the working
 * path — instead of naming a button the pad does not have.
 *
 * Pad compatibility (fail-closed): when several pads are connected, one
 * reporting the W3C "standard" mapping is preferred. A pad with any other
 * mapping is still read through the standard layout (many generic pads
 * follow it), but its data is sanitized first: missing axes/buttons read
 * as centred/released, non-finite axis or button values read as 0, and a
 * pad whose data cannot be read at all reads as a neutral pad. A poll
 * that fails for any reason releases every pad-held key, zeroes the
 * analog vector, and re-arms the loop, so malformed pad data can degrade
 * pad control but can never stick a key, poison the host look targets,
 * or kill polling; keyboard, mouse and touch paths are never blocked.
 * The first poll of a newly seen pad establishes its held baseline
 * without synthetic press edges. Buttons a pad does not have (Start,
 * L3/R3, d-pad, triggers) simply have no pad action; swapped or
 * axis-only triggers cannot be detected from pad data and are not
 * remapped. KeyH (dragon mount / hero switch) stays keyboard-only until
 * the host picks a pad mapping after r383.
 *
 * Panel scope-marker contract (host side lands after r383; module side is
 * final here): a host panel confines pad focus only when the module can
 * recognize it as a scope. Recognition = the panel root carries
 * `data-gamepad-scope` (any value), OR `role="dialog"` / `aria-modal="true"`
 * / `role="menu"`, OR an id ending Panel/Menu/Modal/Overlay/Board/Store/
 * Deck/Builder (either case), OR id `dossier`, OR it is a fixed, z-index
 * >= 9000 body child holding focusable controls (the host auto-cursor
 * convention). A recognized scope must also be visible and hold at least
 * one focusable control; the innermost recognized scope wins. A panel
 * matching none of these is NOT a scope: its controls stay reachable only
 * through the document fallback (mixed with HUD controls, unconfined)
 * until the host adds a marker. Host panels that need confinement must
 * carry `data-gamepad-scope` (preferred) or one of the equivalents above.
 *
 * Pure core (deadzone, mapping, edges, prompts, nav repeat) is exported for
 * tests: WorldGamepad.pure. No prices, no gameplay numbers — input only.
 */
(function (root) {
  'use strict';

  var DEADZONE = 0.18;          // radial stick deadzone (drift guard)
  var KEY_AT = 0.35;            // stick deflection that also presses WASD keys
  var LOOK_RATE = 2.6;          // rad/s at full right-stick deflection
  var NAV_DELAY = 0.35, NAV_REPEAT = 0.12;   // menu focus repeat (s)
  var LATCH_FRAMES = 2;         // subsequent module polls a keys[]-polled tap stays down
  var CYCLE_FLICK_AT = 0.85;    // right-stick |x| that counts as a target-cycle flick (L3 held, lock active)
  var CYCLE_REARM_AT = 0.4;     // right-stick |x| below which the flick re-arms
  var CYCLE_WHEEL = 120;        // wheel deltaY magnitude dispatched per cycle step (sign = direction)

  // W3C standard mapping: index -> pad button name
  var BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'];

  // Action table: one row per game action, glyphs per input kind.
  // code = keyboard event the pad dispatches (null = special-cased below).
  var ACTIONS = {
    move:     { label: 'Move',     keyboard: 'WASD', gamepad: 'Left stick', touch: 'Stick',   code: null },
    look:     { label: 'Look',     keyboard: 'Mouse', gamepad: 'Right stick', touch: 'Drag',  code: null },
    jump:     { label: 'Jump',     keyboard: 'Space', gamepad: 'A', touch: 'JUMP', code: 'Space', key: ' ', pad: 'a', mode: 'hold' },
    dodge:    { label: 'Dodge',    keyboard: 'Z', gamepad: 'B', touch: 'ROLL', code: 'KeyZ', key: 'z', pad: 'b', mode: 'tap' },
    attack:   { label: 'Attack',   keyboard: 'Click', gamepad: 'X', touch: 'Q', code: null, pad: 'x', mode: 'attack' },
    interact: { label: 'Interact', keyboard: 'E', gamepad: 'Y', touch: 'E', code: 'KeyE', key: 'e', pad: 'y', mode: 'tap' },
    flip:     { label: 'Flip',     keyboard: 'F', gamepad: 'LB', touch: 'F', code: 'KeyF', key: 'f', pad: 'lb', mode: 'tap' },
    projectile:{ label: 'Projectile', keyboard: 'Q', gamepad: 'RB', touch: 'Q', code: 'KeyQ', key: 'q', pad: 'rb', mode: 'tap' },
    roll:     { label: 'Roll',     keyboard: 'C', gamepad: 'LT', touch: 'C', code: 'KeyC', key: 'c', pad: 'lt', mode: 'latch' },
    kick:     { label: 'Kick',     keyboard: 'K', gamepad: 'RT', touch: 'KICK', code: 'KeyK', key: 'k', pad: 'rt', mode: 'tap' },
    sprint:   { label: 'Sprint',   keyboard: 'Shift', gamepad: 'L3', touch: 'RUN', code: 'ShiftLeft', key: 'Shift', pad: 'l3', mode: 'hold' },
    view:     { label: 'View',     keyboard: 'V', gamepad: 'R3', touch: 'VIEW', code: 'KeyV', key: 'v', pad: 'r3', mode: 'tap' },
    lockon:   { label: 'Lock-on',  keyboard: 'Tab', gamepad: 'L3+R3', touch: 'LOCK', code: null, pad: 'r3', combo: 'l3', mode: 'lockon' },
    lockcycle:{ label: 'Cycle target', keyboard: 'Wheel', gamepad: 'L3+RS flick', touch: 'LOCK', code: null, pad: null, mode: 'lockcycle' },
    ride:     { label: 'Ride',     keyboard: 'O', gamepad: 'D-pad ↑', touch: 'RIDE', code: 'KeyO', key: 'o', pad: 'up', mode: 'tap' },
    passive:  { label: 'Peace',    keyboard: '\\', gamepad: 'D-pad ↓', touch: 'PEACE', code: 'Backslash', key: '\\', pad: 'down', mode: 'tap' },
    item:     { label: 'Item',     keyboard: 'R', gamepad: 'D-pad ←', touch: 'ITEM', code: 'KeyR', key: 'r', pad: 'left', mode: 'tap' },
    extra:    { label: 'Action',   keyboard: 'X', gamepad: 'D-pad →', touch: 'X', code: 'KeyX', key: 'x', pad: 'right', mode: 'latch' },
    navi:     { label: 'Navi',     keyboard: 'Y', gamepad: 'Select', touch: 'NAVI', code: 'KeyY', key: 'y', pad: 'select', mode: 'tap' },
    menu:     { label: 'Menu',     keyboard: 'Tab', gamepad: 'Start', touch: '—', code: null, pad: 'start', mode: 'menu' },
    select:   { label: 'Select',   keyboard: 'Enter', gamepad: 'A', touch: 'Tap', code: null, pad: 'a', mode: 'menu' },
    back:     { label: 'Back',     keyboard: 'Esc', gamepad: 'B', touch: '—', code: 'Escape', key: 'Escape', pad: 'b', mode: 'menu' }
  };
  var PLAY_PROMPTS = ['move', 'jump', 'attack', 'interact', 'dodge', 'menu'];
  var MENU_PROMPTS = ['select', 'back'];

  function promptFor(action, kind) {
    var a = ACTIONS[action]; if (!a) return '';
    return a[kind] || a.keyboard || '';
  }

  // Can this pad perform the action at all? caps = pure.padCaps(pad);
  // null caps (no pad polled yet) reads as a standard pad, matching the
  // pre-poll prompt assumption. Stick actions need their axes; button
  // actions need their standard-mapping index to exist on the pad.
  function actionOnPad(action, caps) {
    var a = ACTIONS[action]; if (!a) return false;
    if (!caps) return true;
    if (action === 'move') return caps.axes >= 2;
    if (action === 'look') return caps.axes >= 4;
    if (action === 'lockcycle') return caps.buttons > 10 && caps.axes >= 4;
    if (!a.pad) return true;
    return caps.buttons > BUTTONS.indexOf(a.pad);
  }

  // Capability-aware prompt: when the connected pad lacks the control an
  // action needs, the prompt shows the keyboard glyph instead — the path
  // that actually works — rather than naming a button the pad does not
  // have. A non-standard pad still shows standard names (its layout is
  // read as standard; the connect toast already says so).
  function promptForCaps(action, kind, caps) {
    if (kind !== 'gamepad' || !caps || actionOnPad(action, caps)) return promptFor(action, kind);
    return promptFor(action, 'keyboard');
  }

  // Finite-number coercion for untrusted pad data: NaN, Infinity, and
  // values that cannot be coerced read as 0, so malformed axes can never
  // produce a NaN analog vector or NaN look deltas.
  function finiteNum(v) { var n; try { n = Number(v); } catch (e) { return 0; } return isFinite(n) ? n : 0; }

  // Radial deadzone with rescale: inside dz -> 0; outside -> smooth 0..1.
  function deadzone(x, y, dz) {
    dz = dz == null ? DEADZONE : finiteNum(dz);
    if (!(dz >= 0 && dz < 1)) dz = DEADZONE;
    x = finiteNum(x); y = finiteNum(y);
    var m = Math.sqrt(x * x + y * y);
    if (!(m > dz)) return { x: 0, y: 0, mag: 0 };
    var mag = Math.min(1, (m - dz) / (1 - dz));
    var s = mag / m;
    return { x: x * s, y: y * s, mag: mag };
  }

  // Guarded pad field reads: a pad whose axes/buttons cannot be read
  // (throwing getter, wrong type) reads as a neutral pad, never throws.
  function padField(pad, name) { try { return pad ? pad[name] : null; } catch (e) { return null; } }
  function readAxis(axes, i) { try { return finiteNum(axes ? axes[i] : 0); } catch (e) { return 0; } }
  function readButton(btns, i) {
    var b; try { b = btns ? btns[i] : null; } catch (e) { return false; }
    if (!b || typeof b !== 'object') return false;   // missing/primitive entries read released
    try { return !!(b.pressed || finiteNum(b.value) > 0.5); } catch (e) { return false; }
  }
  function listLen(v) { var n; try { n = Number(v ? v.length : 0); } catch (e) { return 0; } return isFinite(n) && n > 0 ? Math.floor(n) : 0; }

  // What a pad actually offers, for honest connect prompts and tests.
  // limited = anything short of a full standard pad (mapping, 16 buttons,
  // 4 axes); a limited pad still drives the actions its buttons support.
  function padCaps(pad) {
    var caps = { standard: false, axes: 0, buttons: 0, hasStart: false, hasL3R3: false, hasDpad: false, hasTriggers: false, hasSticks: false, limited: true };
    if (!pad || typeof pad !== 'object') return caps;
    caps.buttons = listLen(padField(pad, 'buttons'));
    caps.axes = listLen(padField(pad, 'axes'));
    try { caps.standard = pad.mapping === 'standard'; } catch (e) { caps.standard = false; }
    caps.hasStart = caps.buttons > 9;
    caps.hasL3R3 = caps.buttons > 11;
    caps.hasDpad = caps.buttons > 15;
    caps.hasTriggers = caps.buttons > 7;
    caps.hasSticks = caps.axes >= 4;
    caps.limited = !(caps.standard && caps.hasDpad && caps.hasSticks);
    return caps;
  }

  // Pad choice: first connected standard-mapping pad wins; otherwise the
  // first connected pad object (read through the standard layout). A
  // non-standard device can never shadow a real standard pad.
  function pickPad(pads) {
    var first = null, i, p, conn, std;
    var len = listLen(pads);
    for (i = 0; i < len; i++) {
      try { p = pads[i]; } catch (e) { continue; }
      if (!p || typeof p !== 'object') continue;
      try { conn = p.connected !== false; } catch (e) { conn = false; }
      if (!conn) continue;
      if (!first) first = p;
      try { std = p.mapping === 'standard'; } catch (e) { std = false; }
      if (std) return p;
    }
    return first;
  }

  // Raw pad snapshot -> named state + edges vs prev held map.
  function mapPad(pad, prevHeld) {
    var held = {}, pressed = [], released = [], i, name;
    var axes = padField(pad, 'axes');
    var btns = padField(pad, 'buttons');
    for (i = 0; i < BUTTONS.length; i++) {
      name = BUTTONS[i];
      held[name] = readButton(btns, i);
      if (held[name] && !(prevHeld && prevHeld[name])) pressed.push(name);
      if (!held[name] && prevHeld && prevHeld[name]) released.push(name);
    }
    var move = deadzone(readAxis(axes, 0), readAxis(axes, 1));
    var look = deadzone(readAxis(axes, 2), readAxis(axes, 3));
    return {
      held: held, pressed: pressed, released: released,
      move: { x: move.x, y: -move.y, mag: move.mag },   // y: forward positive (stick up = forward)
      look: { x: look.x, y: look.y, mag: look.mag },
      active: move.mag > 0 || look.mag > 0 || pressed.length > 0
    };
  }

  // Menu navigation repeat: dir -1/0/1 held; returns true on the frames a
  // focus step should fire (immediate, then after NAV_DELAY every NAV_REPEAT).
  function navStep(st, dir, dt) {
    if (!dir) { st.dir = 0; st.t = 0; return false; }
    if (st.dir !== dir) { st.dir = dir; st.t = 0; return true; }
    st.t += dt;
    if (st.t >= NAV_DELAY) { st.t = NAV_DELAY - NAV_REPEAT; return true; }
    return false;
  }

  // Target-cycle flick: right-stick x (post-deadzone, -1..1) while enabled
  // (L3 held + host lock active). Returns 1 (next), -1 (previous), or 0.
  // One step per flick: crossing CYCLE_FLICK_AT fires once and disarms until
  // the stick returns inside CYCLE_REARM_AT. While disabled the flick stays
  // disarmed unless the stick is already centred, so enabling mid-deflection
  // never fires a stale cycle.
  function flickStep(st, x, enabled) {
    if (!enabled) { st.armed = Math.abs(x) < CYCLE_REARM_AT; return 0; }
    if (Math.abs(x) < CYCLE_REARM_AT) { st.armed = true; return 0; }
    if (st.armed && x > CYCLE_FLICK_AT) { st.armed = false; return 1; }
    if (st.armed && x < -CYCLE_FLICK_AT) { st.armed = false; return -1; }
    return 0;
  }

  // Panel scope-marker contract selectors (see header): FOCUSABLE_SEL is what
  // pad focus can land on; PANEL_SEL is what the module recognizes as a
  // confining panel scope before the fixed/high-z body-child convention.
  var FOCUSABLE_SEL = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  var PANEL_SEL = '[data-gamepad-scope], [role="dialog"], [aria-modal="true"], [role="menu"], #dossier, [id$="Panel"], [id$="panel"], [id$="Menu"], [id$="menu"], [id$="Modal"], [id$="modal"], [id$="Overlay"], [id$="overlay"], [id$="Board"], [id$="board"], [id$="Store"], [id$="store"], [id$="Deck"], [id$="deck"], [id$="Builder"], [id$="builder"]';

  var pure = { DEADZONE: DEADZONE, KEY_AT: KEY_AT, LATCH_FRAMES: LATCH_FRAMES, CYCLE_FLICK_AT: CYCLE_FLICK_AT, CYCLE_REARM_AT: CYCLE_REARM_AT, CYCLE_WHEEL: CYCLE_WHEEL, BUTTONS: BUTTONS, ACTIONS: ACTIONS, PLAY_PROMPTS: PLAY_PROMPTS, MENU_PROMPTS: MENU_PROMPTS, FOCUSABLE_SEL: FOCUSABLE_SEL, PANEL_SEL: PANEL_SEL, promptFor: promptFor, actionOnPad: actionOnPad, promptForCaps: promptForCaps, deadzone: deadzone, mapPad: mapPad, navStep: navStep, flickStep: flickStep, padCaps: padCaps, pickPad: pickPad };

  // ── Browser binder ────────────────────────────────────────────────────────
  function create(o) {
    o = o || {};
    var win = o.root || root;
    var doc = o.document || (typeof document !== 'undefined' ? document : null);
    var getPads = o.getPads || function () { try { return (win.navigator && win.navigator.getGamepads && win.navigator.getGamepads()) || []; } catch (e) { return []; } };
    var kind = 'keyboard';            // keyboard | gamepad | touch
    var prevHeld = {}, keyState = {}, keyNames = {}; // dispatched keyboard states we own
    var latchedKeys = {};             // code -> {key, framesLeft} for keys[]-polled taps
    var analog = { x: 0, y: 0, mag: 0 };
    var navX = { dir: 0, t: 0 }, navY = { dir: 0, t: 0 };
    var flick = { armed: false };   // target-cycle flick state (see flickStep)
    var lastT = 0, booted = false, bar = null, focusEl = null, padSeen = false;
    var padKey = null, freshPad = true, caps = null;   // pad identity + first-poll edge suppression + padCaps

    function fireKey(type, code, key) {
      var ev;
      try { ev = new win.KeyboardEvent(type, { code: code, key: key, bubbles: true, cancelable: true }); }
      catch (e) { ev = { type: type, code: code, key: key, bubbles: true, isTrusted: false, preventDefault: function () {}, stopPropagation: function () {} }; }
      win.dispatchEvent(ev);
    }
    function setKey(code, key, on) {
      if (!!keyState[code] === !!on) return;
      keyState[code] = !!on;
      if (on) keyNames[code] = key;
      fireKey(on ? 'keydown' : 'keyup', code, on ? key : (keyNames[code] || key));
    }
    function latchKey(code, key) {
      setKey(code, key, true);
      latchedKeys[code] = { key: key, framesLeft: LATCH_FRAMES };
    }
    function serviceLatchedKeys() {
      Object.keys(latchedKeys).forEach(function (code) {
        var l = latchedKeys[code]; if (!l) return;
        l.framesLeft -= 1;
        if (l.framesLeft <= 0) { delete latchedKeys[code]; setKey(code, l.key, false); }
      });
    }
    function releaseAllKeys() { latchedKeys = {}; flick.armed = false; Object.keys(keyState).forEach(function (c) { if (keyState[c]) setKey(c, c, false); }); analog = { x: 0, y: 0, mag: 0 }; }
    function fireMouse(button) {
      var ev;
      try { ev = new win.MouseEvent('mousedown', { button: button, bubbles: true, cancelable: true }); }
      catch (e) { ev = { type: 'mousedown', button: button, bubbles: true, isTrusted: false, preventDefault: function () {} }; }
      win.dispatchEvent(ev);
    }
    function fireAttack() { fireMouse(0); }
    function fireLockOn() { fireMouse(1); }   // host lock-on seam: middle-click (Tab also swaps host mode)
    function fireWheel(deltaY) {   // host cycle seam: wheel while locked (Shift+Tab would also swap host mode)
      var ev;
      try { ev = new win.WheelEvent('wheel', { deltaY: deltaY, bubbles: true, cancelable: true }); }
      catch (e) { ev = { type: 'wheel', deltaY: deltaY, bubbles: true, isTrusted: false, preventDefault: function () {} }; }
      win.dispatchEvent(ev);
    }
    function hostLockActive() {   // guarded read of the host's lock state; absent/unreadable = no cycling
      try { return !!(win.__lock && win.__lock.isLocked && win.__lock.isLocked()); } catch (e) { return false; }
    }
    function isPlay() { return o.isPlayMode ? !!o.isPlayMode() : (win._uiMode === 'play'); }
    function toast(msg) { try { if (o.toast) o.toast(msg); else if (win.Navi && win.Navi.toast) win.Navi.toast(msg); } catch (e) {} }
    function padIdentity(pad) {   // stable across snapshots: index + id only
      var idx = '', id = '';
      try { if (pad.index != null) idx = String(pad.index); } catch (e) {}
      try { id = String(pad.id || ''); } catch (e) {}
      return idx + '|' + id;
    }
    function connectToast() {
      var base = 'Controller connected — Start for menu, A jump, X attack, L3+R3 lock-on';
      if (!caps || !caps.limited) return base;
      var missing = [];
      if (!caps.hasStart) missing.push('no Start');
      if (!caps.hasL3R3) missing.push('no L3/R3');
      if (!caps.hasDpad) missing.push('no d-pad');
      if (!caps.hasSticks) missing.push('no right stick');
      if (!caps.standard) missing.push('non-standard mapping');
      return 'Controller connected (limited pad: ' + missing.join(', ') + ' — keyboard still works) — A jump, X attack';
    }

    // ── Prompt bar (big readable type; glyphs follow the active input) ──
    function buildBar() {
      if (!doc || bar) return;
      bar = doc.createElement('div'); bar.id = 'padPromptBar';
      bar.style.cssText = 'position:fixed;left:50%;bottom:max(14px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:9100;pointer-events:none;display:none;gap:14px;align-items:center;padding:10px 18px;border-radius:14px;background:rgba(6,10,14,.82);border:1px solid rgba(0,255,156,.35);color:#e8f6ee;font:600 15px/1.3 system-ui,sans-serif;letter-spacing:.02em;white-space:nowrap';
      doc.body.appendChild(bar);
    }
    function chip(glyph, label) {
      return '<span style="display:inline-flex;align-items:center;gap:7px"><b style="display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;padding:0 6px;border-radius:8px;background:rgba(0,255,156,.16);border:1px solid rgba(0,255,156,.55);color:#bfffe2;font-size:13px">' + glyph + '</b>' + label + '</span>';
    }
    function renderBar() {
      if (!bar) return;
      var play = isPlay();
      var list = play ? PLAY_PROMPTS : (kind === 'gamepad' ? MENU_PROMPTS : []);
      if (!list.length || (kind === 'touch' && play)) { bar.style.display = 'none'; return; }   // touch already has its buttons
      bar.innerHTML = list.map(function (a) { return chip(promptForCaps(a, kind, caps), ACTIONS[a].label); }).join('');
      bar.style.display = 'flex';
    }

    // ── Menu focus (panel-scoped where the module can recognize the panel;
    // recognition contract: FOCUSABLE_SEL / PANEL_SEL above + header) ──
    function styleOf(el) { try { return win.getComputedStyle ? win.getComputedStyle(el) : null; } catch (e) { return null; } }
    function rectOf(el) {
      try { return el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1, left: 0, top: 0, right: 1, bottom: 1 }; }
      catch (e) { return { width: 0, height: 0, left: 0, top: 0, right: 0, bottom: 0 }; }
    }
    function isShown(el, requireViewport) {
      if (!el || el.disabled || el.hidden) return false;
      if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
      var r = rectOf(el);
      if (!(r.width > 0 && r.height > 0)) return false;
      var st = styleOf(el);
      if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
      if (requireViewport && win.innerWidth && win.innerHeight) {
        if (r.right <= 0 || r.bottom <= 0 || r.left >= win.innerWidth || r.top >= win.innerHeight) return false;
      }
      return true;
    }
    function focusablesIn(scope, requireViewport) {
      if (!scope || !scope.querySelectorAll) return [];
      return Array.prototype.slice.call(scope.querySelectorAll(FOCUSABLE_SEL)).filter(function (el) { return isShown(el, requireViewport); });
    }
    function zOf(el) { var st = styleOf(el), z = st ? parseInt(st.zIndex, 10) : 0; return isFinite(z) ? z : 0; }
    function areaOf(el) { var r = rectOf(el); return Math.max(0, r.width || 0) * Math.max(0, r.height || 0); }
    function panelCandidates() {
      if (!doc || !doc.querySelectorAll) return [];
      var out = [];
      function add(el) { if (el && el !== doc.body && el !== doc.documentElement && out.indexOf(el) < 0) out.push(el); }
      try { Array.prototype.slice.call(doc.querySelectorAll(PANEL_SEL)).forEach(add); } catch (e) {}
      // Host auto-cursor convention: a fixed, high-z body child holding controls is a panel.
      var kids = doc.body && doc.body.children ? Array.prototype.slice.call(doc.body.children) : [];
      kids.forEach(function (el) {
        if (!el || el === bar) return;
        var tag = (el.tagName || '').toUpperCase();
        if (tag === 'BUTTON' || tag === 'CANVAS' || tag === 'SCRIPT' || tag === 'STYLE') return;
        var st = styleOf(el);
        if (st && st.position === 'fixed' && (parseInt(st.zIndex, 10) || 0) >= 9000 && focusablesIn(el, false).length) add(el);
      });
      return out;
    }
    function innermostPanel(panels, el) {
      if (!el) return null;
      var inside = panels.filter(function (p) { return p === el || (p.contains && p.contains(el)); });
      if (!inside.length) return null;
      inside.sort(function (a, b) { return areaOf(a) - areaOf(b) || zOf(b) - zOf(a) || panels.indexOf(b) - panels.indexOf(a); });
      return inside[0];
    }
    function focusScope() {
      var panels = panelCandidates().filter(function (el) { return isShown(el, true) && focusablesIn(el, false).length > 0; });
      if (!panels.length) return null;
      var scoped = innermostPanel(panels, focusEl) || innermostPanel(panels, doc && doc.activeElement);
      if (scoped) return scoped;
      panels.sort(function (a, b) { return zOf(b) - zOf(a) || areaOf(a) - areaOf(b) || panels.indexOf(b) - panels.indexOf(a); });
      return panels[0];
    }
    function insideAny(el, roots) { return roots.some(function (r) { return r === el || (r.contains && r.contains(el)); }); }
    function focusables() {
      if (!doc) return [];
      var scope = focusScope();
      if (scope) return focusablesIn(scope, false);
      var panels = panelCandidates();
      return focusablesIn(doc, true).filter(function (el) { return !insideAny(el, panels); });
    }
    function setFocus(el) {
      if (focusEl && focusEl.style) { focusEl.style.outline = ''; focusEl.style.outlineOffset = ''; }
      focusEl = el || null;
      if (focusEl) {
        if (focusEl.focus) { try { focusEl.focus({ preventScroll: true }); } catch (e) { try { focusEl.focus(); } catch (x) {} } }
        if (focusEl.style) { focusEl.style.outline = '3px solid #00ff9c'; focusEl.style.outlineOffset = '2px'; }
        if (focusEl.scrollIntoView) { try { focusEl.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
      }
    }
    function moveFocus(dx, dy) {
      var els = focusables(); if (!els.length) return;
      var i = els.indexOf(focusEl);
      if (i < 0) { setFocus(els[0]); return; }
      var step = dy || dx;
      i = (i + step + els.length) % els.length;
      setFocus(els[i]);
    }
    function activateFocus() {
      var els = focusables();
      if (!els.length) { setFocus(null); return; }
      if (els.indexOf(focusEl) < 0) { setFocus(els[0]); return; }   // never click a stale/out-of-scope focus
      if (focusEl.click) focusEl.click();
    }

    function setKind(k) {
      if (kind === k) return;
      kind = k;
      if (doc && doc.body && doc.body.dataset) doc.body.dataset.inputKind = k;
      renderBar();
    }

    // Fail-closed poll: any failure inside a poll releases pad-held keys
    // and re-arms the loop, so bad pad data or a throwing host callback
    // can never stick input or kill polling.
    function poll(t) {
      if (!booted) return;
      try { pollBody(t); } catch (e) { try { releaseAllKeys(); } catch (x) {} prevHeld = {}; freshPad = true; }
      try { win.requestAnimationFrame(poll); } catch (e) {}
    }
    function pollBody(t) {
      if (!(typeof t === 'number' && isFinite(t))) t = lastT ? lastT + 16 : 16;
      var dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0.016;
      if (!(dt >= 0)) dt = 0;
      lastT = t;
      var pads = [];
      try { pads = getPads() || []; } catch (e) { pads = []; }
      var pad = pickPad(pads);
      if (pad) {
        var key = padIdentity(pad);
        if (key !== padKey) { padKey = key; freshPad = true; caps = padCaps(pad); if (padSeen) releaseAllKeys(); renderBar(); }
        if (!padSeen) { padSeen = true; setKind('gamepad'); toast(connectToast()); }
      }
      if (!pad) { if (padSeen) { padSeen = false; releaseAllKeys(); } padKey = null; caps = null; freshPad = true; renderBar(); return; }
      var s = mapPad(pad, prevHeld);
      if (freshPad) { s.pressed = []; s.released = []; s.active = s.move.mag > 0 || s.look.mag > 0; freshPad = false; }
      prevHeld = s.held;
      serviceLatchedKeys();
      if (s.active) setKind('gamepad');
      analog = s.move.mag > 0 ? { x: s.move.x, y: s.move.y, mag: s.move.mag } : { x: 0, y: 0, mag: 0 };
      var play = isPlay();

      if (s.pressed.indexOf('start') >= 0) {
        if (play) { if (o.onExitPlay) o.onExitPlay(); }
        else if (o.onEnterPlay) o.onEnterPlay();
        play = isPlay(); renderBar();
      }

      if (play) {
        // movement keys (legacy branch + every keys[] reader)
        setKey('KeyW', 'w', s.move.y > KEY_AT); setKey('KeyS', 's', s.move.y < -KEY_AT);
        setKey('KeyA', 'a', s.move.x < -KEY_AT); setKey('KeyD', 'd', s.move.x > KEY_AT);
        // look (finite deltas only: a NaN here would poison host look targets)
        if (s.look.mag > 0 && o.onLook) { var lx = s.look.x * LOOK_RATE * dt, ly = s.look.y * LOOK_RATE * dt; if (isFinite(lx) && isFinite(ly)) o.onLook(lx, ly); }
        // actions
        var lockChord = !!s.held.l3 && s.pressed.indexOf('r3') >= 0;   // hold L3, click R3
        Object.keys(ACTIONS).forEach(function (id) {
          var a = ACTIONS[id]; if (!a.pad || a.mode === 'menu') return;
          if (id === 'view' && lockChord) return;   // the chord is lock-on, not a view toggle
          if (a.mode === 'hold' && a.code) setKey(a.code, a.key, !!s.held[a.pad]);
          else if (a.mode === 'latch' && a.code && s.pressed.indexOf(a.pad) >= 0) latchKey(a.code, a.key);
          else if (a.mode === 'tap' && a.code && s.pressed.indexOf(a.pad) >= 0) { fireKey('keydown', a.code, a.key); fireKey('keyup', a.code, a.key); }
          else if (a.mode === 'attack' && s.pressed.indexOf(a.pad) >= 0) fireAttack();
          else if (a.mode === 'lockon' && s.held[a.combo] && s.pressed.indexOf(a.pad) >= 0) fireLockOn();
        });
        // target cycling: L3 held + right-stick flick, only while the host
        // lock reads active; the wheel seam lets the host apply the cycle.
        var cyc = flickStep(flick, s.look.x, !!s.held.l3 && hostLockActive());
        if (cyc) fireWheel(cyc * CYCLE_WHEEL);
      } else {
        releaseAllKeys();
        var dx = (s.held.right ? 1 : 0) - (s.held.left ? 1 : 0) + (s.move.x > 0.5 ? 1 : s.move.x < -0.5 ? -1 : 0);
        var dy = (s.held.down ? 1 : 0) - (s.held.up ? 1 : 0) + (s.move.y < -0.5 ? 1 : s.move.y > 0.5 ? -1 : 0);
        if (navStep(navX, dx > 0 ? 1 : dx < 0 ? -1 : 0, dt)) moveFocus(dx > 0 ? 1 : -1, 0);
        if (navStep(navY, dy > 0 ? 1 : dy < 0 ? -1 : 0, dt)) moveFocus(0, dy > 0 ? 1 : -1);
        if (s.pressed.indexOf('a') >= 0) activateFocus();
        if (s.pressed.indexOf('b') >= 0) { fireKey('keydown', 'Escape', 'Escape'); fireKey('keyup', 'Escape', 'Escape'); }
      }
    }

    function boot() {
      if (booted) return; booted = true;
      buildBar(); renderBar();
      if (doc && doc.body && doc.body.dataset) doc.body.dataset.inputKind = kind;
      win.addEventListener('keydown', function (e) { if (!e || e.isTrusted !== false) setKind('keyboard'); }, true);
      win.addEventListener('mousedown', function (e) { if (!e || e.isTrusted !== false) setKind('keyboard'); }, true);
      win.addEventListener('touchstart', function (e) { if (!e || e.isTrusted !== false) setKind('touch'); }, true);
      win.addEventListener('gamepadconnected', function () { setKind('gamepad'); toast('Controller connected'); });   // capability detail comes from the first poll's connectToast (caps unknown at event time)
      win.addEventListener('gamepaddisconnected', function () { padSeen = false; releaseAllKeys(); });
      setInterval(renderBar, 500);   // mode flips (play/cursor) re-render prompts
      win.requestAnimationFrame(poll);
    }
    return {
      boot: boot,
      kind: function () { return kind; },
      analog: function () { return analog; },
      promptFor: promptFor,
      _test: { pollOnce: function (t) { var b = booted; booted = true; poll(t || 16); booted = b; }, setKind: setKind, renderBar: renderBar, bar: function () { return bar; }, focus: function () { return focusEl; }, focusables: focusables, scope: focusScope, moveFocus: moveFocus, activateFocus: activateFocus, latched: function () { return latchedKeys; }, keyState: keyState, flick: function () { return flick; }, hostLockActive: hostLockActive, caps: function () { return caps; } }
    };
  }

  var api = { create: create, pure: pure, promptFor: promptFor, ACTIONS: ACTIONS, _inst: null,
    boot: function (o) { if (!api._inst) api._inst = create(o); api._inst.boot(); return api._inst; },
    analog: function () { return api._inst ? api._inst.analog() : { x: 0, y: 0, mag: 0 }; },
    kind: function () { return api._inst ? api._inst.kind() : 'keyboard'; } };
  root.WorldGamepad = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
