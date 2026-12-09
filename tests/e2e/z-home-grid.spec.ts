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

test('Desktop Home Grid: drag, resize with min/max, keyboard move/resize + aria-live, undo/redo, cancel, presets, persistence, and reset', async ({
  page
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await ensureLoggedIn(page);

  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Customize Home/i }).click();

  // Edit toolbar + Automatic/Custom mode switch + hidden widgets side panel appear
  await expect(page.getByRole('toolbar', { name: /Home layout editor controls/i })).toBeVisible();
  await expect(page.getByRole('complementary', { name: /Hidden widgets/i })).toBeVisible();

  // Switch to Custom grid mode to test drag, resize, and dashed underlay
  await page.getByRole('radiogroup', { name: 'Layout mode' }).getByRole('radio', { name: 'Custom grid' }).click();
  await expect(page.locator('.grid-underlay')).toBeVisible();

  // 1. Add a hidden widget (Net worth & balances)
  const hiddenPanel = page.getByRole('complementary', { name: /Hidden widgets/i });
  await hiddenPanel
    .locator('.hidden-row', { hasText: 'Net worth & balances' })
    .getByRole('button', { name: /Add/i })
    .click();

  const nwWidget = page.locator('.grid-item[data-widget-id="net-worth"]');
  await expect(nwWidget).toBeVisible();

  // 2. Keyboard grab (Space), move (ArrowRight), resize (Shift+ArrowRight), and drop (Space)
  await nwWidget.focus();
  await page.keyboard.press('Space');
  const origX = Number(await nwWidget.getAttribute('data-grid-x'));
  const origW = Number(await nwWidget.getAttribute('data-grid-w'));
  await page.keyboard.press('ArrowRight');
  expect(Number(await nwWidget.getAttribute('data-grid-x'))).toBe(origX + 1);

  await page.keyboard.press('Shift+ArrowRight');
  expect(Number(await nwWidget.getAttribute('data-grid-w'))).toBe(origW + 1);
  await page.keyboard.press('Space');

  // Verify aria-live announcer spoke the update
  const liveText = await page.locator('.grid-editor-root [aria-live="polite"]').textContent();
  expect(liveText).toMatch(/Dropped Net worth/i);

  // 3. Undo & Redo
  await page.getByRole('button', { name: /Undo layout change/i }).click();
  expect(Number(await nwWidget.getAttribute('data-grid-w'))).toBe(origW);
  await page.getByRole('button', { name: /Redo layout change/i }).click();
  expect(Number(await nwWidget.getAttribute('data-grid-w'))).toBe(origW + 1);

  // 4. Pointer resize enforces maxW (6 for net-worth)
  const resizeSe = nwWidget.locator('.resize-handle--se');
  const rBox = await resizeSe.boundingBox();
  expect(rBox).not.toBeNull();
  await page.mouse.move(rBox!.x + rBox!.width / 2, rBox!.y + rBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(rBox!.x + 600, rBox!.y + 400, { steps: 6 });
  await page.mouse.up();
  expect(Number(await nwWidget.getAttribute('data-grid-w'))).toBeLessThanOrEqual(6);
  expect(Number(await nwWidget.getAttribute('data-grid-h'))).toBeLessThanOrEqual(4);

  // 5. Pointer drag safe-to-spend -> resolves collisions with zero overlapping widgets
  const heroWidget = page.locator('.grid-item[data-widget-id="safe-to-spend"]');
  const handle = heroWidget.locator('.drag-handle');
  const hBox = await handle.boundingBox();
  expect(hBox).not.toBeNull();
  await page.mouse.move(hBox!.x + 20, hBox!.y + hBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(hBox!.x + 260, hBox!.y + 180, { steps: 6 });
  await page.mouse.up();

  // Verify zero overlapping visible widgets
  const overlaps = await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('.grid-item')).map((el) => ({
      id: el.getAttribute('data-widget-id'),
      x: Number(el.getAttribute('data-grid-x')),
      y: Number(el.getAttribute('data-grid-y')),
      w: Number(el.getAttribute('data-grid-w')),
      h: Number(el.getAttribute('data-grid-h'))
    }));
    let count = 0;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i]!;
        const b = items[j]!;
        if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) count++;
      }
    }
    return count;
  });
  expect(overlaps).toBe(0);

  // 6. Cancel discards unsaved edits
  await page.getByRole('button', { name: /^Cancel$/i }).click();
  await expect(page.getByRole('toolbar', { name: /Home layout editor controls/i })).toHaveCount(0);

  // 7. Apply Detailed preset, Save, and verify persistence across reload
  await page.getByRole('button', { name: /Customize Home/i }).click();
  await page.getByRole('button', { name: /^Detailed$/i }).click();
  await page.getByRole('button', { name: /^Save layout$/i }).click();
  await expect(page.getByRole('toolbar', { name: /Home layout editor controls/i })).toHaveCount(0);

  await expect(page.locator('[data-widget-id="net-worth"]')).toBeVisible();
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.locator('[data-widget-id="net-worth"]')).toBeVisible();

  // 8. Reset to default with confirmation
  await page.getByRole('button', { name: /Customize Home/i }).click();
  await page.getByRole('button', { name: /^Reset to default$/i }).click();
  await page.getByRole('button', { name: /^Confirm reset$/i }).click();
  await expect(page.locator('[data-widget-id="net-worth"]')).toHaveCount(0);
});
