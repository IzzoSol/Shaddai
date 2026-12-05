// Fixture server for arcade-battle.test.js — NOT a test file.
// Mounts the REAL arcade router (as in prod, mounted at /api/arcade in
// server-production.js) at the production path on an ephemeral port and
// prints `READY <port>` on stdout. Run by the test in a child process;
// the test kills this process. The battle routes are public GETs and
// read-only (meta computes from the engine, leaderboard reads
// battle-results.json), so no data snapshot/restore is needed.
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/arcade', require('../arcade-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
