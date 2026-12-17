/* Agent Markets — Shaddai's own agent trading terminal inside Shaddai Markets. Shaddai is the original: our build re-integrates the standard market functions so nothing is forgotten.
   Live reads: Hyperliquid public info API (perps + xyz stock perps).
   Paper perp engine with per-agent mandates + hash-chained receipts.
   Live mode is a gated, prepared flow only: user-funded account,
   user-approved agent wallet (trade, never withdraw), no custody,
   no keys ever entered here. Fail-closed: unknown feed = no trades. */
(function () {
  if (window.shdAgentMarkets) return;
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { var v = Number(n); return isFinite(v) ? '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'unknown'; }
  function fnv(str) { var h = 0x811c9dc5; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }

  var KEY = 'shd.agentMarkets.v1';
  var AGENTS = ['ZEROX', 'Muse', 'Grok', 'Forged Agent'];
  var DEFAULT_WATCH = ['BTC', 'ETH', 'SOL', 'HYPE', 'xyz:NVDA', 'xyz:TSLA', 'xyz:GOLD'];
  function defMandate() { return { markets: 'watchlist', venues: 'solana,evm,hyperliquid,elysium', maxSizeUsd: 500, maxLeverage: 3, dailyLossHaltUsd: 100, killSwitch: false }; }
  /* Persisted paper state fails closed (2026-12-05): stored numbers must be real finite numbers —
   * a string amount/cap/cash never coerces into a fill or a balance, a corrupt cap reads unknown
   * (never silently raised to the default), and corrupt containers cannot brick the trade path.
   * Valid persisted values pass through bit-identical. */
  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function defState() {
    var m = {}; AGENTS.forEach(function (a) { m[a] = defMandate(); });
    return { cash: 10000, positions: [], receipts: [], mandates: m, watchlist: DEFAULT_WATCH.slice(), day: { date: '', realized: 0 }, live: { jurisdiction: 'US', agentAddress: '' }, proposals: [], swaps: [] };
  }
  function cleanMandate(m) {
    if (!isObj(m)) return defMandate();
    return { markets: typeof m.markets === 'string' ? m.markets : 'watchlist', venues: typeof m.venues === 'string' ? m.venues : 'solana,evm,hyperliquid,elysium',
      maxSizeUsd: fin(m.maxSizeUsd) && m.maxSizeUsd >= 0 ? m.maxSizeUsd : NaN, maxLeverage: fin(m.maxLeverage) && m.maxLeverage >= 0 ? m.maxLeverage : NaN,
      dailyLossHaltUsd: fin(m.dailyLossHaltUsd) && m.dailyLossHaltUsd >= 0 ? m.dailyLossHaltUsd : NaN, killSwitch: m.killSwitch === true };
  }
  function cleanProposal(p) {
    if (typeof p.agent !== 'string') p.agent = '';
    if (typeof p.venue !== 'string') p.venue = '';
    if (typeof p.pair !== 'string') p.pair = '';
    if (typeof p.source !== 'string' || !p.source) p.source = 'live read';
    if (!isObj(p.intent) || typeof p.intent.blocker !== 'string') p.intent = { venue: p.venue, signable: false, blocker: 'live gated' };
    return p;
  }
  function cleanState(s) {
    if (!isObj(s)) return defState();
    var out = defState();
    out.cash = fin(s.cash) && s.cash >= 0 ? s.cash : NaN;
    out.positions = Array.isArray(s.positions) ? s.positions.filter(function (p) { return isObj(p) && typeof p.id === 'string' && typeof p.agent === 'string' && typeof p.market === 'string' && typeof p.side === 'string'; }) : [];
    out.receipts = Array.isArray(s.receipts) ? s.receipts.filter(function (r) { return isObj(r) && typeof r.id === 'string' && typeof r.kind === 'string' && typeof r.detail === 'string' && typeof r.hash === 'string' && typeof r.prev === 'string'; }) : [];
    AGENTS.forEach(function (a) { out.mandates[a] = cleanMandate(isObj(s.mandates) ? s.mandates[a] : undefined); });
    out.watchlist = Array.isArray(s.watchlist) ? s.watchlist.filter(function (w, i) { return typeof w === 'string' && s.watchlist.indexOf(w) === i; }) : DEFAULT_WATCH.slice();
    out.day = isObj(s.day) ? { date: typeof s.day.date === 'string' ? s.day.date : '', realized: fin(s.day.realized) ? s.day.realized : NaN } : { date: '', realized: NaN };
    out.live = isObj(s.live) ? { jurisdiction: s.live.jurisdiction === 'OTHER' ? 'OTHER' : 'US', agentAddress: typeof s.live.agentAddress === 'string' ? s.live.agentAddress : '', eligible: s.live.eligible === true } : { jurisdiction: 'US', agentAddress: '', eligible: false };
    out.proposals = Array.isArray(s.proposals) ? s.proposals.filter(function (p) { return isObj(p) && typeof p.id === 'string'; }).map(cleanProposal) : [];
    out.swaps = Array.isArray(s.swaps) ? s.swaps.filter(function (w) { return isObj(w) && typeof w.venue === 'string' && typeof w.pair === 'string' && fin(w.usd) && w.usd > 0 && fin(w.qty) && w.qty > 0 && fin(w.price) && w.price > 0; }) : [];
    return out;
  }
  function state() {
    try { var s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) return cleanState(s); } catch (e) {}
    return defState();
  }
  function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  function today() { return new Date().toISOString().slice(0, 10); }
  function receipt(s, kind, detail) {
    if (!Array.isArray(s.receipts)) s.receipts = [];
    var prev = s.receipts.length && s.receipts[0] && typeof s.receipts[0].hash === 'string' ? s.receipts[0].hash : 'genesis';
    var r = { id: 'RCPT-AM-' + Date.now().toString(36).toUpperCase(), time: new Date().toISOString(), kind: kind, detail: detail, mode: 'PAPER', prev: prev };
    r.hash = fnv(prev + JSON.stringify([r.id, r.time, kind, detail]));
    s.receipts.unshift(r); return r;
  }

  var FEED = { ok: false, at: null, rows: {}, elysium: 'UNKNOWN' };
  function hlPost(body) {
    return fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function loadFeed() {
    return Promise.all([
      hlPost({ type: 'metaAndAssetCtxs' }),
      hlPost({ type: 'metaAndAssetCtxs', dex: 'xyz' }).catch(function () { return null; })
    ]).then(function (res) {
      var rows = {};
      res.forEach(function (d) {
        if (!d || !d[0] || !d[1]) return;
        d[0].universe.forEach(function (u, i) {
          var c = d[1][i] || {};
          var mark = parseFloat(c.markPx), prev = parseFloat(c.prevDayPx);
          rows[u.name] = { name: u.name, mark: mark, chg: (isFinite(mark) && isFinite(prev) && prev > 0) ? (mark - prev) / prev * 100 : null, funding: parseFloat(c.funding), oi: parseFloat(c.openInterest), vol: parseFloat(c.dayNtlVlm), maxLev: u.maxLeverage, stock: u.name.indexOf('xyz:') === 0 };
        });
      });
      FEED.rows = rows; FEED.ok = Object.keys(rows).length > 0; FEED.at = new Date().toISOString();
    }).catch(function () { FEED.ok = false; FEED.at = new Date().toISOString(); }).then(function () {
      return fetch('https://rpc.elysium.kinetiq.xyz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) })
        .then(function (r) { return r.json(); })
        .then(function (j) { FEED.elysium = j && j.result ? 'PROVEN · block ' + parseInt(j.result, 16) : 'UNKNOWN'; })
        .catch(function () { FEED.elysium = 'UNKNOWN'; });
    });
  }

  function mandateAllows(s, agent, market, sizeUsd, lev) {
    var m = s.mandates && s.mandates[agent]; if (!m) return 'no mandate for ' + agent;
    if (m.killSwitch) return 'kill-switch ON for ' + agent;
    /* fail closed on bad numbers (2026-12-04; strict types 2026-12-05): NaN comparisons are false and
     * global isFinite coerces strings, so only real finite numbers pass any gate below. */
    if (!fin(m.maxSizeUsd) || !fin(m.maxLeverage) || !fin(m.dailyLossHaltUsd)) return 'mandate limits unknown for ' + agent;
    if (!fin(sizeUsd) || sizeUsd <= 0) return 'size unknown';
    if (!fin(lev) || lev <= 0) return 'leverage unknown';
    if (!s.day || !fin(s.day.realized)) return 'daily P&L unknown for ' + agent;
    if (m.markets !== 'watchlist') {
      var list = String(m.markets).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
      if (list.indexOf(market) < 0) return market + ' not in ' + agent + ' mandate markets';
    } else if (!Array.isArray(s.watchlist) || s.watchlist.indexOf(market) < 0) return market + ' not on the watchlist';
    if (sizeUsd > m.maxSizeUsd) return 'size ' + money(sizeUsd) + ' exceeds mandate max ' + money(m.maxSizeUsd);
    if (lev > m.maxLeverage) return 'leverage ' + lev + 'x exceeds mandate max ' + m.maxLeverage + 'x';
    if (s.day.date === today() && s.day.realized <= -Math.abs(m.dailyLossHaltUsd)) return 'daily loss halt hit for ' + agent;
    return null;
  }
  function openPerp(s, agent, market, side, sizeUsd, lev) {
    if (!FEED.ok || !FEED.rows[market] || !fin(FEED.rows[market].mark) || FEED.rows[market].mark <= 0) {
      var rr = receipt(s, 'REFUSED', agent + ' ' + side + ' ' + market + ' — feed UNKNOWN, fail-closed'); save(s); return { refused: 'Feed UNKNOWN — no trade (fail-closed). Receipt ' + rr.id };
    }
    var why = mandateAllows(s, agent, market, sizeUsd, lev);
    if (why) { var r2 = receipt(s, 'REFUSED', agent + ' ' + side + ' ' + market + ' — ' + why); save(s); return { refused: why + '. Receipt ' + r2.id }; }
    var margin = sizeUsd / lev;
    if (!fin(margin) || margin <= 0 || !fin(s.cash)) { var r4 = receipt(s, 'REFUSED', agent + ' ' + side + ' ' + market + ' — margin unknown, fail-closed'); save(s); return { refused: 'Margin UNKNOWN — no trade (fail-closed). Receipt ' + r4.id }; }
    if (margin > s.cash) { var r3 = receipt(s, 'REFUSED', agent + ' ' + side + ' ' + market + ' — margin ' + money(margin) + ' exceeds paper cash'); save(s); return { refused: 'Margin exceeds paper cash. Receipt ' + r3.id }; }
    var entry = FEED.rows[market].mark;
    if (!Array.isArray(s.positions)) s.positions = [];
    s.cash -= margin;
    var pos = { id: 'AM' + Date.now().toString(36).toUpperCase(), agent: agent, market: market, side: side, sizeUsd: sizeUsd, lev: lev, entry: entry, margin: +margin.toFixed(2), opened: new Date().toISOString() };
    s.positions.push(pos);
    var r = receipt(s, 'PERP-OPEN', agent + ' ' + side.toUpperCase() + ' ' + market + ' ' + money(sizeUsd) + ' @ ' + money(entry) + ' · ' + lev + 'x · margin ' + money(margin));
    save(s); return { pos: pos, receipt: r };
  }
  function closePerp(s, id) {
    var i = Array.isArray(s.positions) ? s.positions.findIndex(function (p) { return p && p.id === id; }) : -1; if (i < 0) return { refused: 'position not found' };
    var p = s.positions[i];
    var row = FEED.rows[p.market];
    if (!FEED.ok || !row || !fin(row.mark)) { var rr = receipt(s, 'REFUSED', 'close ' + p.id + ' — feed UNKNOWN, fail-closed'); save(s); return { refused: 'Feed UNKNOWN — cannot close (fail-closed). Receipt ' + rr.id }; }
    var dir = p.side === 'long' ? 1 : -1;
    var pnl = p.sizeUsd * (row.mark - p.entry) / p.entry * dir;
    if (!fin(p.entry) || p.entry <= 0 || !fin(p.sizeUsd) || p.sizeUsd <= 0 || !fin(pnl) || !fin(p.margin) || p.margin < 0 || !fin(s.cash) || (p.side !== 'long' && p.side !== 'short') || (isObj(s.day) && s.day.date === today() && !fin(s.day.realized))) { var r5 = receipt(s, 'REFUSED', 'close ' + p.id + ' — position numbers UNKNOWN, fail-closed'); save(s); return { refused: 'Position numbers UNKNOWN — cannot close (fail-closed). Receipt ' + r5.id }; }
    if (pnl < -p.margin) pnl = -p.margin; /* paper liquidation floor at margin */
    if (!isObj(s.day)) s.day = { date: '', realized: 0 };
    s.cash += p.margin + pnl;
    if (s.day.date !== today()) s.day = { date: today(), realized: 0 };
    s.day.realized += pnl;
    s.positions.splice(i, 1);
    var r = receipt(s, 'PERP-CLOSE', p.agent + ' ' + p.side.toUpperCase() + ' ' + p.market + ' entry ' + money(p.entry) + ' → ' + money(row.mark) + ' · PnL ' + (pnl >= 0 ? '+' : '') + money(pnl));
    save(s);
    if (window.shdWindowTools && window.shdWindowTools.importExternal) {
      window.shdWindowTools.importExternal(JSON.stringify({ source: 'agent-markets', receipts: [{ id: r.id, kind: 'PERP-CLOSE (paper)', symbol: p.market, qty: +(p.sizeUsd / p.entry).toFixed(6), price: row.mark, total: +(p.margin + pnl).toFixed(2), time: r.time }] }));
    }
    return { pnl: pnl, receipt: r };
  }

  /* ── Multi-chain venues + PayBox approval (2026-12-03) ──
     PayBox = approval layer on every venue: agent proposes under mandate →
     PayBox approval (user tap) → paper fill now; live = user signs in own
     wallet (Hyperliquid: approved agent wallet). Shaddai holds no keys. */
  var USDC_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  var SOL_MINTS = { SOL: 'So11111111111111111111111111111111111111112', JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' };
  var TROY_ADDR = '0x597E37295E8Ee74d55969def5007dD5Afb3A6b2a';
  var VENUE_PAIRS = { solana: ['SOL', 'JUP'], evm: ['ETH'], elysium: ['TROY'] };
  function normAgent(agent) { var raw = String(agent == null ? '' : agent).trim(), low = raw.toLowerCase(); for (var i = 0; i < AGENTS.length; i++) if (AGENTS[i].toLowerCase() === low) return AGENTS[i]; return raw; }
  function normVenue(venue) { return String(venue == null ? '' : venue).trim().toLowerCase(); }
  function normPair(pair) { return String(pair == null ? '' : pair).trim().toUpperCase(); }
  function venuePairWhy(venue, pair) { if (!VENUE_PAIRS[venue]) return venue + ' is not a quoted venue'; if (VENUE_PAIRS[venue].indexOf(pair) < 0) return pair + ' is not quoted on ' + venue; return null; }
  function venueQuote(venue, pair, usd) {
    venue = normVenue(venue); pair = normPair(pair);
    var pairWhy = venuePairWhy(venue, pair); if (pairWhy) return Promise.reject(new Error(pairWhy));
    if (venue === 'solana') {
      var mint = SOL_MINTS[pair]; if (!mint) return Promise.reject(new Error('unknown Solana pair'));
      var amt = Math.round(usd * 1e6);
      return fetch('https://quote-api.jup.ag/v6/quote?inputMint=' + USDC_SOL + '&outputMint=' + mint + '&amount=' + amt + '&slippageBps=50', { signal: (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(8000) : undefined })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { var out = parseFloat(j.outAmount) / 1e9; if (!isFinite(out) || out <= 0) throw new Error('no route'); return { qty: out, price: usd / out, source: 'Jupiter quote · live read', intent: { venue: 'solana', signable: false, blocker: 'live needs the user wallet signature on the Jupiter swap tx' } }; })
        .catch(function () {
          return fetch('https://api.dexscreener.com/latest/dex/tokens/' + mint)
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then(function (j) { var p = j && j.pairs && j.pairs[0]; var px = p ? parseFloat(p.priceUsd) : NaN; if (!isFinite(px) || px <= 0) throw new Error('no price'); return { qty: usd / px, price: px, source: 'DexScreener ' + pair + ' · live read (Jupiter unreachable)', intent: { venue: 'solana', signable: false, blocker: 'live needs the user wallet signature on the Jupiter swap tx' } }; });
        });
    }
    if (venue === 'evm') {
      return fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd')
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { var px = j && j.ethereum && j.ethereum.usd; if (!isFinite(px) || px <= 0) throw new Error('no price'); return { qty: usd / px, price: px, source: 'CoinGecko ETH · live read', intent: { venue: 'evm', signable: false, blocker: 'live needs a verified router ABI + the user wallet signature (unsigned tx prepared only)' } }; });
    }
    if (venue === 'elysium') {
      return fetch('https://api.dexscreener.com/latest/dex/tokens/' + TROY_ADDR)
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (j) { var p = j && j.pairs && j.pairs[0]; var px = p ? parseFloat(p.priceUsd) : NaN; if (!isFinite(px) || px <= 0) throw new Error('no TROY pair price'); return { qty: usd / px, price: px, source: 'DexScreener TROY · live read', intent: { venue: 'elysium', signable: false, blocker: 'live needs verified Troy write ABIs + the user wallet signature' } }; });
    }
    return Promise.reject(new Error('unknown venue'));
  }
  function mandateVenueOk(s, agent, venue, usd) {
    agent = normAgent(agent); venue = normVenue(venue);
    var m = s.mandates && s.mandates[agent]; if (!m) return 'no mandate for ' + agent;
    if (m.killSwitch) return 'kill-switch ON for ' + agent;
    if (!fin(m.maxSizeUsd) || !fin(m.dailyLossHaltUsd)) return 'mandate limits unknown for ' + agent;
    if (!fin(usd) || usd <= 0) return 'amount unknown';
    if (!s.day || !fin(s.day.realized)) return 'daily P&L unknown for ' + agent;
    var vs = String(m.venues || 'solana,evm,hyperliquid,elysium').split(',').map(function (x) { return x.trim().toLowerCase(); });
    if (vs.indexOf(venue) < 0) return venue + ' not in ' + agent + ' mandate venues';
    if (usd > m.maxSizeUsd) return 'size ' + money(usd) + ' exceeds mandate max ' + money(m.maxSizeUsd);
    if (s.day.date === today() && s.day.realized <= -Math.abs(m.dailyLossHaltUsd)) return 'daily loss halt hit for ' + agent;
    return null;
  }
  function proposeSwap(s, agent, venue, pair, usd) {
    agent = normAgent(agent); venue = normVenue(venue); pair = normPair(pair);
    var why = mandateVenueOk(s, agent, venue, usd);
    if (why) { var r = receipt(s, 'REFUSED', agent + ' ' + venue + ' ' + pair + ' — ' + why); save(s); return Promise.resolve({ refused: why + '. Receipt ' + r.id }); }
    var pairWhy = venuePairWhy(venue, pair);
    if (pairWhy) { var rp = receipt(s, 'REFUSED', agent + ' ' + venue + ' ' + pair + ' — ' + pairWhy); save(s); return Promise.resolve({ refused: pairWhy + '. Receipt ' + rp.id }); }
    return venueQuote(venue, pair, usd).then(function (q) {
      if (!fin(q.qty) || !fin(q.price) || q.qty <= 0 || q.price <= 0) throw new Error('quote numbers unknown');
      var p = { id: 'PROP-' + Date.now().toString(36).toUpperCase(), agent: agent, venue: venue, pair: pair, usd: usd, qty: q.qty, price: q.price, source: q.source, intent: q.intent, status: 'pending-paybox', time: new Date().toISOString() };
      if (!Array.isArray(s.proposals)) s.proposals = []; s.proposals.unshift(p); save(s);
      return { proposal: p };
    }).catch(function (e) {
      var r2 = receipt(s, 'REFUSED', agent + ' ' + venue + ' ' + pair + ' — quote UNKNOWN (' + e.message + '), fail-closed'); save(s);
      return { refused: 'Quote UNKNOWN — no proposal (fail-closed). Receipt ' + r2.id };
    });
  }
  function decideProposal(s, id, approve) {
    if (!Array.isArray(s.proposals)) s.proposals = [];
    var i = s.proposals.findIndex(function (p) { return p && p.id === id; }); if (i < 0) return { refused: 'proposal not found' };
    var p = s.proposals[i];
    if (p.status !== 'pending-paybox') return { refused: 'proposal already ' + p.status };
    if (!approve) { p.status = 'rejected'; var rj = receipt(s, 'PAYBOX-REJECT', p.agent + ' ' + p.venue + ' ' + p.pair + ' ' + money(p.usd) + ' — rejected in PayBox, nothing executed'); save(s); return { rejected: true, receipt: rj }; }
    /* Approval revalidates the persisted proposal (2026-12-05): real finite numbers that agree
     * with each other, the mandate as it stands now (kill-switch included), and the venue/pair. */
    if (!fin(p.usd) || p.usd <= 0 || !fin(p.qty) || p.qty <= 0 || !fin(p.price) || p.price <= 0 || Math.abs(p.qty * p.price - p.usd) > Math.max(0.01, p.usd * 1e-9) || !fin(s.cash)) { var r6 = receipt(s, 'REFUSED', p.agent + ' ' + p.venue + ' ' + p.pair + ' — amount unknown, fail-closed'); save(s); return { refused: 'Amount UNKNOWN — not filled (fail-closed). Receipt ' + r6.id }; }
    var why = mandateVenueOk(s, p.agent, p.venue, p.usd);
    if (why) { var rm = receipt(s, 'REFUSED', p.agent + ' ' + p.venue + ' ' + p.pair + ' — ' + why); save(s); return { refused: why + '. Receipt ' + rm.id }; }
    var pairWhy = venuePairWhy(normVenue(p.venue), normPair(p.pair));
    if (pairWhy) { var rp2 = receipt(s, 'REFUSED', p.agent + ' ' + p.venue + ' ' + p.pair + ' — ' + pairWhy); save(s); return { refused: pairWhy + '. Receipt ' + rp2.id }; }
    if (p.usd > s.cash) { var rr = receipt(s, 'REFUSED', p.agent + ' ' + p.venue + ' ' + p.pair + ' — exceeds paper cash'); save(s); return { refused: 'Exceeds paper cash. Receipt ' + rr.id }; }
    p.status = 'approved';
    s.cash -= p.usd;
    if (!Array.isArray(s.swaps)) s.swaps = []; s.swaps.unshift({ id: p.id, agent: p.agent, venue: p.venue, pair: p.pair, usd: p.usd, qty: p.qty, price: p.price, time: new Date().toISOString() });
    var r = receipt(s, 'SWAP', p.agent + ' ' + p.venue.toUpperCase() + ' buy ' + p.pair + ' ' + money(p.usd) + ' @ ' + money(p.price) + ' · ' + p.source + ' · PayBox approved');
    save(s);
    if (window.shdWindowTools && window.shdWindowTools.importExternal) {
      window.shdWindowTools.importExternal(JSON.stringify({ source: 'agent-markets', receipts: [{ id: r.id, kind: 'SWAP (paper)', symbol: p.pair, qty: +p.qty.toFixed(6), price: p.price, total: p.usd, time: r.time }] }));
    }
    return { filled: true, receipt: r, proposal: p };
  }

  function dispName(n) { return n.indexOf('xyz:') === 0 ? n.slice(4) + ' · stock perp' : n; }
  function render(root) {
    var s = state();
    var rows = s.watchlist.map(function (n) {
      var r = FEED.rows[n];
      if (!r) return '<div class="shd-wrow"><span><b>' + esc(dispName(n)) + '</b></span><span>unknown</span><button type="button" class="btn btn-ghost" data-am-unwatch="' + esc(n) + '">✕</button></div>';
      return '<div class="shd-wrow" data-am-row="' + esc(n) + '"><span><b' + (r.stock ? ' data-am-stock="' + esc(n) + '" style="cursor:pointer;text-decoration:underline"' : '') + '>' + esc(dispName(n)) + '</b> ' + money(r.mark) + ' <span style="color:' + (r.chg >= 0 ? '#00e5a0' : '#ff5c7a') + '">' + (r.chg == null ? '' : (r.chg >= 0 ? '+' : '') + r.chg.toFixed(2) + '%') + '</span></span>' +
        '<span style="font-size:11px;color:var(--text-muted)">funding ' + (isFinite(r.funding) ? (r.funding * 100).toFixed(4) + '%/h' : 'unknown') + ' · max ' + r.maxLev + 'x</span>' +
        '<button type="button" class="btn btn-ghost" data-am-news="' + esc(dispName(n)) + '">News</button> ' +
        '<button type="button" class="btn btn-ghost" data-am-unwatch="' + esc(n) + '">✕</button></div>';
    }).join('');
    var mandateCards = AGENTS.map(function (a) {
      var m = s.mandates[a] || defMandate();
      return '<div class="shd-wrow" style="align-items:flex-start"><span><b>' + esc(a) + '</b> mandate · PAPER<br>' +
        '<label style="font-size:11px">Markets <input data-am-m="' + esc(a) + ':markets" value="' + esc(m.markets) + '" style="width:130px"></label> ' +
        '<label style="font-size:11px">Venues <input data-am-m="' + esc(a) + ':venues" value="' + esc(m.venues || 'solana,evm,hyperliquid,elysium') + '" style="width:170px"></label> ' +
        '<label style="font-size:11px">Max $ <input data-am-m="' + esc(a) + ':maxSizeUsd" type="number" value="' + m.maxSizeUsd + '" style="width:70px"></label> ' +
        '<label style="font-size:11px">Max lev <input data-am-m="' + esc(a) + ':maxLeverage" type="number" value="' + m.maxLeverage + '" style="width:55px"></label> ' +
        '<label style="font-size:11px">Daily halt $ <input data-am-m="' + esc(a) + ':dailyLossHaltUsd" type="number" value="' + m.dailyLossHaltUsd + '" style="width:70px"></label></span>' +
        '<span><button type="button" class="btn btn-ghost" data-am-save="' + esc(a) + '">Save</button> ' +
        '<button type="button" class="btn btn-ghost" data-am-kill="' + esc(a) + '">' + (m.killSwitch ? 'Kill-switch ON — release' : 'Kill-switch') + '</button></span></div>';
    }).join('');
    var posRows = s.positions.map(function (p) {
      var r = FEED.rows[p.market]; var mark = r && isFinite(r.mark) ? r.mark : null;
      var pnl = mark == null ? null : p.sizeUsd * (mark - p.entry) / p.entry * (p.side === 'long' ? 1 : -1);
      return '<div class="shd-wrow"><span><b>' + esc(dispName(p.market)) + '</b> ' + p.side.toUpperCase() + ' ' + money(p.sizeUsd) + ' · ' + p.lev + 'x · ' + esc(p.agent) + '<br><span style="font-size:11px;color:var(--text-muted)">entry ' + money(p.entry) + (mark == null ? ' · mark unknown' : ' → ' + money(mark)) + (pnl == null ? '' : ' · uPnL ' + (pnl >= 0 ? '+' : '') + money(pnl)) + '</span></span>' +
        '<button type="button" class="btn btn-ghost" data-am-close="' + p.id + '">Close (PAPER)</button></div>';
    }).join('') || '<p class="fine">No open paper perps.</p>';
    var propRows = (s.proposals || []).filter(function (p) { return p.status === 'pending-paybox'; }).map(function (p) {
      return '<div class="shd-wrow"><span><b>PayBox approval</b> — ' + esc(p.agent) + ' wants ' + esc(p.venue.toUpperCase()) + ' buy ' + esc(p.pair) + ' ' + money(p.usd) + ' @ ' + money(p.price) + '<br><span style="font-size:11px;color:var(--text-muted)">' + esc(p.source) + ' · live: ' + esc(p.intent.blocker) + '</span></span>' +
        '<span><button type="button" class="btn btn-ghost" data-am-approve="' + p.id + '">Approve (PAPER)</button> <button type="button" class="btn btn-ghost" data-am-reject="' + p.id + '">Reject</button></span></div>';
    }).join('') || '<p class="fine">No proposals waiting in PayBox.</p>';
    var swapRows = (s.swaps || []).slice(0, 5).map(function (w) {
      return '<div class="shd-wrow"><span><b>' + esc(w.pair) + '</b> · ' + esc(w.venue.toUpperCase()) + ' · ' + (+w.qty).toFixed(4) + ' @ ' + money(w.price) + ' · ' + esc(w.agent) + '</span></div>';
    }).join('');
    var rcpts = s.receipts.slice(0, 8).map(function (r) {
      return '<div class="shd-wrow"><span>✓ ' + esc(r.id) + ' · ' + esc(r.kind) + ' — ' + esc(r.detail) + '</span><span style="font-size:10px;color:var(--text-muted)">#' + esc(r.hash) + ' ← ' + esc(r.prev) + '</span></div>';
    }).join('') || '<p class="fine">No receipts yet. Opens, closes, and refusals all write one.</p>';
    var us = s.live.jurisdiction === 'US';
    var statusLine = '<div class="amx-status"><span><b>PAPER</b> · simulated money</span><span>' + (FEED.ok ? 'Hyperliquid feed: PROVEN · ' + esc(String(FEED.at || '').slice(11, 19)) + ' UTC' : 'Hyperliquid feed: UNKNOWN · trading disabled (fail-closed)') + '</span><span>Elysium: ' + esc(FEED.elysium) + '</span><span>Paper cash ' + money(s.cash) + '</span><span>Eligibility: ' + (s.live.eligible ? 'confirmed' : 'not confirmed') + '</span><button type="button" class="btn btn-ghost" id="amRefresh">↻ Refresh feeds</button></div>';
    function card(title, sub, body, wide) {
      return '<section class="amx-card' + (wide ? ' amx-wide' : '') + '"><div class="amx-title">' + title + '</div>' + (sub ? '<p class="amx-sub">' + sub + '</p>' : '') + body + '</section>';
    }
    var usLine = us ? 'US jurisdiction: Hyperliquid restricts US persons — this surface stays paper / read-only for you. No routing around restrictions.' : 'Non-US: live still gated — execution requires verification + your explicit approval. Venue terms apply.';
    root.innerHTML =
      '<div class="amx-hero"><div class="amx-hero-t">Agent Markets</div><p class="amx-hero-s">Your agents trade paper perps and swaps inside mandates you set. You approve in PayBox. Every fill and refusal writes a receipt.</p>' + statusLine + '</div>' +
      '<div class="amx-grid">' +
      card('Trade — watchlist &amp; paper perps', 'Live prices with source and freshness. Tap a stock for its page.', 
        '<div class="shd-wrow"><span><button type="button" class="btn btn-ghost" data-am-filter="all">All</button> <button type="button" class="btn btn-ghost" data-am-filter="perp">Perps</button> <button type="button" class="btn btn-ghost" data-am-filter="stock">Stock perps</button></span></div>' +
        '<div id="amStockDetail"></div>' + rows +
        '<div class="shd-wrow"><span><input id="amAddSym" placeholder="Add symbol (BTC, xyz:NVDA…)" style="width:200px"> <button type="button" class="btn btn-ghost" id="amAddBtn">Add</button></span><span style="font-size:11px;color:var(--text-muted)">stock perps use the xyz: prefix</span></div>' +
        '<div class="amx-subhead">Open a paper perp</div>' +
        '<div class="shd-wrow"><span><select id="amAgent">' + AGENTS.map(function (a) { return '<option>' + esc(a) + '</option>'; }).join('') + '</select> ' +
        '<select id="amMarket">' + s.watchlist.map(function (n) { return '<option value="' + esc(n) + '">' + esc(dispName(n)) + '</option>'; }).join('') + '</select> ' +
        '<select id="amSide"><option value="long">Long</option><option value="short">Short</option></select> ' +
        '<label style="font-size:11px">Size $ <input id="amSize" type="number" value="250" style="width:80px"></label> ' +
        '<label style="font-size:11px">Lev <input id="amLev" type="number" value="2" style="width:55px"></label></span>' +
        '<button type="button" class="btn btn-ghost" id="amOpen">Open (PAPER)</button></div>' +
        '<div id="amMsg" class="shd-wrow" style="font-size:11px;color:var(--text-muted)">Mandate checks run before every open. Refusals write receipts too.</div>' +
        '<div class="amx-subhead">Open positions</div>' + posRows, true) +
      card('Mandates — what each agent may do', 'Markets, venues, size, leverage, daily halt, kill-switch. Checked before every trade.', mandateCards, true) +
      card('Multi-chain swaps — PayBox approval', 'Agent proposes → you approve in PayBox → paper fill → receipt in Wallet.',
        '<div class="shd-wrow"><span><select id="amVenue"><option value="solana">Solana</option><option value="evm">EVM (ETH)</option><option value="elysium">Elysium (TROY)</option></select> ' +
        '<select id="amPair"><option>SOL</option><option>JUP</option><option>ETH</option><option>TROY</option></select> ' +
        '<label style="font-size:11px">USD <input id="amSwapUsd" type="number" value="100" style="width:80px"></label></span>' +
        '<button type="button" class="btn btn-ghost" id="amPropose">Propose swap</button></div>' +
        '<div id="amSwapMsg" class="shd-wrow" style="font-size:11px;color:var(--text-muted)">Quote → mandate check → PayBox approval → paper fill → receipt in Wallet.</div>' +
        propRows + swapRows +
        '<details class="amx-details"><summary>Venues &amp; what stock exposure means here</summary><p>Solana (Jupiter quotes) · EVM Ethereum/Base/Arbitrum (unsigned tx prepared) · Hyperliquid perps above · Elysium/Troy. Stock exposure here is stock <b>perps</b> / tokenized — not brokerage shares.</p></details>', true) +
      card('Tools', 'Paper planning tools. Each run writes a receipt.',
        '<div class="amx-tools">' +
        '<div class="amx-tool"><button type="button" class="btn btn-ghost" id="amTwap">Split order</button><span>Splits a big paper order into timed slices (TWAP).</span></div>' +
        '<div class="amx-tool"><button type="button" class="btn btn-ghost" id="amArb">Price gap check</button><span>Compares two live SOL prices — look only, no trade.</span></div>' +
        '<div class="amx-tool"><button type="button" class="btn btn-ghost" id="amHedge">Pool hedge preview</button><span>Shows pool + hedge netting on paper.</span></div>' +
        '<div class="amx-tool"><button type="button" class="btn btn-ghost" id="amRoute">Cheapest NVDA route</button><span>Compares live NVDA prices across venues.</span></div>' +
        '</div>' +
        '<div id="amDeepMsg" class="shd-wrow" style="font-size:11px;color:var(--text-muted)">Every price carries its source + freshness; UNKNOWN disables trading.</div>') +
      card('Stock catalogue — keyless discovery', '',
        '<div class="shd-wrow"><span style="font-size:11px;color:var(--text-muted)">' + (FEED.ok ? Object.keys(FEED.rows).filter(function (n) { return n.indexOf('xyz:') === 0; }).length + ' xyz stock perps read live · paper min $1 · funding/liquidation risk applies · chains: Hyperliquid xyz · Solana tokenized (route compare) · EVM · Elysium · not brokerage shares' : 'Catalogue UNKNOWN — feed not proven (fail-closed)') + '</span></div>') +
      card('Markets News', '',
        '<div class="shd-wrow"><span style="font-size:11px" id="amNews">Headlines tied to your watchlist load from the News surface with source + time. No sourced headline reads unknown — proposals never invent news.</span></div>') +
      card('Copytrade — Marketplace strategies', '',
        '<div class="shd-wrow"><span style="font-size:11px">' + (function () { var by = {}; s.receipts.forEach(function (r) { var mm = String(r.detail || '').match(/^(\S+) /); if (!mm) return; by[mm[1]] = by[mm[1]] || 0; if (r.kind === 'PERP-OPEN' || r.kind === 'SWAP') by[mm[1]]++; }); var names = Object.keys(by).filter(function (a) { return by[a] > 0; }); return names.length ? names.map(function (a) { return '<b>' + esc(a) + '</b> — ' + by[a] + ' paper trade(s) · price unpriced (proposal)'; }).join('<br>') : 'No strategies listed yet — strategies appear only from real paper trades. Returns are never invented.'; })() + '<br><span style="color:var(--text-muted)">Copying runs under your mandate + PayBox approval. Past paper results do not promise future results.</span></span></div>') +
      card('Setup &amp; how it works', '',
        '<div class="shd-wrow"><span style="font-size:11px">Give your Muse/Grok this prompt: <i>"Connect to the Shaddai MCP, read my Agent Markets mandate, and paper-trade only through PayBox proposals — never ask for keys."</i> Then approve the mandate above. Wallet addresses stay yours; Shaddai holds no keys and takes no custody.</span></div>' +
        '<details class="amx-details"><summary>Four ways in</summary><p><b>Users</b> — trade paper here, approve in PayBox.<br><b>AI agents</b> — one prompt connects Muse/Grok/forged agents via MCP under mandates.<br><b>Enterprises</b> — mandates, spending limits, receipts, audit trail (PROPOSAL for team billing).<br><b>Websites</b> — embed path: MCP tools + dashboard export (PROPOSAL for public embed keys).</p></details>' +
        '<details class="amx-details"><summary>How it works, step by step</summary><p>1) Discovery reads live prices (source + freshness shown). 2) Agent proposes under its mandate — the Gate checks venues, size, leverage, daily halt, kill-switch. 3) PayBox approval is your tap. 4) Paper fills now with a hash-chained receipt; live means your wallet signs (Hyperliquid: approved agent wallet, trade-never-withdraw). Ownership proof = one wallet signature (prepared, gated). API shape: discovery → quotes → proposals → fills → portfolio/history, on MCP tools <i>stock_catalog, venue_quote, paybox_propose, paybox_decide, route_compare, agent_markets_export</i>. Full docs: MARKETS-DOCS.md with the build.</p></details>') +
      card('Eligibility + risk gate', 'Required before any live path. Paper is unaffected.',
        '<div class="shd-wrow"><span style="font-size:11px">' +
        '<label><input type="checkbox" data-am-gate="residency"> I attest I am not a resident of a sanctioned or restricted jurisdiction for the venues I use.</label><br>' +
        '<label><input type="checkbox" data-am-gate="risk"> I understand tokenized stocks/stock perps carry smart-contract, liquidity, regulatory, and counterparty risk, and are not brokerage shares.</label><br>' +
        '<label><input type="checkbox" data-am-gate="advice"> Nothing here is financial advice.</label><br>' +
        '<label><input type="checkbox" data-am-gate="scope"> My agents trade only inside mandates I set; only I can withdraw funds or export keys.</label><br>' +
        '<label><input type="checkbox" data-am-gate="security"> My wallet security is my responsibility; Shaddai never asks for keys.</label><br>' +
        '<label><input type="checkbox" data-am-gate="guarantee"> No execution or settlement is guaranteed.</label><br>' +
        '<span style="color:var(--text-muted)">Privacy: local state only; analytics cookies off by default (opt-out respected).</span></span>' +
        '<span><button type="button" class="btn btn-ghost" id="amGateSave">Confirm eligibility</button></span></div>' +
        '<div class="shd-wrow"><span style="font-size:11px;color:var(--text-muted)" id="amGateMsg">' + (s.live.eligible ? 'Eligibility confirmed — live still gated on verification + your approval.' : 'Live controls stay blocked until eligibility is confirmed. Paper is unaffected.') + '</span></div>', true) +
      card('Live — gated, prepared only', usLine + ' An approved agent wallet can trade; it can never withdraw.',
        '<div class="shd-wrow"><span><label style="font-size:11px">Jurisdiction <select id="amJur"><option value="US"' + (us ? ' selected' : '') + '>United States</option><option value="OTHER"' + (!us ? ' selected' : '') + '>Other</option></select></label> ' +
        '<input id="amAddr" placeholder="0x… agent address (not a key)" value="' + esc(s.live.agentAddress || '') + '" style="width:230px"> <button type="button" class="btn btn-ghost" id="amAddrSave">Save address</button></span>' +
        '<span><button type="button" class="btn btn-ghost" disabled title="Live execution is gated">Open (LIVE)</button></span></div>' +
        '<details class="amx-details"><summary>How live would work</summary><p>1) Fund your own Hyperliquid account. 2) In your own wallet, approve an agent/API wallet (approveAgent) — it can trade, it can never withdraw. 3) Paste the agent <b>address only</b> above to verify — never a key, Shaddai holds no keys and takes no custody. 4) Live execution stays gated until contracts/flows are verified and you approve.</p></details>', true) +
      card('Receipts', 'Hash-chained. Closes land in Wallet too.', rcpts, true) +
      '</div>';

    var msg = $('#amMsg', root);
    function say(t) { if (msg) msg.textContent = t; }
    $all('[data-am-filter]', root).forEach(function (b) { b.onclick = function () { var f = b.getAttribute('data-am-filter'); $all('[data-am-row]', root).forEach(function (row) { var n = row.getAttribute('data-am-row'); var isStock = n.indexOf('xyz:') === 0; row.style.display = (f === 'all' || (f === 'stock' && isStock) || (f === 'perp' && !isStock)) ? '' : 'none'; }); }; });
    $all('[data-am-stock]', root).forEach(function (el) { el.onclick = function () { var n = el.getAttribute('data-am-stock'); var r = FEED.rows[n]; var d = $('#amStockDetail', root); if (!d || !r) return; d.innerHTML = '<div class="shd-wrow" style="align-items:flex-start"><span><b>' + esc(dispName(n)) + '</b> ' + money(r.mark) + ' · 24h ' + (r.chg == null ? 'unknown' : (r.chg >= 0 ? '+' : '') + r.chg.toFixed(2) + '%') + '<br><span style="font-size:11px;color:var(--text-muted)">Routing: Hyperliquid xyz dex (stock perp) · compare tokenized route with Best route · max ' + r.maxLev + 'x · funding ' + (isFinite(r.funding) ? (r.funding * 100).toFixed(4) + '%/h' : 'unknown') + ' · OI ' + (isFinite(r.oi) ? r.oi.toLocaleString('en-US') : 'unknown') + '<br>Latest news for ' + esc(n.slice(4)) + ': unknown — no sourced headline read for this ticker yet. Analyst ratings: not read (no source) — never invented.</span></span></div>'; }; });
    var rf = $('#amRefresh', root); if (rf) rf.onclick = function () { say('Refreshing feeds…'); loadFeed().then(function () { render(root); }); };
    var add = $('#amAddBtn', root); if (add) add.onclick = function () { var v = ($('#amAddSym', root).value || '').trim(); if (!v) return; if (!FEED.rows[v]) { say(v + ' not found in the Hyperliquid universe — not added.'); return; } var s2 = state(); if (s2.watchlist.indexOf(v) < 0) s2.watchlist.push(v); save(s2); render(root); };
    $all('[data-am-unwatch]', root).forEach(function (b) { b.onclick = function () { var s2 = state(); s2.watchlist = s2.watchlist.filter(function (x) { return x !== b.getAttribute('data-am-unwatch'); }); save(s2); render(root); }; });
    $all('[data-am-news]', root).forEach(function (b) { b.onclick = function () { var sym = b.getAttribute('data-am-news'); if (typeof showView === 'function') showView('news'); setTimeout(function () { var t = document.getElementById('newsTopic'); if (t) { t.value = sym; if (typeof renderNews === 'function') renderNews(); } }, 350); }; });
    $all('[data-am-save]', root).forEach(function (b) { b.onclick = function () { var a = b.getAttribute('data-am-save'); var s2 = state(); var m = s2.mandates[a] || defMandate(); $all('[data-am-m^="' + a + ':"]', root).forEach(function (inp) { var f = inp.getAttribute('data-am-m').split(':')[1]; m[f] = (f === 'markets' || f === 'venues') ? inp.value : (parseFloat(inp.value) || 0); }); s2.mandates[a] = m; save(s2); render(root); }; });
    $all('[data-am-kill]', root).forEach(function (b) { b.onclick = function () { var a = b.getAttribute('data-am-kill'); var s2 = state(); s2.mandates[a].killSwitch = !s2.mandates[a].killSwitch; receipt(s2, s2.mandates[a].killSwitch ? 'KILL-ON' : 'KILL-OFF', a); save(s2); render(root); }; });
    var op = $('#amOpen', root); if (op) op.onclick = function () { var s2 = state(); var res = openPerp(s2, $('#amAgent', root).value, $('#amMarket', root).value, $('#amSide', root).value, parseFloat($('#amSize', root).value) || 0, parseFloat($('#amLev', root).value) || 1); render(root); var m2 = $('#amMsg', root); if (m2) m2.textContent = res.refused ? ('REFUSED — ' + res.refused) : ('Opened ' + res.pos.id + ' · receipt ' + res.receipt.id); };
    $all('[data-am-close]', root).forEach(function (b) { b.onclick = function () { var s2 = state(); var res = closePerp(s2, b.getAttribute('data-am-close')); render(root); var m2 = $('#amMsg', root); if (m2) m2.textContent = res.refused ? ('REFUSED — ' + res.refused) : ('Closed · PnL ' + (res.pnl >= 0 ? '+' : '') + money(res.pnl) + ' · receipt ' + res.receipt.id + ' (also in Wallet)'); }; });
    var prop = $('#amPropose', root); if (prop) prop.onclick = function () { var s2 = state(); var sm = $('#amSwapMsg', root); if (sm) sm.textContent = 'Getting live quote…'; proposeSwap(s2, $('#amAgent', root).value, $('#amVenue', root).value, $('#amPair', root).value, parseFloat($('#amSwapUsd', root).value) || 0).then(function (res) { render(root); var m3 = $('#amSwapMsg', root); if (m3) m3.textContent = res.refused ? ('REFUSED — ' + res.refused) : ('Proposal ' + res.proposal.id + ' waiting in PayBox — approve to fill (PAPER).'); }); };
    $all('[data-am-approve]', root).forEach(function (b) { b.onclick = function () { var s2 = state(); var res = decideProposal(s2, b.getAttribute('data-am-approve'), true); render(root); var m3 = $('#amSwapMsg', root); if (m3) m3.textContent = res.refused ? ('REFUSED — ' + res.refused) : ('Filled · receipt ' + res.receipt.id + ' (also in Wallet)'); }; });
    $all('[data-am-reject]', root).forEach(function (b) { b.onclick = function () { var s2 = state(); var res = decideProposal(s2, b.getAttribute('data-am-reject'), false); render(root); var m3 = $('#amSwapMsg', root); if (m3) m3.textContent = 'Rejected in PayBox · receipt ' + (res.receipt ? res.receipt.id : ''); }; });
    function deep(t) { var d = $('#amDeepMsg', root); if (d) d.textContent = t; }
    var tw = $('#amTwap', root); if (tw) tw.onclick = function () { var s2 = state(); var mkt = $('#amMarket', root).value; var total = parseFloat($('#amSize', root).value) || 0; var why = mandateAllows(s2, $('#amAgent', root).value, mkt, total, 1); if (why) { var r = receipt(s2, 'REFUSED', 'TWAP ' + mkt + ' — ' + why); save(s2); render(root); deep('REFUSED — ' + why + '. Receipt ' + r.id); return; } if (!FEED.ok || !FEED.rows[mkt]) { deep('Feed UNKNOWN — no TWAP plan (fail-closed).'); return; } var per = +(total / 4).toFixed(2); var r2 = receipt(s2, 'TWAP-PLAN', mkt + ' ' + money(total) + ' in 4 slices of ' + money(per) + ' every 15m @ ' + money(FEED.rows[mkt].mark)); save(s2); render(root); deep('Split order: 4 slices of ' + money(per) + ' every 15m · receipt ' + r2.id + ' — open each slice with Open (PAPER).'); };
    var ab = $('#amArb', root); if (ab) ab.onclick = function () { deep('Scanning live reads…'); venueQuote('solana', 'SOL', 100).then(function (q) { var hl = FEED.rows.SOL; if (!hl || !isFinite(hl.mark)) { deep('Price gap check: fewer than 2 live reads — gap UNKNOWN (fail-closed).'); return; } var gap = Math.abs(hl.mark - q.price) / q.price * 100; var s2 = state(); var r = receipt(s2, 'ARB-SCAN', 'SOL gap ' + gap.toFixed(3) + '% HL ' + money(hl.mark) + ' vs Jupiter ' + money(q.price)); save(s2); render(root); deep('SOL gap ' + gap.toFixed(3) + '% (HL ' + money(hl.mark) + ' vs Jupiter ' + money(q.price) + ') — observation only · receipt ' + r.id); }).catch(function () { deep('Price gap check: Jupiter read UNKNOWN — gap UNKNOWN (fail-closed).'); }); };
    var hg = $('#amHedge', root); if (hg) hg.onclick = function () { deep('Running hedged-pool sim…'); venueQuote('solana', 'SOL', 100).then(function (q) { var hl = FEED.rows.SOL; if (!hl || !isFinite(hl.mark)) { deep('Pool hedge preview: HL read UNKNOWN — sim not run (fail-closed).'); return; } var dep = 1000; var drift = (hl.mark - q.price) / q.price; var lp = dep * (1 + drift / 2); var hedge = -dep * drift / 2; var fees = dep * 0.001; var s2 = state(); var r = receipt(s2, 'HEDGE-SIM', 'SOL/USDC LP ' + money(dep) + ' · LP ' + money(lp) + ' · hedge ' + money(hedge) + ' · sim fees ' + money(fees) + ' · net ' + money(lp + hedge + fees)); save(s2); render(root); deep('Pool hedge preview: LP ' + money(lp) + ' + hedge ' + money(hedge) + ' + sim fees ' + money(fees) + ' = net ' + money(lp + hedge + fees) + ' · receipt ' + r.id + ' (paper sim, fees modelled not earned)'); }).catch(function () { deep('Pool hedge preview: Jupiter read UNKNOWN — sim not run (fail-closed).'); }); };
    var rt = $('#amRoute', root); if (rt) rt.onclick = function () { deep('Comparing live routes…'); var routes = []; var hl = FEED.rows['xyz:NVDA']; if (hl && isFinite(hl.mark)) routes.push({ route: 'Hyperliquid xyz:NVDA stock perp', px: hl.mark }); fetch('https://api.dexscreener.com/latest/dex/search?q=NVDAx').then(function (r) { return r.json(); }).then(function (j) { var p = (j.pairs || []).find(function (x) { return x.baseToken && String(x.baseToken.symbol).toUpperCase() === 'NVDAX'; }); if (p) { var px = parseFloat(p.priceUsd); if (isFinite(px) && px > 0) routes.push({ route: 'Tokenized NVDAx on ' + (p.chainId || 'dex'), px: px }); } }).catch(function () {}).then(function () { if (!routes.length) { deep('Route compare: no live routes read — UNKNOWN (fail-closed).'); return; } routes.sort(function (a, b) { return a.px - b.px; }); var s2 = state(); var r = receipt(s2, 'ROUTE-COMPARE', 'NVDA best: ' + routes[0].route + ' ' + money(routes[0].px) + ' of ' + routes.length + ' route(s)'); save(s2); render(root); deep('Cheapest route read: ' + routes[0].route + ' ' + money(routes[0].px) + ' · ' + routes.length + ' route(s) · receipt ' + r.id + ' (stock perps/tokenized, not brokerage shares)'); }); };
    var gs = $('#amGateSave', root); if (gs) gs.onclick = function () { var boxes = $all('[data-am-gate]', root); var all = boxes.every(function (b) { return b.checked; }); var s2 = state(); s2.live.eligible = all; var r = receipt(s2, all ? 'ELIGIBILITY-CONFIRMED' : 'ELIGIBILITY-INCOMPLETE', all ? 'residency/risk/advice/scope/security/guarantee attested' : 'attestation incomplete — live stays blocked'); save(s2); render(root); var gm = $('#amGateMsg', root); if (gm) gm.textContent = all ? ('Eligibility confirmed · receipt ' + r.id + ' — live still gated on verification + your approval.') : ('Incomplete — every attestation is required. Receipt ' + r.id); };
    var jur = $('#amJur', root); if (jur) jur.onchange = function () { var s2 = state(); s2.live.jurisdiction = jur.value; save(s2); render(root); };
    var as = $('#amAddrSave', root); if (as) as.onclick = function () { var s0 = state(); if (!s0.live.eligible) { say('Eligibility gate: confirm every attestation above before any live-path control. Paper is unaffected.'); return; } var v = ($('#amAddr', root).value || '').trim(); if (v && !/^0x[0-9a-fA-F]{40}$/.test(v)) { say('That is not a valid 0x address — nothing saved. Never paste a private key here.'); return; } var s2 = state(); s2.live.agentAddress = v; save(s2); render(root); };
  }

  function amxStyle() {
    if (document.getElementById('amxStyle')) return;
    var st = document.createElement('style'); st.id = 'amxStyle';
    st.textContent = '.amx-hero{margin:4px 0 14px}.amx-hero-t{font-size:20px;font-weight:700;letter-spacing:.04em;color:#eafff5}.amx-hero-s{font-size:12px;color:var(--text-muted);margin:4px 0 10px;max-width:640px;line-height:1.5}' +
      '.amx-status{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;padding:10px 14px;border:1px solid rgba(0,229,160,.35);border-radius:14px;background:linear-gradient(160deg,rgba(0,229,160,.08),rgba(255,255,255,.02));box-shadow:0 0 18px rgba(0,229,160,.08),inset 0 1px 0 rgba(255,255,255,.06);font-size:11px;color:#c9f5e3}' +
      '.amx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:14px}.amx-wide{grid-column:1/-1}' +
      '.amx-card{position:relative;border:1px solid rgba(0,229,160,.28);border-radius:16px;padding:16px 16px 10px;background:linear-gradient(165deg,rgba(0,229,160,.06),rgba(255,255,255,.015) 55%);box-shadow:0 0 22px rgba(0,229,160,.07),inset 0 1px 0 rgba(255,255,255,.05);backdrop-filter:blur(6px)}' +
      '.amx-card:before{content:"";position:absolute;top:0;left:16px;right:16px;height:1px;background:linear-gradient(90deg,transparent,rgba(232,196,92,.55),transparent)}' +
      '.amx-title{font-size:14px;font-weight:700;letter-spacing:.03em;color:#eafff5;margin-bottom:2px}.amx-sub{font-size:11px;color:var(--text-muted);margin:0 0 8px;line-height:1.5}' +
      '.amx-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.amx-tool{display:flex;flex-direction:column;gap:5px}.amx-tool span{font-size:10.5px;color:var(--text-muted);line-height:1.45}' +
      '.amx-subhead{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#9fe8c9;margin:14px 0 2px}' +
      '.amx-details{margin:10px 0 6px;font-size:11px;color:var(--text-muted)}.amx-details summary{cursor:pointer;color:#9fe8c9;font-size:11px;padding:6px 0}.amx-details p{line-height:1.6;margin:4px 0 8px}' +
      '@media (max-width:640px){.amx-status{display:grid;grid-template-columns:1fr;gap:3px;padding:10px 12px;line-height:1.45}.amx-status button{justify-self:start;margin-top:4px}.amx-hero-t{font-size:17px}.amx-card{padding:14px 12px 8px;border-radius:14px}.amx-grid{gap:10px}#shdAgentMarketsHost{padding-bottom:150px}.amx-card .shd-wrow{scroll-margin-bottom:150px}.amx-card input,.amx-card select{max-width:100%}}';
    document.head.appendChild(st);
  }
  function boot() {
    amxStyle();
    var pv = $('#pipelineView'); if (!pv || $('#shdAgentMarkets')) return;
    var tab = document.createElement('div'); tab.id = 'shdAgentMarkets'; tab.className = 'card';
    tab.style.cssText = 'margin:12px;padding:14px';
    var host = document.createElement('div'); host.id = 'shdAgentMarketsHost'; tab.appendChild(host);
    var station = $('#mkStation-agentmk');
    if (station) station.appendChild(tab); else pv.appendChild(tab);
    render(host);
    loadFeed().then(function () { render(host); });
  }
  window.shdAgentMarkets = { render: function () { var h = $('#shdAgentMarketsHost'); if (h) render(h); }, refresh: function () { return loadFeed().then(function () { var h = $('#shdAgentMarketsHost'); if (h) render(h); }); }, state: state, openPerp: openPerp, closePerp: closePerp, proposeSwap: proposeSwap, decideProposal: decideProposal, venueQuote: venueQuote, feed: FEED };
  boot();
  setTimeout(boot, 1500);
})();
