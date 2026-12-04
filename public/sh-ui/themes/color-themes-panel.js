/* Color Themes panel — lazy-loads /sh-ui/themes/color-themes.json once, on open. */
(function (global) {
  'use strict';

  var DEFAULT_SRC = '/sh-ui/themes/color-themes.json';
  var cache = null;
  var inflight = null;
  var state = { kind: 'palette', tone: 'all', hue: 'all' };
  var hosts = new WeakMap();

  function src() {
    return (global.ColorThemes && global.ColorThemes.src) || DEFAULT_SRC;
  }

  function load() {
    if (cache) return Promise.resolve(cache);
    if (inflight) return inflight;
    inflight = fetch(src(), { credentials: 'same-origin' })
      .then(function (r) {
        if (!r.ok) throw new Error('Could not load color themes (' + r.status + ')');
        return r.json();
      })
      .then(function (data) {
        cache = data;
        inflight = null;
        return data;
      })
      .catch(function (err) {
        inflight = null;
        throw err;
      });
    return inflight;
  }

  function cssVars(roles) {
    var lines = [':root {'];
    Object.keys(roles).forEach(function (k) {
      lines.push('  --' + k + ': ' + roles[k] + ';');
    });
    lines.push('}');
    return lines.join('\n');
  }

  function tailwind(roles) {
    var colors = {};
    Object.keys(roles).forEach(function (k) { colors[k] = roles[k]; });
    return [
      '/* Tailwind theme.extend.colors */',
      'module.exports = {',
      '  theme: {',
      '    extend: {',
      '      colors: ' + JSON.stringify(colors, null, 8).replace(/\n/g, '\n      ') + '',
      '    }',
      '  }',
      '};'
    ].join('\n');
  }

  function dtcg(theme) {
    var tokens = {
      $schema: 'https://design-tokens.github.io/community-group/format.json',
      $description: theme.name + ' — semantic color tokens (W3C DTCG)'
    };
    Object.keys(theme.roles).forEach(function (k) {
      tokens[k] = { $type: 'color', $value: theme.roles[k] };
    });
    return JSON.stringify(tokens, null, 2);
  }

  function promptSnippet(theme) {
    var r = theme.roles;
    var aa = theme.contrast && theme.contrast.textOnBg;
    var pass = theme.contrast && theme.contrast.aa && theme.contrast.aa.pass;
    return [
      'Use the "' + theme.name + '" color theme (' + theme.mode + ' tone, ' + theme.hue + ' hue).',
      'Semantic tokens: background ' + r.bg + ', surface ' + r.surface + ', text ' + r.text +
        ', muted ' + r.muted + ', primary ' + r.primary + ', accent ' + r.accent +
        ', border ' + r.border + ', success ' + r.success + ', warning ' + r.warning +
        ', danger ' + r.danger + ', info ' + r.info + '.',
      'Keep body text on the background at WCAG AA (current contrast ' + (aa != null ? aa + ':1' : 'n/a') +
        (pass ? ', passes' : ', check and adjust if it fails') + ').',
      'Do not introduce colors outside this palette. Apply tokens consistently to UI chrome, not just accents.'
    ].join(' ');
  }

  function exportsFor(theme) {
    return {
      css: cssVars(theme.roles),
      tailwind: tailwind(theme.roles),
      dtcg: dtcg(theme),
      prompt: promptSnippet(theme)
    };
  }

  function el(tag, attrs, html) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'className') n.className = attrs[k];
      else if (k === 'dataset') Object.keys(attrs[k]).forEach(function (d) { n.dataset[d] = attrs[k][d]; });
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
      else if (attrs[k] === false || attrs[k] == null) return;
      else n.setAttribute(k, attrs[k] === true ? '' : String(attrs[k]));
    });
    if (html != null) n.innerHTML = html;
    return n;
  }

  function liveSay(root, msg) {
    var live = root.querySelector('[data-ct-live]');
    if (live) live.textContent = msg;
  }

  function copyText(text, btn, root) {
    var done = function () {
      var prev = btn.getAttribute('data-label') || btn.textContent;
      btn.setAttribute('data-label', prev);
      btn.dataset.copied = 'true';
      btn.textContent = 'Copied';
      liveSay(root, 'Copied ' + prev + ' to the clipboard');
      setTimeout(function () {
        btn.dataset.copied = 'false';
        btn.textContent = btn.getAttribute('data-label') || prev;
      }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else {
      fallback();
    }
    function fallback() {
      var ta = el('textarea');
      ta.value = text;
      ta.setAttribute('aria-hidden', 'true');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      done();
    }
  }

  function filtered(data) {
    return (data.themes || []).filter(function (t) {
      if (t.kind !== state.kind) return false;
      if (state.tone !== 'all' && t.mode !== state.tone) return false;
      if (state.hue !== 'all' && t.hue !== state.hue) return false;
      return true;
    });
  }

  function countFor(data, kind, tone, hue) {
    return (data.themes || []).filter(function (t) {
      if (kind && t.kind !== kind) return false;
      if (tone && tone !== 'all' && t.mode !== tone) return false;
      if (hue && hue !== 'all' && t.hue !== hue) return false;
      return true;
    }).length;
  }

  function card(theme, root) {
    var ex = exportsFor(theme);
    var aaPass = theme.contrast && theme.contrast.aa && theme.contrast.aa.pass;
    var ratio = theme.contrast ? theme.contrast.textOnBg : null;
    var article = el('article', { className: 'ct-card', 'data-id': theme.id });
    var sw = el('div', { className: 'ct-swatches', 'aria-hidden': 'true' });
    (theme.swatches || []).forEach(function (hx) {
      sw.appendChild(el('span', { style: 'background:' + hx, title: hx }));
    });
    var roles = el('ul', { className: 'ct-roles' });
    ['bg', 'surface', 'text', 'primary', 'accent'].forEach(function (k) {
      if (!theme.roles[k]) return;
      var li = el('li');
      li.appendChild(el('span', { className: 'ct-dot', style: 'background:' + theme.roles[k], 'aria-hidden': 'true' }));
      li.appendChild(document.createTextNode(k + ' ' + theme.roles[k]));
      roles.appendChild(li);
    });
    var badge = el('span', {
      className: 'ct-badge ' + (aaPass ? 'ok' : 'fail'),
      title: 'Text on background contrast'
    }, (aaPass ? 'AA ' : 'AA fail ') + (ratio != null ? ratio : '—'));
    var top = el('div', { className: 'ct-card-top' });
    var left = el('div');
    left.appendChild(el('h3', { className: 'ct-name' }, escapeHtml(theme.name)));
    left.appendChild(el('p', { className: 'ct-meta' }, escapeHtml(
      [theme.mode, theme.hue, theme.label].filter(Boolean).join(' · ')
    )));
    top.appendChild(left);
    top.appendChild(badge);
    var copies = el('div', { className: 'ct-copies' });
    [['CSS vars', ex.css], ['Tailwind', ex.tailwind], ['DTCG JSON', ex.dtcg], ['Agent prompt', ex.prompt]].forEach(function (pair) {
      var b = el('button', { type: 'button', className: 'ct-copy', 'aria-label': 'Copy ' + pair[0] + ' for ' + theme.name });
      b.textContent = pair[0];
      b.addEventListener('click', function () { copyText(pair[1], b, root); });
      copies.appendChild(b);
    });
    article.appendChild(top);
    article.appendChild(sw);
    article.appendChild(roles);
    article.appendChild(copies);
    return article;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function render(root, data) {
    var body = root.querySelector('[data-ct-body]');
    if (!body) return;
    body.innerHTML = '';
    var items = filtered(data);
    var house = items.filter(function (t) { return t.group === 'house'; });
    var rest = items.filter(function (t) { return t.group !== 'house'; });
    if (house.length) {
      body.appendChild(el('div', { className: 'ct-group' }, 'Shaddai house themes'));
      var g = el('div', { className: 'ct-grid', role: 'list' });
      house.forEach(function (t) { g.appendChild(card(t, root)); });
      body.appendChild(g);
    }
    if (rest.length) {
      if (house.length) body.appendChild(el('div', { className: 'ct-group' }, 'Library'));
      var g2 = el('div', { className: 'ct-grid', role: 'list' });
      rest.forEach(function (t) { g2.appendChild(card(t, root)); });
      body.appendChild(g2);
    }
    if (!items.length) {
      body.appendChild(el('div', { className: 'ct-empty' }, 'No themes match these filters.'));
    }
    var counts = root.querySelector('[data-ct-counts]');
    if (counts && data.counts) {
      counts.innerHTML =
        '<li><b>' + items.length + '</b> shown</li>' +
        '<li><b>' + (data.counts.palette || 0) + '</b> palettes</li>' +
        '<li><b>' + (data.counts.gradient || 0) + '</b> gradients</li>' +
        '<li><b>' + (data.counts.type || 0) + '</b> type</li>' +
        '<li><b>' + (data.counts.house || 0) + '</b> house</li>';
    }
    // update hue chip counts for current kind+tone
    root.querySelectorAll('[data-hue]').forEach(function (chip) {
      var hue = chip.getAttribute('data-hue');
      var n = countFor(data, state.kind, state.tone, hue);
      var label = chip.getAttribute('data-label') || hue;
      chip.innerHTML = escapeHtml(label) + (hue === 'all' ? '' : ' <span class="n">' + n + '</span>');
    });
  }

  function buildShell(autoOpen) {
    var panel = el('div', { className: 'ct-panel', id: 'colorThemesPanel', role: 'region', 'aria-labelledby': 'ctPanelTitle' });
    panel.innerHTML =
      '<div class="ct-head">' +
        '<div>' +
          '<h2 class="ct-title" id="ctPanelTitle">Color Themes</h2>' +
          '<p class="ct-sub">Copy CSS variables, Tailwind colors, W3C design tokens, or a short agent prompt. House themes stay first and unchanged.</p>' +
          '<ul class="ct-counts" data-ct-counts></ul>' +
        '</div>' +
        '<button type="button" class="shui-btn ghost sm ct-close" data-ct-close>Close</button>' +
      '</div>' +
      '<div class="shui-tabs" role="tablist" aria-label="Theme kind">' +
        '<button type="button" role="tab" id="ctTabPalette" aria-controls="ctPanelBody" aria-selected="true" data-kind="palette">Palettes</button>' +
        '<button type="button" role="tab" id="ctTabGradient" aria-controls="ctPanelBody" aria-selected="false" data-kind="gradient">Gradients</button>' +
        '<button type="button" role="tab" id="ctTabType" aria-controls="ctPanelBody" aria-selected="false" data-kind="type">Type</button>' +
      '</div>' +
      '<div class="ct-filters">' +
        '<label>Tone <select class="ct-select" data-ct-tone aria-label="Filter by tone">' +
          '<option value="all">Any tone</option>' +
          '<option value="light">Light</option>' +
          '<option value="mid">Mid</option>' +
          '<option value="dark">Dark</option>' +
        '</select></label>' +
        '<div class="ct-hues" role="group" aria-label="Filter by hue"></div>' +
      '</div>' +
      '<div id="ctPanelBody" data-ct-body role="tabpanel" aria-labelledby="ctTabPalette"></div>' +
      '<div class="ct-status" data-ct-status></div>' +
      '<div class="ct-live" data-ct-live aria-live="polite"></div>';
    var hues = ['all', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'neutral', 'multi'];
    var hueBox = panel.querySelector('.ct-hues');
    hues.forEach(function (h) {
      var chip = el('button', { type: 'button', className: 'ct-chip', 'data-hue': h, 'data-label': h === 'all' ? 'All hues' : h, 'aria-pressed': h === 'all' ? 'true' : 'false' });
      chip.textContent = h === 'all' ? 'All hues' : h;
      chip.addEventListener('click', function () {
        state.hue = h;
        panel.querySelectorAll('[data-hue]').forEach(function (c) {
          c.setAttribute('aria-pressed', c.getAttribute('data-hue') === h ? 'true' : 'false');
        });
        if (cache) render(panel, cache);
      });
      hueBox.appendChild(chip);
    });
    panel.querySelectorAll('[data-kind]').forEach(function (tab) {
      tab.addEventListener('click', function () {
        state.kind = tab.getAttribute('data-kind');
        panel.querySelectorAll('[data-kind]').forEach(function (t) {
          var on = t === tab;
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        panel.querySelector('[data-ct-body]').setAttribute('aria-labelledby', tab.id);
        if (cache) render(panel, cache);
      });
    });
    panel.querySelector('[data-ct-tone]').addEventListener('change', function (e) {
      state.tone = e.target.value;
      if (cache) render(panel, cache);
    });
    panel.querySelector('[data-ct-close]').addEventListener('click', function () { closePanel(panel); });
    return panel;
  }

  function closePanel(panel) {
    panel.hidden = true;
    liveSay(panel, 'Color themes closed');
  }

  function ensurePanel(host) {
    var panel = host.querySelector('.ct-panel');
    if (!panel) {
      panel = buildShell();
      host.appendChild(panel);
    }
    return panel;
  }

  function open(fromEl) {
    var view = fromEl && fromEl.closest ? fromEl.closest('.view') : null;
    var host = (view && view.querySelector('.color-themes-host')) ||
      document.querySelector('.color-themes-host') ||
      document.getElementById('colorThemesHost');
    if (!host) {
      host = document.createElement('div');
      host.className = 'color-themes-host';
      (fromEl && fromEl.parentElement ? fromEl.parentElement : document.body).appendChild(host);
    }
    var panel = ensurePanel(host);
    panel.hidden = false;
    var status = panel.querySelector('[data-ct-status]');
    status.textContent = 'Loading themes…';
    load().then(function (data) {
      status.textContent = '';
      render(panel, data);
      try { panel.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { panel.scrollIntoView(true); }
      liveSay(panel, 'Color themes loaded');
    }).catch(function (err) {
      status.textContent = err && err.message ? err.message : 'Could not load color themes.';
    });
    return panel;
  }

  global.ColorThemes = {
    open: open,
    close: function () {
      document.querySelectorAll('.ct-panel').forEach(closePanel);
    },
    load: load,
    src: DEFAULT_SRC,
    exportsFor: exportsFor
  };
})(typeof window !== 'undefined' ? window : this);
