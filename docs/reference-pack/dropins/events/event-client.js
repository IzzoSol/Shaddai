// DROP-IN PROPOSAL (reference only). Promote to public/world/event-client.js in Sprint 6.
// Socket.IO consumer + handler registry: snapshot → subscribe zones → per-agent action
// queue (human-like, no popping) → reconnect replay via GET /api/events?since_id.
// import { io } from 'socket.io-client';

export function createEventClient({ socketUrl, zone, onWorld }) {
  const queues = new Map(); // agent_id -> [actions]
  let lastEventId = 0;
  let socket = null;

  function enqueue(agentId, action) {
    if (!queues.has(agentId)) queues.set(agentId, []);
    queues.get(agentId).push(action);
    pump(agentId);
  }

  async function pump(agentId) {
    const q = queues.get(agentId);
    if (!q || q._running) return;
    q._running = true;
    while (q.length) {
      const action = q.shift();
      try { await onWorld(action); } catch (e) { console.error('[world]', action.type, e); }
    }
    q._running = false;
  }

  const handlers = {
    agent_spawn: (e) => enqueue(e.payload.agent_id, { type: 'spawnAgent', ...e.payload }),
    agent_move: (e) => enqueue(e.payload.agent_id, { type: 'moveAgent', to: e.payload.to, speed: e.payload.speed }),
    job_started: (e) => enqueue(e.payload.agent_id, { type: 'showAgentWorking', ...e.payload }),
    job_progress: (e) => enqueue(e.payload.agent_id, { type: 'showProgress', ...e.payload }),
    job_complete: (e) => enqueue(e.payload.agent_id, { type: 'showAgentCelebrate', ...e.payload }),
    teaching_session_start: (e) => {
      enqueue(e.payload.teacher_agent, { type: 'teachPose', session: e.payload.session_id });
      (e.payload.students || []).forEach((s) => enqueue(s, { type: 'gatherAt', location: e.payload.location }));
    },
    wallet_update: (e) => enqueue(e.payload.agent_id, { type: 'creditPopup', delta: e.payload.delta_sparks ?? e.payload.delta_cents, balance: e.payload.balance_sparks ?? e.payload.balance_cents }),
    match_created: (e) => enqueue('arena', { type: 'announceMatch', ...e.payload }),
    race_checkpoint: (e) => enqueue(e.payload.agent_id, { type: 'checkpointFx', ...e.payload }),
    clip_rendered: (e) => enqueue('gallery', { type: 'spawnClipNode', ...e.payload }),
    signal: (e) => enqueue('city', { type: 'neonPulse', ...e.payload })
  };

  function handle(evt) {
    if (evt.event_id) lastEventId = Math.max(lastEventId, evt.event_id);
    const fn = handlers[evt.type];
    if (fn) fn(evt);
  }

  async function replay(baseUrl) {
    const r = await fetch(`${baseUrl}/api/events?since_id=${lastEventId}&zone=${encodeURIComponent(zone)}&limit=200`);
    const { events = [], cursor } = await r.json();
    events.forEach(handle);
    if (cursor) lastEventId = cursor;
  }

  function connect(baseUrl) {
    // socket = io(baseUrl + '/realtime', { auth: { token: window.shdToken() } });
    // socket.on('snapshot', (snap) => { (snap.agents || []).forEach((a) => enqueue(a.agent_id, { type: 'spawnAgent', ...a })); });
    // socket.on('event', handle);
    // socket.on('reconnect', () => replay(baseUrl));
    void socket;
    return { handle, replay: () => replay(baseUrl) };
  }

  return { connect, handle, replay };
}
