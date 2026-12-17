/* horizontal-band — converts the band's vertical scroll travel into
   sideways motion of the card rail, with a progress readout. */
(function () {
  'use strict';

  function init(section) {
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    var view = section.querySelector('.shb-view');
    var track = section.querySelector('.shb-track');
    var bar = section.querySelector('.shb-progress i');
    if (!view || !track) return;

    var maxShift = 0;
    function measure() {
      maxShift = Math.max(0, track.scrollWidth - view.clientWidth);
      section.style.height = 'calc(100vh + ' + maxShift + 'px)';
    }
    section.classList.add('live');
    measure();

    var ticking = false;
    function update() {
      ticking = false;
      var r = section.getBoundingClientRect();
      var travel = section.offsetHeight - window.innerHeight;
      if (travel <= 0) return;
      var p = Math.max(0, Math.min(1, -r.top / travel));
      track.style.transform = 'translateX(' + (-p * maxShift).toFixed(1) + 'px)';
      if (bar) bar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    }
    function onScroll() {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', function () { measure(); onScroll(); });
    update();
  }

  function auto() {
    var nodes = document.querySelectorAll('.shui-horizontal-band');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
