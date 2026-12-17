/* footer-band — keeps the year current and wires the back-to-top control.
   Smooth scrolling only when the user has not asked for reduced motion. */
(function () {
  'use strict';

  function init(footer) {
    var year = footer.querySelector('[data-sfb-year]');
    if (year) year.textContent = String(new Date().getFullYear());

    var top = footer.querySelector('[data-sfb-top]');
    if (top) {
      top.addEventListener('click', function () {
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      });
    }
  }

  function auto() {
    var nodes = document.querySelectorAll('.shui-footer-band');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
