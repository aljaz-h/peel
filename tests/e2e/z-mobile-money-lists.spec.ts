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

test('Mobile Money, Subs & Goals: compact rows, filter sheet, detail sheet, swipe-to-delete with Undo, and bottom padding', async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ensureLoggedIn(page);

  // Add a fresh expense with a long name + note so we have a guaranteed row to test
  await page.goto('/money', { waitUntil: 'networkidle' });
  const fab = page.locator('.phone-fab');
  await expect(fab).toBeVisible();

  // Verify summary KPI strip stays <= 125px tall
  const kpiHeight = await page.locator('.kpi-grid').evaluate((el) => el.getBoundingClientRect().height);
  expect(kpiHeight).toBeLessThanOrEqual(125);

  // Add expense via floating + button
  await fab.click();
  const addDlg = page.getByRole('dialog');
  await addDlg.getByLabel(/^Amount/i).fill('42.50');
  await addDlg.getByLabel(/^Name/i).fill('Phone Espresso & Croissant Run');
  await addDlg.getByRole('button', { name: /^Save$/i }).click();
  await addDlg.waitFor({ state: 'detached' });

  // 1. Compact row appears under Today sticky date header with no inline pencil/trash buttons
  await expect(page.locator('.date-group__header', { hasText: 'Today' })).toBeVisible();
  const txRow = page.locator('.phone-tx-list .swipe-fg', {
    hasText: 'Phone Espresso & Croissant Run'
  }).first();
  await expect(txRow).toBeVisible();
  await expect(txRow.locator('button')).toHaveCount(0);

  // 2. Tap row -> opens draggable detail bottom sheet with Edit & Delete
  await txRow.click();
  const detailSheet = page.getByRole('dialog');
  await expect(detailSheet).toBeVisible();
  await expect(detailSheet.getByRole('button', { name: /^Edit$/i })).toBeVisible();
  await expect(detailSheet.getByRole('button', { name: /^Delete$/i })).toBeVisible();
  await detailSheet.getByRole('button', { name: 'Close' }).click();
  await detailSheet.waitFor({ state: 'detached' });

  // 3. Filters bottom sheet: toggle Details, verify badge increments, then Clear
  const filtersBtn = page.getByRole('button', { name: /Open filters/i });
  await filtersBtn.click();
  const filtersSheet = page.getByRole('dialog');
  await expect(filtersSheet).toBeVisible();
  await filtersSheet.getByRole('switch', { name: /Show notes & details/i }).click();
  await filtersSheet.getByRole('button', { name: /^Done$/i }).click();
  await filtersSheet.waitFor({ state: 'detached' });
  await expect(filtersBtn.locator('.filter-badge')).toHaveText('1');

  await filtersBtn.click();
  await page.getByRole('dialog').getByRole('button', { name: /^Clear$/i }).click();
  await expect(filtersBtn.locator('.filter-badge')).toHaveCount(0);

  // 4. Swipe left on row -> deletes with Undo toast, clicking Undo restores the row
  const box = await txRow.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width - 28, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + 30, box!.y + box!.height / 2, { steps: 10 });
  await page.mouse.up();

  const trashToast = page.locator('[data-sonner-toast]', { hasText: 'Moved to Trash' }).first();
  await expect(trashToast).toBeVisible();
  await trashToast.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Entry restored')).toBeVisible();
  await expect(
    page.locator('.phone-tx-list .swipe-fg', { hasText: 'Phone Espresso & Croissant Run' }).first()
  ).toBeVisible();

  // 5. Bottom padding clears the fixed bottom bar on Money, Subs, Goals, Home
  for (const route of ['/money', '/subs', '/goals', '/']) {
    await page.goto(route, { waitUntil: 'networkidle' });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(80);
    const overlap = await page.evaluate(() => {
      const nav = document.querySelector('.mobile-nav');
      const main = document.querySelector('main');
      if (!nav || !main) return 0;
      const navTop = nav.getBoundingClientRect().top;
      let maxBottom = 0;
      for (const el of main.querySelectorAll('section, article, .peel-card, .owed-summary-row')) {
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.bottom > maxBottom) maxBottom = r.bottom;
      }
      return Math.round(maxBottom - navTop);
    });
    expect(overlap, `Bottom bar overlap on ${route}`).toBeLessThanOrEqual(1);
  }
});
