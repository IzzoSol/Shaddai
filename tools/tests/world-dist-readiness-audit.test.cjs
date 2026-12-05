'use strict';
/* world-dist-readiness-audit.test.cjs — DIST RE-STAMP READINESS AUDIT (2026-11-30 finish loop).
 * Test-only assertions: inventory completeness for host scripts inside/outside the
 * dist boot bundles, stale-state detectability, and no hardcoded current bundle hashes.
 * This test never calls boot-dist-guard.worldHtml() (that can auto-build) and never
 * writes dist or HTML. Receipt: ~/workspace/realm-finish-loop-2026-11-30/dist-readiness/RECEIPT.md
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

const ROOT = path.join(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const html = fs.readFileSync(path.join(PUB, 'SHADDAI-WORLD-3D.html'), 'utf8').replace(/\r\n/g, '\n');
const lines = html.split('\n');
const guard = require(path.join(ROOT, 'tools', 'boot-dist-guard.cjs'));
const P = guard.plan(html);
ok(!!P, 'boot-dist guard plan() finds the #boot-scripts template');

const tplStart = lines.findIndex((l) => l.includes('<template id="boot-scripts">')) + 1;
const tplEnd = lines.findIndex((l) => l.includes('</template>')) + 1;
const mainLine = lines.findIndex((l) => l.includes('type="module"') && l.includes('/world-main.js')) + 1;
ok(tplStart > 0 && tplEnd > tplStart, 'boot-scripts template bounds are present');
ok(mainLine > tplEnd, 'world-main module tag sits after the boot template');
ok(html.includes('window.__BOOT_BUNDLES = ['), 'host has a stamped __BOOT_BUNDLES line');
ok(html.includes('document.write(h)'), 'host has the bundle/originals document.write loader');

function lineOfIndex(idx) { return html.slice(0, idx).split('\n').length; }
function fileFor(src) { return path.join(PUB, src.split('?')[0].replace(/^\//, '')); }
function sizeFor(src) { try { return fs.statSync(fileFor(src)).size; } catch (e) { return -1; } }

const openings = [...html.matchAll(/<script([^>]*)>/g)].map((m) => {
  const attrs = m[1] || '';
  const src = (attrs.match(/src="([^"]+)"/) || [])[1] || null;
  const type = (attrs.match(/type="([^"]+)"/) || [])[1] || 'classic';
  return { line: lineOfIndex(m.index), src, type, real: !!src && src.startsWith('/') };
});
const external = openings.filter((s) => s.real);
const inline = openings.filter((s) => !s.real && !(s.src && s.src.includes('+')));
const inside = external.filter((s) => s.line > tplStart && s.line < tplEnd);
const outside = external.filter((s) => !(s.line > tplStart && s.line < tplEnd));

ok(external.length === inside.length + outside.length, 'external script inventory partitions into template + outside with no remainder');
ok(inside.length === P.srcs.length, 'guard plan src count equals independently parsed template script count (' + inside.length + ')');
ok(inline.some((s) => s.type === 'importmap'), 'inline inventory includes the importmap script');
ok(inline.some((s) => s.line > tplEnd && s.line < mainLine), 'inline inventory includes the bundle loader between template and world-main');

P.srcs.forEach((src) => ok(sizeFor(src) > 0, 'template script exists and is non-empty: ' + src));
outside.forEach((s) => ok(sizeFor(s.src) > 0, 'outside-bundle script exists and is non-empty: ' + s.src));

const norm = (src) => src.split('?')[0];
const insidePaths = new Set(inside.map((s) => norm(s.src)));
outside.forEach((s) => ok(!insidePaths.has(norm(s.src)), 'script is not both inside and outside the boot template: ' + s.src));

function zoneOf(s) {
  if (s.line < tplStart) return 'pre-template';
  if (s.line > tplEnd && s.line < mainLine) return 'post-bundle-pre-main';
  if (s.line === mainLine) return 'module-entry';
  if (s.line > mainLine) return 'post-main';
  return 'unclassified';
}
outside.forEach((s) => ok(zoneOf(s) !== 'unclassified', 'outside script has exactly one load zone: ' + s.src + ' (' + zoneOf(s) + ')'));
ok(external[0] && norm(external[0].src) === '/shd-user.js', 'per-user storage shim remains the first external script');
ok(outside.some((s) => norm(s.src) === '/world-main.js' && s.type === 'module'), 'world-main remains the module entry outside the classic bundles');

function before(a, b, msg) {
  const ia = html.indexOf(a), ib = html.indexOf(b);
  ok(ia > -1 && ib > -1 && ia < ib, msg);
}
before('/world-weapon-customization.js', '/world-weapons.js', 'weapon-customization loads before weapons after any re-stamp move');
before('/world-weapons.js', '/world-main.js?v=', 'weapons load before world-main after any re-stamp move');
before('/world-character-unlock.js', '/world-intro-pick.js', 'character-unlock loads before intro-pick after any re-stamp move');
before('/world-fishing.js', '/world-cooking.js', 'fishing loads before cooking after any re-stamp move');
before('/world-spawn-points.js', '/world-main.js?v=', 'spawn-points load before world-main after any re-stamp move');

const stampedNames = [...(html.match(/window\.__BOOT_BUNDLES = \[(.*?)\];/) || ['', ''])[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
ok(stampedNames.length === 3, 'stamped __BOOT_BUNDLES lists three boot bundles');
ok(P.names.length === 3, 'guard plan computes three boot bundles');
const stampedSrcs = [];
stampedNames.forEach((name) => {
  const f = path.join(PUB, name.replace(/^\//, ''));
  ok(fs.existsSync(f) && fs.statSync(f).size > 0, 'stamped bundle exists and is non-empty: ' + name);
  const body = fs.readFileSync(f, 'utf8');
  const srcs = [...body.matchAll(/\/\* @src ([^*]+) \*\//g)].map((m) => m[1].trim());
  ok(srcs.length > 0, 'stamped bundle carries @src inventory markers: ' + name);
  srcs.forEach((src) => { stampedSrcs.push(src); ok(sizeFor(src) > 0, 'stamped @src still resolves to a real file: ' + src); });
});

const stampedMainHash = (html.match(/\/world-main\.js\?v=([0-9a-z]+)"/) || [])[1] || '';
const checkOk = html.includes(P.bundlesLine) && P.names.every((name) => fs.existsSync(path.join(PUB, name))) && html.includes('/world-main.js?v=' + P.mainHash + '"');
const fresh = guard.fresh(P);
if (checkOk) {
  ok(fresh === true, 'fresh predicate agrees with build-dist --check predicate');
  ok(JSON.stringify(stampedNames) === JSON.stringify(P.names), 'fresh stamp: stamped bundle names equal plan names');
  ok(stampedMainHash === P.mainHash, 'fresh stamp: world-main hash equals plan hash');
} else {
  const reasons = [];
  if (!html.includes(P.bundlesLine)) reasons.push('bundlesLine differs');
  if (!P.names.every((name) => fs.existsSync(path.join(PUB, name)))) reasons.push('plan bundle file missing');
  if (stampedMainHash !== P.mainHash) reasons.push('world-main hash differs');
  ok(reasons.length > 0, 'stale stamp is explainable by the --check predicate: ' + reasons.join(', '));
  ok(fresh === false || stampedMainHash !== P.mainHash, 'stale stamp is not mistaken for fresh');
}

const currentHashes = stampedNames.map((name) => (name.match(/\.([0-9a-f]{10})\.js$/) || [])[1]).filter(Boolean);
if (stampedMainHash) currentHashes.push(stampedMainHash);
const testDir = path.join(ROOT, 'tools', 'tests');
const testFiles = fs.readdirSync(testDir).filter((f) => /\.test\.(cjs|mjs|js)$/.test(f) && f !== path.basename(__filename));
testFiles.forEach((f) => {
  const body = fs.readFileSync(path.join(testDir, f), 'utf8');
  currentHashes.forEach((h) => ok(!body.includes(h), 'no hardcoded current dist/main hash ' + h + ' in tools/tests/' + f));
});

const buildSrc = fs.readFileSync(path.join(ROOT, 'tools', 'build-dist.cjs'), 'utf8');
const guardSrc = fs.readFileSync(path.join(ROOT, 'tools', 'boot-dist-guard.cjs'), 'utf8');
ok(guardSrc.includes('<template id="boot-scripts">'), 'guard plan is scoped to the boot-scripts template');
ok(buildSrc.includes('bundlesLine') && buildSrc.includes('mainHash') && buildSrc.includes('world-main'), 'build-dist rewrites only the bundle line and world-main cache-buster in HTML');
ok(!buildSrc.includes('/world-spawn-points.js') && !buildSrc.includes('/world-weapon-customization.js'), 'build-dist alone does not fold named outside scripts; they must be moved into the template first');

console.log('world-dist-readiness-audit: ' + n + ' passed, 0 failed');
console.log('inventory: external=' + external.length + ' template=' + inside.length + ' outside=' + outside.length + ' inline=' + inline.length + ' stampedSrcs=' + stampedSrcs.length + ' planSrcs=' + P.srcs.length + ' checkOk=' + checkOk);
console.log('stamped=' + stampedNames.join(',') + ' plan=' + P.names.join(',') + ' mainStamped=' + stampedMainHash + ' mainPlan=' + P.mainHash);
