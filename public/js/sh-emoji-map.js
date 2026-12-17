/* Curated dashboard button emojis (PROPOSAL look work, 2026-12-06).
   Creative upgrade (Izzo 2026-12-06 17:56 EST): "the buttons are cool
   but we can make better emojis for sure and more creative ones" —
   generic picks swapped for distinctive, characterful ones (mothership
   dashboard, ringed-planet worlds, owl RAG Brain, market-lantern
   Marketplace); instant-read anchors kept where character already
   carried (robot Agents, masks VTuber, selfie AI Influencer, fish TUFISH).
   Izzo: "I like both just need to curate masterful emojis for the buttons
   on main dashboard" — replaces the thin line-art glyphs on the main
   dashboard buttons with one masterful emoji per destination.
   Rules applied: same emoji for the same destination on every surface
   (command-deck tile, sidebar/nav, topbar, Simple tiles) so buttons are
   learned once; unique per destination (no confusing duplicates);
   strong silhouette at 15-54px; full-colour, neon-friendly on dark glass.
   Wrapped in .shd-keep-emoji so shd-icons.js scrub leaves them alone. */
(function () {
  'use strict';

  /* destination -> emoji. Keys are normalised labels (lowercase). */
  var MAP = {
    'dashboard': '🛸',        /* mothership — the command deck, Shaddai at the helm */
    'chat': '🗣️',             /* speaking head — talk to your agents */
    'agents': '🤖',           /* robot face — the agent council */
    'forge': '⚒️',            /* hammer and pick — forge an agent by hand */
    'the forge': '⚒️',
    '3d forge': '🗿',         /* statue — a 3D model you can hold */
    'office': '🏢',           /* office building — the agents' workplace */
    'worlds': '🪐',           /* ringed planet — other worlds to enter */
    'city': '🌆',             /* city at dusk — the neon city, plots */
    'rooms': '🛋️',           /* couch — agent housing, lived-in rooms */
    'economy': '🪙',          /* coin — Sparks treasury, minted value */
    'markets': '📈',          /* rising chart — markets */
    'sentiment': '🌡️',       /* thermometer — market mood/heat */
    'news': '🗞️',             /* rolled paper — the morning feed */
    'media': '🎥',            /* movie camera — the studio that shoots */
    'voice studio': '🎙️',    /* studio mic — voice */
    'offline play': '🕹️',     /* arcade stick — play while away */
    'proof passport': '🧾',   /* receipt — proof of work, receipts brand */
    'social': '📲',           /* phone posting out — socials from your pocket */
    'workflow': '🧬',         /* double helix — agents chained in one flowing sequence (Izzo 2026-12-06 18:01 EST) */
    'automation': '🦾',       /* mechanical arm — work done for you */
    'aura': '🔮',             /* crystal ball — aura glow and foresight */
    'athenaeum': '🏛️',       /* classical temple — hall of learning */
    'apis': '🔌',             /* plug — connections in and out */
    'settings': '🎚️',         /* level sliders — tune the machine */
    'security': '🛡️',         /* shield — PIKADON guard */
    'marketplace': '🏮',      /* market lantern — the bazaar at night */
    'signals': '📡',          /* satellite dish — signal broadcast */
    'skills': '🥋',           /* gi — skills mastered through practice */
    'content studio': '🎞️',   /* film frames — clip and edit content */
    'commerce': '💸',         /* money with wings — agents getting paid */
    'job board': '📋',        /* clipboard — the job board list */
    'earnings': '🐖',         /* piggy bank — earnings saved up */
    'chain runner': '⛓️',     /* chain — chained runs */
    'standby': '🌙',          /* crescent — rest/standby */
    'quick start': '🏁',      /* chequered flag — start here, go */
    'the hall': '🏰',         /* castle — the grand hall */
    'brain': '🧠',            /* brain — council knowledge */
    'rag brain': '🦉',        /* owl — ask the knowledge, it answers */
    'tools': '🧰',            /* toolbox — run tools */
    'documents': '📜',        /* scroll — documents and records */
    'academy': '📖',          /* open book — lessons open to you */
    'plans': '📐',           /* drafting ruler — plans drawn to measure */
    'terminal': '⌨️',        /* keyboard — hands on the terminal */
    'tufish': '🐠',           /* tropical fish — TUFISH, fish visible */
    'mirofish': '🐡',         /* pufferfish — the swarm's odd one out */
    'plots & portals': '🌀',  /* cyclone — the portal swirl */
    'wallet / paybox': '💰',  /* money bag — the money home, Sparks kept in the bag (Izzo 2026-12-06 18:01 EST) */
    'wallet': '💰',
    'vtuber': '🎭',           /* masks — the performed persona */
    'ai influencer': '🤳',    /* selfie — the influencer post */
    'prompt library': '🗂️',   /* card index — every prompt filed and findable */
    'ui library': '🎨',       /* palette — UI design */
    'b2b': '💼',              /* briefcase — business, done for you */
    'account': '🪪',          /* ID card — who's signed in */
    'achievements': '🎖️',     /* medal — unlocks earned, not given */
    'windows': '🪟',          /* window — show/hide the Windows bar */
    'simple': '🪶',           /* feather — light, simple mode */
    'all': '📢',              /* megaphone — broadcast to all AIs */
    'mc': '🛰️',              /* satellite — Mission Control */
    'tabs': '↔️',             /* left-right arrow — move tabs left/right */
    'dock': '↔️',
    'sparks': '⚡'             /* bolt — Sparks currency */
  };

  function normLabel(el) {
    var c = el.cloneNode(true);
    c.querySelectorAll('img,svg,.nic,.ic,.dl-badge,.wm-chev').forEach(function (n) { n.remove(); });
    return (c.textContent || '')
      .replace(/[^\p{L}\p{N}&/ ]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function emojiSpan(emoji, extraClass) {
    var s = document.createElement('span');
    s.className = 'shd-keep-emoji sh-emoji' + (extraClass ? ' ' + extraClass : '');
    s.setAttribute('aria-hidden', 'true');
    s.textContent = emoji;
    return s;
  }

  function applyTiles() {
    document.querySelectorAll('#dashLauncher .dl-tile').forEach(function (tile) {
      var lbl = tile.querySelector('.dl-lbl');
      var icon = tile.querySelector('.dl-icon');
      if (!lbl || !icon || icon.dataset.shEmoji) return;
      var emoji = MAP[normLabel(lbl)];
      if (!emoji) return;
      icon.dataset.shEmoji = '1';
      icon.classList.add('sh-has-emoji');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = '';
      icon.appendChild(emojiSpan(emoji));
    });
  }

  function applyNav() {
    document.querySelectorAll('#mainNav .nav-btn').forEach(function (btn) {
      if (btn.dataset.shEmoji) return;
      var emoji = MAP[normLabel(btn)];
      if (!emoji) return;
      btn.dataset.shEmoji = '1';
      btn.querySelectorAll('img,svg,.nic').forEach(function (n) { n.remove(); });
      /* strip a leading bare glyph text node (◐ ▤ ◈ ⏾ …) */
      var first = btn.firstChild;
      if (first && first.nodeType === 3) {
        first.nodeValue = first.nodeValue.replace(/^[^\p{L}\p{N}]+/u, '');
      }
      btn.insertBefore(emojiSpan(emoji, 'sh-emoji-nav'), btn.firstChild);
    });
  }

  function applySidebar() {
    document.querySelectorAll('#sbNav .sbt').forEach(function (btn) {
      if (btn.dataset.shEmoji) return;
      var emoji = MAP[normLabel(btn)];
      var ic = btn.querySelector('.ic');
      if (!emoji || !ic) return;
      btn.dataset.shEmoji = '1';
      ic.textContent = '';
      ic.appendChild(emojiSpan(emoji, 'sh-emoji-sb'));
    });
  }

  function applyTopbar() {
    var byId = {
      tbMcChip: 'mc', tbNavMover: 'tabs', dashBtn: 'account',
      toolsBtn: 'tools', broadcastBtn: 'all', fsBtn: 'fullscreen',
      tbTabsBtn: 'windows', tbModeBtn: 'simple'
    };
    document.querySelectorAll('#topBar .tb-seg').forEach(function (seg) {
      if (seg.dataset.shEmoji) return;
      var key = byId[seg.id] || normLabel(seg);
      var emoji = key === 'fullscreen' ? '🔲' : MAP[key];
      if (!emoji) return;
      var ic = seg.querySelector('.ic');
      if (!ic) return;
      seg.dataset.shEmoji = '1';
      ic.textContent = '';
      ic.appendChild(emojiSpan(emoji, 'sh-emoji-tb'));
    });
    var sparks = document.querySelector('#tbStatus .tbs-item[title^="Your Sparks"] .nic');
    if (sparks && !sparks.dataset.shEmoji) {
      sparks.dataset.shEmoji = '1';
      sparks.textContent = '';
      sparks.appendChild(emojiSpan(MAP.sparks, 'sh-emoji-tb'));
    }
  }

  function applySimple() {
    document.querySelectorAll('#simpleView .sm-tile[data-sm-tile]').forEach(function (tile) {
      if (tile.dataset.shEmoji) return;
      var emoji = MAP[tile.getAttribute('data-sm-tile')];
      var ic = tile.querySelector('.sm-ic');
      if (!emoji || !ic) return;
      tile.dataset.shEmoji = '1';
      ic.textContent = '';
      ic.appendChild(emojiSpan(emoji, 'sh-emoji-sm'));
    });
  }

  function applyAll() {
    try { applyTiles(); applyNav(); applySidebar(); applyTopbar(); applySimple(); } catch (e) { /* look work only; never break boot */ }
  }

  window.shdEmojiMap = MAP;
  window.shdApplyEmojis = applyAll;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyAll);
  else applyAll();
  /* late-rendered chrome (topbar strip) settles after boot scripts */
  setTimeout(applyAll, 700);
})();
