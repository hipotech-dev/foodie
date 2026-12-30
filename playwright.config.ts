import { defineConfig } from '@playwright/test';
// Needs a built app (npm run build), a migrated and seeded database, then `npm run test:e2e`.
export default defineConfig({
  testDir: 'tests/e2e', workers: 1,
  use: { baseURL: 'http://localhost:4100', viewport: { width: 440, height: 956 }, hasTouch: true,
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {} },
  webServer: { command: 'PORT=4100 npm start', url: 'http://localhost:4100/api/v1/menu', reuseExistingServer: false },
});
