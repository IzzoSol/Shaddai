'use strict';
/* achievements-unlock.js — dashboard tab -> achievement card wiring.
 *
 * Lane G audit (2026-12-15): nothing ever POSTed /api/collectables/unlock.
 * Lane 3 (2026-12-15): tab call-sites in index.html now call this AFTER the
 * real task succeeds (forge operative persisted, image URL returned, news
 * analysis returned, clips saved, API connected, workflow built) — never on
 * click, queue, fallback, or failure paths.
 *
 * Identity: the bearer token ONLY (SHD_AUTH.token / shd_token, else the
 * guest JWT). The server credits the VERIFIED uid from that token. No owner
 * is sent: shd_signed_in is a '1'/'0' flag, not a uid, and sending it put
 * every signed-in user in one shared bucket. No token -> no-op.
 *
 * Client-reportable actions only. aura_save is credited server-side on a
 * witnessed AURA hit; sell_skill/sell_pack need a payment-verified sale
 * surface (none exists yet); founder/elite/genesis are admin grants. The
 * server refuses all of those from clients.
 *
 * Newly unlocked cards are announced via 'shd:achievement-unlocked'
 * {detail:{action,cards}} AND rendered here as an animated unlock toast
 * with the real card art. (Audit 2026-12-16: the event was dispatched but
 * NOTHING listened, so no animation ever showed. The listener lives in
 * this file so the wiring cannot drift apart again.)
 * Achievements pay rarity points/reputation only — never minted Sparks.
 */
(function () {
  var REPORTABLE = {
    analyze_news: 1, generate_image: 1, forge_agent: 1,
    clip_video: 1, connect_api: 1, build_workflow: 1,
  };
  window.shdAchievement = function (action, n) {
    try {
      if (!REPORTABLE[action]) return Promise.resolve(null);
      var token = (window.SHD_AUTH && window.SHD_AUTH.token)
        || localStorage.getItem('shd_token')
        || window.__shdGuestJWT
        || localStorage.getItem('shd_guest_jwt');
      if (!token) return Promise.resolve(null);
      return fetch('/api/collectables/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action: action, n: Math.max(1, Math.min(5, Math.floor(Number(n) || 1))) }),
      }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (d && d.newlyUnlocked && d.newlyUnlocked.length) {
          try {
            window.dispatchEvent(new CustomEvent('shd:achievement-unlocked', {
              detail: { action: action, cards: d.newlyUnlocked },
            }));
          } catch (_) {}
        }
        return d;
      }).catch(function () { return null; });
    } catch (_) { return Promise.resolve(null); }
  };

  /* ── Unlock animation ────────────────────────────────────────────────
     Listens for the event dispatched above and shows each newly unlocked
     card: slide/flip-in toast with the real card art, rarity label, then
     fade out. Queued so multi-card unlocks play one at a time. Honours
     prefers-reduced-motion (no transform animation, still shown). */
  var _queue = [], _showing = false;
  function _ensureStyle() {
    if (document.getElementById('shd-ach-style')) return;
    var st = document.createElement('style');
    st.id = 'shd-ach-style';
    st.textContent =
      '#shd-ach-toast{position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;gap:12px;align-items:center;' +
      'background:rgba(8,12,10,.94);border:1px solid rgba(57,255,140,.55);border-radius:14px;padding:12px 16px 12px 12px;' +
      'color:#eafff2;font-family:inherit;box-shadow:0 10px 34px rgba(0,0,0,.55),0 0 22px rgba(57,255,140,.25);max-width:min(340px,86vw)}' +
      '#shd-ach-toast img{width:56px;height:56px;object-fit:cover;border-radius:10px;flex:0 0 auto}' +
      '#shd-ach-toast .shd-ach-kicker{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:#39ff8c}' +
      '#shd-ach-toast .shd-ach-name{font-size:15px;font-weight:700;line-height:1.25}' +
      '#shd-ach-toast .shd-ach-rarity{font-size:11px;text-transform:capitalize;color:#b9d8c6}' +
      '@keyframes shd-ach-in{0%{opacity:0;transform:translateY(26px) rotateX(38deg) scale(.92)}' +
      '60%{opacity:1;transform:translateY(-4px) rotateX(0) scale(1.02)}100%{opacity:1;transform:none}}' +
      '@keyframes shd-ach-out{to{opacity:0;transform:translateY(14px) scale(.96)}}' +
      '#shd-ach-toast.shd-ach-in{animation:shd-ach-in .55s cubic-bezier(.2,.9,.25,1.2) both}' +
      '#shd-ach-toast.shd-ach-out{animation:shd-ach-out .35s ease-in both}' +
      '@media (prefers-reduced-motion:reduce){#shd-ach-toast.shd-ach-in,#shd-ach-toast.shd-ach-out{animation:none}}';
    (document.head || document.documentElement).appendChild(st);
  }
  function _showNext() {
    if (_showing) return;
    var card = _queue.shift();
    if (!card) return;
    _showing = true;
    try {
      _ensureStyle();
      var old = document.getElementById('shd-ach-toast');
      if (old) old.remove();
      var el = document.createElement('div');
      el.id = 'shd-ach-toast';
      el.className = 'shd-ach-in';
      el.setAttribute('role', 'status');
      if (card.imageUrl) {
        var img = document.createElement('img');
        img.src = card.imageUrl; img.alt = '';
        el.appendChild(img);
      }
      var body = document.createElement('div');
      var kicker = document.createElement('div');
      kicker.className = 'shd-ach-kicker'; kicker.textContent = 'Achievement unlocked';
      var name = document.createElement('div');
      name.className = 'shd-ach-name'; name.textContent = card.name || card.id || 'Achievement';
      var rarity = document.createElement('div');
      rarity.className = 'shd-ach-rarity'; rarity.textContent = card.rarity || '';
      body.appendChild(kicker); body.appendChild(name);
      if (card.rarity) body.appendChild(rarity);
      el.appendChild(body);
      document.body.appendChild(el);
      setTimeout(function () { el.className = 'shd-ach-out'; }, 3400);
      setTimeout(function () {
        if (el.parentNode) el.remove();
        _showing = false; _showNext();
      }, 3800);
    } catch (_) { _showing = false; _showNext(); }
  }
  window.addEventListener('shd:achievement-unlocked', function (ev) {
    var cards = (ev && ev.detail && ev.detail.cards) || [];
    for (var i = 0; i < cards.length; i++) _queue.push(cards[i]);
    _showNext();
  });
})();
