'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isPublicRoom,
  canViewRoom,
  filterVisibleRooms,
  canViewOffice,
  visibleOfficeSummary,
  listOwnerFor,
} = require('../lib/room-visibility-binding');

function room(id, owner, agentVis, permVis) {
  return {
    agent: { id, ownerUserId: owner, visibility: agentVis },
    room: { id: 'room:' + id, ownerUserId: owner, permissions: { visibility: permVis } },
    permissions: { visibility: permVis },
  };
}

const priv = room('priv1', 'alice', 'private', 'private');
const pub = room('pub1', 'alice', 'public-showroom', 'public-showroom');
const hire = room('hire1', 'alice', 'hireable-studio', 'hireable-studio');

test('public-showroom and hireable rooms are public', () => {
  assert.equal(isPublicRoom(pub), true);
  assert.equal(isPublicRoom(hire), true);
  assert.equal(isPublicRoom(priv), false);
});

test('public rooms are visible to anonymous and foreign viewers', () => {
  assert.equal(canViewRoom(pub, null), true);
  assert.equal(canViewRoom(hire, 'bob'), true);
});

test('private room is hidden from anonymous, foreign, guest, and sentinel viewers', () => {
  for (const viewer of [null, '', 'bob', 'guest', 'guest:7', 'guest-7', 'anon', 'local']) {
    assert.equal(canViewRoom(priv, viewer), false, String(viewer));
  }
});

test('private room is visible to its verified owner', () => {
  assert.equal(canViewRoom(priv, 'alice'), true);
});

test('visibility disagreement fails closed for non-owners', () => {
  const agentPublic = room('d1', 'alice', 'public-showroom', 'private');
  const permPublic = room('d2', 'alice', 'private', 'public-showroom');
  assert.equal(isPublicRoom(agentPublic), false);
  assert.equal(isPublicRoom(permPublic), false);
  assert.equal(canViewRoom(agentPublic, null), false);
  assert.equal(canViewRoom(permPublic, 'bob'), false);
  assert.equal(canViewRoom(agentPublic, 'alice'), true);
});

test('missing visibility values fail closed for non-owners', () => {
  const bare = { agent: { id: 'x', ownerUserId: 'alice' } };
  assert.equal(isPublicRoom(bare), false);
  assert.equal(canViewRoom(bare, null), false);
  assert.equal(canViewRoom(bare, 'alice'), true);
  assert.equal(canViewRoom(null, 'alice'), false);
});

test('sentinel-owned and ownerless private rooms are visible to nobody', () => {
  const sentinel = room('s1', 'local', 'private', 'private');
  const ownerless = room('s2', null, 'private', 'private');
  assert.equal(canViewRoom(sentinel, 'local'), false);
  assert.equal(canViewRoom(sentinel, 'alice'), false);
  assert.equal(canViewRoom(ownerless, 'alice'), false);
});

test('filterVisibleRooms keeps public rooms for anon and everything for the owner', () => {
  const all = [priv, pub, hire];
  assert.deepEqual(filterVisibleRooms(all, null).map(r => r.agent.id), ['pub1', 'hire1']);
  assert.deepEqual(filterVisibleRooms(all, 'alice').map(r => r.agent.id), ['priv1', 'pub1', 'hire1']);
  assert.deepEqual(filterVisibleRooms(null, 'alice'), []);
});

test('listOwnerFor: named owner wins, verified viewer is the default, signed-out gets null', () => {
  assert.equal(listOwnerFor('victim', null), 'victim');
  assert.equal(listOwnerFor('victim', 'alice'), 'victim');
  assert.equal(listOwnerFor(null, 'alice'), 'alice');
  assert.equal(listOwnerFor('', 'alice'), 'alice');
  assert.equal(listOwnerFor(null, null), null);
  assert.equal(listOwnerFor(null, 'local'), null);
  assert.equal(listOwnerFor(null, 'guest:7'), null);
});

test('office visibility: public for everyone, private for the owner only', () => {
  const privOffice = { officeId: 'o1', ownerUserId: 'alice', visibility: 'private' };
  const pubOffice = { officeId: 'o2', ownerUserId: 'alice', visibility: 'public-showroom' };
  assert.equal(canViewOffice(pubOffice, null), true);
  assert.equal(canViewOffice(privOffice, null), false);
  assert.equal(canViewOffice(privOffice, 'bob'), false);
  assert.equal(canViewOffice(privOffice, 'alice'), true);
  assert.equal(canViewOffice(null, 'alice'), false);
});

test('visibleOfficeSummary counts only the rooms given, private excluded from public', () => {
  assert.deepEqual(visibleOfficeSummary([pub, hire]), { rooms: 2, agents: 2, public: 2, hireable: 1 });
  assert.deepEqual(visibleOfficeSummary([priv, pub]), { rooms: 2, agents: 2, public: 1, hireable: 0 });
  assert.deepEqual(visibleOfficeSummary([]), { rooms: 0, agents: 0, public: 0, hireable: 0 });
});
