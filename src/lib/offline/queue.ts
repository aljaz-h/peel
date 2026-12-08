/**
 * IndexedDB offline queue for expenses entered without network connectivity,
 * plus safe cache-clearing helpers for logout.
 *
 * Every queued entry carries a client-generated UUID (`clientId`) so retries
 * never create duplicates on the server.
 */

export interface QueuedTransactionPayload {
  clientId: string;
  type: 'expense' | 'income' | 'transfer' | 'adjustment';
  amountCents?: number;
  signedAmountCents?: number;
  date: string;
  description: string;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  notes: string | null;
  repeatMonthly: boolean;
  queuedAt: number;
}

export interface FlushQueueResult {
  synced: number;
  remaining: number;
  authExpired: boolean;
  retryableError: boolean;
  droppedInvalid: number;
}

const DB_NAME = 'peel-offline-v1';
const STORE_NAME = 'tx_queue';
const PAGE_CACHE_PREFIX = 'peel-pages-';

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflineTransaction(item: QueuedTransactionPayload): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineTransactions(): Promise<QueuedTransactionPayload[]> {
  try {
    const db = await openQueueDb();
    const items = await new Promise<QueuedTransactionPayload[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as QueuedTransactionPayload[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.queuedAt - b.queuedAt);
  } catch {
    return [];
  }
}

export async function countOfflineTransactions(): Promise<number> {
  const items = await listOfflineTransactions();
  return items.length;
}

export async function removeOfflineTransaction(clientId: string): Promise<void> {
  const db = await openQueueDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clientId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

let activeFlush: Promise<FlushQueueResult> | null = null;

async function runFlushOnce(): Promise<FlushQueueResult> {
  const items = await listOfflineTransactions();
  if (items.length === 0) {
    return { synced: 0, remaining: 0, authExpired: false, retryableError: false, droppedInvalid: 0 };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      synced: 0,
      remaining: items.length,
      authExpired: false,
      retryableError: false,
      droppedInvalid: 0
    };
  }

  let synced = 0;
  let droppedInvalid = 0;
  let authExpired = false;
  let retryableError = false;

  for (const item of items) {
    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(item)
      });

      // Expired or missing session -> NEVER delete queued items; stop and prompt re-login
      if (res.status === 401 || res.status === 403 || (res.redirected && res.url.includes('/login'))) {
        authExpired = true;
        break;
      }

      // Transient server/network error -> keep queued and retry later
      if (res.status >= 500 || res.status === 429) {
        retryableError = true;
        break;
      }

      if (res.ok) {
        await removeOfflineTransaction(item.clientId);
        synced += 1;
        continue;
      }

      // 400 validation error -> cannot succeed on retry
      if (res.status === 400) {
        await removeOfflineTransaction(item.clientId);
        droppedInvalid += 1;
        continue;
      }

      retryableError = true;
      break;
    } catch {
      // Offline or dropped connection mid-flight -> keep queued; clientId guarantees idempotent retry
      retryableError = true;
      break;
    }
  }

  const remaining = (await listOfflineTransactions()).length;
  return { synced, remaining, authExpired, retryableError, droppedInvalid };
}

export function flushOfflineQueue(): Promise<FlushQueueResult> {
  if (!activeFlush) {
    activeFlush = runFlushOnce().finally(() => {
      activeFlush = null;
    });
  }
  return activeFlush;
}

/**
 * Deletes all cached financial HTML pages from CacheStorage (and asks the active
 * Service Worker to clear them too). Never touches IndexedDB so unsynced offline
 * expenses are preserved safely until the user logs back in.
 */
export async function clearFinancialPageCaches(): Promise<void> {
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(PAGE_CACHE_PREFIX))
          .map((key) => caches.delete(key))
      );
    }
  } catch {
    // Ignore CacheStorage errors in restricted contexts
  }

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const controller = navigator.serviceWorker.controller;
      if (controller) {
        await new Promise<void>((resolve) => {
          const channel = new MessageChannel();
          const timer = setTimeout(resolve, 600);
          channel.port1.onmessage = () => {
            clearTimeout(timer);
            resolve();
          };
          controller.postMessage({ type: 'CLEAR_USER_CACHES' }, [channel.port2]);
        });
      }
    }
  } catch {
    // Ignore SW messaging failures
  }
}
