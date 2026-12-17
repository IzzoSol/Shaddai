/* Emoji/button sets for Izzo to choose from (PROPOSAL, 2026-12-06).
   Scope per Izzo 2026-12-06 18:03 EST: TOP tabs and buttons only —
   the topbar strip, the top tab row (#mainNav), the main Dash
   buttons (#dashLauncher) AND the phone home Simple tiles
   (#simpleView .sm-tile) — the Simple tiles are the dashboard at
   phone widths, so they carry the same set as the Dash buttons.
   The left sidebar tabs are excluded: this file never reads or
   writes them, and the frames exclude that rail.
   Emoji/button art only — no character art. Clean-room picks: style
   cues only from the IzzoSOL repos (neon game/motion palettes, silver/
   gold guardian theme, green terminal); no repo assets copied.
   Sets are proposals in this NEW file; the live curated map in
   sh-emoji-map.js is untouched. Apply with shdApplyEmojiSet('A'|'B'|'C'). */
(function () {
  'use strict';

  /* Scoped destinations: union of top tabs + topbar buttons + main
     Dash buttons (59). VTuber / AI Influencer section buttons and the
     left sidebar are out of scope. */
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

  var SETS = {
    A: {
      name: 'Neon Glow',
      note: 'Neon-lit creative picks, one hue per button (CSS bloom).',
      picks: {
        'dashboard': '🛸', 'chat': '💬', 'agents': '🤖', 'forge': '🔥',
        '3d forge': '🗿', 'office': '🌃', 'worlds': '🪐', 'city': '🌆',
        'rooms': '🛋️', 'economy': '💎', 'markets': '📈', 'sentiment': '🌡️',
        'news': '🗞️', 'media': '🎬', 'voice studio': '🎙️',
        'offline play': '🎮', 'proof passport': '🧾', 'social': '📲',
        'workflow': '🔀', 'automation': '🦾', 'aura': '✨',
        'athenaeum': '🏛️', 'apis': '🔌', 'settings': '🎛️',
        'security': '🛡️', 'marketplace': '🎡', 'signals': '📡',
        'skills': '🎯', 'content studio': '🎞️', 'commerce': '💸',
        'job board': '📋', 'earnings': '🐖', 'chain runner': '⛓️',
        'standby': '🌙', 'quick start': '🚀', 'the hall': '🏰',
        'brain': '🧠', 'rag brain': '🦉', 'tools': '🧰',
        'documents': '📜', 'academy': '🎓', 'plans': '🗺️',
        'terminal': '⌨️', 'tufish': '🐠', 'mirofish': '🐡',
        'plots & portals': '🌀', 'wallet / paybox': '💳',
        'prompt library': '📚', 'ui library': '🎨', 'b2b': '🤝',
        'account': '🪪', 'achievements': '🏆', 'windows': '🪟',
        'simple': '🪶', 'all': '📢', 'mc': '🛰️', 'tabs': '↔️',
        'sparks': '⚡', 'fullscreen': '🖥️'
      }
    },
    B: {
      name: 'Deep Shaddai',
      note: 'Silver/gold, dove, lantern and celestial symbols on dark glass.',
      picks: {
        'dashboard': '🕊️', 'chat': '🗣️', 'agents': '♟️', 'forge': '⚒️',
        '3d forge': '🏺', 'office': '🚪', 'worlds': '🌌', 'city': '🌇',
        'rooms': '🛏️', 'economy': '🪙', 'markets': '📊', 'sentiment': '🧭',
        'news': '📰', 'media': '🎥', 'voice studio': '🎤',
        'offline play': '🎲', 'proof passport': '🧾', 'social': '📬',
        'workflow': '🧬', 'automation': '⚙️', 'aura': '🔮',
        'athenaeum': '🏛️', 'apis': '🔑', 'settings': '🎚️',
        'security': '🛡️', 'marketplace': '🏮', 'signals': '📯',
        'skills': '🥋', 'content studio': '🎞️', 'commerce': '💰',
        'job board': '📌', 'earnings': '🏦', 'chain runner': '⛓️',
        'standby': '🌙', 'quick start': '🌅', 'the hall': '🏰',
        'brain': '🧠', 'rag brain': '🦉', 'tools': '🧰',
        'documents': '📜', 'academy': '📖', 'plans': '📐',
        'terminal': '⌨️', 'tufish': '🐠', 'mirofish': '🐡',
        'plots & portals': '🌀', 'wallet / paybox': '🔐',
        'prompt library': '🗂️', 'ui library': '🎨', 'b2b': '💼',
        'account': '🪪', 'achievements': '🎖️', 'windows': '🪟',
        'simple': '🪶', 'all': '📢', 'mc': '🔭', 'tabs': '↔️',
        'sparks': '✨', 'fullscreen': '🔲'
      }
    },
    C: {
      name: 'Classic Terminal',
      note: 'Utilitarian picks under a green terminal tint, matching Classic.',
      picks: {
        'dashboard': '🏠', 'chat': '💬', 'agents': '🤖', 'forge': '🔨',
        '3d forge': '📦', 'office': '🏢', 'worlds': '🌐', 'city': '🏙️',
        'rooms': '🚪', 'economy': '💵', 'markets': '💹', 'sentiment': '🌡️',
        'news': '🗞️', 'media': '📺', 'voice studio': '🎧',
        'offline play': '🕹️', 'proof passport': '✅', 'social': '📱',
        'workflow': '🔀', 'automation': '⚙️', 'aura': '✴️',
        'athenaeum': '📚', 'apis': '🔌', 'settings': '🎚️',
        'security': '🔒', 'marketplace': '🛒', 'signals': '📡',
        'skills': '🎯', 'content studio': '✂️', 'commerce': '💳',
        'job board': '📋', 'earnings': '🐖', 'chain runner': '🔗',
        'standby': '🌙', 'quick start': '▶️', 'the hall': '🏰',
        'brain': '🧠', 'rag brain': '🔎', 'tools': '🛠️',
        'documents': '📄', 'academy': '🎓', 'plans': '🗓️',
        'terminal': '💻', 'tufish': '🐟', 'mirofish': '🐡',
        'plots & portals': '🗺️', 'wallet / paybox': '👛',
        'prompt library': '📖', 'ui library': '🖌️', 'b2b': '🤝',
        'account': '👤', 'achievements': '🏆', 'windows': '🪟',
        'simple': '⚪', 'all': '🔊', 'mc': '🎛️', 'tabs': '↔️',
        'sparks': '⚡', 'fullscreen': '🔳'
      }
    }
  };

  /* Per-button hues for Set A (deterministic spread, one hue each). */
  function hueFor(dest) {
    var i = SCOPE.indexOf(dest);
    return i < 0 ? 160 : (i * 47) % 360;
  }

  function normLabel(el) {
    var c = el.cloneNode(true);
    c.querySelectorAll('img,svg,.nic,.ic,.dl-badge,.wm-chev,.sh-emoji').forEach(function (n) { n.remove(); });
    var t = (c.textContent || '')
      .replace(/[^\p{L}\p{N}&/ ]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    return t === 'the forge' ? 'forge' : t;
  }

  /* Generated medallion art (sliced from the set sheets in
     public/assets/emoji-sets-proposal/). Set A prompt-library sheet
     cell rendered as a second wallet, so it keeps the unicode pick. */
  function assetFor(setId, dest) {
    if (setId === 'A') return null; /* set-a art never shipped (only set-b-clean/set-c-clean in repo) — unicode pick, no 404 */
    var slug = dest.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    /* Sets B/C ship clean-cut (Izzo, 2026-12-06 18:27 EST): only the
       emoji, backgrounds removed, transparent outside the artwork. */
    var dir = setId === 'B' ? 'set-b-clean' : setId === 'C' ? 'set-c-clean' : 'set-' + setId.toLowerCase();
    return '/assets/emoji-sets-proposal/' + dir + '/' + slug + '.png';
  }

  function swap(span, set, dest, setId) {
    var emoji = set.picks[dest];
    if (!span || !emoji) return 0;
    var asset = assetFor(setId, dest);
    span.textContent = '';
    if (asset) {
      var img = document.createElement('img');
      img.className = 'sh-set-img';
      img.src = asset;
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      span.appendChild(img);
      span.dataset.shSetArt = 'generated';
    } else {
      span.textContent = emoji;
      span.dataset.shSetArt = 'unicode-fallback';
    }
    span.classList.add('sh-set-emoji');
    span.dataset.shSetDest = dest;
    span.style.setProperty('--sh-hue', String(hueFor(dest)));
    return 1;
  }

  function applyEmojiSet(id) {
    var set = SETS[id];
    if (!set || typeof document === 'undefined') return 0;
    document.documentElement.setAttribute('data-sh-emoji-set', id);
    var n = 0;
    /* Main Dash buttons */
    document.querySelectorAll('#dashLauncher .dl-tile').forEach(function (tile) {
      var lbl = tile.querySelector('.dl-lbl');
      var span = tile.querySelector('.dl-icon .sh-emoji');
      if (lbl && span) n += swap(span, set, normLabel(lbl), id);
    });
    /* Top tabs */
    document.querySelectorAll('#mainNav .nav-btn').forEach(function (btn) {
      n += swap(btn.querySelector('.sh-emoji'), set, normLabel(btn), id);
    });
    /* Topbar buttons */
    var byId = {
      tbMcChip: 'mc', tbNavMover: 'tabs', dashBtn: 'account',
      toolsBtn: 'tools', broadcastBtn: 'all', fsBtn: 'fullscreen',
      tbTabsBtn: 'windows', tbModeBtn: 'simple'
    };
    document.querySelectorAll('#topBar .tb-seg').forEach(function (seg) {
      var dest = byId[seg.id] || normLabel(seg);
      n += swap(seg.querySelector('.sh-emoji'), set, dest, id);
    });
    var sparks = document.querySelector('#tbStatus .sh-emoji');
    if (sparks) n += swap(sparks, set, 'sparks', id);
    /* Phone home (Simple view) — the same set as the Dash buttons.
       The live unicode map (sh-emoji-map.js applySimple) paints a
       plain emoji into .sm-ic; swap that span to the generated
       medallion instead. Mark the tile shEmoji so the map's late
       re-apply (700ms) never repaints the medallion back to unicode;
       if the map has not run yet, build the span the same way it
       would so the tile is never left with its bare line SVG. */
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
      n += swap(span, set, tile.getAttribute('data-sm-tile'), id);
    });
    return n;
  }

  var api = { SCOPE: SCOPE, SETS: SETS, hueFor: hueFor, assetFor: assetFor, applyEmojiSet: applyEmojiSet };
  if (typeof window !== 'undefined') {
    window.shdEmojiSets = SETS;
    window.shdEmojiSetScope = SCOPE;
    window.shdApplyEmojiSet = applyEmojiSet;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
