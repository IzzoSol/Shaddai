const express = require('express');
const characterRoutes = require('./characterServer');
const marketRoutes = require('./marketServer');
const questRoutes = require('./questServer');
const plotRoutes = require('./plotServer');
const bonusRoutes = require('./bonusServer');
const dailyRoutes = require('./dailyServer');
const agentRoutes = require('./agentServer');
const skillsRoutes = require('./skillsServer');
const sparksRoutes = require('./sparksRoutes');
const schedulerRoutes = require('./jobs/scheduler');

const app = express();
app.use(express.json());
// Dev-only CORS: game.html is served by the main backend on a different
// port/origin than this standalone MMO server, so the browser needs this
// to allow the fetch() calls in public/js/mmo-client.js.
// OWASP: never wildcard CORS on a credentialed API. Allowlist via
// CORS_ORIGINS env (comma-separated); default = local dev origins only.
const CORS_ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000').split(',').map((s) => s.trim());
app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  if (CORS_ORIGINS.includes(origin)) res.header('Access-Control-Allow-Origin', origin);
  res.header('Vary', 'Origin');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, x-user-id, Authorization, Idempotency-Key');
  // Security headers (OWASP Secure Headers baseline)
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('X-Frame-Options', 'DENY');
  res.header('Referrer-Policy', 'no-referrer');
  res.header('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Mount route groups
app.use('/character', characterRoutes);
app.use('/market', marketRoutes);
app.use('/quest', questRoutes);
app.use('/plot', plotRoutes);
app.use('/bonus', bonusRoutes);
app.use('/daily', dailyRoutes);
app.use('/agent', agentRoutes);
const ext = require('./externalAgents'); app.use('/xagent', ext.xagent); app.use('/jobs', ext.jobs);   // external agents (Grok/Muse/...) + jobs market
app.use('/skills', skillsRoutes);
app.use('/sparks', sparksRoutes);   // server-authoritative Sparks (x-user-id) — public/sparks-ledger.js reads through it

// Scheduler exposes a /health view of registered jobs
app.use('/scheduler', schedulerRoutes);

// Simple health check
app.get('/', (req, res) => res.send('SHADDAI 2D MMO core server running'));

// Start server on port 3001 (different from the client dev server)
const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`🚀 SHADDAI MMO server listening on http://localhost:${PORT}`);
});