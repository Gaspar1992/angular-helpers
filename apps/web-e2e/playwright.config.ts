import { defineConfig, devices } from '@playwright/test';

const useHttps = process.env['BROWSER_TEST_USE_HTTPS'] !== 'false';
const host = process.env['BROWSER_TEST_HOST'] ?? 'localhost';
const port = Number(process.env['BROWSER_TEST_PORT'] ?? '4200');
const protocol = useHttps ? 'https' : 'http';
const baseUrl = `${protocol}://${host}:${port}`;

const defaultStartCommand = `pnpm nx serve web --host ${host} --port ${port}`;
const startCommand = process.env['BROWSER_TEST_SERVER_CMD']
  ? `PORT=${port} HOST=${host} NG_ALLOWED_HOSTS=${host} ${process.env['BROWSER_TEST_SERVER_CMD']}`
  : defaultStartCommand;

const chromiumLaunchArgs = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
const smokeTestMatch = ['specs/home/**/*.spec.ts', 'specs/docs/**/*.spec.ts'];

export default defineConfig({
  testDir: './src',
  outputDir: './test-results',
  timeout: 60_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 2 : 0,
  workers: process.env['CI'] ? 4 : undefined,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: baseUrl,
    headless: true,
    ignoreHTTPSErrors: useHttps,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: chromiumLaunchArgs,
        },
      },
    },
    {
      name: 'chromium-smoke',
      testMatch: smokeTestMatch,
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          args: chromiumLaunchArgs,
        },
        video: 'off',
        trace: 'off',
      },
    },
    {
      name: 'firefox-smoke',
      testMatch: smokeTestMatch,
      use: {
        ...devices['Desktop Firefox'],
        video: 'off',
        trace: 'off',
      },
    },
    {
      name: 'webkit-smoke',
      testMatch: smokeTestMatch,
      use: {
        ...devices['Desktop Safari'],
        video: 'off',
        trace: 'off',
      },
    },
  ],
  webServer: {
    command: startCommand,
    url: baseUrl,
    ignoreHTTPSErrors: useHttps,
    reuseExistingServer: !process.env['CI'] && !process.env['BROWSER_TEST_SERVER_CMD'],
    timeout: 180_000,
  },
});
