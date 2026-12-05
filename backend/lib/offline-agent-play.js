'use strict';
/**
 * offline-agent-play.js — a player's forged agent keeps playing while the
 * owner is away (2026-11-30).
 *
 * Dashboard-first: the owner sets on/off, activities, a time window, and a
 * Sparks budget cap in the dashboard. The server runner then roams, fishes,
 * tends farm beds, and works supported missions through the EXISTING reward
 * tables (world-quests MISSIONS, world-fishing SPECIES/rewards, world-farm
 * CROPS/TUNE — loaded from the public modules, never re-typed here).
 *
 * Money rules:
 *   - Running on the owner's own key (or a local model) costs 0 Sparks.
 *   - Any Sparks spend (farm seed/water) needs a recorded approval whose
 *     maxSparks covers the cost, shown before charge, and the session budget
 *     cap is never exceeded. No approval -> the spend is blocked, receipted.
 *   - Earnings grant through EconomyService.grantSparks with the receipt id
 *     as the idempotency key, so a retry never double-pays.
 *   - Combat / item-use mission objectives need host evidence. Without a
 *     host adapter those missions are not selected (server combat authority
 *     is a PROPOSAL for Israel, not faked here).
 *
 * Every autonomous action writes a receipt. The owner returns to a
 * plain-words summary: "Your agent did X, earned Y, spent Z."
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { JsonStore } = require('./json-store');

const ACTIVITIES = ['roam', 'missions', 'fishing', 'farm', 'gather', 'plots', 'fetch', 'data', 'trade-prep', 'forge'];
/* Globot role gating (2026-11-30): when the owner picks a Globot archetype,
 * role activities run only if that bot's tier carries the role
 * (world-globot-roles.js). No archetype picked -> legacy behavior, ungated. */
const ROLE_FOR_ACTIVITY = { plots: 'plot-manage', fetch: 'fetch-items', data: 'data-report', 'trade-prep': 'trade-prep', forge: 'forge-items' };
const SUPPORTED_OBJECTIVES = ['visit', 'fish', 'harvest', 'beds'];
const SECRET_KEY = /(password|passwd|secret|token|api[_-]?key|credential|private[_-]?key|session|cookie)/i;
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function finite(v) { return typeof v === 'number' && isFinite(v); }
function clampInt(v, lo, hi, dflt) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; }
function hasSecretField(value, seen) {
  seen = seen || new Set();
  if (!value || typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  for (const k of Object.keys(value)) {
    if (SECRET_KEY.test(k)) return true;
    if (hasSecretField(value[k], seen)) return true;
  }
  return false;
}
function ownerRef(ownerId) { return 'owner:' + crypto.createHash('sha256').update(String(ownerId)).digest('hex').slice(0, 10); }

/* ── existing tables, loaded from the public modules (single source) ────── */

function loadPublicModule(file, extraGlobals) {
  const code = fs.readFileSync(file, 'utf8');
  const store = new Map();
  const sandbox = {
    console,
    Math, JSON, Date, Object, Array, Number, String, Boolean, Set, Map, WeakMap, Promise,
    setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0, clearTimeout: () => {},
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  Object.assign(sandbox, extraGlobals || {});
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: path.basename(file) });
  return sandbox;
}

function loadExistingTables(publicDir) {
  const dir = publicDir || path.join(__dirname, '..', '..', 'public');
  const quests = loadPublicModule(path.join(dir, 'world-quests.js')).WorldQuests;
  const fishing = loadPublicModule(path.join(dir, 'world-fishing.js')).WorldFishing;
  const farm = loadPublicModule(path.join(dir, 'world-farm.js')).WorldFarm;
  const autonomy = loadPublicModule(path.join(dir, 'world-agent-autonomy.js')).WorldAgentAutonomy;
  let shops = null, gear = null, globotRoles = null;
  try { shops = loadPublicModule(path.join(dir, 'world-shops.js')).WorldShops; } catch (e) { shops = null; }
  try { gear = loadPublicModule(path.join(dir, 'world-gear.js')).WorldGear; } catch (e) { gear = null; }
  try { globotRoles = loadPublicModule(path.join(dir, 'world-globot-roles.js'), { WorldShops: shops, WorldGear: gear }).WorldGlobotRoles; } catch (e) { globotRoles = null; }
  let layout = null, spawnPoints = null, transitions = null;
  try { layout = loadPublicModule(path.join(dir, 'world-layout.js')).WORLD_LAYOUT; } catch (e) { layout = null; }
  if (layout) {
    try { spawnPoints = loadPublicModule(path.join(dir, 'world-spawn-points.js'), { WORLD_LAYOUT: layout }).WorldSpawnPoints; } catch (e) { spawnPoints = null; }
    try { transitions = loadPublicModule(path.join(dir, 'world-realm-transitions.js'), { WORLD_LAYOUT: layout }).WorldRealmTransitions; } catch (e) { transitions = null; }
  }
  if (!quests || !fishing || !farm) throw new Error('existing reward tables unavailable');
  return { quests, fishing, farm, autonomy, layout, spawnPoints, transitions, shops, gear, globotRoles };
}

/* ── settings ───────────────────────────────────────────────────────────── */

function normalizeSettings(input, prev) {
  const b = input || {};
  if (hasSecretField(b)) return { ok: false, error: 'secret fields are refused — keys stay in the secure vault' };
  const activities = Array.isArray(b.activities)
    ? [...new Set(b.activities.filter((a) => ACTIVITIES.includes(a)))]
    : (prev ? prev.activities.slice() : ['roam', 'missions', 'fishing', 'farm']);
  const startsAt = b.startsAt || (prev && prev.startsAt) || null;
  const endsAt = b.endsAt || (prev && prev.endsAt) || null;
  const startMs = startsAt ? Date.parse(startsAt) : NaN;
  const endMs = endsAt ? Date.parse(endsAt) : NaN;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { ok: false, error: 'a valid time window (startsAt before endsAt) is required' };
  }
  const budgetCapSparks = clampInt(b.budgetCapSparks != null ? b.budgetCapSparks : (prev ? prev.budgetCapSparks : 0), 0, 100000, 0);
  const brainMode = ['own-key', 'local', 'platform'].includes(b.brainMode) ? b.brainMode : (prev ? prev.brainMode : 'own-key');
  let approval = null;
  const ap = b.approval || (prev && prev.approval) || null;
  if (ap && ap.approved === true) {
    approval = {
      approved: true,
      maxSparks: clampInt(ap.maxSparks, 0, 100000, 0),
      ref: typeof ap.ref === 'string' && ap.ref ? ap.ref.slice(0, 80) : 'owner-dashboard',
      at: ap.at || new Date().toISOString()
    };
  }
  return {
    ok: true,
    settings: {
      enabled: b.enabled != null ? !!b.enabled : (prev ? !!prev.enabled : false),
      activities,
      startsAt: new Date(startMs).toISOString(),
      endsAt: new Date(endMs).toISOString(),
      budgetCapSparks,
      brainMode,
      brainCostSparks: brainMode === 'platform' ? null : 0, // own-key / local running = 0 credits
      approval,
      farmCrop: typeof b.farmCrop === 'string' ? b.farmCrop : (prev ? prev.farmCrop : 'bean'),
      water: b.water != null ? !!b.water : (prev ? !!prev.water : false),
      bodyKind: typeof b.bodyKind === 'string' ? b.bodyKind.slice(0, 24) : (prev ? prev.bodyKind : 'globot'),
      botArchetype: typeof b.botArchetype === 'string' ? b.botArchetype.slice(0, 40) : (prev ? prev.botArchetype : null),
      fetchItem: typeof b.fetchItem === 'string' ? b.fetchItem.slice(0, 60) : (prev ? prev.fetchItem : null)
    }
  };
}

function costQuote(tables, settings) {
  const crops = tables.farm.CROPS || {};
  return {
    brainCostSparks: settings ? settings.brainCostSparks : 0,
    brainNote: settings && settings.brainMode === 'platform'
      ? 'Platform-model running needs a Sparks quote before charge (PROPOSAL until priced).'
      : 'Running on your own key or a local model costs 0 Sparks.',
    seedCosts: Object.keys(crops).map((id) => ({ crop: id, name: crops[id].name, seedSparks: crops[id].seed, sellSparks: crops[id].sell })),
    waterCostSparks: tables.farm.TUNE ? tables.farm.TUNE.waterCost : null,
    budgetCapSparks: settings ? settings.budgetCapSparks : 0,
    approval: settings && settings.approval
      ? { approved: true, maxSparks: settings.approval.maxSparks, ref: settings.approval.ref }
      : { approved: false, maxSparks: 0, ref: null },
    botArchetype: settings ? settings.botArchetype : null,
    botName: settings && settings.botArchetype && tables.globotRoles ? tables.globotRoles.nameOf(settings.botArchetype) : null,
    botTier: settings && settings.botArchetype && tables.globotRoles ? tables.globotRoles.tierOf(settings.botArchetype) : null,
    botRoles: settings && settings.botArchetype && tables.globotRoles ? tables.globotRoles.rolesFor(settings.botArchetype) : []
  };
}

/* ── service ────────────────────────────────────────────────────────────── */

function defaultAgentLookup() {
  let ops = null;
  try { ops = require('./operatives'); } catch (e) { ops = null; }
  return {
    list(ownerId) {
      if (!ops) return [];
      return ops.listByOwner(ownerId).map((o) => ({ id: o.id, name: o.codename, archetype: o.archetype || null, portrait: o.portrait || null, bodyKind: 'globot' }));
    },
    get(ownerId, agentId) {
      if (!ops) return null;
      const byId = ops.get(agentId);
      if (byId && byId.owner === ownerId) return { id: byId.id, name: byId.codename, archetype: byId.archetype || null, portrait: byId.portrait || null };
      const byName = ops.listByOwner(ownerId).find((o) => String(o.codename || '').toUpperCase() === String(agentId).toUpperCase());
      return byName ? { id: byName.id, name: byName.codename, archetype: byName.archetype || null, portrait: byName.portrait || null } : null;
    }
  };
}

function createOfflinePlayService(opts) {
  opts = opts || {};
  const store = opts.store || new JsonStore(path.join(opts.dataDir || path.join(__dirname, '..', 'data'), 'offline-agent-play.json'), { users: {}, receipts: [] });
  const economy = opts.economy || null;
  const tables = opts.tables || loadExistingTables(opts.publicDir);
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
  const agents = opts.agentLookup || defaultAgentLookup();
  const hostAdapter = opts.hostAdapter || null;
  const label = opts.label || 'LOCAL';
  let graph = null;
  if (tables.autonomy && tables.layout) {
    try { graph = tables.autonomy.buildGraph({ layout: tables.layout, spawnPoints: tables.spawnPoints, transitions: tables.transitions }); } catch (e) { graph = null; }
  }
  let receiptSeq = 0;

  function key(ownerId, agentId) { return String(ownerId) + '::' + String(agentId); }
  function blankState() {
    return {
      settings: null, session: null, lastSummary: null,
      farm: { beds: new Array(tables.farm.TUNE.beds).fill(null), day: null, profit: 0 },
      inventory: {}, gearLevels: {}, missions: { activeId: null, progress: {}, claimed: {} },
      posNode: 'building:SHADDAI', cursor: 0
    };
  }
  function stateFor(db, ownerId, agentId) {
    db.users = db.users || {};
    const k = key(ownerId, agentId);
    if (!db.users[k]) db.users[k] = blankState();
    return db.users[k];
  }
  function receipt(db, ownerId, agentId, action, status, detail) {
    receiptSeq += 1;
    const r = {
      id: 'offline-' + crypto.createHash('sha256').update(ownerId + '|' + agentId + '|' + action + '|' + now() + '|' + receiptSeq).digest('hex').slice(0, 16),
      kind: 'shaddai-offline-agent-play/1', label,
      at: new Date(now()).toISOString(), owner_ref: ownerRef(ownerId), agentId,
      action, status, detail: detail || {}
    };
    db.receipts = db.receipts || [];
    db.receipts.push(r);
    if (db.receipts.length > 1000) db.receipts.splice(0, db.receipts.length - 1000);
    return r;
  }
  function inWindow(settings, atMs) {
    if (!settings || !settings.enabled) return false;
    const t = atMs != null ? atMs : now();
    return t >= Date.parse(settings.startsAt) && t < Date.parse(settings.endsAt);
  }
  async function spendSparks(db, ownerId, agentId, st, amount, reason) {
    if (!amount || amount <= 0) return { ok: true, spent: 0 };
    const s = st.settings;
    const remaining = s.budgetCapSparks - (st.session ? st.session.spentSparks : 0);
    if (!s.approval || !s.approval.approved || s.approval.maxSparks < amount) {
      receipt(db, ownerId, agentId, 'spend_blocked', 'blocked', { reason, costSparks: amount, why: 'approval_required', costShownBeforeCharge: amount });
      return { ok: false, error: 'approval_required' };
    }
    if (amount > remaining) {
      receipt(db, ownerId, agentId, 'spend_blocked', 'blocked', { reason, costSparks: amount, why: 'budget_cap_reached', costShownBeforeCharge: amount });
      return { ok: false, error: 'budget_cap_reached' };
    }
    if (s.brainMode === 'platform') {
      receipt(db, ownerId, agentId, 'spend_blocked', 'blocked', { reason, costSparks: amount, why: 'platform_brain_unpriced' });
      return { ok: false, error: 'platform_brain_unpriced' };
    }
    const idem = 'offline-spend:' + ownerId + ':' + agentId + ':' + reason + ':' + now() + ':' + receiptSeq;
    try {
      if (economy && economy.spendSparks) await economy.spendSparks(ownerId, amount, 'offline-play:' + reason, idem);
      else if (economy && economy.spend) await economy.spend(ownerId, Math.round(amount * 100), 'offline-play:' + reason, idem);
      else return { ok: false, error: 'economy_unavailable' };
    } catch (e) {
      receipt(db, ownerId, agentId, 'spend_blocked', 'blocked', { reason, costSparks: amount, why: (e && e.code) || 'spend_failed' });
      return { ok: false, error: (e && e.code) || 'spend_failed' };
    }
    if (st.session) st.session.spentSparks += amount;
    return { ok: true, spent: amount };
  }
  async function grantSparks(db, ownerId, agentId, st, amount, reason, receiptId) {
    if (!amount || amount <= 0) return { granted: 0, pending: 0 };
    try {
      if (economy && economy.grantSparks) await economy.grantSparks(ownerId, amount, 'offline-play:' + reason, 'offline-grant:' + receiptId);
      else if (economy && economy.grant) await economy.grant(ownerId, Math.round(amount * 100), 'offline-play:' + reason, 'offline-grant:' + receiptId);
      else throw new Error('economy_unavailable');
      if (st.session) st.session.earnedSparks += amount;
      return { granted: amount, pending: 0 };
    } catch (e) {
      if (st.session) st.session.pendingSparks += amount;
      return { granted: 0, pending: amount };
    }
  }
  function addItems(st, items) {
    Object.keys(items || {}).forEach((id) => { st.inventory[id] = (st.inventory[id] || 0) + items[id]; });
    if (st.session) Object.keys(items || {}).forEach((id) => { st.session.items[id] = (st.session.items[id] || 0) + items[id]; });
  }

  /* missions */
  function missionDef(id) { return (tables.quests.MISSIONS || []).find((m) => m.id === id) || null; }
  function missionSupported(m) {
    if (!m) return false;
    return m.objectives.every((o) => SUPPORTED_OBJECTIVES.includes(o.kind) || (hostAdapter && typeof hostAdapter.evidence === 'function'));
  }
  function missionProgress(st, m) {
    const p = st.missions.progress[m.id] || m.objectives.map(() => 0);
    return m.objectives.map((o, i) => ({ kind: o.kind, label: o.label, need: o.n, have: Math.min(o.n, p[i] || 0), anchor: o.anchor || null, done: (p[i] || 0) >= o.n }));
  }
  function noteMission(db, ownerId, agentId, st, kind, data) {
    const id = st.missions.activeId;
    if (!id) return null;
    const m = missionDef(id);
    if (!m) return null;
    const p = st.missions.progress[id] || m.objectives.map(() => 0);
    let hit = false;
    m.objectives.forEach((o, i) => {
      if (p[i] >= o.n) return;
      let ok = o.kind === kind;
      if (ok && o.anchor && data && data.anchor !== o.anchor) ok = false;
      if (ok && o.species && data && o.species.indexOf(data.species) < 0) ok = false;
      if (ok && o.watered && !(data && data.watered)) ok = false;
      if (!ok) return;
      if (data && finite(data.count)) p[i] = Math.min(o.n, Math.max(p[i], data.count));
      else p[i] = Math.min(o.n, p[i] + 1);
      hit = true;
    });
    st.missions.progress[id] = p;
    if (!hit) return null;
    const prog = missionProgress(st, m);
    receipt(db, ownerId, agentId, 'mission_progress', 'completed', { mission: m.id, title: m.title, objectives: prog });
    if (prog.every((o) => o.done) && !st.missions.claimed[id]) {
      const items = {};
      (m.reward || []).forEach((r) => { items[r.item] = (items[r.item] || 0) + r.n; });
      addItems(st, items);
      st.missions.claimed[id] = true;
      st.missions.activeId = null;
      receipt(db, ownerId, agentId, 'mission_complete', 'completed', { mission: m.id, title: m.title, rewardItems: items });
      return { completed: m.id, rewardItems: items };
    }
    return { progressed: id };
  }
  function acceptMission(db, ownerId, agentId, st) {
    if (st.missions.activeId) return missionDef(st.missions.activeId);
    const next = (tables.quests.MISSIONS || []).find((m) =>
      !st.missions.claimed[m.id] && (!m.requires || st.missions.claimed[m.requires]) && missionSupported(m));
    if (!next) return null;
    st.missions.activeId = next.id;
    st.missions.progress[next.id] = st.missions.progress[next.id] || next.objectives.map(() => 0);
    receipt(db, ownerId, agentId, 'mission_accept', 'completed', { mission: next.id, title: next.title });
    return next;
  }

  /* activities */
  function anchorNode(anchor) {
    if (!graph) return null;
    const map = { bazaar: 'landmark:bazaar', city: 'building:SHADDAI', reef: 'station:harbor', castle: 'station:central', void: 'station:rift', forest: 'station:meadow', meadow: 'station:meadow', desert: 'station:desert', suburb: 'station:suburb', volcano: 'station:forge', arctic: 'station:arctic', darkforest: 'station:darkvault' };
    const id = map[anchor] || ('station:' + anchor);
    return graph.nodes[id] ? id : null;
  }
  function roamStep(db, ownerId, agentId, st, targetNode) {
    if (!graph || !tables.autonomy) {
      receipt(db, ownerId, agentId, 'roam', 'blocked', { why: 'route_graph_unavailable' });
      return { ok: false, error: 'route_graph_unavailable' };
    }
    const pool = graph.order.filter((id) => ['building', 'station', 'gate', 'landmark'].includes(graph.nodes[id].kind));
    const toId = targetNode || pool[st.cursor % pool.length];
    st.cursor += 1;
    const route = tables.autonomy.findRoute(graph, st.posNode, toId);
    if (!route.ok) {
      receipt(db, ownerId, agentId, 'roam', 'blocked', { why: route.error, target: toId });
      return { ok: false, error: route.error };
    }
    st.posNode = toId;
    const node = graph.nodes[toId];
    const r = receipt(db, ownerId, agentId, 'roam', 'completed', { target: toId, targetName: node.name, distance: route.distance, evidence: ['arrived'] });
    const anchor = Object.keys({ reef: 1, bazaar: 1, city: 1, castle: 1, void: 1, forest: 1, meadow: 1, desert: 1, suburb: 1, volcano: 1, arctic: 1, darkforest: 1 }).find((a) => anchorNode(a) === toId);
    if (anchor) noteMission(db, ownerId, agentId, st, 'visit', { anchor });
    return { ok: true, receipt: r, target: toId, targetName: node.name };
  }
  async function fishStep(db, ownerId, agentId, st) {
    const F = tables.fishing;
    const hour = new Date(now()).getUTCHours();
    const id = F.rollBite('reef', hour, 'coast', rng, 1);
    if (!id) {
      receipt(db, ownerId, agentId, 'fish_cast', 'completed', { result: 'no_bite', water: 'reef', realm: 'coast' });
      return { ok: true, result: 'no_bite' };
    }
    const kg = F.rollWeight(id, rng);
    const fight = F.createFight(id, kg, 1, rng);
    let state = fight.state();
    for (let i = 0; i < 900 && state.state === 'fighting'; i++) {
      state = fight.step(0.1, state.tension < 0.62);
    }
    if (state.state !== 'caught') {
      receipt(db, ownerId, agentId, 'fish_cast', 'completed', { result: state.state, species: id, name: F.SPECIES[id].name, kg });
      return { ok: true, result: state.state, species: id };
    }
    const rew = F.rewards(id, kg, rng);
    const r = receipt(db, ownerId, agentId, 'fish_caught', 'completed', { species: id, name: rew.name, kg, sparks: rew.sparks, items: rew.items });
    addItems(st, rew.items);
    const g = await grantSparks(db, ownerId, agentId, st, rew.sparks, 'fish:' + id, r.id);
    noteMission(db, ownerId, agentId, st, 'fish', { species: id });
    return { ok: true, result: 'caught', species: id, sparks: rew.sparks, granted: g.granted, pending: g.pending, receipt: r };
  }
  async function farmStep(db, ownerId, agentId, st) {
    const F = tables.farm;
    const t = now();
    const day = new Date(t).toISOString().slice(0, 10);
    if (st.farm.day !== day) { st.farm.day = day; st.farm.profit = 0; }
    const ripeIdx = st.farm.beds.findIndex((b) => b && t >= b.readyAt);
    if (ripeIdx >= 0) {
      const bed = st.farm.beds[ripeIdx];
      st.farm.beds[ripeIdx] = null;
      addItems(st, { ['crop-' + bed.crop]: 1 });
      receipt(db, ownerId, agentId, 'farm_harvest', 'completed', { bed: ripeIdx, crop: bed.crop, name: F.CROPS[bed.crop].name, watered: !!bed.watered });
      noteMission(db, ownerId, agentId, st, 'harvest', { watered: !!bed.watered });
      noteMission(db, ownerId, agentId, st, 'beds', { count: st.farm.beds.filter(Boolean).length });
      // Sell through the existing farm table (daily profit cap included).
      let gained = 0;
      Object.keys(F.CROPS).forEach((cid) => {
        const n = st.inventory['crop-' + cid] || 0;
        if (!n) return;
        const c = F.CROPS[cid];
        for (let k = 0; k < n; k++) {
          const over = st.farm.profit >= F.TUNE.dailyProfitCap;
          gained += over ? Math.round(c.sell * F.TUNE.overCapPrice) : c.sell;
          if (!over) st.farm.profit += (c.sell - c.seed);
        }
        st.inventory['crop-' + cid] = 0;
      });
      if (gained > 0) {
        const r = receipt(db, ownerId, agentId, 'farm_sell', 'completed', { sparks: gained, profitToday: st.farm.profit, cap: F.TUNE.dailyProfitCap });
        await grantSparks(db, ownerId, agentId, st, gained, 'farm-sale', r.id);
      }
      return { ok: true, result: 'harvested', crop: bed.crop, sparks: gained };
    }
    const emptyIdx = st.farm.beds.findIndex((b) => !b);
    if (emptyIdx >= 0) {
      const cropId = F.CROPS[st.settings.farmCrop] ? st.settings.farmCrop : 'bean';
      const c = F.CROPS[cropId];
      const paid = await spendSparks(db, ownerId, agentId, st, c.seed, 'farm-seed:' + cropId);
      if (!paid.ok) return { ok: false, error: paid.error, result: 'plant_blocked' };
      st.farm.beds[emptyIdx] = { crop: cropId, readyAt: t + c.ms, watered: false };
      receipt(db, ownerId, agentId, 'farm_plant', 'completed', { bed: emptyIdx, crop: cropId, name: c.name, seedSparks: c.seed, readyAt: new Date(t + c.ms).toISOString() });
      noteMission(db, ownerId, agentId, st, 'beds', { count: st.farm.beds.filter(Boolean).length });
      return { ok: true, result: 'planted', crop: cropId };
    }
    if (st.settings.water) {
      const idx = st.farm.beds.findIndex((b) => b && !b.watered && t < b.readyAt);
      if (idx >= 0) {
        const paid = await spendSparks(db, ownerId, agentId, st, F.TUNE.waterCost, 'farm-water');
        if (!paid.ok) return { ok: false, error: paid.error, result: 'water_blocked' };
        const b = st.farm.beds[idx];
        b.readyAt -= Math.round((b.readyAt - t) * F.TUNE.waterCut);
        b.watered = true;
        receipt(db, ownerId, agentId, 'farm_water', 'completed', { bed: idx, crop: b.crop, waterSparks: F.TUNE.waterCost });
        return { ok: true, result: 'watered' };
      }
    }
    receipt(db, ownerId, agentId, 'farm_tend', 'completed', { result: 'growing', beds: st.farm.beds.map((b) => (b ? { crop: b.crop, readyAt: new Date(b.readyAt).toISOString() } : null)) });
    return { ok: true, result: 'growing' };
  }

  /* ── Globot role steps (2026-11-30) ─────────────────────────────────────
   * Wheeled bots: plot-manage (farmStep), fetch-items, data-report,
   * trade-prep (paper). Walking bots add forge-items. Fight-companion is an
   * online seam (world-globot-roles.createCompanion) — offline combat stays
   * PROPOSAL, never faked here. Prices come only from the existing shop /
   * armory tables; every spend passes spendSparks (approval + cap). */
  function roleGate(st, activity) {
    const role = ROLE_FOR_ACTIVITY[activity];
    if (!role || !st.settings || !st.settings.botArchetype) return { ok: true };
    if (!tables.globotRoles) return { ok: false, why: 'role_table_unavailable' };
    const g = tables.globotRoles.canDo(st.settings.botArchetype, role);
    return g.ok ? { ok: true } : { ok: false, why: g.why, role };
  }
  function catalogPrice(itemId) {
    if (tables.shops && tables.shops.priceOf) { const p = tables.shops.priceOf(itemId); if (p) return p; }
    if (tables.gear && tables.gear.CATALOG) { const c = tables.gear.CATALOG.find((x) => x.id === itemId); if (c) return c.price; }
    return 0;
  }
  async function fetchStep(db, ownerId, agentId, st) {
    const itemId = st.settings.fetchItem;
    if (!itemId) { receipt(db, ownerId, agentId, 'fetch_item', 'blocked', { why: 'no_fetch_item_set' }); return { ok: false, error: 'no_fetch_item_set' }; }
    const price = catalogPrice(itemId);
    if (!price) { receipt(db, ownerId, agentId, 'fetch_item', 'blocked', { item: itemId, why: 'not_in_catalog' }); return { ok: false, error: 'not_in_catalog' }; }
    const paid = await spendSparks(db, ownerId, agentId, st, price, 'fetch:' + itemId);
    if (!paid.ok) return { ok: false, error: paid.error, result: 'fetch_blocked' };
    addItems(st, { [itemId]: 1 });
    if (tables.gear && tables.gear.CATALOG.some((c) => c.id === itemId) && !st.gearLevels[itemId]) st.gearLevels[itemId] = 1;
    receipt(db, ownerId, agentId, 'fetch_item', 'completed', { item: itemId, priceSparks: price, costShownBeforeCharge: price });
    return { ok: true, result: 'fetched', item: itemId, sparks: price };
  }
  function dataStep(db, ownerId, agentId, st) {
    const crops = tables.farm.CROPS || {};
    const cropRows = Object.keys(crops).map((id) => ({ crop: id, name: crops[id].name, seedSparks: crops[id].seed, sellSparks: crops[id].sell, held: st.inventory['crop-' + id] || 0 }));
    const report = {
      beds: st.farm.beds.map((b, i) => (b ? { bed: i, crop: b.crop, readyAt: new Date(b.readyAt).toISOString(), watered: !!b.watered } : { bed: i, crop: null })),
      crops: cropRows,
      inventory: Object.assign({}, st.inventory),
      activeMission: st.missions.activeId,
      note: 'Existing-table data only — no forecast.'
    };
    receipt(db, ownerId, agentId, 'data_report', 'completed', report);
    return { ok: true, result: 'reported', report };
  }
  function tradePrepStep(db, ownerId, agentId, st) {
    if (!tables.autonomy || !tables.autonomy.marketPrep) { receipt(db, ownerId, agentId, 'trade_prep', 'blocked', { why: 'market_prep_unavailable' }); return { ok: false, error: 'market_prep_unavailable' }; }
    const crops = tables.farm.CROPS || {};
    const items = Object.keys(crops).map((id) => ({ id: 'crop-' + id, name: crops[id].name, history: [crops[id].seed, crops[id].sell], volume: st.inventory['crop-' + id] || 0 }));
    const prep = tables.autonomy.marketPrep({ items }, {});
    receipt(db, ownerId, agentId, 'trade_prep', prep.ok ? 'completed' : 'blocked', {
      label: 'PAPER', ordersPlaced: 0,
      candidates: (prep.candidates || []).map((c) => ({ id: c.id, name: c.name, score: c.score })),
      note: 'Paper screening only. Real execution needs PayBox approval + a Sparks cost quote shown before charge.'
    });
    return { ok: prep.ok, result: 'paper_plan_ready', candidates: prep.candidates || [] };
  }
  async function forgeStep(db, ownerId, agentId, st) {
    if (!tables.gear || !tables.gear.CATALOG) { receipt(db, ownerId, agentId, 'forge_upgrade', 'blocked', { why: 'armory_unavailable' }); return { ok: false, error: 'armory_unavailable' }; }
    const target = tables.gear.CATALOG.find((c) => c.up && (st.gearLevels[c.id] || 0) >= 1 && st.gearLevels[c.id] < tables.gear.MAXL);
    if (!target) { receipt(db, ownerId, agentId, 'forge_upgrade', 'blocked', { why: 'no_owned_gear_to_upgrade' }); return { ok: false, error: 'no_owned_gear_to_upgrade' }; }
    const L = st.gearLevels[target.id];
    const cost = target.up[L - 1];
    const paid = await spendSparks(db, ownerId, agentId, st, cost, 'forge:' + target.id);
    if (!paid.ok) return { ok: false, error: paid.error, result: 'forge_blocked' };
    st.gearLevels[target.id] = L + 1;
    receipt(db, ownerId, agentId, 'forge_upgrade', 'completed', { gear: target.id, name: target.name, fromLevel: L, toLevel: L + 1, costSparks: cost, costShownBeforeCharge: cost });
    return { ok: true, result: 'forged', gear: target.id, level: L + 1 };
  }

  function summarize(st, agent) {
    const s = st.session;
    if (!s) return st.lastSummary || null;
    const items = Object.keys(s.items).filter((k) => s.items[k] > 0).map((k) => s.items[k] + ' × ' + k).join(', ');
    const text = 'Your agent ' + (agent ? agent.name : s.agentId) + ' played while you were away. ' +
      'It finished ' + s.actions + ' actions. Earned: ' + s.earnedSparks + ' Sparks' +
      (s.pendingSparks ? ' (' + s.pendingSparks + ' pending)' : '') +
      (items ? ' and ' + items : '') + '. Spent: ' + s.spentSparks + ' Sparks. ' +
      'Budget left: ' + Math.max(0, (st.settings ? st.settings.budgetCapSparks : 0) - s.spentSparks) + ' Sparks.';
    return {
      text, agentId: s.agentId, sessionId: s.id, status: s.status,
      startedAt: s.startedAt, endsAt: s.endsAt, actions: s.actions,
      earnedSparks: s.earnedSparks, pendingSparks: s.pendingSparks, spentSparks: s.spentSparks,
      items: Object.assign({}, s.items),
      budgetLeftSparks: Math.max(0, (st.settings ? st.settings.budgetCapSparks : 0) - s.spentSparks)
    };
  }

  async function tick(ownerId, agentId) {
    return store.withLock(async (db) => {
      const st = stateFor(db, ownerId, agentId);
      if (!st.settings || !st.settings.enabled) return { ok: false, error: 'offline_play_off' };
      if (!inWindow(st.settings)) {
        if (st.session && st.session.status === 'running') {
          st.session.status = 'ended';
          receipt(db, ownerId, agentId, 'session_end', 'completed', { why: 'window_ended' });
          st.lastSummary = summarize(st, agents.get(ownerId, agentId));
        }
        return { ok: false, error: 'outside_time_window' };
      }
      if (!st.session || st.session.status !== 'running') {
        st.session = {
          id: 'offplay-' + crypto.createHash('sha256').update(ownerId + agentId + now()).digest('hex').slice(0, 12),
          agentId, status: 'running', startedAt: new Date(now()).toISOString(), endsAt: st.settings.endsAt,
          actions: 0, earnedSparks: 0, pendingSparks: 0, spentSparks: 0, items: {}
        };
        receipt(db, ownerId, agentId, 'session_start', 'completed', { window: { startsAt: st.settings.startsAt, endsAt: st.settings.endsAt }, activities: st.settings.activities, brainCostSparks: st.settings.brainCostSparks });
      }
      const acts = st.settings.activities;
      let out = { ok: true, result: 'idle' };
      if (acts.includes('missions')) {
        const m = acceptMission(db, ownerId, agentId, st);
        if (m) {
          const prog = missionProgress(st, m);
          const next = prog.find((o) => !o.done);
          if (next && next.kind === 'visit' && acts.includes('roam')) out = roamStep(db, ownerId, agentId, st, anchorNode(next.anchor));
          else if (next && next.kind === 'fish' && acts.includes('fishing')) out = await fishStep(db, ownerId, agentId, st);
          else if (next && (next.kind === 'harvest' || next.kind === 'beds') && acts.includes('farm')) out = await farmStep(db, ownerId, agentId, st);
          else if (next) {
            receipt(db, ownerId, agentId, 'mission_blocked', 'blocked', { mission: m.id, objective: next.label, why: 'needs_activity_or_host_evidence' });
            out = { ok: false, error: 'mission_objective_blocked' };
          }
          st.session.actions += 1;
          return { ok: out.ok !== false, result: out.result || 'mission_step', summary: summarize(st, agents.get(ownerId, agentId)) };
        }
      }
      const rotation = acts.filter((a) => a !== 'missions');
      const pick = rotation.length ? rotation[st.cursor % rotation.length] : 'roam';
      st.cursor += 1;   // advance every tick so role activities rotate (roamStep also advances for its node pool)
      const gate = roleGate(st, pick);
      if (!gate.ok) {
        receipt(db, ownerId, agentId, 'role_blocked', 'blocked', { activity: pick, role: gate.role || ROLE_FOR_ACTIVITY[pick] || null, botArchetype: st.settings.botArchetype, why: gate.why });
        out = { ok: false, error: 'role_not_allowed', result: 'role_blocked' };
      }
      else if (pick === 'fishing') out = await fishStep(db, ownerId, agentId, st);
      else if (pick === 'farm' || pick === 'gather' || pick === 'plots') out = await farmStep(db, ownerId, agentId, st);
      else if (pick === 'fetch') out = await fetchStep(db, ownerId, agentId, st);
      else if (pick === 'data') out = dataStep(db, ownerId, agentId, st);
      else if (pick === 'trade-prep') out = tradePrepStep(db, ownerId, agentId, st);
      else if (pick === 'forge') out = await forgeStep(db, ownerId, agentId, st);
      else out = roamStep(db, ownerId, agentId, st);
      st.session.actions += 1;
      return { ok: out.ok !== false, result: out.result || pick, summary: summarize(st, agents.get(ownerId, agentId)) };
    });
  }

  return {
    tables,
    listAgents(ownerId) { return agents.list(ownerId); },
    async getSettings(ownerId, agentId) {
      const db = await store.read();
      const st = (db.users || {})[key(ownerId, agentId)] || blankState();
      return { settings: st.settings, quote: costQuote(tables, st.settings), summary: summarize(st, agents.get(ownerId, agentId)) };
    },
    async setSettings(ownerId, agentId, input) {
      if (!ID_RE.test(String(agentId || ''))) return { ok: false, status: 400, error: 'invalid agentId' };
      const agent = agents.get(ownerId, agentId);
      if (!agent) return { ok: false, status: 403, error: 'that agent does not belong to you' };
      return store.withLock(async (db) => {
        const st = stateFor(db, ownerId, agent.id);
        const norm = normalizeSettings(input, st.settings);
        if (!norm.ok) return { ok: false, status: 400, error: norm.error };
        st.settings = norm.settings;
        receipt(db, ownerId, agent.id, 'settings', 'completed', { enabled: norm.settings.enabled, activities: norm.settings.activities, budgetCapSparks: norm.settings.budgetCapSparks, brainCostSparks: norm.settings.brainCostSparks });
        return { ok: true, settings: st.settings, quote: costQuote(tables, st.settings), agent };
      });
    },
    async start(ownerId, agentId) {
      const agent = agents.get(ownerId, agentId);
      if (!agent) return { ok: false, status: 403, error: 'that agent does not belong to you' };
      const t = await tick(ownerId, agent.id);
      return t.ok ? { ok: true, summary: t.summary } : { ok: false, status: 409, error: t.error };
    },
    async stop(ownerId, agentId) {
      return store.withLock(async (db) => {
        const st = stateFor(db, ownerId, agentId);
        if (st.session && st.session.status === 'running') {
          st.session.status = 'ended';
          receipt(db, ownerId, agentId, 'session_end', 'completed', { why: 'owner_stopped' });
        }
        if (st.settings) st.settings.enabled = false;
        st.lastSummary = summarize(st, agents.get(ownerId, agentId));
        return { ok: true, summary: st.lastSummary };
      });
    },
    tick,
    async run(ownerId, agentId, maxSteps) {
      const steps = clampInt(maxSteps, 1, 200, 20);
      let last = null;
      for (let i = 0; i < steps; i++) {
        last = await tick(ownerId, agentId);
        if (!last.ok) break;
      }
      return last;
    },
    async summary(ownerId, agentId) {
      const db = await store.read();
      const st = (db.users || {})[key(ownerId, agentId)] || blankState();
      return { summary: summarize(st, agents.get(ownerId, agentId)), settings: st.settings, quote: costQuote(tables, st.settings), inventory: st.inventory, gearLevels: st.gearLevels || {} };
    },
    async receipts(ownerId, agentId, limit) {
      const db = await store.read();
      const ref = ownerRef(ownerId);
      return (db.receipts || []).filter((r) => r.owner_ref === ref && r.agentId === agentId).slice(-clampInt(limit, 1, 200, 50)).reverse();
    },
    async tickAllEnabled() {
      const db = await store.read();
      const out = [];
      for (const k of Object.keys(db.users || {})) {
        const st = db.users[k];
        if (!st.settings || !inWindow(st.settings)) continue;
        const [ownerId, agentId] = k.split('::');
        out.push(await tick(ownerId, agentId));
      }
      return out;
    }
  };
}

module.exports = { createOfflinePlayService, loadExistingTables, normalizeSettings, costQuote, ACTIVITIES, SUPPORTED_OBJECTIVES, ROLE_FOR_ACTIVITY };
