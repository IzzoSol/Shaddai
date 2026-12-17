/* Organized themes (Izzo, 2026-12-06 18:12 EST): Classic, Shaddai,
   Neon — each theme applies its matching emoji set together.
   Classic  -> style classic + Set C Classic Terminal
   Shaddai  -> style neon2  + Set B Deep Shaddai (approved),
               reference-style set as the alternate
   Neon     -> style neon   + neon medallion set (reference craft,
               per-button neon hues)
   Persisted in localStorage; top tabs/buttons only. */
(function () {
  'use strict';
  var THEMES = {
    classic: { name: 'Classic', style: 'classic', set: 'C' },
    shaddai: { name: 'Shaddai', style: 'neon2', set: 'B' },
    neon: { name: 'Neon', style: 'neon', set: 'N' }
  };
  function normTheme(v) { return THEMES[v] ? v : 'shaddai'; }
  function currentTheme() {
    try { return normTheme(localStorage.getItem('shaddai.theme')); } catch (e) { return 'shaddai'; }
  }
  function shaddaiAlt() {
    try { return localStorage.getItem('shaddai.shaddaiAlt') === 'R' ? 'R' : 'B'; } catch (e) { return 'B'; }
  }
  function setFor(theme) {
    if (theme === 'shaddai') return shaddaiAlt();
    return THEMES[theme].set;
  }
  function applySet(set) {
    if (set === 'R' || set === 'N') {
      return typeof window.shdApplyEmojiReferenceSet === 'function' ? window.shdApplyEmojiReferenceSet(set) : 0;
    }
    return typeof window.shdApplyEmojiSet === 'function' ? window.shdApplyEmojiSet(set) : 0;
  }
  function syncUi(theme) {
    document.querySelectorAll('[data-sh-theme-opt]').forEach(function (el) {
      var on = el.getAttribute('data-sh-theme-opt') === theme;
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var alt = shaddaiAlt();
    document.querySelectorAll('[data-sh-shaddai-alt]').forEach(function (el) {
      var on = el.getAttribute('data-sh-shaddai-alt') === alt;
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  function applyTheme(v) {
    v = normTheme(v);
    try { localStorage.setItem('shaddai.theme', v); } catch (e) {}
    document.documentElement.setAttribute('data-sh-theme', v);
    if (typeof window.shdSetStyle === 'function') window.shdSetStyle(THEMES[v].style);
    var n = applySet(setFor(v));
    syncUi(v);
    return n;
  }
  /* Six top-button treatments for Izzo to choose from (2026-12-06
     18:28 EST): S1–S3 Shaddai, N1–N3 Neon. Preview only — setting a
     variant here locks no winner and persists nothing. */
  var TOP_VARIANTS = {
    s1: 'Medallion Pill', s2: 'Temple Arch', s3: 'Lantern Rail',
    n1: 'HUD Capsule', n2: 'Circuit Tabs', n3: 'Orbit Rail'
  };
  function setTopVariant(variant) {
    if (!TOP_VARIANTS[variant]) return false;
    document.documentElement.setAttribute('data-sh-top-variant', variant);
    return true;
  }
  function setShaddaiAlt(alt) {
    alt = alt === 'R' ? 'R' : 'B';
    try { localStorage.setItem('shaddai.shaddaiAlt', alt); } catch (e) {}
    if (currentTheme() === 'shaddai') applySet(alt);
    syncUi(currentTheme());
    return alt;
  }
  var api = { THEMES: THEMES, TOP_VARIANTS: TOP_VARIANTS, applyTheme: applyTheme, setShaddaiAlt: setShaddaiAlt, setTopVariant: setTopVariant, currentTheme: currentTheme, setFor: setFor };
  if (typeof window !== 'undefined') {
    window.shdThemes = api;
    window.shdSetTheme = applyTheme;
    window.shdSetShaddaiAlt = setShaddaiAlt;
    window.shdSetTopVariant = setTopVariant;
    function boot() { applyTheme(currentTheme()); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 1000); });
    else setTimeout(boot, 1000);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
