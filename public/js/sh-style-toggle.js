/* Dashboard style look-option toggle (PROPOSAL, 2026-12-06).
   Styles: neon (default, current), neon2, refined, classic.
   ?style=<name> selects; choice persists in localStorage 'shaddai.style'.
   window.shdSetStyle(v) switches live and syncs the Settings picker.
   Also syncs the Tabs left/right popover selected state and labels the
   top-bar mover "Tabs" under neon2/classic (it read "Dock" before). */
(function () {
  var STYLES = ['neon', 'neon2', 'refined', 'classic'];
  function norm(v) { return STYLES.indexOf(v) !== -1 ? v : 'neon'; }
  function current() {
    try { return norm(new URLSearchParams(location.search).get('style') || localStorage.getItem('shaddai.style')); }
    catch (e) { return 'neon'; }
  }
  function apply(v) {
    v = norm(v);
    if (v === 'neon') document.documentElement.removeAttribute('data-sh-style');
    else document.documentElement.setAttribute('data-sh-style', v);
    try { localStorage.setItem('shaddai.style', v); } catch (e) {}
    syncUi(v);
    return v;
  }
  function syncUi(v) {
    v = v || current();
    try {
      document.querySelectorAll('[data-sh-style-opt]').forEach(function (el) {
        var on = el.getAttribute('data-sh-style-opt') === v;
        el.classList.toggle('on', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      var lbl = document.getElementById('tbNavMoverLabel');
      if (lbl) lbl.textContent = (v === 'neon2' || v === 'classic') ? 'Tabs' : 'Dock';
      var hd = document.getElementById('tbNavMoverHd');
      if (hd) hd.textContent = (v === 'neon2' || v === 'classic') ? 'TABS POSITION' : 'DOCK TABS';
      syncNavPop();
    } catch (e) {}
  }
  function syncNavPop() {
    try {
      var pos = document.body && document.body.classList.contains('ly-sb-right') ? 'right' : 'left';
      document.querySelectorAll('#tbNavMoverPop [data-navpos]').forEach(function (el) {
        var on = el.getAttribute('data-navpos') === pos;
        el.classList.toggle('on', on);
        el.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    } catch (e) {}
  }
  try {
    var q = new URLSearchParams(location.search).get('style');
    if (q && STYLES.indexOf(q) !== -1) localStorage.setItem('shaddai.style', q);
    var s = current();
    if (s !== 'neon') document.documentElement.setAttribute('data-sh-style', s);
    window.shdSetStyle = function (v) { return apply(v); };
    window.shdGetStyle = function () { return current(); };
    function boot() {
      syncUi(current());
      document.querySelectorAll('#tbNavMoverPop [data-navpos]').forEach(function (el) {
        el.addEventListener('click', function () { setTimeout(syncNavPop, 30); });
      });
      /* Keep the popover's selected state truthful however the rail moved. */
      if (typeof window.setNavPos === 'function' && !window.setNavPos._shdWrapped) {
        var origSet = window.setNavPos;
        window.setNavPos = function (p) { var r = origSet(p); syncNavPop(); return r; };
        window.setNavPos._shdWrapped = true;
      }
      if (typeof window.toggleNavMoverPop === 'function' && !window.toggleNavMoverPop._shdWrapped) {
        var origTog = window.toggleNavMoverPop;
        window.toggleNavMoverPop = function (e) { var r = origTog(e); syncNavPop(); return r; };
        window.toggleNavMoverPop._shdWrapped = true;
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  } catch (e) { /* look option only; never break boot */ }
})();
