/* Media consolidation (local dashboard work, 2026-12-06) — not live.
   Izzo: "Consolidate VTuber and AI influencer into media" (supersedes the
   2026-12-04 keep-separate direction). VTuber Studio and AI Influencer
   live inside Media as sections; showView('vtuber') / showView('influencer')
   route to Media and open the right section (see showView in index.html).
   Both creation flows are untouched — only their home moved. */
(function () {
  'use strict';

  var SECTIONS = { home: 1, vtuber: 1, influencer: 1 };

  /* The legacy Media markup closes early in the browser parser, so the
     studio sections (authored at the end of Media in index.html) can land
     as siblings of #mediaView. Relocate them inside Media at runtime so
     the sections truly live in their new home on every parse. */
  function relocateStudios() {
    var view = document.getElementById('mediaView');
    if (!view) return;
    ['vtuberView', 'influencerView'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.parentElement !== view) view.appendChild(el);
    });
  }

  function mediaOpenSection(section) {
    if (!SECTIONS[section]) section = 'home';
    var view = document.getElementById('mediaView');
    if (!view) return section;
    relocateStudios();
    view.setAttribute('data-media-section', section);
    view.querySelectorAll('[data-media-sec-btn]').forEach(function (btn) {
      var on = btn.getAttribute('data-media-sec-btn') === section;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (section === 'influencer' && typeof window.influencerLoad === 'function') {
      try { window.influencerLoad(); } catch (e) {}
    }
    view.scrollTop = 0;
    return section;
  }

  /* Section-bar and studio-card emojis follow the curated emoji map so
     Media reads the same on every surface. */
  function syncEmojis() {
    var map = window.shdEmojiMap || {};
    document.querySelectorAll('[data-media-emoji]').forEach(function (el) {
      var emoji = map[el.getAttribute('data-media-emoji')];
      if (emoji) el.textContent = emoji;
    });
  }

  window.mediaOpenSection = mediaOpenSection;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { relocateStudios(); syncEmojis(); mediaOpenSection('home'); });
  } else {
    relocateStudios(); syncEmojis(); mediaOpenSection('home');
  }
  setTimeout(syncEmojis, 800);
})();
