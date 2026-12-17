// Telegram two-bot consolidation tests (2026-12-04).
'use strict';
const assert = require('assert');
const bots = require('../../backend/telegram-bots');
let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
function btnTexts(kb) { return kb.inline_keyboard.flat().map(b => b.text); }
function btnData(kb) { return kb.inline_keyboard.flat().map(b => b.callback_data); }

test('main menu has Agents/Temple/Realm/Music/Help/Admin', () => {
  const t = btnTexts(bots.mainMenuKeyboard()).join(' ');
  for (const w of ['Agents', 'Temple', 'Realm', 'Music', 'Help', 'Admin']) assert(t.includes(w), 'missing ' + w);
});
test('signals menu has calls/leaderboard/price/rug/stats/news/elixir/pro/help/admin', () => {
  const t = btnTexts(bots.signalsMenuKeyboard()).join(' ');
  for (const w of ['Live calls', 'Leaderboard', 'Price', 'Rug-check', 'Stats', 'News', 'Elixir', 'Pro Signals', 'Help', 'Admin']) assert(t.includes(w), 'missing ' + w);
  assert(btnData(bots.signalsMenuKeyboard()).includes('menu:prosignals'));
  assert(btnData(bots.signalsMenuKeyboard()).includes('menu:elixir'));
});
test('routing keeps trading off main and agents off signals', () => {
  assert.strictEqual(bots.routeCommand('main', 'active'), 'signals');
  assert.strictEqual(bots.routeCommand('main', 'price'), 'signals');
  assert.strictEqual(bots.routeCommand('signals', 'oracle'), 'main');
  assert.strictEqual(bots.routeCommand('signals', 'music'), 'main');
  assert.strictEqual(bots.routeCommand('main', 'oracle'), 'ok');
  assert.strictEqual(bots.routeCommand('signals', 'active'), 'ok');
  assert.strictEqual(bots.routeCommand('main', 'zerox'), 'ok');
  assert.strictEqual(bots.routeCommand('signals', 'elixir'), 'ok');
  assert.strictEqual(bots.routeCommand('main', 'elixir'), 'signals');
});
test('admin guard accepts env admin, rejects others and unset env', () => {
  assert.strictEqual(bots.isAdmin(12345, { SHADDAI_ADMIN_ID: '12345' }), true);
  assert.strictEqual(bots.isAdmin(999, { SHADDAI_ADMIN_ID: '12345' }), false);
  assert.strictEqual(bots.isAdmin(12345, {}), false);
  assert.strictEqual(bots.isAdmin(null, { SHADDAI_ADMIN_ID: '12345' }), false);
});
test('tokens read env only; missing token disables cleanly', () => {
  assert.strictEqual(bots.tokenFor('main', {}), '');
  assert.strictEqual(bots.tokenFor('signals', {}), '');
  assert.strictEqual(bots.tokenFor('signals', { TELEGRAM_SIGNALS_BOT_TOKEN: 'x' }), 'x');
  assert.strictEqual(bots.tokenFor('main', { TELEGRAM_SIGNALS_BOT_TOKEN: 'x' }), '');
});
test('pro signals card is info-only: no prices, no payment links', () => {
  const s = bots.proSignalsCardText();
  assert(/coming soon/i.test(s));
  assert(!/\$\d/.test(s), 'price found');
  assert(!/https?:\/\//.test(s), 'link found');
});
test('start texts name their bot and cross-point', () => {
  assert(bots.mainStartText({}).includes('SHADDAI'));
  assert(bots.signalsStartText({}).includes('SHADDAI SIGNALS'));
  assert(/DYOR/.test(bots.signalsStartText({})));
});
test('command lists are split per bot', () => {
  const m = bots.MAIN_COMMANDS.map(c => c.command);
  const s = bots.SIGNALS_COMMANDS.map(c => c.command);
  assert(m.includes('oracle') && !m.includes('active'));
  assert(s.includes('active') && s.includes('elixir') && s.includes('prosignals') && !s.includes('oracle'));
});
console.log(`\ntelegram-two-bot: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
