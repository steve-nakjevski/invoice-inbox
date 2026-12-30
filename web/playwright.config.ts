import { defineConfig } from '@playwright/test';

const address = 'http://127.0.0.1:4310';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // The demo reads an invoice for 2 seconds and the list looks again every 3. That leaves room for a slow computer.
  expect: { timeout: 15_000 },
  use: {
    baseURL: address,
    // The full browser. The small one that is used otherwise cannot show a PDF.
    channel: 'chromium',
    viewport: { width: 1440, height: 900 },
    // Dates in the order that the invoices use.
    locale: 'en-GB',
    // The date fields follow the language of the browser itself.
    launchOptions: { args: ['--lang=en-GB'] },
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
