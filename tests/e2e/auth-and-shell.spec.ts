import { expect, test } from '@playwright/test';

test.describe.serial('Phase 1A — Setup, Auth, Shell, Privacy & Theme', () => {
  test('redirects fresh install to /setup, enforces zero third-party requests, and creates owner', async ({
    page
  }) => {
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
    });

    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/);
    await expect(page.getByRole('heading', { name: /Set up Peel/i })).toBeVisible();

    // Payday must NOT be shown in Phase 1 setup
    await expect(page.getByLabel(/payday/i)).toHaveCount(0);

    // Brand logo uses exact asset on lime panel
    await expect(page.locator('.brand-panel img[src="/logo-on-light.svg"]')).toBeVisible();

    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-initial-pass-123');
    await page.getByLabel(/^Confirm password/i).fill('peel-initial-pass-123');
    await page.getByRole('button', { name: /Start using Peel/i }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Know what's coming|You're good till payday/i })).toBeVisible();
    await expect(page.locator('.desktop-header img[src="/logo-on-dark.svg"]')).toBeVisible();

    expect(externalRequests).toEqual([]);
  });

  test('persists blur-amounts toggle and dark/light theme toggle across reloads', async ({
    page
  }) => {
    // Log in fresh in this browser context
    await page.goto('/login');
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-initial-pass-123');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);

    // Initially visible amount on hero card (rolling NumberFlow)
    const heroCard = page.locator('.hero-card');
    await expect(heroCard.locator('.hero-flow')).toBeVisible();

    // Toggle blur amounts on
    await page.getByRole('button', { name: /Blur amounts/i }).click();
    await expect(heroCard.getByLabel('Amount hidden').first()).toBeVisible();

    // Toggle light mode
    await page.getByRole('button', { name: /Switch to light mode/i }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Reload and confirm persistence
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(heroCard.getByLabel('Amount hidden').first()).toBeVisible();

    // Restore dark mode & visible amounts for subsequent checks
    await page.getByRole('button', { name: /Switch to dark mode/i }).click();
    await page.getByRole('button', { name: /Show amounts/i }).click();
    await expect(heroCard.locator('.hero-flow')).toBeVisible();
  });

  test('supports Settings updates, password change, logout, and login rate limiting', async ({
    page
  }) => {
    await page.goto('/login');
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-initial-pass-123');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.getByRole('link', { name: /^Settings$/i }).click();
    await expect(page).toHaveURL(/\/settings\/appearance$/);

    // Navigate to Security section via sidebar
    await page.getByRole('navigation', { name: 'Settings navigation' }).getByRole('link', { name: 'Security' }).click();
    await expect(page).toHaveURL(/\/settings\/security$/);

    // Payday must NOT be shown in Phase 1 Settings
    await expect(page.getByLabel(/payday/i)).toHaveCount(0);

    // Change password
    await page.getByLabel(/^Current password/i).fill('peel-initial-pass-123');
    await page.getByLabel(/^New password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /Save password/i }).click();
    await expect(page.getByText('Password updated')).toBeVisible();

    // Log out
    await page.getByRole('button', { name: /Log out/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    // Trigger rate limit with 5 wrong attempts (different username to avoid locking out alex)
    for (let i = 0; i < 5; i++) {
      await page.getByLabel(/^Username/i).fill('probeuser');
      await page.getByLabel(/^Password/i).fill('wrong-password-1234');
      await page.getByRole('button', { name: /^Log in$/i }).click();
      await expect(page.getByText('Wrong username or password.')).toBeVisible();
    }

    await page.getByLabel(/^Username/i).fill('probeuser');
    await page.getByLabel(/^Password/i).fill('wrong-password-1234');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page.getByText(/Too many login attempts/i)).toBeVisible();

    // Real user logs in with rotated password
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('renders mobile bottom navigation and More sheet cleanly on phone viewport', async ({
    page
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);

    const mobileNav = page.getByRole('navigation', { name: 'Mobile' });
    await expect(mobileNav).toBeVisible();
    await mobileNav.getByRole('button', { name: 'More' }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('link', { name: 'Settings' })).toBeVisible();
  });
});
