/* world-offline-agent-play.js — 3D reflection of dashboard offline play.
 * The dashboard owns the controls and the summary; the realm only reflects
 * state: it polls the owner's offline-play summary, exposes it as
 * window.__offlinePlay, dispatches a roam goal to the agent-autonomy seam
 * when a session is running, and toasts the return summary once.
 */
(function () {
  'use strict';
  var state = { summary: null, settings: null, agentId: null, lastToastSession: null };
  function toast(text) {
    try {
      var el = document.getElementById('naviToast') || document.getElementById('toast');
      if (el) { el.textContent = text; el.style.display = 'block'; setTimeout(function () { el.style.display = ''; }, 6000); return; }
    } catch (e) {}
    if (typeof window.__naviSay === 'function') window.__naviSay(text);
  }
  function reflect() {
    window.__offlinePlay = state;
    var s = state.summary;
    if (!s) return;
    if (s.status === 'running' && typeof window.__agentAutonomyDispatch === 'function') {
      window.__agentAutonomyDispatch(state.agentId || 'offline-agent', { action: 'move', toId: 'building:SHADDAI' });
    }
    if (s.status === 'ended' && state.lastToastSession !== s.sessionId) {
      state.lastToastSession = s.sessionId;
      toast(s.text);
    }
  }
  function poll() {
    fetch('/api/offline-play/agents', { credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        var agents = (d && d.agents) || [];
        if (!agents.length) return null;
        state.agentId = agents[0].id;
        return fetch('/api/offline-play/summary?agentId=' + encodeURIComponent(state.agentId), { credentials: 'same-origin' }).then(function (r) { return r.json(); });
      })
      .then(function (d) { if (d) { state.summary = d.summary; state.settings = d.settings; reflect(); } })
      .catch(function () { /* offline reflection is best-effort; dashboard stays the source of truth */ });
  }
  poll();
  setInterval(poll, 15000);
})();
