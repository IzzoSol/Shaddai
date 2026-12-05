/* Shaddai Libraries — Prompt Library + UI Library modules.
   Prompt modules are rendered from the real prompt sources already in the
   dashboard (CHAT_DEMOS, _projSectionConfig, WORKFLOW_TEMPLATES) — no
   invented prompts, no duplicate prompt store.
   UI modules are rendered from the sh-ui manifests. Demos load ONLY when
   the user taps Preview, and the preview frame is cleared on close so
   nothing burns memory in the background. */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function toast(msg) { if (typeof window.notify === 'function') window.notify(msg); }
  function copyText(text, doneMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(doneMsg); } catch (e) { toast('Copy failed — select the text and copy it'); }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(doneMsg); }, fallback);
    } else fallback();
  }

  /* ── Prompt Library ─────────────────────────────────────────────── */
  var _promptsDone = false;
  function promptModules() {
    var mods = [];
    // The prompt sources are top-level consts in index.html: they live in the
    // global lexical scope, not on window, so read them by bare name.
    try {
      var demos = (typeof CHAT_DEMOS !== 'undefined' && CHAT_DEMOS) || [];
      demos.forEach(function (d) {
        mods.push({ group: 'Ask an agent', title: d.label.replace(/^[^\w]+/, ''), agent: d.agent, body: d.prompt, source: 'Chat starter prompts', open: function () { if (typeof showView === 'function') showView('chat'); } });
      });
    } catch (e) {}
    try {
      var cfg = (typeof _projSectionConfig !== 'undefined' && _projSectionConfig) || {};
      Object.keys(cfg).forEach(function (k) {
        var c = cfg[k]; if (!c || !c.prompt) return;
        mods.push({ group: 'Build a project', title: c.label, agent: c.agent, body: c.prompt, source: 'Project Builder sections', open: function () { if (typeof showView === 'function') showView('projects'); } });
      });
    } catch (e) {}
    try {
      var tpl = (typeof WORKFLOW_TEMPLATES !== 'undefined' && WORKFLOW_TEMPLATES) || {};
      Object.keys(tpl).forEach(function (k) {
        var steps = tpl[k] || [];
        var body = steps.map(function (s, i) { return (i + 1) + '. ' + s.agent + ': ' + s.prompt; }).join('\n');
        mods.push({ group: 'Workflow chains', title: k.replace(/-/g, ' '), agent: steps.map(function (s) { return s.agent; }).join(' → '), body: body, source: 'Workflow chain templates', open: function () { if (typeof showView === 'function') showView('workflow'); } });
      });
    } catch (e) {}
    return mods;
  }
  window.shdInitPromptLibrary = function () {
    if (_promptsDone) return;
    var mount = document.getElementById('promptModules');
    if (!mount) return;
    _promptsDone = true;
    var mods = promptModules();
    mods.forEach(function (m, i) { m._id = 'pm-' + i; });
    var count = document.getElementById('promptModuleCount');
    if (count) count.textContent = mods.length + ' real prompts from this dashboard';
    var groups = [];
    mods.forEach(function (m) { if (groups.indexOf(m.group) === -1) groups.push(m.group); });
    var activeCat = 'All';
    var cats = document.getElementById('promptCats');
    var search = document.getElementById('promptSearch');
    var fcount = document.getElementById('promptFilterCount');
    function renderCats() {
      if (!cats) return;
      var all = ['All'].concat(groups);
      cats.innerHTML = all.map(function (g) {
        var n = g === 'All' ? mods.length : mods.filter(function (m) { return m.group === g; }).length;
        return '<button type="button" class="shd-lib-btn' + (g === activeCat ? ' primary' : '') + '" data-cat="' + esc(g) + '">' + esc(g) + ' (' + n + ')</button>';
      }).join('');
      cats.querySelectorAll('[data-cat]').forEach(function (b) {
        b.addEventListener('click', function () { activeCat = b.getAttribute('data-cat'); renderCats(); render(); });
      });
    }
    function render() {
      var q = search ? search.value.trim().toLowerCase() : '';
      var shown = mods.filter(function (m) {
        if (activeCat !== 'All' && m.group !== activeCat) return false;
        if (!q) return true;
        return (m.title + ' ' + m.body + ' ' + (m.agent || '') + ' ' + m.group).toLowerCase().indexOf(q) !== -1;
      });
      if (fcount) fcount.textContent = shown.length + ' of ' + mods.length + ' prompts';
      if (!shown.length) { mount.innerHTML = '<p class="shd-lib-loading">No prompts match. Clear the search or pick another category.</p>'; return; }
      var byGroup = {};
      shown.forEach(function (m) { (byGroup[m.group] = byGroup[m.group] || []).push(m); });
      mount.innerHTML = Object.keys(byGroup).map(function (g) {
        var cards = byGroup[g].map(function (m) {
          return '<article class="shd-lib-card">' +
            '<div class="shd-lib-card-head"><span class="shd-lib-title">' + esc(m.title) + '</span>' +
            (m.agent ? '<span class="shd-lib-chip">' + esc(m.agent) + '</span>' : '') + '</div>' +
            '<p class="shd-lib-body" id="' + m._id + '">' + esc(m.body) + '</p>' +
            '<div class="shd-lib-actions">' +
            '<button type="button" class="shd-lib-btn primary" data-copy="' + m._id + '">⧉ Copy prompt</button>' +
            '<button type="button" class="shd-lib-btn" data-open="' + m._id + '">Open source</button>' +
            '</div>' +
            '<div class="shd-lib-source">' + esc(m.source) + '</div>' +
            '</article>';
        }).join('');
        return '<h3 class="shd-lib-group">' + esc(g) + '</h3><div class="shd-lib-grid">' + cards + '</div>';
      }).join('');
      mount.querySelectorAll('[data-copy]').forEach(function (b) {
        b.addEventListener('click', function () {
          var el = document.getElementById(b.getAttribute('data-copy'));
          if (el) copyText(el.textContent, 'Prompt copied');
        });
      });
      mount.querySelectorAll('[data-open]').forEach(function (b) {
        b.addEventListener('click', function () {
          var m = mods.filter(function (x) { return x._id === b.getAttribute('data-open'); })[0];
          if (m && m.open) m.open();
        });
      });
    }
    if (search) search.addEventListener('input', render);
    renderCats(); render();
  };

  /* ── UI Library ─────────────────────────────────────────────────── */
  var _uiDone = false;
  var CATS = [
    { key: 'backgrounds', label: 'Backgrounds', demo: '/sh-ui/backgrounds/demo.html' },
    { key: 'sections', label: 'Sections' },
    { key: 'screens', label: 'Screens' },
    { key: 'templates', label: 'Templates' }
  ];
  function uiSnippet(cat, p) {
    if (cat === 'backgrounds') {
      return '<div data-shui-bg="' + p.name + '"></div>\n<script src="/sh-ui/backgrounds/' + p.file + '"><\/script>';
    }
    return '/sh-ui/' + cat + '/' + p.file + (p.needs ? '\nNeeds: ' + p.needs : '');
  }
  window.shdInitUiLibrary = function () {
    if (_uiDone) return;
    var mount = document.getElementById('uiModules');
    if (!mount) return;
    _uiDone = true;
    mount.innerHTML = '<p class="shd-lib-loading">Loading the sh-ui catalogue…</p>';
    Promise.all(CATS.map(function (c) {
      return fetch('/sh-ui/' + c.key + '/manifest.json').then(function (r) { return r.json(); }).then(function (m) { return { cat: c, manifest: m }; });
    })).then(function (all) {
      var total = all.reduce(function (n, x) { return n + (x.manifest.pieces || []).length; }, 0);
      var count = document.getElementById('uiModuleCount');
      if (count) count.textContent = total + ' sh-ui pieces \u2014 copy the piece, preview only when you tap';
      var byKey = {};
      all.forEach(function (x) { (x.manifest.pieces || []).forEach(function (p) { byKey[x.cat.key + '|' + p.name] = { cat: x.cat.key, piece: p }; }); });
      var activeCat = 'All';
      var catsEl = document.getElementById('uiCats');
      var searchEl = document.getElementById('uiSearch');
      var fcountEl = document.getElementById('uiFilterCount');
      function renderCats() {
        if (!catsEl) return;
        var labels = ['All'].concat(all.map(function (x) { return x.cat.label; }));
        catsEl.innerHTML = labels.map(function (g) {
          var n = g === 'All' ? total : all.filter(function (x) { return x.cat.label === g; }).reduce(function (a, x) { return a + (x.manifest.pieces || []).length; }, 0);
          return '<button type="button" class="shd-lib-btn' + (g === activeCat ? ' primary' : '') + '" data-uicat="' + esc(g) + '">' + esc(g) + ' (' + n + ')</button>';
        }).join('');
        catsEl.querySelectorAll('[data-uicat]').forEach(function (b) {
          b.addEventListener('click', function () { activeCat = b.getAttribute('data-uicat'); renderCats(); renderUi(); });
        });
      }
      function renderUi() {
        var q = searchEl ? searchEl.value.trim().toLowerCase() : '';
        var shownTotal = 0;
        var html = all.map(function (x) {
          if (activeCat !== 'All' && x.cat.label !== activeCat) return '';
          var pieces = (x.manifest.pieces || []).filter(function (p) {
            if (!q) return true;
            return (p.name + ' ' + (p.bestFor || '') + ' ' + (p.palette || '') + ' ' + (p.layout || '') + ' ' + x.cat.label).toLowerCase().indexOf(q) !== -1;
          });
          shownTotal += pieces.length;
          if (!pieces.length) return '';
          var cards = pieces.map(function (p) {
            var preview = x.cat.demo || ('/sh-ui/' + x.cat.key + '/' + p.file);
            return '<article class="shd-lib-card shd-lib-swivel-card">' +
              '<div class="shd-lib-card-head"><span class="shd-lib-title">' + esc(p.name) + '</span>' +
              '<span class="shd-lib-chip">' + esc(x.cat.label) + '</span></div>' +
              '<p class="shd-lib-body">' + esc(p.bestFor || p.palette || p.layout || '') + '</p>' +
              '<div class="shd-lib-actions">' +
              '<button type="button" class="shd-lib-btn primary" data-ui-copy="' + esc(x.cat.key) + '|' + esc(p.name) + '">Copy UI</button>' +
              '<button type="button" class="shd-lib-btn" data-ui-preview="' + esc(preview) + '" data-ui-name="' + esc(p.name) + '">Preview</button>' +
              '</div></article>';
          }).join('');
          return '<h3 class="shd-lib-group">' + esc(x.cat.label) + '</h3><div class="shd-lib-swivel">' + cards + '</div>';
        }).join('');
        if (fcountEl) fcountEl.textContent = shownTotal + ' of ' + total + ' pieces';
        mount.innerHTML = html || '<p class="shd-lib-loading">No pieces match. Clear the search or pick another category.</p>';
        mount.querySelectorAll('[data-ui-copy]').forEach(function (b) {
          b.addEventListener('click', function () {
            var hit = byKey[b.getAttribute('data-ui-copy')];
            if (hit) copyText(uiSnippet(hit.cat, hit.piece), 'UI copied \u2014 paste it where you build');
          });
        });
        mount.querySelectorAll('[data-ui-preview]').forEach(function (b) {
          b.addEventListener('click', function () { shdUiPreview(b.getAttribute('data-ui-preview'), b.getAttribute('data-ui-name')); });
        });
      }
      if (searchEl) searchEl.addEventListener('input', renderUi);
      renderCats(); renderUi();
    }).catch(function () {
      mount.innerHTML = '<p class="shd-lib-loading">The sh-ui catalogue could not load. Check the connection and reopen this window.</p>';
      _uiDone = false;
    });
  };
  window.shdUiPreview = function (src, name) {
    var pane = document.getElementById('uiPreviewPane');
    var frame = document.getElementById('uiPreviewFrame');
    var title = document.getElementById('uiPreviewTitle');
    if (!pane || !frame) return;
    if (title) title.textContent = 'Preview — ' + (name || 'sh-ui piece');
    frame.src = src;
    pane.style.display = 'block';
    pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  window.shdUiPreviewClose = function () {
    var pane = document.getElementById('uiPreviewPane');
    var frame = document.getElementById('uiPreviewFrame');
    if (frame) frame.src = 'about:blank';
    if (pane) pane.style.display = 'none';
  };
})();
