/* Unlock form for the server-side page gate. The PIN is checked by the server; nothing secret lives here. */
(function () {
  var f = document.getElementById('f'); if (!f) return;
  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var p = document.getElementById('p'), e = document.getElementById('e');
    e.textContent = '';
    fetch('/api/page-gate/unlock', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: p.value }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; }); })
      .then(function (x) {
        if (x.j && x.j.ok) { location.reload(); return; }
        e.textContent = x.s === 429 ? 'Too many tries. Wait a minute.' : 'Wrong PIN';
        p.value = ''; p.focus();
      })
      .catch(function () { e.textContent = 'Network error. Try again.'; });
  });
})();
