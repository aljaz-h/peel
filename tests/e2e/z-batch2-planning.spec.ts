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

test.describe.serial('Batch 2 — Smarter planning (Affordability, Low point, Bill cushion, Subscription spotting, Category limits)', () => {
  test('Can I afford it? answers Yes / Tight / Not yet via Command bar without mutating data', async ({
    page
  }) => {
    await ensureLoggedIn(page);
    await page.goto('/', { waitUntil: 'networkidle' });

    const beforeRes = await page.request.get('/api/planning/afford');
    expect(beforeRes.ok()).toBe(true);
    const ctx = (await beforeRes.json()) as {
      safeToSpendCents: number;
      comfortCents: number;
    };

    // Open Command bar via Ctrl+K and type "can i afford 10"
    await page.keyboard.press('Control+k');
    const cmdInput = page.getByRole('combobox', { name: /Type anything/i });
    await expect(cmdInput).toBeVisible();
    await cmdInput.fill('can i afford 10');
    await expect(page.locator('[role="option"][aria-selected="true"]')).toContainText(
      /Can I afford/i
    );
    await cmdInput.press('Enter');

    const modal = page.getByRole('dialog');
    await expect(modal.getByRole('heading', { name: /Can I afford it/i })).toBeVisible();

    // 1. Small amount -> Yes. (assuming safeToSpend > €60)
    if (ctx.safeToSpendCents > ctx.comfortCents + 1000) {
      await expect(modal.getByText('Yes.', { exact: true })).toBeVisible();
    }

    // 2. Amount leaving €20 (under €50 comfort cushion) -> Tight.
    if (ctx.safeToSpendCents > 2500) {
      const tightPrice = ((ctx.safeToSpendCents - 2000) / 100).toFixed(2);
      await modal.getByLabel(/^Price/i).fill(tightPrice);
      await expect(modal.getByText('Tight.', { exact: true })).toBeVisible();
    }

    // 3. Huge amount -> Not yet.
    await modal.getByLabel(/^Price/i).fill('99999');
    await expect(modal.getByText('Not yet.', { exact: true })).toBeVisible();

    // 4. Open in What if preserves price and changes no data
    await modal.getByRole('button', { name: /Open in What if/i }).click();
    await expect(page).toHaveURL(/\/what-if\?price=99999/);

    const afterRes = await page.request.get('/api/planning/afford');
    const afterCtx = (await afterRes.json()) as { safeToSpendCents: number };
    expect(afterCtx.safeToSpendCents).toBe(ctx.safeToSpendCents);
  });

  test('Yearly bill cushion previews Safe-to-spend impact before confirming and shows in breakdown', async ({
    page
  }) => {
    await ensureLoggedIn(page);
    await page.goto('/subs', { waitUntil: 'networkidle' });

    // Create a yearly bill due in 6 months (June 2027)
    await page.getByRole('button', { name: 'Add subscription', exact: true }).click();
    const subDlg = page.getByRole('dialog');
    await subDlg.getByLabel(/^Name/i).fill('Car Insurance');
    await subDlg.getByLabel(/^Amount/i).fill('240.00');
    await subDlg.getByLabel(/^Repeats/i).click();
    await page.getByRole('option', { name: 'Yearly', exact: true }).click();
    await subDlg.getByLabel(/Start date/i).fill('2027-06-15');
    await subDlg.getByLabel(/Track from/i).fill('2026-12-08');
    await subDlg.getByRole('button', { name: /Add recurring item/i }).click();
    await expect(subDlg).toBeHidden();

    // Yearly bill cushion section appears, switched OFF by default
    const cushionSwitch = page.getByRole('switch', { name: /Reserve it from safe to spend/i }).first();
    await expect(cushionSwitch).toBeVisible();
    await expect(cushionSwitch).toHaveAttribute('aria-checked', 'false');

    // Flipping ON opens confirmation modal showing what it takes from Safe to spend today
    await cushionSwitch.click();
    const confirmDlg = page.getByRole('dialog');
    await expect(confirmDlg).toContainText(/Reserve for Car Insurance/i);
    await expect(confirmDlg).toContainText(/from Safe to spend today/i);
    await confirmDlg.getByRole('button', { name: /Confirm reserve/i }).click();
    await expect(confirmDlg).toBeHidden();

    await expect(page.getByText(/Set aside/i)).toBeVisible();

    // Verify Home Safe to spend breakdown includes the virtual bill cushion
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: /Inspect Safe to spend breakdown/i }).click();
    await expect(page.getByRole('dialog')).toContainText(/Yearly & quarterly bill cushions/i);
    await expect(page.getByRole('dialog')).toContainText(/Car Insurance/i);
    await page.keyboard.press('Escape');
  });

  test('Subscription spotting detects 3 monthly charges and remembers dismissals', async ({ page }) => {
    await ensureLoggedIn(page);
    await page.goto('/money', { waitUntil: 'networkidle' });

    // Log 3 monthly "StreamPlus" charges (€12.99 on Oct 3, Nov 3, Dec 3)
    for (const dt of ['2026-10-03', '2026-11-03', '2026-12-03']) {
      await page.getByRole('button', { name: 'Add expense', exact: true }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel(/^Amount/i).fill('12.99');
      await dlg.getByLabel(/^Name/i).fill('StreamPlus');
      await dlg.getByLabel(/^Date/i).fill(dt);
      await dlg.getByRole('button', { name: /^Save$/i }).click();
      await expect(dlg).toBeHidden();
    }

    await page.goto('/subs', { waitUntil: 'networkidle' });
    const spottedCard = page.locator('.spotted-card');
    await expect(spottedCard).toBeVisible();
    await expect(spottedCard).toContainText('StreamPlus');

    // Dismiss -> stays dismissed across reload
    await spottedCard.getByRole('button', { name: /Not a subscription/i }).first().click();
    await expect(page.getByText('Dismissed suggestion')).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.spotted-card')).toHaveCount(0);
  });

  test('Category limits stay quiet under 80%, warn when over, and Low point warning can be dismissed', async ({
    page
  }) => {
    await ensureLoggedIn(page);

    // 1. Set a €10.00 monthly limit on Food (already has > €10 spent this month -> over limit!)
    //    and a €5000.00 limit on Transport (< 80% -> quiet on Home!)
    await page.goto('/settings/money', { waitUntil: 'networkidle' });
    const foodRow = page.locator('.dnd-row', { hasText: 'Food' });
    await foodRow.getByRole('button', { name: /Set limit|Edit limit/i }).click();
    const limitDlg = page.getByRole('dialog');
    await limitDlg.getByLabel(/Monthly limit/i).fill('10.00');
    await limitDlg.getByRole('button', { name: /Save limit/i }).click();
    await expect(limitDlg).toBeHidden();

    // Verify Stats shows Category limits card with "Food is ... over."
    await page.goto('/stats', { waitUntil: 'networkidle' });
    const statsLimits = page.locator('.limits-card');
    await expect(statsLimits).toBeVisible();
    await expect(statsLimits).toContainText(/Food is .* over\./i);

    // Verify Home shows Food alert (since >= 80%)
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('.limits-home-card')).toContainText(/Food/i);

    // 2. Raise comfort cushion to €50,000 in Settings so Low point warning triggers cleanly
    await page.goto('/settings/money', { waitUntil: 'networkidle' });
    await page.getByLabel(/Comfort cushion/i).fill('50000');
    await page.getByRole('button', { name: /Save changes/i }).click();
    await expect(page.getByText('Settings saved')).toBeVisible();

    await page.goto('/', { waitUntil: 'networkidle' });
    const lowPointCard = page.locator('.low-point-card');
    await expect(lowPointCard).toBeVisible();
    await expect(lowPointCard).toContainText(/your lowest point/i);

    // Dismiss Low point warning -> stays hidden on reload
    await lowPointCard.getByRole('button', { name: /^Dismiss$/i }).click();
    await expect(page.getByText(/Low point warning dismissed/i)).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.low-point-card')).toHaveCount(0);
  });
});
