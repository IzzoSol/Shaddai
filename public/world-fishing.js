/* world-fishing.js — FISHING rules (pure, no DOM). Species table and length-weight / value model adapted from "Tidewater" (MIT, (c) 2026 DRG Software Solutions LLC; see docs/CREDITS-THIRD-PARTY.md),
 * extended with realm species (arctic, river, void) and wired to our loops: caught fish become lures (raw-fish -> dragon taming), gifts for friend bots, and Sparks (closed-loop) at the fish stand.
 *   WorldFishing.SPECIES · RODS · fishLengthCm(id, kg) · fishValue(id, kg)
 *   rollBite(water, hour, realm, rng, rod) -> species id | null     water: 'shallows'|'reef'|'pier'|'bay'|'deep'; hour 0..24; realm: 'coast'|'arctic'|'river'|'void'
 *   rollWeight(id, rng) -> kg   (skewed small)
 *   createFight(id, kg, rodTier, rng) -> { step(dt, reeling) -> {state, tension, dist, stamina} }   states: fighting | caught | broke | escaped
 *   rewards(id, kg, rng) -> { sparks, items:{ 'raw-fish': n, pearl?, ... }, length_cm, kg }
 * Fight: hold to reel (tension up, line in), release to ease (tension down). Keep tension in the GREEN band to tire the fish; > 0.95 for 0.6 s snaps the line; < 0.08 for 1.4 s lets it go.
 */
(function (root) {
  'use strict';
  var T = function (a, b) { return [a, b]; };
  // lw: W(g) = a * L(cm)^b ; kg:[min,max] ; price: Sparks per kg ; fight 0..1 ; stamina s ; time: day|dawnDusk|night|any ; rarity 0..1 ; realms
  var SPECIES = {
    silverside: { name: 'Hardhead Silverside', lw: T(0.0074, 3.1), habitat: { shallows: 1, pier: 0.6, bay: 0.2 }, kg: T(0.02, 0.08), price: 3, fight: 0.1, stamina: 1.5, time: 'day', rarity: 1, realms: ['coast'] },
    mullet: { name: 'Striped Mullet', lw: T(0.0112, 2.98), habitat: { shallows: 1, pier: 0.4 }, kg: T(0.4, 2.2), price: 5, fight: 0.3, stamina: 5, time: 'day', rarity: 0.9, realms: ['coast'] },
    grunt: { name: 'Bluestriped Grunt', lw: T(0.0145, 3.06), habitat: { pier: 1, reef: 0.8, bay: 0.2 }, kg: T(0.3, 1.2), price: 7, fight: 0.25, stamina: 4, time: 'any', rarity: 0.9, realms: ['coast'] },
    yellowtail: { name: 'Yellowtail Snapper', lw: T(0.0137, 2.98), habitat: { reef: 1, pier: 0.4, bay: 0.4 }, kg: T(0.4, 1.6), price: 12, fight: 0.4, stamina: 6, time: 'any', rarity: 0.7, realms: ['coast'] },
    hogfish: { name: 'Hogfish', lw: T(0.0151, 3.07), habitat: { reef: 0.8, bay: 0.3 }, kg: T(0.5, 4), price: 16, fight: 0.35, stamina: 6, time: 'day', rarity: 0.5, realms: ['coast'] },
    jack: { name: 'Crevalle Jack', lw: T(0.02, 2.93), habitat: { shallows: 0.5, pier: 0.7, bay: 0.8 }, kg: T(1, 9), price: 6, fight: 0.75, stamina: 12, time: 'dawnDusk', rarity: 0.5, realms: ['coast'] },
    grouper: { name: 'Nassau Grouper', lw: T(0.0107, 3.07), habitat: { reef: 0.6, deep: 0.6 }, kg: T(3, 14), price: 15, fight: 0.6, stamina: 12, time: 'any', rarity: 0.35, realms: ['coast'] },
    tuna: { name: 'Blackfin Tuna', lw: T(0.0145, 3.0), habitat: { deep: 1 }, kg: T(3, 14), price: 16, fight: 0.85, stamina: 16, time: 'dawnDusk', rarity: 0.5, realms: ['coast'] },
    tarpon: { name: 'Tarpon', lw: T(0.0077, 3.02), habitat: { pier: 0.35, bay: 0.5, shallows: 0.15 }, kg: T(10, 45), price: 4, fight: 1, stamina: 24, time: 'night', rarity: 0.15, realms: ['coast'] },
    salmon: { name: 'Salmon', lw: T(0.0098, 3.05), habitat: { reef: 0.7, bay: 0.6, shallows: 0.4 }, kg: T(1, 12), price: 14, fight: 0.55, stamina: 10, time: 'dawnDusk', rarity: 0.45, realms: ['coast', 'river'] },   // 2026-11-28 (owner): the salmon belongs in the Reef/water, not the dashboard — catchable in Reef waters (icon: assets/items/fish/salmon.png)
    // ── ours: realm fish ──
    arcticChar: { name: 'Arctic Char', lw: T(0.0092, 3.05), habitat: { shallows: 1, bay: 0.7, pier: 0.5 }, kg: T(0.4, 5), price: 14, fight: 0.45, stamina: 7, time: 'any', rarity: 0.8, realms: ['arctic'] },
    iceCod: { name: 'Ice Cod', lw: T(0.0089, 3.1), habitat: { bay: 0.8, deep: 0.9 }, kg: T(1, 12), price: 13, fight: 0.55, stamina: 10, time: 'any', rarity: 0.6, realms: ['arctic'] },
    glacierPike: { name: 'Glacier Pike', lw: T(0.0035, 3.15), habitat: { deep: 0.7, bay: 0.4 }, kg: T(4, 22), price: 20, fight: 0.8, stamina: 18, time: 'night', rarity: 0.2, realms: ['arctic'] },
    riverTrout: { name: 'River Trout', lw: T(0.0121, 3.0), habitat: { shallows: 1, pier: 0.8 }, kg: T(0.3, 3), price: 10, fight: 0.4, stamina: 5, time: 'dawnDusk', rarity: 0.9, realms: ['river'] },
    goldenCarp: { name: 'Golden Carp', lw: T(0.0151, 3.02), habitat: { shallows: 0.8, bay: 0.8 }, kg: T(1, 14), price: 18, fight: 0.5, stamina: 11, time: 'day', rarity: 0.3, realms: ['river'] },
    voidEel: { name: 'Void Eel', lw: T(0.0009, 3.2), habitat: { deep: 1, bay: 0.5 }, kg: T(1, 8), price: 30, fight: 0.9, stamina: 16, time: 'night', rarity: 0.25, realms: ['void'], drops: { 'void-dust': 0.12 } },
    starFin: { name: 'Star-Fin', lw: T(0.012, 3.0), habitat: { shallows: 0.8, bay: 1, deep: 0.5 }, kg: T(0.2, 2), price: 22, fight: 0.35, stamina: 5, time: 'night', rarity: 0.5, realms: ['void'] }
  };
  var RODS = { 1: { name: 'Hand Line', strength: 1, reel: 1, bite: 1 }, 2: { name: 'Spinning Rod', strength: 1.25, reel: 1.2, bite: 1.15 }, 3: { name: 'Carbon Rod', strength: 1.6, reel: 1.45, bite: 1.35 }, 4: { name: 'Master Rod', strength: 2.1, reel: 1.8, bite: 1.6 } };
  var GREEN = [0.35, 0.7];
  function fishLengthCm(id, kg) { var s = SPECIES[id]; return Math.pow(Math.max(kg, 0.001) * 1000 / s.lw[0], 1 / s.lw[1]); }
  function fishValue(id, kg) { var f = SPECIES[id], t = (kg - f.kg[0]) / Math.max(f.kg[1] - f.kg[0], 1e-6); return Math.max(1, Math.round(f.price * kg * (1 + 0.25 * Math.max(0, t - 0.7) / 0.3))); }
  function timeK(time, hour) { var night = hour < 5.5 || hour >= 19.5, dd = (hour >= 4.5 && hour < 7.5) || (hour >= 17 && hour < 20); if (time === 'any') return 1; if (time === 'day') return (!night && !dd) ? 1 : (dd ? 0.5 : 0.1); if (time === 'night') return night ? 1 : (dd ? 0.4 : 0.08); return dd ? 1 : 0.35; }   // dawnDusk
  function rollBite(water, hour, realm, rng, rod) {
    var r = RODS[rod] || RODS[1], list = [], total = 0, id;
    for (id in SPECIES) { var s = SPECIES[id]; if (s.realms.indexOf(realm) < 0) continue; var w = (s.habitat[water] || 0) * s.rarity * timeK(s.time, hour); if (w > 0) { list.push([id, w]); total += w; } }
    if (!total) return null; if (rng() > Math.min(0.95, (0.2 + 0.8 * Math.min(1, total)) * (0.6 + 0.4 * r.bite))) return null;   // sometimes nothing bites; the right hour/water and better rods bite more
    var pick = rng() * total; for (var i = 0; i < list.length; i++) { pick -= list[i][1]; if (pick <= 0) return list[i][0]; } return list[list.length - 1][0];
  }
  function rollWeight(id, rng) { var s = SPECIES[id], u = Math.pow(rng(), 2.2); return +(s.kg[0] + (s.kg[1] - s.kg[0]) * u).toFixed(3); }   // skewed: most fish are small
  // presentation only, derived from the existing species table (no new species/prices/drops)
  function rarityLabel(id) { var r = SPECIES[id].rarity; return r >= 0.85 ? 'Common' : r >= 0.6 ? 'Uncommon' : r >= 0.35 ? 'Rare' : r >= 0.2 ? 'Epic' : 'Legendary'; }
  function fightLabel(id) { var f = SPECIES[id].fight; return f < 0.35 ? 'Gentle' : f < 0.6 ? 'Steady' : f < 0.85 ? 'Strong' : 'Fierce'; }
  function tensionBand(tension) { return tension < 0.08 ? 'slack' : tension < GREEN[0] ? 'low' : tension <= GREEN[1] ? 'green' : tension <= 0.95 ? 'high' : 'danger'; }
  function biteCue(id, kg) { var s = SPECIES[id]; return { species: id, name: s.name, rarity: rarityLabel(id), fight: fightLabel(id), kg: kg, length_cm: Math.round(fishLengthCm(id, kg) * 10) / 10, value: fishValue(id, kg) }; }
  // presentation only: species-readable look (profile/colours/fins) for the existing 17 ids.
  // No new species, prices, drops, or fight numbers — swimK is derived from the fight value.
  var LOOK = {
    silverside: { profile: 'slim', body: 0xdfe9f2, belly: 0xf4f8fb, fin: 0x9fc6d8, tail: 'fork', finK: 0.7, stripe: true, mark: { kind: 'lateral-band', color: 0x8fd8f2, stripes: [{ fy: 0.0, width: 0.22, z0: -0.7, z1: 0.6 }] } },
    mullet: { profile: 'standard', body: 0x9fb4a8, belly: 0xd8e2da, fin: 0x5f7a6a, tail: 'fork', finK: 0.9, stripe: true, mark: { kind: 'longitudinal', color: 0x3f5a4c, stripes: [{ fy: -0.34, width: 0.07, z0: -0.62, z1: 0.5 }, { fy: -0.12, width: 0.07, z0: -0.62, z1: 0.5 }, { fy: 0.1, width: 0.07, z0: -0.62, z1: 0.5 }, { fy: 0.32, width: 0.07, z0: -0.62, z1: 0.5 }] } },
    grunt: { profile: 'deep', body: 0xf2d06b, belly: 0xf7e6a8, fin: 0x3f7fd0, tail: 'fork', finK: 1.0, stripe: true, mark: { kind: 'longitudinal', color: 0x2f7fe0, stripes: [{ fy: -0.32, width: 0.11, z0: -0.66, z1: 0.56 }, { fy: -0.08, width: 0.11, z0: -0.66, z1: 0.56 }, { fy: 0.16, width: 0.11, z0: -0.66, z1: 0.56 }, { fy: 0.4, width: 0.11, z0: -0.66, z1: 0.56 }] } },
    yellowtail: { profile: 'slim', body: 0xb9c9d6, belly: 0xeef3f6, fin: 0xf2c230, tail: 'fork', finK: 0.9 },
    hogfish: { profile: 'deep', body: 0xe88a7a, belly: 0xf6c4b4, fin: 0xc2503f, tail: 'round', finK: 1.1 },
    jack: { profile: 'standard', body: 0xaec6cf, belly: 0xe8f0f2, fin: 0x6d8f9e, tail: 'fork', finK: 1.0 },
    grouper: { profile: 'deep', body: 0x8a6a4e, belly: 0xc2a37e, fin: 0x5e4630, tail: 'round', finK: 1.1, spots: true, mark: { kind: 'blotch', color: 0x4a3421, spots: [{ fz: 0.42, fy: 0.28, r: 0.13 }, { fz: 0.18, fy: -0.05, r: 0.11 }, { fz: -0.05, fy: 0.32, r: 0.12 }, { fz: -0.3, fy: -0.12, r: 0.1 }, { fz: -0.5, fy: 0.18, r: 0.09 }] } },
    tuna: { profile: 'long', body: 0x2e5f8a, belly: 0xcfe0ea, fin: 0x1d3f5e, tail: 'fork', finK: 0.8 },
    tarpon: { profile: 'long', body: 0xc9d6dd, belly: 0xf0f4f6, fin: 0x7e97a6, tail: 'fork', finK: 1.2 },
    salmon: { profile: 'standard', body: 0xaebfc6, belly: 0xf2d8cc, fin: 0xd97f63, tail: 'fork', finK: 0.9, spots: true, mark: { kind: 'speckle', color: 0x35424a, spots: [{ fz: 0.45, fy: 0.38, r: 0.06 }, { fz: 0.25, fy: 0.18, r: 0.055 }, { fz: 0.05, fy: 0.42, r: 0.07 }, { fz: -0.15, fy: 0.22, r: 0.06 }, { fz: -0.35, fy: 0.36, r: 0.065 }, { fz: -0.52, fy: 0.15, r: 0.055 }] } },
    arcticChar: { profile: 'standard', body: 0x7d8f6e, belly: 0xd96a4e, fin: 0xe8e2d2, tail: 'fork', finK: 0.9, spots: true, mark: { kind: 'pale-spot', color: 0xf3e6c8, spots: [{ fz: 0.4, fy: 0.3, r: 0.095 }, { fz: 0.16, fy: -0.08, r: 0.085 }, { fz: -0.08, fy: 0.34, r: 0.105 }, { fz: -0.32, fy: 0.02, r: 0.09 }, { fz: -0.52, fy: 0.24, r: 0.08 }] } },
    iceCod: { profile: 'standard', body: 0xb8c4b0, belly: 0xe6ead8, fin: 0x7d9070, tail: 'round', finK: 0.9 },
    glacierPike: { profile: 'long', body: 0x9fc8d8, belly: 0xe4f2f6, fin: 0x5e93a8, tail: 'fork', finK: 1.0 },
    riverTrout: { profile: 'slim', body: 0x9a8f5e, belly: 0xe8dfba, fin: 0xc46a4e, tail: 'round', finK: 0.8, spots: true, mark: { kind: 'speckle', color: 0x5a3b26, spots: [{ fz: 0.48, fy: 0.34, r: 0.055 }, { fz: 0.3, fy: 0.08, r: 0.05 }, { fz: 0.12, fy: 0.4, r: 0.065 }, { fz: -0.06, fy: 0.14, r: 0.055 }, { fz: -0.24, fy: 0.36, r: 0.06 }, { fz: -0.4, fy: 0.06, r: 0.05 }, { fz: -0.55, fy: 0.26, r: 0.055 }] } },
    goldenCarp: { profile: 'deep', body: 0xe8b93e, belly: 0xf6dc8a, fin: 0xc98f22, tail: 'round', finK: 1.1 },
    voidEel: { profile: 'eel', body: 0x3a2a5e, belly: 0x6a4e9e, fin: 0x9e6ae8, tail: 'point', finK: 0.6, glowK: 0.8 },
    starFin: { profile: 'slim', body: 0x4e6ab8, belly: 0xcfe0ff, fin: 0xffd76a, tail: 'fork', finK: 1.3, glowK: 0.6 }
  };
  // mark descriptors are presentation-only surface patterns (fz: -1 tail .. +1 head; fy: -1 belly .. +1 back).
  // speciesLook hands out a copy so a consumer can never mutate the shared look recipe.
  function copyMark(l) { return l.mark ? JSON.parse(JSON.stringify(l.mark)) : null; }
  function speciesLook(id) { var s = SPECIES[id], l = LOOK[id]; if (!s || !l) return null; var mk = copyMark(l); return { species: id, name: s.name, profile: l.profile, body: l.body, belly: l.belly, fin: l.fin, tail: l.tail, finK: l.finK, stripe: !!(l.stripe || (mk && mk.stripes && mk.stripes.length)), spots: !!(l.spots || (mk && mk.spots && mk.spots.length)), mark: mk, glowK: l.glowK || 0, swimK: 0.6 + s.fight * 0.8 }; }
  function createFight(id, kg, rodTier, rng, practiceTier) {
    var s = SPECIES[id], rod = RODS[rodTier] || RODS[1], sizeK = 0.7 + 0.6 * ((kg - s.kg[0]) / Math.max(s.kg[1] - s.kg[0], 1e-6)), maxStamina = s.stamina * sizeK, S = { tension: 0.45, dist: 1, stamina: maxStamina, surge: 0, nextSurge: 0.8 + rng() * 1.5, hi: 0, lo: 0, state: 'fighting', t: 0, biteT: 0.45 };
    // practice progression: steadier hands — tension moves a little less, green band a little wider (modest, bounded)
    var pTier = Math.max(0, Math.min(4, +practiceTier || 0)), pDamp = 1 - 0.05 * pTier, pGreen = [Math.max(0.05, GREEN[0] - 0.01 * pTier), Math.min(0.95, GREEN[1] + 0.01 * pTier)];
    return { step: function (dt, reeling) {
      if (S.state !== 'fighting') return out(); S.t += dt;
      if (S.biteT > 0) {   // the bite beat: line tightens, the player reads BITE before the run starts
        S.biteT -= dt;
        S.tension += ((reeling ? 0.2 : -0.05) * dt) + (0.45 - S.tension) * Math.min(1, dt * 4);
        S.tension = Math.max(0, Math.min(1.1, S.tension));
        return out();
      }
      S.nextSurge -= dt; if (S.nextSurge <= 0) { S.surge = 0.35 + s.fight * 0.65; S.nextSurge = (1.6 - s.fight) + rng() * 1.8; }   // the fish runs
      var surgeNow = S.surge; S.surge = Math.max(0, S.surge - dt * 1.2);
      var pull = (0.1 + 0.9 * s.fight * sizeK * (0.4 + surgeNow)) / rod.strength;                       // line load from the fish (stronger rods carry more)
      S.tension += (((reeling ? 0.55 * rod.reel : -0.45) * dt) + (pull - 0.25) * dt * 1.4) * pDamp; S.tension = Math.max(0, Math.min(1.1, S.tension));
      var inGreen = S.tension >= pGreen[0] && S.tension <= pGreen[1];
      if (inGreen) S.stamina -= dt;                                                                       // good pressure tires it
      if (reeling && S.tension < 0.9) S.dist = Math.max(0, S.dist - dt * (0.07 * rod.reel) * (S.stamina < s.stamina * 0.5 ? 1.8 : (surgeNow > 0.2 ? 0.2 : 0.8)));
      else if (surgeNow > 0.2) S.dist = Math.min(1, S.dist + dt * 0.1 * s.fight);
      S.hi = S.tension > 0.95 ? S.hi + dt : Math.max(0, S.hi - dt); S.lo = S.tension < 0.08 ? S.lo + dt : Math.max(0, S.lo - dt);
      if (S.hi > 0.6) S.state = 'broke'; else if (S.lo > 1.4) S.state = 'escaped'; else if (S.stamina <= 0 && S.dist <= 0.02) S.state = 'caught';
      else if (S.stamina <= 0 && reeling) S.dist = Math.max(0, S.dist - dt * 0.2);                       // a tired fish just comes in
      return out(); }, state: function () { return out(); } };
    function out() { return { state: S.state, phase: S.state !== 'fighting' ? S.state : (S.biteT > 0 ? 'bite' : 'reel'), biteT: Math.max(0, S.biteT), tension: S.tension, band: tensionBand(S.tension), dist: S.dist, stamina: Math.max(0, S.stamina), staminaK: maxStamina > 0 ? Math.max(0, Math.min(1, S.stamina / maxStamina)) : 0, green: GREEN, surging: S.surge > 0.2 }; }
  }
  function rewards(id, kg, rng) {
    var s = SPECIES[id], items = { 'raw-fish': Math.max(1, Math.round(kg / 2)) }; if (rng() < 0.02) items.pearl = 1; if (s.realms.indexOf('river') >= 0 && rng() < 0.06) items['river-glass'] = 1;
    for (var k in (s.drops || {})) if (rng() < s.drops[k]) items[k] = (items[k] || 0) + 1;
    return { sparks: fishValue(id, kg), items: items, length_cm: Math.round(fishLengthCm(id, kg) * 10) / 10, kg: kg, name: s.name, rarity: rarityLabel(id), fight: fightLabel(id) };
  }
  root.WorldFishing = { SPECIES: SPECIES, RODS: RODS, GREEN: GREEN, fishLengthCm: fishLengthCm, fishValue: fishValue, rollBite: rollBite, rollWeight: rollWeight, createFight: createFight, rewards: rewards, timeK: timeK, rarityLabel: rarityLabel, fightLabel: fightLabel, tensionBand: tensionBand, biteCue: biteCue, catchCue: biteCue, speciesLook: speciesLook };
})(typeof window !== 'undefined' ? window : globalThis);
