/* world-live-feeds.js — one client for the FREE market + news feeds (2026-10-23, owner: "wiring the free apis into the navi for
 * markets and the screens in zerox shaddai city and news screen"). The backend already proxies + caches them (backend/markets-routes.js):
 *   /api/markets/tickers (CoinGecko) · /api/markets/fear-greed (alternative.me) · /api/markets/trending (CoinGecko) · /api/news/crypto (Cointelegraph RSS)
 * Shared by NAVI (MARKETS + NEWS modules) and the in-world screens (world-city-screens.js). Never fakes data: when the server is not
 * reachable each feed reports state 'offline' and the UI says so. Refresh: 60 s markets, 5 min news (the server caches longer).
 *   WorldFeeds.get(name) -> { state: 'idle'|'loading'|'ready'|'offline', data, at, okAt, stale } · WorldFeeds.on(fn) (called after any update)
 *   `at` is the last attempt (retry pacing); `okAt` is the last SUCCESS. When a refresh fails, last-good data
 *   stays available with stale=true so surfaces label it STALE instead of claiming the feed is live.
 */
(function (root) {
  'use strict';
  /* Payload rows fail closed (2026-12-05): an ok payload carrying null/string/symbol-less
   * entries must not brick a consumer's render or print "undefined" — bad rows drop at the
   * pick, valid rows pass through unchanged. */
  function isRow(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  var FEEDS = {
    tickers: { path: '/api/markets/tickers?ids=btc,eth,sol,bnb,xrp,doge,ada,avax', ttl: 60000, pick: function (j) { return Array.isArray(j.tickers) ? j.tickers.filter(function (x) { return isRow(x) && typeof x.symbol === 'string' && !!x.symbol; }) : []; } },
    fng: { path: '/api/markets/fear-greed', ttl: 600000, pick: function (j) { return (Array.isArray(j.data) ? j.data : [])[0] || null; } },
    trending: { path: '/api/markets/trending', ttl: 300000, pick: function (j) { return (j.data && Array.isArray(j.data.coins) ? j.data.coins : []).slice(0, 7).map(function (c) { var i = (c && isRow(c.item)) ? c.item : {}; return { symbol: typeof i.symbol === 'string' ? i.symbol.toUpperCase() : '', name: i.name, rank: i.market_cap_rank }; }).filter(function (x) { return !!x.symbol; }); } },
    news: { path: '/api/news/crypto', ttl: 300000, pick: function (j) { return Array.isArray(j.news) ? j.news.filter(function (x) { return isRow(x) && typeof x.title === 'string' && !!x.title; }) : []; } }
  };
  var S = {}, subs = [];
  Object.keys(FEEDS).forEach(function (k) { S[k] = { state: 'idle', data: null, at: 0, okAt: 0, stale: false }; });
  function base() { return (root.SHADDAI_API_BASE || '').replace(/\/$/, ''); }
  function load(k) {
    var F = FEEDS[k], s = S[k]; if (!F || s.state === 'loading') return;
    if (s.at && Date.now() - s.at < F.ttl) return;
    s.state = 'loading';
    fetch(base() + F.path, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (j) { if (!j || j.ok === false) throw new Error('not ok'); s.data = F.pick(j); s.state = 'ready'; s.at = Date.now();
        // A server cache fallback arrives labelled stale with its fetch time — it is last-good data, not a fresh read.
        if (j.stale === true) { s.stale = true; var ca = +j.cachedAt; if (isFinite(ca) && ca > 0) s.okAt = ca; }
        else { s.okAt = s.at; s.stale = false; }
        emit(); })
      .catch(function () { s.state = s.data ? 'ready' : 'offline'; s.at = Date.now(); s.stale = s.okAt > 0; emit(); });
  }
  function emit() { subs.forEach(function (f) { try { f(); } catch (e) { } }); }
  function get(k) { load(k); return S[k]; }
  function on(f) { subs.push(f); }
  setInterval(function () { Object.keys(FEEDS).forEach(function (k) { if (S[k].at) load(k); }); }, 30000);
  root.WorldFeeds = { get: get, on: on, FEEDS: FEEDS };
})(typeof window !== 'undefined' ? window : this);
