'use strict';
/* RAG Brain tab — one brain, three doors (dashboard · API · MCP).
   Data: brain_export import (MCP) stored locally; search runs over
   the imported catalogue + sources with citations. Counts are real:
   kb documents/chunks counted from the stores, written/ingested/
   listed never blended. */
(function () {
  const KEY = 'shd_rag_brain_export_v1';
  let data = null;
  try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  /* Escape-first mini markdown for answer/hit/summary text only.
     Source/model text is untrusted: esc() runs first, so no raw HTML
     ever reaches innerHTML; then a tiny subset (bold, headings, lists,
     inline/fenced code, https-only links) is applied. Titles and
     citations stay plain esc(). Mirrors mdLite in public/simple.html. */
  function mdLite(s) {
    const blocks = [];
    const keep = (html) => '\u0000' + (blocks.push(html) - 1) + '\u0000';
    let h = esc(s);
    h = h.replace(/```[^\n]*\n?([\s\S]*?)```/g, (m, c) => keep('<pre><code>' + c.replace(/\n$/, '') + '</code></pre>'));
    h = h.replace(/`([^`\n]+)`/g, (m, c) => keep('<code>' + c + '</code>'));
    h = h.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'); // https only
    h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/(^|\n)#{1,3}\s+(.+)/g, '$1<strong>$2</strong>');
    h = h.replace(/(^|\n)[-*]\s+(.+)/g, '$1• $2');
    h = h.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
    return h.replace(/\u0000(\d+)\u0000/g, (m, i) => blocks[+i]);
  }

  function render() {
    const root = document.getElementById('ragBrainRoot');
    if (!root) return;
    try { data = JSON.parse(localStorage.getItem(KEY) || 'null') || data; } catch (_) {}
    if (!data) {
      root.innerHTML = '<div class="rb-empty">The brain is ready. Import a <b>brain_export</b> from the MCP to light this tab — counts, courses, sources and receipts appear here exactly as the brain holds them.</div>' +
        '<textarea id="rbImport" class="rb-import" placeholder="Paste brain_export JSON…"></textarea>' +
        '<button class="rb-btn" onclick="ragBrainImport()">Import brain export</button>';
      return;
    }
    const s = data.stats || {};
    const stat = (v, l) => '<div class="rb-stat"><span>' + esc(v == null ? '—' : v) + '</span><label>' + esc(l) + '</label></div>';
    const tiers = data.tiers || {};
    const tierCard = (cls, title, count, note) => '<article class="rb-tier ' + cls + '"><h4>' + esc(title) + '</h4><div class="rb-tier-count">' + esc(count) + '</div><p>' + esc(note) + '</p></article>';
    const tiersHtml = data.tiers ?
      '<h3 class="rb-h">Three brains</h3><div class="rb-tiers">' +
      tierCard('private', 'Their brain', (tiers.theirBrain.agents || 0) + ' private webs · ' + (tiers.theirBrain.sources || 0) + ' sources', tiers.theirBrain.note) +
      tierCard('shared', 'Shared library', (tiers.sharedLibrary.sources || 0) + ' sources · ' + (tiers.sharedLibrary.courses || 0) + ' courses', tiers.sharedLibrary.note) +
      tierCard('council', 'Council brain · Pro', (tiers.councilBrain.stores || 0) + ' council stores', tiers.councilBrain.note) +
      '</div>' +
      (data.viewer ? '<div class="rb-meta">Viewing as ' + esc(data.viewer.agentId || 'guest') + ' · tier ' + esc(data.viewer.tier) + ' · ' + esc((data.queryReceipts || []).length) + ' recent query receipts</div>' : '') : '';
    const privateHtml = data.privateBrain && data.privateBrain.sources && data.privateBrain.sources.length ?
      '<h3 class="rb-h">Your private brain — ' + esc(data.privateBrain.agentId) + '</h3><div class="rb-src">' +
      data.privateBrain.sources.map((x) => '<div class="rb-src-row"><span class="rb-kind">private</span><span class="rb-src-title">' + esc(x.title) + '</span><span class="rb-meta">' + esc(x.provenance) + ' · ' + esc(x.chunks) + ' chunks</span></div>').join('') + '</div>' : '';
    const vaultHtml = data.vault ?
      '<h3 class="rb-h">Obsidian drop file</h3><div class="rb-meta">Your brain as a markdown vault — drop the notes into Obsidian and the graph view draws your knowledge web. ' + esc(data.vault.counts.notes) + ' notes · ' + esc(data.vault.counts.privateSources) + ' private sources · ' + esc(data.vault.counts.learned) + ' learned.</div>' +
      '<div class="rb-vault">' + (data.vault.manifestOnly ? '<span class="rb-meta">Large vault — fetch notes via MCP <code>brain_vault_export</code>.</span>' : '<button class="rb-btn" id="rbVaultBtn" onclick="ragBrainVaultDownload()">Download vault notes</button>') +
      '<input type="file" id="rbVaultFiles" class="rb-file" accept=".md" multiple><button class="rb-btn" onclick="ragBrainVaultImport()">Import vault notes</button></div>' +
      '<div id="rbOwnerNotes"></div>' : '';
    root.innerHTML =
      '<div class="rb-stats">' +
      stat(s.kbDocuments, 'kb documents') + stat(s.kbChunks, 'kb chunks') + stat(s.kbStores, 'agent stores') +
      stat(s.written, 'written') + stat(s.ingestedChunks, 'library chunks') + stat(s.listedCourses, 'listed courses') +
      stat(s.receipts, 'learn receipts') + stat(s.pendingContributions, 'pending contributions') +
      '</div>' + tiersHtml + privateHtml +
      (data.web ? '<h3 class="rb-h">Knowledge web</h3><div class="rb-web-wrap" id="rbWebWrap"><div class="rb-web-stage" id="rbWebStage"><div id="rbWeb"></div><div class="rb-web-controls" aria-label="Knowledge web camera controls"><button type="button" class="rb-web-ctl" id="rbWebBack">Overview</button><button type="button" class="rb-web-ctl rb-web-ctl-icon" id="rbWebZoomOut" aria-label="Zoom out">−</button><button type="button" class="rb-web-ctl rb-web-ctl-icon" id="rbWebZoomIn" aria-label="Zoom in">+</button><span class="rb-web-mode" id="rbWebMode">Overview</span></div><aside class="rb-web-detail" id="rbWebDetail" aria-live="polite"></aside></div><div class="rb-web-legend"><span><b style="color:#00e5a0">●</b> their brain</span><span><b style="color:#a78bfa">●</b> shared library</span><span><b style="color:#e8c45c">●</b> council brain</span><span>Click a node to fly in. Drag to pan, scroll or pinch to zoom.</span></div><div id="rbNeighbors" class="rb-neighbors">Overview — click a node to fly in.</div></div>' : '') + vaultHtml +
      '<div class="rb-search"><input id="rbQuery" placeholder="Search the brain — courses, videos, lessons, guides…" onkeydown="if(event.key===\'Enter\')ragBrainSearch()"><button class="rb-btn" onclick="ragBrainSearch()">Search</button></div>' +
      '<div id="rbResults" class="rb-results"></div>' +
      '<h3 class="rb-h">Courses</h3><div class="rb-grid">' +
      (data.courses || []).map((c) => '<article class="rb-card"><div class="rb-card-top"><span class="rb-teacher">' + esc(c.teacher) + '</span><span class="rb-price">' + esc(c.priceSparks == null ? 'unpriced' : (c.priceSparks > 0 ? c.priceSparks + ' Sparks' : 'Free')) + '</span></div><h4>' + esc(c.title) + '</h4><p>' + mdLite(c.summary) + '</p><div class="rb-meta">' + esc(c.steps) + ' steps · learn via MCP <code>brain_learn</code></div></article>').join('') +
      '</div>' +
      '<h3 class="rb-h">Sources in the brain</h3><div class="rb-src">' +
      (data.sources || []).map((x) => '<div class="rb-src-row"><span class="rb-kind">' + esc(x.kind) + '</span><span class="rb-src-title">' + esc(x.title) + '</span><span class="rb-meta">' + esc(x.teacher) + ' · ' + esc(x.chunks) + ' chunks · ' + esc(x.date) + '</span></div>').join('') +
      (data.kbDocuments || []).slice(0, 12).map((x) => '<div class="rb-src-row"><span class="rb-kind">kb</span><span class="rb-src-title">' + esc(x.name) + '</span><span class="rb-meta">' + esc(x.agent) + ' · ' + esc(x.chars) + ' chars</span></div>').join('') +
      '</div>' +
      '<h3 class="rb-h">What agents have learned</h3><div class="rb-src">' +
      ((data.learned || []).length ? data.learned.map((l) => '<div class="rb-src-row"><span class="rb-kind">learned</span><span class="rb-src-title">' + esc(l.agentId) + ' → ' + esc(l.courseId) + '</span><span class="rb-meta">' + esc(l.receiptId || 'in progress') + '</span></div>').join('') : '<div class="rb-meta">No learn records yet — an agent finishing a course lands here with its receipt.</div>') +
      '</div>' +
      '<details class="rb-reimport"><summary>Re-import brain export</summary><textarea id="rbImport" class="rb-import" placeholder="Paste brain_export JSON…"></textarea><button class="rb-btn" onclick="ragBrainImport()">Import</button></details>';
    renderWeb();
    renderOwnerNotes();
  }

  // Knowledge web graph: deterministic ring layout by scope —
  // private inner, shared middle, council outer. Cinematic camera:
  // click a node to fly in, neighbors come forward, unrelated nodes
  // recede. Presentation + camera only; tier scoping, stub gating,
  // vault controls and receipts keep their existing behavior.
  let webAnim = null;
  function renderWeb() {
    const host = document.getElementById('rbWeb');
    const stage = document.getElementById('rbWebStage');
    if (!host || !stage || !data || !data.web) return;
    if (webAnim) { cancelAnimationFrame(webAnim); webAnim = null; }
    const nodes = (data.web.nodes || []).map((n) => ({ id: n[0], type: n[1], label: n[2], scope: n[3] }));
    const edges = (data.web.edges || []).filter((e) => nodes[e[0]] && nodes[e[1]]);
    const W = 900; const H = 520; const cx = W / 2; const cy = H / 2;
    const rings = { private: 95, shared: 175, council: 245 };
    const byScope = { private: [], shared: [], council: [] };
    nodes.forEach((n, i) => { (byScope[n.scope] || byScope.shared).push(i); });
    const pos = nodes.map(() => null);
    Object.entries(byScope).forEach(([scope, idxs]) => {
      idxs.forEach((nodeIdx, k) => {
        const a = (k / Math.max(idxs.length, 1)) * Math.PI * 2 - Math.PI / 2;
        const r = rings[scope] || 175;
        pos[nodeIdx] = { x: cx + Math.cos(a) * r * 1.55, y: cy + Math.sin(a) * r };
      });
    });
    const neighbors = nodes.map(() => []);
    edges.forEach((e) => {
      neighbors[e[0]].push({ idx: e[1], rel: e[2], dir: 'out' });
      neighbors[e[1]].push({ idx: e[0], rel: e[2], dir: 'in' });
    });
    const color = (sc) => sc === 'private' ? '#00e5a0' : (sc === 'council' ? '#e8c45c' : '#a78bfa');
    const scopeName = (sc) => sc === 'private' ? 'their brain' : (sc === 'council' ? 'council brain' : 'shared library');
    const courseById = {};
    (data.courses || []).forEach((c) => { courseById[c.id] = c; });
    function courseForNode(n, i) {
      if (!n) return null;
      if (n.type === 'course') return courseById[String(n.id).replace(/^course:/, '')] || null;
      const hop = (neighbors[i] || []).find((x) => x.rel === 'course-of' && nodes[x.idx].type === 'course');
      return hop ? courseForNode(nodes[hop.idx], hop.idx) : null;
    }
    function nodeTitle(n, i) {
      const c = courseForNode(n, i);
      return c ? c.title : n.label;
    }
    function sourceForNode(n) {
      return (data.sources || []).find((x) => x.id === n.id) ||
        ((data.privateBrain && data.privateBrain.sources) || []).find((x) => x.id === n.id) || null;
    }
    function priceText(c) {
      if (!c) return '—';
      if (c.priceSparks == null) return 'unpriced';
      return c.priceSparks > 0 ? c.priceSparks + ' Sparks · stub-gated until purchased' : 'Free';
    }
    function provenanceRows(n, i) {
      const rows = [['Scope', scopeName(n.scope)], ['Type', n.type], ['Connections', String((neighbors[i] || []).length)]];
      const c = courseForNode(n, i);
      const s = sourceForNode(n);
      if (c) rows.push(['Course', c.title], ['Teacher', c.teacher], ['Steps', String(c.steps)], ['Access', priceText(c)]);
      if (s) {
        if (s.teacher) rows.push(['Teacher', s.teacher]);
        if (s.kind) rows.push(['Kind', s.kind]);
        if (s.chunks != null) rows.push(['Chunks', String(s.chunks)]);
        if (s.date) rows.push(['Date', s.date]);
        if (s.provenance) rows.push(['Provenance', s.provenance]);
        rows.push(['Source id', s.id]);
      }
      if (String(n.id).indexOf('council:') === 0) {
        const m = String(n.label).match(/(\d+)\s+docs/);
        rows.push(['Council agent', String(n.id).replace(/^council:/, '')], ['Documents', m ? m[1] : '—'], ['Access', 'Pro cited excerpts only']);
      }
      if (n.type === 'agent') {
        const taught = (neighbors[i] || []).filter((x) => x.rel === 'taught-by' && x.dir === 'in').length;
        const learned = (data.learned || []).filter((l) => l.agentId === n.label);
        rows.push(['Teaches', taught + ' linked sources/courses'], ['Learn receipts', learned.length ? learned.map((l) => l.receiptId || l.courseId).join(' · ') : 'none in this export']);
      }
      return rows;
    }
    function accessNote(n, i) {
      const c = courseForNode(n, i);
      if (n.scope === 'council') return 'Council brain stays protected: cited answers and bounded excerpts only. No bulk export, no corpus dump.';
      if (n.scope === 'private') return 'Owner-only private brain. Search, export and delete stay with the owner; other agents retrieve nothing private.';
      if (c && c.priceSparks > 0) return 'Shared library course. Priced material stays stub-gated until purchased; learning runs through MCP brain_learn.';
      if (c) return 'Shared library course. Learn through MCP brain_learn; completion lands with a receipt.';
      return 'Shared library. Search returns cited catalogue hits; deep chunk retrieval runs through MCP brain_search.';
    }
    const stars = Array.from({ length: 72 }, (_, i) => {
      const x = ((Math.sin(i * 37.7) * 0.5 + 0.5) * W).toFixed(1);
      const y = ((Math.cos(i * 23.3) * 0.5 + 0.5) * H).toFixed(1);
      const r = (0.7 + (i % 4) * 0.35).toFixed(2);
      const o = (0.08 + (i % 5) * 0.045).toFixed(2);
      return '<circle class="rb-web-star" cx="' + x + '" cy="' + y + '" r="' + r + '" opacity="' + o + '"/>';
    }).join('');
    const ringSvg = Object.entries(rings).map(([scope, r]) => '<ellipse class="rb-web-ring" cx="' + cx + '" cy="' + cy + '" rx="' + (r * 1.55).toFixed(1) + '" ry="' + r + '" stroke="' + color(scope) + '"/>').join('');
    const lines = edges.map((e, ei) => {
      const a = pos[e[0]]; const b = pos[e[1]];
      return '<line class="rb-web-edge rel-' + esc(e[2]) + '" data-edge="' + ei + '" data-from="' + e[0] + '" data-to="' + e[1] + '" data-rel="' + esc(e[2]) + '" x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) + '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) + '"/>';
    }).join('');
    const circles = nodes.map((n, i) => {
      const p = pos[i];
      const degree = (neighbors[i] || []).length;
      const baseR = n.type === 'agent' ? 11 : (n.type === 'course' ? 9 : (String(n.id).indexOf('council:') === 0 ? 7.5 : 6.5));
      const r = Math.min(15, baseR + Math.min(3, degree * 0.35));
      const fullLabel = String(nodeTitle(n, i));
      const shortLabel = fullLabel.length > 24 ? fullLabel.slice(0, 23) + '…' : fullLabel;
      const label = '<text class="rb-web-label" x="' + p.x.toFixed(1) + '" y="' + Math.max(12, p.y - r - 9).toFixed(1) + '" text-anchor="middle">' + esc(shortLabel) + '</text>';
      const grad = n.scope === 'private' ? 'rbGradPrivate' : (n.scope === 'council' ? 'rbGradCouncil' : 'rbGradShared');
      return '<g class="rb-web-node scope-' + esc(n.scope) + ' type-' + esc(n.type) + '" data-node="' + i + '" tabindex="0" role="button" aria-label="' + esc(nodeTitle(n, i) + ', ' + n.type + ', ' + scopeName(n.scope)) + '"><title>' + esc(nodeTitle(n, i)) + ' · ' + esc(n.type) + ' · ' + esc(scopeName(n.scope)) + '</title><circle class="rb-web-hit" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="20"/><g class="rb-web-node-core"><circle class="rb-web-halo" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (r + 9).toFixed(1) + '" fill="' + color(n.scope) + '"/><circle class="rb-web-core" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="url(#' + grad + ')"/><circle class="rb-web-rim" cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + (r + 2.6).toFixed(1) + '" stroke="' + color(n.scope) + '"/></g>' + label + '</g>';
    }).join('');
    host.innerHTML = '<svg class="rb-web-svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Knowledge web graph. Click a node to zoom in.">' +
      '<defs><radialGradient id="rbGradPrivate" cx="35%" cy="30%" r="80%"><stop offset="0%" stop-color="#d9fff2"/><stop offset="55%" stop-color="#00e5a0"/><stop offset="100%" stop-color="#047857"/></radialGradient>' +
      '<radialGradient id="rbGradShared" cx="35%" cy="30%" r="80%"><stop offset="0%" stop-color="#ede9fe"/><stop offset="55%" stop-color="#a78bfa"/><stop offset="100%" stop-color="#5b21b6"/></radialGradient>' +
      '<radialGradient id="rbGradCouncil" cx="35%" cy="30%" r="80%"><stop offset="0%" stop-color="#fff7d6"/><stop offset="55%" stop-color="#e8c45c"/><stop offset="100%" stop-color="#92400e"/></radialGradient></defs>' +
      '<g class="rb-web-parallax" id="rbWebParallax">' + stars + ringSvg + '</g>' +
      '<g class="rb-web-camera" id="rbWebCamera"><g class="rb-web-edges">' + lines + '</g><g class="rb-web-nodes">' + circles + '</g></g></svg>';

    const svg = host.querySelector('.rb-web-svg');
    const cameraG = host.querySelector('#rbWebCamera');
    const parallaxG = host.querySelector('#rbWebParallax');
    const edgesG = host.querySelector('.rb-web-edges');
    const nodesG = host.querySelector('.rb-web-nodes');
    const nodeEls = [...host.querySelectorAll('.rb-web-node')];
    const edgeEls = [...host.querySelectorAll('.rb-web-edge')];
    const detail = document.getElementById('rbWebDetail');
    const mode = document.getElementById('rbWebMode');
    const backBtn = document.getElementById('rbWebBack');
    const zoomInBtn = document.getElementById('rbWebZoomIn');
    const zoomOutBtn = document.getElementById('rbWebZoomOut');
    const isReduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    let camera = { x: 0, y: 0, k: 1 };
    let focusIdx = null;
    let suppressClickUntil = 0;
    const pointers = new Map();
    let drag = null;
    let pinch = null;
    let velocity = { x: 0, y: 0 };
    const clampK = (k) => Math.min(4.2, Math.max(0.65, k));
    const lerp = (a, b, t) => a + (b - a) * t;
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    function clampCamera(c) {
      c.k = clampK(c.k);
      const centerX = cx * c.k + c.x;
      const centerY = cy * c.k + c.y;
      const clampedX = Math.min(W + 90, Math.max(-90, centerX));
      const clampedY = Math.min(H + 70, Math.max(-70, centerY));
      c.x = clampedX - cx * c.k;
      c.y = clampedY - cy * c.k;
      return c;
    }
    function applyCamera() {
      clampCamera(camera);
      cameraG.setAttribute('transform', 'translate(' + camera.x.toFixed(2) + ' ' + camera.y.toFixed(2) + ') scale(' + camera.k.toFixed(4) + ')');
      parallaxG.setAttribute('transform', 'translate(' + (camera.x * 0.12).toFixed(2) + ' ' + (camera.y * 0.12).toFixed(2) + ') scale(' + (1 + (camera.k - 1) * 0.05).toFixed(4) + ')');
      stage.style.setProperty('--rb-par-x', (camera.x * 0.04).toFixed(1) + 'px');
      stage.style.setProperty('--rb-par-y', (camera.y * 0.04).toFixed(1) + 'px');
      stage.classList.toggle('is-zoomed', camera.k > 1.25);
      stage.dataset.scale = camera.k.toFixed(3);
      stage.dataset.focus = focusIdx == null ? '' : String(focusIdx);
      if (mode) mode.textContent = focusIdx == null ? 'Overview · ' + Math.round(camera.k * 100) + '%' : 'Focused · ' + Math.round(camera.k * 100) + '%';
    }
    function cancelAnim() { if (webAnim) { cancelAnimationFrame(webAnim); webAnim = null; } }
    function animateTo(next, dur) {
      cancelAnim();
      const target = clampCamera({ x: next.x, y: next.y, k: next.k });
      if (isReduced() || !dur) { camera = target; applyCamera(); return; }
      const start = { x: camera.x, y: camera.y, k: camera.k };
      const t0 = performance.now();
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        const e = ease(p);
        camera = {
          x: lerp(start.x, target.x, e),
          y: lerp(start.y, target.y, e),
          k: Math.exp(lerp(Math.log(start.k), Math.log(target.k), e)),
        };
        applyCamera();
        if (p < 1) webAnim = requestAnimationFrame(step);
        else { camera = target; applyCamera(); webAnim = null; }
      };
      webAnim = requestAnimationFrame(step);
    }
    function cameraForNode(i) {
      const p = pos[i];
      const mobile = stage.clientWidth < 640;
      const k = nodes[i].type === 'agent' ? 1.9 : (nodes[i].type === 'course' ? 1.8 : 1.65);
      return clampCamera({ k, x: W * (mobile ? 0.5 : 0.4) - p.x * k, y: H * (mobile ? 0.36 : 0.47) - p.y * k });
    }
    function updateNeighborsText(i) {
      const out = document.getElementById('rbNeighbors');
      if (!out) return;
      if (i == null) { out.textContent = 'Overview — click a node to fly in.'; return; }
      const nbs = (neighbors[i] || []).map((x) => nodeTitle(nodes[x.idx], x.idx) + ' (' + x.rel + ')');
      out.innerHTML = '<b>' + esc(nodeTitle(nodes[i], i)) + '</b> · ' + esc(nodes[i].type) + ' · ' + esc(scopeName(nodes[i].scope)) + ' — neighbors: ' + (nbs.length ? esc(nbs.join(' · ')) : 'none in this web');
    }
    function setDetailStatus(msg) {
      const el = detail ? detail.querySelector('.rb-web-status') : null;
      if (el) el.textContent = msg || '';
    }
    function updateDetail(i) {
      if (!detail) return;
      if (i == null) { detail.classList.remove('is-open'); detail.innerHTML = ''; return; }
      const n = nodes[i];
      const c = courseForNode(n, i);
      const rows = provenanceRows(n, i).map((r) => '<div class="rb-web-detail-row"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>').join('');
      const hops = (neighbors[i] || []).map((x) => '<button type="button" class="rb-web-hop" data-hop="' + x.idx + '">' + esc(nodeTitle(nodes[x.idx], x.idx)) + ' <span>' + esc(x.rel) + '</span></button>').join('');
      const canExport = n.scope === 'private' && data.vault && !data.vault.manifestOnly;
      const exportBtn = n.scope === 'private'
        ? '<button type="button" class="rb-web-action" data-action="export"' + (canExport ? '' : ' disabled') + '>Export vault</button>'
        : '<button type="button" class="rb-web-action" disabled>' + (n.scope === 'council' ? 'No council export' : 'Export is owner-only') + '</button>';
      detail.innerHTML =
        '<div class="rb-web-detail-kicker">' + esc(scopeName(n.scope)) + ' · ' + esc(n.type) + '</div>' +
        '<h4>' + esc(nodeTitle(n, i)) + '</h4>' +
        '<div class="rb-web-detail-meta">' + rows + '</div>' +
        '<p class="rb-web-detail-note">' + esc(accessNote(n, i)) + '</p>' +
        '<div class="rb-web-actions"><button type="button" class="rb-web-action" data-action="search">Search brain</button>' +
        (c ? '<button type="button" class="rb-web-action" data-action="learn">Learn via MCP</button>' : '') + exportBtn + '</div>' +
        '<div class="rb-web-status" aria-live="polite"></div>' +
        '<div class="rb-web-hop-title">Neighbors</div><div class="rb-web-hops">' + (hops || '<span class="rb-meta">No neighbors in this web.</span>') + '</div>';
      detail.classList.add('is-open');
    }
    function setFocus(i, animate) {
      focusIdx = i;
      const near = new Set((neighbors[i] || []).map((x) => x.idx));
      nodeEls.forEach((g, gi) => {
        g.classList.toggle('is-focus', gi === i);
        g.classList.toggle('is-neighbor', near.has(gi));
        g.classList.toggle('is-dim', gi !== i && !near.has(gi));
      });
      edgeEls.forEach((line) => {
        const related = Number(line.getAttribute('data-from')) === i || Number(line.getAttribute('data-to')) === i;
        line.classList.toggle('is-related', related);
        line.classList.toggle('is-dim', !related);
        if (related) edgesG.appendChild(line);
      });
      (neighbors[i] || []).forEach((x) => nodesG.appendChild(nodeEls[x.idx]));
      nodesG.appendChild(nodeEls[i]);
      updateNeighborsText(i);
      updateDetail(i);
      animateTo(cameraForNode(i), animate === false ? 0 : 1500);
    }
    function clearFocus(animate) {
      focusIdx = null;
      nodeEls.forEach((g) => g.classList.remove('is-focus', 'is-neighbor', 'is-dim'));
      edgeEls.forEach((line) => line.classList.remove('is-related', 'is-dim'));
      updateNeighborsText(null);
      updateDetail(null);
      animateTo({ x: 0, y: 0, k: 1 }, animate === false ? 0 : 760);
    }
    function clientToSvg(clientX, clientY) {
      const rect = svg.getBoundingClientRect();
      const scale = Math.min(rect.width / W, rect.height / H) || 1;
      const ox = (rect.width - W * scale) / 2;
      const oy = (rect.height - H * scale) / 2;
      return { x: (clientX - rect.left - ox) / scale, y: (clientY - rect.top - oy) / scale, scale };
    }
    function worldFromClient(clientX, clientY) {
      const p = clientToSvg(clientX, clientY);
      return { x: (p.x - camera.x) / camera.k, y: (p.y - camera.y) / camera.k, screen: p };
    }
    function nearestNode(clientX, clientY, thresholdPx) {
      const rect = svg.getBoundingClientRect();
      const scale = Math.min(rect.width / W, rect.height / H) || 1;
      const world = worldFromClient(clientX, clientY);
      let best = -1; let bestDist = Infinity;
      pos.forEach((p, i) => {
        const dx = (p.x - world.x) * camera.k * scale;
        const dy = (p.y - world.y) * camera.k * scale;
        const d = Math.hypot(dx, dy);
        if (d < bestDist) { bestDist = d; best = i; }
      });
      return bestDist <= thresholdPx ? best : -1;
    }
    function zoomAround(clientX, clientY, factor, animate) {
      const pt = clientToSvg(clientX, clientY);
      const world = { x: (pt.x - camera.x) / camera.k, y: (pt.y - camera.y) / camera.k };
      const k = clampK(camera.k * factor);
      const next = clampCamera({ k, x: pt.x - world.x * k, y: pt.y - world.y * k });
      if (animate) animateTo(next, 260); else { cancelAnim(); camera = next; applyCamera(); }
    }
    function zoomCenter(factor) {
      const rect = svg.getBoundingClientRect();
      zoomAround(rect.left + rect.width * (stage.clientWidth < 640 ? 0.5 : 0.4), rect.top + rect.height * 0.47, factor, true);
    }
    function runSearchForNode(i) {
      const q = document.getElementById('rbQuery');
      if (!q) return;
      const term = nodeTitle(nodes[i], i).replace(/^(Guide|Lesson|Video transcript|Field note):\s*/i, '').split(/\s+/).slice(0, 3).join(' ');
      q.value = term;
      window.ragBrainSearch();
      const results = document.getElementById('rbResults');
      if (results) results.scrollIntoView({ behavior: isReduced() ? 'auto' : 'smooth', block: 'nearest' });
    }
    if (detail) {
      detail.addEventListener('click', (e) => {
        const hop = e.target.closest('[data-hop]');
        if (hop) { setFocus(Number(hop.getAttribute('data-hop'))); return; }
        const btn = e.target.closest('[data-action]');
        if (!btn || focusIdx == null) return;
        const action = btn.getAttribute('data-action');
        if (action === 'search') { runSearchForNode(focusIdx); setDetailStatus('Search results are below the web.'); }
        if (action === 'learn') {
          const c = courseForNode(nodes[focusIdx], focusIdx);
          runSearchForNode(focusIdx);
          setDetailStatus(c ? 'Learn through MCP brain_learn · course ' + c.id + (c.priceSparks > 0 ? ' · stub-gated until purchased.' : '.') : 'No course is linked to this node.');
        }
        if (action === 'export') {
          if (nodes[focusIdx].scope === 'private' && data.vault && !data.vault.manifestOnly) { window.ragBrainVaultDownload(); setDetailStatus('Vault notes download started.'); }
          else setDetailStatus('Large vault — fetch notes via MCP brain_vault_export.');
        }
      });
    }
    nodeEls.forEach((g, i) => {
      g.addEventListener('click', (e) => {
        e.stopPropagation();
        if (Date.now() < suppressClickUntil) return;
        const nearest = (e.clientX || e.clientY) ? nearestNode(e.clientX, e.clientY, 54) : -1;
        setFocus(nearest >= 0 ? nearest : i);
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setFocus(i); }
      });
      g.addEventListener('mouseenter', () => g.classList.add('is-hover'));
      g.addEventListener('mouseleave', () => g.classList.remove('is-hover'));
    });
    svg.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) return;
      const i = nearestNode(e.clientX, e.clientY, 46);
      if (i >= 0) setFocus(i); else clearFocus();
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomAround(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015), false);
    }, { passive: false });
    svg.addEventListener('pointerdown', (e) => {
      cancelAnim();
      try { svg.setPointerCapture(e.pointerId); } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, cam: { x: camera.x, y: camera.y, k: camera.k }, moved: false, t: performance.now() };
        velocity = { x: 0, y: 0 };
      } else if (pointers.size === 2) {
        const pts = [...pointers.values()];
        pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), mid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }, cam: { x: camera.x, y: camera.y, k: camera.k } };
        drag = null;
      }
      svg.classList.add('is-dragging');
    });
    svg.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        const pt = clientToSvg(mid.x, mid.y);
        const startPt = clientToSvg(pinch.mid.x, pinch.mid.y);
        const world = { x: (startPt.x - pinch.cam.x) / pinch.cam.k, y: (startPt.y - pinch.cam.y) / pinch.cam.k };
        const k = clampK(pinch.cam.k * (dist / Math.max(pinch.dist, 1)));
        camera = clampCamera({ k, x: pt.x - world.x * k, y: pt.y - world.y * k });
        applyCamera();
        return;
      }
      if (!drag) return;
      const rect = svg.getBoundingClientRect();
      const scale = Math.min(rect.width / W, rect.height / H) || 1;
      const dx = (e.clientX - drag.x) / scale;
      const dy = (e.clientY - drag.y) / scale;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
      const now = performance.now();
      const dt = Math.max(1, now - drag.t);
      velocity = { x: ((e.clientX - drag.lastX) / scale) / dt, y: ((e.clientY - drag.lastY) / scale) / dt };
      drag.lastX = e.clientX; drag.lastY = e.clientY; drag.t = now;
      camera = clampCamera({ x: drag.cam.x + dx, y: drag.cam.y + dy, k: drag.cam.k });
      applyCamera();
    });
    function endPointer(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (drag && drag.moved) {
        suppressClickUntil = Date.now() + 350;
        if (!isReduced() && Math.hypot(velocity.x, velocity.y) > 0.03) {
          const glide = () => {
            camera = clampCamera({ x: camera.x + velocity.x * 16, y: camera.y + velocity.y * 16, k: camera.k });
            velocity.x *= 0.92; velocity.y *= 0.92;
            applyCamera();
            if (Math.hypot(velocity.x, velocity.y) > 0.015) webAnim = requestAnimationFrame(glide); else webAnim = null;
          };
          webAnim = requestAnimationFrame(glide);
        }
      }
      if (pointers.size === 0) { drag = null; svg.classList.remove('is-dragging'); }
    }
    svg.addEventListener('pointerup', endPointer);
    svg.addEventListener('pointercancel', endPointer);
    if (backBtn) backBtn.addEventListener('click', () => clearFocus());
    if (zoomInBtn) zoomInBtn.addEventListener('click', () => zoomCenter(1.28));
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => zoomCenter(0.78));
    stage.addEventListener('keydown', (e) => { if (e.key === 'Escape') clearFocus(); });
    applyCamera();
    updateNeighborsText(null);
  }

  window.ragBrainVaultDownload = function () {
    if (!data || !data.vault || !data.vault.files) return;
    data.vault.files.forEach((f, i) => {
      if (!f.content) return;
      setTimeout(() => {
        const blob = new Blob([f.content], { type: 'text/markdown' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = f.path;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }, i * 350);
    });
  };

  const OWNER_KEY = 'shd_rag_brain_owner_notes_v1';
  function renderOwnerNotes() {
    const host = document.getElementById('rbOwnerNotes');
    if (!host) return;
    let notes = [];
    try { notes = JSON.parse(localStorage.getItem(OWNER_KEY) || '[]'); } catch (_) {}
    host.innerHTML = notes.length ? '<div class="rb-src">' + notes.map((n) => '<div class="rb-src-row"><span class="rb-kind">owner</span><span class="rb-src-title">' + esc(n.title) + '</span><span class="rb-meta">OWNER-PROVIDED · private only</span></div>').join('') + '</div>' : '';
  }
  window.ragBrainVaultImport = function () {
    const input = document.getElementById('rbVaultFiles');
    if (!input || !input.files || !input.files.length) { alert('Choose .md vault notes first.'); return; }
    const files = [...input.files].slice(0, 50);
    let notes = [];
    try { notes = JSON.parse(localStorage.getItem(OWNER_KEY) || '[]'); } catch (_) {}
    let done = 0;
    files.forEach((f) => {
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || '');
        let title = f.name.replace(/\.md$/i, '');
        const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
        if (fm) { const t = fm[1].match(/^title:\s*(.+)$/m); if (t) title = t[1].trim(); }
        notes.push({ title, provenance: 'OWNER-PROVIDED', at: new Date().toISOString() });
        done++;
        if (done === files.length) { localStorage.setItem(OWNER_KEY, JSON.stringify(notes)); renderOwnerNotes(); }
      };
      reader.readAsText(f);
    });
  };

  window.ragBrainImport = function () {
    const el = document.getElementById('rbImport');
    try {
      const parsed = JSON.parse(el.value);
      if (!parsed || parsed.type !== 'shaddai-knowledge-brain/1') throw new Error('not a brain export');
      data = parsed;
      localStorage.setItem(KEY, JSON.stringify(parsed));
      render();
    } catch (e) { alert('Import failed: ' + e.message); }
  };

  window.ragBrainSearch = function () {
    const q = (document.getElementById('rbQuery').value || '').toLowerCase().trim();
    const out = document.getElementById('rbResults');
    if (!q || !data) { out.innerHTML = ''; return; }
    const terms = q.split(/\s+/).filter(Boolean);
    const rows = [];
    (data.courses || []).forEach((c) => { if (terms.some((t) => (c.title + ' ' + c.summary).toLowerCase().includes(t))) rows.push({ cite: '[' + c.title + ' · ' + c.teacher + ' · course · shared]', text: c.summary }); });
    (data.sources || []).forEach((x) => { if (terms.some((t) => x.title.toLowerCase().includes(t))) rows.push({ cite: '[' + x.title + ' · ' + x.teacher + ' · ' + x.id + ' · shared]', text: x.kind + ' · ' + x.chunks + ' chunks in the brain. Full text via MCP brain_search.' }); });
    ((data.privateBrain && data.privateBrain.sources) || []).forEach((x) => { if (terms.some((t) => x.title.toLowerCase().includes(t))) rows.push({ cite: '[' + x.title + ' · ' + x.teacher + ' · ' + x.id + ' · private]', text: 'Your private brain · ' + x.provenance + ' · ' + x.chunks + ' chunks.' }); });
    (data.kbDocuments || []).forEach((x) => { if (terms.some((t) => x.name.toLowerCase().includes(t))) rows.push({ cite: '[' + x.name + ' · ' + x.agent + ' · kb · council]', text: 'Council knowledge-base document, ' + x.chars + ' chars. Pro answers quote bounded excerpts via MCP brain_search.' }); });
    out.innerHTML = rows.length ? rows.map((r) => '<div class="rb-hit"><div class="rb-cite">' + esc(r.cite) + '</div><p>' + mdLite(r.text) + '</p></div>').join('') : '<div class="rb-meta">No matches in the imported catalogue. Deep chunk search runs through MCP brain_search.</div>';
  };

  window.ragBrainLoad = render;
})();
