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

test.describe.serial('Phases 2–5 — Recurring, Forecast, Goals, What-if, Stats, CSV Import & Light Theme', () => {
  test('Phase 2: creates main payday, tracks subscription price increase, checks calendar, and links manual expense to unpaid bill', async ({
    page
  }) => {
    await ensureLoggedIn(page);

    await page.goto('/subs');
    await expect(page.getByRole('heading', { name: /Your subscriptions/i })).toBeVisible();

    // Add main payday recurring income rule
    await page.getByRole('button', { name: /\+ Add paycheck \/ payday/i }).click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Name/i).fill('Salary');
    await dialog.getByLabel(/^Amount/i).fill('1450.00');
    await dialog.getByRole('switch', { name: /Use as my main payday/i }).click();
    await dialog.getByRole('button', { name: /Add recurring item/i }).click();
    await expect(page.getByText('Recurring item added')).toBeVisible();

    // Add Gym subscription at €29.00
    await page.getByRole('button', { name: /Add subscription/i }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Name/i).fill('Gym');
    await dialog.getByLabel(/^Amount/i).fill('29.00');
    await dialog.getByRole('button', { name: /Add recurring item/i }).click();
    await expect(page.getByRole('row', { name: /Gym/i })).toBeVisible();

    // Edit Gym to €34.00 -> triggers "Price went up" chip & price history
    await page.getByRole('button', { name: 'Edit Gym' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Amount/i).fill('34.00');
    await dialog.getByRole('button', { name: /Save changes/i }).click();
    await expect(page.getByText('Price went up')).toBeVisible();

    // Add a subscription started 1 year ago -> default "Track from" (today) must NOT mark past months overdue!
    await page.getByRole('button', { name: /Add subscription/i }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Name/i).fill('Old Spotify');
    await dialog.getByLabel(/^Amount/i).fill('10.99');
    await dialog.getByLabel(/Start date/i).fill('2025-12-15');
    await dialog.getByRole('button', { name: /Add recurring item/i }).click();
    const spotifyRow = page.getByRole('row', { name: /Old Spotify/i });
    await expect(spotifyRow).toBeVisible();
    await expect(spotifyRow.getByText('Overdue')).toHaveCount(0);

    // Edit Old Spotify to set an earlier "Track from" date (bill really owed) -> now shows Overdue!
    await page.getByRole('button', { name: 'Edit Old Spotify' }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel(/Track from/i).fill('2026-11-01');
    await dialog.getByRole('button', { name: /Save changes/i }).click();
    await expect(page.getByRole('row', { name: /Old Spotify/i }).getByText('Overdue')).toBeVisible();

    // Verify Bill calendar renders Gym & Salary
    await page.goto('/calendar');
    await expect(page.getByRole('heading', { name: /Bill calendar/i })).toBeVisible();
    await expect(page.locator('.agenda-row', { hasText: 'Gym' }).first()).toBeVisible();

    // Manually enter "34.00 Gym" via Add Expense modal -> Peel asks to link to unpaid bill!
    await page.goto('/');
    await page.getByRole('button', { name: /Add expense/i }).click();
    const addDialog = page.getByRole('dialog');
    await addDialog.getByLabel(/Quick entry/i).fill('34.00 Gym');
    await addDialog.getByRole('button', { name: /^Save$/i }).click();

    await expect(addDialog.getByText('Link to upcoming bill?')).toBeVisible();
    await addDialog.getByRole('button', { name: /Link & save/i }).click();
    await expect(page.getByText('Expense saved')).toBeVisible();
  });

  test('Phase 3 & 4: inspects Safe to spend breakdown, SVG forecast stripes, Goals + celebration + keyboard reorder, What-if, and Stats', async ({
    page
  }) => {
    await ensureLoggedIn(page);

    // Home: Safe to spend breakdown modal + SVG forecast line
    await page.goto('/');
    await expect(page.locator('svg.forecast-svg path[stroke-dasharray]').first()).toBeVisible();
    await page.getByRole('button', { name: /Inspect Safe to spend breakdown/i }).click();
    await expect(page.getByRole('dialog').getByText('Safe to spend breakdown')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    // Goals: create 2 goals, reach 100% celebration, and keyboard reorder
    await page.goto('/goals');
    await page.getByRole('button', { name: /New goal/i }).first().click();
    let dlg = page.getByRole('dialog');
    await dlg.getByLabel(/Goal name/i).fill('Summer trip');
    await dlg.getByLabel(/Target amount/i).fill('100');
    await dlg.getByLabel(/Monthly plan/i).fill('50');
    await dlg.getByRole('button', { name: /Create goal/i }).click();
    await expect(page.getByRole('heading', { name: 'Summer trip' })).toBeVisible();

    await page.getByRole('button', { name: /New goal/i }).click();
    dlg = page.getByRole('dialog');
    await dlg.getByLabel(/Goal name/i).fill('New laptop');
    await dlg.getByLabel(/Target amount/i).fill('900');
    await dlg.getByLabel(/Monthly plan/i).fill('75');
    await dlg.getByRole('button', { name: /Create goal/i }).click();
    await expect(page.getByRole('heading', { name: 'New laptop' })).toBeVisible();

    // Add €100 to Summer trip -> triggers celebration banner!
    await page.locator('.goal-card', { hasText: 'Summer trip' }).getByRole('button', { name: /\+ Add money/i }).click();
    dlg = page.getByRole('dialog');
    await dlg.getByLabel(/^Amount/i).fill('100');
    await dlg.getByRole('button', { name: /^Add money$/i }).click();
    await expect(page.getByText(/reached 100%/i)).toBeVisible();

    // Keyboard reorder Goals via svelte-dnd-action
    const goalsGrid = page.locator('[aria-label="Savings goals"]');
    await goalsGrid.locator('.goal-card').nth(0).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(goalsGrid.locator('.goal-card h2').nth(0)).toHaveText('New laptop');

    // What-if: simulate unaffordable purchase -> coral warning + installment suggestion (non-destructive)
    await page.goto('/what-if');
    await page.getByLabel(/What is it\?/i).fill('Expensive bike');
    await page.getByLabel(/^Price/i).fill('3000');
    await expect(page.getByText('short before payday')).toBeVisible();
    await expect(page.getByText(/Try \d+ months instead/i)).toBeVisible();

    // Stats: render chart & switch period
    await page.goto('/stats');
    await expect(page.getByRole('heading', { name: /Where it went/i })).toBeVisible();
    await page.getByRole('radio', { name: '3 months' }).click();
    await expect(page).toHaveURL(/period=3months/);
  });

  test('Phase 5: CSV import with column mapping + duplicate skipping and full Light-mode zero-3P audit', async ({
    page
  }) => {
    const externalRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('data:') && !url.startsWith('blob:')) {
        externalRequests.push(url);
      }
    });

    await ensureLoggedIn(page);

    // CSV import with duplicate detection
    await page.goto('/money');
    const csvPayload = [
      'Date,Description,Amount,Category',
      '2026-12-04,Bakery,-6.50,Food',
      '2026-12-03,Bookstore,-18.00,Shopping'
    ].join('\n');

    await page.getByRole('button', { name: /Import CSV/i }).click();
    let dlg = page.getByRole('dialog');
    await dlg.locator('input[type="file"]').setInputFiles({
      name: 'bank-export.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvPayload, 'utf8')
    });
    await dlg.getByRole('button', { name: /Import 2 entries/i }).click();
    await expect(page.getByText(/Imported 2 entries/i)).toBeVisible();

    // Import same CSV again -> 2 duplicates skipped!
    await page.getByRole('button', { name: /Import CSV/i }).click();
    dlg = page.getByRole('dialog');
    await dlg.locator('input[type="file"]').setInputFiles({
      name: 'bank-export.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csvPayload, 'utf8')
    });
    await dlg.getByRole('button', { name: /Import 2 entries/i }).click();
    await expect(page.getByText(/2 duplicates skipped/i)).toBeVisible();

    // Switch to Light theme and visit every main screen -> verify zero external requests
    await page.getByRole('button', { name: /Switch to light mode/i }).click();
    for (const route of ['/', '/money', '/subs', '/calendar', '/goals', '/stats', '/what-if', '/settings']) {
      await page.goto(route);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }

    // Main payday is now shown in Settings -> Money because the Salary rule exists
    await page.goto('/settings/money', { waitUntil: 'networkidle' });
    await expect(page.getByText(/Main payday/i)).toBeVisible();

    // Zero third-party network requests across the entire app
    expect(externalRequests).toEqual([]);
  });
});
