/* testimonial-wall — arms the staggered rise when the wall enters view.
   All styling lives in testimonial-wall.css. */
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
    }, { threshold: 0.15 });
    io.observe(section);
  }

  function auto() {
    var nodes = document.querySelectorAll('.shui-testimonial-wall');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
