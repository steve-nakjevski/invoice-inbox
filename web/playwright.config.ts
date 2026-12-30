import { defineConfig } from '@playwright/test';

const address = 'http://127.0.0.1:4310';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: {
    baseURL: address,
    // The full browser. The small one that is used otherwise cannot show a PDF.
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx ng serve --configuration demo --prebundle=false --host 127.0.0.1 --port 4310',
    url: address,
    // A server that is already there may show another version.
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
