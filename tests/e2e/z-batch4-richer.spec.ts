import { expect, test } from '@playwright/test';
import sharp from 'sharp';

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

test('Batch 4: split purchase, receipt photo upload/viewer, zip backup, and owed/owing partial payment', async ({
  page
}) => {
  await ensureLoggedIn(page);

  // 1. Add a split expense with a receipt photo attached
  await page.goto('/money', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Add expense/i }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('#tx-amount').fill('50.00');
  await dlg.locator('#tx-name').fill('Supermarket Run');

  // Enable split mode
  await dlg.getByRole('button', { name: /Split purchase/i }).click();
  const splitInputs = dlg.locator('input[name^="splitAmt-"]');
  await expect(splitInputs).toHaveCount(2);
  await splitInputs.nth(0).fill('35.00');
  await splitInputs.nth(1).fill('15.00');
  await expect(dlg.getByText('Balanced')).toBeVisible();

  // Attach a real JPEG receipt photo
  const jpegBuf = await sharp({
    create: { width: 30, height: 20, channels: 3, background: { r: 120, g: 180, b: 90 } }
  })
    .jpeg()
    .toBuffer();

  await dlg.locator('#tx-receipt-file').setInputFiles({
    name: 'receipt.jpg',
    mimeType: 'image/jpeg',
    buffer: jpegBuf
  });

  await dlg.locator('button[type="submit"]').click();
  await dlg.waitFor({ state: 'detached' });

  // Verify split badge and receipt pill appear in /money
  const row = page.locator('tr', { hasText: 'Supermarket Run' }).first();
  await expect(row).toBeVisible();
  await expect(row.getByText('Split (2)')).toBeVisible();
  const receiptBtn = row.getByRole('button', { name: 'Receipt', exact: true });
  await expect(receiptBtn).toBeVisible();

  // Open receipt lightbox and verify image loads cleanly (owner-scoped)
  await receiptBtn.click();
  const viewerDlg = page.getByRole('dialog');
  const img = viewerDlg.locator('img');
  await expect(img).toBeVisible();
  const imgSrc = await img.getAttribute('src');
  expect(imgSrc).toMatch(/^\/api\/receipts\//);
  const imgRes = await page.request.get(imgSrc!);
  expect(imgRes.status()).toBe(200);
  expect(imgRes.headers()['content-type']).toContain('image/jpeg');
  await viewerDlg.getByRole('button', { name: 'Close', exact: true }).last().click();
  await viewerDlg.waitFor({ state: 'detached' });

  // Verify /api/backup switches to .zip because a receipt exists
  const backupRes = await page.request.get('/api/backup');
  expect(backupRes.status()).toBe(200);
  expect(backupRes.headers()['content-type']).toContain('application/zip');

  // 2. Owed & owing: add "I owe Sam €40" and record a €15 partial payment
  const owedCard = page.locator('#owed-and-owing');
  await expect(owedCard).toBeVisible();
  await owedCard.getByRole('button', { name: '+ Add', exact: true }).click();
  const debtDlg = page.getByRole('dialog');
  await debtDlg.getByRole('radio', { name: 'I owe' }).click();
  await debtDlg.locator('#debt-person').fill('Sam');
  await debtDlg.locator('#debt-amount').fill('40.00');
  await debtDlg.getByRole('button', { name: 'Save', exact: true }).click();
  await debtDlg.waitFor({ state: 'detached' });

  const samRow = owedCard.locator('li', { hasText: 'Sam' }).first();
  await expect(samRow).toBeVisible();
  await expect(samRow).toContainText('40.00');

  await samRow.getByRole('button', { name: /Record payment/i }).click();
  const payDlg = page.getByRole('dialog');
  await payDlg.locator('#debt-pay-amt').fill('15.00');
  await payDlg.getByRole('button', { name: /Save payment/i }).click();
  await payDlg.waitFor({ state: 'detached' });

  await expect(samRow).toContainText('25.00');
  await expect(samRow).toContainText('Paid');
});
