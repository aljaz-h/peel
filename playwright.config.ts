import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = 4173;
const e2eDbDir = path.resolve(process.cwd(), 'data');
const e2eDbPath = path.join(e2eDbDir, `e2e-test-${process.pid}.db`);

// Clean up any stale e2e databases from previous runs (best-effort on Windows)
if (fs.existsSync(e2eDbDir)) {
  for (const entry of fs.readdirSync(e2eDbDir)) {
    if (entry.startsWith('e2e-test')) {
      try {
        fs.rmSync(path.join(e2eDbDir, entry), { force: true });
      } catch {
        // ignore if locked
      }
    }
  }
}

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ],
  webServer: {
    command: 'npm run build && node build',
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      HOST: '127.0.0.1',
      PORT: String(port),
      ORIGIN: `http://127.0.0.1:${port}`,
      DATABASE_PATH: e2eDbPath,
      SECRETS_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      SECURE_COOKIES: 'false'
    }
  }
});
