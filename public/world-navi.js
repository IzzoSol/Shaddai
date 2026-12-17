/* world-navi.js — SHADDAI NAVI: in-world holographic command center (shell + 12 modules).
 * Open with Y or ` (backquote) or the NAVI button. The world keeps running behind it (never pauses the sim).
 * Nothing here fakes a payment: Buy -> confirm -> window.shaddaiPayBox.authorize({sku,price,memo}); no hook = "PayBox not connected".
 * Sparks-priced items use the real ledger (window.ShdSparks.spend). No keys, only wallet addresses.
 *
 *   window.NaviState   { open, module, kpis, waypoint, radio, flags, inventory, bots, schedule, stats, ... }  (persisted: localStorage mf navi)
 *   window.Navi        { open(), close(), toggle(), setModule(id), setWaypoint({x,z,label,kind}), clearWaypoint(),
 *                        registerPin(pin), toast(msg), on(evt, fn) }
 *   Host callbacks (all optional; set on window.NaviHooks): onEquipMount(id) onSparksSignup(eventId) onVsAccept(id)
 *                        sendChat(channel,text) bindGrokBot({name,sourceId}) onEnrollBot(classId,botId) onSendHome(itemId)
 *   Slots (comingSoon): Dashboard, SkinForge, AutoPost, Aura, Terminal  ->  Navi.enableSlot('SkinForge', fn)
 */
(function () {
  'use strict';
  if (window.Navi) return;

  var KEY = 'shd_navi_v1';
  var THEME = { navy: '#050814', cyan: '#00D4FF', blue: '#1B6CFF', gold: '#F5A623', white: '#E8F6FF' };
  // ORDER (owner 2026-10-16: "organized and polished, not random buttons"): related modules sit together round the ring -
  // PLAY (map, modes, jobs) · OWN (items + mounts, shop, homes, wallet, sparks) · AGENTS + LEARN (agents, academy) · SOCIAL (chat, news, radio).
  // ZEROX signals are off the ring for now (owner: later); M.signals stays in the code.
  var MODULES = [
    { id: 'map', label: 'MAP' }, { id: 'modes', label: 'MODES' }, { id: 'jobs', label: 'JOBS' },
    { id: 'inv', label: 'ITEMS' }, { id: 'market', label: 'SHOP' }, { id: 'plots', label: 'HOMES' },
    { id: 'wallet', label: 'WALLET' }, { id: 'sparks', label: 'SPARKS' },
    { id: 'bots', label: 'AGENTS' }, { id: 'academy', label: 'ACADEMY' },
    { id: 'chat', label: 'CHAT' }, { id: 'markets', label: 'MARKETS' }, { id: 'news', label: 'NEWS' }, { id: 'radio', label: 'RADIO' }, { id: 'settings', label: 'SETTINGS' }
  ];
  var SLOTS = ['Dashboard', 'SkinForge', 'AutoPost', 'Aura', 'Terminal'];
  // Line icons (2026-10-15, owner Navi refs): one stroke style for every module, replaces the emoji.
  var IC = {
    map: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',
    inv: '<path d="M4 8h16v12H4z"/><path d="M9 8V5h6v3M4 13h16"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 10h8M8 13h5"/>',
    sparks: '<path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    markets: '<path d="M4 19h16M6 16l4-5 3 3 5-7"/><path d="M15 7h3v3"/>',
    news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 13h7M7 16h4"/>',
    market: '<path d="M3 4h3l2.5 11h10L21 8H7"/><circle cx="10" cy="19" r="1.3"/><circle cx="17" cy="19" r="1.3"/>',
    radio: '<circle cx="12" cy="12" r="2"/><path d="M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
    bots: '<path d="M6 9h12v9H6z"/><path d="M12 5v4M9.5 13h.01M14.5 13h.01M9 16h6M3 12v3M21 12v3"/>',
    plots: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
    wallet: '<path d="M4 7h15v12H4z"/><path d="M4 7l11-3v3M15 12h4v3h-4z"/>',
    academy: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5M22 9v6"/>',
    jobs: '<path d="M4 8h16v11H4z"/><path d="M9 8V5h6v3M4 13h16"/>',
    signals: '<path d="M4 20V14M9 20V10M14 20V6M19 20V3"/>',
    modes: '<path d="M6 8h12a4 4 0 0 1 3.8 5.2l-1.2 3.6a2 2 0 0 1-3.4.7L15 15H9l-2.2 2.5a2 2 0 0 1-3.4-.7l-1.2-3.6A4 4 0 0 1 6 8z"/><path d="M8 10.5v3M6.5 12h3M15.5 11h.01M17.5 13h.01"/>'
  };
  function icon(id) { return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[id] || IC.map) + '</svg>'; }


  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  var saved = load();
  var S = window.NaviState = {
    open: false, module: saved.module || 'inv',
    kpis: { sparks: 0, paybox: null, agentRev: null },   // real values only: Sparks from the ledger; PayBox/agent revenue show a dash until the hook reports a number
    waypoint: saved.waypoint || null,
    radio: { band: 'Agent', playing: false, station: 'Agent FM 107.7' },
    flags: { hasHome: !!saved.hasHome, activeBot: saved.activeBot || null, mountedId: saved.mountedId || null, slots: {} },
    inventory: [],   // rebuilt live by realInventory() (no demo items - owner)
    stats: saved.stats || { dragonsSlain: 0, sparksEarned: 0, trades: 0, agentRevenue: 0, classes: 0, colosseum: '0-0' },
    bots: [],   // legacy field; the AGENTS module reads window.WorldBots (no demo bots - owner)
    schedule: saved.schedule || [],
    chat: { channel: 'Nearby', log: { Nearby: [], Global: [], Party: [], Agent: [] } },
    pins: []
  };
  function persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ module: S.module, waypoint: S.waypoint, hasHome: S.flags.hasHome, activeBot: S.flags.activeBot,
        mountedId: S.flags.mountedId, stats: S.stats, schedule: S.schedule }));
    } catch (e) { }
  }

  var listeners = {};
  function emit(ev, a) { (listeners[ev] || []).forEach(function (f) { try { f(a); } catch (e) { } }); }
  function hooks() { return window.NaviHooks || {}; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pay() { var p = window.shaddaiPayBox, v = p && typeof p.balance === 'function' ? p.balance() : S.kpis.paybox; return v == null ? '—' : v; }
  function rev() { var v = S.stats.agentRevenue || S.kpis.agentRev; return v ? v : '—'; }
  function sparks() { return window.ShdSparks && window.ShdSparks.get ? window.ShdSparks.get() : S.kpis.sparks; }
  function toast(m) { if (window.__toast) window.__toast(m); else console.log('[navi]', m); }
  function low() { return /[?&]q=low/.test(location.search) || localStorage.getItem('shd_quality') === 'low'; }

  /* ---------------- styles ---------------- */
  var css = '' +
    '#navi{position:fixed;inset:0;z-index:9000;display:none;font-family:"Chakra Petch",Rajdhani,"Segoe UI",sans-serif;color:' + THEME.white + ';user-select:none}' +
    '#navi.on{display:block}#navi .bg{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 45%,rgba(5,8,20,.55),rgba(5,8,20,.82));}' +
    '#navi .scan{position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,212,255,.035) 0 1px,transparent 1px 3px)}' +
    '#navi .stage{position:absolute;inset:0;transform:scale(.94);opacity:0;transition:transform .28s cubic-bezier(.2,.9,.3,1),opacity .28s}#navi.show .stage{transform:none;opacity:1}' +
    '#navi .orbwrap{position:absolute;left:50%;top:40%;width:min(46vh,40vw);height:min(46vh,40vw);transform:translate(-50%,-50%)}' +
    '#navi .ring{position:absolute;inset:0;border-radius:50%;border:1px solid rgba(0,212,255,.35);box-shadow:0 0 24px rgba(0,212,255,.15) inset,0 0 18px rgba(0,212,255,.12)}' +
    '#navi .r2{inset:9%;border-style:dashed;animation:nvspin 40s linear infinite}#navi .r3{inset:19%;border-color:rgba(245,166,35,.4);animation:nvspin 26s linear infinite reverse}' +
    '#navi.spin .r2{animation-duration:2s}@keyframes nvspin{to{transform:rotate(360deg)}}' +
    '#navi .core{position:absolute;inset:27%;border-radius:50%;background:radial-gradient(circle at 35% 30%,rgba(120,220,255,.35),rgba(10,30,70,.85) 60%);border:2px solid ' + THEME.cyan + ';box-shadow:0 0 40px rgba(0,212,255,.45),0 0 80px rgba(27,108,255,.3) inset;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}' +
    '#navi .core b{letter-spacing:.18em;font-size:clamp(11px,1.7vh,18px);text-shadow:0 0 10px ' + THEME.cyan + '}#navi .core i{font-style:normal;font-size:clamp(10px,1.3vh,13px);color:' + THEME.gold + ';margin-top:4px}' +
    '#navi .core svg{width:38%;height:38%;animation:nvyaw 9s linear infinite;filter:drop-shadow(0 0 8px ' + THEME.cyan + ')}@keyframes nvyaw{0%{transform:rotateY(0)}100%{transform:rotateY(360deg)}}' +
    '#navi .node{position:absolute;--nd:clamp(38px,calc(min(46vh,40vw) * .16),64px);width:var(--nd);height:var(--nd);margin:calc(var(--nd) / -2) 0 0 calc(var(--nd) / -2);border-radius:50%;background:rgba(5,14,34,.85);border:1px solid rgba(0,212,255,.5);display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;font-size:19px;transition:.15s;box-shadow:0 0 12px rgba(0,212,255,.2)}' +
    '#navi .node small{font-size:9px;letter-spacing:.1em;color:' + THEME.cyan + '}#navi .node:hover,#navi .node.act{border-color:' + THEME.gold + ';box-shadow:0 0 22px rgba(245,166,35,.55);transform:scale(1.12)}' +
    '#navi .plate{position:absolute;top:9%;bottom:24%;width:min(27vw,340px);padding:14px 16px;background:linear-gradient(160deg,rgba(8,22,50,.82),rgba(4,10,26,.86));border:1px solid rgba(0,212,255,.45);box-shadow:0 0 30px rgba(0,212,255,.15),inset 0 0 40px rgba(27,108,255,.08);overflow:auto;clip-path:polygon(0 12px,12px 0,100% 0,100% calc(100% - 12px),calc(100% - 12px) 100%,0 100%)}' +
    '#navi .pl{left:2.2%}#navi .pr{right:2.2%}#navi .plate h3{margin:0 0 8px;font-size:15px;letter-spacing:.16em;color:' + THEME.gold + ';border-bottom:1px solid rgba(245,166,35,.35);padding-bottom:6px}' +
    '#navi .row{display:flex;justify-content:space-between;gap:8px;padding:7px 8px;margin:3px 0;border:1px solid transparent;border-left:2px solid rgba(0,212,255,.4);background:rgba(0,212,255,.04);cursor:pointer;font-size:14px}' +
    '#navi .row:hover,#navi .row.sel{border-color:rgba(0,212,255,.6);background:rgba(0,212,255,.13)}#navi .row em{font-style:normal;font-size:12px;color:' + THEME.cyan + '}' +
    '#navi .empty{padding:18px 6px;color:#7fa8c8;font-size:14px;line-height:1.4}' +
    '#navi button.b{background:rgba(27,108,255,.25);color:' + THEME.white + ';border:1px solid ' + THEME.cyan + ';padding:8px 12px;margin:6px 6px 0 0;font:600 13px "Chakra Petch",sans-serif;letter-spacing:.1em;cursor:pointer}' +
    '#navi button.b:hover{background:rgba(0,212,255,.3)}#navi button.b.g{border-color:' + THEME.gold + ';color:' + THEME.gold + '}#navi button.b[disabled]{opacity:.4;cursor:not-allowed}' +
    '#navi .swivel{position:absolute;left:50%;bottom:11%;transform:translateX(-50%);display:flex;align-items:center;gap:10px}' +
    '#navi .hx{width:74px;height:82px;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%);background:rgba(0,212,255,.16);display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:18px;cursor:pointer;opacity:.8;transition:.18s;border:0}' +
    '#navi .hx small{font-size:9px;letter-spacing:.08em}#navi .hx.c{width:104px;height:116px;opacity:1;background:linear-gradient(160deg,rgba(0,212,255,.5),rgba(27,108,255,.5));font-size:26px;filter:drop-shadow(0 0 16px ' + THEME.cyan + ')}' +
    '#navi .hx.n1{opacity:.9}#navi .hx.n2{opacity:.7;width:62px;height:70px}' +
    '#navi .kpis{position:absolute;left:50%;bottom:2.5%;transform:translateX(-50%);display:flex;gap:14px}' +
    '#navi .kpi{min-width:150px;padding:8px 16px;border:1px solid rgba(0,212,255,.5);background:rgba(4,12,30,.85);clip-path:polygon(10px 0,100% 0,calc(100% - 10px) 100%,0 100%);text-align:center}' +
    '#navi .kpi b{display:block;font-size:11px;letter-spacing:.2em;color:' + THEME.cyan + '}#navi .kpi span{font-size:22px;font-weight:700}#navi .kpi.gd span{color:' + THEME.gold + '}' +
    '#navi .slots{position:absolute;left:2.2%;bottom:2.5%;display:flex;gap:5px;flex-wrap:wrap;max-width:26vw}#navi .slots span{font-size:10px;letter-spacing:.1em;padding:3px 7px;border:1px dashed rgba(0,212,255,.35);color:#6f93b3}#navi .slots span.on{border-style:solid;color:' + THEME.gold + ';cursor:pointer}' +
    '#navi .x{position:absolute;right:2.2%;top:2.5%;font-size:12px;letter-spacing:.12em;color:' + THEME.cyan + ';cursor:pointer;border:1px solid rgba(0,212,255,.4);padding:5px 10px}' +
    '#navi input,#navi textarea,#navi select{width:100%;box-sizing:border-box;background:rgba(0,0,0,.4);color:' + THEME.white + ';border:1px solid rgba(0,212,255,.45);padding:7px;font:14px "Chakra Petch",sans-serif;margin-top:6px}' +
    '#navi .modal{position:absolute;inset:0;background:rgba(2,6,16,.7);display:flex;align-items:center;justify-content:center;z-index:5}#navi .modal>div{width:min(90vw,420px);padding:18px;border:1px solid ' + THEME.gold + ';background:rgba(6,14,34,.96)}' +
    '#navi .bar{height:7px;background:rgba(255,255,255,.1);margin:3px 0 8px}#navi .bar i{display:block;height:100%;background:linear-gradient(90deg,' + THEME.blue + ',' + THEME.cyan + ')}' +
    '#navi .radar{width:100%;aspect-ratio:1;border-radius:50%;border:1px solid ' + THEME.cyan + ';background:radial-gradient(circle,transparent 30%,rgba(0,212,255,.15) 31%,transparent 32%,transparent 60%,rgba(0,212,255,.15) 61%,transparent 62%),repeating-linear-gradient(0deg,rgba(0,212,255,.07) 0 1px,transparent 1px 22px),repeating-linear-gradient(90deg,rgba(0,212,255,.07) 0 1px,transparent 1px 22px);position:relative;overflow:hidden}' +
    '#navi .radar u{position:absolute;width:8px;height:8px;margin:-4px;border-radius:50%;background:' + THEME.gold + ';box-shadow:0 0 8px ' + THEME.gold + ';text-decoration:none}#navi .radar u.me{background:' + THEME.cyan + ';box-shadow:0 0 10px ' + THEME.cyan + '}#navi .radar:before{content:"N";position:absolute;left:50%;top:2px;transform:translateX(-50%);font-size:10px;font-weight:700;color:' + THEME.gold + ';z-index:1}' +
    '#naviBtn{position:fixed;right:14px;top:96px;z-index:8000;padding:9px 13px;font:700 12px "Chakra Petch",sans-serif;letter-spacing:.16em;color:' + THEME.cyan + ';background:rgba(5,14,34,.85);border:1px solid ' + THEME.cyan + ';cursor:pointer;box-shadow:0 0 14px rgba(0,212,255,.35)}' +
    '#naviWp{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:7999;display:none;padding:5px 14px;font:700 13px "Chakra Petch",sans-serif;letter-spacing:.12em;color:' + THEME.gold + ';background:rgba(5,14,34,.8);border:1px solid ' + THEME.gold + '}' +
    '#naviToasts{position:fixed;left:14px;bottom:70px;z-index:7998;display:flex;flex-direction:column;gap:4px;pointer-events:none}#naviToasts div{background:rgba(5,14,34,.85);border-left:3px solid ' + THEME.cyan + ';padding:5px 10px;font:14px "Chakra Petch",sans-serif;color:' + THEME.white + '}' +
    '@media(max-width:820px){#navi .plate{left:2%;right:2%;width:auto;font-size:12px}#navi .pl{top:6%;bottom:57%}#navi .pr{top:45%;bottom:25%}#navi .orbwrap{display:none}#navi .swivel{gap:6px;bottom:12%}#navi .hx{width:52px;height:58px;font-size:14px}#navi .hx small{font-size:7.5px;letter-spacing:.02em}#navi .hx.c{width:64px;height:72px}#navi .hx.n2{display:none}#navi .kpi{min-width:82px;padding:5px 8px}#navi .kpi b{font-size:9px;letter-spacing:.12em;white-space:nowrap}#navi .kpi span{font-size:15px}#navi .radar{width:min(60vw,225px);margin:0 auto}#navi .slots{display:none}}';
  css += '#navi .ic{width:22px;height:22px;display:block;margin-bottom:2px}#navi .node .ic{width:calc(var(--nd) * .34);height:calc(var(--nd) * .34)}#navi .node small{font-size:clamp(7px,calc(var(--nd) * .14),9px)}#navi .hx .ic{width:24px;height:24px}#navi .hx.c .ic{width:34px;height:34px}#navi .node{color:' + THEME.cyan + '}#navi .node.act,#navi .node:hover{color:' + THEME.gold + '}' +
    '#navi .node:focus-visible,#navi .hx:focus-visible,#navi button.b:focus-visible,#navi .row:focus-visible{outline:2px solid ' + THEME.gold + ';outline-offset:3px}#navi .hx{color:' + THEME.white + '}';
  css += '' +
    /* NAVI 3D SKIN (2026-10-01): bevelled glass orbs, tilted glass plates, glossy hex row, solid-key buttons, floor grid, lit core. Pure CSS (no blur, no extra passes). */
    '#navi .stage{perspective:1500px}' +
    '#navi .bg:after{content:"";position:absolute;left:-20%;right:-20%;bottom:-6%;height:46%;background:repeating-linear-gradient(90deg,rgba(0,212,255,.16) 0 1px,transparent 1px 64px),repeating-linear-gradient(0deg,rgba(0,212,255,.16) 0 1px,transparent 1px 48px);transform:perspective(520px) rotateX(64deg);transform-origin:50% 100%;-webkit-mask-image:linear-gradient(to top,#000 10%,transparent 85%);mask-image:linear-gradient(to top,#000 10%,transparent 85%);pointer-events:none}' +
    '#navi .bg:before{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at 50% 38%,rgba(40,120,255,.16),transparent 55%),radial-gradient(ellipse at 50% 100%,rgba(245,166,35,.1),transparent 50%);pointer-events:none}' +
    '#navi .core{background:radial-gradient(circle at 34% 26%,rgba(210,248,255,.8) 0,rgba(90,190,255,.4) 16%,rgba(14,40,92,.96) 56%,rgba(3,10,28,1) 100%);border:2px solid rgba(120,225,255,.9);box-shadow:0 14px 30px rgba(0,0,0,.55),0 0 44px rgba(0,212,255,.5),0 0 90px rgba(27,108,255,.28),inset 0 -16px 26px rgba(0,0,0,.6),inset 0 6px 14px rgba(255,255,255,.22)}' +
    '#navi .core:before{content:"";position:absolute;left:16%;top:5%;width:68%;height:34%;border-radius:50%;background:linear-gradient(rgba(255,255,255,.5),rgba(255,255,255,0));opacity:.55;pointer-events:none}' +
    '#navi .ring{box-shadow:0 0 24px rgba(0,212,255,.18) inset,0 0 20px rgba(0,212,255,.16),0 16px 28px rgba(0,0,0,.35)}' +
    '#navi .node{background:radial-gradient(circle at 32% 24%,rgba(200,242,255,.55) 0,rgba(70,160,255,.26) 20%,rgba(8,24,56,.94) 62%,rgba(2,8,22,.98) 100%);border:1px solid rgba(130,225,255,.7);box-shadow:0 10px 16px rgba(0,0,0,.6),0 0 18px rgba(0,212,255,.3),inset 0 -9px 13px rgba(0,0,0,.55),inset 0 3px 7px rgba(255,255,255,.3);transition:transform .18s cubic-bezier(.2,.9,.3,1),box-shadow .18s,border-color .18s}' +
    '#navi .node:before{content:"";position:absolute;left:14%;top:5%;width:72%;height:38%;border-radius:50%;background:linear-gradient(rgba(255,255,255,.6),rgba(255,255,255,0));opacity:.5;pointer-events:none}' +
    '#navi .node>*{position:relative;filter:drop-shadow(0 2px 3px rgba(0,0,0,.7))}' +
    '#navi .node:hover,#navi .node.act{transform:translateY(-4px) scale(1.14);border-color:' + THEME.gold + ';box-shadow:0 16px 22px rgba(0,0,0,.6),0 0 26px rgba(245,166,35,.6),0 0 60px rgba(245,166,35,.25),inset 0 -9px 13px rgba(60,30,0,.55),inset 0 3px 7px rgba(255,235,190,.35)}' +
    '#navi .node.act::after{content:"";position:absolute;inset:-4px;border-radius:50%;pointer-events:none;box-shadow:0 0 38px rgba(245,166,35,.85),0 0 80px rgba(245,166,35,.35);opacity:0;animation:nvpulse 2.2s ease-in-out infinite}@keyframes nvpulse{50%{opacity:1}}' +   /* 2026-11-05: glow fades a pre-drawn layer (compositor) instead of animating box-shadow (a repaint every frame) */
    '#navi .plate{background:linear-gradient(160deg,rgba(20,48,100,.88),rgba(5,12,32,.92) 60%,rgba(3,8,22,.95));border:1px solid rgba(110,215,255,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 -40px 60px rgba(0,0,0,.35),inset 0 0 0 1px rgba(0,212,255,.08),0 0 30px rgba(0,212,255,.14)}' +
    '#navi .pl{transform:rotateY(8deg);transform-origin:0 50%}#navi .pr{transform:rotateY(-8deg);transform-origin:100% 50%}' +
    '#navi .plate:before{content:"";position:absolute;left:0;top:0;width:100%;height:46px;background:linear-gradient(rgba(255,255,255,.1),rgba(255,255,255,0));pointer-events:none}' +
    '#navi .plate h3{text-shadow:0 0 12px rgba(245,166,35,.55);border-bottom:1px solid rgba(245,166,35,.5)}' +
    '#navi .row{background:linear-gradient(90deg,rgba(0,212,255,.1),rgba(0,212,255,.02));border-left:3px solid rgba(0,212,255,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.05);transition:transform .14s,background .14s,border-color .14s}' +
    '#navi .row:hover,#navi .row.sel{transform:translateX(3px);background:linear-gradient(90deg,rgba(0,212,255,.26),rgba(0,212,255,.06));border-left-color:' + THEME.gold + '}' +
    '#navi .hx{position:relative;background:linear-gradient(180deg,rgba(140,230,255,.5),rgba(0,212,255,.2) 42%,rgba(8,30,74,.85));opacity:.92;transition:transform .18s cubic-bezier(.2,.9,.3,1),filter .18s}' +
    '#navi .hx:before{content:"";position:absolute;inset:3px;clip-path:polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%);background:linear-gradient(180deg,rgba(14,40,92,.9),rgba(3,10,28,.95));z-index:-1}' +
    '#navi .hx:hover{transform:translateY(-4px);filter:drop-shadow(0 0 14px ' + THEME.cyan + ')}' +
    '#navi .hx.c{background:linear-gradient(180deg,rgba(255,235,190,.85),rgba(245,166,35,.5) 40%,rgba(120,60,0,.8));filter:drop-shadow(0 8px 12px rgba(0,0,0,.6)) drop-shadow(0 0 20px rgba(245,166,35,.7))}' +
    '#navi .hx.c:before{background:linear-gradient(180deg,rgba(30,70,150,.95),rgba(6,16,44,.98))}' +
    '#navi .kpi{background:linear-gradient(180deg,rgba(24,56,112,.94),rgba(4,12,32,.96));border:1px solid rgba(110,215,255,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.25),inset 0 -14px 20px rgba(0,0,0,.4)}' +
    '#navi .kpi span{text-shadow:0 0 16px currentColor}' +
    '#navi button.b{background:linear-gradient(180deg,rgba(60,140,255,.55),rgba(20,70,170,.5));border:1px solid rgba(130,225,255,.8);border-bottom-width:3px;border-radius:7px;box-shadow:0 6px 12px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.3);transition:transform .12s,box-shadow .12s,filter .12s;text-shadow:0 1px 2px rgba(0,0,0,.6)}' +
    '#navi button.b:hover{transform:translateY(-2px);filter:brightness(1.18);box-shadow:0 10px 16px rgba(0,0,0,.5),0 0 16px rgba(0,212,255,.35),inset 0 1px 0 rgba(255,255,255,.35)}#navi button.b:active{transform:translateY(1px);border-bottom-width:1px;box-shadow:0 2px 4px rgba(0,0,0,.5)}' +
    '#navi button.b.g{background:linear-gradient(180deg,rgba(255,200,90,.5),rgba(160,90,10,.5));border-color:rgba(255,215,130,.9)}' +
    '#navi .x{background:linear-gradient(180deg,rgba(60,140,255,.3),rgba(10,30,80,.5));border-radius:7px;border-bottom-width:3px;box-shadow:0 4px 10px rgba(0,0,0,.5)}' +
    '#navi .slots span{background:rgba(0,212,255,.05);border-radius:5px}' +
    '#navi .hx small{color:#d8f4ff;text-shadow:0 1px 3px #000,0 0 8px rgba(0,212,255,.6);font-weight:700}#navi .hx.n1,#navi .hx.n2{opacity:.95}' +
    'body.navi-open #hint,body.navi-open #helpChip,body.navi-open #naviBtn{display:none!important}';


  /* ---------------- DOM ---------------- */
  // HOLO ARC (owner ref 2026-10-23: panels floating in a curved arc off the palm, "swivel more three.js"): CSS-3D only - the plates
  // swing in on an arc, the orb ring tilts like a palm projection, the deck swivels with the pointer (vars --nvSw / --nvTilt).
  css += '#navi .stage{perspective:1100px;transform-style:preserve-3d}' +
    '#navi .orbwrap{transform:translate(-50%,-50%) rotateX(var(--nvTilt,14deg)) rotateY(var(--nvSw,0deg));transform-style:preserve-3d;transition:transform .35s cubic-bezier(.2,.9,.3,1)}' +
    '#navi .plate.pl{transform:rotateY(calc(24deg + var(--nvSw,0deg))) translateZ(-30px);transform-origin:0 50%;transition:transform .35s cubic-bezier(.2,.9,.3,1);animation:nvfloatL 7s ease-in-out infinite}' +
    '#navi .plate.pr{transform:rotateY(calc(-24deg + var(--nvSw,0deg))) translateZ(-30px);transform-origin:100% 50%;transition:transform .35s cubic-bezier(.2,.9,.3,1);animation:nvfloatR 7s ease-in-out infinite}' +
    '#navi.hq .plate{backdrop-filter:blur(6px) saturate(1.2)}#navi .plate{box-shadow:0 0 0 1px rgba(0,212,255,.35),0 0 34px rgba(0,212,255,.16),0 24px 60px rgba(0,0,0,.55)}' +
    '#navi .plate:before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(115deg,transparent 30%,rgba(140,230,255,.10) 45%,transparent 60%);background-size:260% 100%;animation:nvsheen 6s linear infinite}' +
    '@keyframes nvfloatL{0%,100%{translate:0 0}50%{translate:0 -6px}}@keyframes nvfloatR{0%,100%{translate:0 -6px}50%{translate:0 0}}@keyframes nvsheen{from{background-position:200% 0}to{background-position:-60% 0}}' +
    '#navi .swivel{transform:translateX(-50%) rotateX(calc(var(--nvTilt,14deg) * .6))}' +
    '@media (prefers-reduced-motion:reduce){#navi .plate{animation:none}#navi .plate:before{animation:none}}';
  /* NAVI STYLES (2026-11-07, owner: "different navi styles"): one data-style attribute on #navi, pure CSS overrides, saved in
   * localStorage 'shd_navi_style'. holo = the HOLO ARC above (default) · hex = HEX DECK (hex orbs, square rings, no tilt, gold rails)
   * · clean = CLEAN (flat, no grid / scanlines / sheen / float: also the cheapest to draw) · wrist = WRIST (compact deck docked low). */
  var STYLES = [['holo', 'HOLO ARC', 'curved glass panels, tilted orb ring, pointer swivel'], ['hex', 'HEX DECK', 'hex orbs, cut-corner gold-rail panels, flat ring'],
    ['clean', 'CLEAN', 'flat and calm: no grid, scanlines, sheen or float (fastest)'], ['wrist', 'WRIST', 'compact: smaller ring, short side panels, world stays visible']];
  var HEXP = 'polygon(50% 0,100% 25%,100% 75%,50% 100%,0 75%,0 25%)';
  css += '#navi[data-style=hex] .orbwrap,#navi[data-style=clean] .orbwrap{transform:translate(-50%,-50%)}' +
    '#navi[data-style=hex] .node{border-radius:0;clip-path:' + HEXP + ';border:0;background:linear-gradient(180deg,rgba(140,230,255,.55),rgba(14,40,92,.95) 45%,rgba(3,10,28,.98))}' +
    '#navi[data-style=hex] .node:before,#navi[data-style=hex] .node.act::after{display:none}' +
    '#navi[data-style=hex] .node.act,#navi[data-style=hex] .node:hover{background:linear-gradient(180deg,rgba(255,225,160,.9),rgba(160,90,10,.85) 45%,rgba(40,20,0,.95));transform:scale(1.14)}' +
    '#navi[data-style=hex] .ring{border-radius:22%}#navi[data-style=hex] .ring.r2{border-radius:30%}#navi[data-style=hex] .ring.r3{border-radius:14%}' +
    '#navi[data-style=hex] .plate.pl,#navi[data-style=hex] .plate.pr{transform:none;animation:none;clip-path:polygon(22px 0,100% 0,100% calc(100% - 22px),calc(100% - 22px) 100%,0 100%,0 22px);border-color:rgba(245,166,35,.6);border-width:1px 1px 1px 4px}' +
    '#navi[data-style=hex] .plate.pr{border-width:1px 4px 1px 1px}#navi[data-style=hex] .swivel{transform:translateX(-50%)}' +
    '#navi[data-style=clean] .bg:before,#navi[data-style=clean] .bg:after,#navi[data-style=clean] .scan,#navi[data-style=clean] .ring.r2,#navi[data-style=clean] .ring.r3,' +
    '#navi[data-style=clean] .core:before,#navi[data-style=clean] .node:before,#navi[data-style=clean] .node.act::after,#navi[data-style=clean] .plate:before,#navi[data-style=clean] .hx:before{display:none}' +
    '#navi[data-style=clean] .plate.pl,#navi[data-style=clean] .plate.pr{transform:none;animation:none;background:rgba(5,12,30,.94);box-shadow:none;backdrop-filter:none}' +
    '#navi[data-style=clean] .node{background:rgba(5,14,34,.92);box-shadow:none;transform:none}#navi[data-style=clean] .node.act,#navi[data-style=clean] .node:hover{transform:none;box-shadow:0 0 0 2px ' + THEME.gold + '}' +
    '#navi[data-style=clean] .core{background:rgba(6,18,44,.96);box-shadow:none}#navi[data-style=clean] .core svg{animation:none}#navi[data-style=clean] .ring{animation:none;box-shadow:none}' +
    '#navi[data-style=clean] .swivel{transform:translateX(-50%)}#navi[data-style=clean] .hx{filter:none}#navi[data-style=clean] .kpi span{text-shadow:none}' +
    '#navi[data-style=wrist] .orbwrap{top:auto;bottom:4%;left:50%;width:min(30vh,26vw);height:min(30vh,26vw);transform:translate(-50%,0) rotateX(var(--nvTilt,14deg))}' +
    '#navi[data-style=wrist] .node{--nd:clamp(30px,calc(min(30vh,26vw) * .17),46px)}#navi[data-style=wrist] .core b{font-size:10px}' +
    '#navi[data-style=wrist] .plate{top:auto;bottom:4%;height:42vh;width:min(24vw,300px)}#navi[data-style=wrist] .bg{background:radial-gradient(ellipse at 50% 100%,rgba(5,8,20,.7),rgba(5,8,20,.15) 70%)}' +
    '#navi[data-style=wrist] .swivel{bottom:auto;top:3%}#navi[data-style=wrist] .kpis{top:13%;bottom:auto}#navi[data-style=wrist] .bg:after{display:none}';
  /* NAVI THEMES (2026-11-28, owner: theme changer): colour themes on data-theme, saved in localStorage 'shd_navi_theme'.
   * Each theme only re-tints accents/glows via CSS vars; layout styles above stay independent. */
  var THEMES = [['cyan', 'HOLO CYAN', 'the classic cyan + gold terminal'], ['emerald', 'EMERALD', 'emerald glass, gold accents'],
    ['gold', 'ROYAL GOLD', 'gold-forward, cyan accents'], ['violet', 'VOID VIOLET', 'violet + gold'], ['crimson', 'CRIMSON', 'crimson + gold']];
  css += '#navi{--nvA:#00D4FF;--nvB:#1B6CFF;--nvG:#F5A623}' +
    '#navi[data-theme=emerald]{--nvA:#00E5A0;--nvB:#0B8F6A;--nvG:#F5A623}' +
    '#navi[data-theme=gold]{--nvA:#F5A623;--nvB:#B8860B;--nvG:#00D4FF}' +
    '#navi[data-theme=violet]{--nvA:#9B59F5;--nvB:#5B2EE5;--nvG:#F5A623}' +
    '#navi[data-theme=crimson]{--nvA:#FF5A6E;--nvB:#B01030;--nvG:#F5A623}' +
    '#navi .plate{border-color:var(--nvA)}#navi .plate h3{color:var(--nvG);border-bottom-color:var(--nvG)}' +
    '#navi .node{border-color:var(--nvA);color:var(--nvA)}#navi .node small{color:var(--nvA)}' +
    '#navi .core{border-color:var(--nvA)}#navi .core b{text-shadow:0 0 10px var(--nvA)}#navi .core i{color:var(--nvG)}' +
    '#navi .ring{border-color:var(--nvA)}#navi .r3{border-color:var(--nvG)}' +
    '#navi .row{border-left-color:var(--nvA)}#navi .row em{color:var(--nvA)}#navi .row:hover,#navi .row.sel{border-left-color:var(--nvG)}' +
    '#navi button.b{border-color:var(--nvA)}#navi button.b.g{border-color:var(--nvG);color:var(--nvG)}' +
    '#navi .kpi{border-color:var(--nvA)}#navi .kpi b{color:var(--nvA)}#navi .kpi.gd span{color:var(--nvG)}' +
    '#navi .radar{border-color:var(--nvA)}#navi .x{color:var(--nvA);border-color:var(--nvA)}' +
    '#navi .hx.c{filter:drop-shadow(0 8px 12px rgba(0,0,0,.6)) drop-shadow(0 0 20px var(--nvG))}' +
    /* DEEPER BUTTONS (2026-11-28, owner: deepen the buttons): thick key edge, layered shadow, real press travel. */
    '#navi button.b{border-bottom-width:4px;box-shadow:0 8px 14px rgba(0,0,0,.55),0 2px 0 rgba(255,255,255,.12) inset,0 -6px 10px rgba(0,0,0,.35) inset}' +
    '#navi button.b:active{transform:translateY(3px);border-bottom-width:1px;box-shadow:0 2px 4px rgba(0,0,0,.6),0 0 18px var(--nvA)}' +
    '#navi .node{box-shadow:0 14px 20px rgba(0,0,0,.65),0 0 18px var(--nvA),inset 0 -12px 16px rgba(0,0,0,.6),inset 0 4px 8px rgba(255,255,255,.35)}' +
    '#navi .node:active{transform:scale(.94);box-shadow:0 4px 8px rgba(0,0,0,.7),0 0 26px var(--nvG)}' +
    '#navi .hx{box-shadow:0 10px 16px rgba(0,0,0,.55)}#navi .hx:active{transform:translateY(3px) scale(.96)}' +
    '#navi .row:active{transform:translateX(1px) scale(.99)}#navi .x:active{transform:translateY(2px)}' +
    /* RADAR/MAP SCREEN (2026-11-28, owner correction): the radar IS the map — one right-side screen,
     * a RADAR/MAP button switch flips between radar view and the clickable realm map on that same screen. */
    '#navi .nvswitch{display:flex;gap:8px;margin:0 0 8px}#navi .nvswitch button.b{flex:1;margin:0}' +
    '#navi .rmap{width:100%;aspect-ratio:1;display:block;border:1px solid var(--nvA);background:rgba(2,6,16,.9);cursor:pointer;box-shadow:inset 0 0 30px rgba(0,0,0,.6),0 6px 14px rgba(0,0,0,.5)}' +
    '#navi .rmap:active{box-shadow:inset 0 0 30px rgba(0,0,0,.6),0 0 16px var(--nvA)}' +
    /* HORIZONTAL SWIVEL (2026-11-28, owner ref BD87B36C5...015): the deck swings forward/backward on a horizontal
     * yaw instead of the classic vertical tilt. data-swv=horizontal is the default look; the CLASSIC button
     * (top-left) switches back to the classic vertical-tilt swivel exactly as before. Scoped to the HOLO ARC
     * style so HEX DECK / CLEAN keep their flat poses. */
    '#navi .swvbtn{left:2.2%;right:auto}' +
    '#navi[data-swv=horizontal][data-style=holo] .orbwrap{transform:translate(-50%,-50%) rotateX(4deg) rotateY(var(--nvSw,0deg))}' +
    '#navi[data-swv=horizontal][data-style=holo] .plate.pl{transform:rotateY(calc(16deg + var(--nvSw,0deg))) translateZ(-20px)}' +
    '#navi[data-swv=horizontal][data-style=holo] .plate.pr{transform:rotateY(calc(-16deg + var(--nvSw,0deg))) translateZ(-20px)}' +
    '#navi[data-swv=horizontal][data-style=holo] .swivel{transform:translateX(-50%) rotateY(calc(var(--nvSw,0deg) * .5));transition:transform .35s cubic-bezier(.2,.9,.3,1)}';
  /* MARKETS TERMINAL (2026-12-04, Izzo: "horrible and not organized or clean"): Markets becomes ONE solid
   * terminal panel — no orb, no tilted split plates, no KPI/swivel clutter, no debug HUDs over the Navi.
   * Left rail = header + one status line + Trade/Signals/News tabs + prices. Right = the active tab. */
  css += 'body.navi-open #harvest-live-hud,body.navi-open #practiceChip,body.navi-open #practicePanel,body.navi-open .nd-open{display:none!important}' +
    '#navi .rowhead{margin:14px 0 6px;color:var(--nvG);font-size:12px;font-weight:700;letter-spacing:.16em}' +
    '#navi .substatus{font-size:14px;line-height:1.45;color:#BFEFE2;background:rgba(0,229,160,.08);border:1px solid rgba(0,229,160,.28);border-radius:12px;padding:10px 12px;margin:0 0 14px}' +
    '#navi[data-module=markets]{--mkW:min(1020px,94vw);--mkL:292px;--mkTop:max(54px,5vh);--mkBot:max(14px,3vh)}' +
    '#navi[data-module=markets] .bg{background:linear-gradient(180deg,rgba(2,8,14,.96),rgba(2,6,12,.98))}' +
    '#navi[data-module=markets] .bg:before,#navi[data-module=markets] .bg:after,#navi[data-module=markets] .scan,#navi[data-module=markets] .orbwrap,#navi[data-module=markets] .swivel,#navi[data-module=markets] .kpis,#navi[data-module=markets] .slots,#navi[data-module=markets] .swvbtn{display:none!important}' +
    '#navi[data-module=markets] .stage{perspective:none}' +
    '#navi[data-module=markets] .plate{box-sizing:border-box;top:var(--mkTop);bottom:var(--mkBot);padding:20px;background:linear-gradient(160deg,rgba(8,30,34,.98),rgba(3,12,20,.99));border:2px solid rgba(0,229,160,.72);border-radius:18px;clip-path:none;box-shadow:0 24px 70px rgba(0,0,0,.62),0 0 34px rgba(0,229,160,.16),inset 0 1px 0 rgba(255,255,255,.14);overflow:auto;scrollbar-width:thin}' +
    '#navi[data-module=markets] .plate:before{display:none}' +
    '#navi[data-module=markets] .plate.pl{left:calc(50% - var(--mkW)/2);width:var(--mkL);border-right:0;border-radius:18px 0 0 18px;transform:none!important;animation:none!important}' +
    '#navi[data-module=markets] .plate.pr{left:calc(50% - var(--mkW)/2 + var(--mkL));right:auto;width:calc(var(--mkW) - var(--mkL));border-left:1px solid rgba(245,166,35,.55);border-radius:0 18px 18px 0;transform:none!important;animation:none!important}' +
    '#navi[data-module=markets] .plate h3{font-size:22px;letter-spacing:.14em;color:#E8FFF6;border-bottom:1px solid rgba(245,166,35,.65);padding-bottom:10px;margin-bottom:12px;text-shadow:none}' +
    '#navi[data-module=markets] .row{min-height:56px;align-items:center;padding:12px 14px;margin:8px 0;border:1px solid rgba(0,229,160,.24);border-left:4px solid rgba(0,229,160,.45);border-radius:12px;background:rgba(255,255,255,.045);font-size:16px;line-height:1.25;box-shadow:none}' +
    '#navi[data-module=markets] .row:hover,#navi[data-module=markets] .row.sel{transform:none;background:rgba(0,229,160,.13);border-color:rgba(0,229,160,.72);border-left-color:#F5A623}' +
    '#navi[data-module=markets] .row span{min-width:0}#navi[data-module=markets] .row em{font-size:13px;color:#A9D8CE}' +
    '#navi[data-module=markets] .row>em:last-child{flex:0 0 auto;border:1px solid rgba(245,166,35,.55);border-radius:999px;padding:4px 8px;color:#FFD76A;font-size:11px;font-weight:700;letter-spacing:.08em}' +
    '#navi[data-module=markets] .row[data-kind=price],#navi[data-module=markets] .row[data-kind=trend]{min-height:48px;padding:10px 12px;font-size:15px}' +
    '#navi[data-module=markets] .rowhead{margin:18px 0 8px;color:#FFD76A}' +
    '#navi[data-module=markets] .mk-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}' +
    '#navi[data-module=markets] .mk-head h3{margin:0!important;border:0!important;padding:0!important}' +
    '#navi[data-module=markets] .mk-pill{flex:0 0 auto;border:1px solid rgba(245,166,35,.65);border-radius:999px;padding:5px 10px;color:#FFD76A;font-size:11px;font-weight:700;letter-spacing:.1em}' +
    '#navi[data-module=markets] .mk-card{border:1px solid rgba(0,229,160,.28);background:rgba(255,255,255,.045);border-radius:14px;padding:14px;margin:12px 0}' +
    '#navi[data-module=markets] .mk-card h4{margin:0 0 8px;font-size:13px;letter-spacing:.14em;color:#FFD76A}' +
    '#navi[data-module=markets] .mk-line{font-size:16px;line-height:1.45;color:#E8FFF6;margin:4px 0}' +
    '#navi[data-module=markets] .mk-note{font-size:14px;line-height:1.5;color:#BFEFE2;margin:8px 0}' +
    '#navi[data-module=markets] .mk-big{font-size:24px;font-weight:700;color:#fff}' +
    '#navi[data-module=markets] .mk-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}' +
    '#navi[data-module=markets] .mk-actions button.b{flex:1 1 160px;margin:0}' +
    '#navi[data-module=markets] button.b{min-height:48px;padding:12px 16px;border-radius:12px;font-size:14px;margin:8px 8px 0 0}' +
    '#navi[data-module=markets] .empty{padding:12px;border:1px dashed rgba(0,229,160,.3);border-radius:12px;color:#BFEFE2;font-size:15px;line-height:1.5}' +
    '#navi[data-module=markets] .modal>div{width:min(92vw,480px);border-radius:18px;border:2px solid rgba(0,229,160,.72);background:rgba(3,12,20,.99);padding:20px}' +
    '#navi[data-module=markets] input{min-height:48px;font-size:16px;border-radius:10px}' +
    '#navi[data-module=markets] .x{top:12px;right:12px;min-height:40px;border-radius:10px;background:rgba(3,12,20,.92)}' +
    '@media(max-width:820px){#navi[data-module=markets] .plate{padding:16px}#navi[data-module=markets] .plate.pl{left:12px;right:auto;width:calc(100vw - 24px);top:54px;bottom:auto;height:40vh;border-right:2px solid rgba(0,229,160,.72);border-bottom:0;border-radius:18px 18px 0 0}#navi[data-module=markets] .plate.pr{left:12px;right:auto;width:calc(100vw - 24px);top:calc(54px + 40vh);bottom:12px;border-left:2px solid rgba(0,229,160,.72);border-top:1px solid rgba(245,166,35,.55);border-radius:0 0 18px 18px}#navi[data-module=markets] .plate h3{font-size:19px}#navi[data-module=markets] .row{min-height:52px;font-size:15px}#navi[data-module=markets] .mk-actions button.b{flex-basis:140px}}';
  function getTheme() { var v = null; try { v = localStorage.getItem('shd_navi_theme'); } catch (e) { } return THEMES.some(function (s) { return s[0] === v; }) ? v : 'cyan'; }
  function setTheme(v) {
    if (!THEMES.some(function (s) { return s[0] === v; })) return false;
    try { localStorage.setItem('shd_navi_theme', v); } catch (e) { }
    if (root) root.setAttribute('data-theme', v); emit('theme'); return true;
  }
  function getStyle() { var v = null; try { v = localStorage.getItem('shd_navi_style'); } catch (e) { } return STYLES.some(function (s) { return s[0] === v; }) ? v : 'holo'; }
  function setStyle(v) {
    if (!STYLES.some(function (s) { return s[0] === v; })) return false;
    try { localStorage.setItem('shd_navi_style', v); } catch (e) { }
    if (root) root.setAttribute('data-style', v); emit('style'); return true;
  }
  function getSwivel() { try { return localStorage.getItem('shd_navi_swivel') === '1'; } catch (e) { return false; } }
  function setSwivel(on) {
    try { localStorage.setItem('shd_navi_swivel', on ? '1' : '0'); } catch (e) { }
    if (!on && root) { root.style.removeProperty('--nvSw'); root.style.removeProperty('--nvTilt'); }   // back to the static HOLO ARC pose
  }
  /* SWIVEL MODE (2026-11-28, owner): 'horizontal' (default) = forward/backward yaw swing, motion on unless
   * turned off in Settings; 'classic' = the previous vertical-tilt swivel, motion only when Settings enables it. */
  function getSwvMode() { try { return localStorage.getItem('shd_navi_swivel_mode') === 'classic' ? 'classic' : 'horizontal'; } catch (e) { return 'horizontal'; } }
  function swivelOn() {
    if (getSwvMode() === 'horizontal') { try { return localStorage.getItem('shd_navi_swivel') !== '0'; } catch (e) { return true; } }
    return getSwivel();
  }
  function swvBtnLabel() {
    var b = root && root.querySelector('#nvSwvBtn'); if (!b) return;
    var m = getSwvMode();
    b.textContent = m === 'horizontal' ? 'CLASSIC' : 'HORIZONTAL';
    b.title = m === 'horizontal' ? 'Switch to the classic Navi swivel' : 'Switch to the horizontal Navi swivel';
  }
  function setSwvMode(v) {
    v = v === 'classic' ? 'classic' : 'horizontal';
    try { localStorage.setItem('shd_navi_swivel_mode', v); } catch (e) { }
    if (root) {
      root.setAttribute('data-swv', v);
      if (!swivelOn()) { root.style.removeProperty('--nvSw'); root.style.removeProperty('--nvTilt'); }
    }
    swvBtnLabel(); emit('swivelmode'); return true;
  }
  var root, elL, elR, elSw, elKp, elNodes, elCore, modalEl;
  function build() {
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    root = document.createElement('div'); root.id = 'navi'; root.setAttribute('data-style', getStyle()); root.setAttribute('data-theme', getTheme()); root.setAttribute('data-swv', getSwvMode());
    root.innerHTML = '<div class="bg"></div><div class="scan"></div><div class="stage">' +
      '<div class="orbwrap"><div class="ring"></div><div class="ring r2"></div><div class="ring r3"></div><div class="core">' +
      '<svg viewBox="0 0 64 64" fill="none" stroke="' + THEME.cyan + '" stroke-width="3"><path d="M10 8l18 6 4 42-14-10zM54 8L36 14l-4 42 14-10z"/></svg><b>SHADDAI NAVI</b><i id="nvAgent"></i></div><div id="nvNodes"></div></div>' +
      '<div class="plate pl" id="nvL"></div><div class="plate pr" id="nvR"></div>' +
      '<div class="swivel" id="nvSw"></div><div class="kpis" id="nvKp"></div><div class="slots" id="nvSlots"></div><button type="button" class="x swvbtn" id="nvSwvBtn" aria-label="Switch Navi swivel style">CLASSIC</button><button type="button" class="x" id="nvX" aria-label="Close Navi">ESC · CLOSE</button></div>';
    document.body.appendChild(root);
    root.addEventListener('mousemove', function (e) {   // swivel: pointer parallax (cheap: two CSS vars, no layout). Horizontal mode (2026-11-28): pointer X drives the forward/backward yaw, tilt stays near-flat. Classic mode: the previous vertical-tilt mapping, only when Settings enables it.
      if (!swivelOn()) return;
      var sw, tl;
      if (getSwvMode() === 'horizontal') { sw = ((e.clientX / innerWidth) - 0.5) * 26; tl = 4 - ((e.clientY / innerHeight) - 0.5) * 4; }
      else { sw = ((e.clientX / innerWidth) - 0.5) * 18; tl = 14 - ((e.clientY / innerHeight) - 0.5) * 12; }
      root.style.setProperty('--nvSw', sw.toFixed(1) + 'deg'); root.style.setProperty('--nvTilt', tl.toFixed(1) + 'deg');
    });
    elL = root.querySelector('#nvL'); elR = root.querySelector('#nvR'); elSw = root.querySelector('#nvSw'); elKp = root.querySelector('#nvKp');
    elNodes = root.querySelector('#nvNodes'); elCore = root.querySelector('#nvAgent');
    root.querySelector('#nvX').onclick = close;
    root.querySelector('#nvSwvBtn').onclick = function () { setSwvMode(getSwvMode() === 'horizontal' ? 'classic' : 'horizontal'); };
    swvBtnLabel();
    root.querySelector('.bg').onclick = function () { if (!modalEl) close(); };
    MODULES.forEach(function (m, i) {
      var a = (i / MODULES.length) * Math.PI * 2 - Math.PI / 2, n = document.createElement('div');
      n.className = 'node'; n.dataset.m = m.id; n.style.left = (50 + 50 * Math.cos(a)) + '%'; n.style.top = (50 + 50 * Math.sin(a)) + '%';
      n.innerHTML = icon(m.id) + '<small>' + m.label + '</small>'; n.title = m.label; n.setAttribute('role', 'button'); n.tabIndex = 0; n.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setModule(m.id); } }; n.onclick = function () { setModule(m.id); }; elNodes.appendChild(n);
    });
    var sl = root.querySelector('#nvSlots');
    SLOTS.forEach(function (s) {
      var e = document.createElement('span'); e.textContent = s.toUpperCase(); e.style.display = 'none'; e.dataset.s = s;
      e.onclick = function () { var f = S.flags.slots[s]; if (f) f(); }; sl.appendChild(e);
    });
    var btn = document.createElement('button'); btn.type = 'button'; btn.id = 'naviBtn'; btn.textContent = 'NAVI [Y]'; btn.setAttribute('aria-label', 'Open Navi terminal'); btn.onclick = toggle; document.body.appendChild(btn);
    var wp = document.createElement('div'); wp.id = 'naviWp'; document.body.appendChild(wp);
    var ts = document.createElement('div'); ts.id = 'naviToasts'; document.body.appendChild(ts);
    // WAVE2 (issue #4): one physical scroll gesture fires dozens of wheel events; each used to run a full
    // setModule -> render. Coalesce to at most one module step + render per animation frame.
    var wheelRaf = 0, wheelDir = 0;
    root.addEventListener('wheel', function (e) { if (e.target.closest && e.target.closest('.plate')) return; wheelDir = e.deltaY > 0 ? 1 : -1; e.preventDefault();
      if (wheelRaf) return;
      wheelRaf = requestAnimationFrame(function () { wheelRaf = 0; setModule(step(wheelDir)); });
    }, { passive: false });
    var tx = null; root.addEventListener('touchstart', function (e) { tx = e.touches[0].clientX; }, { passive: true });
    root.addEventListener('touchend', function (e) { if (tx == null) return; var d = e.changedTouches[0].clientX - tx; if (Math.abs(d) > 60 && !(e.target.closest && e.target.closest('.plate'))) setModule(step(d < 0 ? 1 : -1)); tx = null; }, { passive: true });
  }

  function idx() { return Math.max(0, MODULES.findIndex(function (m) { return m.id === S.module; })); }
  function step(d) { return MODULES[(idx() + d + MODULES.length) % MODULES.length].id; }

  /* ---------------- module renderers: each returns {title, list:[{id,t,s,tag}], empty, detail(item)->html, bind(item,el)} ---------------- */
  var selected = null;
  var mapView = 'radar'; try { if (localStorage.getItem('shd_navi_mapview') === 'map') mapView = 'map'; } catch (e) { }   // right-screen RADAR/MAP switch state
  function setMapView(v) { mapView = v === 'map' ? 'map' : 'radar'; try { localStorage.setItem('shd_navi_mapview', mapView); } catch (e) { } return mapView; }
  var M = {};

  /* REAL INVENTORY (owner 2026-10-01 Navi upgrade): built live from the game systems — operatives you own (skins), mounts/boards you own, and the shared item bag (crops, perk kits). No demo data. */
  function realInventory() {
    var out = [], WO = window.WorldOperatives, WM = window.WorldMounts, IV = window.ShdInv, cur = window._playerCharacter;
    if (WO) WO.list().forEach(function (o) { if (o.owned) out.push({ id: 'op:' + o.code, cat: 'Skins', name: o.name, rarity: o.base ? 'Base operative' : 'Council operative', power: o.base ? 8 : Math.round(o.price / 100), tradable: false, equipped: cur === o.code, img: o.portrait }); });
    if (WM) WM.owned().forEach(function (m) { var d = WM.def(m.id); if (d) out.push({ id: 'mt:' + m.id, cat: 'Mounts', name: d.name, rarity: d.flying ? 'Flying · hp ' + m.hp : 'hp ' + m.hp, power: Math.round((d.price || 0) / 100), tradable: false, equipped: S.flags.mountedId === 'mt:' + m.id }); });
    if (IV) { var all = IV.all(); Object.keys(all).forEach(function (k) { var crop = /^crop-/.test(k); out.push({ id: 'it:' + k, cat: crop ? 'Consumables' : 'Gear', name: k.replace(/^crop-/, '').replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }) + ' x' + all[k], rarity: crop ? 'Harvest' : 'Kit', power: 0, tradable: false, equipped: false }); }); }
    return out;
  }
  M.inv = function () {
    S.inventory = realInventory();
    var cats = ['Skins', 'Skills', 'Mounts', 'Gear', 'Consumables', 'Quest'], out = [];
    cats.forEach(function (c) { var arr = S.inventory.filter(function (i) { return i.cat === c; }); if (arr.length) { out.push({ head: c + ' · ' + arr.length }); arr.forEach(function (i) { out.push({ id: i.id, t: i.name, s: i.rarity, tag: i.equipped ? 'EQUIPPED' : '' }); }); } });
    out.unshift({ id: 'mounts-store', t: 'Mounts & Travel', s: 'your rides, boards, ships, cars - buy, summon, stow (also the I key)', tag: 'OPEN' });
    return {
      title: 'ITEMS', list: out, empty: 'Your bag is empty. Visit the Market or finish a bounty.',
      detail: function (id) {
        if (id === 'mounts-store') return '<h3>Mounts &amp; Travel</h3><div>Mounts, hover cars, race ships and hoverboards: buy with Sparks, summon, stow. Boards: O to ride.</div><button class="b g" data-a="mounts">OPEN MOUNTS &amp; TRAVEL</button>';
        var it = S.inventory.filter(function (x) { return x.id === id; })[0]; if (!it) return '<div class="empty">Select an item.</div>';
        var home = S.flags.hasHome;
        return '<h3>' + esc(it.name) + '</h3><div>' + esc(it.cat) + ' · ' + esc(it.rarity) + '</div><div style="margin:8px 0">POWER ' + it.power + ' · ' + (it.tradable ? 'TRADABLE' : 'SOULBOUND') + '</div>' +
          (it.img ? '<div style="height:150px;border:1px solid rgba(0,212,255,.4);background:#050814 center/contain no-repeat url(' + it.img + ')"></div>' : '<div style="height:60px;border:1px dashed rgba(0,212,255,.4);display:flex;align-items:center;justify-content:center;color:#6f93b3">' + esc(it.cat) + '</div>') +
          '<button class="b" data-a="equip">' + (it.equipped ? 'UNEQUIP' : 'EQUIP') + '</button>' +
          '<button class="b g" data-a="home"' + (home ? '' : ' disabled title="No home yet"') + '>SEND TO HOME</button>' + (home ? '' : '<div class="empty">No home yet — claim a plot.</div>') +
          '<button class="b" data-a="drop"' + (it.tradable ? '' : ' disabled') + '>DROP</button>';
      },
      act: function (id, a) {
        if (id === 'mounts-store') { if (a === 'mounts') { var MR = window.__mountRide; close(); if (MR && MR.panel) MR.panel(); else toast('Mounts are not ready yet'); } return; }
        var it = S.inventory.filter(function (x) { return x.id === id; })[0]; if (!it) return;
        if (a === 'equip' && /^op:/.test(id)) { if (window.setPlayerCharacter) { window.setPlayerCharacter(id.slice(3)); toast('Switching to ' + it.name + '...'); } return; }
        if (a === 'equip' && /^mt:/.test(id)) { var R = window.__mountRide, mid = id.slice(3); if (R) { if (S.flags.mountedId === id) { R.stow(); S.flags.mountedId = null; } else { R.summon(mid, true); S.flags.mountedId = id; } } return; }
        if (a === 'equip' && /^it:/.test(id)) { toast('Use this at an office, the farm or the exchange.'); return; }
        if (a === 'equip') {
          it.equipped = !it.equipped;
          if (it.cat === 'Mounts') { S.flags.mountedId = it.equipped ? it.id : null; if (hooks().onEquipMount) hooks().onEquipMount(S.flags.mountedId); }
        } else if (a === 'home') { if (hooks().onSendHome) hooks().onSendHome(id); toast('Sending ' + it.name + ' to home…'); }
        else if (a === 'drop') S.inventory = S.inventory.filter(function (x) { return x.id !== id; });
      }
    };
  };

  // real world places: Colosseum door, maglev stations (harvested live; nothing is hard-coded to a guess)
  function colosseumPin() { var d = window.__colosseumExt && window.__colosseumExt.door; return d ? { id: 'colo', t: 'Colosseum Door', kind: 'Colosseum', x: d[0], z: d[1] } : null; }
  function harvestPins() {
    var out = [], c = colosseumPin(); if (c) out.push(c);
    try { var st = window.__worldTransitApi && window.__worldTransitApi.stations; if (st) st.forEach(function (q) { out.push({ id: 'st-' + q.id, t: (q.name || q.id) + ' Station', kind: 'Train', x: q.x, z: q.z }); }); } catch (e) { }
    // 2026-10-04 (owner: "get to things easier"): the big destinations are always on the map
    try { var hp = window.__hoverPark; if (hp && hp.entrance) out.unshift({ id: 'park', t: 'Hoverskate Park', kind: 'Park', x: hp.entrance.x, z: hp.entrance.z }); } catch (e) { }
    try { var ent = window.__entrances; if (ent) ent.forEach(function (q) { out.push({ id: 'door-' + q.code, t: q.code + ' Building', kind: 'Building', x: q.x + q.nx * 30, z: q.z + q.nz * 30 }); }); } catch (e) { }
    out.unshift({ id: 'academy', t: 'The Athenaeum (Academy)', kind: 'Academy', x: 3958.8, z: -3117.6 });
    return out;
  }
  /* Wayfinding units: the world runs ~7 units per 1.8 m body height, so distances read in metres everywhere
   * (map list, radar detail and the waypoint banner must agree). North is -Z. */
  var M_PER_UNIT = 1.8 / 7;
  function fmtDist(units) { var m = units * M_PER_UNIT; return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m'; }
  function bearing(dx, dz) { var a = Math.atan2(dx, -dz); var dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']; return dirs[Math.round(((a * 180 / Math.PI) + 360) % 360 / 45) % 8]; }
  function knownPins() {
    var pins = S.pins.concat(harvestPins());
    try { var c = window.__w3dDebug && window.__w3dDebug.cityActions; if (c && c.markers) c.markers.slice(0, 40).forEach(function (m) { if (m && m.x != null) pins.push({ id: 'm' + m.name, t: m.name, kind: 'Marker', x: m.x, z: m.z }); }); } catch (e) { }
    var seen = {}, out = [];   // one row per place: registered pins and harvested pins can name the same spot twice
    pins.forEach(function (p) { if (!p || p.x == null || seen[p.id]) return; seen[p.id] = 1; out.push(p); });
    return out;
  }
  /* REALM MAP (2026-11-28): the actual realm layout on the right screen's MAP view — biomes, transit ring, sectors,
   * landmarks, stations and pins with icons. Click a spot to set the waypoint there. */
  function hexCss(c) { return '#' + ('000000' + (c >>> 0).toString(16)).slice(-6); }
  function realmSpots() {
    var L = window.WORLD_LAYOUT, out = [];
    if (L) {
      (L.sectors || []).forEach(function (q) { out.push({ id: 'sec-' + q.code, t: q.name, kind: 'Sector', x: q.pos[0], z: q.pos[1], color: hexCss(q.color || 0x00D4FF), glyph: q.code.slice(0, 1) }); });
      (L.landmarks || []).forEach(function (q) { out.push({ id: 'lm-' + q.id, t: q.name, kind: q.id === 'colosseum' ? 'Colosseum' : 'Landmark', x: q.pos[0], z: q.pos[1], color: hexCss(q.color || 0xF5A623), glyph: q.id === 'colosseum' ? 'C' : 'B' }); });
      (L.stations || []).forEach(function (q) { out.push({ id: 'stn-' + q.id, t: q.name, kind: 'Train', x: q.pos[0], z: q.pos[1], color: '#E8F6FF', glyph: 'T' }); });
      if (L.spawn) out.push({ id: 'spawn', t: 'Spawn', kind: 'Spawn', x: L.spawn[0], z: L.spawn[2], color: '#F5A623', glyph: 'S' });
    }
    knownPins().forEach(function (q) { out.push({ id: q.id, t: q.t, kind: q.kind, x: q.x, z: q.z, color: '#F5A623', glyph: (q.kind || '?').slice(0, 1) }); });
    return out;
  }
  /* SUB-BIOME LABELS (2026-12-01): the 18 labels world-sub-biomes publishes (window.__subBiomeLabels)
   * drawn on this same right screen — villages + sub-biomes get readable names on the MAP canvas and
   * dots on the RADAR view; station anchors already carry their 'T' glyphs, so no duplicate text. */
  function subBiomeSpots() {
    var ls = window.__subBiomeLabels;
    if (!ls && window.WorldSubBiomes && window.WORLD_LAYOUT) { try { ls = window.WorldSubBiomes.labels(window.WORLD_LAYOUT); } catch (e) { } }
    if (!ls) return [];
    var radii = {}, accents = {};
    if (window.WorldSubBiomes) (window.WorldSubBiomes.SUB_BIOMES || []).forEach(function (sb) { radii[sb.id] = sb.radius; accents[sb.id] = hexCss(sb.accent); });
    return ls.filter(function (l) { return l.kind === 'sub-biome' || l.kind === 'village'; }).map(function (l) {
      return { id: 'sb-' + l.id, t: l.name, kind: l.kind === 'village' ? 'Village' : 'Sub-biome', x: l.x, z: l.z, village: l.kind === 'village', radius: radii[l.id] || 0, color: accents[l.id] || '#54E0FF' };
    });
  }
  function drawRealmMap(cv) {
    if (!cv || !cv.getContext) return;
    var L = window.WORLD_LAYOUT, W = cv.width, H = cv.height, g = cv.getContext('2d');
    var ext = (L && L.half) || 2600, sc = (W / 2 - 14) / ext, cx = W / 2, cy = H / 2;
    var X = function (x) { return cx + x * sc; }, Y = function (z) { return cy + z * sc; };
    g.clearRect(0, 0, W, H); g.fillStyle = '#020610'; g.fillRect(0, 0, W, H);
    if (L) (L.biomes || []).forEach(function (b) { g.beginPath(); g.arc(X(b.center[0]), Y(b.center[1]), Math.max(6, b.radius * sc), 0, 7); g.fillStyle = hexCss(b.color || 0x1B6CFF); g.globalAlpha = .22; g.fill(); g.globalAlpha = 1; g.strokeStyle = hexCss(b.color || 0x1B6CFF); g.globalAlpha = .5; g.stroke(); g.globalAlpha = 1; });
    if (L && L.transit) { g.beginPath(); g.arc(cx, cy, L.transit.radius * sc, 0, 7); g.strokeStyle = '#F5A623'; g.globalAlpha = .55; g.stroke(); g.globalAlpha = 1; }
    if (L && L.city) { g.beginPath(); g.arc(cx, cy, L.city.radius * sc, 0, 7); g.strokeStyle = '#00D4FF'; g.globalAlpha = .5; g.stroke(); g.globalAlpha = 1; }
    if (L) (L.roads || []).forEach(function (r) { var a = L.sector(r[0]), b = L.sector(r[1]); if (!a || !b) return; g.beginPath(); g.moveTo(X(a.pos[0]), Y(a.pos[1])); g.lineTo(X(b.pos[0]), Y(b.pos[1])); g.strokeStyle = 'rgba(232,246,255,.25)'; g.stroke(); });
    realmSpots().forEach(function (q) {
      var x = X(q.x), y = Y(q.z); if (x < 4 || y < 4 || x > W - 4 || y > H - 4) return;
      g.beginPath(); g.arc(x, y, 14, 0, 7); g.fillStyle = 'rgba(2,6,16,.92)'; g.fill(); g.strokeStyle = q.color; g.lineWidth = 3; g.stroke();
      g.fillStyle = q.color; g.font = 'bold 16px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(q.glyph, x, y + 1);
      if (q.kind === 'Colosseum' || q.id === 'spawn' || q.id === 'lm-marketplace') { g.font = 'bold 15px sans-serif'; g.fillStyle = '#E8F6FF'; g.fillText(q.t.replace('Southern ', ''), x, y - 24); }
    });
    // sub-biome labels: accent-tinted area ring + name (villages gold, placed first); greedy
    // declutter shifts a colliding name down a line instead of stacking text (no clutter rule).
    var sbSpots = subBiomeSpots().sort(function (a, b) { return (b.village ? 1 : 0) - (a.village ? 1 : 0); }), placed = [];
    sbSpots.forEach(function (q) {
      var x = X(q.x), y = Y(q.z); if (x < 4 || y < 4 || x > W - 4 || y > H - 4) return;
      if (!q.village && q.radius) { g.beginPath(); g.arc(x, y, Math.max(8, q.radius * sc), 0, 7); g.strokeStyle = q.color; g.globalAlpha = .4; g.lineWidth = 1.5; g.stroke(); g.globalAlpha = .07; g.fillStyle = q.color; g.fill(); g.globalAlpha = 1; }
      g.beginPath(); g.arc(x, y, q.village ? 4 : 3, 0, 7); g.fillStyle = q.village ? '#FFD45E' : q.color; g.fill();
      g.font = (q.village ? 'bold 16px' : '600 15px') + ' sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      var w = g.measureText(q.t).width, ly = y + (q.village ? 15 : -14);
      for (var s = 0; s < 3; s++) { var hit = placed.some(function (b) { return Math.abs(b.x - x) < (b.w + w) / 2 + 4 && Math.abs(b.y - ly) < 17; }); if (!hit) break; ly += 17; }
      placed.push({ x: x, y: ly, w: w });
      g.strokeStyle = 'rgba(2,6,16,.9)'; g.lineWidth = 4; g.strokeText(q.t, x, ly);
      g.fillStyle = q.village ? '#FFD45E' : '#DFF4FF'; g.fillText(q.t, x, ly);
    });
    var pp = window.__w3dDebug && window.__w3dDebug.playerPos;
    if (pp) { g.beginPath(); g.arc(X(pp.x), Y(pp.z), 6, 0, 7); g.fillStyle = '#00D4FF'; g.fill(); g.strokeStyle = '#E8F6FF'; g.stroke(); }
    if (S.waypoint) { g.beginPath(); g.arc(X(S.waypoint.x), Y(S.waypoint.z), 13, 0, 7); g.strokeStyle = '#F5A623'; g.lineWidth = 2; g.stroke(); }
    g.fillStyle = '#F5A623'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.fillText('N', cx, 12);
    cv._ext = ext;
  }
  function realmMapClick(cv, e) {
    var r = cv.getBoundingClientRect(), ext = cv._ext || 2600;
    var wx = ((e.clientX - r.left) / r.width - .5) * 2 * ext, wz = ((e.clientY - r.top) / r.height - .5) * 2 * ext;
    var best = null, bd = ext * .07;
    realmSpots().concat(subBiomeSpots()).forEach(function (q) { var d = Math.hypot(q.x - wx, q.z - wz); if (d < bd) { bd = d; best = q; } });
    if (best) { selected = best.id; setWaypoint({ x: best.x, z: best.z, label: best.t, kind: best.kind }); }
    else setWaypoint({ x: Math.round(wx), z: Math.round(wz), label: 'Map point', kind: 'Point' });
    render();
  }
  M.map = function () {
    var pins = knownPins(), pp0 = window.__w3dDebug && window.__w3dDebug.playerPos;
    if (pp0) pins = pins.slice().sort(function (a, b) { return Math.hypot(a.x - pp0.x, a.z - pp0.z) - Math.hypot(b.x - pp0.x, b.z - pp0.z); });   // nearest first
    return {
      title: 'MAP', list: pins.map(function (p) { var d = pp0 ? Math.hypot(p.x - pp0.x, p.z - pp0.z) : null; return { id: p.id, t: p.t, s: p.kind + (d != null ? ' · ' + fmtDist(d) + ' ' + bearing(p.x - pp0.x, p.z - pp0.z) : ''), tag: (S.waypoint && S.waypoint.x === p.x && S.waypoint.z === p.z) ? 'TARGET' : '' }; }),
      empty: 'No pins yet. The world registers places here as you discover them.',
      detail: function (id) {
        var pp = window.__w3dDebug && window.__w3dDebug.playerPos, dots = '<u class="me" style="left:50%;top:50%"></u>';
        var p = pins.filter(function (x) { return x.id === id; })[0];
        // radar auto-zooms: fit the selected pin (or every pin) instead of a fixed ~100 m window that showed nothing
        var R = 400; if (pp) { var far = 0; (p ? [p] : pins).forEach(function (q) { far = Math.max(far, Math.abs(q.x - pp.x), Math.abs(q.z - pp.z)); }); R = Math.max(400, far * 2.3); }
        pins.forEach(function (q) { if (!pp) return; var dx = (q.x - pp.x) / R, dz = (q.z - pp.z) / R; if (Math.abs(dx) < .5 && Math.abs(dz) < .5) dots += '<u title="' + esc(q.t) + '" style="left:' + (50 + dx * 100) + '%;top:' + (50 + dz * 100) + '%' + (q === p ? ';background:#e8c45c;width:10px;height:10px' : '') + '"></u>'; });
        subBiomeSpots().forEach(function (q) { if (!pp) return; var dx = (q.x - pp.x) / R, dz = (q.z - pp.z) / R; if (Math.abs(dx) < .5 && Math.abs(dz) < .5) dots += '<u title="' + esc(q.t) + '" style="left:' + (50 + dx * 100) + '%;top:' + (50 + dz * 100) + '%;background:' + (q.village ? '#FFD45E' : q.color) + ';box-shadow:0 0 8px ' + (q.village ? '#FFD45E' : q.color) + ';width:6px;height:6px;margin:-3px"></u>'; });
        var dist = (p && pp) ? Math.hypot(p.x - pp.x, p.z - pp.z) : null;
        var sw = '<div class="nvswitch"><button class="b' + (mapView === 'radar' ? ' g' : '') + '" data-a="view:radar">RADAR</button><button class="b' + (mapView === 'map' ? ' g' : '') + '" data-a="view:map">MAP</button></div>';
        var screen = mapView === 'map'
          ? '<canvas class="rmap" id="nvRealmMap" width="640" height="640" title="Realm map — click a spot to set your waypoint"></canvas><div style="font-size:11px;color:#7fa8c8;margin-top:4px">Click a spot to set your waypoint · cyan = you · gold ring = target</div>'
          : '<div class="radar">' + dots + '</div><div style="font-size:11px;color:#7fa8c8;margin-top:4px">cyan = you · gold = selected · N up</div>';
        return '<h3>' + (p ? esc(p.t) : (mapView === 'map' ? 'REALM MAP' : 'RADAR')) + '</h3>' + sw + screen + (p ? '<div style="margin-top:8px">' + esc(p.kind) + (dist != null ? ' · ' + fmtDist(dist) + ' away · ' + bearing(p.x - pp.x, p.z - pp.z) : '') + (p.when ? ' · ' + esc(p.when) : '') + '</div>' +
          '<button class="b g" data-a="go">TRAVEL</button><button class="b" data-a="wp">SET WAYPOINT</button>' : '') + '<button class="b" data-a="clr">CLEAR</button>';
      },
      act: function (id, a) {
        if (/^view:/.test(a || '')) return setMapView(a.slice(5));   // RADAR/MAP switch on the same right screen
        if (a === 'clr') return clearWaypoint();
        var p = pins.filter(function (x) { return x.id === id; })[0]; if (!p) return;
        if (a === 'go') {   // TRAVEL: fast-travel next to the place (height comes from the terrain each frame); also leaves a waypoint
          var pp = window.__w3dDebug && window.__w3dDebug.playerPos; if (!pp) return;
          var I = window.__w3dDebug.interiors; if (I && I.isInside && I.isInside() && I.exit) try { I.exit(); } catch (e) { }
          pp.x = p.x; pp.z = p.z + 12; setWaypoint({ x: p.x, z: p.z, label: p.t, kind: p.kind }); toast('Travelled to ' + p.t);
          try { window.Navi.close(); } catch (e) { } return;
        }
        setWaypoint({ x: p.x, z: p.z, label: p.t, kind: p.kind });
      }
    };
  };

  // CHAT (2026-10-15): pick a display name once (stored locally, sent with every message), then talk on Nearby / Global /
  // Party / Agent. world-navi-chat.js relays the channels through /api/mp and feeds replies back via Navi.chatSet().
  var NAME_KEY = 'shd_display_name', NAME_RE = /^[A-Za-z0-9_ .-]{2,24}$/;
  function myName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; } }
  M.chat = function () {
    var ch = S.chat.channel, log = S.chat.log[ch], name = myName();
    return {
      title: 'CHAT', list: ['Nearby', 'Global', 'Party', 'Agent'].map(function (c) { return { id: c, t: c, s: S.chat.log[c].length + ' msgs' }; }),
      empty: '', selId: ch,
      detail: function () {
        if (!name) return '<h3>Choose your name</h3><div style="opacity:.75;margin-bottom:8px">This is how other players and agents see you in chat. 2-24 letters, numbers, space, dot, dash or underscore.</div>' +
          '<input id="nvNameIn" placeholder="Your name" maxlength="24"><button class="b g" data-a="name">JOIN CHAT</button>';
        return '<h3>#' + esc(ch) + ' <small style="opacity:.6;font-weight:400">as ' + esc(name) + '</small></h3><div style="max-height:46vh;overflow:auto">' + (log.length ? log.map(function (m) { return '<div><em style="color:' + (m.me ? THEME.gold : THEME.cyan) + '">' + esc(m.u) + '</em>: ' + esc(m.t) + '</div>'; }).join('') : '<div style="opacity:.6">No messages yet. Say hi.</div>') +
          '</div><input id="nvChatIn" placeholder="Type message…" maxlength="240"><button class="b" data-a="send">SEND</button>';
      },
      act: function (id, a) {
        if (!a) { S.chat.channel = id; return; }
        if (a === 'name') {
          var ni = root.querySelector('#nvNameIn'), nv = ni && ni.value.trim();
          if (!nv || !NAME_RE.test(nv)) { toast('Name: 2-24 letters, numbers, space . - _'); return; }
          try { localStorage.setItem(NAME_KEY, nv); } catch (e) { }
          if (hooks().onName) hooks().onName(nv); toast('Welcome, ' + nv); return;
        }
        var el = root.querySelector('#nvChatIn'), t = el && el.value.trim(); if (!t) return;
        S.chat.log[ch].push({ u: name || 'you', t: t, me: true, at: Date.now() });
        if (S.chat.log[ch].length > 80) S.chat.log[ch].splice(0, S.chat.log[ch].length - 80);
        if (hooks().sendChat) hooks().sendChat(ch, t, name);
      }
    };
  };

  var SPARK_EVENTS = [
    { id: 'ev1', t: 'Dragons Colosseum · 1v1 Agent', s: 'Entry 50 ✦', pin: { x: 0, z: 1500, label: 'Colosseum Door', kind: 'Colosseum' } },
    { id: 'ev2', t: 'Cosmetic Wager Bracket', s: 'Entry: 1 skin', pin: { x: 0, z: 1500, label: 'Colosseum Door', kind: 'Colosseum' } }
  ];
  var RACE_ENTRY = { casual: 25, ranked: 50 };
  function raceRows() { var WR = window.WorldRace; return WR ? Object.keys(WR.CIRCUITS).map(function (k) { var c = WR.CIRCUITS[k]; return { id: 'race:' + k, t: '' + c.name, s: c.laps + ' laps · ' + c.gates.length + ' gates' + (c.prime ? ' · PRIME' : ''), tag: 'RACE' }; }) : []; }
  function raceDetail(id) {
    var WR = window.WorldRace, c = WR.CIRCUITS[id.slice(5)], kinds = {}; c.gates.forEach(function (g) { kinds[g.kind] = (kinds[g.kind] || 0) + 1; });
    return '<h3>' + esc(c.name.toUpperCase()) + '</h3><div>' + c.laps + ' laps · rooms: ' + esc(c.rooms.join(' → ')) + '</div><div style="margin:6px 0">Gates: ' + Object.keys(kinds).map(function (k) { return kinds[k] + ' ' + k; }).join(' · ') + '</div>' +
      '<div class="empty">Score = time + capped trick bonus (8%) − wash 1.2 s − missed pad gate 0.8 s.' + (c.lavaKill ? ' Lava = DNF.' : '') + ' Ranked heats: no pocket vials (Pad Rush, Foil Sip). Crates and track pads only.</div>' +
      '<button class="b g" data-a="race-casual">ENTER CASUAL · ' + RACE_ENTRY.casual + ' ✦</button><button class="b g" data-a="race-ranked">ENTER RANKED · ' + RACE_ENTRY.ranked + ' ✦</button><div class="empty">Ghost of the record line = Sparks cosmetic, never a faster board.</div>';
  }
  M.sparks = function () {
    return {
      title: 'SPARKS · COLOSSEUM · RACES', list: SPARK_EVENTS.map(function (e) { return { id: e.id, t: e.t, s: e.s }; }).concat(raceRows()), empty: 'No sparks event this hour.',
      detail: function (id) {
        if (id && id.indexOf('race:') === 0 && window.WorldRace) return raceDetail(id);
        var e = SPARK_EVENTS.filter(function (x) { return x.id === id; })[0];
        var stats = '<h3>STATS</h3><div>Dragons slain ' + S.stats.dragonsSlain + ' · Trades ' + S.stats.trades + ' · Classes ' + S.stats.classes + ' · Record ' + S.stats.colosseum + '</div>';
        if (!e) return '<div class="empty">Pick an event. Sign-up routes you to the door — the fight does not start from the menu.</div>' + stats;
        return '<h3>' + esc(e.t) + '</h3><div>' + esc(e.s) + '</div><button class="b g" data-a="su">SIGN UP</button><button class="b" data-a="vs">VS REQUEST</button>' + stats;
      },
      act: function (id, a) {
        if (id && id.indexOf('race:') === 0 && (a === 'race-casual' || a === 'race-ranked')) {
          var ranked = a === 'race-ranked', cost = ranked ? RACE_ENTRY.ranked : RACE_ENTRY.casual, cid = id.slice(5), circ = window.WorldRace.CIRCUITS[cid];
          if (circ.prime && !(window.NaviState && window.NaviState.flags && window.NaviState.flags.riftTicket)) { toast('Rift Cut is Prime: you need a Rift Ticket (Academy).'); return; }
          if (!window.ShdSparks || !window.ShdSparks.spend(cost, 'race-entry', cid)) { toast('Not enough Sparks (' + cost + ')'); return; }
          S.schedule.push({ id: 'race-' + cid, t: circ.name + (ranked ? ' (ranked)' : '') }); if (hooks().onRaceEnter) hooks().onRaceEnter(cid, ranked); toast('Entered ' + circ.name + ' — head to the Forum gate'); return;
        }
        var e = SPARK_EVENTS.filter(function (x) { return x.id === id; })[0]; if (!e) return;
        if (a === 'su') { S.schedule.push({ id: e.id, t: e.t }); var cp = colosseumPin(); setWaypoint(cp ? { x: cp.x, z: cp.z, label: 'Colosseum Door', kind: 'Colosseum' } : e.pin); if (hooks().onSparksSignup) hooks().onSparksSignup(e.id); toast('Signed up. Navi will guide you to the door.'); }
        if (a === 'vs') toast('VS request: choose a target (coming with multiplayer roster).');
      }
    };
  };

  var NEWS = [{ id: 'n1', t: 'Colosseum bracket opens', s: 'Tournament' }, { id: 'n2', t: 'Arctic realm trailer drops', s: 'World' }, { id: 'n3', t: 'Train line 2 online', s: 'World' }];
  /* SIGNALS (owner 2026-10-01: Navi subscriptions): ZEROX call feed. The SERVER decides what you may see (free = delayed 3-call preview, paid = live feed with entry/stop/target);
   * this module only renders what the server returned. Auth: the session token (localStorage shd_token) if any. Never fakes data: offline = says so. */
  var SIG = { state: 'idle', data: null, at: 0, stale: false };
  function sigLoad() {
    if (SIG.state === 'loading' || (SIG.state === 'ready' && Date.now() - SIG.at < 30000)) return;
    if (SIG.state === 'error' && Date.now() - SIG.at < 15000) return; // pace retries; a failed refresh is not retried on every render
    SIG.state = 'loading';
    var h = {}; try { var tk = localStorage.getItem('shd_token'); if (tk) h.Authorization = 'Bearer ' + tk; } catch (e) { }
    var base = (window.SHADDAI_API_BASE || '').replace(/\/$/, '');
    // A server ok:false answer is authoritative (visibility revoked) and clears; a transport failure keeps
    // the last good read on screen, flagged stale so it never reads as a live call.
    fetch(base + '/api/navi/signals', { headers: h, cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) { SIG.data = j && j.ok ? sigClean(j) : null; SIG.state = j && j.ok ? 'ready' : 'error'; SIG.stale = false; SIG.at = Date.now(); invalidateView(); render(); }).catch(function () { SIG.state = 'error'; SIG.stale = !!SIG.data; SIG.at = Date.now(); invalidateView(); render(); });
  }
  M.signals = function () {
    sigLoad(); var d = SIG.data, list = [];
    sigCalls(d).forEach(function (c, i) { list.push({ id: 'sg' + i, t: (c.symbol || c.name || '?') + (c.chain ? ' · ' + c.chain : ''), s: d.live ? (sigPeak(c) || 'live') : sigAge(c), tag: SIG.stale ? 'STALE' : d.live ? 'LIVE' : 'DELAYED' }); });
    return { title: 'SIGNALS · ' + (d ? sigWord(d, SIG.stale) : (SIG.state === 'loading' ? 'LOADING' : 'OFFLINE')), list: list, empty: SIG.state === 'error' ? 'Signals are offline right now.' : (SIG.state === 'loading' || SIG.state === 'idle' ? 'Loading ZEROX signals…' : 'No calls yet.'),
      detail: function (id) {
        var c = sigCalls(d)[+String(id).slice(2)] || null, up = d && isRow(d.upgrade) ? d.upgrade : {}, upMsg = typeof up.msg === 'string' && up.msg ? up.msg : 'Live ZEROX signals are part of the paid Navi plans.', upPath = typeof up.path === 'string' && up.path ? up.path : '/pricing';
        if (!c) return '<div class="empty">' + (d && d.locked ? esc(upMsg) : 'Select a call.') + '</div>';
        if (!d.live) return '<h3>' + esc(c.symbol || '?') + '</h3><div>' + esc(c.chain || '') + ' · called ' + sigAge(c) + (sigPeak(c) ? ' · ' + sigPeak(c) : '') + '</div><div class="empty" style="margin-top:10px">' + esc(upMsg) + '</div><a class="b g" style="display:inline-block;text-decoration:none" href="' + esc(upPath) + '" target="_blank">SEE PLANS</a>';
        var rows = [['Entry', c.entry], ['Stop', c.stop], ['Target', c.target], ['Peak', sigPeak(c) ? sigPeak(c).slice(5) : null], ['Source', c.source]].filter(function (r) { return r[1] != null && r[1] !== ''; }).map(function (r) { return '<div>' + r[0] + ': <b>' + esc(String(r[1])) + '</b></div>'; }).join('');
        return '<h3>' + esc(c.symbol || c.name || '?') + '</h3><div>' + esc(c.chain || '') + '</div><div style="margin:8px 0">' + rows + '</div><div class="empty">Signals are information, not advice. You confirm every trade yourself.</div>';
      },
      act: function () { } };
  };
  /* MARKETS + NEWS (2026-10-23): live free feeds through world-live-feeds.js (server-cached CoinGecko / alternative.me / Cointelegraph).
   * Offline = says so; nothing is invented. Information only, not advice. */
  function feed(k) { var F = window.WorldFeeds; return F ? F.get(k) : { state: 'offline', data: null }; }
  if (window.WorldFeeds) window.WorldFeeds.on(function () { if (typeof render === 'function') try { invalidateView(); render(); } catch (e) { } });
  /* MARKETS numbers fail closed (2026-12-04): a bad feed/state number reads unknown, never $NaN,
   * never an UP/DOWN claim, never sourced sentiment without a value. Valid numbers render as before. */
  /* Coercive and huge finite values fail closed too (2026-12-06): +coercion turned null/''/[]/true
   * into $0.00/$1.00 and "+% 24h" UP claims, and 1e308 overflowed the peak rounding to xInfinity
   * and expanded prices into 300-digit strings. One strict seam — real numbers only (the FNG
   * string value is the one real string caller), capped above every real caller: tickers are
   * 8 majors (price far under $1e9, 24h change >= -100%), paper cash starts at $10,000, peak
   * multiples in the call data top out at 63x, signal ages are minutes since a recent call. */
  function mkNum(x) { return (typeof x === 'number' && isFinite(x)) ? x : null; }
  function fmt(n) { var v = mkNum(n); return (v == null || v < 0 || v > 1e9) ? '-' : (v >= 1000 ? '$' + Math.round(v).toLocaleString() : '$' + v.toPrecision(4)); }
  function fmtChange(ch) { var v = mkNum(ch); if (v == null || v < -100 || v > 1e6) return { s: '24h change unknown', tag: '—' }; return { s: (v >= 0 ? '+' : '') + v + '% 24h', tag: v >= 0 ? 'UP' : 'DOWN' }; }
  function mkMoney(n) { var v = mkNum(n); return (v == null || v > 1e12 || v < -1e12) ? 'unknown' : '$' + v.toFixed(2); }
  function fngValue(G) { var d = G && G.data; if (!d || d.value == null || (typeof d.value === 'string' && d.value.trim() === '')) return null; var v = (typeof d.value === 'number' || typeof d.value === 'string') ? +d.value : NaN; return (isFinite(v) && v >= 0 && v <= 100) ? String(v) : null; }
  function sigAge(c) { var v = c ? mkNum(c.ageMin) : null; return (v != null && v >= 0 && v <= 525600) ? v + ' min ago' : 'age unknown'; }
  function sigPeak(c) { var v = c ? mkNum(c.peakMult) : null; return (v != null && v >= 0 && v <= 1e6) ? 'peak x' + (Math.round(v * 10) / 10) : null; }
  /* Payload rows fail closed (2026-12-05): render() has no guard, so one null/string entry in
   * an ok feed or signals payload would throw mid-render and brick the Navi surface. Lists
   * read through these seams — object rows only; valid rows render exactly as before. */
  function isRow(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function feedList(F) { return F && Array.isArray(F.data) ? F.data.filter(isRow) : []; }
  function sigCalls(d) { return d && Array.isArray(d.calls) ? d.calls.filter(isRow) : []; }
  function sigClean(j) { var out = {}; for (var k in j) out[k] = j[k]; out.calls = sigCalls(j); return out; }
  /* Staleness reads as staleness (2026-12-04): last-good data kept after a failed refresh is labelled
   * stale everywhere it shows — never "Feed live", never LIVE CALLS. Fresh reads render as before. */
  function feedWordOf(F) { if (!F) return 'Feed loading'; return F.state === 'ready' ? (F.stale ? 'Feed stale' : 'Feed live') : F.state === 'offline' ? 'Feed offline' : 'Feed loading'; }
  function sigWord(d, stale) { if (!d) return null; return stale ? 'STALE' : d.live ? 'LIVE' : 'FREE PREVIEW'; }
  /* SETTINGS (2026-10-23): clean-screen toggles + camera feel + the full controls list (world-hud-clean.js owns the prefs). */
  M.settings = function () {
    var H = window.WorldHudPrefs, p = H ? H.get() : {}, list = [];
    var cs = getStyle(), cst = STYLES.filter(function (s) { return s[0] === cs; })[0];
    list.push({ id: 'st-navistyle', t: 'Navi style', s: cst[1] + ' · ' + cst[2], tag: 'STYLE' });
    var cth = THEMES.filter(function (s) { return s[0] === getTheme(); })[0];
    list.push({ id: 'st-navitheme', t: 'Navi theme', s: cth[1] + ' · ' + cth[2], tag: 'THEME' });
    list.push({ id: 'st-swivel', t: 'Navi swivel', s: (getSwvMode() === 'horizontal' ? 'horizontal swing' : 'classic tilt') + (swivelOn() ? ' · panels follow the pointer' : ' · panels stay still'), tag: swivelOn() ? 'ON' : 'OFF' });
    list.push({ id: 'st-controls-list', t: 'Controls', s: 'every key, in one place (F1 flashes them in game)', tag: 'VIEW' });
    list.push({ id: 'st-cam', t: 'Camera', s: 'look speed x' + (p.lookSens || 1).toFixed(1) + (p.invertY ? ' · inverted' : ''), tag: 'TUNE' });
    if (H) Object.keys(H.LABELS).forEach(function (k) { list.push({ id: 'st-' + k, t: H.LABELS[k], s: p[k] ? 'shown' : 'hidden', tag: p[k] ? 'ON' : 'OFF' }); });
    return { title: 'SETTINGS', list: list, empty: 'Settings are loading.',
      detail: function (id) {
        if (id === 'st-navistyle') return '<h3>NAVI STYLE</h3>' + STYLES.map(function (s) { return '<div style="margin:8px 0"><button class="b' + (s[0] === getStyle() ? ' g' : '') + '" data-a="style:' + s[0] + '">' + s[1] + (s[0] === getStyle() ? ' ✓' : '') + '</button><div style="font-size:12px;opacity:.8">' + s[2] + '</div></div>'; }).join('');
        if (id === 'st-navitheme') return '<h3>NAVI THEME</h3>' + THEMES.map(function (s) { return '<div style="margin:8px 0"><button class="b' + (s[0] === getTheme() ? ' g' : '') + '" data-a="theme:' + s[0] + '">' + s[1] + (s[0] === getTheme() ? ' \u2713' : '') + '</button><div style="font-size:12px;opacity:.8">' + s[2] + '</div></div>'; }).join('');
        if (id === 'st-swivel') return '<h3>NAVI SWIVEL</h3><div>' + (getSwvMode() === 'horizontal' ? 'Horizontal swing: the panels swing forward and backward with the pointer.' : 'Classic tilt: the panels tilt to follow the pointer.') + (swivelOn() ? '' : ' Motion is off.') + '</div><button class="b g" data-a="swvmode">' + (getSwvMode() === 'horizontal' ? 'USE CLASSIC' : 'USE HORIZONTAL') + '</button><button class="b" data-a="swivel">' + (swivelOn() ? 'TURN MOTION OFF' : 'TURN MOTION ON') + '</button>';
        if (id === 'st-controls-list') return '<h3>CONTROLS</h3><div style="line-height:1.9">' + [['W A S D', 'move'], ['Shift', 'run'], ['Space', 'jump'], ['Mouse', 'look'], ['E', 'interact / doors / lifts'], ['V', 'camera (1st / 3rd person)'], ['O', 'hoverboard'], ['I', 'mounts & travel'], ['U', 'maglev'], ['Y', 'NAVI'], ['H', 'map'], ['Tab', 'cursor'], ['B', 'venue board (Colosseum / Garage)'], ['L', 'Listening Room (on the ring)'], ['F1', 'flash these controls'], ['Esc', 'menu']].map(function (r) { return '<b>' + r[0] + '</b> &nbsp;' + r[1]; }).join('<br>') + '</div>';
        if (id === 'st-cam') return '<h3>CAMERA</h3><div>Look speed: x' + (p.lookSens || 1).toFixed(1) + '</div><button class="b" data-a="slow">SLOWER</button> <button class="b" data-a="fast">FASTER</button><div style="margin-top:8px">Invert Y: ' + (p.invertY ? 'on' : 'off') + '</div><button class="b" data-a="inv">TOGGLE INVERT</button>';
        var k = String(id).slice(3); return H && H.LABELS[k] ? '<h3>' + esc(H.LABELS[k]) + '</h3><div>' + (p[k] ? 'Shown on screen.' : 'Hidden for a clean screen.') + '</div><button class="b g" data-a="tog">' + (p[k] ? 'HIDE' : 'SHOW') + '</button>' : '';
      },
      act: function (id, a) {
        if (/^theme:/.test(a)) { setTheme(a.slice(6)); render(); return; }
        if (/^style:/.test(a)) { setStyle(a.slice(6)); render(); return; }
        if (a === 'swvmode') { setSwvMode(getSwvMode() === 'horizontal' ? 'classic' : 'horizontal'); render(); return; }
        if (a === 'swivel') { setSwivel(!swivelOn()); render(); return; }
        if (!H) return; var q = H.get();
        if (id === 'st-cam') { if (a === 'slow') H.set('lookSens', Math.max(0.3, Math.round((q.lookSens - 0.1) * 10) / 10)); if (a === 'fast') H.set('lookSens', Math.min(3, Math.round((q.lookSens + 0.1) * 10) / 10)); if (a === 'inv') H.set('invertY', !q.invertY); }
        else if (a === 'tog') { var k = String(id).slice(3); H.set(k, !q[k]); }
        render();
      } };
  };
  /* PAYBOX TRADING in the real Navi (2026-12-03 correction): the paper path
   * (propose → mandate → PayBox approval → receipt) lives in this MARKETS
   * module, on the same shared Agent Markets state the dashboard reads.
   * Connect is address-only; live stays gated with named blockers. */
  var PB_LIVE_BLOCKERS = ['Venue eligibility not verified for your region', 'Verified write path pending', 'Mandate must be set and approved', 'Live lock is off'];
  function pbValidAddress(a) { a = String(a || '').trim(); return /^0x[0-9a-fA-F]{40}$/.test(a) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a); }
  function pbConnection() {
    var raw = null; try { raw = JSON.parse(localStorage.getItem('shd.paybox.connection.v1') || 'null'); } catch (e) { raw = null; }
    var a = raw && pbValidAddress(raw.address) ? String(raw.address).trim() : '';
    if (!a && window.shaddaiPayBox && pbValidAddress(window.shaddaiPayBox.address)) a = String(window.shaddaiPayBox.address).trim();
    return { connected: !!a, address: a, short: a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : a };
  }
  function pbPaper() {
    var AM = window.shdAgentMarkets;
    if (!AM || typeof AM.state !== 'function' || typeof AM.proposeSwap !== 'function') return null;
    var s = null; try { s = AM.state(); } catch (e) { s = null; } if (!s) return null;
    return { AM: AM, s: s, cash: +s.cash, feedOk: !!(AM.feed && AM.feed.ok),
      pending: (Array.isArray(s.proposals) ? s.proposals : []).filter(function (p) { return p.status === 'pending-paybox'; }),
      receipts: (Array.isArray(s.receipts) ? s.receipts : []).slice(0, 3) };
  }
  function pbDetail() {
    var paper = pbPaper(), conn = pbConnection();
    var h = '<div class="mk-head"><h3>Trade</h3><span class="mk-pill">PAPER</span></div>';
    h += '<div class="mk-card"><h4>ACCOUNT</h4>' +
      (paper ? '<div class="mk-line">Paper cash <span class="mk-big">' + mkMoney(paper.cash) + '</span></div><div class="mk-note">Feed ' + (paper.feedOk ? 'proven' : 'unknown') + ' · Mandates enforced</div>'
        : '<div class="mk-line">Paper trading is not connected in this view.</div>') + '</div>';
    h += '<div class="mk-card"><h4>YOUR PAYBOX</h4>';
    if (conn.connected) h += '<div class="mk-line">Connected · ' + esc(conn.short) + '</div><div class="mk-note">Approval stays in PayBox. Shaddai never holds your funds.</div><div class="mk-actions"><button class="b" data-a="pb-disconnect">DISCONNECT</button></div>';
    else h += '<div class="mk-note">Address only — keys never enter Shaddai. Approval stays in PayBox.</div><div class="mk-actions"><button class="b g" data-a="pb-connect">CONNECT PAYBOX</button></div>';
    h += '</div>';
    if (paper) {
      h += '<div class="mk-card"><h4>PAPER TRADE</h4><div class="mk-note">Mandate check first, then PayBox approval. Unknown quote = refused with receipt.</div><div class="mk-actions"><button class="b g" data-a="pb-propose">PROPOSE (PAPER)</button></div></div>';
      paper.pending.forEach(function (p) {
        h += '<div class="mk-card"><h4>PAYBOX APPROVAL NEEDED</h4><div class="mk-line">' + esc(String(p.agent || 'agent').toUpperCase()) + ' · ' + esc(String(p.venue || '').toUpperCase()) + ' buy ' + esc(p.pair || '') + '</div>' +
          '<div class="mk-big">' + mkMoney(p.usd) + ' @ ' + mkMoney(p.price) + '</div><div class="mk-note">' + esc(p.source || 'live read') + ' · Mandate check passed. Your tap is the approval.</div>' +
          '<div class="mk-actions"><button class="b g" data-a="pb-approve:' + esc(p.id) + '">APPROVE (PAPER)</button><button class="b" data-a="pb-reject:' + esc(p.id) + '">REJECT</button></div></div>';
      });
      if (paper.receipts.length) h += '<div class="mk-card"><h4>RECEIPTS</h4>' + paper.receipts.map(function (r) { return '<div class="mk-line">' + esc(r.id || '') + ' · ' + esc(r.kind || '') + '</div><div class="mk-note">' + esc(r.detail || '') + '</div>'; }).join('') + '</div>';
    }
    h += '<div class="mk-card"><h4>LIVE TRADING · GATED</h4><div class="mk-note">Paper is the working default. Live opens only when every blocker clears:</div>' +
      PB_LIVE_BLOCKERS.map(function (b) { return '<div class="mk-line">· ' + esc(b) + '</div>'; }).join('') + '<div class="mk-actions"><button class="b" disabled>LIVE UNAVAILABLE</button></div></div>';
    return h;
  }
  /* SIGNALS + NEWS in Navi MARKETS (Izzo, 2026-12-03 20:03 EST): read-only
   * signal context and symbol-tied headlines reflecting the dashboard
   * feeds — sourced or unknown, honest empty states, no win-rate/PnL. */
  function sigDetail() {
    sigLoad(); var d = SIG.data, G = feed('fng');
    var h = '<div class="mk-head"><h3>Signals</h3><span class="mk-pill">READ-ONLY</span></div>';
    h += '<div class="mk-card"><h4>SENTIMENT</h4><div class="mk-line">' + (fngValue(G) ? 'Fear & Greed ' + esc(fngValue(G)) + ' · ' + esc(G.data.value_classification || '') : 'Unknown') + '</div><div class="mk-note">' + (fngValue(G) ? 'Source: alternative.me' + (G.stale ? ' · stale (last good read)' : '') : 'No sourced sentiment right now.') + '</div></div>';
    if (!d) return h + '<div class="mk-card"><div class="mk-line">' + (SIG.state === 'error' ? 'Signals are offline right now.' : 'Loading ZEROX signals…') + '</div></div>';
    h += '<div class="mk-card"><h4>' + (SIG.stale ? 'STALE — LAST GOOD READ' : d.live ? 'LIVE CALLS' : 'FREE PREVIEW') + '</h4><div class="mk-note">' + (SIG.stale ? 'Refresh failed — showing the last good read, not live calls. ' : '') + 'Information, not advice. You confirm every trade yourself.</div>';
    sigCalls(d).slice(0, 6).forEach(function (c) {
      h += '<div class="mk-line"><b>' + esc(c.symbol || c.name || '?') + '</b>' + (c.chain ? ' · ' + esc(c.chain) : '') + '</div><div class="mk-note">' + (SIG.stale ? 'stale read' : d.live ? 'live call' : esc(sigAge(c))) + (c.source ? ' · ' + esc(c.source) : '') + '</div>';
    });
    if (!sigCalls(d).length) h += '<div class="mk-line">No calls yet.</div>';
    return h + '</div>';
  }
  /* News dates fail closed (2026-12-06): the feed pick checks `title` only, so a non-string
   * `date` reached the renderers — (n.date||'').slice threw inside M.news() and bricked the
   * NEWS module (render() has no guard), Date.parse(123) read year 123 and printed a bogus
   * "~695397 d ago" age, and esc() printed "[object Object]" for object dates. One string-only
   * seam; valid string dates render exactly as before (Cointelegraph RSS dates are all >= 2013,
   * so a pre-2000 parse is not a real read either). */
  function newsDate(ds) { return typeof ds === 'string' ? ds : ''; }
  function newsAge(ds) {
    if (typeof ds !== 'string') return 'age unknown';
    var t = Date.parse(ds || ''); if (!isFinite(t) || t < 946684800000) return 'age unknown';
    var ageMs = Date.now() - t;
    if (ageMs < -300000) return 'age unknown'; // future-dated beyond clock skew: no honest age to claim
    var m = Math.max(0, Math.round(ageMs / 60000));
    return m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago';
  }
  /* Symbol-tied headlines match on words, not substrings (2026-12-05): the ticker
   * (cashtag allowed) or the coin's name as a whole word — SOL never matches
   * "consolidation", ADA never matches "Canada", BTC finds "Bitcoin" headlines. */
  var NEWS_ALIASES = { BTC: ['BITCOIN'], ETH: ['ETHEREUM', 'ETHER'], SOL: ['SOLANA'], BNB: ['BINANCE COIN'], XRP: ['RIPPLE'], DOGE: ['DOGECOIN'], ADA: ['CARDANO'], AVAX: ['AVALANCHE'], LINK: ['CHAINLINK'] };
  function newsMatch(title, sym) {
    if (!title || !sym) return false;
    var s = String(sym).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (!s) return false;
    var words = [s].concat(Object.prototype.hasOwnProperty.call(NEWS_ALIASES, s) ? NEWS_ALIASES[s] : []);
    var re = new RegExp('(^|[^A-Z0-9])\\$?(' + words.join('|') + ')(?=$|[^A-Z0-9])');
    return re.test(String(title).toUpperCase());
  }
  function newsWord(N) { if (!N) return 'LOADING'; return N.state === 'ready' ? (N.stale ? 'STALE' : 'LIVE') : N.state === 'offline' ? 'WORLD ONLY (feed offline)' : 'LOADING'; }
  function newsDetail(sym) {
    var N = feed('news'), items = feedList(N);
    var h = '<div class="mk-head"><h3>News' + (sym ? ' · ' + esc(sym) : '') + '</h3><span class="mk-pill">READ-ONLY</span></div>';
    var rows = sym ? items.filter(function (n) { return newsMatch(n.title, sym); }) : items;
    if (N.state === 'offline') return h + '<div class="mk-card"><div class="mk-line">News feed is offline right now.</div></div>';
    var staleNote = N.stale ? '<div class="mk-card"><h4>STALE — LAST GOOD READ</h4><div class="mk-note">Refresh failed — showing the last good headlines, not live news.</div></div>' : '';
    if (!rows.length) return h + staleNote + '<div class="mk-card"><div class="mk-line">' + (sym ? 'No headlines for ' + esc(sym) + ' right now.' : 'Quiet on the wires.') + '</div></div>';
    return h + staleNote + rows.slice(0, 6).map(function (n) { return '<div class="mk-card"><div class="mk-line">' + esc(n.title || '') + '</div><div class="mk-note">Cointelegraph · ' + esc(newsAge(n.date)) + '</div></div>'; }).join('');
  }
  M.markets = function () {
    var T = feed('tickers'), G = feed('fng'), R = feed('trending'), N = feed('news'), list = [], paper = pbPaper();
    var feedWord = feedWordOf(T);
    var status = (paper ? 'Paper cash ' + mkMoney(paper.cash) : 'Paper not connected') + ' · ' + feedWord + ' · Live gated';
    list.push({ id: 'mk-paybox', kind: 'tab', t: 'Trade', s: paper ? 'Paper cash ' + mkMoney(paper.cash) + (paper.pending.length ? ' · ' + paper.pending.length + ' waiting' : '') : 'Paper not connected', tag: 'PAPER' });
    list.push({ id: 'mk-signals', kind: 'tab', t: 'Signals', s: fngValue(G) ? 'Fear & Greed ' + fngValue(G) + ' · sourced' + (G.stale ? ' · stale' : '') : 'Sourced or unknown', tag: 'READ' });
    list.push({ id: 'mk-news', kind: 'tab', t: 'News', s: N.state === 'ready' ? feedList(N).length + ' headlines · source + age' + (N.stale ? ' · stale' : '') : N.state === 'offline' ? 'Feed offline' : 'Loading headlines', tag: 'READ' });
    var priceRows = feedList(T).filter(function (c) { return typeof c.symbol === 'string' && !!c.symbol; });
    if (priceRows.length) {
      list.push({ head: 'PRICES · COINGECKO' + (T.stale ? ' · STALE' : '') });
      priceRows.slice(0, 8).forEach(function (c, i) { var chg = fmtChange(c.change24h); list.push({ id: 'mk' + i, kind: 'price', t: c.symbol + '  ' + fmt(c.price), s: chg.s, tag: chg.tag }); });
    }
    var trendRows = feedList(R).filter(function (c) { return typeof c.symbol === 'string' && !!c.symbol; });
    if (trendRows.length) {
      list.push({ head: 'TRENDING' + (R.stale ? ' · STALE' : '') });
      trendRows.slice(0, 3).forEach(function (c, i) { var rk = mkNum(c.rank); list.push({ id: 'tr' + i, kind: 'trend', t: c.symbol, s: (typeof c.name === 'string' ? c.name : '') + (rk != null && rk >= 1 && rk <= 1e6 && Math.round(rk) === rk ? ' · rank ' + rk : ''), tag: 'HOT' }); });
    }
    return { title: 'MARKETS', status: status, list: list, selId: 'mk-paybox',
      empty: 'Markets are loading.',
      detail: function (id) {
        if (!id || id === 'mk-paybox') return pbDetail();
        if (id === 'mk-signals') return sigDetail();
        if (id === 'mk-news') return newsDetail(null);
        var it = list.filter(function (x) { return x.id === id; })[0];
        if (it && /^mk\d+$/.test(id)) { var sym = (it.t || '').split(/\s+/)[0]; return '<div class="mk-head"><h3>' + esc(sym) + '</h3><span class="mk-pill">PRICE</span></div><div class="mk-card"><div class="mk-line">' + esc(it.t) + '</div><div class="mk-note">' + esc(it.s) + ' · CoinGecko. Information, not advice.</div></div>' + newsDetail(sym); }
        return it ? '<div class="mk-head"><h3>' + esc(it.t) + '</h3><span class="mk-pill">READ</span></div><div class="mk-card"><div class="mk-line">' + esc(it.s) + '</div><div class="mk-note">Live data: CoinGecko · alternative.me. Information, not advice.</div></div>' : pbDetail();
      },
      act: function (id, a) {
        if (a === 'pb-connect') { openForm('Connect your PayBox', [{ key: 'address', label: 'PayBox wallet address (0x… or Solana)', ph: '0x…' }], function (v) { if (!pbValidAddress(v.address)) return { ok: false, why: 'That address is not valid.' }; try { localStorage.setItem('shd.paybox.connection.v1', JSON.stringify({ address: String(v.address).trim() })); } catch (e) { } toast('PayBox connected'); return { ok: true }; }); return; }
        if (a === 'pb-disconnect') { try { localStorage.removeItem('shd.paybox.connection.v1'); } catch (e) { } toast('PayBox disconnected'); return; }
        var paper2 = pbPaper(); if (!paper2) { toast('Paper trading is not connected in this view'); return; }
        if (a === 'pb-propose') { openForm('Propose paper trade', [{ key: 'agent', label: 'Agent', ph: 'ZEROX' }, { key: 'venue', label: 'Venue', ph: 'Solana' }, { key: 'pair', label: 'Pair', ph: 'SOL' }, { key: 'usd', label: 'Paper USD', ph: '100', num: true }], function (v) { var usd = parseFloat(v.usd) || 0; if (!isFinite(usd) || !(usd > 0)) return { ok: false, why: 'Enter a paper USD amount.' }; paper2.AM.proposeSwap(paper2.AM.state(), v.agent || 'ZEROX', v.venue || 'solana', v.pair || 'SOL', usd).then(function (res) { toast(res && res.refused ? ('REFUSED — ' + res.refused) : 'Proposal waiting in PayBox'); invalidateView(); render(); }); return { ok: true }; }); return; }
        if (/^pb-approve:/.test(a || '')) { var r1 = paper2.AM.decideProposal(paper2.AM.state(), a.slice(11), true); toast(r1 && r1.refused ? ('REFUSED — ' + r1.refused) : 'Filled (PAPER) · receipt ' + (r1.receipt ? r1.receipt.id : '')); return; }
        if (/^pb-reject:/.test(a || '')) { var r2 = paper2.AM.decideProposal(paper2.AM.state(), a.slice(10), false); toast('Rejected in PayBox · receipt ' + (r2 && r2.receipt ? r2.receipt.id : '')); return; }
      } };
  };
  M.news = function () {
    var N = feed('news'), items = feedList(N);
    var list = items.length ? items.map(function (n, i) { return { id: 'nw' + i, t: n.title, s: newsDate(n.date).slice(0, 16) + ' · Cointelegraph' }; }) : NEWS.map(function (n) { return { id: n.id, t: n.t, s: n.s + ' · world' }; });
    return { title: 'NEWS · ' + newsWord(N), list: list, empty: 'Quiet on the wires.',
      detail: function (id) {
        if (/^nw/.test(id)) { var n = items[+id.slice(2)]; return n ? '<h3>' + esc(n.title) + '</h3><div>' + esc(newsDate(n.date)) + '</div><div class="empty" style="margin-top:10px">Source: Cointelegraph' + (N.stale ? ' · stale (last good read)' : '') + (n.link ? ' — ' + esc(n.link) : '') + '</div>' : ''; }
        var w = NEWS.filter(function (x) { return x.id === id; })[0]; return w ? '<h3>' + esc(w.t) + '</h3><div>' + esc(w.s) + ' (world bulletin)</div>' : '';
      }, act: function () { } };
  };

  var LISTINGS = [];   // 2026-11-06 owner: no made-up listings. Real player listings (server-backed) plug in here and reuse confirmBuy().
  function openForm(title, fields, onSubmit) {
    modalEl = document.createElement('div'); modalEl.className = 'modal';
    modalEl.innerHTML = '<div><h3 style="margin:0 0 6px;color:' + THEME.gold + '">' + esc(title) + '</h3>' + fields.map(function (f) { return '<label style="font-size:12px;color:' + THEME.cyan + '">' + esc(f.label) + '</label><input data-f="' + f.key + '" placeholder="' + esc(f.ph || '') + '" ' + (f.num ? 'inputmode="numeric"' : '') + '>'; }).join('') +
      '<div id="nvFormErr" style="color:#ff5a6e;min-height:18px;font-size:13px"></div><button class="b g" id="nvOk">SUBMIT</button><button class="b" id="nvNo">CANCEL</button></div>';
    root.appendChild(modalEl); modalEl.querySelector('#nvNo').onclick = closeModal;
    modalEl.querySelector('#nvOk').onclick = function () { var v = {}; fields.forEach(function (f) { v[f.key] = modalEl.querySelector('[data-f="' + f.key + '"]').value; }); var r = onSubmit(v); if (r && r.ok === false) { modalEl.querySelector('#nvFormErr').textContent = r.why || 'Check the fields'; return; } closeModal(); render(); };
  }
  function spendFn() { return function (n, kind, id) { return window.ShdSparks ? window.ShdSparks.spend(n, kind, id) : false; }; }
  M.market = function () {
    var SC = window.WorldShowcase, rows = [], items = SC ? SC.list(null, { status: 'ok' }) : [];
    LISTINGS.forEach(function (l) { rows.push({ id: l.id, t: l.t, s: l.s, tag: l.price + ' ' + l.cur }); });
    items.forEach(function (i) { rows.push({ id: 'sc:' + i.id, t: i.title, s: SC.KINDS[i.kind].label + ' · ' + i.creator, tag: i.priceSparks ? i.priceSparks + ' SPK' : 'FREE' }); });
    if (SC) { Object.keys(SC.KINDS).forEach(function (k) { rows.push({ id: 'sub:' + k, t: 'Submit ' + SC.KINDS[k].label.toLowerCase(), s: 'shown in ' + SC.KINDS[k].where, tag: 'YOURS' }); });
      SC.ads.slots.forEach(function (a) { var st = SC.ads.state(a.id); rows.push({ id: 'ad:' + a.id, t: 'Ad space · ' + a.name, s: 'shaddai city', tag: st.free ? SC.TUNE.adPricePerDay + '/day' : 'TAKEN' }); }); }
    return {
      title: 'MARKET', list: rows, empty: 'Nothing listed right now.',
      detail: function (id) {
        if (id && id.indexOf('sub:') === 0) { var k = SC.KINDS[id.slice(4)]; return '<h3>SUBMIT ' + esc(k.label.toUpperCase()) + '</h3><div>Shown in the ' + esc(k.where) + '. Nothing appears or sells until it is reviewed.</div><button class="b g" data-a="submit">START</button>'; }
        if (id && id.indexOf('ad:') === 0) { var a = SC.ads.slots.filter(function (x) { return x.id === id.slice(3); })[0], st = SC.ads.state(id.slice(3)); return '<h3>' + esc(a.name) + '</h3><div>' + (st.free ? 'Free · ' + SC.TUNE.adPricePerDay + ' Sparks/day (7 / 14 / 30 days)' : 'Taken until ' + new Date(st.until).toLocaleDateString() + ' · ' + esc(st.status)) + '</div><div class="empty">Images are reviewed before they show. No hate, scams or impersonation.</div>' + (st.free ? '<button class="b g" data-a="buyad">BUY 7 DAYS</button>' : ''); }
        if (id && id.indexOf('sc:') === 0) { var it = SC.find(id.slice(3)); if (!it) return ''; return '<h3>' + esc(it.title) + '</h3><div>' + esc(SC.KINDS[it.kind].label) + ' by ' + esc(it.creator) + '</div><div style="margin:6px 0;font-size:12px;word-break:break-all">proof: ' + esc(it.fileHash || it.url) + '</div><div style="font-size:22px;color:' + THEME.gold + '">' + (it.priceSparks ? it.priceSparks + ' SPK' : 'FREE') + '</div><button class="b g" data-a="buysc">' + (it.priceSparks ? 'BUY' : 'GET') + '</button><div class="empty">' + SC.TUNE.burnPct + '% of every sale is burned, ' + SC.TUNE.housePct + '% goes to the house.</div>'; }
        var l = LISTINGS.filter(function (x) { return x.id === id; })[0]; if (!l) return '<div class="empty">Art · Books · Tracks · NFT showcases · Ad space · Skins · Skills. Trade terminal lives here too.</div>';
        return '<h3>' + esc(l.t) + '</h3><div>' + esc(l.s) + '</div><div style="height:110px;margin:8px 0;border:1px dashed rgba(0,212,255,.4);display:flex;align-items:center;justify-content:center;color:#6f93b3">PREVIEW</div><div style="font-size:22px;color:' + THEME.gold + '">' + l.price + ' ' + l.cur + '</div><button class="b g" data-a="buy">BUY</button>';
      },
      act: function (id, a) {
        if (!id) return;
        if (a === 'submit') { var kind = id.slice(4); openForm('Submit ' + SC.KINDS[kind].label, [{ key: 'title', label: 'Title' }, { key: 'priceSparks', label: 'Price in Sparks (0 = free)', ph: '0', num: true }, { key: 'fileHash', label: 'File hash (sha256) — proves what you sold' }, { key: 'url', label: 'Link (https, optional)' }], function (v) { var r = SC.submit({ kind: kind, title: v.title, priceSparks: v.priceSparks || 0, fileHash: v.fileHash, url: v.url }); if (r.ok) toast('Submitted — pending review'); return r; }); }
        else if (a === 'buysc') { var r = SC.buy(id.slice(3), spendFn()); toast(r.ok ? 'Yours: ' + r.item.title : r.why); }
        else if (a === 'buyad') { var sid = id.slice(3); openForm('Buy ad space · 7 days', [{ key: 'imageHash', label: 'Image hash (sha256)' }], function (v) { var r = SC.ads.buy(sid, { imageHash: v.imageHash, days: 7 }, spendFn()); if (r.ok) toast('Ad bought — pending review'); return r; }); }
        else if (a === 'buy') { var l = LISTINGS.filter(function (x) { return x.id === id; })[0]; if (l) confirmBuy(l); }
      }
    };
  };

  function confirmBuy(l) {
    modalEl = document.createElement('div'); modalEl.className = 'modal';
    var pb = !!(window.shaddaiPayBox && window.shaddaiPayBox.authorize), home = S.flags.hasHome;
    modalEl.innerHTML = '<div><h3 style="margin:0 0 8px;color:' + THEME.gold + '">CONFIRM PURCHASE</h3><div>' + esc(l.t) + '</div><div style="font-size:22px;margin:8px 0">' + l.price + ' ' + l.cur + '</div>' +
      '<div>PayBox balance: ' + pay() + '</div>' + (home ? '<label><input type="checkbox" id="nvHome" style="width:auto"> Deliver to home</label>' : '') +
      (l.cur === 'PBC' && !pb ? '<div class="empty">PayBox not connected. Nothing will be charged or marked owned.</div>' : '') +
      '<button class="b g" id="nvOk">' + (l.cur === 'PBC' ? 'AUTHORIZE WITH PAYBOX' : 'SPEND SPARKS') + '</button><button class="b" id="nvNo">CANCEL</button></div>';
    root.appendChild(modalEl);
    modalEl.querySelector('#nvNo').onclick = closeModal;
    modalEl.querySelector('#nvOk').onclick = function () {
      var toHome = !!(modalEl.querySelector('#nvHome') || {}).checked;
      function done() { S.inventory.push({ id: 'i' + Date.now(), cat: l.cat, name: l.t.split(' · ')[0], rarity: 'New', power: 1, tradable: true, equipped: false }); persist(); closeModal(); toast('Added to ' + (toHome ? 'home delivery' : 'inventory')); invalidateView(); render(); }
      if (l.cur === 'PBC') {
        if (!pb) { toast('PayBox not connected'); return; }
        Promise.resolve(window.shaddaiPayBox.authorize({ sku: l.id, price: l.price, memo: l.t })).then(function (r) { if (r && r.ok) done(); else toast('PayBox declined'); }, function () { toast('PayBox declined'); });
      } else if (window.ShdSparks && window.ShdSparks.spend(l.price, 'navi-market', l.id)) done(); else toast('Not enough Sparks');
    };
  }
  function closeModal() { if (modalEl) { modalEl.remove(); modalEl = null; } }

  var STATIONS = { Agent: ['Agent FM 107.7', 'Nexus Nights'], Human: ['City Pulse 88.1', 'Colosseum Live'], Mixed: ['Shaddai Mix 99.9'] };
  /* MODES: quick toggles (passive/fight) + a live read-out of the realm hazard you are standing in. More toggles slot in here (quality, audio, HUD hints). */
  M.modes = function () {
    var CM = window.WorldCombatMode, RZ = window.__realmZones, z = RZ && RZ.state ? RZ.state() : null, locked = CM && CM.locked(), pas = CM && CM.passive();
    // GAME MODES first (owner 2026-10-16: modes in the Navi, not an extra button): every mode from world-game-modes.js, launch on select
    var GS = (window.WorldGameModes && window.WorldGameModes.sections) ? window.WorldGameModes.sections() : [], gm = [];
    GS.forEach(function (sec, si) { gm.push({ head: sec.h }); sec.items.forEach(function (it, ii) { gm.push({ id: 'gm:' + si + ':' + ii, t: it.t, s: it.s, tag: 'PLAY' }); }); });
    if (gm.length) gm.push({ head: 'SETTINGS' });
    var rows = gm.concat([
      { id: 'passive', t: 'Passive mode', s: locked ? 'Locked: the Void forces fight' : (pas ? 'On: nobody can hurt you, you cannot fight' : 'Off: normal combat'), tag: pas ? 'ON' : 'OFF' },
      { id: 'buffs', t: 'Active buffs', s: (window.WorldBuffs && window.WorldBuffs.active().length) ? window.WorldBuffs.active().map(function (b) { return b.name + ' ' + b.left_s + 's'; }).join(' · ') : 'None. Eat or drink at the Colosseum kiosks.', tag: (window.WorldBuffs ? window.WorldBuffs.active().length : 0) || '' },
      { id: 'zone', t: 'Realm hazard', s: z && z.zone ? z.zone.replace('-', ' ') + (z.warn ? ' - ' + z.warn : ' - protected') : 'None here', tag: z && z.zone ? '!' : '' }
    ]);
    return {
      title: 'MODES', list: rows, empty: '',
      detail: function (id) {
        if (/^gm:/.test(id)) { var q = id.split(':'), it = GS[+q[1]] && GS[+q[1]].items[+q[2]]; return it ? '<h3>' + esc(it.t) + '</h3><div>' + esc(it.s || '') + '</div><button class="b g" data-a="play">PLAY</button>' : '<div class="empty">Select a mode.</div>'; }
        if (id === 'zone') { var g = RZ && RZ.gear ? RZ.gear() : null; return '<h3>Realm hazard</h3><div>' + esc(z && z.zone ? z.zone : 'none') + '</div><div>' + esc(z && z.warn ? z.warn : 'You are protected, or not in a hazard zone.') + '</div><div class="empty">Masks: gas ' + (g ? g.masks.gas : 0) + ' · lava ' + (g ? g.masks.lava : 0) + ' · arctic ' + (g ? g.masks.arctic : 0) + '. Clothing resist: fire ' + (g ? g.resist.fire : 0) + ' · cold ' + (g ? g.resist.cold : 0) + '. Learn and buy gear at the Academy and Upgrade Shop.</div>'; }
        return '<h3>Passive mode</h3><div>' + (locked ? 'The Void forces you to fight.' : pas ? 'PASSIVE: players and monsters cannot hurt you and you cannot fight.' : 'FIGHT: normal combat.') + '</div>' + (locked ? '' : '<button class="b g" data-a="tp">' + (pas ? 'TURN PASSIVE OFF' : 'TURN PASSIVE ON') + '</button>') + '<div class="empty">Also on the \ (backslash) key in case of danger.</div>';
      },
      act: function (id, a) { if (/^gm:/.test(id) && a === 'play') { var q = id.split(':'), it = GS[+q[1]] && GS[+q[1]].items[+q[2]]; if (it && it.run) { close(); try { it.run(); } catch (e) { toast('Could not start: ' + (e && e.message)); } } return; }
        if (a === 'tp' && CM) { var r = CM.toggle(); toast(r.locked ? r.reason : (r.passive ? 'Passive mode ON' : 'Fight mode ON')); } }
    };
  };
  M.radio = function () {
    var st = []; Object.keys(STATIONS).forEach(function (b) { STATIONS[b].forEach(function (s) { st.push({ id: b + '|' + s, t: s, s: b + ' band', tag: S.radio.station === s && S.radio.playing ? '▶' : '' }); }); });
    return {
      title: 'RADIO', list: st, empty: '',
      detail: function () { return '<h3>' + esc(S.radio.station) + '</h3><div>' + esc(S.radio.band) + ' band · ' + (S.radio.playing ? 'PLAYING' : 'PAUSED') + '</div><button class="b g" data-a="pp">' + (S.radio.playing ? '❚❚ PAUSE' : '▶ PLAY') + '</button><button class="b" data-a="panel">OPEN FULL PLAYER</button><div class="empty">Keeps playing when Navi is closed. Placeholder audio until licensed tracks are added.</div>'; },
      act: function (id, a) {
        if (!a) { var p = id.split('|'); S.radio.band = p[0]; S.radio.station = p[1]; return; }
        if (a === 'pp') { S.radio.playing = !S.radio.playing; var r = window._radio; if (r && r.start) { r.start(); } emit('radio', S.radio); }
        if (a === 'panel' && window._radio) { close(); window._radio.show(); }
      }
    };
  };

  var COUNCIL = [['SHADDAI', 'Orchestrator · strategy and final calls'], ['NEXUS', 'Architect · servers, tools, workflows'], ['ZEROX', 'Revenue · pricing, markets, signals'],
    ['ORACLE', 'Research · data, trends, intel'], ['TURTLE', 'Design · worlds, UI, art'], ['QUILL', 'Writing · docs, copy, lore'], ['PIKADON', 'Security · audits, permissions']];
  // WORLD <-> DASHBOARD (2026-11-06, world-dashboard-link.js): live agent tasks + academy tiers come from the server; offline = says so.
  function WL() { return window.WorldLink || null; }
  function openDash(tab) { var L = WL(); if (L) L.openDashboard(tab); else window.open('/dashboard#worlds/' + tab, '_blank'); }
  function liveAgent(name) { var L = WL(); return L ? L.agentFor(name) : null; }
  function liveAgentHtml(name) {
    var L = WL(), ag = L ? L.agents() : null, la = liveAgent(name);
    if (!ag || ag.state === 'offline' || ag.state === 'idle') return '<div class="empty">Live tasks: offline. Give tasks on the dashboard (Worlds → Agents).</div>';
    if (!la) return '<div class="empty">Not in the world right now.</div>';
    var where = la.place ? (la.place.pin ? 'at ' + esc(la.place.pin) : 'in the field') : '';
    return '<div style="margin:6px 0;color:' + THEME.gold + '">' + esc(String(la.state || 'idle').toUpperCase()) + (la.task && la.task.label ? ' · ' + esc(la.task.label) : '') + (where ? ' · ' + where : '') + '</div>' + (la.place ? '<button class="b" data-a="wp">WAYPOINT TO ' + esc(name) + '</button>' : '');
  }
  function tierRings(a, tiers) {   // 7 concentric rings: filled = passed, dashed = current (owner ref "The AI Universe")
    var n = tiers.length || 7, h = '<svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">';
    for (var i = n; i >= 1; i--) {
      var r = 8 + (i - 1) * (50 / n), passed = a.passed.indexOf(i) >= 0, cur = a.current === i;
      h += '<circle cx="60" cy="60" r="' + r.toFixed(1) + '" fill="none" stroke="' + (passed ? THEME.gold : (cur ? THEME.cyan : 'rgba(0,212,255,.22)')) + '" stroke-width="' + (passed || cur ? 4 : 2) + '"' + (cur ? ' stroke-dasharray="5 4"' : '') + '/>';
    }
    return h + '</svg>';
  }
  function progressHtml() {
    var L = WL(), P = L ? L.progress() : { state: 'offline', agents: [], tiers: [] }, T = P.tiers && P.tiers.length ? P.tiers : (L ? L.TIERS : []);
    var legend = '<div style="font-size:12px;line-height:1.6;margin-top:6px">' + T.map(function (t) { return t.n + ' · ' + esc(t.name); }).join('<br>') + '</div>';
    if (P.state !== 'ready') return '<h3>Agent progress</h3><div class="empty">' + (P.state === 'loading' || P.state === 'idle' ? 'Loading progress…' : 'Progress is offline right now.') + ' Tiers 1-7, centre ring first.</div>' + legend;
    if (!P.agents.length) return '<h3>Agent progress</h3><div class="empty">No agent has started yet. Tier 1 is always open.</div>' + legend;
    return '<h3>Agent progress</h3><div style="display:flex;flex-wrap:wrap;gap:8px">' + P.agents.map(function (a) { return '<div style="text-align:center;font-size:12px">' + tierRings(a, T) + '<div>' + esc(a.name) + '</div><em>' + a.passed.length + '/' + T.length + (a.current ? ' · on ' + a.current : '') + '</em></div>'; }).join('') + '</div>' + legend;
  }
  M.bots = function () {
    var WB = window.WorldBots; if (!WB) return { title: 'BOTS', list: [], empty: 'Bots module not loaded.', detail: function () { return ''; } };
    var st = WB.state(), zone = window.__botZone ? window.__botZone() : 'wilderness';
    function tag(d) { var r = WB.rec(d.id); if (r) return r.bodyState === 'active' ? 'ACTIVE' : (r.bodyState === 'destroyed' ? 'DESTROYED' : 'OWNED'); return d.earn === 'starter' ? (st.picked ? 'LOCKED' : 'STARTER') : 'EARN'; }
    var botRows = WB.ROSTER.map(function (d) { return { id: d.id, t: d.name, s: (d.kind === 'humanoid' ? 'humanoid' : 'wheeled · city only'), tag: tag(d) }; });
    return {
      title: 'AGENTS · BOTS ' + WB.ROSTER.filter(function (d) { return WB.rec(d.id); }).length + '/10',
      list: [{ head: 'COUNCIL · 7' }].concat(COUNCIL.map(function (c) { var la = liveAgent(c[0]); return { id: 'ag:' + c[0], t: c[0], s: la && la.task && la.task.label ? la.task.label : c[1], tag: la ? String(la.state || '').toUpperCase() || 'TALK' : 'TALK' }; }), [{ head: 'YOUR BOTS' }], botRows),
      empty: '',
      detail: function (id) {
        if (/^ag:/.test(id || '')) { var c = COUNCIL.filter(function (x) { return x[0] === id.slice(3); })[0]; if (!c) return '';
          return '<h3>' + esc(c[0]) + '</h3><div style="height:170px;margin:4px 0 8px;border:1px solid rgba(0,212,255,.45);background:#050814 center/cover no-repeat url(/assets/agents/' + c[0] + '-portrait.png?v=faces-20261106)"></div><div>' + esc(c[1]) + '</div>' + liveAgentHtml(c[0]) + '<button class="b g" data-a="talk">TALK TO ' + esc(c[0]) + '</button><button class="b" data-a="dash">TASKS ON DASHBOARD</button>'; }
        var d = WB.def(id); if (!d) return '<div class="empty">Choose your first bot: SCRAP (humanoid) or UNI-9 (wheeled). The other eight are earned.</div>';
        var r = WB.rec(id), h = '<h3>' + esc(d.name) + '</h3><div>' + esc(d.blurb) + '</div><div style="margin:6px 0;color:' + THEME.cyan + '">' + (d.kind === 'humanoid' ? 'HUMANOID · walks, fights, follows, carries' : 'WHEELED · talk here or call in a city · never in the wilds or fights') + '</div>';
        if (!r) {
          if (d.earn === 'starter') return h + (st.picked ? '<div class="empty">You chose your starter. This one is now earned like the rest.</div>' : '<button class="b g" data-a="pick">CHOOSE AS MY STARTER</button>');
          return h + '<div class="empty">Locked · earn it: ' + esc(d.earn.replace(':', ' → ')) + '</div>' + (d.ref ? '' : '<div class="empty">Art pending your reference.</div>');
        }
        h += '<div>HP ' + r.hp + ' · skills ' + (r.skills.length ? esc(r.skills.join(', ')) : 'none yet') + '</div>';
        if (d.kind === 'humanoid') h += '<div>Storage ' + r.storage.length + '/' + WB.storageCap(id) + (r.storage.length ? ' · ' + esc(r.storage.join(', ')) : '') + '</div>';
        if (r.bodyState === 'destroyed') return h + '<div class="empty">Body destroyed. Your skill files are safe in the Navi. Build a new body (' + WB.TUNE.rebuildSparks + ' Sparks).</div><button class="b g" data-a="rebuild">REBUILD BODY</button>';
        h += r.bodyState === 'active' ? '<button class="b" data-a="stow">STOW</button>' : '<button class="b g" data-a="call">CALL HERE</button>';
        if (r.bodyState === 'active' || d.kind === 'humanoid') h += '<button class="b" data-a="follow">' + (r.follow === 'follow' ? 'FOLLOW → STAY' : 'STAY → FOLLOW') + '</button>';
        if (d.kind === 'humanoid') h += '<button class="b" data-a="board">HOVERBOARD: ' + (r.hoverboard ? 'ON' : 'OFF') + '</button>';
        h += '<button class="b" data-a="forge">OPEN FORGE</button><div class="empty">Zone now: ' + esc(zone) + '. You cannot attack another player\'s bot unless they challenge you and you accept, or you are in the Void.</div>';
        return h;
      },
      act: function (id, a) {
        if (/^ag:/.test(id || '')) { if (a === 'talk') window.open('/agents.html', '_blank'); if (a === 'dash') openDash('agents');
          if (a === 'wp') { var la = liveAgent(id.slice(3)), pl = la && la.place; if (pl && typeof pl.x === 'number') setWaypoint({ x: pl.x, z: pl.z, label: id.slice(3), kind: 'Agent' }); else if (pl && pl.pin) { var pp = knownPins().filter(function (q) { return q.id === pl.pin; })[0]; if (pp) setWaypoint({ x: pp.x, z: pp.z, label: id.slice(3) + ' · ' + pp.t, kind: 'Agent' }); } }
          return; }
        var d = WB.def(id); if (!d) { if (a === 'imp') toast('Grok import: coming with the Forge'); return; }
        if (a === 'pick') { var g = WB.pickStarter(id); toast(g.ok ? d.name + ' is yours' : g.why); }
        else if (a === 'call') { var c = WB.call(id, zone); toast(c.ok ? d.name + ' is with you' : c.why); }
        else if (a === 'stow') WB.dismiss(id);
        else if (a === 'follow') { var r = WB.rec(id); WB.setFollow(id, r.follow === 'follow' ? 'stay' : 'follow'); }
        else if (a === 'board') { var q = WB.rec(id); WB.setHoverboard(id, !q.hoverboard); }
        else if (a === 'rebuild') { var rb = WB.rebuild(id, function (n) { return window.ShdSparks ? window.ShdSparks.spend(n, 'bot-rebuild', id) : false; }); toast(rb.ok ? 'New body ready' : rb.why); }
        else if (a === 'forge') window.open('/agent-forge.html', '_blank');
      }
    };
  };

  M.plots = function () {
    var WS = window.WorldSurvival, sp = WS ? WS.spots() : [], act = WS ? WS.active() : null, auto = WS ? WS.isAuto() : true;
    return {
      title: 'PLOTS · HOMES · RESPAWN',
      list: sp.map(function (x) { return { id: x.id, t: x.name, s: x.kind, tag: act && act.id === x.id ? (auto ? 'AUTO' : 'ACTIVE') : '' }; }),
      empty: 'No home yet — claim a plot. Until then you respawn at the Marketplace.',
      detail: function (id) {
        if (!WS) return '<div class="empty">Survival module not loaded.</div>';
        var x = sp.filter(function (q) { return q.id === id; })[0], near = WS.nearRest(), st = WS.state;
        var head = '<h3>RESPAWN</h3><div>You wake at: <b style="color:' + THEME.gold + '">' + esc(act ? act.name : '—') + '</b>' + (auto ? ' (auto: home &gt; plot &gt; office &gt; realm bed &gt; Marketplace)' : ' (pinned)') + '</div>' +
          '<div style="margin:6px 0">Breath ' + Math.round(st.breath * 100) + '% · HP ' + Math.round(window.__playerHP == null ? 100 : window.__playerHP) + '</div>';
        var btns = '<button class="b g" data-a="save"' + (near ? '' : ' disabled') + '>SAVE SPOT HERE</button>' + '<button class="b" data-a="auto"' + (auto ? ' disabled' : '') + '>AUTO</button>';
        if (!near) btns += '<div class="empty">Stand at a bed-pod, home, plot or office to save a spot.</div>'; else btns += '<div class="empty">Rest point in range: ' + esc(near.name) + '</div>';
        if (x) btns += '<button class="b g" data-a="pin">RESPAWN HERE</button>' + (x.kind === 'bazaar' ? '' : '<button class="b" data-a="del">DELETE SPOT</button>') + '<button class="b" data-a="wp">SET WAYPOINT</button>';
        return head + btns;
      },
      act: function (id, a) {
        if (!WS) return; var x = sp.filter(function (q) { return q.id === id; })[0];
        if (a === 'save') WS.saveHere(); else if (a === 'auto') WS.setActive('auto');
        else if (a === 'pin' && x) WS.setActive(x.id); else if (a === 'del' && x) WS.removeSpot(x.id);
        else if (a === 'wp' && x) setWaypoint({ x: x.x, z: x.z, label: x.name, kind: 'Spot' });
      }
    };
  };
  M.wallet = function () {
    return {
      title: 'WALLET', list: [{ id: 'w1', t: 'PayBox', s: 'balance ' + pay() }, { id: 'w2', t: 'Sparks', s: String(sparks()) }], empty: '',
      detail: function () { var a = window.shaddaiPayBox && window.shaddaiPayBox.address; return '<h3>PAYBOX</h3><div>Address only — no keys ever live in the game.</div><div style="word-break:break-all;margin:8px 0">' + (a ? esc(a) : 'Not connected') + '</div><div class="empty">Purchases obey PayBox policy caps. PIKADON audits every authorization.</div>' + (a ? '<button class="b" data-a="copy">COPY ADDRESS</button>' : ''); },
      act: function (id, a) { if (a === 'copy' && navigator.clipboard) navigator.clipboard.writeText(window.shaddaiPayBox.address); }
    };
  };
  // ACADEMY (2026-11-06): the classes the Athenaeum class hall actually runs (athenaeum-class.html SAMPLE; keep in sync).
  // /api/academy/catalog is the paid-API provider catalog, NOT player classes, so it is not used here. Every class meets in the Athenaeum.
  var ATHENAEUM = { x: 3958.8, z: -3117.6, label: 'The Athenaeum', kind: 'Academy' };
  var HALL_CLASSES = [
    { id: 'cls:demo-paint', t: 'Holo-Painting: light and colour', s: 'Painting · level 2', teacher: 'TURTLE' },
    { id: 'cls:demo-build', t: 'Building: load paths and spans', s: 'Building · level 2', teacher: 'NEXUS' },
    { id: 'cls:demo-math', t: 'Math: vectors for movers', s: 'Math · level 1', teacher: 'QUILL' },
    { id: 'cls:demo-phys', t: 'Physics test: projectiles under gravity', s: 'Physics test · level 1', teacher: 'Guest teacher' }
  ];
  M.academy = function () {
    var AC = window.ShdAcademyCode;
    var list = [{ id: 'hall', t: 'The Athenaeum · class hall', s: AC ? 'Sign-in code ' + AC.current() : 'Open the class hall' }, { id: 'progress', t: 'Agent progress', s: 'tiers 1-7 · AI to Agentic AI', tag: 'RINGS' }, { head: 'CLASSES · ' + HALL_CLASSES.length }].concat(HALL_CLASSES);
    return {
      title: 'ACADEMY', list: list, empty: 'No classes scheduled.', selId: 'hall',
      detail: function (id) {
        if (id === 'hall') {   // 2026-11-05: the in-game sign-in code for athenaeum-class.html (no SMS - owner)
          var code = AC ? AC.current() : '------', left = AC ? AC.secondsLeft() : 0;
          return '<h3>The Athenaeum</h3><div>Your sign-in code</div><div style="font:700 34px/1.2 \'Share Tech Mono\',monospace;letter-spacing:.32em;color:' + THEME.gold + ';margin:8px 0">' + code + '</div>' +
            '<div class="empty">Changes in <span id="nvCodeLeft">' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + '</span>. Enter it at the class hall to take a seat. Only valid on this device.</div>' +
            '<button class="b g" data-a="hall">OPEN THE CLASS HALL</button><button class="b" data-a="wp">SET WAYPOINT</button>';
        }
        if (id === 'progress') return progressHtml() + '<button class="b g" data-a="dash">OPEN ON DASHBOARD</button>';
        var c = HALL_CLASSES.filter(function (x) { return x.id === id; })[0];
        if (!c) return '<div class="empty">Pick a class. All of them meet in the Athenaeum.</div><button class="b" data-a="wp">WAYPOINT TO THE ATHENAEUM</button>';
        return '<h3>' + esc(c.t) + '</h3><div>' + esc(c.s) + (c.teacher ? ' · ' + esc(c.teacher) : '') + '</div><div class="empty">Meets in the Athenaeum. Take a seat with your sign-in code.</div>' +
          '<button class="b g" data-a="hall">OPEN THE CLASS HALL</button><button class="b" data-a="wp">SET WAYPOINT</button>';
      },
      act: function (id, a) {
        if (a === 'hall') { window.open('/athenaeum-class.html', '_blank'); return; }
        if (a === 'wp') setWaypoint(ATHENAEUM);
        if (a === 'dash') openDash('academy');
      }
    };
  };
  // JOBS (2026-11-06): no bounty system on the server yet, so no made-up jobs. Rows here are live game loops that already pay.
  var JOBS = [];
  M.jobs = function () {
    return {
      title: 'JOBS & BOUNTIES', list: JOBS.map(function (j) { return { id: j.id, t: j.t, s: j.s }; }), empty: 'Bounty board coming soon. For now, earn Sparks in races (SPARKS), the Colosseum and the farm.',
      detail: function (id) { var j = JOBS.filter(function (x) { return x.id === id; })[0]; return j ? '<h3>' + esc(j.t) + '</h3><div>' + esc(j.s) + '</div><button class="b g" data-a="ac">ACCEPT</button>' : '<div class="empty">Bounties and player-posted jobs are coming. Nothing here is fake.</div>'; },
      act: function (id, a) { var j = JOBS.filter(function (x) { return x.id === id; })[0]; if (j && a === 'ac') { setWaypoint(j.pin); toast('Job accepted'); } }
    };
  };

  function activeBotName() {   // the bot whose body is out right now (window.WorldBots is the source of truth)
    var WB = window.WorldBots, st = WB && WB.state(), r = st && st.active ? WB.rec(st.active) : null, d = r && r.bodyState === 'active' ? WB.def(r.id) : null;
    return d ? d.name : null;
  }

  /* ---------------- render ---------------- */
  // WAVE2 (issue #4): the module factories re-scan live world state (inventory, pins, roster, showcase) on every
  // call, and render() used to call the factory on EVERY click — a full rescan + DOM rebuild per interaction.
  // The factory result (the module view-model) is now cached per module: it is built once per open (open()
  // invalidates), reused across selection clicks, and invalidated only when something may have changed the
  // underlying state — an action button ran, chat got new messages, or the dashboard link pushed an update.
  var _vcache = { id: null, mod: null };
  function view() { if (_vcache.id !== S.module || !_vcache.mod) { _vcache = { id: S.module, mod: M[S.module]() }; } return _vcache.mod; }
  function invalidateView() { _vcache.id = null; _vcache.mod = null; }
  function render() {
    if (!root) return;
    var mod = view(), sel = selected && mod.list.some(function (i) { return i.id === selected; }) ? selected : (mod.selId || null);
    root.setAttribute('data-module', S.module);
    elL.innerHTML = '<h3>' + mod.title + '</h3>' + (mod.status ? '<div class="substatus">' + esc(mod.status) + '</div>' : '') + (mod.list.length ? mod.list.map(function (i) { return i.head ? '<div class="rowhead">' + esc(i.head) + '</div>' : '<div class="row' + (i.id === sel ? ' sel' : '') + '" data-id="' + esc(i.id) + '" data-kind="' + esc(i.kind || '') + '" tabindex="0" role="button" aria-pressed="' + (i.id === sel) + '" title="' + esc(i.t) + '"><span>' + esc(i.t) + '<br><em>' + esc(i.s || '') + '</em></span><em>' + esc(i.tag || '') + '</em></div>'; }).join('') : '<div class="empty">' + esc(mod.empty) + '</div>');
    elR.innerHTML = mod.detail(sel);
    if (S.module === 'map') { var rmc = elR.querySelector('#nvRealmMap'); if (rmc) { drawRealmMap(rmc); rmc.onclick = function (e) { realmMapClick(rmc, e); }; } }
    elL.onclick = function (e) { var r = e.target.closest('.row'); if (!r) return; selected = r.dataset.id; if (mod.act && S.module === 'chat') mod.act(selected); render(); };
    elL.onkeydown = function (e) { if (e.key !== 'Enter' && e.key !== ' ') return; var r = e.target.closest && e.target.closest('.row'); if (!r) return; e.preventDefault(); selected = r.dataset.id; if (mod.act && S.module === 'chat') mod.act(selected); render(); };
    elR.onclick = function (e) { var b = e.target.closest('button[data-a]'); if (!b || b.disabled) return; if (mod.act) mod.act(sel, b.dataset.a); persist(); invalidateView(); render(); };
    // swivel
    var i = idx(), h = '';
    for (var d = -3; d <= 3; d++) { var NM = MODULES.length, m = MODULES[((i + d) % NM + NM) % NM], c = d === 0 ? 'c' : (Math.abs(d) === 1 ? 'n1' : (Math.abs(d) === 2 ? 'n2' : 'n2')); h += '<button class="hx ' + c + '" data-m="' + m.id + '" aria-label="' + m.label + '">' + icon(m.id) + '<small>' + m.label + '</small></button>'; }
    elSw.innerHTML = h; elSw.onclick = function (e) { var b = e.target.closest('.hx'); if (b) setModule(b.dataset.m); };
    var n = elNodes.children; for (var k = 0; k < n.length; k++) n[k].classList.toggle('act', n[k].dataset.m === S.module);
    elKp.innerHTML = '<div class="kpi gd"><b>SPARKS</b><span>' + sparks() + '</span></div><div class="kpi"><b>PAYBOX</b><span>' + pay() + '</span></div><div class="kpi"><b>AGENT REV</b><span>' + rev() + '</span></div>';
    elCore.textContent = activeBotName() || 'NO ACTIVE BOT';
    SLOTS.forEach(function (s) { var e = root.querySelector('[data-s="' + s + '"]'); if (e) { e.classList.toggle('on', !!S.flags.slots[s]); e.textContent = s.toUpperCase(); e.style.display = S.flags.slots[s] ? '' : 'none'; } });
  }
  function setModule(id) { if (!M[id]) return; S.module = id; selected = null; persist(); render(); root.classList.add('spin'); setTimeout(function () { root && root.classList.remove('spin'); }, 260); }

  /* ---------------- open / close ---------------- */
  var wasLocked = false;
  function open() {
    if (!root) build(); if (S.open) return;
    var ti = window.__getQualityTier ? window.__getQualityTier() : 0, bg = root.querySelector('.bg');
    var hq = ti >= 3 && !low(); bg.style.backdropFilter = bg.style.webkitBackdropFilter = hq ? 'blur(3px)' : 'none'; root.classList.toggle('hq', hq);   // full-screen + plate blur only on HIGH+ (a fill-rate tax)
    // WAVE2 (issue #4): Navi must NOT change the quality tier. The old open-cap/close-restore round-trip ran
    // __setQualityTier twice per use, and _applyQualityTier reallocates every composer/bloom render target and
    // disposes/recreates the shadow map each time — the multi-hundred-ms hitch on every Navi open/close. A UI
    // overlay does not get to tear down the render pipeline; the FPS governor owns the tier on its own schedule.
    wasLocked = !!document.pointerLockElement; if (wasLocked && document.exitPointerLock) try { document.exitPointerLock(); } catch (e) { }
    invalidateView();   // live state is re-scanned at most once per open (see view() cache below)
    S.open = true; root.classList.add('on'); document.body.classList.add('navi-open'); render(); requestAnimationFrame(function () { root.classList.add('show'); }); emit('open');
  }
  function close() {
    if (!S.open) return; closeModal(); S.open = false; document.body.classList.remove('navi-open'); root.classList.remove('show');
    setTimeout(function () { if (!S.open) root.classList.remove('on'); }, 280);
    var r = window.__w3dDebug && window.__w3dDebug.renderer; if (wasLocked && r && r.domElement.requestPointerLock) try { r.domElement.requestPointerLock(); } catch (e) { }
    persist(); emit('close');
  }
  function toggle() { S.open ? close() : open(); }
  var lastCode = null;
  setInterval(function () {   // ACADEMY code countdown ticks while it is on screen; re-render only when the code changes
    if (!S.open || S.module !== 'academy' || !root) return;
    var AC = window.ShdAcademyCode, el = root.querySelector('#nvCodeLeft'); if (!AC) return;
    var code = AC.current(); if (lastCode && code !== lastCode) { lastCode = code; invalidateView(); render(); return; } lastCode = code;
    if (el) { var left = AC.secondsLeft(); el.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'); }
  }, 1000);

  addEventListener('keydown', function (e) {
    var tag = ((document.activeElement || {}).tagName || '');
    if (/input|textarea|select/i.test(tag)) { if (S.open && e.code === 'Escape') { document.activeElement.blur(); e.stopImmediatePropagation(); } return; }
    if ((e.code === 'KeyY' || e.code === 'Backquote') && !e.repeat && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.stopImmediatePropagation(); toggle(); return; }
    if (!S.open) return;
    if (e.code === 'Escape') { e.stopImmediatePropagation(); if (modalEl) closeModal(); else close(); }
    else if (e.code === 'KeyQ' || e.code === 'ArrowLeft') { e.stopImmediatePropagation(); e.preventDefault(); setModule(step(-1)); }
    else if (e.code === 'KeyE' || e.code === 'ArrowRight') { e.stopImmediatePropagation(); e.preventDefault(); setModule(step(1)); }
  }, true);

  /* ---------------- waypoint compass ---------------- */
  function setWaypoint(w) { if (!w) return; S.waypoint = { x: w.x, z: w.z, label: w.label || 'Waypoint', kind: w.kind || '' }; persist(); toast('Waypoint set: ' + S.waypoint.label); emit('waypoint', S.waypoint); }
  function clearWaypoint() { S.waypoint = null; persist(); var e = document.getElementById('naviWp'); if (e) e.style.display = 'none'; emit('waypoint', null); }
  setInterval(function () {
    var el = document.getElementById('naviWp'); if (!el) return;
    var d = window.__w3dDebug, pp = d && d.playerPos, cam = d && d.camera;
    if (!S.waypoint || !pp || !cam) { el.style.display = 'none'; return; }
    var dx = S.waypoint.x - pp.x, dz = S.waypoint.z - pp.z, dist = Math.hypot(dx, dz), m = cam.matrixWorld.elements;
    var fx = -m[8], fz = -m[10], ang = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz);
    var arrow = Math.abs(ang) < .35 ? '▲' : (Math.abs(ang) > 2.8 ? '▼' : (ang > 0 ? '▶' : '◀'));   // ▼ = behind you (was mislabelled as left/right)
    var txt = arrow + ' ' + S.waypoint.label.toUpperCase() + ' · ' + fmtDist(dist) + ' · ' + bearing(dx, dz) + (Math.abs(ang) > 2.8 ? ' (behind)' : '');
    el.style.display = 'block'; if (el.textContent !== txt) el.textContent = txt;   // no DOM write when nothing changed
    if (dist * M_PER_UNIT < 6) { toast('Arrived: ' + S.waypoint.label); clearWaypoint(); }
  }, 250);

  function chatRerender(ch) {   // keep what the player is typing (and focus) across a re-render
    if (!root || S.module !== 'chat' || S.chat.channel !== ch) return;
    var el = root.querySelector('#nvChatIn'), v = el ? el.value : '', f = el && document.activeElement === el;
    invalidateView();   // the chat log changed — the cached view-model is stale
    render();
    var n = root.querySelector('#nvChatIn'); if (n) { n.value = v; if (f) { n.focus(); n.setSelectionRange(v.length, v.length); } }
  }
  window.Navi = {
    open: open, close: close, toggle: toggle, setModule: setModule, setWaypoint: setWaypoint, clearWaypoint: clearWaypoint,
    registerPin: function (p) { S.pins = S.pins.filter(function (x) { return x.id !== p.id; }); S.pins.push(p); },
    STYLES: STYLES.map(function (x) { return x[0]; }), style: getStyle, setStyle: setStyle, THEMES: THEMES.map(function (x) { return x[0]; }), theme: getTheme, setTheme: setTheme, drawRealmMap: drawRealmMap, realmSpots: realmSpots, mapView: function () { return mapView; }, setMapView: setMapView, swivelMode: getSwvMode, setSwivelMode: setSwvMode,
    unregisterPin: function (id) { S.pins = S.pins.filter(function (x) { return x.id !== id; }); },
    pins: function () { return knownPins(); },
    /* P1-12 (2026-11-20): opts.tag replaces any live toast on the same channel (a zone toast replaces the
       previous zone's toast instead of stacking); opts.life overrides the 4 s default (zone toasts use ~2 s).
       Untagged callers are unchanged. */
    toast: function (m, opts) { var c = document.getElementById('naviToasts'); if (!c) return; opts = opts || {}; var life = opts.life || 4000;
      if (opts.tag) { var old = c.querySelector('[data-toast-tag="' + opts.tag + '"]'); if (old) old.remove(); }
      var d = document.createElement('div'); if (opts.tag) d.setAttribute('data-toast-tag', opts.tag); d.textContent = m; c.appendChild(d); while (c.children.length > 3) c.firstChild.remove(); setTimeout(function () { d.remove(); }, life); },
    on: function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    enableSlot: function (name, fn) { S.flags.slots[name] = fn || function () { }; if (root) render(); },
    /* chat bridge: replace a channel's log with server messages [{u,t,me,at}] and re-render if CHAT is showing */
    chatSet: function (ch, msgs) { if (!S.chat.log[ch]) return; S.chat.log[ch] = msgs.slice(-80); chatRerender(ch); },
    chatPush: function (ch, m) { if (!S.chat.log[ch]) return; S.chat.log[ch].push(m); chatRerender(ch); },
    chatName: myName,
    mkFmt: { fmt: fmt, change: fmtChange, money: mkMoney, fng: fngValue, age: sigAge, peak: sigPeak, feed: feedWordOf, sigWord: sigWord, newsAge: newsAge, newsDate: newsDate, newsMatch: newsMatch, newsWord: newsWord, list: feedList, calls: sigCalls }
  };
  toast = function (m) { window.Navi.toast(m); };
  (function hookLink(n) { var L = window.WorldLink; if (L) L.on(function () { if (S.open && (S.module === 'bots' || S.module === 'academy')) { invalidateView(); render(); } }); else if (n < 40) setTimeout(function () { hookLink(n + 1); }, 500); })(0);
  if (document.body) build(); else addEventListener('DOMContentLoaded', build);
})();
