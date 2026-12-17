// world-visual-detail.test.cjs — detail asset builders + budgets (2026-11-30).
const path = require('path');
const root = path.join(__dirname, '..', '..');
const S = require(path.join(root, 'public/world-splats.js'));
const D = require(path.join(root, 'public/world-visual-detail.js'));
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }

// Budgets: phone stays under the splat governor phone cap.
{
  ok(D.detailBudget('phone').fxCap <= S.TIERS.phone, 'phone fx cap within governor');
  ok(D.detailBudget('ultra').assetSplats > D.detailBudget('phone').assetSplats, 'tiers scale asset detail');
  ok(D.detailBudget('nope') === D.BUDGETS.desktop, 'unknown tier falls back to desktop');
}

// Detail asset cloud: anisotropic facets, deterministic, budgeted.
{
  const c = D.makeDetailAssetCloud(S, { tier: 'desktop', seed: 7 });
  const st = D.assetStats(c);
  ok(c.count === D.BUDGETS.desktop.assetSplats, 'asset cloud matches tier budget');
  ok(st.alive > c.count * 0.9, 'asset cloud mostly alive');
  ok(st.aniso > st.alive * 0.4, 'asset facets are anisotropic');
  ok(st.maxRatio > 3, 'asset facet stretch ratio');
  const c2 = D.makeDetailAssetCloud(S, { tier: 'desktop', seed: 7 });
  ok(c.positions[100] === c2.positions[100] && c.colors[101] === c2.colors[101], 'asset cloud deterministic');
  const phone = D.makeDetailAssetCloud(S, { tier: 'phone', seed: 7 });
  ok(phone.count < c.count, 'phone asset cloud smaller');
}

// Slice-stack trim spec: stacked shrinking layers, three tones.
{
  const spec = D.sliceStackTrimSpec({ segments: 24, radius: 1.2 });
  ok(spec.length === 3, 'trim has three layers');
  ok(spec[0].radius > spec[1].radius && spec[1].radius > spec[2].radius, 'trim layers shrink upward');
  ok(spec[2].tone === 'top' && spec[0].tone === 'shade', 'trim tones top/shade');
  ok(spec.every(l => l.count === 24), 'trim segment counts');
}

// quatAlignY sanity.
{
  const q = D.quatAlignY(0.2, 1, 0);
  ok(Math.abs(Math.hypot(...q) - 1) < 1e-6, 'quatAlignY normalized');
  ok(D.quatAlignY(0, 0, 0)[3] === 1, 'quatAlignY degenerate identity');
}

console.log(`\nworld-visual-detail: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
