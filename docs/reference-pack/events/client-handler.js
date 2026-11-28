// REFERENCE ONLY (external drop) — ADOPT envelope, EXTEND handler per ../OPUS-REVIEW.md (R6):
// only 4 event types, no per-agent action queue, no snapshot/reconnect, no zone gating.
export function bindEventHandlers(world) {
  socket.on('event', (evt) => {
    switch (evt.type) {
      case 'agent_spawn': world.spawnAgent(evt.payload); break;
      case 'agent_move': world.moveAgent(evt.payload.agent_id, evt.payload.to, { speed: evt.payload.speed }); break;
      case 'job_started': world.showAgentWorking(evt.payload.agent_id); break;
      case 'job_complete': world.showAgentCelebrate(evt.payload.agent_id); world.creditPopup(evt.payload.agent_id, evt.payload.reward_cents); break;
      // ...
    }
  });
}
