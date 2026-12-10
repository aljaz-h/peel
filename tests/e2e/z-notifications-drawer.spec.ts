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

test('Notifications bell drawer shows inbox and clears PWA app badge reactively', async ({
  page
}) => {
  await page.addInitScript(() => {
    const calls: Array<{ fn: string; count?: number }> = [];
    (window as unknown as { __badgeCalls: typeof calls }).__badgeCalls = calls;
    Object.defineProperty(navigator, 'setAppBadge', {
      configurable: true,
      value: async (count?: number) => {
        calls.push({ fn: 'set', count });
      }
    });
    Object.defineProperty(navigator, 'clearAppBadge', {
      configurable: true,
      value: async () => {
        calls.push({ fn: 'clear' });
      }
    });
  });

  await page.setViewportSize({ width: 360, height: 740 });
  await ensureLoggedIn(page);

  // Trigger a fresh login if needed or just open the bell on phone
  const bell = page.locator('.mobile-header .header-btn--bell');
  await expect(bell).toBeVisible();

  // Check zero horizontal overflow at 360px with the new Bell icon
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth
  );
  expect(overflow).toBe(true);

  // Open the notifications sheet
  await bell.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Notifications' })).toBeVisible();

  // If there are unread notifications, mark all read and verify badge clears
  const markAllBtn = dialog.getByRole('button', { name: /Mark all read/i });
  if (await markAllBtn.isVisible()) {
    await markAllBtn.click();
    await expect(markAllBtn).toBeHidden();
    await expect(bell.locator('.bell-badge')).toBeHidden();

    const calls = await page.evaluate(
      () => (window as unknown as { __badgeCalls: Array<{ fn: string; count?: number }> }).__badgeCalls
    );
    expect(calls[calls.length - 1]?.fn).toBe('clear');
  }

  // Notification settings link is reachable from the drawer
  await expect(dialog.getByRole('link', { name: /Notification settings/i })).toBeVisible();
});
