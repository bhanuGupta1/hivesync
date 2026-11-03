import { defineConfig, devices } from '@playwright/test';

const API_PORT = 4100;
const WEB_PORT = 5174;

/**
 * Browser tests against the real stack: the API on an in-memory MongoDB replica set with fresh
 * seed data, and the client's production preview proxying /api to it. Runs in the installed Chrome.
 */
export default defineConfig({
  testDir: 'tests',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    timezoneId: 'Pacific/Auckland',
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], channel: process.env.CI ? undefined : 'chrome' },
    },
  ],
  webServer: [
    {
      command: 'npm run e2e-server --workspace server',
      cwd: '..',
      url: `http://localhost:${API_PORT}/api/health`,
      env: { PORT: String(API_PORT), CLIENT_ORIGINS: `http://localhost:${WEB_PORT}` },
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      // The production build, so the service worker and offline app shell are what is tested.
      command: `npx vite build && npx vite preview --port ${WEB_PORT} --strictPort`,
      cwd: '../client',
      url: `http://localhost:${WEB_PORT}`,
      env: { HIVESYNC_API: `http://localhost:${API_PORT}` },
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
