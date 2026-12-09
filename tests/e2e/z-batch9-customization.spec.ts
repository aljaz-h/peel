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

test('Batch 9 Customization: themes persist with zero-flash SSR cookies, Mono non-color signifiers, wide mode + Details toggle, and Home Customize + Reset', async ({
  page
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ensureLoggedIn(page);

  // 1. Default experience: Peel preset, narrow width, current Home
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'peel');
  await expect(page.locator('html')).toHaveAttribute('data-width', 'narrow');

  // 2. Switch to Mono Dark in Settings -> verify SSR HTML carries data-preset="mono" on reload (zero flash!)
  await page.goto('/settings/appearance', { waitUntil: 'networkidle' });
  await page.getByRole('radio', { name: /Mono/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'mono');
  // Accent colour picker is hidden in Mono
  await expect(page.getByText(/Accent colour is skipped in Mono/i)).toBeVisible();

  const reloadRes = await page.reload({ waitUntil: 'networkidle' });
  const rawHtml = await reloadRes!.text();
  expect(rawHtml).toContain('data-preset="mono"');
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'mono');

  // 2b. Navigate away via client-side nav (Home -> Money -> Goals -> back to Settings) and verify Mono stays selected!
  const nav = page.locator('nav[aria-label="Primary"]');
  await nav.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(/\/$/);
  await nav.getByRole('link', { name: 'Money' }).click();
  await expect(page).toHaveURL(/\/money/);
  await nav.getByRole('link', { name: 'Goals' }).click();
  await expect(page).toHaveURL(/\/goals/);
  await page.locator('header.desktop-header').getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await expect(page.getByRole('radio', { name: /Mono/i })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radio', { name: /Peel/i })).toHaveAttribute('aria-checked', 'false');

  // 3. Switch to AMOLED + Mint accent + Wide width -> verify persistence across reload
  await page.getByRole('radio', { name: /AMOLED/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'amoled');
  await page.getByRole('radio', { name: /^Mint$/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'mint');
  await page.getByRole('radiogroup', { name: 'Layout width' }).getByRole('radio', { name: 'Wide' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-width', 'wide');

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'amoled');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'mint');
  await expect(page.locator('html')).toHaveAttribute('data-width', 'wide');

  // 4. Money Details toggle in wide mode
  await page.goto('/money', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^Details$/i }).click();
  await expect(page.getByRole('button', { name: /Details: On/i })).toBeVisible();

  // 5. Home Customize: open desktop edit mode -> Widget list, enable Net worth, save, verify reload, then Reset
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Customize Home/i }).click();
  await page.getByRole('button', { name: /Widget list/i }).click();
  await expect(page.getByRole('heading', { name: /Customize Home/i })).toBeVisible();
  // Safe to spend is locked ("Always on")
  await expect(page.getByText('Always on')).toBeVisible();

  // Toggle "Net worth & balances" from Hidden -> Shown
  const nwRow = page.locator('.cust-row', { hasText: 'Net worth & balances' });
  await nwRow.getByRole('button', { name: 'Hidden' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save layout' }).click();

  await expect(page.getByRole('heading', { name: /Net worth & balances/i })).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: /Net worth & balances/i })).toBeVisible();

  // Reset to default with confirmation
  await page.getByRole('button', { name: /Customize Home/i }).click();
  await page.getByRole('button', { name: 'Reset to default' }).click();
  await page.getByRole('button', { name: 'Confirm reset' }).click();
  await expect(page.getByRole('heading', { name: /Net worth & balances/i })).not.toBeVisible();

  // Restore Peel Dark + Lime + Narrow so subsequent tests see clean defaults
  await page.goto('/settings/appearance', { waitUntil: 'networkidle' });
  await page.getByRole('radio', { name: /Peel/i }).click();
  await page.getByRole('radio', { name: /^Lime$/i }).click();
  await page.getByRole('radiogroup', { name: 'Layout width' }).getByRole('radio', { name: 'Narrow' }).click();
});
