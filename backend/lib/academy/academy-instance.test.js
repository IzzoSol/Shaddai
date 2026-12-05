'use strict';
delete process.env.DATABASE_URL;
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { runAll, tmpDir, sampleSkill } = require('./testkit');
const { EconomyService } = require('../../economy-service');
const inst = require('./academy-instance');
const { RUBRICS } = require('./curriculum');

const SERVER = path.join(__dirname, '..', '..', 'server-production.js');

runAll('academy-instance', {
  'buildAcademy wires the core with injected dependencies'() {
    const economy = new EconomyService({ filePath: path.join(tmpDir(), 'economy.json') });
    const operatives = { get: () => null, update: () => null };
    const a = inst.buildAcademy({ dir: tmpDir(), economy, operatives, judge: async () => ({ scores: {} }), hooks: { passed() {}, failed() {}, homeworkImproved() {}, taught() {}, classCompleted() {} } });
    assert.strictEqual(typeof a.finishExam, 'function');
    assert.ok(a.registry.publish(sampleSkill()).ok);
  },
  'buildAcademy seeds the curriculum only when asked, and seeding twice changes nothing'() {
    const mk = (seed) => inst.buildAcademy({ dir: tmpDir(), seed, economy: new EconomyService({ filePath: path.join(tmpDir(), 'economy.json') }), operatives: { get: () => null, update: () => null }, judge: async () => ({ scores: {} }), hooks: { passed() {}, failed() {}, homeworkImproved() {}, taught() {}, classCompleted() {} } });
    assert.strictEqual(mk(false).registry.list({}).length, 0);
    const a = mk(true);
    assert.strictEqual(a.registry.list({}).length, 11);
    assert.strictEqual(a.press.list({}).length, 11);
    assert.deepStrictEqual(inst.seed(a), { rubrics: 0, benchmarks: 0, skills: 0, books: 0, skipped: RUBRICS.length + 33 });
  },
  'default judge goes through the llm router lazily and fails closed without a key'() {
    const j = inst.defaultJudge();
    assert.strictEqual(typeof j, 'function');
    return assert.rejects(() => inst.defaultJudge({ chat: async () => { throw new Error('no provider'); } })({ criteria: [] }, {}, 'A'), /no provider/);
  },
  'getRunner builds the agent runner on the shared academy and routes chat through the llm router lazily'() {
    const academy = inst.buildAcademy({ dir: tmpDir(), economy: new EconomyService({ filePath: path.join(tmpDir(), 'economy.json') }), operatives: { get: () => null, update: () => null }, judge: async () => ({ scores: {} }), hooks: { passed() {}, failed() {}, homeworkImproved() {}, taught() {}, classCompleted() {} } });
    const runner = inst.buildRunner({ academy, operatives: { get: () => null }, chat: async () => ({ text: '[]' }) });
    assert.strictEqual(typeof runner.learn, 'function');
    assert.strictEqual(typeof inst.getRunner, 'function');
  },
  'uidFromReq accepts a verified uid and rejects empty, local and oversized ids'() {
    assert.strictEqual(inst.uidFromReq({ userId: 'u_123' }), 'u_123');
    assert.strictEqual(inst.uidFromReq({ userId: 'local' }), '');
    assert.strictEqual(inst.uidFromReq({}), '');
    assert.strictEqual(inst.uidFromReq({ userId: 'x'.repeat(129) }), '');
    assert.strictEqual(inst.uidFromReq({ userId: ' u_1 ' }), 'u_1');
    assert.strictEqual(inst.uidFromReq({ headers: { 'x-user-id': 'spoof' } }), '');            // headers are never trusted here
  },
  'externalAgents still exports its routers and now the bearer middleware'() {
    const ext = require('../../../server/externalAgents');
    assert.strictEqual(typeof ext.agentAuth, 'function');
    assert.ok(ext.xagent && ext.jobs && ext._test);
  },
  'server-production mounts the school router and still parses'() {
    execFileSync(process.execPath, ['--check', SERVER]);
    const src = fs.readFileSync(SERVER, 'utf8');
    assert.ok(/app\.use\('\/api\/school'/.test(src), 'school router is not mounted');
    assert.ok(/createSchoolRouter/.test(src));
    assert.ok(/runner:\s*_schoolInst\.getRunner\(\)/.test(src), 'the agent runner must be passed to the school router (namespaced via the academy instance)');
    // agentAuth is DELIBERATELY withheld: the bot-side /xagent surface stays
    // OFF until WP7 is signed off (owner decision, see the mount comments in
    // server-production.js and docs/V119-WORKLIST.md WP7). This assertion pins
    // the withholding - if WP7 lands, passing agentAuth here is a deliberate,
    // test-visible change, never an accident. (Stage 16, I-30.)
    const mountCall = src.slice(src.indexOf('createSchoolRouter('), src.indexOf('createSchoolRouter(') + 400);
    assert.ok(!/agentAuth\s*:/.test(mountCall), 'agentAuth must stay withheld from the school router until WP7');
    assert.ok(src.indexOf("app.use('/api/school'") > src.indexOf("app.use('/api/academy'"));
  }
});
