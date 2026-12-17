'use strict';

/**
 * Deployed smoke CLI (Release Gate G3, 2026-11-27).
 *
 * Usage: SMOKE_BASE_URL=https://<deployment> node backend/deployed-smoke.js
 *    or: node backend/deployed-smoke.js https://<deployment>
 *
 * Runs the health + critical-journey checks in
 * lib/deployed-smoke against a live deployment and exits 0
 * only when every check passes. Safe against production: no
 * credentials, no money moves, no records written. Run it
 * after every deploy; a FAIL line names the exact journey
 * that broke. Local proof lives in deployed-smoke.test.js
 * (stub deployment); the deployed run itself is owed once
 * the site is back.
 */

const { runSmokeChecks } = require('./lib/deployed-smoke');

async function main() {
  const base = process.env.SMOKE_BASE_URL || process.argv[2] || 'http://127.0.0.1:3000';
  const result = await runSmokeChecks(base);
  for (const c of result.checks) {
    console.log(`[smoke] ${c.ok ? 'PASS' : 'FAIL'} ${c.name} (${c.status}) ${c.detail}`);
  }
  const passed = result.checks.filter((c) => c.ok).length;
  console.log(`SMOKE ${result.ok ? 'PASS' : 'FAIL'} ${passed}/${result.checks.length} base=${result.baseUrl} checkedAt=${result.checkedAt}`);
  // Exit explicitly once output is flushed: fetch keep-alive
  // sockets would otherwise hold a deploy script open.
  await new Promise((resolve) => process.stdout.write('', resolve));
  process.exit(result.ok ? 0 : 1);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`[smoke] FAIL runner ${e && e.message ? e.message : e}`);
    process.exitCode = 1;
  });
}

module.exports = { main };
