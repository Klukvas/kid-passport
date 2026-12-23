import { defineConfig } from '@playwright/test';
import { PORTS } from './ports.mjs';
import { launchOptions } from './support/browser.mjs';

// Both targets have to be built first: `node e2e/support/export.mjs` and `pnpm --filter web build`.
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
      use: { baseURL: `http://127.0.0.1:${PORTS.site}`, viewport: { width: 390, height: 844 } },
    },
  ],
  webServer: [
    {
      command: 'node support/serve.mjs',
      url: `http://127.0.0.1:${PORTS.mobile}`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm --filter web exec next start -p ${PORTS.site}`,
      url: `http://127.0.0.1:${PORTS.site}/uk`,
      reuseExistingServer: false,
    },
  ],
});
