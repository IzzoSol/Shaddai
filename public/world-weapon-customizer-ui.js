/* world-weapon-customizer-ui.js — player-facing weapon customizer window (2026-12-01).
 *
 * Presentation + host wiring only. All rules live in world-weapon-customization.js
 * (tradeoffs, power cap, ice freeze = exactly 1 second); this file owns no damage
 * numbers, no timing, no prices. Window language follows the emerald-tile standard
 * (public/shd-window-standard.css): holographic glass, thick glowing emerald rim,
 * ONE gold accent (the primary action), vine signature, big readable type,
 * real focusable buttons, plain words, one clear next action.
 *
 *   WorldWeaponCustomizerUI.mount({ getAgent, getWeapons, onApply })
 *   WorldWeaponCustomizerUI.open() / .close() / .toggle()
 *   WorldWeaponCustomizerUI.applySaved(agent, weapon)  // re-apply after host rebuilds
 *
 * Choices preview live on the held weapon; "Use this look" keeps + saves the
 * look for that agent; "Close" puts the saved look back.
 */
(function (root) {
  'use strict';

  var STORE_KEY = 'shd_weapon_custom_v1';
  var STYLE_ID = 'shd-weapon-customizer-style';
  var C = function () { return root.WorldWeaponCustomization; };

  var host = null;          // { getAgent, getWeapons, onApply }
  var launcher = null, overlay = null, win = null;
  var agent = null, draft = null, saved = null, lastFocus = null;

  function store() {
    try { return JSON.parse(root.localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveStore(map) {
    try { root.localStorage.setItem(STORE_KEY, JSON.stringify(map)); return true; } catch (e) { return false; }
  }
  function savedFor(a) {
    var map = store(), c = C();
    if (map[a]) return c.normalize(map[a]);
    var sig = c.signatureFor(a);
    return c.normalize(sig ? { style: sig.defaultStyle, color: sig.defaultColor } : null);
  }
  function weapons() {
    if (!host || !host.getWeapons) return [];
    try { return (host.getWeapons() || []).filter(Boolean); } catch (e) { return []; }
  }
  function applyDraft() {
    var c = C(); if (!c || !draft) return null;
    var s = null;
    weapons().forEach(function (w) { s = c.applyToWeapon(w, draft) || s; });
    return s || c.stats(draft);
  }
  function applySaved(a, weapon) {
    var c = C(); if (!c || !weapon || !a) return null;
    return c.applyToWeapon(weapon, savedFor(String(a).toLowerCase()));
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function diamond() {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 12 12'); s.setAttribute('width', '12'); s.setAttribute('height', '12');
    s.setAttribute('aria-hidden', 'true'); s.classList.add('wcu-mark');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', 'M6 0 L12 6 L6 12 L0 6 Z'); p.setAttribute('fill', 'currentColor');
    s.appendChild(p); return s;
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style'); st.id = STYLE_ID;
    st.textContent = [
      '#weaponCustomizerBtn{position:fixed;right:14px;bottom:14px;z-index:9550;min-height:48px;padding:0 18px;',
      'display:inline-flex;align-items:center;gap:9px;cursor:pointer;border-radius:14px;',
      'border:2px solid var(--shd-win-emerald-strong,rgba(0,229,160,.78));color:var(--shd-win-ink,#eafff6);',
      'background:var(--shd-win-glass,linear-gradient(150deg,rgba(0,229,160,.12),rgba(4,10,16,.92)));',
      'box-shadow:0 0 18px rgba(0,229,160,.20),inset 0 1px 0 rgba(255,212,94,.28);',
      'font:700 15px/1 Rajdhani,system-ui,sans-serif;letter-spacing:.05em}',
      '#weaponCustomizerBtn .wcu-mark{color:var(--shd-win-gold,#ffd45e)}',
      '#weaponCustomizerBtn:focus-visible{outline:3px solid var(--shd-win-gold,#ffd45e);outline-offset:2px}',
      '.wcu-overlay{position:fixed;inset:0;z-index:9600;display:flex;align-items:center;justify-content:center;',
      'padding:12px;box-sizing:border-box;background:rgba(2,6,10,.66);backdrop-filter:blur(5px)}',
      '.wcu-window{width:min(680px,96vw);max-height:94dvh;overflow:auto;padding:18px 22px 14px;box-sizing:border-box;',
      'font:500 16px/1.5 Rajdhani,system-ui,sans-serif}',
      '.wcu-head{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}',
      '.wcu-title{margin:0;font:800 23px/1.2 Rajdhani,system-ui,sans-serif;letter-spacing:.03em;color:var(--shd-win-ink,#eafff6)}',
      '.wcu-sub{margin:3px 0 0;font-size:15px;color:var(--shd-win-muted,#a9c8ba)}',
      '.wcu-close{min-height:44px;padding:0 16px;border-radius:12px;cursor:pointer;flex:none;',
      'border:2px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));background:rgba(4,12,16,.55);',
      'color:var(--shd-win-ink,#eafff6);font:700 15px Rajdhani,system-ui,sans-serif}',
      '.wcu-sec{margin:13px 0 0}',
      '.wcu-sec h3{margin:0 0 7px;font:700 13px/1.3 Rajdhani,system-ui,sans-serif;letter-spacing:.1em;',
      'text-transform:uppercase;color:var(--shd-win-emerald,#00e5a0)}',
      '.wcu-row{display:flex;flex-wrap:wrap;gap:9px}',
      '.wcu-btn{min-height:46px;padding:7px 15px;border-radius:13px;cursor:pointer;text-align:left;',
      'border:2px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));background:rgba(4,12,16,.55);',
      'color:var(--shd-win-ink,#eafff6);font:600 16px/1.25 Rajdhani,system-ui,sans-serif}',
      '.wcu-btn small{display:block;font-size:13px;font-weight:500;color:var(--shd-win-muted,#a9c8ba)}',
      '.wcu-btn[aria-pressed="true"]{border-color:var(--shd-win-gold,#ffd45e);',
      'box-shadow:0 0 0 1px var(--shd-win-gold,#ffd45e),0 0 16px rgba(255,212,94,.30);background:rgba(255,212,94,.08)}',
      '.wcu-btn:focus-visible,.wcu-close:focus-visible,.wcu-apply:focus-visible{outline:3px solid var(--shd-win-gold,#ffd45e);outline-offset:2px}',
      '.wcu-swatch{display:inline-block;width:14px;height:14px;border-radius:4px;margin-right:8px;vertical-align:-2px;',
      'border:1px solid rgba(255,255,255,.35)}',
      '.wcu-read{margin:13px 0 0;padding:11px 16px;border-radius:14px;',
      'border:1px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));background:rgba(4,12,16,.45)}',
      '.wcu-read h3{margin:0 0 7px;font:700 13px/1.3 Rajdhani,system-ui,sans-serif;letter-spacing:.1em;',
      'text-transform:uppercase;color:var(--shd-win-emerald,#00e5a0)}',
      '.wcu-read p{margin:4px 0;font-size:16px;color:var(--shd-win-ink,#eafff6)}',
      '.wcu-chips{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}',
      '.wcu-chip{padding:5px 11px;border-radius:999px;font:700 13.5px Rajdhani,system-ui,sans-serif;',
      'border:1px solid var(--shd-win-emerald-soft,rgba(0,229,160,.34));color:var(--shd-win-ink,#eafff6);background:rgba(0,229,160,.08)}',
      '.wcu-foot{display:flex;align-items:center;gap:14px;margin:14px 0 2px;flex-wrap:wrap}',
      '.wcu-apply{min-height:52px;padding:0 24px;border-radius:14px;cursor:pointer;border:2px solid var(--shd-win-gold,#ffd45e);',
      'background:var(--shd-win-gold,#ffd45e);color:#1a1405;font:800 17px Rajdhani,system-ui,sans-serif;letter-spacing:.03em}',
      '.wcu-note{font-size:14px;color:var(--shd-win-muted,#a9c8ba)}',
      '@media (max-width:700px){.wcu-window{width:97vw;padding:18px 16px 14px}.wcu-title{font-size:21px}',
      '.wcu-btn{flex:1 1 44%}.wcu-apply{width:100%}}',
      '@media (prefers-reduced-motion:reduce){.wcu-btn,.wcu-apply,.wcu-close{transition:none}}'
    ].join('');
    document.head.appendChild(st);
  }

  function chipsFor(s) {
    var chips = [];
    if (s.status && s.status.type === 'freeze') chips.push('Freezes for 1 second');
    if (s.status && s.status.type === 'burn') chips.push('Burn read: ' + s.status.seconds + ' seconds');
    if (s.status && s.status.type === 'plasma') chips.push('Fires plasma bolts');
    var rec = Math.round((s.recoveryMul - 1) * 100);
    if (rec > 0) chips.push('Reset +' + rec + '%');
    if (rec < 0) chips.push('Reset ' + rec + '%');
    var chg = Math.round((s.chargeMul - 1) * 100);
    if (chg > 0) chips.push('Charge +' + chg + '%');
    var reach = Math.round((s.reach - 1) * 100);
    if (reach > 0) chips.push('Reach +' + reach + '%');
    if (reach < 0) chips.push('Reach ' + reach + '%');
    return chips;
  }

  function optionRow(label, options, key, subFor) {
    var sec = el('section', 'wcu-sec');
    sec.appendChild(el('h3', null, label));
    var row = el('div', 'wcu-row'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label);
    options.forEach(function (o) {
      var val = key === 'color' ? o.hex : o.id;
      var b = el('button', 'wcu-btn'); b.type = 'button';
      b.setAttribute('aria-pressed', draft[key] === val ? 'true' : 'false');
      b.dataset.key = key; b.dataset.val = val;
      if (key === 'color') {
        var sw = el('span', 'wcu-swatch'); sw.style.background = o.hex; sw.setAttribute('aria-hidden', 'true');
        b.appendChild(sw); b.appendChild(document.createTextNode(o.name));
      } else {
        b.appendChild(document.createTextNode(o.name));
        var sub = subFor ? subFor(o) : null;
        if (sub) b.appendChild(el('small', null, sub));
      }
      b.addEventListener('click', function () { draft[key] = val; applyDraft(); render(); });
      row.appendChild(b);
    });
    sec.appendChild(row);
    return sec;
  }

  function render() {
    if (!win) return;
    var c = C(), s = c.stats(draft);
    var sig = c.signatureFor(agent);
    var focusKey = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.key : null;
    var focusVal = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.val : null;
    win.textContent = '';

    var head = el('div', 'wcu-head');
    var titles = el('div');
    titles.appendChild(el('h2', 'wcu-title', 'Customize your weapon'));
    titles.appendChild(el('p', 'wcu-sub',
      (agent ? agent.toUpperCase() : 'Your agent') + (sig ? ' · ' + sig.weapon : '') +
      ' — changes preview on your weapon right away.'));
    head.appendChild(titles);
    var closeBtn = el('button', 'wcu-close', 'Close'); closeBtn.type = 'button';
    closeBtn.addEventListener('click', function () { close(true); });
    head.appendChild(closeBtn);
    win.appendChild(head);

    win.appendChild(optionRow('Style',
      Object.keys(c.STYLES).map(function (k) { return c.STYLES[k]; }), 'style',
      function (o) { return o.id === 'ice' ? 'Freezes for 1 second' : o.id === 'fire' ? 'Leaves a burn read' : o.id === 'plasma' ? 'Fires plasma bolts' : 'No elemental effect'; }));
    win.appendChild(optionRow('Blade length',
      Object.keys(c.LENGTHS).map(function (k) { return c.LENGTHS[k]; }), 'length',
      function (o) { return o.id === 'long' ? 'Farther reach, slower reset' : o.id === 'short' ? 'Quicker reset, less reach' : 'Balanced'; }));
    win.appendChild(optionRow('Plasma bolts',
      Object.keys(c.PROJECTILES).map(function (k) { return c.PROJECTILES[k]; }), 'projectile',
      function (o) { return o.id === 'big' ? 'Bigger, slower' : o.id === 'small' ? 'Smaller, faster' : 'Balanced'; }));
    win.appendChild(optionRow('Colour', c.COLORS, 'color', null));

    var read = el('div', 'wcu-read'); read.setAttribute('aria-live', 'polite');
    read.appendChild(el('h3', null, 'What changes'));
    c.describe(draft).forEach(function (line) { read.appendChild(el('p', null, line)); });
    var chips = el('div', 'wcu-chips');
    chipsFor(s).forEach(function (t) { chips.appendChild(el('span', 'wcu-chip', t)); });
    if (chips.childNodes.length) read.appendChild(chips);
    win.appendChild(read);

    var foot = el('div', 'wcu-foot');
    var apply = el('button', 'wcu-apply', 'Use this look'); apply.type = 'button';
    apply.addEventListener('click', function () {
      var map = store(); map[agent] = c.normalize(draft); saveStore(map);
      saved = c.normalize(draft); applyDraft();
      if (host && host.onApply) { try { host.onApply(agent, c.normalize(draft), c.stats(draft)); } catch (e) {} }
      close(false);
    });
    foot.appendChild(apply);
    foot.appendChild(el('span', 'wcu-note', 'Closing without saving puts your saved look back.'));
    win.appendChild(foot);

    if (focusKey) {
      var again = win.querySelector('[data-key="' + focusKey + '"][data-val="' + focusVal + '"]');
      if (again) again.focus();
    }
  }

  function focusables() {
    return Array.prototype.slice.call(win.querySelectorAll('button')).filter(function (b) { return !b.disabled; });
  }
  function onKey(e) {
    if (!overlay) return;
    if (e.code === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.code === 'Tab') {
      var f = focusables(); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    var b = document.activeElement;
    if (!b || !b.dataset || !b.dataset.key) return;
    if (e.code !== 'ArrowRight' && e.code !== 'ArrowLeft' && e.code !== 'ArrowDown' && e.code !== 'ArrowUp') return;
    var group = Array.prototype.slice.call(win.querySelectorAll('[data-key="' + b.dataset.key + '"]'));
    var i = group.indexOf(b); if (i < 0) return;
    e.preventDefault();
    var next = (e.code === 'ArrowRight' || e.code === 'ArrowDown') ? group[(i + 1) % group.length] : group[(i - 1 + group.length) % group.length];
    next.focus();
  }

  function open(a) {
    if (typeof document === 'undefined' || !C()) return false;
    ensureStyle();
    agent = String(a || (host && host.getAgent ? host.getAgent() : '') || '').toLowerCase();
    saved = savedFor(agent);
    draft = C().normalize(saved);
    lastFocus = document.activeElement;
    close(false, true);
    overlay = el('div', 'wcu-overlay');
    win = el('div', 'shd-window wcu-window');
    win.id = 'weaponCustomizerPanel';
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-modal', 'true');
    win.setAttribute('aria-label', 'Customize your weapon');
    overlay.appendChild(win);
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(true); });
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey, true);
    render();
    var first = win.querySelector('[data-key="style"][aria-pressed="true"]') || focusables()[0];
    if (first) first.focus();
    return true;
  }

  function close(revert, silent) {
    if (!overlay) return;
    document.removeEventListener('keydown', onKey, true);
    if (revert && saved) { draft = C().normalize(saved); applyDraft(); }
    overlay.remove(); overlay = null; win = null;
    if (!silent && lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function mount(opts) {
    if (typeof document === 'undefined') return null;
    host = opts || {};
    ensureStyle();
    if (!launcher) {
      launcher = el('button'); launcher.type = 'button'; launcher.id = 'weaponCustomizerBtn';
      launcher.setAttribute('aria-label', 'Customize your weapon');
      launcher.appendChild(diamond());
      launcher.appendChild(document.createTextNode('Weapon'));
      launcher.addEventListener('click', function () { overlay ? close(true) : open(); });
      document.body.appendChild(launcher);
    }
    return { open: open, close: function () { close(true); } };
  }

  root.WorldWeaponCustomizerUI = {
    mount: mount, open: open,
    close: function () { close(true); },
    toggle: function () { overlay ? close(true) : open(); },
    isOpen: function () { return !!overlay; },
    applySaved: applySaved,
    savedFor: savedFor,
    current: function () { return draft ? C().normalize(draft) : null; }
  };
  root.__openWeaponCustomizer = function () { return open(); };
})(typeof window !== 'undefined' ? window : globalThis);
