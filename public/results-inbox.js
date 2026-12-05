/* ══════════════════════════════════════════════════════════════════
   SHADDAI — RESULTS INBOX
   Renders a "📥 Results Inbox" of saved workflow/agent runs persisted via
   GET/POST/DELETE /api/results. Injects a "📥 Results" button into the
   dash Task Receipts card head (anchored on #receiptCountBadge) and opens
   a modal listing results. Self-contained, null-safe, never throws.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  try {

    var PANEL_ID = 'shdResults';
    var LIST_ID = 'shdResults-list';
    var STATUS_ID = 'shdResults-status';
    var NOTICE_ID = 'shdResults-notice';
    var armedDeleteId = null;

    var AG = {
      ORACLE:'🔮', ZEROX:'💰', NEXUS:'🛠', TURTLE:'🎨',
      QUILL:'✍', PIKADON:'🛡', SHADDAI:'⚡'
    };

    function esc(s){
      return String(s==null?'':s).replace(/[&<>"]/g, function(c){
        return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];
      });
    }

    function timeAgo(ts){
      try {
        var d = Date.now() - Number(ts);
        if (!(d >= 0)) return '';
        var s = Math.floor(d/1000);
        if (s < 60) return s + 's ago';
        var m = Math.floor(s/60); if (m < 60) return m + 'm ago';
        var h = Math.floor(m/60); if (h < 24) return h + 'h ago';
        var dd = Math.floor(h/24); if (dd < 7) return dd + 'd ago';
        return new Date(Number(ts)).toLocaleDateString();
      } catch(e){ return ''; }
    }

    function agentsStr(a){
      if (Array.isArray(a)) {
        return a.map(function(x){ return (AG[x]||'•') + ' ' + esc(x); }).join(' → ');
      }
      return esc(a || '');
    }

    function authHeaders(extra){
      var headers = {};
      var key;
      if (extra) for (key in extra) headers[key] = extra[key];
      try {
        var token = (window.SHD_AUTH && window.SHD_AUTH.token) || localStorage.getItem('shd_token') || '';
        if (token) headers.Authorization = 'Bearer ' + token;
      } catch(e){}
      return headers;
    }

    // ── build modal shell once ──
    function buildPanel(){
      if (document.getElementById(PANEL_ID)) return;
      var ov = document.createElement('div');
      ov.id = PANEL_ID;
      ov.setAttribute('aria-hidden', 'true');
      ov.innerHTML =
        '<div class="shdR-modal" role="dialog" aria-label="Results Inbox">' +
          '<div class="shdR-hd">' +
            '<span class="shdR-ico">📥</span>' +
            '<div class="shdR-hd-txt"><div class="shdR-title">Results Inbox</div>' +
              '<div class="shdR-sub">saved workflow &amp; agent runs</div></div>' +
            '<button class="shdR-refresh" id="shdResults-refresh" type="button" title="Refresh">⟳</button>' +
            '<button class="shdR-x" id="shdResults-close" type="button" title="Close">✕</button>' +
          '</div>' +
          '<div class="shdR-body">' +
            '<div class="shdR-status" id="' + STATUS_ID + '"></div>' +
            '<div class="shdR-notice" id="' + NOTICE_ID + '" aria-live="polite"></div>' +
            '<div class="shdR-list" id="' + LIST_ID + '">' +
            '<div class="shdR-empty">Loading…</div></div></div>' +
        '</div>';
      document.body.appendChild(ov);

      ov.addEventListener('click', function(e){ if (e.target === ov) close(); });
      var cb = document.getElementById('shdResults-close');
      if (cb) cb.addEventListener('click', close);
      var rb = document.getElementById('shdResults-refresh');
      if (rb) rb.addEventListener('click', function(){ refresh(); });

      document.addEventListener('keydown', function(e){
        if (e.key === 'Escape') {
          var p = document.getElementById(PANEL_ID);
          if (p && p.classList.contains('on')) close();
        }
      });

      // event delegation for expand + delete
      var list = document.getElementById(LIST_ID);
      if (list) list.addEventListener('click', function(e){
        var del = e.target.closest('.shdR-del');
        if (del) { e.stopPropagation(); armOrRemove(del); return; }
        var card = e.target.closest('.shdR-card');
        if (card) toggleCard(card);
      });
      if (list) list.addEventListener('keydown', function(e){
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var card = e.target.closest ? e.target.closest('.shdR-card') : null;
        if (card && e.target === card) { e.preventDefault(); toggleCard(card); }
      });
    }

    function toggleCard(card){
      var openNow = card.classList.toggle('open');
      card.setAttribute('aria-expanded', openNow ? 'true' : 'false');
    }

    function setStatus(text){
      var el = document.getElementById(STATUS_ID);
      if (el) el.textContent = text || '';
    }

    function setNotice(text, kind){
      var el = document.getElementById(NOTICE_ID);
      if (!el) return;
      el.textContent = text || '';
      el.className = 'shdR-notice' + (kind ? ' shdR-notice-' + kind : '');
    }

    function chipsHtml(r){
      var rc = (r && r.receipt) || {};
      var steps = typeof rc.steps === 'number' ? rc.steps
        : (Array.isArray(r.steps) ? r.steps.length : 0);
      var savedAt = rc.savedAt || r.at;
      var chips = '<span class="shdR-chip shdR-chip-owner">Owner-bound</span>';
      var wf = rc.workflowId || r.workflowId;
      if (wf) chips += '<span class="shdR-chip">' + esc(wf) + '</span>';
      chips += '<span class="shdR-chip">' + steps + (steps === 1 ? ' step' : ' steps') + '</span>';
      if (savedAt) {
        try { chips += '<span class="shdR-chip">' + esc(new Date(Number(savedAt)).toLocaleString()) + '</span>'; } catch(e){}
      }
      return '<div class="shdR-chips">' + chips + '</div>';
    }

    function renderList(results){
      var list = document.getElementById(LIST_ID);
      if (!list) return;
      armedDeleteId = null;
      if (!results || !results.length) {
        setStatus('0 saved results · owner-bound');
        list.innerHTML = '<div class="shdR-empty">No saved results yet. Run a workflow and it will appear here.</div>';
        return;
      }
      setStatus(results.length + (results.length === 1 ? ' saved result' : ' saved results') + ' · owner-bound');
      list.innerHTML = results.map(function(r){
        r = r || {};
        var stepsHtml = '';
        if (Array.isArray(r.steps) && r.steps.length) {
          stepsHtml = r.steps.map(function(s, idx){
            s = s || {};
            return '<div class="shdR-step"><div class="shdR-step-hd">STEP ' + (idx+1) + ' · ' +
              (AG[s.agent]||'•') + ' ' + esc(s.agent) + '</div>' +
              '<div class="shdR-step-out">' + esc(s.output) + '</div></div>';
          }).join('');
        }
        return '<div class="shdR-card" data-id="' + esc(r.id) + '" tabindex="0" aria-expanded="false">' +
          '<div class="shdR-card-hd">' +
            '<div class="shdR-card-main">' +
              '<div class="shdR-card-title">' + esc(r.title || 'Untitled') + '</div>' +
              '<div class="shdR-card-meta">' + agentsStr(r.agents) +
                '<span class="shdR-time">' + esc(timeAgo(r.at)) + '</span></div>' +
              chipsHtml(r) +
            '</div>' +
            '<button class="shdR-del" type="button" data-id="' + esc(r.id) + '" title="Delete" aria-label="Delete result">✕</button>' +
          '</div>' +
          '<div class="shdR-card-body">' +
            (r.input ? '<div class="shdR-lbl">Input</div><div class="shdR-input">' + esc(r.input) + '</div>' : '') +
            (stepsHtml ? '<div class="shdR-lbl">Steps</div>' + stepsHtml : '') +
            '<div class="shdR-lbl">Final Output</div>' +
            '<div class="shdR-output">' + esc(r.output) + '</div>' +
          '</div>' +
        '</div>';
      }).join('');
    }

    function showSignIn(){
      var l = document.getElementById(LIST_ID);
      if (l) l.innerHTML = '<div class="shdR-empty">Sign in to see your saved results.</div>';
      setStatus('Signed out · results are owner-bound');
    }

    function showLoadError(){
      var l = document.getElementById(LIST_ID);
      if (l) l.innerHTML = '<div class="shdR-empty shdR-error">Could not load results. Your saved results were not changed — try Refresh.</div>';
      setStatus('Load failed · owner-bound');
    }

    function refresh(){
      var list = document.getElementById(LIST_ID);
      if (list && !list.querySelector('.shdR-card')) list.innerHTML = '<div class="shdR-empty">Loading…</div>';
      return fetch('/api/results', { headers: authHeaders() })
        .then(function(r){
          if (r.status === 401) { showSignIn(); return null; }
          return r.json().then(
            function(d){ return { ok: r.ok, d: d }; },
            function(){ return { ok: false, d: null }; }
          );
        })
        .then(function(x){
          if (!x) return;
          // A failed read is an error state, never an empty inbox.
          if (!x.ok || !x.d || x.d.ok === false) { showLoadError(); return; }
          renderList(x.d.results ? x.d.results : []);
        })
        .catch(function(){ showLoadError(); });
    }

    // Two-step delete: first tap arms the button, second tap deletes.
    function armOrRemove(btn){
      var id = btn.getAttribute('data-id');
      if (!id) return;
      if (armedDeleteId !== id) {
        armedDeleteId = id;
        btn.classList.add('armed');
        btn.textContent = 'Delete?';
        btn.setAttribute('aria-label', 'Confirm delete result');
        setNotice('Tap Delete? again to remove this result.', 'warn');
        return;
      }
      armedDeleteId = null;
      removeResult(id);
    }

    function removeResult(id){
      if (!id) return;
      var card = document.querySelector('.shdR-card[data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
      if (card) card.style.opacity = '.4';
      fetch('/api/results/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })
        .then(function(r){
          if (r.status === 401) { showSignIn(); return; }
          if (r.status === 404) {
            refresh().then(function(){ setNotice('That result is already gone.', 'warn'); });
            return;
          }
          if (!r.ok) {
            if (card) card.style.opacity = '';
            setNotice('Delete failed — result kept.', 'error');
            return;
          }
          refresh().then(function(){ setNotice('Result deleted.', 'ok'); });
        })
        .catch(function(){
          if (card) card.style.opacity = '';
          setNotice('Delete failed — result kept.', 'error');
        });
    }

    function open(){
      buildPanel();
      var p = document.getElementById(PANEL_ID);
      if (!p) return;
      p.classList.add('on');
      p.setAttribute('aria-hidden', 'false');
      refresh();
    }

    function close(){
      var p = document.getElementById(PANEL_ID);
      if (!p) return;
      p.classList.remove('on');
      p.setAttribute('aria-hidden', 'true');
    }

    // ── inject "📥 Results" button into the dash Task Receipts card head ──
    // (poll up to 6s). DASHFIX #5: the old mount, #shaddaiHome .hh-bar, exists
    // on no page, so the poll never matched — and the button it built was
    // never appended to the DOM either. The Task Receipts card is part of the
    // dash view's static HTML; its #receiptCountBadge anchors the card head.
    (function injectButton(){
      var tries = 0;
      var timer = setInterval(function(){
        tries++;
        try {
          var badge = document.getElementById('receiptCountBadge');
          var bar = badge ? badge.parentElement : null;
          if (bar) {
            if (!document.getElementById('shdResults-navBtn')) {
              var btn = document.createElement('button');
              btn.id = 'shdResults-navBtn';
              btn.type = 'button';
              btn.className = 'btn btn-ghost shdR-navbtn';
              btn.style.cssText = 'font-size:8px;padding:3px 8px';
              btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/><path d="M4 13h4l2 3h4l2-3h4"/><path d="M12 3v9m0 0 3-3m-3 3-3-3"/></svg><span>Results</span>';
              btn.addEventListener('click', open);
              bar.appendChild(btn);
            }
            clearInterval(timer);
          } else if (tries >= 12) {
            clearInterval(timer);
          }
        } catch(e){ clearInterval(timer); }
      }, 500);
    })();

    window.SHADDAI_RESULTS = { open: open, refresh: refresh, close: close };

  } catch (err) {
    try { console.warn('[results-inbox] init failed', err); } catch (e) {}
    try {
      window.SHADDAI_RESULTS = window.SHADDAI_RESULTS ||
        { open: function(){}, refresh: function(){}, close: function(){} };
    } catch (e) {}
  }
})();
