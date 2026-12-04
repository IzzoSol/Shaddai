/* Shaddai Worlds hub: Create + World Feed tabs, and the share/play page.
   All server data is rendered with textContent / DOM nodes — never innerHTML. User worlds only ever
   run inside a sandboxed iframe (sandbox="allow-scripts", no allow-same-origin). */
(function () {
  'use strict';
  if (window.ShaddaiWorlds) return;
  var API = '/api/worlds';
  var cfg = null;

  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : String(v));
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function token() { try { return (window.SHD_AUTH && window.SHD_AUTH.token) || localStorage.getItem('shd_token') || ''; } catch (_) { return ''; } }
  function hdrs(extra) {
    var o = Object.assign({ 'Content-Type': 'application/json' }, extra || {});
    var t = token(); if (t) o.Authorization = 'Bearer ' + t;
    try { var d = localStorage.getItem('shd_dev_uid'); if (d) o['x-user-id'] = d; } catch (_) {}   // honoured by the server off-production only
    return o;
  }
  function signedIn() { try { return !!token() || !!localStorage.getItem('shd_dev_uid'); } catch (_) { return false; } }
  function rid() { var a = new Uint8Array(12); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return b.toString(16).padStart(2, '0'); }).join(''); }
  async function api(method, path, body, extra) {
    var r = await fetch(API + path, { method: method, headers: hdrs(extra), body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
    var j = {}; try { j = await r.json(); } catch (_) {}
    if (!r.ok && j.ok == null) j = { ok: false, error: 'Request failed (' + r.status + ')' };
    j._status = r.status; return j;
  }
  async function config() { if (!cfg) { var c = await api('GET', '/config'); if (c.ok) cfg = c; } return cfg || { templates: [], limits: {}, byokProviders: [] }; }
  function sp(n) { return '✦ ' + n; }
  function setMsg(el, text, kind) { el.textContent = text || ''; el.className = 'sw-msg' + (kind ? ' ' + kind : ''); }

  /* ── sandboxed player ──────────────────────────────────────────────── */
  function playerSrc() { var o = cfg && cfg.playerOrigin; return (o ? o.replace(/\/$/, '') : '') + '/worlds/player.html'; }
  /** Embed the sandboxed player. `getSpec()` resolves to the world spec once the player says it is ready. */
  function mountPlayer(box, getSpec, onBeat) {
    clear(box);
    var f = h('iframe', { title: 'World', sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', allow: '', loading: 'lazy' });
    f.src = playerSrc();
    var sent = false, timer = null;
    function onMsg(e) {
      if (e.source !== f.contentWindow) return;
      if (e.data && e.data.type === 'sw-ready' && !sent) {
        sent = true;
        Promise.resolve(getSpec()).then(function (spec) { if (spec) f.contentWindow.postMessage({ type: 'sw-spec', spec: spec }, '*'); });
      }
      if (e.data && e.data.type === 'sw-running' && onBeat && !timer) { onBeat(); timer = setInterval(onBeat, 20000); }
    }
    window.addEventListener('message', onMsg);
    box.appendChild(f);
    return function destroy() { window.removeEventListener('message', onMsg); if (timer) clearInterval(timer); clear(box); };
  }

  function modal(content, opts) {
    var wrap = h('div', { class: 'sw-modal', role: 'dialog', 'aria-modal': 'true' });
    var pane = h('div', { class: 'sw-pane' + (opts && opts.play ? ' sw-play' : '') }, [content]);
    wrap.appendChild(pane);
    var closed = false;
    function close() { if (closed) return; closed = true; document.removeEventListener('keydown', esc); if (wrap.parentNode) wrap.parentNode.removeChild(wrap); if (opts && opts.onClose) opts.onClose(); }
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc);
    wrap.addEventListener('click', function (e) { if (e.target === wrap) close(); });
    document.body.appendChild(wrap);
    return { close: close, pane: pane };
  }

  /* Enter a world: quote → (confirm price) → join → sandboxed player + heartbeat. */
  async function enterWorld(w, after) {
    if (!signedIn()) { alert('Sign in on the dashboard first to join worlds.'); return; }
    var q = await api('GET', '/' + w.id + '/quote');
    if (!q.ok) { alert(q.error || 'This world is not available.'); return; }
    if (q.alreadyJoined) return doJoin(null);
    if (q.free) {                                       // free worlds: the server still records the membership
      var fr = await api('POST', '/' + w.id + '/join', {});
      if (!fr.ok) { alert(fr.error || 'Could not join this world.'); return; }
      return doJoin(null);
    }
    var idem = rid();                                   // one key per confirmation: retries never double-charge
    var msg = h('div', { class: 'sw-msg' });
    var go = h('button', { class: 'sw-btn', type: 'button', text: 'Join for ' + q.priceSparks + ' Sparks' });
    var no = h('button', { class: 'sw-btn g', type: 'button', text: 'Cancel' });
    var m = modal(h('div', null, [
      h('div', { class: 'wh-card-title', text: 'JOIN ' + (w.title || 'WORLD').toUpperCase() }),
      h('p', { text: 'Entry: ' + q.priceSparks + ' Sparks (≈ $' + Number(q.usd).toFixed(2) + ').' }),
      h('p', { class: 'sw-note', text: 'The price is set by the server. You are charged only if the join succeeds; a failed join is refunded in full. Creator earnings are recorded in the ledger — no cash or tokens move.' }),
      h('div', { class: 'sw-row' }, [go, no]), msg,
    ]));
    no.addEventListener('click', m.close);
    go.addEventListener('click', async function () {
      go.disabled = true; setMsg(msg, 'Joining…');
      var r = await api('POST', '/' + w.id + '/join', { expectedMicros: q.priceMicros }, { 'Idempotency-Key': idem });
      if (r.ok) { m.close(); return doJoin(r.receipt); }
      go.disabled = r.code === 'IN_PROGRESS' ? true : false;
      setMsg(msg, r.error || 'Could not join.' + (r.refunded ? ' Your Sparks were refunded.' : ''), 'err');
    });
    function doJoin(receipt) { openPlayer(w); if (after) after(receipt); }
  }
  function openPlayer(w) {
    var box = h('div', { style: 'width:100%;height:100%' });
    var destroy = null;
    var m = modal(h('div', { style: 'width:100%;height:100%' }, [h('button', { class: "sw-btn g sw-x", type: "button", text: "✕ Close", onclick: function () { m.close(); } }), box]), {
      play: true, onClose: function () { if (destroy) destroy(); api('POST', '/' + w.id + '/presence', { leave: true }); },
    });
    destroy = mountPlayer(box, async function () {
      var r = await api('GET', '/' + w.id + '/play');
      if (!r.ok) { clear(box); box.appendChild(h('div', { class: 'sw-msg err', style: 'padding:20px', text: r.error || 'Could not open this world.' })); return null; }
      return r.spec;
    }, function () { api('POST', '/' + w.id + '/presence', {}); });
  }

  /* ── Feed ──────────────────────────────────────────────────────────── */
  var feedState = { sort: 'trending', entry: 'all', q: '' };
  function reportDialog(w) {
    var reasons = ['spam', 'sexual', 'hate', 'violence', 'scam', 'copyright', 'other'];
    var sel = h('select', { class: 'sw-sel' }, reasons.map(function (r) { return h('option', { value: r, text: r }); }));
    var note = h('input', { class: 'sw-in', maxlength: '300', placeholder: 'Optional details' });
    var msg = h('div', { class: 'sw-msg' });
    var send = h('button', { class: 'sw-btn', type: 'button', text: 'Send report' });
    var m = modal(h('div', null, [h('div', { class: 'wh-card-title', text: 'REPORT WORLD' }), h('label', { class: 'sw-lbl', text: 'Reason' }), sel, h('label', { class: 'sw-lbl', text: 'Details' }), note,
      h('div', { class: 'sw-row', style: 'margin-top:12px' }, [send, h('button', { class: 'sw-btn g', type: 'button', text: 'Cancel', onclick: function () { m.close(); } })]), msg]));
    send.addEventListener('click', async function () {
      if (!signedIn()) { setMsg(msg, 'Sign in to report.', 'err'); return; }
      var r = await api('POST', '/' + w.id + '/report', { reason: sel.value, note: note.value });
      setMsg(msg, r.ok ? 'Thanks — a moderator will review it.' : (r.error || 'Could not send.'), r.ok ? 'ok' : 'err');
      if (r.ok) setTimeout(m.close, 900);
    });
  }
  function shareUrl(w) { return location.origin + w.shareUrl; }
  function card(w, reload) {
    var like = h('button', { class: 'sw-btn g', type: 'button', text: (w.liked ? '♥ ' : '♡ ') + w.likes, title: 'Like' });
    like.addEventListener('click', async function () {
      if (!signedIn()) { alert('Sign in to like worlds.'); return; }
      var r = await api(w.liked ? 'DELETE' : 'POST', '/' + w.id + '/like');
      if (r.ok) { w.liked = r.liked; w.likes = r.likes; like.textContent = (w.liked ? '♥ ' : '♡ ') + w.likes; }
    });
    var join = h('button', { class: 'sw-btn', type: 'button', text: w.joined || w.mine ? 'Play' : (w.entry.free ? 'Join free' : 'Join · ' + sp(w.entry.sparks)) });
    join.addEventListener('click', function () { enterWorld(w, function () { if (reload) reload(); }); });
    var share = h('button', { class: 'sw-btn g', type: 'button', text: 'Share', title: 'Copy link' });
    share.addEventListener('click', async function () { try { await navigator.clipboard.writeText(shareUrl(w)); share.textContent = 'Copied'; } catch (_) { prompt('Copy this link', shareUrl(w)); } setTimeout(function () { share.textContent = 'Share'; }, 1200); });
    var rep = h('button', { class: 'sw-btn d', type: 'button', text: '⚑', title: 'Report', onclick: function () { reportDialog(w); } });
    var img = h('img', { class: 'sw-thumb', alt: '', decoding: 'async', src: w.thumbUrl });
    return h('div', { class: 'sw-card', 'data-world': w.id }, [
      img,
      h('div', { class: 'sw-body' }, [
        h('div', { class: 'sw-title', text: w.title, title: w.title }),
        h('div', { class: 'sw-meta' }, [h('span', { text: w.creator.handle }), h('span', { class: 'sw-tag ' + (w.entry.free ? 'free' : 'paid'), text: w.entry.free ? 'FREE' : sp(w.entry.sparks) }), w.live > 0 ? h('span', { class: 'sw-tag live', text: '● ' + w.live + ' playing' }) : h('span', { text: w.joins + ' joined' })]),
        h('div', { class: 'sw-note', text: w.tagline }),
        h('div', { class: 'sw-act' }, [join, like, share, rep]),
      ]),
    ]);
  }
  async function initFeed(root) {
    await config();
    clear(root);
    var grid = h('div', { class: 'sw-grid' }), msg = h('div', { class: 'sw-msg' }), bal = h('span', { class: 'sw-note' });
    function seg(opts, key) {
      return h('div', { class: 'sw-row' }, opts.map(function (o) {
        var b = h('button', { class: 'sw-chip' + (feedState[key] === o[0] ? ' on' : ''), type: 'button', text: o[1] });
        b.addEventListener('click', function () { feedState[key] = o[0]; initFeed(root); });
        return b;
      }));
    }
    var q = h('input', { class: 'sw-in', placeholder: 'Search worlds', value: feedState.q, maxlength: '60', style: 'max-width:220px' });
    q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { feedState.q = q.value; initFeed(root); } });
    root.appendChild(h('div', { class: 'sw wh-card' }, [
      h('div', { class: 'wh-card-hd' }, [h('div', null, [h('div', { class: 'wh-card-title', text: '📡 WORLD FEED' }), h('div', { class: 'sw-note', text: 'Join worlds other people made — free, or for a Spark entry fee set by the creator.' })]), bal]),
      h('div', { class: 'sw-row' }, [seg([['trending', 'Trending'], ['new', 'Newest'], ['top', 'Top']], 'sort'), seg([['all', 'All'], ['free', 'Free'], ['paid', 'Paid']], 'entry'), q]),
      msg, h('div', { style: 'height:12px' }), grid,
    ]));
    if (signedIn()) fetch('/api/credits/balance', { headers: hdrs() }).then(function (r) { return r.json(); }).then(function (b) { if (b && b.ok) bal.textContent = 'Your Sparks: ' + b.availableSparks; }).catch(function () {});
    var r = await api('GET', '/feed?sort=' + feedState.sort + '&entry=' + feedState.entry + '&q=' + encodeURIComponent(feedState.q) + '&limit=24');
    if (!r.ok) { setMsg(msg, r.error || 'Could not load the feed.', 'err'); return; }
    if (!r.items.length) grid.appendChild(h('div', { class: 'sw-note', text: 'No worlds here yet. Create the first one in the Create tab.' }));
    r.items.forEach(function (w) { grid.appendChild(card(w, function () { initFeed(root); })); });
  }

  /* ── Create ────────────────────────────────────────────────────────── */
  var create = { mode: 'quick', template: '', world: null, spec: null, quote: null };
  async function initCreate(root) {
    var c = await config();
    clear(root);
    var out = h('div'), mine = h('div'), earn = h('div', { class: 'sw-note' });
    var prompt = h('textarea', { class: 'sw-ta', maxlength: String(c.limits.promptMax || 600), placeholder: 'Describe your world: a neon night market with robots, a quiet island chain with boats…' });
    var key = h('input', { class: 'sw-in', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Your provider API key (OpenRouter, OpenAI, Anthropic, Groq, xAI, Gemini)' });
    var keyBox = h('div', null, [h('label', { class: 'sw-lbl', text: 'Your API key (used for this one request, never stored)' }), key]);
    var quoteEl = h('div', { class: 'sw-note' }), msg = h('div', { class: 'sw-msg' });
    var gen = h('button', { class: 'sw-btn', type: 'button', text: 'Generate world' });
    var tplRow = h('div', { class: 'sw-row' });
    function chips(el, items, get, set) {
      clear(el);
      items.forEach(function (it) {
        var b = h('button', { class: 'sw-chip' + (get() === it[0] ? ' on' : ''), type: 'button', text: it[1], title: it[2] || '' });
        b.addEventListener('click', function () { set(it[0]); chips(el, items, get, set); refreshMode(); });
        el.appendChild(b);
      });
    }
    chips(tplRow, [['', 'Auto']].concat(c.templates.map(function (t) { return [t.id, t.label, t.blurb]; })), function () { return create.template; }, function (v) { create.template = v; });
    var modeRow = h('div', { class: 'sw-row' });
    chips(modeRow, [['quick', 'Quick build · free', 'Templates, no AI'], ['byok', 'My own key · $0 model cost', 'Your provider bills you'], ['credits', 'Shaddai credits · 1 Spark = $' + (c.usdPerSpark || 1), 'Price shown first']], function () { return create.mode; }, function (v) { create.mode = v; create.quote = null; });
    async function refreshMode() {
      keyBox.style.display = create.mode === 'byok' ? 'block' : 'none';
      quoteEl.textContent = '';
      if (create.mode === 'credits') {
        if (prompt.value.trim().length < 3) { quoteEl.textContent = 'Type a description to see the price before you run.'; gen.disabled = true; return; }
        var q = await api('POST', '/generate/quote', { prompt: prompt.value, mode: 'credits', template: create.template });
        if (q.ok) { create.quote = q; quoteEl.textContent = 'Estimated ' + q.estimateSparks + ' Sparks · never more than ' + q.maxChargeSparks + ' · charged only if it succeeds. ' + q.note; gen.disabled = false; }
        else { gen.disabled = true; quoteEl.textContent = q.error || 'Could not price this run.'; }
      } else if (create.mode === 'byok') { quoteEl.textContent = 'Your provider bills you for the model. Shaddai charges nothing for the model.'; gen.disabled = false; }
      else { quoteEl.textContent = 'Free. Builds a world from templates with no model.'; gen.disabled = prompt.value.trim().length < 3; }
    }
    prompt.addEventListener('input', function () { if (create.mode !== 'credits') gen.disabled = prompt.value.trim().length < 3; });
    prompt.addEventListener('change', refreshMode);
    gen.addEventListener('click', async function () {
      if (!signedIn()) { setMsg(msg, 'Sign in on the dashboard to create worlds.', 'err'); return; }
      gen.disabled = true; setMsg(msg, 'Building your world…');
      var body = { prompt: prompt.value, mode: create.mode, template: create.template };
      if (create.mode === 'byok') body.byokKey = key.value;
      if (create.mode === 'credits' && create.quote) body.maxSparks = Number(create.quote.maxChargeSparks);
      var r = await api('POST', '/generate', body, { 'Idempotency-Key': rid() });
      key.value = '';
      gen.disabled = false;
      if (!r.ok) { setMsg(msg, r.error || 'Could not build the world.', 'err'); return; }
      setMsg(msg, 'Saved as a draft.' + (r.billing && r.billing.heldSparks && r.billing.heldSparks !== '0.00' ? ' Charged at real usage, never above ' + r.billing.heldSparks + ' Sparks.' : ''), 'ok');
      create.world = r.world; create.spec = r.spec; renderEditor(); loadMine();
    });

    function renderEditor() {
      clear(out);
      var w = create.world; if (!w) return;
      var title = h('input', { class: 'sw-in', maxlength: '60', value: w.title });
      var tag = h('input', { class: 'sw-in', maxlength: '140', value: w.tagline });
      var fee = h('input', { class: 'sw-in', type: 'number', min: '0', step: '0.01', value: w.entry.free ? '0' : String(Number(w.entry.sparks)), style: 'max-width:140px' });
      var maxp = h('input', { class: 'sw-in', type: 'number', min: '1', max: '200', value: String(w.maxPlayers || 50), style: 'max-width:110px' });
      var em = h('div', { class: 'sw-msg' });
      var prev = h('div', { class: 'sw-preview' });
      async function save() {
        var r = await api('PATCH', '/' + w.id, { title: title.value, tagline: tag.value, entrySparks: Number(fee.value) || 0, maxPlayers: Number(maxp.value) || 50 });
        if (r.ok) { create.world = r.world; w = r.world; setMsg(em, 'Draft saved.', 'ok'); loadMine(); } else setMsg(em, r.error || 'Could not save.', 'err');
        return r.ok;
      }
      out.appendChild(h('div', { class: 'sw wh-card' }, [
        h('div', { class: 'wh-card-title', text: 'YOUR NEW WORLD · ' + (w.status === 'published' ? 'PUBLISHED' : 'DRAFT') }),
        prev,
        h('label', { class: 'sw-lbl', text: 'Title' }), title, h('label', { class: 'sw-lbl', text: 'Tagline' }), tag,
        h('div', { class: 'sw-row' }, [
          h('div', null, [h('label', { class: 'sw-lbl', text: 'Entry fee (Sparks, 0 = free)' }), fee]),
          h('div', null, [h('label', { class: 'sw-lbl', text: 'Max players' }), maxp]),
        ]),
        h('div', { class: 'sw-note', text: 'Min ' + c.limits.minEntrySparks + ' · max ' + c.limits.maxEntrySparks + ' Sparks. The platform keeps ' + c.limits.platformFeePct + '%. Your earnings are recorded in the ledger; cash-out stays off until it is approved.' }),
        h('div', { class: 'sw-row', style: 'margin-top:12px' }, [
          h('button', { class: 'sw-btn g', type: 'button', text: 'Save draft', onclick: save }),
          h('button', { class: 'sw-btn', type: 'button', text: w.status === 'published' ? 'Update' : 'Publish to feed', onclick: async function () {
            if (!(await save())) return;
            var r = await api('POST', '/' + w.id + '/publish', {});
            if (r.ok) { create.world = r.world; setMsg(em, 'Published. It is live in the World Feed.', 'ok'); renderEditor(); loadMine(); } else setMsg(em, r.error || 'Could not publish.', 'err');
          } }),
        ]),
        em,
      ]));
      mountPlayer(prev, function () { return create.spec; });
    }

    async function loadMine() {
      if (!signedIn()) return;
      var r = await api('GET', '/mine');
      clear(mine);
      if (!r.ok) return;
      var list = h('div', { class: 'sw-grid' });
      r.items.forEach(function (w) {
        list.appendChild(h('div', { class: 'sw-card' }, [h('div', { class: 'sw-body' }, [
          h('div', { class: 'sw-title', text: w.title }),
          h('div', { class: 'sw-meta' }, [h('span', { class: 'sw-tag ' + (w.status === 'published' ? 'free' : 'paid'), text: w.status.toUpperCase() }), h('span', { text: w.entry.free ? 'Free' : sp(w.entry.sparks) }), h('span', { text: '♥ ' + w.likes })]),
          h('div', { class: 'sw-act' }, [
            h('button', { class: 'sw-btn g', type: 'button', text: 'Open', onclick: async function () { var p = await api('GET', '/' + w.id + '/play'); if (p.ok) { create.world = p.world; create.spec = p.spec; renderEditor(); out.scrollIntoView({ behavior: 'smooth' }); } } }),
            w.status === 'published' ? h('button', { class: 'sw-btn g', type: 'button', text: 'Unpublish', onclick: async function () { await api('POST', '/' + w.id + '/unpublish', {}); loadMine(); } }) : null,
            h('button', { class: 'sw-btn d', type: 'button', text: 'Delete', onclick: async function () { if (confirm('Delete this world?')) { await api('DELETE', '/' + w.id); if (create.world && create.world.id === w.id) { create.world = null; clear(out); } loadMine(); } } }),
          ]),
        ])]));
      });
      mine.appendChild(h('div', { class: 'sw wh-card' }, [h('div', { class: 'wh-card-hd' }, [h('div', { class: 'wh-card-title', text: 'MY WORLDS · ' + r.handle })]), r.items.length ? list : h('div', { class: 'sw-note', text: 'Nothing yet.' })]));
      var e = await api('GET', '/earnings');
      if (e.ok) earn.textContent = 'Creator earnings recorded: ' + e.earnedSparks + ' Sparks · cash-out is disabled until approved (nothing is paid out in money or tokens).';
    }

    root.appendChild(h('div', { class: 'sw wh-card' }, [
      h('div', { class: 'wh-card-hd' }, [h('div', null, [h('div', { class: 'wh-card-title', text: '✨ CREATE A WORLD' }), h('div', { class: 'sw-note', text: 'Describe it in plain words. Your world is saved as a draft you can tweak, preview and publish.' })])]),
      h('label', { class: 'sw-lbl', text: 'Describe your world' }), prompt,
      h('label', { class: 'sw-lbl', text: 'Style' }), tplRow,
      h('label', { class: 'sw-lbl', text: 'How should it be built?' }), modeRow,
      keyBox, h('div', { style: 'margin-top:10px' }, [quoteEl]),
      h('div', { class: 'sw-row', style: 'margin-top:12px' }, [gen]), msg,
    ]));
    root.appendChild(out); root.appendChild(mine); root.appendChild(h('div', { class: 'sw' }, [earn]));
    refreshMode(); loadMine();
    if (create.world) renderEditor();
  }

  /* ── share page (/worlds/play.html?id=…) ───────────────────────────── */
  async function initPlayPage(root) {
    await config();
    var id = new URLSearchParams(location.search).get('id') || '';
    clear(root);
    if (!/^w_[A-Za-z0-9_-]{6,24}$/.test(id)) { root.appendChild(h('p', { text: 'World not found.' })); return; }
    var r = await api('GET', '/' + id);
    if (!r.ok) { root.appendChild(h('p', { text: 'This world is not available.' })); return; }
    var w = r.world;
    root.appendChild(h('div', { class: 'sw-grid', style: 'grid-template-columns:minmax(260px,420px)' }, [card(w, function () { initPlayPage(root); })]));
    if (!signedIn()) root.appendChild(h('p', { class: 'sw-note', style: 'margin-top:12px' }, [document.createTextNode('Sign in on the '), h('a', { href: '/', text: 'Shaddai dashboard' }), document.createTextNode(' in this browser, then reload to join.')]));
  }

  window.ShaddaiWorlds = {
    mountCreate: initCreate, mountFeed: initFeed, mountPlayPage: initPlayPage, mountPlayer: mountPlayer, openPlayer: openPlayer,
  };
})();
