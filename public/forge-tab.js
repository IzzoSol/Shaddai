/* ============================================================================
   forge-tab.js — Forge tools header only.
   ----------------------------------------------------------------------------
   The old model/agent picker was removed: the user gets all agents, so the
   Forge does not ask for an agent pick. This file only adds the prominent
   tools header + filter over #ofSkills in the legacy operator Forge.
   ============================================================================ */
(function () {
  'use strict';

  var BUILT_FLAG = 'data-ftx-built';

  // Internal world-model default for legacy operative records. It is not a
  // user choice and no picker writes it.
  window.SHADDAI_FORGE_MODEL = 'SHADDAI';

  function build(forge) {
    try {
      if (!forge || forge.getAttribute(BUILT_FLAG)) return;
      forge.setAttribute(BUILT_FLAG, '1');

      var skills = forge.querySelector('#ofSkills');
      if (skills && !forge.querySelector('.ftx-tools-hd')) {
        var toolsHd = document.createElement('div');
        toolsHd.className = 'ftx-tools-hd';
        toolsHd.innerHTML =
          '<span class="ftx-tools-title">TOOLS</span>' +
          '<span class="ftx-tools-hint">all agents included — equip skills, each adds compute load</span>' +
          '<input class="ftx-tools-search" type="text" placeholder="filter tools…" ' +
                 'aria-label="filter tools" spellcheck="false">';
        if (skills.parentNode) skills.parentNode.insertBefore(toolsHd, skills);

        var search = toolsHd.querySelector('.ftx-tools-search');
        if (search) {
          search.addEventListener('input', function () {
            try {
              var q = (search.value || '').trim().toLowerCase();
              var chips = skills.querySelectorAll('.of-chip');
              for (var i = 0; i < chips.length; i++) {
                var txt = (chips[i].textContent || '').toLowerCase();
                chips[i].style.display = (!q || txt.indexOf(q) !== -1) ? '' : 'none';
              }
            } catch (e) {}
          });
        }

        toolsHd.querySelector('.ftx-tools-title').addEventListener('click', function () {
          try { skills.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
        });
      }
    } catch (e) { /* swallow — must never break the page */ }
  }

  function boot() {
    try {
      var forge = document.getElementById('operatorForge');
      if (forge) { build(forge); return; }
      var tries = 0;
      var t = setInterval(function () {
        tries++;
        var f = document.getElementById('operatorForge');
        if (f) { build(f); clearInterval(t); }
        else if (tries > 50) { clearInterval(t); }
      }, 100);
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
