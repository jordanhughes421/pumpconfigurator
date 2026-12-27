// End-to-end tests of the main flows, run in a real browser against the API and
// the production build of the web app.
//
// Needs a migrated and seeded database (DATABASE_URL). Servers that are already
// running on ports 3001 and 5173 are reused, so `pnpm dev` works too; otherwise
// the built API and web app are started here (build both first).
import { defineConfig, devices } from '@playwright/test';

const WEB_URL = process.env.E2E_WEB_URL || 'http://localhost:5173';
const API_URL = process.env.E2E_API_URL || 'http://localhost:3001';

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /smoke\.spec\.ts/ },
  ],
  webServer: process.env.E2E_WEB_URL ? undefined : [
    {
      // Most tests work without an account, on the main company
      command: 'pnpm --filter @magnum-opus/api start',
      env: { SIGN_IN: 'off' },
      url: `${API_URL}/api/health`,
      reuseExistingServer: true,
      timeout: 60_000,
      cwd: '../..',
    },
    {
      // The same API with sign-in on, as on the live site; accounts.spec.ts sends the web app here
      command: 'pnpm --filter @magnum-opus/api start',
      env: { SIGN_IN: 'on', PORT: '3002' },
      url: 'http://localhost:3002/api/health',
      reuseExistingServer: true,
      timeout: 60_000,
      cwd: '../..',
    },
    {
      // And once more sending email, to the mail server email.spec.ts runs on port 3025
      command: 'pnpm --filter @magnum-opus/api start',
      env: { SIGN_IN: 'on', PORT: '3003', SMTP_HOST: 'localhost', SMTP_PORT: '3025', EMAIL_FROM: 'app@e2e.invalid' },
      url: 'http://localhost:3003/api/health',
      reuseExistingServer: true,
      timeout: 60_000,
      cwd: '../..',
    },
    {
      command: 'pnpm --filter @magnum-opus/web exec vite preview --port 5173 --strictPort',
      url: WEB_URL,
      reuseExistingServer: true,
      timeout: 60_000,
      cwd: '../..',
    },
  ],
});
