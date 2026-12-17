// node tools/tests/world-navi-command-deck.test.cjs — Navi command deck (2026-11-30).
const fs = require('fs'), path = require('path'), assert = require('assert');
const deck = require(path.join(__dirname, '..', '..', 'public', 'world-navi-command-deck.js'));
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-navi-command-deck.js'), 'utf8');
const host = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'SHADDAI-WORLD-3D.html'), 'utf8');
let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };

t('host loads the deck after Navi chat', () => {
  assert(host.includes('/world-navi-command-deck.js'), 'deck script missing from host');
  assert(host.indexOf('/world-navi-command-deck.js') > host.indexOf('/world-navi-chat.js'), 'deck must load after Navi chat');
  assert(host.includes('/js/agent-markets.js'), 'Agent Markets paper engine missing from host');
  assert(host.indexOf('/js/agent-markets.js') < host.indexOf('/world-navi-command-deck.js'), 'paper engine must load before the deck');
});

t('inventory reads the real bag and totals it', () => {
  const p = deck.summarizeInventory({ ShdInv: { all: () => ({ 'raw-fish': 2, 'ember-shard': 1, 'empty': 0 }), lastReceipt: () => ({ type: 'add' }) } });
  assert.strictEqual(p.status, 'Connected');
  assert.strictEqual(p.totalKinds, 2); assert.strictEqual(p.totalUnits, 3);
  assert(p.items[0].name === 'raw fish' && p.items[0].count === 2);
  const off = deck.summarizeInventory({});
  assert.strictEqual(off.status, 'Not connected');
});

t('map uses the existing Navi radar/map toggle state', () => {
  let view = 'map';
  const p = deck.summarizeMap({ Navi: { pins: () => [{ x: 10, z: 20, kind: 'quest' }], mapView: () => view }, NaviState: { waypoint: { x: 1, z: 2, label: 'Gate' } }, playerPos: { x: 0, z: 0 } });
  assert.strictEqual(p.view, 'map'); assert.strictEqual(p.status, 'Connected');
  assert(p.lines.join(' ').includes('Waypoint: Gate'));
  assert(/Navi\.setMapView/.test(src), 'deck toggle must call Navi.setMapView');
});

t('marketplace prices come only from Bazaar records', () => {
  const p = deck.summarizeBazaar({ state: 'ready', data: { ok: true, listings: [{ name: 'Real listing', kind: 'item', price: 7, seller: 'seller1', status: 'live' }] } });
  assert.strictEqual(p.listings[0].price, 7);
  const html = deck.panelHtml(p);
  assert(html.includes('7 Sparks'), 'record price must render');
  const off = deck.summarizeBazaar({ state: 'offline' });
  assert.strictEqual(off.status, 'Not connected'); assert.strictEqual(off.listings.length, 0);
});

t('PayBox shows approval state; paper trading says plainly when not connected', () => {
  const p = deck.summarizePayBox({ state: 'ready', permissions: { permissions: [{ status: 'active' }, { status: 'revoked' }] }, receipts: { receipts: [{ status: 'recorded' }] } });
  assert.strictEqual(p.activePermissions, 1);
  assert.strictEqual(p.paper, null, 'no Agent Markets module = no paper summary');
  const html = deck.panelHtml(p);
  assert(/Approval stays in PayBox/.test(html));
  assert(/Paper trading is not connected in this view/.test(html), 'offline paper state must be plain');
  assert(!/pb-propose|Sparks/.test(html), 'no paper form without the module');
});

t('PayBox paper proposals ride the Agent Markets path (PAPER only)', () => {
  const AM = {
    state: () => ({ cash: 9900, proposals: [{ id: 'PROP-TEST1', agent: 'ZEROX', venue: 'solana', pair: 'SOL', usd: 100, price: 212.4, source: 'DexScreener SOL · live read', status: 'pending-paybox' }],
      receipts: [{ id: 'RCPT-AM-TEST', kind: 'REFUSED', detail: 'ZEROX solana SOL — size exceeds mandate max' }] }),
    proposeSwap: () => Promise.resolve({}), decideProposal: () => ({}), feed: { ok: true }
  };
  const p = deck.summarizePayBox({ state: 'offline' }, { AgentMarkets: AM });
  assert.strictEqual(p.paper.cash, 9900);
  assert.strictEqual(p.paper.pending.length, 1);
  // One clear status line even when the remote approval read is offline.
  assert.strictEqual(p.status, 'PAPER connected');
  assert.strictEqual(p.statusLine, 'PAPER connected · Feed PROVEN · Mandates enforced');
  const html = deck.panelHtml(p);
  assert(/Propose \(PAPER\)/.test(html), 'paper propose control missing');
  assert(/Approve \(PAPER\)/.test(html) && /pb-approve:PROP-TEST1/.test(html), 'PayBox approval control missing');
  assert(/RCPT-AM-TEST/.test(html), 'receipt must show');
  assert(!/not connected right now/.test(html), 'status must not contradict a working paper path');
  assert(!/LIVE\)|private key|Sparks/.test(html), 'paper panel must never offer live or keys');
  assert(/AM\.proposeSwap\(AM\.state\(\)/.test(src) && /AM\.decideProposal\(AM\.state\(\)/.test(src), 'deck must call the dashboard paper path, not a parallel one');
});

t('Connect your PayBox: address only, connected state, live stays gated', () => {
  const AM = { state: () => ({ cash: 10000, proposals: [], receipts: [] }), proposeSwap: () => Promise.resolve({}), decideProposal: () => ({}), feed: { ok: false } };
  const off = deck.summarizePayBox({ state: 'offline' }, { AgentMarkets: AM });
  assert.strictEqual(off.connection.connected, false);
  assert.strictEqual(off.statusLine, 'PAPER connected · Feed UNKNOWN · Mandates enforced');
  const offHtml = deck.panelHtml(off);
  assert(/Connect your PayBox/.test(offHtml) && /data-pb-addr/.test(offHtml) && /pb-connect/.test(offHtml), 'connect flow missing');
  assert(/keys never enter Shaddai/.test(offHtml), 'no-keys rule must be on the surface');
  const on = deck.summarizePayBox({ state: 'offline' }, { AgentMarkets: AM, PayBoxConnection: { address: '0x1234567890abcdef1234567890abcdef12345678' } });
  assert.strictEqual(on.connection.connected, true);
  assert.strictEqual(on.connection.addressShort, '0x1234…5678');
  const onHtml = deck.panelHtml(on);
  assert(/Connected · 0x1234…5678/.test(onHtml) && /pb-disconnect/.test(onHtml), 'connected state missing');
  const bad = deck.summarizePayBox({ state: 'offline' }, { AgentMarkets: AM, PayBoxConnection: { address: 'not-an-address' } });
  assert.strictEqual(bad.connection.connected, false, 'invalid address must not connect');
  // Live is visible but gated with named blockers and a disabled control.
  assert(/Live trading · GATED/.test(onHtml), 'gated live card missing');
  ['Venue eligibility not verified', 'Verified write path pending', 'Mandate must be set', 'Live lock is off'].forEach(b => assert(onHtml.includes(b), 'blocker missing: ' + b));
  assert(/disabled/.test(onHtml) && /Live unavailable/.test(onHtml), 'live control must be disabled');
  assert(!/pb-live|data-a="live/.test(onHtml), 'no live execution action may exist');
});

t('one PayBox surface, two doors: Navi terminal and home office', () => {
  assert.strictEqual(typeof deck.openPayBox, 'function', 'openPayBox door missing');
  assert(/Home office terminal/.test(src) && /Navi terminal/.test(src), 'both door labels must exist');
  const offices = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-offices.js'), 'utf8');
  assert(/openPayBox\('home-office'\)/.test(offices), 'home office must open the same PayBox surface');
  assert(/PAYBOX TRADING TERMINAL/.test(offices), 'office panel PayBox door missing');
});

t('radio reads rotation tracks without claiming a fake station', () => {
  const p = deck.summarizeRadio({ state: 'ready', data: { ok: true, tracks: [{ title: 'Track One', artist: 'Artist One' }] } }, { _radio: { isOpen: () => true } });
  assert.strictEqual(p.tracks[0].title, 'Track One'); assert.strictEqual(p.playerOpen, true);
  const off = deck.summarizeRadio({ state: 'offline' }, {});
  assert.strictEqual(off.status, 'Not connected');
});

t('bots and Academy read real status sources', () => {
  const bots = deck.summarizeBots({ WorldBots: { ROSTER: [{ id: 'a' }, { id: 'b' }], def: id => ({ name: id === 'a' ? 'RIVET' : 'STRIDE', kind: 'walking' }), state: () => ({ active: 'a', owned: [{ id: 'a', bodyState: 'active', follow: 'follow', hp: 90, skills: ['carry'], storage: ['x'] }] }) } });
  assert.strictEqual(bots.bots[0].name, 'RIVET'); assert.strictEqual(bots.bots[0].hp, 90);
  const ac = deck.summarizeAcademy({ ShdAcademyCode: { current: () => '123456', secondsLeft: () => 42 }, WorldLink: { progress: () => ({ state: 'ready', agents: [{ id: 'A' }] }) } });
  assert(ac.lines.join(' ').includes('123456')); assert(ac.lines.join(' ').includes('connected'));
});

t('deck html has all eight panels, window standard, phone layout', () => {
  const state = deck.buildState({
    Navi: { pins: () => [], mapView: () => 'radar', chatName: () => 'Tester' }, NaviState: { chat: { channel: 'Nearby', log: [] } },
    ShdInv: { all: () => ({}) }, WorldBots: { ROSTER: [], state: () => ({ owned: [], active: null }) },
    ShdAcademyCode: { current: () => '654321', secondsLeft: () => 9 }, WorldLink: { progress: () => ({ state: 'offline', agents: [] }) }
  }, { bazaar: { state: 'offline' }, paybox: { state: 'offline' }, radio: { state: 'offline' } });
  const html = deck.deckHtml(state);
  ['Map / Radar', 'Inventory', 'Chat', 'Marketplace', 'PayBox', 'Radio', 'Bots', 'Academy'].forEach(x => assert(html.includes(x), x + ' panel missing'));
  assert((html.match(/shd-window/g) || []).length >= 8, 'panels must use window standard class');
  assert(/@media\(max-width:620px\)/.test(src) && /grid-template-columns:1fr/.test(src), 'phone single-column layout missing');
  assert(!/[\u{1F300}-\u{1FAFF}]/u.test(src), 'no emoji icons in deck');
});

console.log(`${pass} passed, 0 failed`);
