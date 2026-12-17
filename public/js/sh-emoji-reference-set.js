/* Reference-style emoji set (2026-12-06): ornate gold/silver medallions
   with emerald neon rim in Izzo's SHADDAI DASHBOARD ICON SET reference
   direction. Variants: R = reference set, N = neon treatment of the
   same medallion art (per-button hues). Top tabs/buttons plus the
   phone home Simple tiles; the left sidebar is never read or written. Assets sliced from generated
   sheets in public/assets/emoji-reference-set/. */
(function () {
  'use strict';
  var SCOPE = [
    'dashboard', 'chat', 'agents', 'forge', '3d forge', 'office',
    'worlds', 'city', 'rooms', 'economy', 'markets', 'sentiment',
    'news', 'media', 'voice studio', 'offline play', 'proof passport',
    'social', 'workflow', 'automation', 'aura', 'athenaeum', 'apis',
    'settings', 'security', 'marketplace', 'signals', 'skills',
    'content studio', 'commerce', 'job board', 'earnings',
    'chain runner', 'standby', 'quick start', 'the hall', 'brain',
    'rag brain', 'tools', 'documents', 'academy', 'plans', 'terminal',
    'tufish', 'mirofish', 'plots & portals', 'wallet / paybox',
    'prompt library', 'ui library', 'b2b', 'account', 'achievements',
    'windows', 'simple', 'all', 'mc', 'tabs', 'sparks', 'fullscreen'
  ];
  function slug(d) { return d.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function assetFor(variant, dest) {
    if (SCOPE.indexOf(dest) === -1) return null;
    /* N = futuristic neon v2 (Izzo, 2026-12-06 18:27 EST redo): large
       chrome glyphs, no black disc/plate, transparent outside artwork.
       R ships circular-clean for the same background-off treatment. */
    if (variant === 'N') return '/assets/emoji-neon-futuristic-v2/icons/' + slug(dest) + '.png';
    return '/assets/emoji-reference-set/icons-clean/' + slug(dest) + '.png';
  }
  function hueFor(dest) {
    var i = SCOPE.indexOf(dest);
    return i < 0 ? 140 : (i * 47) % 360;
  }
  function normLabel(el) {
    var c = el.cloneNode(true);
    c.querySelectorAll('img,svg,.nic,.ic,.dl-badge,.wm-chev,.sh-emoji').forEach(function (n) { n.remove(); });
    var t = (c.textContent || '').replace(/[^\p{L}\p{N}&/ ]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    return t === 'the forge' ? 'forge' : t;
  }
  function swap(span, variant, dest) {
    var asset = assetFor(variant, dest);
    if (!span || !asset) return 0;
    span.textContent = '';
    var img = document.createElement('img');
    img.className = 'sh-set-img sh-ref-img';
    img.src = asset;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    span.appendChild(img);
    span.classList.add('sh-set-emoji');
    span.dataset.shSetArt = 'generated';
    span.dataset.shSetDest = dest;
    span.style.setProperty('--sh-hue', String(hueFor(dest)));
    return 1;
  }
  function applyReferenceSet(variant) {
    variant = variant === 'N' ? 'N' : 'R';
    if (typeof document === 'undefined') return 0;
    document.documentElement.setAttribute('data-sh-emoji-set', variant);
    var n = 0;
    document.querySelectorAll('#dashLauncher .dl-tile').forEach(function (tile) {
      var lbl = tile.querySelector('.dl-lbl');
      var span = tile.querySelector('.dl-icon .sh-emoji');
      if (lbl && span) n += swap(span, variant, normLabel(lbl));
    });
    document.querySelectorAll('#mainNav .nav-btn').forEach(function (btn) {
      n += swap(btn.querySelector('.sh-emoji'), variant, normLabel(btn));
    });
    var byId = {
      tbMcChip: 'mc', tbNavMover: 'tabs', dashBtn: 'account',
      toolsBtn: 'tools', broadcastBtn: 'all', fsBtn: 'fullscreen',
      tbTabsBtn: 'windows', tbModeBtn: 'simple'
    };
    document.querySelectorAll('#topBar .tb-seg').forEach(function (seg) {
      n += swap(seg.querySelector('.sh-emoji'), variant, byId[seg.id] || normLabel(seg));
    });
    var sparks = document.querySelector('#tbStatus .sh-emoji');
    if (sparks) n += swap(sparks, variant, 'sparks');
    /* Phone home (Simple view) — same variant as the Dash buttons.
       Same guard as the proposal sets: the live unicode map must not
       repaint the medallion back to a plain emoji, and a span is
       built if the map has not run yet. */
    document.querySelectorAll('#simpleView .sm-tile[data-sm-tile]').forEach(function (tile) {
      var ic = tile.querySelector('.sm-ic');
      if (!ic) return;
      var span = ic.querySelector('.sh-emoji');
      if (!span) {
        span = document.createElement('span');
        span.className = 'shd-keep-emoji sh-emoji sh-emoji-sm';
        span.setAttribute('aria-hidden', 'true');
        ic.textContent = '';
        ic.appendChild(span);
      }
      tile.dataset.shEmoji = '1';
      n += swap(span, variant, tile.getAttribute('data-sm-tile'));
    });
    return n;
  }
  var api = { SCOPE: SCOPE, assetFor: assetFor, hueFor: hueFor, applyReferenceSet: applyReferenceSet };
  if (typeof window !== 'undefined') {
    window.shdEmojiReferenceSet = api;
    window.shdApplyEmojiReferenceSet = applyReferenceSet;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
