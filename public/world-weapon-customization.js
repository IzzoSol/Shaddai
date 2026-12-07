/* world-weapon-customization.js — one customization system for blades and items (2026-11-30).
 * Israel: "fire style or ice makes them freeze for a second, longer blade faster,
 * plasma bullets or bigger and slow, customizations of colors".
 *
 * Rules of the system (test-enforced):
 *  - Every gain pairs with a cost. No free power: powerIndex() stays inside its cap
 *    for every combination of style + length + projectile size.
 *  - Ice freezes for exactly 1 second. Fire leaves a burn read (status only — the
 *    combat core owns every damage number; this file carries none).
 *  - A longer blade reaches farther and its tip moves faster, but it recovers
 *    slower and sweeps a narrower arc.
 *  - Bigger plasma projectiles travel slower; smaller ones travel faster.
 *  - Colour is cosmetic only: changing colour never changes a stat.
 *  - Upgrade gating and pricing are PROPOSAL — nothing here sets a Sparks price.
 *
 *   var c = WorldWeaponCustomization.normalize({ style:'ice', length:'long', projectile:'big', color:'#7de8ff' });
 *   WorldWeaponCustomization.stats(c)        -> derived multipliers + status spec
 *   WorldWeaponCustomization.describe(c)     -> plain-words gain/cost lines for the UI
 *   WorldWeaponCustomization.applyToWeapon(weapon, c)  -> recolour + store the spec
 *   WorldWeaponCustomization.createCustomizer({ mount, initial, onApply }) -> plain UI panel
 */
(function (root) {
  'use strict';

  var STYLES = {
    base: {
      id: 'base', name: 'Plain', status: null,
      recoveryMul: 1, chargeMul: 1, statusFactor: 1,
      gain: 'No elemental effect.', cost: 'No drawback either.'
    },
    fire: {
      id: 'fire', name: 'Fire', status: { type: 'burn', seconds: 2, ticks: 4, read: 'ember ticks' },
      recoveryMul: 1.1, chargeMul: 1, statusFactor: 1.08,
      gain: 'Hits leave a burn read for 2 seconds.', cost: 'The weapon needs 10% longer to reset after each swing.'
    },
    ice: {
      id: 'ice', name: 'Ice', status: { type: 'freeze', seconds: 1, read: 'frozen solid' },
      recoveryMul: 1.15, chargeMul: 1, statusFactor: 1.15,
      gain: 'Hits freeze the target for 1 second.', cost: 'The weapon needs 15% longer to reset after each swing.'
    },
    plasma: {
      id: 'plasma', name: 'Plasma', status: { type: 'plasma', seconds: 0, read: 'energy bolts' },
      recoveryMul: 1, chargeMul: 1.2, statusFactor: 1.1,
      gain: 'The weapon can fire plasma bolts.', cost: 'Bolts need 20% longer to charge.'
    }
  };

  var LENGTHS = {
    short:    { id: 'short',    name: 'Short',    length: 0.85 },
    standard: { id: 'standard', name: 'Standard', length: 1 },
    long:     { id: 'long',     name: 'Long',     length: 1.2 }
  };

  var PROJECTILES = {
    small:    { id: 'small',    name: 'Small bolts',    size: 0.7, speed: 1.35 },
    standard: { id: 'standard', name: 'Standard bolts', size: 1,   speed: 1 },
    big:      { id: 'big',      name: 'Big bolts',      size: 1.5, speed: 0.7 }
  };

  var COLORS = [
    { id: 'cyan', name: 'Cyan', hex: '#19f0ff' },
    { id: 'emerald', name: 'Emerald', hex: '#3dff6e' },
    { id: 'violet', name: 'Violet', hex: '#b05cff' },
    { id: 'ember', name: 'Ember', hex: '#ff7a1a' },
    { id: 'ice', name: 'Ice blue', hex: '#7de8ff' },
    { id: 'gold', name: 'Gold', hex: '#e8c45c' },
    { id: 'rose', name: 'Rose', hex: '#ff6bd5' }
  ];

  // Signature seams: the council signature weapons plug into this same system.
  // Turtle's shape forms mirror the plasma forms built in world-weapons.js.
  var SIGNATURES = {
    zerox:  { agent: 'zerox',  weapon: 'blade', forms: ['blade'], defaultStyle: 'plasma', defaultColor: '#19f0ff' },
    nexus:  { agent: 'nexus',  weapon: 'laser gun', forms: ['laser gun'], defaultStyle: 'plasma', defaultColor: '#19e6d0' },
    turtle: { agent: 'turtle', weapon: 'plasma flail', forms: ['flail', 'blade', 'shield', 'whip'], defaultStyle: 'plasma', defaultColor: '#3dff6e' },
    oracle: { agent: 'oracle', weapon: 'staff', forms: ['staff'], defaultStyle: 'plasma', defaultColor: '#b05cff' },
    quill:  { agent: 'quill',  weapon: 'book and quill feather', forms: ['book', 'feather'], defaultStyle: 'plasma', defaultColor: '#3f7bff' },
    shaddai:{ agent: 'shaddai', weapon: 'energy', forms: ['palm-blast', 'shockwave', 'elemental-burst'], defaultStyle: 'plasma', defaultColor: '#00ff9c' },
    // Forge archetypes (PROPOSAL loadouts): same system, palette-matched defaults so a
    // player with nothing saved keeps the built look; defaultStyle 'base' invents no status.
    'forge-vanguard':    { agent: 'forge-vanguard',    weapon: 'aegis short sword', forms: ['aegis short sword'], defaultStyle: 'base', defaultColor: '#ffc94d' },
    'forge-ghost':       { agent: 'forge-ghost',       weapon: 'phase dagger', forms: ['phase dagger'], defaultStyle: 'base', defaultColor: '#9be7ff' },
    'forge-artisan':     { agent: 'forge-artisan',     weapon: 'forge maul-wrench', forms: ['forge maul-wrench'], defaultStyle: 'base', defaultColor: '#ff8c3a' },
    'forge-oracle':      { agent: 'forge-oracle',      weapon: 'star orb staff', forms: ['star orb staff'], defaultStyle: 'base', defaultColor: '#c99aff' },
    'forge-street-deity':{ agent: 'forge-street-deity',weapon: 'neon chain baton', forms: ['neon chain baton'], defaultStyle: 'base', defaultColor: '#ff4fd8' },
    'forge-gaia-link':   { agent: 'forge-gaia-link',   weapon: 'thorn staff', forms: ['thorn staff'], defaultStyle: 'base', defaultColor: '#6dff8a' },
    'forge-psionic':     { agent: 'forge-psionic',     weapon: 'psi blade', forms: ['psi blade'], defaultStyle: 'base', defaultColor: '#ff6bd5' },
    'forge-harvester':   { agent: 'forge-harvester',   weapon: 'harvest scythe', forms: ['harvest scythe'], defaultStyle: 'base', defaultColor: '#ffd24d' }
  };

  var POWER_CAP = 1.15;

  function validHex(h) { return typeof h === 'string' && /^#[0-9a-fA-F]{6}$/.test(h); }
  function hexToInt(h) { return parseInt(h.slice(1), 16); }
  // 2026-12-06: table lookups must read own entries only — 'constructor' and
  // friends are inherited Object members, and a truthiness lookup kept them,
  // so stats() read NaN recovery / Infinity arc / undefined projectile size
  // from a tampered save and signatureFor threw. Valid ids are own keys and
  // pass through bit-identically.
  function own(table, key) { return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined; }

  function normalize(input) {
    input = input || {};
    var style = own(STYLES, input.style) ? input.style : 'base';
    var length = own(LENGTHS, input.length) ? input.length : 'standard';
    var projectile = own(PROJECTILES, input.projectile) ? input.projectile : 'standard';
    var color = validHex(input.color) ? input.color.toLowerCase() : '#19f0ff';
    var form = typeof input.form === 'string' ? input.form : null;
    return { style: style, length: length, projectile: projectile, color: color, form: form };
  }

  function stats(input) {
    var c = normalize(input);
    var st = STYLES[c.style], ln = LENGTHS[c.length], pj = PROJECTILES[c.projectile];
    var reach = ln.length;
    var tipSpeed = ln.length;                          // longer blade = faster tip (Israel)
    var lengthRecovery = 1 + (ln.length - 1) * 0.5;    // ...but slower to reset
    var arcWidth = 1 / ln.length;                      // ...and a narrower sweep
    var recovery = lengthRecovery * st.recoveryMul;
    var power = (reach * tipSpeed * arcWidth / recovery) * (st.statusFactor / st.chargeMul);
    return {
      style: c.style, length: c.length, projectile: c.projectile, color: c.color, form: c.form,
      reach: reach, tipSpeed: tipSpeed, arcWidth: arcWidth,
      recoveryMul: recovery, chargeMul: st.chargeMul,
      projectileSize: pj.size, projectileSpeed: pj.speed,
      status: st.status ? { type: st.status.type, seconds: st.status.seconds, ticks: st.status.ticks || 0, read: st.status.read } : null,
      freezeSeconds: st.status && st.status.type === 'freeze' ? st.status.seconds : 0,
      powerIndex: power
    };
  }

  function pct(v) { return Math.round(Math.abs(v - 1) * 100); }

  function describe(input) {
    var c = normalize(input), s = stats(c), st = STYLES[c.style], lines = [];
    lines.push(st.gain);
    lines.push(st.cost);
    if (c.length === 'long') lines.push('Long blade: reaches ' + pct(s.reach) + '% farther and the tip moves faster, but it resets slower and sweeps a narrower arc.');
    else if (c.length === 'short') lines.push('Short blade: resets quicker and sweeps a wider arc, but reaches less far and the tip moves slower.');
    else lines.push('Standard blade length: no reach or reset change.');
    if (c.style === 'plasma') {
      if (c.projectile === 'big') lines.push('Big plasma bolts: larger bolts, but they travel slower.');
      else if (c.projectile === 'small') lines.push('Small plasma bolts: smaller bolts, but they travel faster.');
      else lines.push('Standard plasma bolts: balanced size and speed.');
    }
    lines.push('Colour is looks only. It never changes how the weapon performs.');
    lines.push('Upgrade gating and prices are not set yet.');
    return lines;
  }

  // Recolour a built weapon (world-weapons.js shape) and store the spec on it.
  // Length and projectile values travel as stats for the host; the grip and rig
  // are never rescaled here, so attachments stay correct.
  function applyToWeapon(weapon, input) {
    if (!weapon) return null;
    var c = normalize(input), s = stats(c), col = hexToInt(c.color);
    (weapon.emissiveMats || []).forEach(function (m) {
      if (m.userData && m.userData.emissiveBase) m.userData.emissiveBase.setHex(col);
      if (m.emissive) m.emissive.setHex(col);
    });
    (weapon.glowMats || []).forEach(function (m) { if (m.color) m.color.setHex(col); });
    weapon.customization = c;
    weapon.customStats = s;
    // Signature weapons may mirror the stats into visible form (ZEROX blade length/read);
    // stats remain the source of truth and the grip/rig are never rescaled here.
    if (weapon.applyCustomizationVisual) weapon.applyCustomizationVisual(c, s);
    return s;
  }

  // ── status-on-hit seam (2026-12-01 host wiring) ─────────────────────────────
  // The host calls these at the CONTACT frame (inside its scheduled hit, never
  // on input — realm-combat-timing: hits resolve on arrival). Freeze completes
  // through the existing mobs seam (freezeNearest) with the spec seconds —
  // ice is exactly 1. Burn carries no damage number anywhere in this system:
  // the seam delivers the burn read to the host, which surfaces it through the
  // existing hit-FX read; tick damage stays owned by the combat core.
  // 2026-12-06: status durations/ranges are strict bounded numbers. The caps
  // sit above every real caller (status seconds max 2, ticks max 4, host range
  // max 32 m); huge-finite or coercive tampered values fail closed instead of
  // freezing a mob for 1e308 s or reaching across the realm.
  var STATUS_SECONDS_MAX = 10, STATUS_TICKS_MAX = 100, FREEZE_RANGE_MAX = 64;
  function strictStatusSeconds(v) { return typeof v === 'number' && isFinite(v) && v > 0 && v <= STATUS_SECONDS_MAX ? v : 0; }
  function strictStatusTicks(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= 0 && v <= STATUS_TICKS_MAX ? v : 0; }
  function strictStatusRead(v) { return typeof v === 'string' ? v : ''; }

  function statusOnHit(input) {
    if (!input) return null;
    var s = input.customStats || (input.status !== undefined || input.freezeSeconds !== undefined ? input : null);
    if (!s) s = stats(input.customization || input);
    if (!s) return null;
    // A stats object carries its style: the style table is the source of truth,
    // so a tampered status block heals to the canonical status (ice = 1 s).
    var styled = own(STYLES, s.style);
    if (styled) {
      if (!styled.status) return null;
      return {
        type: styled.status.type, seconds: styled.status.seconds, ticks: styled.status.ticks || 0,
        read: styled.status.read, freezeSeconds: styled.status.type === 'freeze' ? styled.status.seconds : 0
      };
    }
    if (!s.status || typeof s.status.type !== 'string' || !s.status.type) return null;
    var secs = strictStatusSeconds(s.status.seconds);
    var fsecs = s.status.type === 'freeze' ? (strictStatusSeconds(s.freezeSeconds) || secs) : 0;
    return {
      type: s.status.type, seconds: secs, ticks: strictStatusTicks(s.status.ticks),
      read: strictStatusRead(s.status.read), freezeSeconds: fsecs
    };
  }

  function applyStatusOnHit(seams, origin, rangeM, spec) {
    if (!spec || typeof spec.type !== 'string' || !spec.type) return { applied: false, type: null, via: 'none' };
    if (spec.type === 'freeze') {
      var secs = (spec.freezeSeconds !== undefined && spec.freezeSeconds !== 0)
        ? strictStatusSeconds(spec.freezeSeconds) : strictStatusSeconds(spec.seconds);
      if (!secs) {
        return { applied: false, type: 'freeze', seconds: 0, via: 'invalid-seconds' };
      }
      if (!(typeof rangeM === 'number' && isFinite(rangeM) && rangeM > 0 && rangeM <= FREEZE_RANGE_MAX)) {
        return { applied: false, type: 'freeze', seconds: secs, via: 'invalid-range' };
      }
      if (!origin || typeof origin.x !== 'number' || !isFinite(origin.x) || typeof origin.z !== 'number' || !isFinite(origin.z)) {
        return { applied: false, type: 'freeze', seconds: secs, via: 'invalid-origin' };
      }
      if (!seams || typeof seams.freezeNearest !== 'function') {
        return { applied: false, type: 'freeze', seconds: secs, via: 'freezeNearest-missing' };
      }
      var ok = !!seams.freezeNearest(origin, rangeM, secs);
      return { applied: ok, type: 'freeze', seconds: secs, read: strictStatusRead(spec.read), via: 'freezeNearest' };
    }
    if (spec.type === 'burn') {
      return { applied: false, type: 'burn', seconds: strictStatusSeconds(spec.seconds), ticks: strictStatusTicks(spec.ticks), read: strictStatusRead(spec.read), via: 'read-only' };
    }
    return { applied: false, type: spec.type, read: strictStatusRead(spec.read), via: 'read-only' };
  }

  function signatureFor(agent) {
    var sig = own(SIGNATURES, String(agent || '').toLowerCase());
    return sig ? { agent: sig.agent, weapon: sig.weapon, forms: sig.forms.slice(), defaultStyle: sig.defaultStyle, defaultColor: sig.defaultColor } : null;
  }

  function serialize(input) { return JSON.stringify(normalize(input)); }
  function deserialize(text) {
    try { return normalize(JSON.parse(text)); } catch (e) { return normalize(null); }
  }

  // ── plain customization UI (browser only; describe() carries the words) ─────
  function createCustomizer(opts) {
    opts = opts || {};
    if (typeof document === 'undefined' || !opts.mount) return null;
    var current = normalize(opts.initial);
    var panel = document.createElement('div');
    panel.className = 'shd-window weapon-customizer';
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', 'Weapon customization');
    function row(label, options, key) {
      var wrap = document.createElement('div'); wrap.className = 'wc-row';
      var lab = document.createElement('div'); lab.className = 'wc-label'; lab.textContent = label; wrap.appendChild(lab);
      options.forEach(function (o) {
        var val = key === 'color' ? o.hex : o.id;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'wc-btn'; b.textContent = o.name;
        b.setAttribute('aria-pressed', current[key] === val ? 'true' : 'false');
        if (o.hex) b.style.borderColor = o.hex;
        b.addEventListener('click', function () { current[key] = val; render(); });
        wrap.appendChild(b);
      });
      return wrap;
    }
    var read = document.createElement('div'); read.className = 'wc-read'; read.setAttribute('aria-live', 'polite');
    var apply = document.createElement('button'); apply.type = 'button'; apply.className = 'wc-apply'; apply.textContent = 'Apply';
    apply.addEventListener('click', function () { if (opts.onApply) opts.onApply(normalize(current), stats(current)); });
    function render() {
      panel.textContent = '';
      var h = document.createElement('h3'); h.textContent = 'Customize weapon'; panel.appendChild(h);
      panel.appendChild(row('Style', Object.keys(STYLES).map(function (k) { return STYLES[k]; }), 'style'));
      panel.appendChild(row('Blade length', Object.keys(LENGTHS).map(function (k) { return LENGTHS[k]; }), 'length'));
      panel.appendChild(row('Plasma bolts', Object.keys(PROJECTILES).map(function (k) { return PROJECTILES[k]; }), 'projectile'));
      panel.appendChild(row('Colour', COLORS, 'color'));
      read.textContent = '';
      describe(current).forEach(function (line) { var p = document.createElement('p'); p.textContent = line; read.appendChild(p); });
      panel.appendChild(read); panel.appendChild(apply);
    }
    render();
    opts.mount.appendChild(panel);
    return { panel: panel, value: function () { return normalize(current); }, set: function (v) { current = normalize(v); render(); } };
  }

  root.WorldWeaponCustomization = {
    STYLES: STYLES, LENGTHS: LENGTHS, PROJECTILES: PROJECTILES, COLORS: COLORS,
    SIGNATURES: SIGNATURES, POWER_CAP: POWER_CAP,
    normalize: normalize, stats: stats, describe: describe,
    applyToWeapon: applyToWeapon, signatureFor: signatureFor,
    statusOnHit: statusOnHit, applyStatusOnHit: applyStatusOnHit,
    serialize: serialize, deserialize: deserialize, createCustomizer: createCustomizer
  };
})(typeof window !== 'undefined' ? window : globalThis);
