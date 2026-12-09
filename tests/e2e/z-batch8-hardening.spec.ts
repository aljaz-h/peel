import http from 'node:http';
import { expect, test } from '@playwright/test';

async function ensureLoggedIn(page: import('@playwright/test').Page) {
  await page.goto('/');
  if (page.url().endsWith('/setup')) {
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByLabel(/^Confirm password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /Start using Peel/i }).click();
    await expect(page).toHaveURL(/\/$/);
  } else if (page.url().endsWith('/login')) {
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);
  }
}

test('Batch 8 Hardening: CSP header, friendly +error.svelte 404, version display, and zero CSP violations', async ({
  page
}) => {
  await ensureLoggedIn(page);

  const cspViolations: string[] = [];
  page.on('console', (msg) => {
    if (msg.text().includes('Content Security Policy')) cspViolations.push(msg.text());
  });

  // 1. Verify strict nonce-based CSP header is present on HTML (NO unsafe-inline in script-src!)
  const res = await page.goto('/', { waitUntil: 'networkidle' });
  const csp = res?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toMatch(/script-src 'self' 'nonce-/);
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);

  const apiRes = await page.request.get('/api/health');
  expect(apiRes.headers()['content-security-policy']).toContain("default-src 'none'");

  // 2. Verify friendly +error.svelte on 404
  const notFoundRes = await page.goto('/non-existent-peel-page-404', { waitUntil: 'networkidle' });
  expect(notFoundRes?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: /Page not found/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /Back to Home/i })).toBeVisible();

  // 3. Verify version number displayed in Settings -> About
  await page.goto('/settings/about', { waitUntil: 'networkidle' });
  await expect(page.getByText(/v0\.8\.0/i)).toBeVisible();

  // 4. Verify zero CSP violations across key routes
  for (const route of ['/', '/money', '/subs', '/stats', '/connections']) {
    await page.goto(route, { waitUntil: 'networkidle' });
  }
  expect(cspViolations).toEqual([]);

  // 5. Verify a 100 MB POST to /login is rejected early with 413 Payload Too Large
  const baseUrl = new URL(page.url());
  const status100Mb = await new Promise<number>((resolve, reject) => {
    const req = http.request(
      {
        hostname: baseUrl.hostname,
        port: Number(baseUrl.port || (baseUrl.protocol === 'https:' ? 443 : 80)),
        path: '/login',
        method: 'POST',
        headers: {
          origin: baseUrl.origin,
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': String(100 * 1024 * 1024)
        }
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
        req.destroy();
      }
    );
    req.on('error', (err) => {
      // Ignore ECONNRESET after server sends 413 and closes
      if ((err as NodeJS.ErrnoException).code === 'ECONNRESET') return;
      reject(err);
    });
    req.write('username=alex&password=x');
  });
  expect(status100Mb).toBe(413);
});
