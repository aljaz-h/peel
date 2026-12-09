import { expect, test } from '@playwright/test';

test.describe.serial('Phase 1B — Accounts, Categories, Ledger, Quick Add, Trash, CSV & Backup', () => {
  test('creates accounts, adds expenses via quick-entry + suggestions, transfers, and edits/deletes with Undo & Trash', async ({
    page
  }) => {
    // Log in as owner created in auth-and-shell.spec.ts (or setup if run standalone)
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

    // 1. Add a non-spendable Savings account in Settings
    await page.goto('/settings/money');
    await page.getByRole('button', { name: /Add account/i }).click();
    const acctDialog = page.getByRole('dialog');
    await acctDialog.getByLabel(/Account name/i).fill('Savings');
    await acctDialog.getByLabel(/Starting balance/i).fill('500.00');
    // Toggle off "Include in spendable balance"
    await acctDialog.getByRole('switch', { name: /Include in spendable balance/i }).click();
    await acctDialog.getByRole('button', { name: /Save account/i }).click();
    await expect(page.getByText('Account added')).toBeVisible();
    await expect(page.getByText('Savings', { exact: true })).toBeVisible();

    // 2. Quick-add an expense from Home using "12.50 lunch"
    await page.goto('/');
    await page.getByRole('button', { name: /Add expense/i }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/Quick entry/i).fill('12.50 lunch');
    await expect(modal.getByLabel(/^Amount/i)).toHaveValue('12.50');
    await expect(modal.getByLabel(/^Name/i)).toHaveValue('Lunch');
    await modal.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText('Expense saved')).toBeVisible();

    // 3. Open modal again: verify "Lunch" history suggestion appears, and add formula-test entry "=1+1"
    await page.getByRole('button', { name: /Add expense/i }).click();
    await expect(
      page.getByRole('dialog').getByRole('button', { name: /^Lunch\s/i })
    ).toBeVisible();
    await page.getByRole('dialog').getByLabel(/^Amount/i).fill('9.00');
    await page.getByRole('dialog').getByLabel(/^Name/i).fill('=1+1');
    await page.getByRole('dialog').getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText('Expense saved')).toBeVisible();

    // 4. Add income "+1450 paycheck"
    await page.getByRole('button', { name: /Add expense/i }).click();
    await page.getByRole('dialog').getByLabel(/Quick entry/i).fill('+1450 paycheck');
    await expect(page.getByRole('dialog').getByRole('radio', { name: 'Income' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await page.getByRole('dialog').getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText('Income saved')).toBeVisible();

    // 5. Navigate to Money, verify KPIs, search, delete + Undo, then delete + Trash restore
    await page.goto('/money');
    await expect(page.getByRole('heading', { name: /Money in, money out/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /Lunch.*12\.50/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /Paycheck/i })).toBeVisible();

    // Search via FTS5
    await page.getByLabel(/^Search$/i).fill('lunch');
    await expect(page.getByRole('row', { name: /Lunch.*12\.50/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /Paycheck/i })).toHaveCount(0);
    await page.getByLabel(/^Search$/i).fill('');
    await expect(page.getByRole('row', { name: /Paycheck/i })).toBeVisible();

    // Delete Lunch -> click Undo toast
    await page.getByRole('button', { name: 'Delete Lunch', exact: true }).click();
    await expect(page.getByText('Moved to Trash')).toBeVisible();
    await page.getByRole('button', { name: /^Undo$/i }).click();
    await expect(page.getByRole('row', { name: /Lunch.*12\.50/i })).toBeVisible();

    // Delete again and restore from /trash
    await page.getByRole('button', { name: 'Delete Lunch', exact: true }).click();
    await page.goto('/trash');
    await expect(page.getByRole('row', { name: /Lunch.*12\.50/i })).toBeVisible();
    await page
      .getByRole('row', { name: /Lunch.*12\.50/i })
      .getByRole('button', { name: /Restore/i })
      .click();
    await expect(page.getByText('Trash is empty')).toBeVisible();
  });

  test('tests svelte-dnd-action built-in keyboard category reordering, safe CSV export, and full backup/restore', async ({
    page
  }) => {
    await page.goto('/login');
    if (page.url().endsWith('/login')) {
      await page.getByLabel(/^Username/i).fill('alex');
      await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
      await page.getByRole('button', { name: /^Log in$/i }).click();
      await expect(page).toHaveURL(/\/$/);
    }

    await page.goto('/settings/money');

    // Test svelte-dnd-action's built-in keyboard reordering on expense categories
    const catList = page.locator('[aria-label="Expense categories"]');
    const firstBefore = await catList.locator('.dnd-row .row-title').nth(0).textContent();
    const secondBefore = await catList.locator('.dnd-row .row-title').nth(1).textContent();
    expect(firstBefore).toBeTruthy();
    expect(secondBefore).toBeTruthy();

    await catList.locator('.dnd-row').nth(0).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');

    await expect(catList.locator('.dnd-row .row-title').nth(0)).toHaveText(secondBefore!);
    await expect(catList.locator('.dnd-row .row-title').nth(1)).toHaveText(firstBefore!);

    // Reload and verify persisted order
    await page.reload();
    await expect(
      page.locator('[aria-label="Expense categories"] .dnd-row .row-title').nth(0)
    ).toHaveText(secondBefore!);

    // Verify formula-injection-safe CSV export
    const csvRes = await page.request.get('/api/export/csv');
    expect(csvRes.status()).toBe(200);
    const csvText = await csvRes.text();
    expect(csvText).toContain('Date,Description,Type,Category,Account,Amount,Currency,Notes');
    expect(csvText).toContain("'=1+1");
    expect(csvText).toContain('Lunch');

    // Download full backup JSON, wipe all data, and restore from backup
    const backupRes = await page.request.get('/api/backup');
    expect(backupRes.status()).toBe(200);
    const backupText = await backupRes.text();
    expect(backupText).toContain('"peel-backup-v2"');
    expect(backupText).not.toContain('passwordHash');

    // Wipe all data (now in Settings -> Data Danger zone)
    await page.goto('/settings/data');
    await page.getByRole('button', { name: /Delete all data/i }).click();
    const delModal = page.getByRole('dialog');
    await delModal.getByLabel(/Type DELETE to confirm/i).fill('DELETE');
    await delModal.getByRole('button', { name: /Permanently delete everything/i }).click();
    await expect(page.getByText('All data deleted')).toBeVisible();

    // Confirm Money is empty
    await page.goto('/money');
    await expect(page.getByText('No entries match')).toBeVisible();

    // Restore from backup in Settings -> Data
    await page.goto('/settings/data');
    await page.getByRole('button', { name: /Import or restore/i }).click();
    const restoreModal = page.getByRole('dialog');
    await restoreModal.locator('input[type="file"]').setInputFiles({
      name: 'peel-backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backupText, 'utf8')
    });
    await restoreModal.getByRole('button', { name: /Restore backup/i }).click();
    await expect(page.getByText(/Restored \d+ transactions/i)).toBeVisible();

    // Verify restored data appears on Money
    await page.goto('/money');
    await expect(page.getByRole('row', { name: /Lunch.*12\.50/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /Paycheck/i })).toBeVisible();
  });
});
