/**
 * IndexedDB offline queue for expenses entered without network connectivity.
 * Every queued entry carries a client-generated UUID (`clientId`) so retries
 * never create duplicates on the server.
 */

export interface QueuedTransactionPayload {
  clientId: string;
  type: 'expense' | 'income' | 'transfer';
  amountCents: number;
  date: string;
  description: string;
  categoryId: string | null;
  accountId: string;
  toAccountId: string | null;
  notes: string | null;
  repeatMonthly: boolean;
  queuedAt: number;
}

const DB_NAME = 'peel-offline-v1';
const STORE_NAME = 'tx_queue';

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

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const items = await listOfflineTransactions();
    return { synced: 0, remaining: items.length };
  }

  const items = await listOfflineTransactions();
  let synced = 0;

  for (const item of items) {
    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(item)
      });
      if (res.ok || res.status === 400) {
        await removeOfflineTransaction(item.clientId);
        if (res.ok) synced += 1;
      }
    } catch {
      // Still offline; stop and retry later
      break;
    }
  }

  const remaining = (await listOfflineTransactions()).length;
  return { synced, remaining };
}
