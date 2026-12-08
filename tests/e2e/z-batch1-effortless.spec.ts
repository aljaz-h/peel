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

function parseDisplayedEuroToCents(text: string): number {
  const cleaned = text.replace(/\s+/g, '').replace(/[€,$£]/g, '').replace(/−/g, '-');
  const num = Number.parseFloat(cleaned.replace(/,/g, ''));
  return Math.round(num * 100);
}

test.describe.serial('Batch 1 — Effortless (Auto-categories, Favorites, Balance check, Command bar)', () => {
  test('auto-categories remember last category by name and allow override', async ({ page }) => {
    await ensureLoggedIn(page);
    await page.goto('/money');

    // 1. Add "Lidl" under Transport (non-default category)
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/^Amount/i).fill('14.50');
    await modal.getByLabel(/^Name/i).fill('Lidl');
    await modal.getByRole('button', { name: 'Transport', exact: true }).click();
    await modal.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText('Expense saved')).toBeVisible();

    // 2. Open modal again, type "lidl" (case-insensitive) -> auto-selects Transport with hint
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();
    const modal2 = page.getByRole('dialog');
    await modal2.getByLabel(/^Amount/i).fill('8.20');
    await modal2.getByLabel(/^Name/i).fill('lidl');

    await expect(modal2.getByText('Picked from last time. Tap to change.')).toBeVisible();
    await expect(modal2.getByRole('button', { name: 'Transport', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // 3. Override to Shopping -> hint disappears and Shopping is selected
    await modal2.getByRole('button', { name: 'Shopping', exact: true }).click();
    await expect(modal2.getByText('Picked from last time. Tap to change.')).toBeHidden();
    await expect(modal2.getByRole('button', { name: 'Shopping', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await modal2.getByRole('button', { name: /^Save$/i }).click();
    await expect(modal2).toBeHidden();
  });

  test('favorites log in one tap with Undo, respect blur, and appear in Add modal', async ({ page }) => {
    await ensureLoggedIn(page);
    await page.goto('/money');

    // Create a favorite "Espresso" €2.50
    await page.getByRole('button', { name: /New favorite/i }).click();
    const favModal = page.getByRole('dialog');
    await favModal.getByLabel(/^Name/i).fill('Espresso');
    await favModal.getByLabel(/^Amount/i).fill('2.50');
    await favModal.getByRole('button', { name: /Save favorite/i }).click();
    await expect(page.getByText('Favorite saved')).toBeVisible();

    // Blur masks favorite amount
    const blurBtn = page.locator('.desktop-header').getByRole('button', { name: /Blur amounts/i });
    await blurBtn.click();
    await expect(page.locator('.favorites-card').getByText('••••')).toBeVisible();
    await page.locator('.desktop-header').getByRole('button', { name: /Show amounts/i }).click();

    // One-tap logs immediately with Undo toast
    await page.locator('.favorites-card').getByRole('button', { name: /Espresso/i }).first().click();
    await expect(page.getByText('Saved Espresso')).toBeVisible();
    await expect(page.getByRole('row', { name: /Espresso.*2\.50/i })).toBeVisible();

    // Undo removes the logged entry
    await page.getByRole('button', { name: /^Undo$/i }).click();
    await expect(page.getByText('Entry undone')).toBeVisible();
    await expect(page.getByRole('row', { name: /Espresso.*2\.50/i })).toHaveCount(0);

    // Favorite also appears at top of Add Expense modal
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();
    await expect(
      page.getByRole('dialog').getByRole('button', { name: /Espresso/i })
    ).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('balance check prefills missing entry, records +/- adjustments out of stats, and supports Undo', async ({
    page
  }) => {
    await ensureLoggedIn(page);

    // Record baseline stats category list & KPIs (deterministic SSR text)
    await page.goto('/stats', { waitUntil: 'networkidle' });
    const baselineCats = await page.locator('.cat-list').innerText();
    const baselineKpis = await page.locator('.kpi-grid').innerText();

    // 1. Open Balance check on /money, read "Peel thinks", enter -€25.00 difference
    await page.goto('/money');
    await page.getByRole('button', { name: /Balance check/i }).click();
    const checkModal = page.getByRole('dialog');
    const peelThinksText = await checkModal.locator('.bc-row__val').first().innerText();
    const currentCents = parseDisplayedEuroToCents(peelThinksText);
    const lowerReal = ((currentCents - 2500) / 100).toFixed(2);
    const higherReal = ((currentCents + 1500) / 100).toFixed(2);

    await checkModal.getByLabel(/What does your bank say/i).fill(lowerReal);
    await expect(checkModal.getByText(/-€25\.00|−€25\.00/)).toBeVisible();

    // Offer to add missing expense -> opens Add Expense modal prefilled with 25.00
    await checkModal.getByRole('button', { name: /Add missing expense/i }).click();
    const addModal = page.getByRole('dialog');
    await expect(addModal.getByLabel(/^Amount/i)).toHaveValue('25.00');
    await page.keyboard.press('Escape');

    // 2. Record negative adjustment (-€25.00) -> verify Adjustment chip & Stats unaffected
    await page.getByRole('button', { name: /Balance check/i }).click();
    const checkModal2 = page.getByRole('dialog');
    await checkModal2.getByLabel(/What does your bank say/i).fill(lowerReal);
    await checkModal2.getByRole('button', { name: /Record adjustment/i }).click();

    await expect(page.getByText('Balance adjustment recorded')).toBeVisible();
    const adjRow = page.getByRole('row', { name: /Balance adjustment.*25\.00/i });
    await expect(adjRow).toBeVisible();
    await expect(adjRow.getByText('Adjustment', { exact: true })).toBeVisible();

    await page.goto('/stats', { waitUntil: 'networkidle' });
    expect(await page.locator('.cat-list').innerText()).toBe(baselineCats);
    expect(await page.locator('.kpi-grid').innerText()).toBe(baselineKpis);

    // Delete that adjustment so balance returns to baseline
    await page.goto('/money');
    await page.getByRole('button', { name: 'Delete Balance adjustment', exact: true }).first().click();
    await expect(page.getByText('Moved to Trash')).toBeVisible();

    // 3. Record positive adjustment (+€15.00) and Undo immediately via Undo toast
    await page.getByRole('button', { name: /Balance check/i }).click();
    const checkModal3 = page.getByRole('dialog');
    await checkModal3.getByLabel(/What does your bank say/i).fill(higherReal);
    await checkModal3.getByRole('button', { name: /Record adjustment/i }).click();
    await expect(page.getByText('Balance adjustment recorded')).toBeVisible();
    await expect(page.getByRole('row', { name: /Balance adjustment.*\+€15\.00/i })).toBeVisible();

    await page
      .getByRole('listitem')
      .filter({ hasText: 'Balance adjustment recorded' })
      .getByRole('button', { name: /^Undo$/i })
      .first()
      .click();
    await expect(page.getByText('Adjustment undone')).toBeVisible();
    await expect(page.getByRole('row', { name: /Balance adjustment.*\+€15\.00/i })).toHaveCount(0);
  });

  test('command bar adds with preview + Undo, avoids ambiguous preselection, pays bill + Undo makes it unpaid again, and works on phone', async ({
    page
  }) => {
    await ensureLoggedIn(page);

    // Create an unpaid recurring bill "Climbing Gym" via /subs UI
    await page.goto('/subs');
    await page.getByRole('button', { name: /Add subscription/i }).click();
    const subDialog = page.getByRole('dialog');
    await subDialog.getByLabel(/^Name/i).fill('Climbing Gym');
    await subDialog.getByLabel(/^Amount/i).fill('29.00');
    await subDialog.getByRole('button', { name: /Add recurring item/i }).click();
    await expect(page.getByRole('row', { name: /Climbing Gym/i })).toBeVisible();

    await page.goto('/', { waitUntil: 'networkidle' });

    // 1. Open Command bar via Ctrl+K -> type "12.50 sandwich" -> Enter confirms preview + Undo
    await page.keyboard.press('Control+k');
    const cmdInput = page.getByRole('combobox', { name: /Type anything/i });
    await expect(cmdInput).toBeVisible();
    await cmdInput.fill('12.50 sandwich');

    const activeOption = page.locator('[role="option"][aria-selected="true"]');
    await expect(activeOption).toContainText('Add €12.50 Sandwich');
    await expect(activeOption).toContainText('·');

    await cmdInput.press('Enter');
    await expect(page.getByText('Saved Sandwich')).toBeVisible();
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Saved Sandwich' })
      .getByRole('button', { name: /^Undo$/i })
      .first()
      .click();
    await expect(page.getByText('Entry undone')).toBeVisible();

    // 2. Ambiguous input "climbing" MUST NOT preselect Pay Climbing Gym
    await page.keyboard.press('Control+k');
    await expect(cmdInput).toBeVisible();

    // Auto-category from server: last "Lidl" was saved under Shopping in the first test
    await cmdInput.fill('9 lidl');
    await expect(page.locator('[role="option"][aria-selected="true"]')).toContainText('Shopping');
    await cmdInput.fill('climbing');
    await expect(page.locator('[role="option"][aria-selected="true"]')).toContainText(
      /Search "climbing"/i
    );

    const ctxBeforePay = (await (await page.request.get('/api/command-context')).json()) as {
      today: string;
      unpaidBills: Array<{ ruleName: string; originalDueDate: string }>;
    };
    const climbingDue = ctxBeforePay.unpaidBills.find((b) => b.ruleName === 'Climbing Gym');
    expect(climbingDue?.originalDueDate).toBe(ctxBeforePay.today);

    // 3. Explicit "pay climbing" preselects Pay Climbing Gym -> Enter marks paid -> Undo makes it unpaid again!
    await cmdInput.fill('pay climbing');
    await expect(page.locator('[role="option"][aria-selected="true"]')).toContainText(
      'Pay Climbing Gym, €29.00'
    );
    await cmdInput.press('Enter');
    await expect(page.getByText('Paid Climbing Gym')).toBeVisible();

    const ctxAfterPay = (await (await page.request.get('/api/command-context')).json()) as {
      unpaidBills: Array<{ ruleName: string; originalDueDate: string }>;
    };
    expect(
      ctxAfterPay.unpaidBills.some(
        (b) => b.ruleName === 'Climbing Gym' && b.originalDueDate === ctxBeforePay.today
      )
    ).toBe(false);

    // Undo bill payment -> bill becomes unpaid again!
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Paid Climbing Gym' })
      .getByRole('button', { name: /^Undo$/i })
      .first()
      .click();
    await expect(page.getByText('Climbing Gym marked unpaid again')).toBeVisible();

    const ctxAfterUndo = (await (await page.request.get('/api/command-context')).json()) as {
      unpaidBills: Array<{ ruleName: string; originalDueDate: string }>;
    };
    expect(
      ctxAfterUndo.unpaidBills.some(
        (b) => b.ruleName === 'Climbing Gym' && b.originalDueDate === ctxBeforePay.today
      )
    ).toBe(true);

    // 4. Phone viewport: Command bar button in mobile header works with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/money');
    const mobileCmdBtn = page
      .locator('.mobile-header')
      .getByRole('button', { name: /Open command bar/i });
    await expect(mobileCmdBtn).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    await mobileCmdBtn.click();
    await expect(page.getByRole('combobox', { name: /Type anything/i })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('balance check disables Record adjustment while offline/unsynced entries exist and avoids double counting after sync', async ({
    page,
    context
  }) => {
    await ensureLoggedIn(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/money', { waitUntil: 'networkidle' });

    // 1. Read baseline balance for the first account
    await page.getByRole('button', { name: /Balance check/i }).click();
    const initModal = page.getByRole('dialog');
    const baselineCents = parseDisplayedEuroToCents(
      await initModal.locator('.bc-row__val').first().innerText()
    );
    await page.keyboard.press('Escape');

    // 2. Go offline and add an €18.00 expense (queued in IndexedDB, not on server yet)
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Add expense', exact: true }).click();
    const addDialog = page.getByRole('dialog');
    await addDialog.getByLabel(/^Amount/i).fill('18.00');
    await addDialog.getByLabel(/^Name/i).fill('Offline Pastry');
    await addDialog.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText(/Saved offline/i)).toBeVisible();

    // 3. Open Balance check BEFORE it syncs and enter the bank balance (which already reflects -€18.00)
    const realAfterPastry = ((baselineCents - 1800) / 100).toFixed(2);
    await page.getByRole('button', { name: /Balance check/i }).click();
    const offlineCheck = page.getByRole('dialog');
    await expect(offlineCheck.getByRole('status')).toContainText(/1 unsynced offline entry/i);
    await expect(offlineCheck.getByRole('status')).toContainText(/isn't counted twice/i);

    await offlineCheck.getByLabel(/What does your bank say/i).fill(realAfterPastry);
    await expect(offlineCheck.getByRole('button', { name: /Record adjustment/i })).toBeDisabled();

    // 4. Reconnect -> queued entry syncs automatically, Peel thinks updates by -€18.00,
    //    and real bank balance now matches Peel with €0.00 difference (zero double counting!)
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect(offlineCheck.getByText(/Matches Peel/i)).toBeVisible({ timeout: 10000 });
    await expect(offlineCheck.getByRole('status')).toHaveCount(0);

    // 5. Verify a genuine different real balance now re-enables Record adjustment
    const genuinelyLower = ((baselineCents - 2300) / 100).toFixed(2);
    await offlineCheck.getByLabel(/What does your bank say/i).fill(genuinelyLower);
    await expect(offlineCheck.getByRole('button', { name: /Record adjustment/i })).toBeEnabled();
    await page.keyboard.press('Escape');

    // Confirm Offline Pastry appears exactly once in ledger
    await expect(page.getByRole('row', { name: /Offline Pastry.*18\.00/i })).toHaveCount(1);
  });
});
