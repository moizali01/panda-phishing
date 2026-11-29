// End-to-end test: boots server.js against a throwaway database.
const os = require('os');
const path = require('path');
const { defineConfig } = require('@playwright/test');

const PORT = Number(process.env.E2E_PORT || 5077);
const DB = process.env.E2E_DB || path.join(os.tmpdir(), `dash-e2e-${process.pid}.sqlite`);
process.env.E2E_DB = DB;

module.exports = defineConfig({
    testDir: 'test/e2e',
    timeout: 90_000,
    use: { browserName: 'chromium' },
    reporter: [['list']],
    webServer: {
        command: 'node server.js',
        url: `http://localhost:${PORT}/f/static/f.js`,
        reuseExistingServer: false,
        env: {
            PORT: String(PORT),
            DASH_DB_PATH: DB,
            DASH_HOSTS: 'dash.localhost',
            FORM_ORIGIN: `http://localhost:${PORT}`,
            ADMIN_TOKEN: 'e2e-admin-token',
            IP_SALT: 'e2e-salt',
            FINALIZE_QUIET_MS: '3000',   // > one 2s tracker interval
            FINALIZE_TICK_MS: '500',
        },
    },
});
