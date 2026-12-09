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

test('Settings reorganization: desktop redirect, old /connections redirect, search & highlight, unsaved warning, keyboard nav, and phone drill-down', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ensureLoggedIn(page);

  // 1. Desktop /settings redirects to /settings/appearance
  await page.goto('/settings', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/settings\/appearance$/);

  // 2. Old /connections URL redirects to /settings/connections
  await page.goto('/connections', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/settings\/connections$/);

  // 3. Settings search jumps to target section with ?highlight=...
  const searchInput = page.getByRole('searchbox', { name: 'Search settings' });
  await searchInput.fill('smtp');
  await page.getByRole('option', { name: /Email \(SMTP\)/i }).click();
  await expect(page).toHaveURL(/\/settings\/notifications\?highlight=smtp-email$/);
  await expect(page.locator('[data-setting-id="smtp-email"]')).toBeVisible();

  // 4. Unsaved changes warning on Security password form (Save disabled until dirty, warns on leave)
  await page.goto('/settings/security', { waitUntil: 'networkidle' });
  const savePwBtn = page.getByRole('button', { name: /Save password/i });
  await expect(savePwBtn).toBeDisabled();
  await page.getByLabel(/^Current password/i).fill('temp-unsaved-edit');
  await expect(savePwBtn).toBeEnabled();

  const [dialog] = await Promise.all([
    page.waitForEvent('dialog'),
    page.getByRole('navigation', { name: 'Settings navigation' }).getByRole('link', { name: 'Data' }).click()
  ]);
  expect(dialog.message()).toMatch(/unsaved/i);
  await dialog.dismiss();
  await expect(page).toHaveURL(/\/settings\/security$/);

  // Clear dirty field so we can navigate cleanly
  await page.getByLabel(/^Current password/i).fill('');

  // 5. Keyboard-only navigation of sidebar
  const dataLink = page.getByRole('navigation', { name: 'Settings navigation' }).getByRole('link', { name: 'Data' });
  await dataLink.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/data$/);
  await expect(dataLink).toHaveAttribute('aria-current', 'page');

  // 6. Phone view: /settings shows section list with summaries, tapping opens section with Back link, browser back works
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings', { waitUntil: 'networkidle' });
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('link', { name: /Appearance/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /Security/i })).toBeVisible();

  await page.getByRole('link', { name: /Extras/i }).click();
  await expect(page).toHaveURL(/\/settings\/extras$/);
  await expect(page.getByRole('link', { name: /^Settings$/i })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/settings$/);
});
