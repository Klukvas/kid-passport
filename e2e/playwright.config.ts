import { defineConfig } from '@playwright/test';
import { PORTS } from './ports.mjs';
import { launchOptions } from './support/browser.mjs';

// `node e2e/run.mjs` builds what this needs and then runs it.
// The API accepts cookie requests from exactly this origin.
const site = `http://localhost:${PORTS.site}`;
const api = `http://127.0.0.1:${PORTS.api}`;

export default defineConfig({
  testDir: '.',
  testMatch: '{mobile-web,site}/**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { launchOptions, trace: 'off', locale: 'uk-UA' },
  projects: [
    {
      name: 'mobile-web',
      testDir: './mobile-web',
      use: { baseURL: `http://127.0.0.1:${PORTS.mobile}`, viewport: { width: 375, height: 812 } },
    },
    {
      name: 'site',
      testDir: './site',
      use: { baseURL: site, viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      command: `node ../apps/api/dist/scripts/e2e-server.js --port ${PORTS.api} --web-origin ${site}`,
      url: `${api}/v1/health`,
      reuseExistingServer: false,
      // Lets the server drop its database.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    },
    {
      command: 'node support/serve.mjs',
      env: { API_URL: api },
      url: `http://127.0.0.1:${PORTS.mobile}`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm --filter web exec next start -p ${PORTS.site}`,
      // Server components ask the API themselves.
      env: { API_INTERNAL_URL: api },
      url: `${site}/uk`,
      reuseExistingServer: false,
    },
  ],
});
