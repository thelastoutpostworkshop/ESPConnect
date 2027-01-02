import { defineConfig } from '@playwright/test';

// Exercise the production ESPStub adapter with simulated Web Serial ports.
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
