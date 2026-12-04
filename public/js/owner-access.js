/* Owner test access for the 3D world (opens every gate / owns every operative — cosmetic, client-only perks).
 * The PIN is never in the page: the key button sends it to /api/page-gate/unlock, the server sets an HttpOnly
 * cookie, and /api/page-gate/status confirms it. No PAGE_GATE_PIN on the server -> the key button stays hidden.
 * Nothing here grants Sparks, items or money; those stay server-side. */
(function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if (local && /[?&]unlockall\b/.test(location.search)) window.__shdOwnerAccess = true;
  try { if (sessionStorage.getItem('shd_owner') === '1') window.__shdOwnerAccess = true; } catch (e) { /* storage blocked */ }
  function btn() { return document.getElementById('accessKey'); }
  fetch('/api/page-gate/status', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (st) {
    var b = btn();
    if (!st || !st.required) { try { sessionStorage.removeItem('shd_owner'); } catch (e) { /* ignore */ } return; }
    if (st.unlocked) {
      window.__shdOwnerAccess = true;
      try { sessionStorage.setItem('shd_owner', '1'); } catch (e) { /* ignore */ }
      if (b) { b.style.display = 'block'; b.title = 'Owner access on'; b.style.opacity = '.9'; }
      return;
    }
    try { sessionStorage.removeItem('shd_owner'); } catch (e) { /* ignore */ }
    window.__shdOwnerAccess = local && /[?&]unlockall\b/.test(location.search);
    if (!b) return;
    b.style.display = 'block';
    b.onclick = function () {
      var c = prompt('Access code'); if (c === null) return;
      fetch('/api/page-gate/unlock', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: c }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); })
        .then(function (x) {
          if (x.j && x.j.ok) { try { sessionStorage.setItem('shd_owner', '1'); } catch (e) { /* ignore */ } location.reload(); }
          else alert(x.s === 429 ? 'Too many tries. Wait a minute.' : 'Wrong code');
        })
        .catch(function () { alert('Network error. Try again.'); });
    };
  }).catch(function () { /* offline: no owner perks */ });
})();
