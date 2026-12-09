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

test('Batch 5: optional features start off, weekly check-in walkthrough, monthly recap PNG, and no-spend streaks', async ({
  page
}) => {
  await ensureLoggedIn(page);

  // 1. Home stays calm: Weekly check-in is OFF by default
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: /Weekly check-in/i })).toHaveCount(0);

  // 2. Stats: Monthly recap has Hide amounts ON by default, downloads local PNG, and streaks card is hidden when OFF
  await page.goto('/stats', { waitUntil: 'networkidle' });
  const hideAmountsSwitch = page.getByRole('switch', { name: /Hide amounts/i });
  await expect(hideAmountsSwitch).toBeVisible();
  await expect(hideAmountsSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('heading', { name: /No-spend streak/i })).toHaveCount(0);
  await expect(page.getByText(/days? without spending/i)).toHaveCount(0);

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Save image/i }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^peel-recap-\d{4}-\d{2}\.png$/);

  // 3. Settings: enable No-spend streaks and Weekly check-in
  await page.goto('/settings/extras', { waitUntil: 'networkidle' });
  const streaksSwitch = page.getByRole('switch', { name: /Show no-spend streaks/i });
  await expect(streaksSwitch).toHaveAttribute('aria-checked', 'false');
  await streaksSwitch.click();
  await expect(streaksSwitch).toHaveAttribute('aria-checked', 'true');

  // Verify streak card now appears on Stats
  await page.goto('/stats', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: /No-spend streak/i })).toBeVisible();
  await expect(page.getByText(/Best so far|A calm start/i)).toBeVisible();

  await page.goto('/settings/extras', { waitUntil: 'networkidle' });
  const checkinSwitch = page.getByRole('switch', { name: /Weekly check-in/i });
  await expect(checkinSwitch).toHaveAttribute('aria-checked', 'false');
  await checkinSwitch.click();
  await expect(checkinSwitch).toHaveAttribute('aria-checked', 'true');

  await page.goto('/', { waitUntil: 'networkidle' });
  const checkinHeading = page.getByRole('heading', { name: /Weekly check-in/i });
  await expect(checkinHeading).toBeVisible();
  await page.locator('.checkin-home-card').getByRole('button', { name: 'Start', exact: true }).click();

  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Step 1 of 3')).toBeVisible();
  await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dlg.getByText('Step 2 of 3')).toBeVisible();
  await dlg.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(dlg.getByText('Step 3 of 3')).toBeVisible();
  await dlg.getByRole('button', { name: 'Done', exact: true }).click();
  await dlg.waitFor({ state: 'detached' });

  // Once done for this week, Home returns to calm
  await expect(page.getByRole('heading', { name: /Weekly check-in/i })).toHaveCount(0);
});
