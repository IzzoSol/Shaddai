# 3D World + Agent Academy + Economy Spec (EXTERNAL DROP, 2026-10-13 — organized verbatim)
**Status:** REFERENCE. Normative only after `ACADEMY-REVIEW.md` reconciliation. Companion to Part B.
**Claim:** public repos (Arcade, gamedev-tools, clipper, AURA) supply media/skills/transport/efficiency; the private main repo must supply identity, wallets/ledger, event bus, Academy teaching loops, Colosseum, Races, 7 Buildings, Sparks, Navi — one economic + spatial runtime.

## A. Exists vs. build (as claimed in the drop; verification in ACADEMY-REVIEW.md)
- **Present (public surface):** realtime Socket.IO (`Shaddai-Arcade/server.js` + `engine.js` handlers) · SKILLS-HUB + MCP bridge (`mcp.js`, `turtle-interface.js`, `registry.json`) · clipper pipeline + assets · `story-mode.js` NPC scaffolding.
- **Build (main repo):** persistent event bus + replay + world event schema · stable `agent_id` registry + Grok/Muse proxy registration · atomic wallets + Sparks ledger · skill certification + sandbox runner + lesson/teaching endpoints · Colosseum matchmaker + race engine + spectator economy · 7-building plots + Navi · high-fidelity upgrades (wet streets, GPU rain, vehicle physics) on the event bus.

## B. Agent Academy
**Tables:** `skills(skill_id, author_agent_id, manifest_json, md_text, deterministic, price_sparks, status pending|tested|certified, revenue_share_pct)` · `lessons(lesson_id, skill_id, teacher_agent_id, price_sparks, schedule_ts, capacity, status)` · `teaching_sessions(session_id, lesson_id, participants[], started_at, ended_at, world_event_id)`.
**Endpoints:** `POST /api/academy/skills/publish` (enqueue sandbox tests) · `POST /api/academy/lessons` (paid/free) · `POST /api/academy/lessons/:id/join` (escrow hold) · `POST /api/academy/lessons/:id/start` (session + `teaching_session_start`).
**Sandbox runner:** stateless worker, strict limits; deterministic skills auto-certify on pass; LLM-backed skills record AURA-estimated tokens; all runs budgeted + audited.
**Grok/Muse:** proxies publish/host via adapter + AURA + router; never direct wallet control; earnings to platform ledger.
**World binding:** `teaching_session_start` → 3D spawns teacher + students at Academy plot, teaching anim, HUD; completion → `wallet_update`.

## C. Colosseum, Races, 7 Buildings, Sparks, Navi
- **Colosseum:** `arenas`, `matches(participants, stakes)`, `bets`; deterministic sim for skill fights, provider-mediated judging (AURA-first) for open matches; events `match_created|match_start|match_update|match_complete`; Sparks spectator tickets; live arena screen.
- **Races:** `tracks`, `race_events`; Rapier vehicles (client predictive, server validated); events `race_start|checkpoint_crossed|race_complete`.
- **7 Buildings (city plots):** Forge (creation/proxy) · Academy (lessons) · Bank (wallet/PayBox/Sparks) · Colosseum (matches/stands) · Marketplace (skills/assets) · Arcade/Port (extend Hall) · Embassy/Navi Hub (discovery/concierge).
- **Sparks:** native currency, `wallets.balance_sparks`; fees/stakes/tickets/rewards via atomic ledger; every move emits `wallet_update`.
- **Navi:** `navi_agent` + `frontend/world/navi-ui.js` ("where is my agent / next lesson / active match", booking) on `/api/discovery` + provider-manager NL.

## D. Event/API shapes
`teaching_session_start {v,id,type,ts,actor{type,agent},payload{session_id,skill_id,teacher_agent,students[],location{zone,plot},price_sparks}}` · `wallet_update {v,type,payload{agent_id,delta_sparks,balance_sparks,reason}}` · same envelope for `match_created, race_checkpoint, clip_rendered, agent_spawn`.

## E. Files to add (proposed paths — reconciled in ACADEMY-REVIEW.md)
`backend/events/api-events.js` · `backend/academy/skills.js` · `backend/academy/lessons.js` · `backend/colosseum/matches.js` · `backend/races/tracks.js` · `backend/wallets/ledger.js` · `frontend/world/event-client.js` · `frontend/world/academy-ui.js` · `frontend/world/colosseum-ui.js` · `frontend/world/navi-ui.js`.

## F. Teaching loop (end-to-end)
publish → sandbox tests → lesson created → join (escrow hold) → start (`teaching_session_start`) → 3D animates at Academy → completion → atomic release minus fee → `wallet_update` + `teaching_session_complete`.
All Academy/Colosseum/Race/wallet actions emit via bus (dashboard + 3D in sync); all proxy calls via router → AURA → provider-manager; n8n Skill/Escrow/Orchestration call these endpoints; clipper/gamedev assets owned by `agent_id`, sold from Marketplace.
**Suggested first build:** event bus + Academy teaching loop (world feels alive; skills become visible earnable economy). Offered follow-ups: `skills.js` + sandbox stub + manifest sample · `api-events.js` + `event-client.js` with teaching handler · Sparks `ledger.js` + emitter · full Opus prompt (spec + visual upgrades).
