'use strict';
/**
 * Room / office visibility binding for public reads (G1(iii), 2026-11-26).
 *
 * Rooms and offices carry a visibility: 'private' (the default),
 * 'public-showroom', or 'hireable-studio'. The public read routes
 * (GET /api/agent-rooms, /api/agent-rooms/:id, /api/office/:userId,
 * /api/city/offices) previously ignored it: any caller could list or
 * fetch any owner's private rooms in full (agent dossier, skills,
 * storefront, decor), read a private office with all its rooms, and
 * enumerate private offices on the city map.
 *
 * Semantics, fail closed:
 * - A room is public only when BOTH its agent visibility and its
 *   permissions visibility name a public tier. A disagreement (one
 *   private, one public) or a missing value is private.
 * - A private room is visible only to its verified owner. Ownerless
 *   or sentinel/guest-owned legacy rooms have no verified owner, so
 *   their private rooms are visible to nobody.
 * - A private office is visible only to its verified owner; public
 *   offices expose only their public rooms to everyone else, and
 *   summaries are recomputed from the visible rooms so private
 *   counts never leak.
 * - The no-owner room list is "my rooms": a verified viewer gets
 *   their own list, a signed-out caller gets none.
 *
 * The viewer id passed in must already be the verified session
 * identity (routes resolve it via resolveOfficeRoomActor); this
 * module re-checks usability defensively. Pure and dependency-free
 * so the pin test runs without express or the stores.
 */
const PUBLIC_VISIBILITIES = new Set(['public-showroom', 'hireable-studio']);

function usableViewerId(viewerId) {
  const id = viewerId == null ? '' : String(viewerId).trim();
  if (!id || id === 'local' || id === 'anon' || id === 'guest') return '';
  if (id.startsWith('guest:') || id.startsWith('guest-')) return '';
  return id;
}

function roomOwnerId(room) {
  if (!room || typeof room !== 'object') return '';
  const raw = (room.agent && room.agent.ownerUserId)
    || (room.room && room.room.ownerUserId)
    || room.ownerUserId
    || '';
  return usableViewerId(raw);
}

function isPublicRoom(room) {
  if (!room || typeof room !== 'object') return false;
  const agentVis = room.agent && room.agent.visibility;
  const permVis = (room.permissions && room.permissions.visibility)
    || (room.room && room.room.permissions && room.room.permissions.visibility);
  return PUBLIC_VISIBILITIES.has(agentVis) && PUBLIC_VISIBILITIES.has(permVis);
}

function canViewRoom(room, viewerId) {
  if (!room || typeof room !== 'object') return false;
  if (isPublicRoom(room)) return true;
  const owner = roomOwnerId(room);
  const viewer = usableViewerId(viewerId);
  return !!owner && !!viewer && owner === viewer;
}

function filterVisibleRooms(rooms, viewerId) {
  if (!Array.isArray(rooms)) return [];
  return rooms.filter(room => canViewRoom(room, viewerId));
}

function isPublicOffice(office) {
  return !!office && PUBLIC_VISIBILITIES.has(office.visibility);
}

function canViewOffice(office, viewerId) {
  if (!office || typeof office !== 'object') return false;
  if (isPublicOffice(office)) return true;
  const owner = usableViewerId(office.ownerUserId);
  const viewer = usableViewerId(viewerId);
  return !!owner && !!viewer && owner === viewer;
}

// Same shape office-service computes, but over the rooms the viewer
// may actually see — private rooms contribute no count.
function visibleOfficeSummary(rooms) {
  const visible = Array.isArray(rooms) ? rooms : [];
  return {
    rooms: visible.length,
    agents: visible.length,
    public: visible.filter(x => x && x.permissions && x.permissions.visibility !== 'private').length,
    hireable: visible.filter(x => x && x.permissions && x.permissions.visibility === 'hireable-studio').length,
  };
}

// Which owner's list a room-list request reads: the named owner when
// one is given, otherwise the verified viewer's own list. Signed-out
// callers naming nobody get null (no rooms), never the sentinel's.
function listOwnerFor(namedOwner, viewerId) {
  const named = namedOwner == null ? '' : String(namedOwner).trim();
  if (named) return named;
  const viewer = usableViewerId(viewerId);
  return viewer || null;
}

module.exports = {
  isPublicRoom,
  canViewRoom,
  filterVisibleRooms,
  isPublicOffice,
  canViewOffice,
  visibleOfficeSummary,
  listOwnerFor,
  usableViewerId,
};
