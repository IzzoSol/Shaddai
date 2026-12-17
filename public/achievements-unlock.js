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
 * {detail:{action,cards}} so a toast can render the real card art.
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
})();
