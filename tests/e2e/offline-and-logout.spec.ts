import { expect, test, type Page } from '@playwright/test';

async function ensureLoggedIn(page: Page) {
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

async function getIdbQueue(page: Page): Promise<Array<{ clientId: string; description: string }>> {
  return page.evaluate(async () => {
    return await new Promise<Array<{ clientId: string; description: string }>>((resolve) => {
      const req = indexedDB.open('peel-offline-v1', 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('tx_queue')) {
          req.result.createObjectStore('tx_queue', { keyPath: 'clientId' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('tx_queue', 'readonly');
        const getReq = tx.objectStore('tx_queue').getAll();
        getReq.onsuccess = () => {
          db.close();
          resolve((getReq.result as Array<{ clientId: string; description: string }>) ?? []);
        };
        getReq.onerror = () => {
          db.close();
          resolve([]);
        };
      };
      req.onerror = () => resolve([]);
    });
  });
}

async function waitForServiceWorkerReady(page: Page) {
  await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return;
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
          once: true
        });
        setTimeout(resolve, 2500);
      });
    }
  });
}

test.describe.serial('Offline queue, session expiry retry, and logout cache clearing', () => {
  test('queues offline expense, survives transient 500 retry without duplicates, and handles expired session', async ({
    page,
    context
  }) => {
    await ensureLoggedIn(page);
    await waitForServiceWorkerReady(page);

    // 1. Go offline and add an expense
    await context.setOffline(true);
    await page.getByRole('button', { name: /Add expense/i }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/Quick entry/i).fill('18.75 offline coffee');
    await modal.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText(/Saved offline/i)).toBeVisible();

    const queued1 = await getIdbQueue(page);
    expect(queued1).toHaveLength(1);
    expect(queued1[0]?.description).toBe('Offline coffee');
    const savedClientId = queued1[0]!.clientId;

    // 2. Reconnect while first POST returns transient 500 -> entry must NOT be lost!
    let failOnce = true;
    await page.route('**/api/transactions', async (route) => {
      if (route.request().method() === 'POST' && failOnce) {
        failOnce = false;
        await route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' });
        return;
      }
      await route.continue();
    });

    await context.setOffline(false);
    await expect(page.getByText(/waiting to sync/i).first()).toBeVisible();

    // Still queued after 500!
    expect(await getIdbQueue(page)).toHaveLength(1);

    // 3. Trigger retry -> succeeds cleanly and empties queue
    await page.unroute('**/api/transactions');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText(/Synced 1 offline entry/i).first()).toBeVisible();
    expect(await getIdbQueue(page)).toHaveLength(0);

    // 4. Replay the exact same clientId directly against the server -> idempotent, zero duplicate!
    const accountsRes = await page.request.get('/api/transactions?limit=5');
    const txData = (await accountsRes.json()) as {
      items: Array<{ description: string; accountId: string; date: string }>;
    };
    const syncedRow = txData.items.find((i) => i.description === 'Offline coffee');
    expect(syncedRow).toBeTruthy();

    const replayRes = await page.request.post('/api/transactions', {
      data: {
        clientId: savedClientId,
        type: 'expense',
        amountCents: 1875,
        date: syncedRow!.date,
        description: 'Offline coffee',
        accountId: syncedRow!.accountId
      }
    });
    expect(replayRes.status()).toBe(200);
    const replayBody = (await replayRes.json()) as { deduplicated?: boolean };
    expect(replayBody.deduplicated).toBe(true);

    await page.goto('/money');
    await expect(page.getByRole('row', { name: /Offline coffee/i })).toHaveCount(1);

    // 5. Expired session flow: go offline -> add expense -> clear cookies (expired session) -> come online
    await page.goto('/');
    await context.setOffline(true);
    await page.getByRole('button', { name: /Add expense/i }).click();
    const modal2 = page.getByRole('dialog');
    await modal2.getByLabel(/Quick entry/i).fill('22.50 expired session lunch');
    await modal2.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText(/Saved offline/i)).toBeVisible();
    expect(await getIdbQueue(page)).toHaveLength(1);

    // Simulate expired session before reconnecting
    await context.clearCookies();
    await context.setOffline(false);

    // Should redirect to /login, keep the unsynced entry intact, and inform the user!
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText(/1 unsynced offline entry is saved on this device/i)).toBeVisible();
    expect(await getIdbQueue(page)).toHaveLength(1);

    // Log back in -> entry automatically flushes on login without losing or duplicating it!
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(/Synced 1 offline entry/i).first()).toBeVisible();
    expect(await getIdbQueue(page)).toHaveLength(0);

    await page.goto('/money');
    await expect(page.getByRole('row', { name: /Expired session lunch/i })).toHaveCount(1);
  });

  test('logout warns about unsynced expenses without deleting them, and clears cached financial pages from offline view', async ({
    page,
    context
  }) => {
    await ensureLoggedIn(page);
    await waitForServiceWorkerReady(page);

    // Visit financial pages with full navigation so Service Worker populates peel-pages-* cache
    await page.goto('/');
    await expect(page.getByText(/Safe to spend/i)).toBeVisible();
    await page.goto('/money');
    await expect(page.getByRole('heading', { name: /Money in, money out/i })).toBeVisible();

    // Confirm SW cached financial pages while logged in
    const cachedBeforeLogout = await page.evaluate(async () => {
      const keys = await caches.keys();
      const pageKey = keys.find((k) => k.startsWith('peel-pages-'));
      if (!pageKey) return 0;
      const cache = await caches.open(pageKey);
      const reqs = await cache.keys();
      return reqs.length;
    });
    expect(cachedBeforeLogout).toBeGreaterThan(0);

    // Simulate a pending unsynced expense (e.g. server 503 when trying to save) right before logout
    await page.goto('/settings/security');
    await page.route('**/api/transactions', async (route) => {
      if (route.request().method() === 'POST') {
        await route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' });
        return;
      }
      await route.continue();
    });

    await page.goto('/money');
    await page.getByRole('button', { name: /Add expense/i }).click();
    const modal = page.getByRole('dialog');
    await modal.getByLabel(/Quick entry/i).fill('9.90 unsynced before logout');
    await modal.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText(/saved locally/i)).toBeVisible();
    expect(await getIdbQueue(page)).toHaveLength(1);

    // Go to Settings and click Log out -> must warn instead of silently deleting!
    await page.goto('/settings/security');
    await page.getByRole('button', { name: /^Log out$/i }).click();
    const warnDialog = page.getByRole('dialog');
    await expect(warnDialog.getByText(/Unsynced offline entries/i)).toBeVisible();
    await warnDialog.getByRole('button', { name: /Log out & keep unsynced entries/i }).click();

    await expect(page).toHaveURL(/\/login$/);
    await page.unroute('**/api/transactions');

    // 1. Verify peel-pages-* caches were completely cleared!
    const pageCacheKeysAfter = await page.evaluate(async () => {
      const keys = await caches.keys();
      return keys.filter((k) => k.startsWith('peel-pages-'));
    });
    expect(pageCacheKeysAfter).toHaveLength(0);

    // 2. Verify unsynced expense was NOT silently deleted!
    const queueAfterLogout = await getIdbQueue(page);
    expect(queueAfterLogout).toHaveLength(1);
    expect(queueAfterLogout[0]?.description).toBe('Unsynced before logout');

    // 3. Go offline and attempt to open / and /money -> must NOT show cached financial data!
    await context.setOffline(true);
    const homeRes = await page.goto('/', { waitUntil: 'domcontentloaded' }).catch(() => null);
    if (homeRes) {
      expect(homeRes.status()).toBe(503);
      const bodyText = await page.locator('body').innerText();
      expect(bodyText).not.toContain('Safe to spend');
      expect(bodyText).not.toContain('Offline coffee');
    }

    const moneyRes = await page.goto('/money', { waitUntil: 'domcontentloaded' }).catch(() => null);
    if (moneyRes) {
      expect(moneyRes.status()).toBe(503);
      const bodyText = await page.locator('body').innerText();
      expect(bodyText).not.toContain('Money in, money out');
      expect(bodyText).not.toContain('Offline coffee');
    }

    // 4. Come back online, log in, and confirm the preserved unsynced entry syncs cleanly!
    await context.setOffline(false);
    await page.goto('/login');
    await expect(page.getByText(/1 unsynced offline entry is saved on this device/i)).toBeVisible();
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByText(/Synced 1 offline entry/i).first()).toBeVisible();
    expect(await getIdbQueue(page)).toHaveLength(0);

    await page.goto('/money');
    await expect(page.getByRole('row', { name: /Unsynced before logout/i })).toHaveCount(1);
  });
});
