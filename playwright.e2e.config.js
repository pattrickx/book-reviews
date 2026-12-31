const { defineConfig } = require('@playwright/test');
const { randomBytes } = require('node:crypto');
const path = require('node:path');

// A single stable port is selected by the Playwright parent and inherited by workers.
const port = Number(process.env.LB_E2E_PORT || 4417);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('LB_E2E_PORT inválida');
const password = process.env.LB_SENHA_TESTE || randomBytes(32).toString('hex');
process.env.LB_E2E_PORT = String(port);
process.env.LB_SENHA_TESTE = password;
const baseURL = `http://127.0.0.1:${port}`;
const python = process.env.LB_PYTHON || 'python3';
const serverPath = path.join(__dirname, 'tests/e2e/server.py');

module.exports = defineConfig({
    testDir: './tests/e2e',
    testMatch: ['fluxos.e2e.js', 'foco.e2e.js'],
    forbidOnly: Boolean(process.env.CI),
    retries: 0,
    workers: 1,
    reporter: 'list',
  use: {
      baseURL,
      testPassword: password,
      browserName: 'chromium',
      headless: true,
      trace: 'off',
      screenshot: 'off',
      video: 'off',
      launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] }
    },
    webServer: {
      command: `${JSON.stringify(python)} ${JSON.stringify(serverPath)}`,
      url: `${baseURL}/health`,
      timeout: 120000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        LB_E2E_PORT: String(port),
        LB_SENHA_TESTE: password
      }
    },
});
