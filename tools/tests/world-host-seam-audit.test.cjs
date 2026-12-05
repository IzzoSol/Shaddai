'use strict';
/* world-host-seam-audit.test.cjs — HOST-SEAM INTEGRATION AUDIT (2026-11-30 finish loop).
 * Test-only assertions: pins the seams that are present today and the module-side
 * readiness for the host wiring still owed after r383. No host files are edited.
 * Receipt: ~/workspace/realm-finish-loop-2026-11-30/host-seam-audit/RECEIPT.md
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const PUB = path.join(__dirname, '..', '..', 'public');
const html = fs.readFileSync(path.join(PUB, 'SHADDAI-WORLD-3D.html'), 'utf8');
const main = fs.readFileSync(path.join(PUB, 'world-main.js'), 'utf8');
const lines = html.split('\n');
function scriptLine(src) {
  for (let i = 0; i < lines.length; i++) if (lines[i].includes('src="/' + src)) return i + 1;
  return 0;
}
const mainLine = scriptLine('world-main.js');
ok(mainLine > 0, 'host loads world-main.js as the module entry');

// 1. Every audited surface is loaded, before world-main, in a safe order.
const SURFACES = ['world-quests.js', 'world-practice.js', 'world-move-upgrades.js',
  'world-character-unlock.js', 'world-cooking.js', 'world-gadgets.js',
  'world-navi-command-deck.js', 'world-intro-pick.js', 'world-weapon-customization.js'];
SURFACES.forEach((s) => {
  const ln = scriptLine(s);
  ok(ln > 0 && ln < mainLine, s + ' loaded before world-main (line ' + ln + ' < ' + mainLine + ')');
});
ok(scriptLine('world-practice.js') <= scriptLine('world-move-upgrades.js'), 'practice loads no later than move-upgrades (exp reads practice counters)');
ok(scriptLine('world-navi.js') < scriptLine('world-navi-command-deck.js'), 'Navi loads before the command deck (deck binds Navi.openDeck)');
ok(scriptLine('world-character-unlock.js') < scriptLine('world-intro-pick.js'), 'character-unlock loads before intro-pick (pick creates unlocks)');
ok(scriptLine('world-weapon-customization.js') < scriptLine('world-weapons.js'), 'weapon-customization loads before weapons (weapons read its stats)');
ok(scriptLine('world-campfire.js') < scriptLine('world-cooking.js'), 'campfire loads before cooking (cooking reads fire phase)');

// 2. Guarded boot: every surface loads headless (no window/document) without throwing.
global.window = global;
const Practice = require(path.join(PUB, 'world-practice.js'));
const MoveUpgrades = require(path.join(PUB, 'world-move-upgrades.js'));
const Unlock = require(path.join(PUB, 'world-character-unlock.js'));
const Intro = require(path.join(PUB, 'world-intro-pick.js'));
require(path.join(PUB, 'world-weapon-customization.js'));
const WeaponCustom = global.WorldWeaponCustomization;
ok(Practice && typeof Practice.record === 'function', 'WorldPractice boots headless with record()');
ok(MoveUpgrades && typeof MoveUpgrades.gainExp === 'function', 'WorldMoveUpgrades boots headless with gainExp()');
ok(Unlock && typeof Unlock.create === 'function' && typeof Unlock.progressFrom === 'function', 'WorldCharacterUnlock boots headless');
ok(Intro && typeof Intro.mount === 'function', 'WorldIntroPick boots headless');
ok(WeaponCustom && typeof WeaponCustom.createCustomizer === 'function', 'WorldWeaponCustomization boots headless');

// 3. Present host seams (world-main.js / host modules call the surfaces).
ok(main.includes('window.WorldQuests.tickMissions(playerPos)'), 'host ticks mission visit objectives');
ok(main.includes("window.WorldQuests.note('kill',1)"), 'host notes kills into quests');
ok(main.includes('window.WorldCooking.create('), 'host creates the cooking instance at the campfire');
ok(main.includes('window.WorldGadgets.buildUI(') && main.includes('window.WorldGadgets.tick(dt)'), 'host builds gadget UI and ticks gadgets');
ok(main.includes("window.WorldPractice.record('swim'") && main.includes("window.WorldPractice.effects('swim')"), 'host records swim practice and applies its speed effect');
ok(main.includes('syncNightThemeForBiome(playerPos.x, playerPos.z)'), 'host syncs the per-realm night theme as the player crosses realms');
ok(main.includes('window.__mobs.freezeNearest('), 'host applies ice freeze through the mob freeze seam');
const offices = fs.readFileSync(path.join(PUB, 'world-offices.js'), 'utf8');
ok(offices.includes('root.WorldQuests.open()'), 'quest board opens from the office surface');

// 4. Module-side readiness for the wiring still owed (host calls land after r383).
ok(Intro.mount(null) === null, 'intro mount is guarded: no element, no throw (host auto-mount can call it safely)');
ok(WeaponCustom.createCustomizer({}) === null, 'customizer is guarded: no mount element, no throw (host mount can call it safely)');
const mem = {}; const storage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
const u = Unlock.create(storage, {});
const trial = u.beginTrial(Unlock.LOCKED_IDS[0]);
ok(trial.ok === true, 'trial begins for a locked agent');
let wrote = false;
const gated = u.recordProgress(() => { wrote = true; });
ok(gated.ok === false && gated.error === 'trial-no-save' && wrote === false, 'recordProgress refuses writes during trial (host exp routing must pass through this gate)');
u.endTrial();
ok(u.recordProgress(() => { wrote = true; }).ok === true && wrote === true, 'recordProgress allows writes outside trial');
const prog = Unlock.progressFrom({ moveUpgrades: MoveUpgrades, quests: { missions: () => [{ claimed: true }, { claimed: false }] } });
ok(prog.missions === 1 && typeof prog.totalExp === 'number', 'progressFrom reads move exp + claimed missions for unlock evaluation');
const deckSrc = fs.readFileSync(path.join(PUB, 'world-navi-command-deck.js'), 'utf8');
ok(deckSrc.includes("addEventListener('DOMContentLoaded', ensureDom)"), 'command deck self-boots its DOM on DOMContentLoaded (no host mount call needed)');

console.log('world-host-seam-audit: ' + n + ' passed, 0 failed');
