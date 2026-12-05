/* SEV-4 sibling-mutation repair tests (node --test server/tests/sev4-siblings.test.js < /dev/null).
 * Every legacy MMO mutation must be session-gated: anon -> 401, forged
 * characterId (another player's, or an ownerless char) -> 403, owner -> 200
 * with the real effect applied to the owner's own character only.
 * Mirrors the probe receipt's live cases (A2-A18, B2-B3) as regression tests.
 * Temp data dirs via env; real express; real fetch. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-sev4sib-'));
process.env.SHADDAI_MMO_DATA = TMP;
process.env.SHADDAI_OPERATIVES_FILE = path.join(TMP, 'operatives.json');
process.env.SHADDAI_SHIFT_MS = '400';
const QUEST_DATA_DIR = path.join(__dirname, '..', 'data');
const questFilesBefore = fs.existsSync(QUEST_DATA_DIR) ? new Set(fs.readdirSync(QUEST_DATA_DIR)) : new Set();
const express = require('express');
const character = require('../characterServer');
const market = require('../marketServer');
const quest = require('../questServer');
const plot = require('../plotServer');
const bonus = require('../bonusServer');
const daily = require('../dailyServer');
const agent = require('../agentServer');
const skills = require('../skillsServer');

let base, server;
const app = express(); app.use(express.json());
app.use('/character', character); app.use('/market', market); app.use('/quest', quest);
app.use('/plot', plot); app.use('/bonus', bonus); app.use('/daily', daily);
app.use('/agent', agent); app.use('/skills', skills);
test.before(async () => { await new Promise(r => { server = app.listen(0, r); }); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => {
  server.close();
  // questServer persists char_<id>.json next to server/data/quests.json (pre-existing quirk) — remove only the files this test created.
  if (fs.existsSync(QUEST_DATA_DIR)) for (const f of fs.readdirSync(QUEST_DATA_DIR)) if (!questFilesBefore.has(f) && f.startsWith('char_')) fs.unlinkSync(path.join(QUEST_DATA_DIR, f));
});

async function call(method, url, body, uid, extra) {
  const h = Object.assign({ 'Content-Type': 'application/json' }, extra || {}); if (uid) h['x-user-id'] = uid;
  const r = await fetch(base + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const CH = path.join(TMP, 'characters.json'), SK = path.join(TMP, 'skills.json');
const rd = f => JSON.parse(fs.readFileSync(f, 'utf8')), wr = (f, o) => fs.writeFileSync(f, JSON.stringify(o));
function seedChars() {
  const mk = (id, userId) => ({ id, userId, inventory: { ore: 5, wood: 4 }, stats: { hp: 100, maxHp: 100, energy: 100, maxEnergy: 100 }, location: { x: 50, y: 50 }, hotbar: Array(10).fill(''), currency: { sparks: 1000 } });
  const db = { char_alice1: mk('char_alice1', 'alice'), char_victim1: mk('char_victim1', 'victim') };
  db.char_anon1 = { id: 'char_anon1', inventory: { ore: 5, wood: 4 }, stats: { hp: 100, maxHp: 100, energy: 100, maxEnergy: 100 }, location: { x: 50, y: 50 }, currency: { sparks: 1000 } };
  wr(CH, db);
  // high Total Level for alice + victim so the market TL gate passes
  const sk = {};
  for (const id of ['char_alice1', 'char_victim1']) { sk[id] = {}; for (const s of ['mining', 'woodcutting', 'crafting', 'foraging', 'trading']) sk[id][s] = { xp: 10000, lastTrainAt: 0 }; }
  wr(SK, sk);
}
const sparksOf = id => rd(CH)[id].currency.sparks;
const invOf = id => rd(CH)[id].inventory;
test.beforeEach(() => { seedChars(); });

test('spawn: anon 401 (no more free 100-Spark faucet), signed-in spawn works, ids never collide on cNaN', async () => {
  assert.equal((await call('POST', '/character/spawn', {})).status, 401, 'anon spawn is closed');
  const a = await call('POST', '/character/spawn', {}, 'spawner-a');
  assert.equal(a.status, 200); assert.equal(a.body.character.currency.sparks, 100);
  assert.match(a.body.characterId, /^c\d+$/, 'spawned id is a real c<N>, not cNaN');
  const b = await call('POST', '/character/spawn', {}, 'spawner-b');
  assert.equal(b.status, 200); assert.notEqual(b.body.characterId, a.body.characterId, 'two spawns get distinct ids');
  const again = await call('POST', '/character/spawn', {}, 'spawner-a');
  assert.equal(again.body.existing, true); assert.equal(again.body.characterId, a.body.characterId, 'same user re-spawning gets their character back');
});

test('character reads + move: anon 401, forged 403, owner 200', async () => {
  assert.equal((await call('GET', '/character/state?characterId=char_victim1')).status, 401);
  assert.equal((await call('GET', '/character/state?characterId=char_victim1', null, 'alice')).status, 403);
  const own = await call('GET', '/character/state?characterId=char_victim1', null, 'victim');
  assert.equal(own.status, 200); assert.equal(own.body.character.currency.sparks, 1000);
  assert.equal((await call('POST', '/character/move', { characterId: 'char_victim1', dx: 1, dy: 0 })).status, 401);
  assert.equal((await call('POST', '/character/move', { characterId: 'char_victim1', dx: 1, dy: 0 }, 'alice')).status, 403);
  assert.equal(rd(CH).char_victim1.location.x, 50, 'forged move did not move the victim');
  const mv = await call('POST', '/character/move', { characterId: 'char_victim1', dx: 2, dy: 0 }, 'victim');
  assert.equal(mv.status, 200); assert.deepEqual(mv.body.newPos, { x: 52, y: 50 });
});

test('shop + inventory: no minting, no spending somebody else\'s Sparks', async () => {
  assert.equal((await call('POST', '/character/shop', { characterId: 'char_victim1', itemId: 'sword' })).status, 401);
  assert.equal((await call('POST', '/character/shop', { characterId: 'char_victim1', itemId: 'sword' }, 'alice')).status, 403);
  assert.equal(sparksOf('char_victim1'), 1000, 'victim not charged by the forged shop call');
  const ok = await call('POST', '/character/shop', { characterId: 'char_victim1', itemId: 'sword' }, 'victim');
  assert.equal(ok.status, 200); assert.equal(sparksOf('char_victim1'), 920); assert.equal(invOf('char_victim1').sword, 1);
  assert.equal((await call('POST', '/character/inventory/add', { characterId: 'char_victim1', itemId: 'sword', amount: 5 })).status, 401);
  assert.equal((await call('POST', '/character/inventory/add', { characterId: 'char_victim1', itemId: 'sword', amount: 5 }, 'alice')).status, 403);
  assert.equal(invOf('char_victim1').sword, 1, 'no free minting via forged inventory/add');
  assert.equal((await call('POST', '/character/inventory/add', { characterId: 'char_victim1', itemId: 'sword', amount: 2 }, 'victim')).status, 200);
  assert.equal(invOf('char_victim1').sword, 3);
  assert.equal((await call('POST', '/character/inventory/remove', { characterId: 'char_victim1', itemId: 'ore', amount: 2 }, 'alice')).status, 403);
  assert.equal(invOf('char_victim1').ore, 5, 'forged remove did not touch the victim');
  assert.equal((await call('POST', '/character/inventory/remove', { characterId: 'char_victim1', itemId: 'ore', amount: 2 }, 'victim')).status, 200);
  assert.equal(invOf('char_victim1').ore, 3);
});

test('die + venture + grave: only the owner can kill their character or reclaim their grave', async () => {
  assert.equal((await call('POST', '/character/die', { characterId: 'char_victim1', dangerous: true })).status, 401);
  assert.equal((await call('POST', '/character/die', { characterId: 'char_victim1', dangerous: true }, 'alice')).status, 403);
  assert.equal(sparksOf('char_victim1'), 1000, 'forged kill did not cost the victim 10%');
  const d = await call('POST', '/character/die', { characterId: 'char_victim1', dangerous: true }, 'victim');
  assert.equal(d.status, 200); assert.equal(d.body.sparksLost, 100); assert.equal(sparksOf('char_victim1'), 900);
  assert.ok(d.body.graveId, 'dangerous death with drops leaves a grave');
  assert.equal((await call('GET', '/character/grave/list?characterId=char_victim1')).status, 401);
  assert.equal((await call('GET', '/character/grave/list?characterId=char_victim1', null, 'alice')).status, 403);
  const list = await call('GET', '/character/grave/list?characterId=char_victim1', null, 'victim');
  assert.equal(list.status, 200); assert.equal(list.body.graves.length, 1);
  assert.equal((await call('POST', '/character/grave/retrieve', { characterId: 'char_victim1', graveId: d.body.graveId }, 'alice')).status, 403);
  const ret = await call('POST', '/character/grave/retrieve', { characterId: 'char_victim1', graveId: d.body.graveId }, 'victim');
  assert.equal(ret.status, 200); assert.equal(invOf('char_victim1').ore, 5, 'grave items reclaimed by the owner');
  assert.equal((await call('POST', '/character/venture', { characterId: 'char_victim1' })).status, 401);
  assert.equal((await call('POST', '/character/venture', { characterId: 'char_victim1' }, 'alice')).status, 403);
  const v = await call('POST', '/character/venture', { characterId: 'char_victim1' }, 'victim');
  assert.equal(v.status, 200); assert.ok(v.body.outcome === 'loot' || v.body.outcome === 'died');
});

test('agent hire/shift/collect: anon 401, forged 403 (incl. forgedAgentId stationing), owner 200', async () => {
  const vic = 'char_victim1', ali = 'char_alice1';
  assert.equal((await call('POST', '/agent/hire', { characterId: vic, role: 'scout' })).status, 401);
  assert.equal((await call('POST', '/agent/hire', { characterId: vic, role: 'scout' }, 'alice')).status, 403);
  assert.equal(sparksOf(vic), 1000, 'forged hire did not spend the victim\'s Sparks');
  assert.equal((await call('POST', '/agent/hire', { characterId: vic, forgedAgentId: 'op_forged1' }, 'alice')).status, 403, 'cannot station an agent on somebody else\'s roster');
  const hire = await call('POST', '/agent/hire', { characterId: vic, role: 'gatherer' }, 'victim');
  assert.equal(hire.status, 200); assert.equal(sparksOf(vic), 950);
  assert.equal((await call('POST', '/agent/shift/gatherer', { characterId: vic })).status, 401);
  assert.equal((await call('POST', '/agent/shift/gatherer', { characterId: vic }, 'alice')).status, 403);
  assert.equal(rd(CH)[vic].stats.energy, 100, 'forged shift did not drain the victim\'s energy');
  const sh = await call('POST', '/agent/shift/gatherer', { characterId: vic }, 'victim');
  assert.equal(sh.status, 200); assert.equal(rd(CH)[vic].stats.energy, 90);
  // REORDER 2026-11-24: a forged shift on a RUNNING shift is 403, not 409 —
  // the old order leaked 'Agent still working' to a non-owner. The owner
  // re-shifting while working is still 409 (passes the gate; state check).
  assert.equal((await call('POST', '/agent/shift/gatherer', { characterId: vic }, 'alice')).status, 403);
  assert.equal(rd(CH)[vic].stats.energy, 90, 'forged shift did not drain the victim\'s energy');
  assert.equal((await call('POST', '/agent/shift/gatherer', { characterId: vic }, 'victim')).status, 409);
  assert.equal((await call('POST', '/agent/collect/gatherer', { characterId: vic })).status, 401);
  // REORDER 2026-11-24 (follow-up to the 2026-11-24 transplant adaptation
  // below, now superseded): the owner gate runs before the shift-state
  // checks, so a forged collect on a working agent is 403, matching
  // 711ab33 — it no longer leaks 400 'Shift not finished' to a non-owner.
  assert.equal((await call('POST', '/agent/collect/gatherer', { characterId: vic }, 'alice')).status, 403);
  assert.equal(sparksOf(vic), 950, 'forged collect did not pay the caller from the victim\'s shift');
  assert.equal((await call('POST', '/agent/collect/gatherer', { characterId: vic }, 'victim')).status, 400, 'owner passes the gate; shift is simply not finished');
  assert.equal((await call('POST', '/agent/hire', { characterId: 'char_anon1', role: 'gatherer' }, 'alice')).status, 403, 'ownerless characters cannot be proven yours');
});

test('market: listing/bid/complete are all bound to the caller — no forced purchases, no draining a victim\'s listing', async () => {
  const s = 'char_victim1', b = 'char_alice1';
  assert.equal((await call('POST', '/market/listing', { ownerId: s, itemName: 'ore', price: 50 })).status, 401);
  assert.equal((await call('POST', '/market/listing', { ownerId: s, itemName: 'ore', price: 50 }, 'alice')).status, 403);
  assert.equal(invOf(s).ore, 5, 'forged listing did not escrow the victim\'s ore');
  const l = await call('POST', '/market/listing', { ownerId: s, itemName: 'ore', price: 50 }, 'victim');
  assert.equal(l.status, 200); assert.equal(invOf(s).ore, 4, 'owner listing escrows one ore');
  const lid = l.body.listing.id;
  assert.equal((await call('POST', '/market/bid', { listingId: lid, bidderId: s, amount: 40 })).status, 401);
  assert.equal((await call('POST', '/market/bid', { listingId: lid, bidderId: s, amount: 40 }, 'alice')).status, 403, 'alice cannot bid AS the victim');
  assert.equal((await call('POST', '/market/bid', { listingId: lid, bidderId: b, amount: 40 }, 'alice')).status, 200);
  // forged buyer: alice tries to complete with buyerId=victim (the probe's forced purchase)
  assert.equal((await call('POST', '/market/complete', { listingId: lid, buyerId: s, sellerId: s }, 'alice')).status, 403);
  assert.equal(sparksOf(s), 1000, 'victim was NOT forced to buy');
  // forged seller: buyer completes but names a sellerId that does not own the listing
  assert.equal((await call('POST', '/market/complete', { listingId: lid, buyerId: b, sellerId: b }, 'alice')).status, 403);
  const done = await call('POST', '/market/complete', { listingId: lid, buyerId: b, sellerId: s }, 'alice');
  assert.equal(done.status, 200); assert.equal(done.body.sellerNet, 43, '50 - 5% commission - 5 soft-gate fee (TL >= 10)');
  assert.equal(sparksOf(b), 950); assert.equal(sparksOf(s), 1043); assert.equal(invOf(b).ore, 6);
});

test('quest: accept/progress/complete bound to the caller; rewards land in the owner\'s store only', async () => {
  const vic = 'char_victim1';
  // quest store lives in server/data (not TMP) — drop any store left by an earlier run so the reward totals are exact
  const qf = path.join(QUEST_DATA_DIR, 'char_' + vic + '.json');
  if (fs.existsSync(qf)) fs.unlinkSync(qf);
  assert.equal((await call('POST', '/quest/accepted', { questId: 'q1', characterId: vic })).status, 401);
  assert.equal((await call('POST', '/quest/accepted', { questId: 'q1', characterId: vic }, 'alice')).status, 403);
  assert.equal((await call('GET', '/quest/active?characterId=' + vic, null, 'alice')).status, 403);
  assert.equal((await call('POST', '/quest/accepted', { questId: 'q1', characterId: vic }, 'victim')).status, 200);
  assert.equal((await call('POST', '/quest/progress', { questId: 'q1', characterId: vic, amount: 10 }, 'alice')).status, 403);
  const p = await call('POST', '/quest/progress', { questId: 'q1', characterId: vic, amount: 10 }, 'victim');
  assert.equal(p.status, 200); assert.equal(p.body.rewardSparks, 30, 'auto-complete at target');
  const store = rd(path.join(QUEST_DATA_DIR, 'char_' + vic + '.json'));
  assert.equal(store.currency.sparks, 30); assert.equal(store.totalXP, 150);
  const aliceStore = fs.existsSync(path.join(QUEST_DATA_DIR, 'char_char_alice1.json')) ? rd(path.join(QUEST_DATA_DIR, 'char_char_alice1.json')) : {};
  assert.equal(aliceStore.currency && aliceStore.currency.sparks || 0, 0, 'no rewards leaked into alice\'s store');
});

test('plot: buy/assign/collect bound to the caller', async () => {
  const vic = 'char_victim1';
  assert.equal((await call('POST', '/plot/buy', { characterId: vic, plotId: 'plot_v1' })).status, 401);
  assert.equal((await call('POST', '/plot/buy', { characterId: vic, plotId: 'plot_v1' }, 'alice')).status, 403);
  assert.equal(sparksOf(vic), 1000, 'forged plot buy did not spend the victim\'s Sparks');
  const buy = await call('POST', '/plot/buy', { characterId: vic, plotId: 'plot_v1' }, 'victim');
  assert.equal(buy.status, 200); assert.equal(sparksOf(vic), 900);
  assert.equal((await call('POST', '/plot/assign', { characterId: vic, plotId: 'plot_v1', agentId: 'gatherer' }, 'alice')).status, 403);
  assert.equal((await call('POST', '/plot/assign', { characterId: vic, plotId: 'plot_v1', agentId: 'gatherer' }, 'victim')).status, 200);
  assert.equal((await call('POST', '/plot/collect', { characterId: vic, plotId: 'plot_v1' }, 'alice')).status, 403);
  const col = await call('POST', '/plot/collect', { characterId: vic, plotId: 'plot_v1' }, 'victim');
  assert.equal(col.status, 200); assert.equal(col.body.yieldAmount, 0, 'just assigned: nothing banked yet');
  // SEV-4 remainder fix 2026-11-24: GET /plot/list was the last ungated
  // per-character read in the 22-route remainder (anon could enumerate any
  // character's plots + stationed agents + yield clock). Same 401/403/200
  // contract as /character/state and /quest/active.
  assert.equal((await call('GET', '/plot/list?characterId=' + vic)).status, 401);
  assert.equal((await call('GET', '/plot/list?characterId=' + vic, null, 'alice')).status, 403);
  const list = await call('GET', '/plot/list?characterId=' + vic, null, 'victim');
  assert.equal(list.status, 200); assert.equal(list.body.plots.length, 1);
  assert.equal(list.body.plots[0].id, 'plot_v1'); assert.equal(list.body.plots[0].ownerId, vic);
  assert.equal(list.body.plots[0].agent, 'gatherer');
  const empty = await call('GET', '/plot/list?characterId=char_alice1', null, 'alice');
  assert.equal(empty.status, 200); assert.deepEqual(empty.body.plots, [], 'owner sees only their own plots');
});

test('bonus + daily + skills: claims and training are the caller\'s own', async () => {
  const vic = 'char_victim1';
  assert.equal((await call('GET', '/bonus/state?characterId=' + vic)).status, 401);
  assert.equal((await call('GET', '/bonus/state?characterId=' + vic, null, 'alice')).status, 403);
  assert.equal((await call('POST', '/bonus/claim', { characterId: vic })).status, 401);
  assert.equal((await call('POST', '/bonus/claim', { characterId: vic }, 'alice')).status, 403);
  assert.equal(sparksOf(vic), 1000, 'forged bonus claim did not consume the victim\'s daily');
  const claim = await call('POST', '/bonus/claim', { characterId: vic }, 'victim');
  assert.equal(claim.status, 200); assert.equal(claim.body.amount, 20); assert.equal(sparksOf(vic), 1020);
  assert.equal((await call('POST', '/bonus/claim', { characterId: vic }, 'victim')).status, 409, 'already claimed today');

  assert.equal((await call('GET', '/daily/board?characterId=' + vic)).status, 401);
  assert.equal((await call('GET', '/daily/board?characterId=' + vic, null, 'alice')).status, 403);
  const board = await call('GET', '/daily/board?characterId=' + vic, null, 'victim');
  assert.equal(board.status, 200); assert.equal(board.body.quests.length, 4);
  const qid = board.body.quests[0].id;
  assert.equal((await call('POST', '/daily/accept', { characterId: vic, questId: qid })).status, 401);
  assert.equal((await call('POST', '/daily/accept', { characterId: vic, questId: qid }, 'alice')).status, 403);
  assert.equal((await call('POST', '/daily/accept', { characterId: vic, questId: qid }, 'victim')).status, 200);
  assert.equal((await call('POST', '/daily/drop', { characterId: vic, questId: qid }, 'alice')).status, 403);
  const target = board.body.quests[0].target;
  assert.equal((await call('POST', '/daily/progress', { characterId: vic, questId: qid, amount: target }, 'alice')).status, 403);
  assert.equal((await call('POST', '/daily/progress', { characterId: vic, questId: qid, amount: target }, 'victim')).status, 200);
  const dc = await call('POST', '/daily/claim', { characterId: vic, questId: qid }, 'victim');
  assert.equal(dc.status, 200); assert.equal(dc.body.reward, board.body.quests[0].reward);

  assert.equal((await call('GET', '/skills/state?characterId=' + vic)).status, 401);
  assert.equal((await call('GET', '/skills/state?characterId=' + vic, null, 'alice')).status, 403);
  assert.equal((await call('POST', '/skills/train', { characterId: vic, skill: 'mining' })).status, 401);
  assert.equal((await call('POST', '/skills/train', { characterId: vic, skill: 'mining' }, 'alice')).status, 403);
  const before = rd(SK)[vic].mining.xp;
  const tr = await call('POST', '/skills/train', { characterId: vic, skill: 'mining' }, 'victim');
  assert.equal(tr.status, 200); assert.equal(rd(SK)[vic].mining.xp, before + 25);
});
