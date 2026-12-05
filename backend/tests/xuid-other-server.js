// Fixture server for xuid-other.test.js + the pre/post-fix probes — NOT a
// test file. Mounts the real routers that still read a raw x-user-id identity
// outside api-proxy-routes.js, on an ephemeral port, and prints
// `READY <port>`.
// NODE_ENV=production so softAuth ignores the raw x-user-id header (the
// deployed posture); REQUIRE_AUTH unset (= deployed false posture).
// Mounts mirror server-production.js (POST-fix): softAuth on /sparks and
// the brain; realms/pro-signals apply softAuth per-route themselves;
// prove-edge/profile apply softAuth at router level.
// Sparks runs on an ISOLATED economy file (no touch to backend/data),
// recreated fresh on every boot.
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
const express = require('express');
const fs = require('fs');
const path = require('path');
const { softAuth } = require('../auth-guard');
const { EconomyService, DevFileStore } = require('../economy-service');

const SCRATCH = '/home/hatch/workspace/scratch/xuid-other-2026-11-23';
const VIC = 'victim-2026-11-23-xuid';

async function main() {
  const app = express();
  app.use(express.json());

  // Isolated Sparks ledger, seeded with a victim balance.
  const ecoFile = path.join(SCRATCH, 'economy-isolated.json');
  try { fs.unlinkSync(ecoFile); } catch (_) {}
  const svc = new EconomyService({ store: new DevFileStore(ecoFile) });
  await svc.grantSparks(VIC, 10, 'seed', 'seed-victim-2026-11-23');
  app.use('/sparks', softAuth, require('../sparks-adapter-routes')(svc));

  app.use('/api/realms', require('../realms-routes'));
  app.use('/api/prove-edge', require('../routes/prove-edge'));
  app.use('/api/profile', require('../profile-routes'));
  app.use('/api', softAuth, require('../brain-server'));
  app.use('/api/pro-signals', require('../routes/pro-signals'));

  const server = app.listen(0, () => {
    console.log('READY ' + server.address().port);
  });
}

main().catch((e) => { console.error('fixture boot failed:', e); process.exit(1); });
