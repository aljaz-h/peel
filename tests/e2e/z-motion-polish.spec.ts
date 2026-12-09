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

test('Motion polish: rapid nav clicking keeps sliding indicator aligned, reduce-motion stops motion, and 4x CPU has 0 CLS', async ({
  page,
  context
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ensureLoggedIn(page);

  // 1. Rapid clicking across desktop navigation (first -> last -> middle -> first)
  const nav = page.locator('nav[aria-label="Primary"]');
  const pill = nav.locator('[data-testid="sliding-pill"]');
  await expect(pill).toBeVisible();

  const sequence = ['What if', 'Money', 'Stats', 'Subs', 'Goals', 'Home'];
  for (const label of sequence) {
    await nav.getByRole('link', { name: label }).click();
  }
  await expect(page).toHaveURL(/\/$/);

  // Wait briefly for spring transition to settle and verify exact alignment with active link
  await page.waitForTimeout(320);
  const activeLink = nav.locator('.nav-pill__link--active');
  const linkBox = await activeLink.boundingBox();
  const pillBox = await pill.boundingBox();
  expect(linkBox).not.toBeNull();
  expect(pillBox).not.toBeNull();
  expect(Math.abs(pillBox!.x - linkBox!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(pillBox!.width - linkBox!.width)).toBeLessThanOrEqual(2);

  // 2. SegmentedControl rapid toggle alignment on /money
  await nav.getByRole('link', { name: 'Money' }).click();
  await expect(page).toHaveURL(/\/money/);
  const seg = page.locator('.segmented').first();
  const segPill = seg.locator('[data-testid="sliding-pill"]');
  await seg.getByRole('radio', { name: 'Expenses' }).click();
  await seg.getByRole('radio', { name: 'Income' }).click();
  await seg.getByRole('radio', { name: 'All' }).click();
  await page.waitForTimeout(300);

  const activeSeg = seg.locator('.segmented__btn--active');
  const segBtnBox = await activeSeg.boundingBox();
  const segPillBox = await segPill.boundingBox();
  expect(segBtnBox).not.toBeNull();
  expect(segPillBox).not.toBeNull();
  expect(Math.abs(segPillBox!.x - segBtnBox!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(segPillBox!.width - segBtnBox!.width)).toBeLessThanOrEqual(2);

  // 3. Settings -> Reduce motion switch disables animations & persists across reload
  await page.goto('/settings/appearance');
  const reduceSwitch = page.locator('#settings-reduce-motion');
  await expect(reduceSwitch).toBeVisible();
  await reduceSwitch.click();

  await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', 'true');
  const motionState = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const pillEl = document.querySelector('[data-testid="sliding-pill"]');
    return {
      durBase: style.getPropertyValue('--dur-base').trim(),
      pillTransition: pillEl ? getComputedStyle(pillEl).transitionDuration : '0s'
    };
  });
  expect(['0ms', '0s']).toContain(motionState.durBase);
  // Computed transitionDuration under data-reduce-motion="true" is 0.001ms (0.000001s)
  expect(Number.parseFloat(motionState.pillTransition)).toBeLessThanOrEqual(0.001);

  // Reload and confirm persistence
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-reduce-motion', 'true');

  // Turn reduce motion back off for the 4x CPU + CLS check
  await page.locator('#settings-reduce-motion').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-reduce-motion', 'true');

  // 4. 4x CPU throttle + CLS check across navigation and overlay open/close
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  await page.goto('/');
  await page.evaluate(() => {
    (window as unknown as { __peelCls: number }).__peelCls = 0;
    const obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const ls = entry as PerformanceEntry & { value?: number; hadRecentInput?: boolean };
        if (!ls.hadRecentInput && typeof ls.value === 'number') {
          (window as unknown as { __peelCls: number }).__peelCls += ls.value;
        }
      }
    });
    obs.observe({ type: 'layout-shift', buffered: false });
  });

  // Navigate & open/close Command Bar under 4x CPU slowdown
  await nav.getByRole('link', { name: 'Goals' }).click();
  await expect(page).toHaveURL(/\/goals/);
  await nav.getByRole('link', { name: 'Subs' }).click();
  await expect(page).toHaveURL(/\/subs/);
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox')).not.toBeVisible();
  await nav.getByRole('link', { name: 'Home' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.waitForTimeout(250);

  const totalCls = await page.evaluate(
    () => (window as unknown as { __peelCls: number }).__peelCls ?? 0
  );
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  expect(totalCls).toBeLessThan(0.01);
});
