'use strict';
/* offline-agent-play.test.js — offline agent play service tests (2026-11-30).
 * Run: node backend/offline-agent-play.test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createOfflinePlayService, loadExistingTables, normalizeSettings } = require('./lib/offline-agent-play');
const { JsonStore } = require('./lib/json-store');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass += 1; console.log('  ok  ' + name); }
  else { fail += 1; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function fakeEconomy() {
  const bal = { value: 0 }; const log = [];
  return {
    log, balance: () => bal.value,
    async grantSparks(userId, sparks, reason, key) {
      if (log.some((e) => e.key === key)) return { replayed: true };
      bal.value += sparks; log.push({ kind: 'grant', userId, sparks, reason, key });
      return { replayed: false };
    },
    async spendSparks(userId, sparks, reason, key) {
      if (bal.value < sparks) { const e = new Error('insufficient'); e.code = 'INSUFFICIENT_FUNDS'; throw e; }
      bal.value -= sparks; log.push({ kind: 'spend', userId, sparks, reason, key });
      return { replayed: false };
    }
  };
}
const agents = {
  list: (ownerId) => (ownerId === 'owner-1' ? [{ id: 'op-1', name: 'RIVET-9' }] : []),
  get: (ownerId, agentId) => (ownerId === 'owner-1' && (agentId === 'op-1' || agentId === 'RIVET-9') ? { id: 'op-1', name: 'RIVET-9' } : null)
};

(async () => {
  console.log('offline-agent-play (2026-11-30)');
  const tables = loadExistingTables();
  check('existing tables load (missions/fishing/farm)', tables.quests.MISSIONS.length >= 30 && tables.fishing.SPECIES && tables.farm.CROPS.bean.seed === 8);
  check('settings refuse secret fields', normalizeSettings({ apiKey: 'x', startsAt: '2026-11-30T00:00:00Z', endsAt: '2026-11-30T01:00:00Z' }).ok === false);
  check('settings require a valid window', normalizeSettings({ startsAt: '2026-11-30T02:00:00Z', endsAt: '2026-11-30T01:00:00Z' }).ok === false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-play-'));
  let clock = Date.parse('2026-11-30T10:00:00Z');
  const economy = fakeEconomy();
  economy.log.push({ kind: 'seed', key: 'seed' });
  await economy.grantSparks('owner-1', 100, 'seed', 'seed-balance');
  const svc = createOfflinePlayService({
    store: new JsonStore(path.join(dir, 'offline.json'), { users: {}, receipts: [] }),
    economy, tables, agentsLookup: agents, agentLookup: agents,
    now: () => clock, rng: mulberry32(7), label: 'SIM'
  });

  const denied = await svc.setSettings('owner-2', 'op-1', { enabled: true, startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z' });
  check('another owner cannot control the agent', denied.ok === false && denied.status === 403);

  const set = await svc.setSettings('owner-1', 'op-1', {
    enabled: true, activities: ['roam', 'missions', 'fishing', 'farm'],
    startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z',
    budgetCapSparks: 40, brainMode: 'own-key',
    approval: { approved: true, maxSparks: 40, ref: 'test-approval' }
  });
  check('owner settings save with 0-Spark own-key brain', set.ok && set.quote.brainCostSparks === 0);
  check('cost quote shows existing seed prices', set.quote.seedCosts.some((c) => c.crop === 'bean' && c.seedSparks === 8));

  // Unattended mission loop: Reef Catch = visit reef + catch 1 fish.
  let completed = false;
  for (let i = 0; i < 60 && !completed; i++) {
    const t = await svc.tick('owner-1', 'op-1');
    if (!t.ok && t.error !== 'mission_objective_blocked') break;
    const rs = await svc.receipts('owner-1', 'op-1', 200);
    completed = rs.some((r) => r.action === 'mission_complete' && r.detail.mission === 'reef-catch');
  }
  check('agent completes Reef Catch unattended', completed);
  const rs = await svc.receipts('owner-1', 'op-1', 200);
  check('mission loop is receipted (accept/progress/complete)', ['mission_accept', 'mission_progress', 'mission_complete'].every((a) => rs.some((r) => r.action === a)));
  check('roam to the reef is receipted', rs.some((r) => r.action === 'roam' && r.status === 'completed'));
  const s1 = await svc.summary('owner-1', 'op-1');
  check('summary is plain words with earnings', /Your agent RIVET-9 played/.test(s1.summary.text) && /Earned:/.test(s1.summary.text));
  check('mission reward item landed (dressing-spray)', (s1.inventory['dressing-spray'] || 0) >= 1);
  check('earnings granted through economy, no double-pay keys', economy.log.filter((e) => e.kind === 'grant').every((e, i, a) => a.findIndex((x) => x.key === e.key) === i));

  // Farm: plant within budget, advance past bean growth, harvest + sell.
  const spentBefore = (await svc.summary('owner-1', 'op-1')).summary.spentSparks;
  await svc.setSettings('owner-1', 'op-1', {
    enabled: true, activities: ['farm'],
    startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z',
    budgetCapSparks: 40, brainMode: 'own-key',
    approval: { approved: true, maxSparks: 40, ref: 'test-approval' }
  });
  await svc.tick('owner-1', 'op-1'); // plants
  clock += 6 * 60 * 1000;
  for (let i = 0; i < 8; i++) await svc.tick('owner-1', 'op-1');
  const rs2 = await svc.receipts('owner-1', 'op-1', 200);
  check('farm plant is receipted at the existing seed price', rs2.some((r) => r.action === 'farm_plant' && r.detail.seedSparks === 8));
  check('budget cap respected', (await svc.summary('owner-1', 'op-1')).summary.spentSparks <= 40 && spentBefore <= 40);

  // No approval -> spends blocked.
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-play2-'));
  const svc2 = createOfflinePlayService({
    store: new JsonStore(path.join(dir2, 'offline.json'), { users: {}, receipts: [] }),
    economy: fakeEconomy(), tables, agentLookup: agents, now: () => clock, rng: mulberry32(3), label: 'SIM'
  });
  await svc2.setSettings('owner-1', 'op-1', {
    enabled: true, activities: ['farm'], startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z',
    budgetCapSparks: 40, brainMode: 'own-key'
  });
  const blocked = await svc2.tick('owner-1', 'op-1');
  const rs3 = await svc2.receipts('owner-1', 'op-1', 50);
  check('spend without approval is blocked + receipted', rs3.some((r) => r.action === 'spend_blocked' && r.detail.why === 'approval_required'));

  // Outside the window: no play.
  clock = Date.parse('2026-11-30T13:00:00Z');
  const outside = await svc.tick('owner-1', 'op-1');
  check('outside the time window the agent does not play', outside.ok === false && outside.error === 'outside_time_window');
  const s2 = await svc.summary('owner-1', 'op-1');
  check('return summary kept after window end', !!s2.summary && /Budget left:/.test(s2.summary.text));

  // ── Globot roles (2026-11-30) ──
  clock = Date.parse('2026-11-30T10:00:00Z');
  const dir3 = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-roles-'));
  const eco3 = fakeEconomy();
  const svc3 = createOfflinePlayService({
    store: new JsonStore(path.join(dir3, 'offline.json'), { users: {}, receipts: [] }),
    economy: eco3, tables, agentLookup: agents, now: () => clock, rng: mulberry32(7), label: 'SIM'
  });
  await eco3.grantSparks('owner-1', 1000, 'seed', 'seed-roles');
  // Wheeled LEDGER: plots + fetch + data + trade-prep run; forge is role-blocked.
  await svc3.setSettings('owner-1', 'op-1', {
    enabled: true, activities: ['plots', 'fetch', 'data', 'trade-prep', 'forge'],
    startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z',
    budgetCapSparks: 500, brainMode: 'own-key', botArchetype: 'auditor', fetchItem: 'sf-lumen-gloves',
    approval: { approved: true, maxSparks: 500, ref: 'owner-dashboard' }
  });
  for (let i = 0; i < 12; i++) await svc3.tick('owner-1', 'op-1');
  const rsR = await svc3.receipts('owner-1', 'op-1', 200);
  check('wheeled bot tends plots (farm plant receipted)', rsR.some((r) => r.action === 'farm_plant'));
  check('wheeled bot fetches an item at catalog price', rsR.some((r) => r.action === 'fetch_item' && r.status === 'completed' && r.detail.priceSparks > 0));
  check('wheeled bot gives a data report', rsR.some((r) => r.action === 'data_report' && r.detail.crops.length > 0));
  check('trade-prep stays paper (0 orders)', rsR.some((r) => r.action === 'trade_prep' && r.detail.label === 'PAPER' && r.detail.ordersPlaced === 0));
  check('wheeled forge is role-blocked + receipted', rsR.some((r) => r.action === 'role_blocked' && r.detail.activity === 'forge'));
  const q3 = (await svc3.summary('owner-1', 'op-1')).quote;
  check('quote names the bot + its roles', q3.botName === 'LEDGER' && q3.botTier === 'wheeled' && q3.botRoles.includes('fetch-items') && !q3.botRoles.includes('forge-items'));

  // Walking STRIDE: fetch the buckler, then forge-upgrade it at Armory cost.
  const dir4 = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-stride-'));
  const eco4 = fakeEconomy();
  const svc4 = createOfflinePlayService({
    store: new JsonStore(path.join(dir4, 'offline.json'), { users: {}, receipts: [] }),
    economy: eco4, tables, agentLookup: agents, now: () => clock, rng: mulberry32(9), label: 'SIM'
  });
  await eco4.grantSparks('owner-1', 2000, 'seed', 'seed-stride');
  await svc4.setSettings('owner-1', 'op-1', {
    enabled: true, activities: ['fetch'],
    startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z',
    budgetCapSparks: 1000, brainMode: 'own-key', botArchetype: 'courier', fetchItem: 'buckler',
    approval: { approved: true, maxSparks: 1000, ref: 'owner-dashboard' }
  });
  await svc4.tick('owner-1', 'op-1');
  await svc4.setSettings('owner-1', 'op-1', {
    enabled: true, activities: ['forge'],
    startsAt: '2026-11-30T09:00:00Z', endsAt: '2026-11-30T12:00:00Z',
    budgetCapSparks: 1000, brainMode: 'own-key', botArchetype: 'courier',
    approval: { approved: true, maxSparks: 1000, ref: 'owner-dashboard' }
  });
  await svc4.tick('owner-1', 'op-1');
  const rsS = await svc4.receipts('owner-1', 'op-1', 200);
  const buckler = tables.gear.CATALOG.find((c) => c.id === 'buckler');
  check('STRIDE fetches the buckler at Armory price', rsS.some((r) => r.action === 'fetch_item' && r.detail.item === 'buckler' && r.detail.priceSparks === buckler.price));
  check('STRIDE forges the buckler to level 2 at Armory cost', rsS.some((r) => r.action === 'forge_upgrade' && r.detail.gear === 'buckler' && r.detail.toLevel === 2 && r.detail.costSparks === buckler.up[0]));
  check('gear level persisted in summary', (await svc4.summary('owner-1', 'op-1')).gearLevels.buckler === 2);

  console.log('\noffline-agent-play: ' + pass + ' passed, ' + fail + ' failed (2026-11-30)');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
