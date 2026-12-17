/* ============================================================================
 * SHADDAI · story-2d.js — STORY MODE for the Classic 2D World (game.html)
 * ----------------------------------------------------------------------------
 * A six-chapter campaign layered over the systems that already exist —
 * work/fishing/combat (earn), the bounty board, the swap market, the Dark
 * Forest and levelling. Each chapter has a council speaker, an objective
 * checked against the game's own live stats, and a Gold+XP reward paid
 * through the game's own economy (money / addXP / saveEcon).
 *
 * Progress persists in localStorage 'shaddai.story2d' and survives reloads.
 * The module is defensive: if the game globals are absent (menu screens,
 * other pages), it simply never shows itself.
 *
 * API: window.Story2D = { open(), close(), state(), reset() }
 * ==========================================================================*/
(function (root) {
  'use strict';
  var KEY = 'shaddai.story2d';

  // safe access to game.html's global lexical bindings (quest, money, ...)
  function gv(name) { try { return (0, eval)(name); } catch (e) { return undefined; } }
  function toast(m) { var t = gv('toast'); if (typeof t === 'function') { try { t(m); } catch (e) {} } }
  function pay(rw) {
    try { (0, eval)('money = (typeof money === "number" ? money : 0) + ' + (rw.m | 0)); } catch (e) {}
    var ax = gv('addXP'); if (typeof ax === 'function' && rw.x) { try { ax(rw.x); } catch (e) {} }
    var sv = gv('saveEcon'); if (typeof sv === 'function') { try { sv(); } catch (e) {} }
  }

  var CHAPTERS = [
    { id: 'first-gold', n: 1, title: 'First Gold', who: 'SHADDAI', color: '#ffd45c',
      text: 'Welcome to the Realm, keeper. Everything here runs on honest work — swing an axe, cast a line, take a job. Earn your first Gold and the Realm is yours to grow.',
      obj: 'Earn your first Gold (work, fish or fight)',
      check: function () { var q = gv('quest'); return !!q && (q.earn || 0) >= 1; },
      rw: { m: 25, x: 10 } },
    { id: 'bounty', n: 2, title: 'The Bounty Board', who: 'QUILL', color: '#5fe0ff',
      text: 'Every story needs a first page. The Bounty Board by the square keeps the Realm\'s work list — finish one bounty and claim it. I\'ll write you in as the one who showed up.',
      obj: 'Complete and claim any Bounty Board quest',
      check: function () { var d = gv('questDone'); return !!d && Object.keys(d).length >= 1; },
      rw: { m: 40, x: 15 } },
    { id: 'hunter', n: 3, title: 'Monster Hunter', who: 'ZEROX', color: '#00c8ff',
      text: 'Talk is cheap. The fields crawl after dark and the roads aren\'t safe. Put down eight foes — any weapon, your call. Show me the Realm can sleep sound.',
      obj: 'Defeat 8 foes',
      check: function () { var q = gv('quest'); return !!q && (q.kills || 0) >= 8; },
      rw: { m: 60, x: 25 } },
    { id: 'trader', n: 4, title: 'Trader\'s Road', who: 'TURTLE', color: '#00ff9c',
      text: 'Slow and steady builds a fortune. Carry goods to the town-square market and sell — five sales, fair prices. The road provides for those who walk it.',
      obj: 'Sell 5 goods at the market',
      check: function () { var q = gv('quest'); return !!q && (q.sell || 0) >= 5; },
      rw: { m: 60, x: 25 } },
    { id: 'dark', n: 5, title: 'Into the Dark', who: 'ORACLE', color: '#8b7bf0',
      text: 'I have seen what waits in the Dark Forest, keeper. Go there. Stand under its black canopy, and let your blade answer what moves between the trees.',
      obj: 'Enter the Dark Forest and reach 12 total foe defeats',
      check: function (S) { var q = gv('quest'); return !!S.darkSeen && !!q && (q.kills || 0) >= 12; },
      rw: { m: 100, x: 40 } },
    { id: 'keeper', n: 6, title: 'Realm Keeper', who: 'SHADDAI', color: '#ffd45c',
      text: 'One last measure. Grow — level four, the mark of a keeper who has worked, fought, traded and dared. Reach it, and the Realm will know your name.',
      obj: 'Reach Level 4',
      check: function () { var lf = gv('levelFor'), cr = gv('credits'); return typeof lf === 'function' && typeof cr === 'number' && lf(cr) >= 4; },
      rw: { m: 250, x: 100 } },
  ];

  function load() {
    try { var j = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (j && typeof j.idx === 'number') return j; } catch (e) {}
    return { started: false, idx: 0, done: {}, darkSeen: false, finished: false, shownFor: -1 };
  }
  var S = load();
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

  // ---- UI -----------------------------------------------------------------
  var btn = null, panel = null, chip = null;
  function css() {
    var st = document.createElement('style');
    st.textContent =
      '#story2dBtn{position:fixed;top:64px;right:16px;z-index:41;font-family:Orbitron,monospace;font-weight:700;font-size:11px;letter-spacing:2px;' +
      'padding:9px 14px;border-radius:10px;cursor:pointer;color:#04060d;border:1px solid rgba(255,212,92,.7);' +
      'background:linear-gradient(180deg,#ffd45c,#d99b1c);box-shadow:0 0 18px rgba(255,212,92,.35)}' +
      '#story2dChip{position:fixed;top:106px;right:16px;z-index:41;max-width:250px;font-family:"Share Tech Mono",monospace;font-size:10px;letter-spacing:1px;' +
      'color:#cfe6ff;background:rgba(6,10,18,.78);border:1px solid rgba(95,224,255,.35);border-radius:8px;padding:7px 10px;backdrop-filter:blur(4px)}' +
      '#story2dPanel{position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(2,4,10,.55)}' +
      '#story2dPanel .card{width:min(560px,92vw);max-height:86vh;overflow:auto;background:linear-gradient(160deg,#101722,#0a0f18);border:1px solid rgba(255,212,92,.45);' +
      'border-radius:14px;padding:22px 24px;color:#eaf3fb;font-family:"Share Tech Mono",monospace;box-shadow:0 24px 70px rgba(0,0,0,.7)}' +
      '#story2dPanel h1{font-family:Orbitron,monospace;font-size:19px;letter-spacing:3px;color:#ffd45c;margin:0 0 4px}' +
      '#story2dPanel .who{font-size:10px;letter-spacing:2px;text-transform:uppercase}' +
      '#story2dPanel .txt{font-size:13px;line-height:1.55;color:#d7e5f5;margin:8px 0 12px}' +
      '#story2dPanel .ch{display:flex;gap:10px;align-items:flex-start;padding:9px 10px;border:1px solid rgba(255,255,255,.09);border-radius:9px;margin-bottom:8px}' +
      '#story2dPanel .ch.cur{border-color:rgba(255,212,92,.55);background:rgba(255,212,92,.06)}' +
      '#story2dPanel .ch.done{opacity:.62}.ch.lock{opacity:.4}' +
      '#story2dPanel .ch b{font-size:13px}#story2dPanel .ch .o{font-size:11px;opacity:.75}' +
      '#story2dPanel button{font-family:Orbitron,monospace;font-weight:700;font-size:11px;letter-spacing:2px;padding:10px 16px;border-radius:8px;cursor:pointer;' +
      'border:1px solid rgba(255,212,92,.7);background:linear-gradient(180deg,#ffd45c,#d99b1c);color:#04060d}' +
      '#story2dPanel button.ghost{background:transparent;color:#cfe6ff;border-color:rgba(207,230,255,.35)}';
    document.head.appendChild(st);
  }
  function inGame() {
    var st = gv('state');
    return st === 'world' || st === 'interior';
  }
  function ensureUI() {
    if (btn || !document.body) return;
    css();
    btn = document.createElement('button'); btn.id = 'story2dBtn'; btn.textContent = '📖 STORY';
    btn.style.display = 'none'; btn.addEventListener('click', open); document.body.appendChild(btn);
    chip = document.createElement('div'); chip.id = 'story2dChip'; chip.style.display = 'none'; document.body.appendChild(chip);
  }
  function close() { if (panel && panel.parentNode) panel.parentNode.removeChild(panel); panel = null; }
  function open() {
    ensureUI(); close();
    panel = document.createElement('div'); panel.id = 'story2dPanel';
    var h = '<div class="card">';
    if (!S.started) {
      h += '<h1>📖 STORY MODE</h1><div class="who" style="color:#ffd45c">SHADDAI · THE KEEPER\'S ROAD</div>' +
        '<div class="txt">Six chapters. Work, bounties, battle, trade — and the Dark Forest. ' +
        'Finish the road and the Realm names you its Keeper. Your progress saves itself.</div>' +
        '<button id="story2dBegin">▶ BEGIN THE STORY</button> <button class="ghost" id="story2dX">Not now</button>';
    } else if (S.finished) {
      h += '<h1>👑 REALM KEEPER</h1><div class="who" style="color:#ffd45c">THE KEEPER\'S ROAD · COMPLETE</div>' +
        '<div class="txt">You walked the whole road — first gold, first bounty, hunter, trader, the Dark, and the mark of a keeper. ' +
        'The Realm is yours. The Bounty Board still turns, and the roads still need you.</div>' +
        '<button class="ghost" id="story2dX">Close</button>';
    } else {
      var cur = CHAPTERS[S.idx];
      h += '<h1>📖 THE KEEPER\'S ROAD</h1><div class="who" style="color:' + cur.color + '">' + cur.who + ' · CHAPTER ' + cur.n + ' OF 6</div>' +
        '<div class="txt">“' + cur.text + '”</div>';
      CHAPTERS.forEach(function (c, i) {
        var cls = S.done[c.id] ? 'done' : (i === S.idx ? 'cur' : 'lock');
        var mark = S.done[c.id] ? '✓' : (i === S.idx ? '▶' : '·');
        h += '<div class="ch ' + cls + '"><div>' + mark + '</div><div><b>Ch ' + c.n + ' · ' + c.title + '</b>' +
          '<div class="o">' + c.obj + (S.done[c.id] ? ' — complete (+💵' + c.rw.m + ' · +' + c.rw.x + ' XP)' : (i === S.idx ? ' — reward 💵' + c.rw.m + ' · +' + c.rw.x + ' XP' : '')) + '</div></div></div>';
      });
      h += '<button class="ghost" id="story2dX">Close</button>';
    }
    h += '</div>';
    panel.innerHTML = h; document.body.appendChild(panel);
    var x = document.getElementById('story2dX'); if (x) x.addEventListener('click', close);
    var b = document.getElementById('story2dBegin');
    if (b) b.addEventListener('click', function () { S.started = true; S.shownFor = 0; save(); open(); toast('📖 Story begun: Ch 1 · ' + CHAPTERS[0].title); });
    panel.addEventListener('click', function (e) { if (e.target === panel) close(); });
  }

  // ---- progression ----------------------------------------------------------
  function tick() {
    ensureUI(); if (!btn) return;
    var show = inGame();
    btn.style.display = show ? '' : 'none';
    if (!show) { chip.style.display = 'none'; return; }
    // dark-forest sighting (chapter 5)
    var r = gv('region');
    if (r && r.id === 'darkforest' && !S.darkSeen) { S.darkSeen = true; save(); }
    if (!S.started || S.finished) { chip.style.display = 'none'; return; }
    var cur = CHAPTERS[S.idx];
    chip.style.display = '';
    chip.innerHTML = '📖 <b>Ch ' + cur.n + ' · ' + cur.title + '</b><br>' + cur.obj;
    if (cur.check(S)) {
      S.done[cur.id] = true; pay(cur.rw);
      toast('📖 Chapter complete: ' + cur.title + '  +💵' + cur.rw.m + ' · +' + cur.rw.x + ' XP');
      S.idx++;
      if (S.idx >= CHAPTERS.length) { S.finished = true; save(); setTimeout(open, 600); }
      else { S.shownFor = S.idx; save(); setTimeout(open, 600); }
    }
  }
  setInterval(tick, 800);

  root.Story2D = {
    open: open, close: close,
    state: function () { return JSON.parse(JSON.stringify(S)); },
    reset: function () { S = { started: false, idx: 0, done: {}, darkSeen: false, finished: false, shownFor: -1 }; save(); },
    CHAPTERS: CHAPTERS,
  };
})(window);
