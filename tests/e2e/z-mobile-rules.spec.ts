import { expect, test } from '@playwright/test';

/**
 * Automated enforcement of docs/mobile-rules.md.
 * Fails the build when any mobile layout, tap-target, bottom-bar clearance,
 * input font-size, or viewport zoom rule is broken.
 */

const ALL_ROUTES = [
  '/',
  '/money',
  '/subs',
  '/goals',
  '/stats',
  '/what-if',
  '/settings',
  '/settings/appearance',
  '/settings/money',
  '/settings/notifications',
  '/settings/connections',
  '/settings/security',
  '/settings/data',
  '/settings/extras',
  '/settings/about'
] as const;

const CORE_ROUTES = ['/', '/money', '/subs', '/goals', '/stats', '/what-if', '/settings'] as const;

const DEVICE_VIEWPORTS = [
  { name: '360x740', width: 360, height: 740 },
  { name: 'iPhone SE', width: 375, height: 667 },
  { name: 'iPhone 14', width: 390, height: 844 },
  { name: 'Pixel 7', width: 412, height: 915 },
  { name: 'Landscape 740x360', width: 740, height: 360 },
  { name: 'Landscape iPhone 14', width: 844, height: 390 }
] as const;

// Documented exceptions from docs/mobile-rules.md (keep in sync with that table)
const DOCUMENTED_TAP_EXCEPTION_SELECTORS = [
  '.skip-link',
  'p a',
  '.forecast-empty__link',
  '.about-link',
  '.horizon-btn',
  '.receipt-pill',
  '.nothing-yet-chip',
  '.matrix-table input[type="checkbox"]',
  '.accent-swatch'
];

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

test('Mobile rules: viewport meta, zero overflow across devices & landscape, 44x44 tap targets, bottom-bar clearance, and >=16px inputs', async ({
  page
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await ensureLoggedIn(page);

  // 1. Viewport meta allows pinch zoom and includes viewport-fit=cover
  const viewportMeta = await page.evaluate(() => {
    const el = document.querySelector('meta[name="viewport"]');
    return el?.getAttribute('content') ?? '';
  });
  expect(viewportMeta).toContain('viewport-fit=cover');
  expect(viewportMeta.toLowerCase()).not.toContain('user-scalable=no');
  expect(viewportMeta.toLowerCase()).not.toContain('maximum-scale=1');

  // 2. Bottom bar has at most 5 items
  await expect(page.locator('.mobile-nav')).toBeVisible();
  const navCount = await page.locator('.mobile-nav .mobile-nav__item').count();
  expect(navCount).toBeGreaterThan(0);
  expect(navCount).toBeLessThanOrEqual(5);

  const violations: string[] = [];

  // 3. Full rule audit across all 15 routes at 360x740 (strictest portrait width)
  for (const route of ALL_ROUTES) {
    await page.goto(route, { waitUntil: 'networkidle' });

    // Scroll to the very bottom so we can check bottom-bar clearance accurately
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(80);

    const audit = await page.evaluate((exceptionSelectors: string[]) => {
      const routeIssues: string[] = [];

      // (a) No horizontal overflow
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      if (overflow > 1) {
        routeIssues.push(`OVERFLOW +${overflow}px`);
      }

      // (b) Tap target >= 44x44 px on visible interactive controls
      const interactive = document.querySelectorAll(
        'button, a[href], input, select, textarea, [role="switch"], [role="radio"]'
      );
      for (const el of interactive) {
        const style = getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.opacity === '0' ||
          el.closest('[aria-hidden="true"]') ||
          el.classList.contains('visually-hidden')
        ) {
          continue;
        }
        if (el instanceof HTMLInputElement && el.type === 'hidden') continue;
        if (exceptionSelectors.some((sel) => el.matches(sel))) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        // If a switch/checkbox is wrapped inside a >=44px label/button, use the hit wrapper
        const hitTarget =
          el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'checkbox'
            ? (el.closest('label') ?? el)
            : el;
        const hitRect = hitTarget.getBoundingClientRect();

        if (hitRect.width < 43.5 || hitRect.height < 43.5) {
          const desc =
            el.getAttribute('aria-label') ||
            el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 32) ||
            el.id ||
            el.className ||
            el.tagName;
          routeIssues.push(
            `TAP_TARGET <44px: ${el.tagName.toLowerCase()} "${desc}" (${Math.round(hitRect.width)}x${Math.round(hitRect.height)})`
          );
        }
      }

      // (c) Inputs >= 16px computed font-size
      const formControls = document.querySelectorAll('input, select, textarea');
      for (const el of formControls) {
        if (
          el instanceof HTMLInputElement &&
          ['hidden', 'checkbox', 'radio', 'file', 'range', 'submit', 'button'].includes(el.type)
        ) {
          continue;
        }
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const fs = parseFloat(style.fontSize);
        if (fs < 15.9) {
          const desc = el.getAttribute('aria-label') || el.id || el.getAttribute('name') || el.tagName;
          routeIssues.push(`INPUT_FONT <16px: "${desc}" (${fs.toFixed(1)}px)`);
        }
      }

      // (d) Last visible content element clears the fixed bottom nav bar
      const bottomNav = document.querySelector('.mobile-nav');
      const main = document.querySelector('main');
      if (bottomNav && main) {
        const navRect = bottomNav.getBoundingClientRect();
        if (navRect.height > 0 && navRect.top < window.innerHeight) {
          const children = Array.from(
            main.querySelectorAll('section, article, form, .peel-card, .nothing-yet-row, .settings-index-list')
          );
          let maxBottom = 0;
          for (const child of children) {
            const st = getComputedStyle(child);
            if (st.display === 'none' || st.visibility === 'hidden') continue;
            const r = child.getBoundingClientRect();
            if (r.height > 0 && r.bottom > maxBottom) maxBottom = r.bottom;
          }
          if (maxBottom > navRect.top + 1) {
            routeIssues.push(
              `BOTTOM_BAR_OVERLAP: last content bottom=${Math.round(maxBottom)}px > nav top=${Math.round(navRect.top)}px`
            );
          }
        }
      }

      return routeIssues;
    }, DOCUMENTED_TAP_EXCEPTION_SELECTORS);

    for (const issue of audit) {
      violations.push(`[360x740 ${route}] ${issue}`);
    }
  }

  // 4. Multi-device & landscape overflow audit on core routes
  for (const vp of DEVICE_VIEWPORTS.slice(1)) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    for (const route of CORE_ROUTES) {
      await page.goto(route, { waitUntil: 'networkidle' });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      if (overflow > 1) {
        violations.push(`[${vp.name} ${route}] OVERFLOW +${overflow}px`);
      }
    }
  }

  expect(violations, `Mobile rule violations:\n${violations.join('\n')}`).toEqual([]);
});
