import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_E2E_SUPABASE_PORT,
  createGatewayKeys,
} from './tests/e2e/local-supabase-server';

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    const entries = fs.readdirSync(cacheDir);
    if (entries.some((entry) => entry.startsWith('chromium'))) {
      return undefined;
    }
  }
  if (fs.existsSync('/usr/bin/google-chrome')) {
    return '/usr/bin/google-chrome';
  }
  return undefined;
}

const e2ePort = process.env.E2E_PORT ?? '3100';
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${e2ePort}`;
const executablePath = resolveChromiumExecutable();
const gatewayPort = process.env.E2E_SUPABASE_PORT ?? String(DEFAULT_E2E_SUPABASE_PORT);
const gatewayKeys = createGatewayKeys();
const distDir = process.env.NEXT_DIST_DIR ?? '.next-e2e';
const webServerEnv: Record<string, string> = {
  NEXT_DIST_DIR: distDir,
  NEXT_PUBLIC_SUPABASE_URL:
    process.env.E2E_SUPABASE_URL ??
    `http://127.0.0.1:${gatewayPort}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:
    process.env.E2E_SUPABASE_ANON_KEY ??
    gatewayKeys.anonKey,
  SUPABASE_SERVICE_ROLE_KEY:
    process.env.E2E_SUPABASE_SERVICE_ROLE_KEY ??
    gatewayKeys.serviceRoleKey,
};

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        launchOptions: executablePath ? { executablePath } : undefined,
      },
    },
    {
      name: 'mobile',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 390, height: 844 },
        launchOptions: executablePath ? { executablePath } : undefined,
      },
    },
  ],
  webServer: {
    command:
      process.env.PW_USE_DEV === '1'
        ? `npx next dev -p ${e2ePort}`
        : `npx next build && npx next start -p ${e2ePort}`,
    env: webServerEnv,
    url: `${baseURL}/api/health`,
    reuseExistingServer: process.env.PW_REUSE_SERVER === '1',
    timeout: 180000,
  },
});
