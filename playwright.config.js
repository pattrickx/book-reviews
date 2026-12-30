const { defineConfig } = require('@playwright/test');

const porta = Number(process.env.LB_PORT || 4317);
process.env.LB_BASE = `http://127.0.0.1:${porta}`;

module.exports = defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.js',
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI
    ? [['line'], ['html', { open: 'never' }]]
    : 'list',
  use: {
    baseURL: process.env.LB_BASE,
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
    launchOptions: {
      args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1']
    }
  },
  webServer: {
    command: 'node tests/server.js',
    url: process.env.LB_BASE,
    reuseExistingServer: false,
    env: { LB_PORT: String(porta) }
  }
});
