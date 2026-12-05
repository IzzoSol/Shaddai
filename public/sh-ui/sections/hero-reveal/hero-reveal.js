/* hero-reveal — reveal on entry + gentle parallax on the glow layer.
   Add class hooks only; all styling lives in hero-reveal.css. */
(function () {
  'use strict';

  function init(section) {
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !('IntersectionObserver' in window)) {
      section.classList.add('in');
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) {
        section.classList.add('in');
        io.disconnect();
      }
    }, { threshold: 0.25 });
    io.observe(section);

    var glow = section.querySelector('.shr-glow');
    if (!glow) return;
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        var r = section.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) return;
        var shift = Math.max(-60, Math.min(60, -r.top * 0.14));
        glow.style.transform = 'translateX(-50%) translateY(' + shift.toFixed(1) + 'px)';
      });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  function auto() {
    var nodes = document.querySelectorAll('.shui-hero-reveal');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
