/**
 * terminal-bridge.js — Terminal ⇄ Telegram bridge (journal + optional runner).
 *
 * SECURITY (2026-12 sweep C1): this used to be an UNAUTHENTICATED remote code
 * execution endpoint — isAdmin() returned true when SHADDAI_ADMIN_ID was unset,
 * GET /tg echoed the admin id so anyone could pass it as chatId, and the runner
 * was an escapable node:vm. Now:
 *   - every route requires an admin (requireAdminUser: ADMIN_EMAILS or
 *     ADMIN_TOKEN) — fails closed in production when neither is configured;
 *   - the Telegram admin pin also fails CLOSED when SHADDAI_ADMIN_ID is unset;
 *   - the admin id is never returned;
 *   - code runs only via lib/sandbox.js (disabled by default, isolated-vm).
 */
const express = require('express');
const tgc = require('./tg-code');
const { requireAdminUser } = require('../auth-guard');

const router = express.Router();
router.use(express.json({ limit: '16kb' }));
router.use(requireAdminUser);

function telegramAdminConfigured() {
  return !!String(process.env.SHADDAI_ADMIN_ID || '').trim();
}

router.get('/tg', (req, res) => {
  const j = tgc.load().slice(-60).reverse();
  res.json({ ok: true, count: j.length, journal: j, adminConfigured: telegramAdminConfigured(), status: tgc.status() });
});

router.post('/tg', async (req, res) => {
  try {
    const text = String((req.body && (req.body.text || req.body.code)) || '').trim();
    if (!text) return res.status(400).json({ ok: false, error: 'no code/text' });
    if (text.length > 10000) return res.status(400).json({ ok: false, error: 'too long' });
    if (!telegramAdminConfigured()) return res.status(503).json({ ok: false, error: 'SHADDAI_ADMIN_ID is not configured' });
    if (req.body.code) {
      const entry = await tgc.runCode(text, 'admin-terminal');
      return res.json({ ok: true, entry });
    }
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const admin = String(process.env.SHADDAI_ADMIN_ID).trim();
    let sent = false;
    if (token) {
      try {
        const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: admin, text: text.slice(0, 4000) })
        }).then((x) => x.json());
        sent = !!r.ok;
      } catch (e) { /* offline */ }
    }
    return res.json({ ok: true, sent });
  } catch (e) {
    console.error('[terminal-bridge]', e && e.message);
    return res.status(500).json({ ok: false, error: 'terminal error' });
  }
});

module.exports = router;
