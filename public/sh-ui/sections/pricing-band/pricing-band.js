/* pricing-band — billing-period toggle re-counts the tier prices in place;
   reveal stagger is armed here, styled in pricing-band.css. */
(function () {
  'use strict';

  function init(section) {
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced || !('IntersectionObserver' in window)) {
      section.classList.add('in');
    } else {
      var io = new IntersectionObserver(function (entries) {
        if (entries[0].isIntersecting) {
          section.classList.add('in');
          io.disconnect();
        }
      }, { threshold: 0.2 });
      io.observe(section);
    }

    var buttons = section.querySelectorAll('[data-spb-period]');
    var amounts = section.querySelectorAll('.spb-price .amt');
    function setPeriod(period) {
      for (var i = 0; i < buttons.length; i++) {
        var on = buttons[i].getAttribute('data-spb-period') === period;
        buttons[i].classList.toggle('on', on);
        buttons[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (var j = 0; j < amounts.length; j++) {
        var next = amounts[j].getAttribute('data-' + period);
        if (next && amounts[j].textContent !== next) {
          amounts[j].textContent = next;
          if (!reduced) {
            amounts[j].classList.remove('tick');
            void amounts[j].offsetWidth;
            amounts[j].classList.add('tick');
          }
        }
      }
    }
    for (var k = 0; k < buttons.length; k++) {
      buttons[k].addEventListener('click', function () {
        setPeriod(this.getAttribute('data-spb-period'));
      });
    }
  }

  function auto() {
    var nodes = document.querySelectorAll('.shui-pricing-band');
    for (var i = 0; i < nodes.length; i++) init(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();
})();
