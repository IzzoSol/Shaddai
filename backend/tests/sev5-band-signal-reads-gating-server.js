// Fixture server for sev5-band-signal-reads-gating.test.js — NOT a test file.
// Mounts the real pro-signals, signal-engine-v2, signal-discovery routers
// and the real api-proxy-routes router (for /signals/post) at production
// paths on an ephemeral port and prints `READY <port>` on stdout. Run by
// the test in a child process; the test kills this process.
// NOTE: GET /api/signals/calls + GET /api/generated-files are app-level
// routes defined directly in server-production.js (not routers) — they are
// NOT covered by this fixture; they are verified by the live port-8975
// re-probe instead (anon 401 / signed-in 200).
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/pro-signals', require('../routes/pro-signals'));
app.use('/api/signal-engine', require('../routes/signal-engine-v2'));
app.use('/api/signal-discovery', require('../routes/signal-discovery').router);
app.use('/api', require('../api-proxy-routes'));
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
