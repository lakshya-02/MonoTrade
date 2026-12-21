const { defineConfig } = require('@playwright/test');

const browserName = process.env.PW_BROWSER || 'chromium';

module.exports = defineConfig({
  testDir: './test',
  testMatch: ['**/*.spec.js'],
  timeout: 30_000,
  use: {
    browserName,
    channel: browserName === 'chromium' ? 'chrome' : undefined,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
});
