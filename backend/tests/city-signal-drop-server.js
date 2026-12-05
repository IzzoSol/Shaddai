// Fixture server for city-signal-drop.test.js — NOT a test file.
// Mounts the REAL city router (backend/city-routes.js) on an ephemeral
// port with an ISOLATED economy ledger (no touch to backend/data) and
// prints `READY <port>`.
// NODE_ENV=production so softAuth ignores the raw x-user-id header (the
// deployed posture); REQUIRE_AUTH unset (= deployed false posture).
// JWT_SECRET is inherited from the test process (fixed test secret), so
// tokens the test mints verify here.
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const fs = require('fs');
const path = require('path');
const { EconomyService, DevFileStore } = require('../economy-service');

const SCRATCH = '/home/hatch/workspace/scratch/city-signal-drop-2026-11-24';
const PAYER = 'payer-2026-11-24';
const VICTIM = 'victim-2026-11-24';

async function main() {
  fs.mkdirSync(SCRATCH, { recursive: true });
  const svc = new EconomyService({
    store: new DevFileStore(path.join(SCRATCH, 'economy-isolated.json')),
  });
  // 1 Spark = 100 units each: payer can afford exactly two 50-unit drops.
  await svc.grantSparks(PAYER, 1, 'seed', 'seed-payer-2026-11-24');
  await svc.grantSparks(VICTIM, 1, 'seed', 'seed-victim-2026-11-24');

  const app = express();
  app.use(express.json());
  app.use('/api/city', require('../city-routes')(svc));

  const server = app.listen(0, () => {
    console.log('READY ' + server.address().port);
  });
}

main().catch((e) => { console.error('fixture boot failed:', e); process.exit(1); });
