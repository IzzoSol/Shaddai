/* world-forge-ui.test.cjs — player-facing Forge + exp UI (2026-11-30).
 * Proves the window reads real gear/recipe/resource/exp state, explains needs
 * in plain have/need terms, blocks honestly, and keeps proposal labelling. */
const vm = require('vm'), fs = require('fs');
let ok = 0, bad = 0;
function t(n, c) { c ? ok++ : (bad++, console.log('FAIL', n)); }
const store = {}; let sparks = 5000;
const ctx = { console, localStorage: { getItem: k => store[k] || null, setItem: (k, v) => store[k] = v },
  ShdSparks: { get: () => sparks, spend: n => { if (sparks < n) return false; sparks -= n; return true; }, add: n => { sparks += n; } } };
ctx.window = ctx; vm.createContext(ctx);
['world-buffs.js', 'world-gadgets.js', 'world-practice.js', 'world-move-upgrades.js', 'world-gear.js', 'world-forge-ui.js'].forEach(f =>
  vm.runInContext(fs.readFileSync('public/' + f, 'utf8'), ctx));
const G = ctx.WorldGadgets, GEAR = ctx.WorldGear, MU = ctx.WorldMoveUpgrades, UI = ctx.WorldForgeUI;

t('forge UI module loads with models', !!UI && typeof UI.forgeModel === 'function' && typeof UI.progressModel === 'function');
t('three forgeable shields only', UI.SHIELDS.join(',') === 'buckler,tower,aegis');

let m = UI.forgeModel('buckler');
t('unowned buckler model uses real price and balance', !m.owned && m.price === 150 && m.sparksHave === 5000 && m.canBuy === true && m.blocker === '');
t('plain effect text comes from catalog', UI.effectText(GEAR.CATALOG[0], 1) === 'Blocks 15% of damage' && UI.effectText(GEAR.CATALOG[0], 2) === 'Blocks 20% of damage');
t('barrier effect text is plain', /Soaks 60 damage/.test(UI.effectText(GEAR.CATALOG[2], 1)));

let h = UI.html();
t('window has plain three-step forge language', /THE FORGE/.test(h) && /Pick your gear/.test(h) && /Get this gear/.test(h));
t('controls are real buttons', (h.match(/<button/g) || []).length >= 6);
t('no emoji bolt in UI', !h.includes('⚡'));

t('buy buckler through real gear module', GEAR.buy('buckler').ok && sparks === 4850);
m = UI.forgeModel('buckler');
t('owned model exposes next level and effect', m.level === 1 && m.nextLevel === 2 && m.effectNext === 'Blocks 20% of damage');
t('needs include real resource and Sparks', m.needs.length === 2 && m.needs[0].id === 'bloodwood-bark' && m.needs[0].have === 0 && m.needs[0].need === 1 && m.needs[1].need === 200);
t('short resource blocks forge with plain reason', m.canForge === false && /need 1 more Bloodwood Bark/.test(m.blocker));
h = UI.html();
t('needs render as have/need chips', /You have 0 · Need 1/.test(h) && /You have 4850 · Need 200/.test(h));
t('disabled forge explains nothing is spent if it fails', /FORGE — LEVEL 2/.test(h) && /Nothing is spent if it fails/.test(h));

t('grant recipe resource', G.grant('bloodwood-bark', 1).ok);
m = UI.forgeModel('buckler');
t('ready model can forge', m.canForge === true && m.needs.every(n => n.ok) && m.blocker === '');
const up = GEAR.upgrade('buckler');
t('real upgrade lands and spends exactly shown costs', up.ok && sparks === 4650 && G.count('bloodwood-bark') === 0);
m = UI.forgeModel('buckler');
t('model advances to next real recipe', m.level === 2 && m.needs[0].id === 'ember-shard' && m.needs[1].need === 400);
const fp = UI.forgingProgress();
t('forging progress reads real exp', fp.exp === 1 && fp.tier === 0 && fp.toNext === 9 && fp.pct === 10);

MU.gainExp('combat', 3);
const rows = UI.progressModel();
t('progress model covers six families', rows.length === 6 && rows.map(r => r.family).join(',') === 'combat,swim,fishing,forging,cooking,farming');
t('progress model carries real exp and moves', rows[0].exp === 3 && rows[0].moves.length === 6 && rows[0].moves[0].now.length > 3 && rows[0].moves[0].next.length > 3);
UI._setView({ tab: 'progress', sel: 'buckler', result: null });
h = UI.html();
t('progress UI is visual plain language', /Your progress/.test(h) && /You get now:/.test(h) && /Next tier gives:/.test(h) && /exp to Tier 1/.test(h));
t('proposal thresholds stay labelled', /Tier steps are a <b>proposal<\/b>/.test(h));
t('progress UI says exp never costs or pays Sparks', /Exp never costs or pays Sparks/.test(h));

G.grant('ember-shard', 1);
t('second upgrade reaches max', GEAR.upgrade('buckler').ok && sparks === 4250);
m = UI.forgeModel('buckler');
t('max-level model blocks plainly', m.level === 3 && m.canForge === false && /Top level/.test(m.blocker));

const src = fs.readFileSync('public/world-forge-ui.js', 'utf8');
const host = fs.readFileSync('public/SHADDAI-WORLD-3D.html', 'utf8');
const gearSrc = fs.readFileSync('public/world-gear.js', 'utf8');
t('window uses emerald standard and gamepad scope', /shd-window/.test(src) && /data-gamepad-scope/.test(src) && /forgePanel/.test(src));
t('holographic neon depth layer is present', /fu-holo/.test(src) && /fu-gear-orb/.test(src) && /fu-forge-btn::before/.test(src) && /repeating-linear-gradient/.test(src) && /fu-bar-fill/.test(src));
t('controller focus ring and reduced motion stay guarded', /button:focus-visible/.test(src) && /prefers-reduced-motion/.test(src) && /outline:3px solid/.test(src));
t('host loads forge UI after gear', host.indexOf('/world-gear.js') < host.indexOf('/world-forge-ui.js'));
t('armory opens the forge window', /OPEN THE FORGE/.test(gearSrc) && /WorldForgeUI\.open/.test(gearSrc));
UI._setView({ tab: 'forge', sel: 'buckler', result: null });
t('forge window offers weapon customization (colour/style/length)', /data-fu="customize"/.test(UI.html()) && /Customize weapon — colour, style, length/.test(UI.html()));
t('customize click closes forge and opens customizer, toast fallback if loading', /a === 'customize'/.test(src) && /WorldWeaponCustomizerUI/.test(src) && /close\(\); W\.open\(\)/.test(src) && /Weapon customizer is still loading/.test(src));
t('host loads weapon customization + customizer UI scripts', host.includes('/world-weapon-customization.js') && host.includes('/world-weapon-customizer-ui.js'));
t('no Sparks minted by UI flow', sparks === 4250);

console.log(bad ? 'FAIL' : 'ok', ok, 'pass'); process.exit(bad ? 1 : 0);
