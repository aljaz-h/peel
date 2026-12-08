<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import WarningCircle from 'phosphor-svelte/lib/WarningCircle';
  import { Button, Field, Modal, MoneyAmount, Select, showToast, showUndoToast } from '#lib/components/ui';
  import { computeBalanceCheck } from '#lib/domain/balance-check';
  import { parseMoneyToCents } from '#lib/domain/money';
  import {
    flushOfflineQueue,
    listOfflineTransactions,
    type QueuedTransactionPayload
  } from '#lib/offline/queue';
  import type { AccountWithBalance } from '#lib/server/queries/accounts';
  import { balanceCheckModal } from '#lib/stores/balance-check.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';

  interface Props {
    accounts: readonly AccountWithBalance[];
    today: string;
  }

  let { accounts, today }: Props = $props();

  let selectedAccountId = $state('');
  let realBalanceInput = $state('');
  let saving = $state(false);
  let syncing = $state(false);
  let errorMsg = $state<string | null>(null);
  let isOffline = $state(false);
  let queuedItems = $state<QueuedTransactionPayload[]>([]);

  const accountOptions = $derived(accounts.map((a) => ({ value: a.id, label: a.name })));
  const selectedAccount = $derived(accounts.find((a) => a.id === selectedAccountId) ?? accounts[0] ?? null);

  const pendingForAccount = $derived(
    selectedAccount
      ? queuedItems.filter(
          (item) => item.accountId === selectedAccount.id || item.toAccountId === selectedAccount.id
        )
      : []
  );

  const adjustmentBlockedReason = $derived.by(() => {
    if (pendingForAccount.length > 0 && selectedAccount) {
      const n = pendingForAccount.length;
      return `You have ${n} unsynced offline ${n === 1 ? 'entry' : 'entries'} for ${selectedAccount.name}. Sync before recording an adjustment so that money isn't counted twice.`;
    }
    if (queuedItems.length > 0) {
      const n = queuedItems.length;
      return `You have ${n} unsynced offline ${n === 1 ? 'entry' : 'entries'}. Sync before recording an adjustment so balances stay accurate.`;
    }
    if (isOffline) {
      return "You're offline. Reconnect and sync before recording an adjustment so Peel has your latest balance.";
    }
    return null;
  });

  async function refreshSyncState() {
    isOffline = typeof navigator !== 'undefined' ? !navigator.onLine : false;
    queuedItems = await listOfflineTransactions();
  }

  async function syncPendingNow() {
    if (syncing) return;
    syncing = true;
    try {
      const res = await flushOfflineQueue();
      if (res.synced > 0) {
        await invalidateAll();
        showToast(`Synced ${res.synced} offline ${res.synced === 1 ? 'entry' : 'entries'}`);
      } else if (res.authExpired) {
        errorMsg = 'Session expired. Log in again to sync your offline entries.';
      } else if (res.retryableError) {
        errorMsg = 'Could not sync right now. Try again once the server is reachable.';
      }
      await refreshSyncState();
    } finally {
      syncing = false;
    }
  }

  let wasOpen = false;
  $effect(() => {
    const isOpen = balanceCheckModal.open;
    if (isOpen && !wasOpen) {
      errorMsg = null;
      const targetId =
        balanceCheckModal.initialAccountId &&
        accounts.some((a) => a.id === balanceCheckModal.initialAccountId)
          ? balanceCheckModal.initialAccountId
          : (accounts[0]?.id ?? '');
      selectedAccountId = targetId;
      realBalanceInput = '';
      void refreshSyncState();
    }
    wasOpen = isOpen;
  });

  const parsedRealCents = $derived.by(() => {
    const trimmed = realBalanceInput.trim();
    if (!trimmed) return null;
    const isNeg = trimmed.startsWith('-') || trimmed.startsWith('−');
    const clean = isNeg ? trimmed.slice(1).trim() : trimmed;
    const abs = parseMoneyToCents(clean);
    if (abs === null) return null;
    return isNeg ? -abs : abs;
  });

  const checkResult = $derived.by(() => {
    if (!selectedAccount || parsedRealCents === null) return null;
    return computeBalanceCheck(selectedAccount.balanceCents, parsedRealCents);
  });

  function openMissingEntry() {
    if (!selectedAccount || !checkResult || !checkResult.suggestedEntryType) return;
    balanceCheckModal.close();
    quickAddModal.openPrefilled({
      type: checkResult.suggestedEntryType,
      amountCents: checkResult.suggestedAmountCents,
      accountId: selectedAccount.id
    });
  }

  async function recordAdjustment() {
    if (!selectedAccount || !checkResult || checkResult.diffCents === 0) return;
    errorMsg = null;
    await refreshSyncState();
    if (adjustmentBlockedReason) {
      return;
    }

    saving = true;

    const clientId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    const payload = {
      type: 'adjustment' as const,
      signedAmountCents: checkResult.diffCents,
      date: today,
      description: 'Balance adjustment',
      categoryId: null,
      accountId: selectedAccount.id,
      toAccountId: null,
      notes: null,
      clientId
    };

    try {
      let res: Response;
      try {
        res = await fetch('/api/transactions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch {
        isOffline = true;
        errorMsg = 'Could not reach Peel. Reconnect and sync before recording an adjustment.';
        return;
      }

      if (res.status === 401 || res.status === 403 || (res.redirected && res.url.includes('/login'))) {
        errorMsg = 'Session expired. Log in again before recording an adjustment.';
        return;
      }

      const data = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res.ok || !data?.id) {
        errorMsg = data?.error ?? 'Could not record adjustment.';
        return;
      }

      const savedId = data.id;
      await invalidateAll();
      balanceCheckModal.close();

      showUndoToast('Balance adjustment recorded', async () => {
        await fetch(`/api/transactions/${savedId}`, { method: 'DELETE' });
        await invalidateAll();
        showToast('Adjustment undone');
      });
    } finally {
      saving = false;
    }
  }
</script>

<svelte:window
  ononline={() => {
    if (balanceCheckModal.open) void syncPendingNow();
  }}
  onoffline={() => {
    if (balanceCheckModal.open) void refreshSyncState();
  }}
/>

<Modal bind:open={balanceCheckModal.open} title="Balance check" maxWidth="480px">
  {#if accounts.length === 0}
    <p class="muted">Add an account in Settings first.</p>
  {:else}
    <div class="bc-form">
      <Select
        id="bc-account"
        label="Account"
        options={accountOptions}
        bind:value={selectedAccountId}
      />

      <Field
        id="bc-real"
        name="realBalance"
        label="What does your bank say?"
        bind:value={realBalanceInput}
        placeholder="e.g. 1284.10"
        inputmode="decimal"
      />

      {#if selectedAccount}
        <div class="bc-row">
          <span class="bc-row__label">Peel thinks</span>
          <span class="bc-row__val tabular-nums">
            <MoneyAmount
              cents={selectedAccount.balanceCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
          </span>
        </div>
      {/if}

      {#if adjustmentBlockedReason}
        <div class="bc-notice" role="status">
          <WarningCircle size={18} weight="fill" class="bc-notice__icon" aria-hidden="true" />
          <div class="bc-notice__body">
            <p class="bc-notice__text">{adjustmentBlockedReason}</p>
            {#if !isOffline && queuedItems.length > 0}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={syncing}
                onclick={() => void syncPendingNow()}
              >
                {syncing ? 'Syncing…' : 'Sync now'}
              </Button>
            {/if}
          </div>
        </div>
      {/if}

      {#if checkResult}
        <div class="bc-row" class:bc-row--matched={checkResult.status === 'matched'}>
          <span class="bc-row__label">Difference</span>
          <span class="bc-row__val tabular-nums">
            <MoneyAmount
              cents={checkResult.diffCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign={checkResult.diffCents !== 0}
              blurred={preferences.blurAmounts}
            />
          </span>
        </div>

        {#if checkResult.status === 'matched'}
          <p class="bc-hint">Matches Peel! No adjustment needed.</p>
        {:else}
          <p class="bc-hint">
            Add what you forgot, or record the difference as an adjustment.
          </p>

          {#if errorMsg}
            <p class="bc-error" role="alert">{errorMsg}</p>
          {/if}

          <div class="bc-actions">
            <Button variant="primary" onclick={openMissingEntry}>
              {checkResult.suggestedEntryType === 'income'
                ? 'Add missing income'
                : 'Add missing expense'}
            </Button>
            <Button
              variant="secondary"
              disabled={saving || adjustmentBlockedReason !== null}
              onclick={() => void recordAdjustment()}
            >
              {saving ? 'Recording…' : 'Record adjustment'}
            </Button>
          </div>
        {/if}
      {/if}
    </div>
  {/if}
</Modal>

<style>
  .bc-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .bc-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    font-size: 0.9375rem;
  }

  .bc-row--matched {
    background-color: var(--lime);
    color: var(--ink);
  }

  .bc-row__label {
    font-weight: 600;
  }

  .bc-row__val {
    font-weight: 600;
  }

  .bc-notice {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    border: 1.5px solid var(--sky);
    color: var(--text);
  }

  .bc-notice :global(.bc-notice__icon) {
    flex-shrink: 0;
    margin-top: 2px;
    color: var(--sky-text);
  }

  .bc-notice__body {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .bc-notice__text {
    font-size: 0.875rem;
    line-height: 1.4;
  }

  .bc-hint,
  .muted {
    font-size: 0.875rem;
    color: var(--muted);
    line-height: 1.45;
  }

  .bc-error {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--coral-text);
  }

  .bc-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    padding-top: 2px;
  }
</style>
