import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function generateTotp(secretBase32: string, stepOffset = 0): string {
  const clean = secretBase32.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const step = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', Buffer.from(bytes)).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const bin =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}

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

test.describe.serial('Batch 3 — Security (TOTP 2FA, recovery codes, password-gated disable/passkeys)', () => {
  test('enables 2FA only after recovery confirmation + valid TOTP, logs in with recovery code, and requires password to disable', async ({
    page
  }) => {
    await ensureLoggedIn(page);
    await page.goto('/settings/security', { waitUntil: 'networkidle' });

    // 1. Start 2FA setup
    await page.getByRole('button', { name: /Set up two-factor/i }).click();
    const dlg = page.getByRole('dialog');
    const qrImg = dlg.locator('.qr-svg img');
    await expect(qrImg).toBeVisible();
    await expect(qrImg).toHaveAttribute('src', /^data:image\/svg\+xml/);
    const secret = (await dlg.locator('.qr-secret').innerText()).trim();
    const firstRecoveryCode = (await dlg.locator('.rec-code').first().innerText()).trim();

    // Verify button is disabled until recovery codes checkbox is checked
    const confirmBtn = dlg.getByRole('button', { name: /Verify & enable 2FA/i });
    await expect(confirmBtn).toBeDisabled();

    await dlg.getByLabel(/I have saved these recovery codes/i).check();
    await expect(confirmBtn).toBeEnabled();

    // Enter valid TOTP code -> enables 2FA
    await dlg.getByLabel(/6-digit code/i).fill(generateTotp(secret));
    await confirmBtn.click();
    await expect(dlg).toBeHidden();
    await expect(page.getByText('2FA on', { exact: true })).toBeVisible();

    // 2. Log out and log back in -> prompted for 2FA -> verify using one-time recovery code
    await page.getByRole('button', { name: /^Log out$/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();

    await expect(page.getByRole('heading', { name: /Two-factor check/i })).toBeVisible();
    await page.getByRole('button', { name: /Use recovery code/i }).click();
    await page.getByLabel(/Recovery code/i).fill(firstRecoveryCode);
    await page.getByRole('button', { name: /^Verify$/i }).click();
    await expect(page).toHaveURL(/\/$/);

    // 3. Disabling 2FA requires password (wrong password rejected, right password succeeds)
    await page.goto('/settings/security', { waitUntil: 'networkidle' });
    await expect(page.getByText(/7 unused recovery\s+codes/i)).toBeVisible();

    await page.getByRole('button', { name: /Disable 2FA/i }).click();
    const disDlg = page.getByRole('dialog');
    await disDlg.getByLabel(/Current password/i).fill('wrong-pass-xyz');
    await disDlg.getByRole('button', { name: /^Disable 2FA$/i }).click();
    await expect(disDlg.getByText(/incorrect/i)).toBeVisible();

    await disDlg.getByLabel(/Current password/i).fill('peel-rotated-pass-456');
    await disDlg.getByRole('button', { name: /^Disable 2FA$/i }).click();
    await expect(disDlg).toBeHidden();
    await expect(page.getByRole('button', { name: /Set up two-factor/i })).toBeVisible();

    // 4. Adding a passkey requires current password (wrong password rejected)
    await page.getByRole('button', { name: /Add a passkey/i }).click();
    const pkDlg = page.getByRole('dialog');
    await pkDlg.getByLabel(/Device name/i).fill('Test Key');
    await pkDlg.getByLabel(/Current password/i).fill('wrong-pass-xyz');
    await pkDlg.getByRole('button', { name: /^Continue$/i }).click();
    await expect(pkDlg.getByText(/incorrect/i)).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
