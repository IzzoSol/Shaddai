/**
 * Jest config — scoped to the real jest-style suites only.
 *
 * The repo also has many "self-running" node scripts named `*.test.js`
 * (platform/**, sports/**, lib/*.test.js, economy-service.test.js,
 * portal-admin-routes.test.js) that use `require('assert')` + `process.exit`
 * and are NOT jest suites. Those are run separately by `npm run test:node`
 * (see gate-node.js). Pointing jest at them produces false "no tests" failures,
 * so we restrict jest's roots here.
 */
module.exports = {
  testEnvironment: 'node',
  testMatch: [
    '<rootDir>/tests/**/*.test.js',
    '<rootDir>/workflow-security.test.js'
  ],
  // Don't let jest try to pick up the self-running node scripts.
  testPathIgnorePatterns: [
    '/node_modules/',
    '/platform/',
    '/sports/',
    '/forge/',
    '<rootDir>/lib/',
    '<rootDir>/economy-service.test.js',
    '<rootDir>/portal-admin-routes.test.js',
    '<rootDir>/tests/security/',
    // self-running node scripts that live under tests/ (run by gate-node.js)
    '<rootDir>/tests/platform-bridge.test.js',
    '<rootDir>/tests/platform-bridge.sparks.test.js',
    '<rootDir>/tests/navi-signals.test.js',
    '<rootDir>/tests/economy-identity.test.js',
    '<rootDir>/tests/paybox-agent-wallets.test.js',
    '<rootDir>/tests/arena-routes.test.js',
    '<rootDir>/tests/world-agents-routes.test.js',
    '<rootDir>/tests/deep-loop.test.js',
    '<rootDir>/tests/free-stack.test.js',
    '<rootDir>/tests/pricing-consistency.test.js',
  ],
  setupFiles: ['<rootDir>/tests/jest.setup.js'],
  // These suites spin up timers/servers; force-exit avoids hanging the gate.
  forceExit: true,
  detectOpenHandles: false,
  silent: true
};
