// Retired 2026-12-04: Virtuals folds into the main Shaddai bot (/virtuals
// card lives there). This launcher now starts the main bot so old process
// entries keep working without a separate Virtuals bot.
process.chdir(__dirname);
require('dotenv').config();
try {
  const bot = require('./telegram-bot');
  bot.startTelegramBot();
  console.log('[tg-virtuals-launcher] folded into main Shaddai bot. Keeping process alive.');
} catch (e) {
  console.error('[tg-virtuals-launcher] FAILED:', e && e.stack || e);
  process.exit(1);
}
setInterval(() => {}, 1 << 30);
process.on('SIGINT', () => process.exit(0));
process.on('SIGTERM', () => process.exit(0));
