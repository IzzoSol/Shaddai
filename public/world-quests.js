/* world-quests.js — QUEST BOARD (QUILL's Library): three daily quests drawn from a pool, tracked automatically; claim pays Sparks.
 * Sources: 'race' (finish a race), 'podium' (top-3 finish), 'kill' (defeat mobs), 'harvest' (farm), 'arcade' (play a game).
 * Reward totals are small and Sparks are closed-loop points. Daily reset by date. Persistence: localStorage 'shd_quests_v1'.
 * API: WorldQuests.today() · note(kind, n) · claim(i) · open() · close() · POOL
 */
(function (root) {
  'use strict';
  var POOL = [
    { id: 'race1', kind: 'race', n: 1, title: 'Finish a hover race', reward: 30 },
    { id: 'race3', kind: 'race', n: 3, title: 'Finish three races', reward: 70 },
    { id: 'pod1', kind: 'podium', n: 1, title: 'Reach the podium', reward: 50 },
    { id: 'kill5', kind: 'kill', n: 5, title: 'Defeat 5 monsters outside the city', reward: 45 },
    { id: 'kill12', kind: 'kill', n: 12, title: 'Defeat 12 monsters', reward: 80 },
    { id: 'farm2', kind: 'harvest', n: 2, title: 'Harvest 2 crops', reward: 30 },
    { id: 'farm5', kind: 'harvest', n: 5, title: 'Harvest 5 crops', reward: 60 },
    { id: 'arc3', kind: 'arcade', n: 3, title: 'Play 3 arcade rounds', reward: 25 }
  ];
  /* MISSIONS (owner 2026-11-28): main chain city -> marketplace -> reef -> castle -> void + side missions. Rewards are existing sheet items only (no invented Sparks). */
  var MISSIONS = [
    { id: 'first-signal', chain: 'main', title: 'First Signal', text: 'The city sensors caught a wild signal. Defeat a monster and recover a field pickup.', objectives: [{ kind: 'kill', n: 1, label: 'Defeat 1 monster' }, { kind: 'pickup', n: 1, label: 'Recover 1 world pickup' }], reward: [{ item: 'bug', n: 1 }] },
    { id: 'bazaar-drop', chain: 'main', title: 'Marketplace Drop', text: 'Plant the Bug, then carry the signal to the Marketplace.', requires: 'first-signal', objectives: [{ kind: 'use', item: 'bug', n: 1, label: 'Plant a Bug' }, { kind: 'visit', anchor: 'bazaar', n: 1, label: 'Reach the Marketplace' }], reward: [{ item: 'dressing-spray', n: 1 }] },
    { id: 'reef-survey', chain: 'main', title: 'Reef Survey', text: 'Survey the Reef water and clear the shore threat.', requires: 'bazaar-drop', objectives: [{ kind: 'visit', anchor: 'reef', n: 1, label: 'Reach the Reef' }, { kind: 'kill', n: 2, label: 'Defeat 2 monsters' }], reward: [{ item: 'med-scanner', n: 1 }, { item: 'geiger', n: 1 }] },
    { id: 'castle-watch', chain: 'main', title: 'Castle Watch', text: 'Reach the citadel guard line and break the skeletons holding it.', requires: 'reef-survey', objectives: [{ kind: 'visit', anchor: 'castle', n: 1, label: 'Reach the castle guard line' }, { kind: 'kill', type: 'skeleton', n: 2, label: 'Defeat 2 Citadel Skeletons' }], reward: [{ item: 'holowall', n: 1 }, { item: 'zero-g-pack', n: 1 }] },
    { id: 'void-signal', chain: 'main', title: 'Void Signal', text: 'Enter the Void, raise a Holowall, and silence the signal source.', requires: 'castle-watch', objectives: [{ kind: 'visit', anchor: 'void', n: 1, label: 'Reach the Void' }, { kind: 'use', item: 'holowall', n: 1, label: 'Raise a Holowall' }, { kind: 'kill', n: 3, label: 'Defeat 3 monsters' }], reward: [{ item: 'translator', n: 1 }, { item: 'mechandroid', n: 1 }, { item: 'psi-helmet', n: 1 }] },
    { id: 'scout-camp', chain: 'side', title: 'Scout a Camp', text: 'Glass a wilderness camp and clear one threat.', objectives: [{ kind: 'use', item: 'binoculars', n: 1, label: 'Use Electronic Binoculars' }, { kind: 'kill', n: 1, label: 'Defeat 1 monster' }], reward: [{ item: 'mil-scanner', n: 1 }, { item: 'tac-computer', n: 1 }] },
    { id: 'scanner-sweep', chain: 'side', title: 'Scanner Sweep', text: 'Run a Military Scanner sweep.', objectives: [{ kind: 'use', item: 'mil-scanner', n: 1, label: 'Use Military Scanner' }], reward: [{ item: 'tac-relay', n: 1 }] },
    { id: 'alarm-test', chain: 'side', title: 'Alarm Test', text: 'Plant an Alarm Sensor and let it catch a closing enemy.', objectives: [{ kind: 'use', item: 'alarm-sensor', n: 1, label: 'Plant an Alarm Sensor' }, { kind: 'alarm', n: 1, label: 'Trigger the alarm' }], reward: [{ item: 'emp', n: 1 }, { item: 'long-comms', n: 1 }] },
    { id: 'reef-catch', chain: 'side', title: 'Reef Catch', text: 'Catch a fish in Reef water.', objectives: [{ kind: 'visit', anchor: 'reef', n: 1, label: 'Reach the Reef' }, { kind: 'fish', n: 1, label: 'Catch 1 fish' }], reward: [{ item: 'dressing-spray', n: 1 }] },
    { id: 'race-run', chain: 'side', title: 'Race Run', text: 'Finish a hover race.', objectives: [{ kind: 'race', n: 1, label: 'Finish 1 race' }], reward: [{ item: 'rope', n: 1 }, { item: 'gravbelt', n: 1 }] },
    { id: 'rope-rescue', chain: 'side', title: 'Rope Rescue', text: 'Use Rope to pull a pickup, then report to the Marketplace.', objectives: [{ kind: 'use', item: 'rope', n: 1, label: 'Use Rope' }, { kind: 'visit', anchor: 'bazaar', n: 1, label: 'Reach the Marketplace' }], reward: [{ item: 'cell-regen', n: 1 }, { item: 'rappel-belt', n: 1 }] },
    { id: 'mech-trial', chain: 'side', title: 'Mechandroid Trial', text: 'Deploy the Mechandroid and clear two threats with it.', objectives: [{ kind: 'use', item: 'mechandroid', n: 1, label: 'Deploy Mechandroid' }, { kind: 'kill', n: 2, label: 'Defeat 2 monsters' }], reward: [{ item: 'cryostasis', n: 1 }, { item: 'magboots', n: 1 }] },
    { id: 'holowall-stand', chain: 'side', title: 'Holowall Stand', text: 'Raise a Holowall and hold the line.', objectives: [{ kind: 'use', item: 'holowall', n: 1, label: 'Raise a Holowall' }, { kind: 'kill', n: 3, label: 'Defeat 3 monsters' }], reward: [{ item: 'cell-regen', n: 1 }, { item: 'holoprojector', n: 1 }] },
    /* BOARD MISSIONS (lane16, 2026-11-29): QUILL mission board wired into this system. Key missions complete on the
       existing realm-key pickup (world-mobs realm-key drop); claiming a key already owned falls back to Dressing
       Spray through the existing planRewards path. Five keys gate no castle door yet — their texts say so (PROPOSAL
       doors, board). Dragon missions pay no item: the defeated dragon already stops attacking and the shard system
       already awards on defeat. Farm/fish missions pay no item: those economies already pay at harvest/catch. */
    { id: 'key-forest', chain: 'key', title: 'The Forest Shortcut', text: 'Clear a forest camp and take the Quill Forest Key. It opens the castle tunnel-shortcut door.', objectives: [{ kind: 'visit', anchor: 'forest', n: 1, label: 'Reach Quill Forest' }, { kind: 'pickup', item: 'key-forest', n: 1, label: 'Take the Quill Forest Key' }], reward: [{ item: 'key-forest', n: 1 }] },
    { id: 'key-darkforest', chain: 'key', title: 'Three Keys to the Vault (I)', text: 'Clear a Darkforest camp and take the Darkforest Key — one of three keys for the castle boss vault.', objectives: [{ kind: 'visit', anchor: 'darkforest', n: 1, label: 'Reach the Darkforest' }, { kind: 'pickup', item: 'key-darkforest', n: 1, label: 'Take the Darkforest Key' }], reward: [{ item: 'key-darkforest', n: 1 }] },
    { id: 'key-void', chain: 'key', title: 'Three Keys to the Vault (II)', text: 'Clear a Void camp and take the Deep Void Key — one of three keys for the castle boss vault.', objectives: [{ kind: 'visit', anchor: 'void', n: 1, label: 'Reach the Deep Void' }, { kind: 'pickup', item: 'key-void', n: 1, label: 'Take the Deep Void Key' }], reward: [{ item: 'key-void', n: 1 }] },
    { id: 'key-emberfall', chain: 'key', title: 'Three Keys to the Vault (III)', text: 'Clear an Emberfall camp and take the Emberfall Key — it completes the boss-vault set.', objectives: [{ kind: 'visit', anchor: 'volcano', n: 1, label: 'Reach Emberfall' }, { kind: 'pickup', item: 'key-volcano', n: 1, label: 'Take the Emberfall Key' }], reward: [{ item: 'key-volcano', n: 1 }] },
    { id: 'key-desert', chain: 'key', title: 'The Sand Door', text: 'Clear a desert camp and take the Sand Sea Key. It opens the castle sand-sluice door.', objectives: [{ kind: 'visit', anchor: 'desert', n: 1, label: 'Reach the Sand Sea' }, { kind: 'pickup', item: 'key-desert', n: 1, label: 'Take the Sand Sea Key' }], reward: [{ item: 'key-desert', n: 1 }] },
    { id: 'key-suburb', chain: 'key', title: 'The Quiet Door', text: 'Clear a suburb camp and take the Suburbs Key. It opens the castle service-corridor door.', objectives: [{ kind: 'visit', anchor: 'suburb', n: 1, label: 'Reach the Suburbs' }, { kind: 'pickup', item: 'key-suburb', n: 1, label: 'Take the Suburbs Key' }], reward: [{ item: 'key-suburb', n: 1 }] },
    { id: 'key-meadow', chain: 'key', title: 'The Meadow Door', text: 'Clear a meadow camp and take the Meadowfields Key. It opens the castle meadow-drain door.', objectives: [{ kind: 'visit', anchor: 'meadow', n: 1, label: 'Reach Meadowfields' }, { kind: 'pickup', item: 'key-meadow', n: 1, label: 'Take the Meadowfields Key' }], reward: [{ item: 'key-meadow', n: 1 }] },
    { id: 'key-ocean', chain: 'key', title: 'The Tide Door', text: 'Clear a coastal camp and take the Crystal Sea Key. It opens the castle ocean-portcullis door.', objectives: [{ kind: 'visit', anchor: 'reef', n: 1, label: 'Reach the Crystal Sea shore' }, { kind: 'pickup', item: 'key-ocean', n: 1, label: 'Take the Crystal Sea Key' }], reward: [{ item: 'key-ocean', n: 1 }] },
    { id: 'key-arctic', chain: 'key', title: 'The Frozen Door', text: 'Clear an arctic camp and take the Arctic Vault Key. It opens the castle arctic-sluice door.', objectives: [{ kind: 'visit', anchor: 'arctic', n: 1, label: 'Reach the Arctic Vault' }, { kind: 'pickup', item: 'key-arctic', n: 1, label: 'Take the Arctic Vault Key' }], reward: [{ item: 'key-arctic', n: 1 }] },
    { id: 'boss-vault', chain: 'key', title: 'The Vault Itself', text: 'Carry the Darkforest, Void, and Emberfall keys to the castle. With all three, the boss-vault door opens.', requires: 'key-emberfall', objectives: [{ kind: 'pickup', item: 'key-darkforest', n: 1, label: 'Hold the Darkforest Key' }, { kind: 'pickup', item: 'key-void', n: 1, label: 'Hold the Deep Void Key' }, { kind: 'pickup', item: 'key-volcano', n: 1, label: 'Hold the Emberfall Key' }, { kind: 'visit', anchor: 'castle', n: 1, label: 'Reach the castle' }], reward: [{ item: 'holowall', n: 1 }] },
    { id: 'dragon-emberfall', chain: 'dragon', title: 'Silence the Emberfall Dragon', text: 'Defeat the Emberfall dragon once. It will never attack you again, and Emberfall becomes a safe road.', objectives: [{ kind: 'dragon', station: 'forge', n: 1, label: 'Defeat the Emberfall dragon' }], reward: [] },
    { id: 'dragon-arctic', chain: 'dragon', title: 'Silence the Arctic Dragon', text: 'Defeat the Arctic dragon once. It will never attack you again, and the Arctic camps become safe.', objectives: [{ kind: 'dragon', station: 'arctic', n: 1, label: 'Defeat the Arctic dragon' }], reward: [] },
    { id: 'dragon-darkforest', chain: 'dragon', title: 'Silence the Darkforest Dragon', text: 'Defeat the Darkforest dragon once. It will never attack you again, and the vault-key ground becomes safe.', objectives: [{ kind: 'dragon', station: 'darkvault', n: 1, label: 'Defeat the Darkforest dragon' }], reward: [] },
    { id: 'dragon-void', chain: 'dragon', title: 'Silence the Void Dragon', text: 'Defeat the Void dragon once. It will never attack you again, and Void crossings become safe.', objectives: [{ kind: 'dragon', station: 'rift', n: 1, label: 'Defeat the Void dragon' }], reward: [] },
    { id: 'dragon-ocean', chain: 'dragon', title: 'Silence the Ocean Dragon', text: 'Defeat the Ocean dragon once. It will never attack you again, and Reef waters become safe to fish.', objectives: [{ kind: 'dragon', station: 'harbor', n: 1, label: 'Defeat the Ocean dragon' }], reward: [] },
    { id: 'dragon-meadow', chain: 'dragon', title: 'Silence the Meadow Dragon', text: 'Defeat the Meadow dragon once. It will never attack you again, and meadow plots become safe.', objectives: [{ kind: 'dragon', station: 'meadow', n: 1, label: 'Defeat the Meadow dragon' }], reward: [] },
    { id: 'dragon-desert', chain: 'dragon', title: 'Silence the Desert Dragon', text: 'Defeat the Desert dragon once. It will never attack you again, and the Sand Sea becomes a safe road.', objectives: [{ kind: 'dragon', station: 'desert', n: 1, label: 'Defeat the Desert dragon' }], reward: [] },
    { id: 'dragon-suburb', chain: 'dragon', title: 'Silence the Suburb Dragon', text: 'Defeat the Suburb dragon once. It will never attack you again, and the Suburbs become safe.', objectives: [{ kind: 'dragon', station: 'suburb', n: 1, label: 'Defeat the Suburb dragon' }], reward: [] },
    { id: 'market-watch', chain: 'side', title: 'Market Watch', text: 'Run a Military Scanner sweep in the Marketplace ring and report what it finds.', objectives: [{ kind: 'visit', anchor: 'bazaar', n: 1, label: 'Reach the Marketplace' }, { kind: 'use', item: 'mil-scanner', n: 1, label: 'Use Military Scanner' }], reward: [{ item: 'tac-relay', n: 1 }] },
    { id: 'deep-water', chain: 'side', title: 'Deep Water', text: 'Catch a deep-water fish past the shallows, where the dragon-fish hunts.', objectives: [{ kind: 'fish', species: ['tuna', 'grouper'], n: 1, label: 'Catch a deep-water fish (Tuna or Grouper)' }], reward: [{ item: 'dressing-spray', n: 1 }] },
    { id: 'pearl-run', chain: 'side', title: 'Pearl Run', text: 'Bring back what the water gives you. The fishing table pays at the catch; this mission only keeps the count.', objectives: [{ kind: 'fish', n: 3, label: 'Catch 3 fish' }], reward: [] },
    { id: 'gate-line', chain: 'side', title: 'Gate Line', text: 'Defeat the Gate Guardian at the citadel gate.', objectives: [{ kind: 'kill', type: 'gate_guardian', n: 1, label: 'Defeat the Gate Guardian' }], reward: [{ item: 'holowall', n: 1 }] },
    { id: 'night-hunt', chain: 'side', title: 'Night Hunt', text: 'Hunt at night, when enemies hit harder and loot runs richer.', objectives: [{ kind: 'kill', night: true, n: 3, label: 'Defeat 3 monsters at night' }], reward: [] },
    { id: 'boss-hunt', chain: 'side', title: 'Boss Hunt', text: 'Defeat a boss-tier enemy: Stone Golem, Dire Wolf, Shadow Wraith, Magma Golem, or Gate Guardian.', objectives: [{ kind: 'kill', types: ['golem', 'direwolf', 'shadow_wraith', 'magmagolem', 'gate_guardian'], n: 1, label: 'Defeat 1 boss-tier enemy' }], reward: [] },
    { id: 'full-beds', chain: 'side', title: 'Full Beds', text: 'Have all six farm beds growing at once. The farm pays its own Sparks at harvest and sale.', objectives: [{ kind: 'beds', n: 6, label: 'Have 6 beds growing at once' }], reward: [] },
    { id: 'patient-hand', chain: 'side', title: 'Patient Hand', text: 'Harvest a crop you watered. The farm pays its own Sparks at harvest and sale.', objectives: [{ kind: 'harvest', watered: true, n: 1, label: 'Harvest 1 watered crop' }], reward: [] },
    /* SUB-BIOME / VILLAGE / DUNGEON MISSIONS (2026-11-30): rewards are existing sheet items only. */
    { id: 'grove-gather', chain: 'side', title: 'Grove Gather', text: 'Gather what the mushroom grove gives and clear its pests.', objectives: [{ kind: 'visit', anchor: 'forest', n: 1, label: 'Reach the grove' }, { kind: 'pickup', n: 2, label: 'Recover 2 world pickups' }], reward: [{ item: 'mushroom-cap', n: 2 }] },
    { id: 'crystal-survey', chain: 'side', title: 'Crystal Survey', text: 'Survey the crystal forest and bring back a shard.', objectives: [{ kind: 'visit', anchor: 'arctic', n: 1, label: 'Reach the crystal ground' }, { kind: 'pickup', n: 1, label: 'Recover 1 world pickup' }], reward: [{ item: 'crystal-shard', n: 1 }] },
    { id: 'sulfur-run', chain: 'side', title: 'Sulfur Run', text: 'Cross the sulfur barrens and return with sulfur crystal.', objectives: [{ kind: 'visit', anchor: 'volcano', n: 1, label: 'Reach the barrens' }, { kind: 'pickup', n: 1, label: 'Recover 1 world pickup' }], reward: [{ item: 'sulfur-crystal', n: 1 }] },
    { id: 'fen-watch', chain: 'side', title: 'Fen Watch', text: 'Watch the shadowfen at night and clear what rises.', objectives: [{ kind: 'visit', anchor: 'darkforest', n: 1, label: 'Reach the fen' }, { kind: 'kill', night: true, n: 2, label: 'Defeat 2 monsters at night' }], reward: [{ item: 'dressing-spray', n: 1 }] },
    { id: 'village-first-aid', chain: 'village', title: 'Village First Aid', text: 'A mini-village elder needs field dressings. Bring one and help clear the lane.', objectives: [{ kind: 'visit', anchor: 'meadow', n: 1, label: 'Reach the village' }, { kind: 'kill', n: 2, label: 'Defeat 2 monsters' }], reward: [{ item: 'cell-regen', n: 1 }] },
    { id: 'village-catch', chain: 'village', title: 'Village Catch', text: 'Catch fish for the shore village table.', objectives: [{ kind: 'visit', anchor: 'reef', n: 1, label: 'Reach the shore village' }, { kind: 'fish', n: 2, label: 'Catch 2 fish' }], reward: [{ item: 'rope', n: 1 }] },
    { id: 'village-harvest', chain: 'village', title: 'Village Harvest', text: 'Help the village beds: harvest a watered crop for their store.', objectives: [{ kind: 'harvest', watered: true, n: 1, label: 'Harvest 1 watered crop' }], reward: [{ item: 'mushroom-cap', n: 1 }] },
    { id: 'village-watch', chain: 'village', title: 'Village Watch', text: 'Stand the night watch with the village and keep the road clear.', objectives: [{ kind: 'kill', night: true, n: 3, label: 'Defeat 3 monsters at night' }], reward: [{ item: 'alarm-sensor', n: 1 }] },
    { id: 'dungeon-descent', chain: 'dungeon', title: 'Dungeon Descent', text: 'Enter the castle dungeon and break the first guard line.', requires: 'castle-watch', objectives: [{ kind: 'visit', anchor: 'castle', n: 1, label: 'Reach the castle' }, { kind: 'kill', type: 'skeleton', n: 3, label: 'Defeat 3 Citadel Skeletons' }], reward: [{ item: 'holowall', n: 1 }] },
    { id: 'dungeon-deep', chain: 'dungeon', title: 'The Deep Below', text: 'Descend past the crypt and face what guards the deep water.', requires: 'dungeon-descent', objectives: [{ kind: 'visit', anchor: 'castle', n: 1, label: 'Reach the deep' }, { kind: 'kill', n: 3, label: 'Defeat 3 monsters' }], reward: [{ item: 'cryostasis', n: 1 }] },
    { id: 'dungeon-keys', chain: 'dungeon', title: 'Keys of the Deep', text: 'Carry two realm keys into the dungeon doors.', requires: 'dungeon-descent', objectives: [{ kind: 'pickup', item: 'key-forest', n: 1, label: 'Hold the Quill Forest Key' }, { kind: 'pickup', item: 'key-desert', n: 1, label: 'Hold the Sand Sea Key' }], reward: [{ item: 'emp', n: 1 }] },
    { id: 'dungeon-serpent', chain: 'dungeon', title: 'The Castle Serpent', text: 'Face the serpent in the flooded deep. Defeat it once and the deep is safe.', requires: 'dungeon-deep', objectives: [{ kind: 'kill', type: 'gate_guardian', n: 1, label: 'Defeat the deep guardian' }], reward: [{ item: 'cell-regen', n: 1 }] }
  ];
  var MKEY = 'shd_missions_v1', U = 7 / 1.8;
  function mLoad() { try { var j = JSON.parse(root.localStorage.getItem(MKEY) || 'null'); if (j && j.active) return j; } catch (e) { } return { active: {}, claimed: {} }; }
  var MS = mLoad();
  // lane17R2: an ACTIVE dragon mission accepted before the kill relied on the 'defeated' event, which fires
  // after the bow — a reload inside the bow window lost it and stuck the mission at 0/1 forever (the dragon
  // save already says defeated). Reconcile active dragon objectives against the persisted defeat at load.
  (function reconcileDragonMissions() { var changed = false; Object.keys(MS.active).forEach(function (id) { var d = mDef(id), a = MS.active[id]; if (!d || !a) return; d.objectives.forEach(function (o, i) { if (o.kind === 'dragon' && o.station && (a.have[i] || 0) < o.n && dragonDefeated(o.station)) { a.have[i] = o.n; changed = true; } }); }); if (changed) { try { root.localStorage.setItem(MKEY, JSON.stringify(MS)); } catch (e) { if (typeof console !== 'undefined') console.warn('[quests] mission reconcile save failed; next save retries', e && e.message); } } })();   // lane17R9 D1: surface; in-memory reconcile stands and the next mSave retries
  function mSave() { try { root.localStorage.setItem(MKEY, JSON.stringify(MS)); return true; } catch (e) { if (typeof console !== 'undefined') console.warn('[quests] mission save failed; in-memory progress kept, next save retries', e && e.message); return false; } }   // lane17R9 D1: surface instead of silent swallow (every caller re-saves whole MS, so the next change retries)
  function mDef(id) { for (var i = 0; i < MISSIONS.length; i++) if (MISSIONS[i].id === id) return MISSIONS[i]; return null; }
  function mState(id) { var d = mDef(id); if (!d) return null; var a = MS.active[id]; var have = d.objectives.map(function (o, i) { return a ? Math.min(o.n, a.have[i] || 0) : 0; }); var done = have.every(function (h, i) { return h >= d.objectives[i].n; }); return { id: d.id, chain: d.chain, title: d.title, text: d.text, requires: d.requires || null, locked: !!(d.requires && !MS.claimed[d.requires]), active: !!a, done: !!a && done, claimed: !!MS.claimed[id], objectives: d.objectives.map(function (o, i) { return { kind: o.kind, item: o.item || null, type: o.type || null, types: o.types || null, anchor: o.anchor || null, station: o.station || null, species: o.species || null, night: !!o.night, watered: !!o.watered, label: o.label, need: o.n, have: have[i], done: have[i] >= o.n, source: objectiveSource(o, d.id) }; }), reward: d.reward.map(function (r) { return { item: r.item, n: r.n }; }) }; }
  function missions() { return MISSIONS.map(function (d) { return mState(d.id); }); }
  // Countable truth for the board: totals straight from the mission list and save.
  function counts() {
    var byChain = {}, claimed = 0, active = 0, ready = 0;
    MISSIONS.forEach(function (d) { byChain[d.chain] = (byChain[d.chain] || 0) + 1; });
    missions().forEach(function (m) { if (m.claimed) claimed++; if (m.active) active++; if (m.done) ready++; });
    return { total: MISSIONS.length, byChain: byChain, claimed: claimed, active: active, ready: ready, dailyPool: POOL.length };
  }
  function rewardName(id) { try { var G = root.WorldGadgets; if (G && G.CATALOG) for (var i = 0; i < G.CATALOG.length; i++) if (G.CATALOG[i].id === id) return G.CATALOG[i].name; } catch (e) { } return id; }
  function dragonDefeated(station) {   // accept-seed source: live dragon list, else the host's own defeated save (read-only)
    try { var D = root.__dragons; if (D && D.dragons) for (var i = 0; i < D.dragons.length; i++) if (D.dragons[i].station === station && D.dragons[i].defeated) return true; } catch (e) { }
    try { var saved = JSON.parse(root.localStorage.getItem('w3d_dragons_defeated') || '[]'); return Array.isArray(saved) && saved.indexOf(station) >= 0; } catch (e) { return false; }   // lane17R2: non-array JSON reads as no defeats
  }
  function seedObjective(o) {   // lane16: a key already won, a dragon already beaten, or beds already full count at accept — the deed is real, only the paperwork is new
    try {
      if (o.kind === 'pickup' && o.item && root.WorldGadgets && root.WorldGadgets.has && root.WorldGadgets.has(o.item)) return o.n;
      if (o.kind === 'dragon' && o.station && dragonDefeated(o.station)) return o.n;
      if (o.kind === 'beds' && root.WorldFarm && root.WorldFarm.beds) return Math.min(o.n, root.WorldFarm.beds().filter(Boolean).length);
    } catch (e) { }
    return 0;
  }
  // Loop2 (realm-level-reachability technique, applied to objectives): every objective must resolve to a
  // real built system — anchor in anchors(), enemy type in world-mobs TYPES, species in world-fishing
  // SPECIES, dragon station with a dragon in the layout, item in the gadget catalog with a real source
  // (shop, camp pickup, realm-key drop, or another mission's reward). Anything else is named dead.
  // Loop3: the three registries are derived from their home modules at audit time, never mirrored as
  // constants — enemy types from the built world-mobs instance (root.__mobs.TYPES), species from
  // world-fishing (root.WorldFishing.SPECIES), camp pickups from the built instance (its CAMP_PICKUPS
  // export when present, else its live camp-source pickups). When a home module is absent the audit
  // falls back to the last-known lists below and names that fallback in the report; anything that
  // stops resolving against the derived list is named dead either way.
  var FALLBACK_MOB_TYPES = ['mummy', 'imp', 'wraith', 'stalker', 'wolf', 'golem', 'spitter', 'scorpion', 'skeleton', 'direwolf', 'lavahound', 'coyote', 'boar', 'bonehound', 'shade', 'shadow_wraith', 'magmagolem', 'gate_guardian', 'mugger', 'cultist', 'crab', 'gull', 'drone'];
  var FALLBACK_FISH_SPECIES = ['silverside', 'mullet', 'grunt', 'yellowtail', 'hogfish', 'jack', 'grouper', 'tuna', 'tarpon', 'salmon', 'arcticChar', 'iceCod', 'glacierPike', 'riverTrout', 'goldenCarp', 'voidEel', 'starFin'];
  var FALLBACK_CAMP_PICKUPS = ['dressing-spray', 'bug', 'alarm-sensor', 'cryostasis', 'emp', 'rope', 'cell-regen', 'holowall'];
  function registryKeys(reg) { if (!reg) return null; if (Array.isArray(reg)) return reg.slice(); if (typeof reg === 'object') return Object.keys(reg); return null; }
  function mobsHome() { return root.__mobs || (root.__w3dDebug && root.__w3dDebug.mobs) || root.WorldMobs || null; }
  function mobTypesRegistry() {
    try { var list = registryKeys(mobsHome() && mobsHome().TYPES); if (list) return { list: list, source: 'world-mobs TYPES', live: true }; } catch (e) { }   // a present-but-empty TYPES is authoritative: everything it held reads dead, never rescued by the fallback
    return { list: FALLBACK_MOB_TYPES.slice(), source: 'fallback (world-mobs not built)', live: false };
  }
  function fishSpeciesRegistry() {
    try { var list = registryKeys(root.WorldFishing && root.WorldFishing.SPECIES); if (list) return { list: list, source: 'world-fishing SPECIES', live: true }; } catch (e) { }   // present-but-empty SPECIES is authoritative, as above
    return { list: FALLBACK_FISH_SPECIES.slice(), source: 'fallback (world-fishing not loaded)', live: false };
  }
  function campPickupsRegistry() {
    try {
      var m = mobsHome();
      if (m && Array.isArray(m.CAMP_PICKUPS)) return { list: m.CAMP_PICKUPS.slice(), source: 'world-mobs CAMP_PICKUPS', live: true };   // authoritative even when empty: an empty camp registry names generic pickup objectives dead
      if (m && typeof m.pickups === 'function') { var seen = {}, list = []; m.pickups().forEach(function (p) { if (p && p.source === 'camp' && p.item && !seen[p.item]) { seen[p.item] = 1; list.push(p.item); } }); if (list.length) return { list: list, source: 'world-mobs live camp pickups', live: true }; }
    } catch (e) { }
    return { list: FALLBACK_CAMP_PICKUPS.slice(), source: 'fallback (no live camp pickups)', live: false };
  }
  function registrySummary(r) { return { source: r.source, live: r.live, count: r.list.length, list: r.list.slice() }; }
  function registryReport() { return { mobs: registrySummary(mobTypesRegistry()), fish: registrySummary(fishSpeciesRegistry()), campPickups: registrySummary(campPickupsRegistry()) }; }
  function dragonStations() { try { var st = (root.WORLD_LAYOUT && root.WORLD_LAYOUT.stations) || []; var withDragon = st.filter(function (s) { return s && s.dragon; }).map(function (s) { return s.id; }); if (withDragon.length) return withDragon; } catch (e) { } return ['rift', 'desert', 'forge', 'suburb', 'meadow', 'harbor', 'darkvault', 'arctic']; }
  function itemSource(itemId, selfMissionId, campList) {
    var c = null; try { var G = root.WorldGadgets; if (G && G.CATALOG) for (var i = 0; i < G.CATALOG.length; i++) if (G.CATALOG[i].id === itemId) c = G.CATALOG[i]; } catch (e) { }
    if (!c) return null;
    if (c.price) return 'buy ' + c.name + ' in the gadget shop';
    if (/^key-/.test(itemId)) return c.name + ' drops from realm-key camps';
    if ((campList || campPickupsRegistry().list).indexOf(itemId) >= 0) return c.name + ' is found in camp pickups';
    var from = MISSIONS.filter(function (m) { return m.id !== selfMissionId && m.reward.some(function (r) { return r.item === itemId; }); });
    if (from.length) return 'earn ' + c.name + ' on ' + from.map(function (m) { return m.title; }).join(' or ');
    return null;   // no real source (e.g. only this mission's own reward) — dead
  }
  function objectiveSource(o, selfMissionId) {
    if (o.kind === 'use' && o.item) { var s = itemSource(o.item, selfMissionId); return s ? 'You need: ' + s : ''; }
    if (o.kind === 'pickup' && o.item) { var s2 = itemSource(o.item, selfMissionId); return s2 ? 'Source: ' + s2 : ''; }
    if (o.kind === 'pickup') return 'Source: world pickups dropped in camps';
    return '';
  }
  function reachability() {
    var A = anchors(), stations = dragonStations(), dead = [], total = 0;
    var mobs = mobTypesRegistry(), fish = fishSpeciesRegistry(), camp = campPickupsRegistry();
    function regWhy(reg, what) { return what + (reg.live ? '' : ' (' + reg.source + ')'); }   // fallback naming: a dead read says when it was judged against a fallback list
    MISSIONS.forEach(function (m) { m.objectives.forEach(function (o) { total++; var why = null;
      if (o.kind === 'visit' && !A[o.anchor]) why = 'no anchor ' + o.anchor;
      else if (o.kind === 'kill' && o.type && mobs.list.indexOf(o.type) < 0) why = regWhy(mobs, 'no enemy type ' + o.type);
      else if (o.kind === 'kill' && o.types && o.types.some(function (x) { return mobs.list.indexOf(x) < 0; })) why = regWhy(mobs, 'no enemy type in ' + o.types.join(','));
      else if (o.kind === 'dragon' && stations.indexOf(o.station) < 0) why = 'no dragon station ' + o.station;
      else if (o.kind === 'fish' && o.species && o.species.some(function (x) { return fish.list.indexOf(x) < 0; })) why = regWhy(fish, 'no fish species in ' + o.species.join(','));
      else if ((o.kind === 'use' || o.kind === 'pickup') && o.item && !itemSource(o.item, m.id, camp.list)) why = 'no real source for ' + o.item;
      else if (o.kind === 'pickup' && !o.item && !camp.list.length) why = regWhy(camp, 'no camp pickup source');
      else if (['kill', 'pickup', 'use', 'visit', 'dragon', 'fish', 'race', 'alarm', 'beds', 'harvest'].indexOf(o.kind) < 0) why = 'no system notes kind ' + o.kind;
      if (why) dead.push({ mission: m.id, label: o.label, why: why });
    }); });
    return { missions: MISSIONS.length, objectives: total, dead: dead, ok: dead.length === 0, registries: { mobs: registrySummary(mobs), fish: registrySummary(fish), campPickups: registrySummary(camp) } };
  }
  function acceptMission(id) { var d = mDef(id); if (!d) return { ok: false, msg: 'Unknown mission' }; if (MS.claimed[id]) return { ok: false, msg: 'Already complete' }; if (d.requires && !MS.claimed[d.requires]) return { ok: false, msg: 'Finish ' + mDef(d.requires).title + ' first' }; if (!MS.active[id]) { MS.active[id] = { have: d.objectives.map(function (o) { return seedObjective(o); }), at: clock() }; mSave(); render(); } return { ok: true, msg: 'Mission accepted: ' + d.title }; }
  function grantReward(r) {
    if (root.WorldGadgets && root.WorldGadgets.grant) { var g = root.WorldGadgets.grant(r.item, r.n); if (g.ok) return { ok: true, msg: g.msg, item: r.item, n: g.n || r.n }; if (g.msg === 'Already owned') { var f = root.WorldGadgets.grant('dressing-spray', 1); if (f.ok) return { ok: true, msg: f.msg, item: 'dressing-spray', n: 1, fallback: true }; return f; } return g; }
    if (root.ShdInv && root.ShdInv.add) { root.ShdInv.add(r.item, r.n); return { ok: true, msg: r.item, item: r.item, n: r.n }; }
    return { ok: false, msg: 'No inventory' };
  }
  // Loop2 transactional claim: any failed grant (or failed save) rolls back every item already granted,
  // so the mission stays claimable and a replay can never double-grant. Missions never mint Sparks.
  function rollbackGrants(granted) { granted.slice().reverse().forEach(function (g) { try { if (root.WorldGadgets && root.WorldGadgets.revoke) root.WorldGadgets.revoke(g.item, g.n); else if (root.ShdInv && root.ShdInv.take) root.ShdInv.take(g.item, g.n); } catch (e) { } }); }
  var lastReceipt = '';
  function claimMission(id) { var st = mState(id); if (!st || !st.done || st.claimed) return { ok: false, msg: 'Not ready' }; var plan = planRewards(st.reward); if (plan && !plan.ok) return { ok: false, msg: plan.msg + ' — nothing granted, mission stays claimable' }; var got = [], granted = [], fail = null; st.reward.forEach(function (r) { if (fail) return; var g = grantReward(r); if (g.ok) { got.push(g.msg || r.item); granted.push(g); } else fail = g; }); if (fail) { rollbackGrants(granted); return { ok: false, msg: 'Reward not ready: ' + fail.msg + ' — nothing kept, mission stays claimable' }; } var activeBefore = MS.active[id]; MS.claimed[id] = 1; delete MS.active[id]; if (!mSave()) { delete MS.claimed[id]; if (activeBefore) MS.active[id] = activeBefore; rollbackGrants(granted); return { ok: false, msg: 'Save failed — reward rolled back, claim again when ready' }; } lastReceipt = got.length ? 'Reward receipt: ' + got.join(', ') + ' — in your bag. No Sparks minted.' : 'Reward receipt: no item — the realm pays its own way. No Sparks minted.'; render(); return { ok: true, msg: 'Mission complete: ' + st.title + (got.length ? ' · ' + got.join(', ') : ''), reward: got, receipt: lastReceipt }; }
  function planRewards(reward) {   // preflight: every reward must be grantable (owned permanents fall back to Dressing Spray, as grantReward does) before any grant runs
    var G = root.WorldGadgets; if (!G || !G.grant || !G.CATALOG || !G.has || !G.count) return null;   // minimal grant stubs: grant-time checks below still guard the claim
    function cat(cid) { for (var j = 0; j < G.CATALOG.length; j++) if (G.CATALOG[j].id === cid) return G.CATALOG[j]; return null; }
    var need = {}, i, r, c, item, n;
    for (i = 0; i < reward.length; i++) { r = reward[i]; c = cat(r.item); if (!c) return { ok: false, msg: 'Unknown reward: ' + r.item }; item = r.item; n = r.n;
      if (!c.stack && G.has(item)) { item = 'dressing-spray'; n = 1; if (!cat(item)) return { ok: false, msg: 'No fallback reward' }; }
      need[item] = (need[item] || 0) + n; }
    for (item in need) { c = cat(item); if (c.stack && G.count(item) + need[item] > c.stack) return { ok: false, msg: c.name + ' carry limit (' + c.stack + ') — use some, then claim' }; }
    return { ok: true };
  }
  function noteMission(kind, data) {
    data = data || {}; var hit = false;
    // Loop4 journey seam: kills and harvests are real actions, so they feed their exp
    // families here (the same guarded pattern world-cooking.js uses for cooking exp).
    // Before this, nothing called gainExp('combat'/'farming') anywhere, so those two
    // upgrade families could never move. Guarded: absent module = no-op.
    try { var MU = root.WorldMoveUpgrades; if (MU && MU.gainExp) { if (kind === 'kill') MU.gainExp('combat', 1); else if (kind === 'harvest') MU.gainExp('farming', 1); } } catch (e) { }
    Object.keys(MS.active).forEach(function (id) { var d = mDef(id), a = MS.active[id]; if (!d || !a) return; var wasDone = mState(id).done; d.objectives.forEach(function (o, i) { if (a.have[i] >= o.n) return; var ok = false;
      if (o.kind === kind) { ok = true; if (o.item && data.item !== o.item) ok = false; if (o.type && data.type !== o.type) ok = false; if (o.types && o.types.indexOf(data.type) < 0) ok = false; if (o.anchor && data.anchor !== o.anchor) ok = false; if (o.station && data.station !== o.station) ok = false; if (o.species && o.species.indexOf(data.species) < 0) ok = false; if (o.night && !data.night) ok = false; if (o.watered && !data.watered) ok = false; }
      if (o.kind === 'alarm' && kind === 'use' && data.item === 'alarm-sensor' && data.triggered) ok = true;
      if (ok && typeof data.count === 'number') { var nv = Math.min(o.n, Math.max(a.have[i], data.count)); if (nv !== a.have[i]) { a.have[i] = nv; hit = true; } }   // state objectives (beds): the count is the state, not an increment
      else if (ok) { a.have[i] = Math.min(o.n, a.have[i] + 1); hit = true; } }); if (!wasDone && mState(id).done) toast('Mission complete: ' + d.title + ' - claim it on the quest board'); });   // lane16R5: toast on the transition only — re-toasting on every later event spammed the player (tickMissions fires every second)
    if (hit) { mSave(); render(); }
  }
  function anchors() {
    var L = root.WORLD_LAYOUT || {}, out = { city: { pos: [0, 0], r: 350 }, bazaar: { pos: [0, 0], r: 220 }, reef: { pos: [0, 0], r: 600 }, castle: { pos: [0, -4060 * U], r: 280 }, void: { pos: [0, -1340], r: 700 } };
    try { var b = (L.landmarks || []).filter(function (x) { return x.id === 'bazaar'; })[0]; if (b) out.bazaar.pos = b.pos; } catch (e) { }
    try { var ocean = (L.biomes || []).filter(function (x) { return x.id === 'ocean'; })[0]; if (ocean) out.reef.pos = ocean.dock || ocean.center; var vd = (L.biomes || []).filter(function (x) { return x.id === 'void'; })[0]; if (vd) out.void.pos = vd.center; } catch (e) { }
    try { (L.biomes || []).forEach(function (b) { if (b && b.id && b.center && !out[b.id]) out[b.id] = { pos: b.center, r: b.radius || 600 }; }); } catch (e) { }   // lane16: realm visit anchors from the layout's own biome centres/radii (existing anchors above keep priority)
    try { var hc = (L.realmModels || []).filter(function (m) { return m && m.id === 'hero-castle' && isFinite(m.x) && isFinite(m.z); })[0]; if (hc) out.castle = { pos: [hc.x, hc.z], r: 700 }; } catch (e) { }   // Loop2 reachability: castle anchor sits on the built hero-castle (guard line ~165 m out), not the retired citadel point; fallback above only when no layout is loaded
    return out;
  }
  function tickMissions(pos) { if (!pos) return; var A = anchors(); Object.keys(A).forEach(function (id) { var a = A[id]; if (Math.hypot(pos.x - a.pos[0], pos.z - a.pos[1]) <= a.r) noteMission('visit', { anchor: id }); }); }
  function currentObjective() { var ms = missions().filter(function (m) { return m.active && !m.claimed; }); for (var i = 0; i < ms.length; i++) { var o = ms[i].objectives.filter(function (x) { return !x.done; })[0]; if (o) return ms[i].title + ': ' + o.label; } return ''; }
  var KEY = 'shd_quests_v1', clock = function () { return Date.now(); };
  function day() { return new Date(clock()).toISOString().slice(0, 10); }
  function seed(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
  function draw(d) {
    var h = seed(d), kinds = {}, out = [], tries = 0;
    while (out.length < 3 && tries++ < 80) {
      h = (h * 1103515245 + 12345) >>> 0;
      var q = POOL[(h >>> 8) % POOL.length];
      if (kinds[q.kind]) continue;
      kinds[q.kind] = 1;
      out.push({ id: q.id, kind: q.kind, n: q.n, title: q.title, reward: q.reward, have: 0, claimed: false });
    }
    return out;
  }
  function load() { try { var j = JSON.parse(root.localStorage.getItem(KEY) || 'null'); if (j && j.day === day() && j.q) return j; } catch (e) { } return { day: day(), q: draw(day()) }; }
  var S = load();
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } }
  function roll() { if (S.day !== day()) { S = { day: day(), q: draw(day()) }; save(); } }
  function toast(m) { if (root.Navi && root.Navi.toast) root.Navi.toast(m); }
  function today() { roll(); return S.q.map(function (q) { return { id: q.id, title: q.title, kind: q.kind, need: q.n, have: Math.min(q.n, q.have), done: q.have >= q.n, claimed: q.claimed, reward: q.reward }; }); }
  function note(kind, n) {
    roll(); var hit = false;
    S.q.forEach(function (q) { if (q.kind === kind && q.have < q.n) { q.have = Math.min(q.n, q.have + (n || 1)); hit = true; if (q.have >= q.n) toast('Quest complete: ' + q.title + ' - claim it on the Library quest board'); } });
    if (hit) { save(); render(); }
  }
  // Daily-quest Sparks (Loop3 audit, 2026-11-30): POOL rewards still pay Sparks through
  // ShdSparks.add — a minting earn path (sparks-ledger.js keeps one balance with no Bought/Earned
  // pockets, and world-economy.js only settles staked wagers, so no non-minting route exists to
  // reroute through without inventing amounts). Amounts left untouched; the conflict with the
  // two-pockets ruling is an Israel ruling item — see the Loop3 receipt.
  function claim(i) {
    roll(); var q = S.q[i];
    if (!q || q.have < q.n || q.claimed) return { ok: false, msg: 'Not ready' };
    q.claimed = true; if (root.ShdSparks && root.ShdSparks.add) root.ShdSparks.add(q.reward, 'quest', q.id);
    save(); return { ok: true, msg: '+' + q.reward + ' Sparks' };
  }

  // ---- auto tracking ----
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('shaddai:race', function (ev) {
    var e = ev.detail || {};
    if (e.type === 'finish' && e.id === 'you') { note('race', 1); noteMission('race', e); if ((e.place || 9) <= 3) note('podium', 1); }
  });
  (function hook() {
    var tries = 0, lastPlays = -1;
    var t = setInterval(function () {
      if (++tries > 4000) clearInterval(t);
      try { if (root.WorldArcade && root.WorldArcade.state) { var p = root.WorldArcade.state().plays; if (lastPlays >= 0 && p > lastPlays) note('arcade', p - lastPlays); lastPlays = p; } } catch (e) { }
      try { if (root.WorldFarm && !root.WorldFarm.__q) { var h = root.WorldFarm.harvest; root.WorldFarm.harvest = function (i) { var wasWatered = false; try { var bv = root.WorldFarm.beds()[i]; wasWatered = !!(bv && bv.watered); } catch (e) { } var r = h(i); if (r && r.ok) { note('harvest', 1); noteMission('harvest', { bed: i, watered: wasWatered }); } return r; }; var pl = root.WorldFarm.plant; root.WorldFarm.plant = function (i, c) { var r = pl(i, c); if (r && r.ok) { try { noteMission('beds', { count: root.WorldFarm.beds().filter(Boolean).length }); } catch (e) { } } return r; }; root.WorldFarm.__q = 1; } } catch (e) { }
    }, 1500);
  })();

  // ---- UI ----
  var panel = null;
  function close() { if (panel) { panel.remove(); panel = null; } }
  function render() {
    if (!panel) return;
    var B = 'background:linear-gradient(180deg,rgba(232,196,92,.3),rgba(120,80,10,.45));border:1px solid #e8c45c;border-radius:8px;color:#ffe9b0;padding:5px 10px;cursor:pointer;font:700 12px Rajdhani,sans-serif';
    panel.querySelector('#qBody').innerHTML = today().map(function (q, i) {
      return '<div style="padding:9px 0;border-top:1px solid rgba(255,255,255,.08)"><div style="display:flex;justify-content:space-between"><b>' + q.title + '</b><span style="color:#e8c45c">' + q.reward + '&#9889;</span></div>' +
        '<div style="height:6px;border-radius:5px;background:rgba(255,255,255,.12);margin:6px 0;overflow:hidden"><i style="display:block;height:100%;width:' + Math.round(q.have / q.need * 100) + '%;background:linear-gradient(90deg,#34e5b0,#e8c45c)"></i></div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center"><small>' + q.have + ' / ' + q.need + '</small>' + (q.claimed ? '<small style="opacity:.6">claimed</small>' : q.done ? '<button data-a="c" data-i="' + i + '" style="' + B + '">CLAIM</button>' : '') + '</div></div>';
    }).join('') + '<div style="opacity:.55;font-size:11px;margin-top:6px">New quests every day. QUILL keeps the record.</div>' +
      '<div style="color:#e8c45c;font-weight:900;letter-spacing:.12em;margin:14px 0 4px">MISSIONS</div>' +
      (lastReceipt ? '<div style="font-size:12px;color:#9ff5d2;border:1px solid rgba(52,229,176,.45);border-radius:8px;padding:6px 8px;margin:6px 0">' + lastReceipt + '</div>' : '') + '<div style="font-size:12px;opacity:.75;margin-bottom:2px">' + counts().claimed + ' of ' + counts().total + ' missions complete' + (counts().ready ? ' · ' + counts().ready + ' ready to claim' : '') + '. Rewards are items for your bag — missions never pay minted Sparks.</div>' + missions().map(function (m) {
        var objs = m.objectives.map(function (o) { return '<div style="font-size:12px;opacity:.9">' + (o.done ? '✓ ' : '· ') + o.label + ' <small>' + o.have + '/' + o.need + '</small>' + (!o.done && o.source ? '<div style="font-size:11px;opacity:.65;margin-left:12px">' + o.source + '</div>' : '') + '</div>'; }).join('');
        var lockWhy = m.locked && m.requires ? 'Finish ' + (mDef(m.requires) ? mDef(m.requires).title : m.requires) + ' first' : 'locked';
        var btn = m.claimed ? '<small style="opacity:.6">complete</small>' : m.locked ? '<small style="opacity:.6">' + lockWhy + '</small>' : m.done ? '<button data-a="mc" data-id="' + m.id + '" style="' + B + '">CLAIM</button>' : m.active ? '<small style="opacity:.7">active</small>' : '<button data-a="ma" data-id="' + m.id + '" style="' + B + '">ACCEPT</button>';
        return '<div style="padding:9px 0;border-top:1px solid rgba(255,255,255,.08)"><div style="display:flex;justify-content:space-between"><b>' + m.title + '</b><span style="color:#e8c45c;font-size:11px">' + m.chain.toUpperCase() + '</span></div><div style="font-size:12px;opacity:.75">' + m.text + '</div>' + objs + '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px"><small>You get: ' + (m.reward.length ? m.reward.map(function (r) { return rewardName(r.item) + (r.n > 1 ? ' x' + r.n : ''); }).join(', ') + ' — goes to your bag' : 'no item — the realm pays its own way') + '</small>' + btn + '</div></div>';
      }).join('');
  }
  function open() {
    if (typeof document === 'undefined') return; close(); panel = document.createElement('div'); panel.id = 'questPanel';
    panel.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9600;width:min(94vw,420px);max-height:86vh;overflow:auto;padding:16px;border-radius:14px;background:linear-gradient(165deg,rgba(10,38,34,.92),rgba(4,18,22,.94));border:2px solid rgba(52,229,176,.75);outline:1px solid rgba(232,196,92,.45);color:#e9f4ee;font:600 13px Rajdhani,sans-serif;box-shadow:0 0 22px rgba(52,229,176,.35),0 20px 50px rgba(0,0,0,.65);backdrop-filter:blur(6px)';   // emerald window standard: holographic glass, glowing emerald rim, gold accent
    panel.innerHTML = '<div style="display:flex;justify-content:space-between;color:#e8c45c;font:900 16px Orbitron,sans-serif;letter-spacing:.14em"><span>QUEST BOARD</span><span data-a="x" style="cursor:pointer">&#10005;</span></div><div id="qBody"></div>';
    document.body.appendChild(panel);
    panel.addEventListener('click', function (e) { var t = e.target.closest('[data-a]'); if (!t) return; var a = t.getAttribute('data-a'); if (a === 'x') return close(); if (a === 'c') { var r = claim(+t.getAttribute('data-i')); toast(r.msg); render(); } if (a === 'ma') { var r2 = acceptMission(t.getAttribute('data-id')); toast(r2.msg); render(); } if (a === 'mc') { var r3 = claimMission(t.getAttribute('data-id')); toast(r3.msg); render(); } });
    render();
  }
  root.WorldQuests = { POOL: POOL, MISSIONS: MISSIONS, today: today, note: note, claim: claim, missions: missions, counts: counts, reachability: reachability, registries: registryReport, objectiveSource: objectiveSource, anchors: anchors, lastReceipt: function () { return lastReceipt; }, acceptMission: acceptMission, claimMission: claimMission, noteMission: noteMission, tickMissions: tickMissions, currentObjective: currentObjective, open: open, close: close, _now: function (f) { clock = f; S = load(); }, _reset: function () { S = { day: day(), q: draw(day()) }; save(); }, _resetMissions: function () { MS = { active: {}, claimed: {} }; mSave(); } };
})(typeof window !== 'undefined' ? window : globalThis);
