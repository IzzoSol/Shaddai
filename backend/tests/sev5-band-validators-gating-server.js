// Fixture server for sev5-band-validators-gating.test.js — NOT a test file.
// Mounts the real signal-engine-v2, signal-levels, signal-meta-forensics,
// signal-scoring-v3 and signal-discovery routers at production paths on an
// ephemeral port and prints `READY <port>` on stdout. Run by the test in a
// child process; the test kills this process.
// NOTE: mounting signal-discovery starts its 30s discovery interval (and an
// immediate cycle) and signal-engine-v2 starts its peak-multiplier interval;
// both are pre-existing module-load behaviour. The test snapshots and
// restores tg-calls.json / early-call-candidates.json.
process.env.NODE_ENV = 'test';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const app = express();
app.use(express.json());
app.use('/api/signal-engine', require('../routes/signal-engine-v2'));
app.use('/api/signal-levels', require('../routes/signal-levels'));
app.use('/api/signal-meta-forensics', require('../routes/signal-meta-forensics'));
app.use('/api/signal-scoring', require('../routes/signal-scoring-v3'));
app.use('/api/signal-discovery', require('../routes/signal-discovery').router);
const server = app.listen(0, () => {
  console.log('READY ' + server.address().port);
});
