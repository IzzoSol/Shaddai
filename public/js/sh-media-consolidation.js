/* Media consolidation (2026-12-06; label corrected 2026-12-16 polish pass).
   Izzo: "Consolidate VTuber and AI influencer into media" (supersedes the
   2026-12-04 keep-separate direction). VTuber Studio and AI Influencer
   live inside Media as sections; showView('vtuber') / showView('influencer')
   route to Media and open the right section (see showView in index.html).
   Both creation flows are untouched — only their home moved.
   State: wired in index.html (css+js linked) in this held-local checkout;
   NOT pushed/live until Izzo approves. The studio sections are still
   authored as siblings of #mediaView, so relocateStudios() below is
   load-bearing until the index.html nesting fix is approved and landed. */
(function () {
  'use strict';

  var SECTIONS = { home: 1, vtuber: 1, influencer: 1 };

  /* The studio sections are authored as siblings of #mediaView in
     index.html (verified 2026-12-16: mediaView closes before vtuberView).
     Relocate them inside Media at runtime, in authored order, so the
     sections truly live in their new home on every parse. Idempotent:
     a second call moves nothing. Returns how many sections moved.
     Remove this only with the index.html nesting fix + its test update. */
  function relocateStudios() {
    var view = document.getElementById('mediaView');
    if (!view) return 0;
    var moved = 0;
    ['vtuberView', 'influencerView'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.parentElement !== view) { view.appendChild(el); moved++; }
    });
    return moved;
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
  window.mediaRelocateStudios = relocateStudios;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { relocateStudios(); syncEmojis(); mediaOpenSection('home'); });
  } else {
    relocateStudios(); syncEmojis(); mediaOpenSection('home');
  }
  setTimeout(syncEmojis, 800);
})();
