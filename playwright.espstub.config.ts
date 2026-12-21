import { defineConfig } from '@playwright/test';

// The normal suite aliases esptoolClient to a mock. Run this trial through Vite's real ESPStub adapter.
const baseURL = 'http://127.0.0.1:4183';

export default defineConfig({
  testDir: 'tests/espstub',
  testMatch: '**/*.pw.ts',
  outputDir: 'playwright-report/espstub-results',
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'vite --config vite.espstub.config.js --mode espstub-test --port 4183',
    url: baseURL,
    reuseExistingServer: false,
  },
});
