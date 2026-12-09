<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { Dialog } from 'bits-ui';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import { tick } from 'svelte';
  import { showToast, showUndoToast } from '#lib/components/ui';
  import {
    buildCommandSuggestions,
    type CommandAccount,
    type CommandCategory,
    type CommandFavorite,
    type CommandItem,
    type CommandUnpaidBill
  } from '#lib/domain/command-bar';
  import { parseQuickEntry } from '#lib/domain/quick-entry';
  import { enqueueOfflineTransaction } from '#lib/offline/queue';
  import type { FavoriteRecord } from '#lib/server/queries/favorites';
  import { affordabilityModal } from '#lib/stores/affordability.svelte';
  import { balanceCheckModal } from '#lib/stores/balance-check.svelte';
  import { commandBar } from '#lib/stores/command-bar.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';

  interface Props {
    accounts: readonly CommandAccount[];
    categories: readonly CommandCategory[];
    favorites: readonly FavoriteRecord[];
    today: string;
  }

  let { accounts, categories, favorites, today }: Props = $props();

  let query = $state('');
  let selectedIndex = $state(0);
  let busy = $state(false);
  let inputEl = $state<HTMLInputElement | null>(null);
  let unpaidBills = $state<CommandUnpaidBill[]>([]);
  let liveFavorites = $state<CommandFavorite[] | null>(null);
  let effectiveToday = $state('');
  let autoCategoryId = $state<string | null>(null);
  let autoCatTimer: ReturnType<typeof setTimeout> | null = null;
  let autoCatSeq = 0;

  const activeFavorites = $derived<readonly CommandFavorite[]>(
    liveFavorites ??
      favorites.map((f) => ({
        id: f.id,
        name: f.name,
        type: f.type,
        amountCents: f.amountCents,
        categoryId: f.categoryId,
        categoryName: f.categoryName,
        accountId: f.accountId,
        accountName: f.accountName,
        notes: f.notes
      }))
  );

  const defaultAccount = $derived(accounts[0] ?? null);
  const currentToday = $derived(effectiveToday || today);

  const result = $derived(
    buildCommandSuggestions({
      rawQuery: query,
      today: currentToday,
      currencyCode: preferences.currencyCode,
      locale: preferences.locale,
      blurAmounts: preferences.blurAmounts,
      defaultAccount,
      categories,
      autoCategoryId,
      unpaidBills,
      favorites: activeFavorites
    })
  );

  $effect(() => {
    if (commandBar.open) {
      query = '';
      autoCategoryId = null;
      busy = false;
      effectiveToday = today;
      void tick().then(() => {
        inputEl?.focus();
      });
      void fetch('/api/command-context')
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              today?: string;
              unpaidBills?: CommandUnpaidBill[];
              favorites?: CommandFavorite[];
            } | null
          ) => {
            if (!data) return;
            if (data.today) effectiveToday = data.today;
            if (data.unpaidBills) unpaidBills = data.unpaidBills;
            if (data.favorites) liveFavorites = data.favorites;
          }
        )
        .catch(() => {
          // Offline: fall back to layout props
          liveFavorites = null;
        });
    }
  });

  // Reset highlighted row whenever the suggestions list updates
  $effect(() => {
    const _items = result.items;
    selectedIndex = result.defaultSelectedIndex;
  });

  // Live auto-category lookup for quick-entry commands (e.g. "12 lunch")
  $effect(() => {
    const raw = query.trim();
    if (autoCatTimer) {
      clearTimeout(autoCatTimer);
      autoCatTimer = null;
    }
    const parsed = parseQuickEntry(raw);
    if (!parsed.amountCents || parsed.amountCents <= 0 || !parsed.description.trim()) {
      autoCategoryId = null;
      return;
    }
    const txType: 'expense' | 'income' = parsed.inferredType ?? 'expense';
    const desc = parsed.description.trim();
    const seq = ++autoCatSeq;
    autoCatTimer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ mode: 'autocat', name: desc, type: txType });
        const res = await fetch(`/api/transactions?${params.toString()}`);
        if (!res.ok || seq !== autoCatSeq) return;
        const data = (await res.json()) as { match: { categoryId: string | null } | null };
        autoCategoryId = data.match?.categoryId ?? null;
      } catch {
        // Offline: keep default category
      }
    }, 100);
  });

  async function saveTransactionWithOfflineFallback(payload: {
    type: 'expense' | 'income';
    amountCents: number;
    date: string;
    description: string;
    categoryId: string | null;
    accountId: string;
    notes: string | null;
  }, label: string) {
    const clientId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    let res: Response | null = null;
    let shouldQueue = false;
    try {
      res = await fetch('/api/transactions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          toAccountId: null,
          clientId,
          repeatMonthly: false
        })
      });
      if (res.status === 401 || res.status === 403 || res.status >= 500 || res.status === 429) {
        shouldQueue = true;
      }
    } catch {
      shouldQueue = true;
    }

    if (shouldQueue) {
      await enqueueOfflineTransaction({
        clientId,
        type: payload.type,
        amountCents: payload.amountCents,
        date: payload.date,
        description: payload.description,
        categoryId: payload.categoryId,
        accountId: payload.accountId,
        toAccountId: null,
        notes: payload.notes,
        repeatMonthly: false,
        queuedAt: Date.now()
      });
      commandBar.close();
      showToast('Saved offline — will sync automatically');
      return;
    }

    const body = (await res!.json().catch(() => null)) as { id?: string; error?: string } | null;
    if (!res!.ok || !body?.id) {
      showToast(body?.error ?? 'Could not save entry');
      return;
    }

    const savedId = body.id;
    commandBar.close();
    await invalidateAll();
    showUndoToast(label, async () => {
      await fetch(`/api/transactions/${savedId}`, { method: 'DELETE' });
      await invalidateAll();
      showToast('Entry undone');
    });
  }

  async function executeItem(item: CommandItem) {
    if (busy) return;
    busy = true;
    try {
      switch (item.kind) {
        case 'add_tx': {
          await saveTransactionWithOfflineFallback(
            {
              type: item.payload.type,
              amountCents: item.payload.amountCents,
              date: item.payload.date,
              description: item.payload.description,
              categoryId: item.payload.categoryId,
              accountId: item.payload.accountId,
              notes: null
            },
            item.payload.type === 'income'
              ? `Saved ${item.payload.description}`
              : `Saved ${item.payload.description}`
          );
          break;
        }
        case 'run_favorite': {
          await saveTransactionWithOfflineFallback(
            {
              type: item.payload.type,
              amountCents: item.payload.amountCents,
              date: currentToday,
              description: item.payload.name,
              categoryId: item.payload.categoryId,
              accountId: item.payload.accountId,
              notes: item.payload.notes
            },
            `Saved ${item.payload.name}`
          );
          break;
        }
        case 'pay_bill': {
          const res = await fetch(`/api/recurring/${item.payload.ruleId}/mark-paid`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              originalDueDate: item.payload.originalDueDate,
              paidDate: currentToday
            })
          });
          const body = (await res.json().catch(() => null)) as {
            ok?: boolean;
            transactionId?: string;
            error?: string;
          } | null;
          if (!res.ok || !body?.ok || !body.transactionId) {
            showToast(body?.error ?? `Could not mark ${item.payload.ruleName} paid`);
            return;
          }
          const txId = body.transactionId;
          commandBar.close();
          await invalidateAll();
          showUndoToast(`Paid ${item.payload.ruleName}`, async () => {
            await fetch(`/api/transactions/${txId}`, { method: 'DELETE' });
            await invalidateAll();
            showToast(`${item.payload.ruleName} marked unpaid again`);
          });
          break;
        }
        case 'search': {
          commandBar.close();
          await goto(`/money?q=${encodeURIComponent(item.query)}`);
          break;
        }
        case 'navigate': {
          commandBar.close();
          await goto(item.href);
          break;
        }
        case 'afford': {
          commandBar.close();
          affordabilityModal.openModal(item.priceCents);
          break;
        }
        case 'action': {
          commandBar.close();
          if (item.action === 'balance_check') {
            balanceCheckModal.openModal();
          } else if (item.action === 'add_modal') {
            quickAddModal.openNew();
          } else if (item.action === 'toggle_blur') {
            preferences.toggleBlur();
          } else if (item.action === 'toggle_theme') {
            preferences.toggleLightDark();
          }
          break;
        }
      }
    } finally {
      busy = false;
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    const count = result.items.length;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (count === 0) return;
      selectedIndex = selectedIndex < 0 ? 0 : (selectedIndex + 1) % count;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (count === 0) return;
      selectedIndex = selectedIndex <= 0 ? count - 1 : selectedIndex - 1;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < count) {
        const chosen = result.items[selectedIndex];
        if (chosen) void executeItem(chosen);
      }
    }
  }
</script>

<Dialog.Root bind:open={commandBar.open}>
  <Dialog.Portal>
    <Dialog.Overlay class="peel-cmd-overlay" />
    <Dialog.Content class="peel-cmd-content" aria-label="Command bar">
      <Dialog.Title class="visually-hidden">Command bar</Dialog.Title>
      <Dialog.Description class="visually-hidden">
        Type an expense like 12 lunch, pay a bill, run a favorite, search Money, or jump to any page.
      </Dialog.Description>

      <label for="peel-cmd-input" class="cmd-label">Type anything</label>
      <div class="cmd-input-row">
        <MagnifyingGlass size={20} weight="bold" class="cmd-input-icon" aria-hidden="true" />
        <input
          id="peel-cmd-input"
          bind:this={inputEl}
          type="text"
          class="cmd-input"
          bind:value={query}
          placeholder="add, pay, find…"
          role="combobox"
          aria-expanded="true"
          aria-controls="peel-cmd-list"
          aria-activedescendant={selectedIndex >= 0 && result.items[selectedIndex]
            ? `cmd-opt-${selectedIndex}`
            : undefined}
          autocomplete="off"
          autocorrect="off"
          spellcheck={false}
          onkeydown={handleKeyDown}
        />
        <Dialog.Close class="cmd-esc">Esc</Dialog.Close>
      </div>

      <div id="peel-cmd-list" class="cmd-list" role="listbox" aria-label="Command suggestions">
        {#if result.items.length === 0}
          <p class="cmd-empty">No matching commands.</p>
        {:else}
          {#each result.items as item, idx (item.id)}
            <button
              id="cmd-opt-{idx}"
              type="button"
              role="option"
              aria-selected={selectedIndex === idx}
              class="cmd-row"
              class:cmd-row--active={selectedIndex === idx}
              disabled={busy}
              onmouseenter={() => (selectedIndex = idx)}
              onclick={() => void executeItem(item)}
            >
              <div class="cmd-row__main">
                <span class="cmd-row__title">{item.title}</span>
                <span class="cmd-row__sub">{item.subtitle}</span>
              </div>
              <span class="cmd-row__badge">{item.badge}</span>
            </button>
          {/each}
        {/if}
      </div>

      <div class="cmd-footer">
        <span>↑↓ to choose · Enter to confirm</span>
        <span class="cmd-footer__extra">Money actions show a preview and Undo</span>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  @keyframes peel-cmd-fade {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes peel-cmd-in {
    from {
      opacity: 0;
      transform: translate(-50%, -8px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0) scale(1);
    }
  }

  :global(.peel-cmd-overlay) {
    position: fixed;
    inset: 0;
    z-index: 120;
    background-color: var(--scrim);
    animation: peel-cmd-fade var(--dur-fast) var(--ease-out) both;
  }

  :global(.peel-cmd-content) {
    position: fixed;
    top: min(14dvh, 110px);
    left: 50%;
    z-index: 121;
    width: calc(100vw - 24px);
    max-width: 580px;
    max-height: calc(100dvh - 48px);
    display: flex;
    flex-direction: column;
    transform: translateX(-50%);
    background-color: var(--card);
    color: var(--text);
    border: 1.5px solid var(--border);
    border-radius: var(--radius-card);
    padding: 18px;
    gap: 12px;
    animation: peel-cmd-in var(--dur-fast) var(--ease-out) both;
  }

  .cmd-label {
    font-size: 0.8125rem;
    color: var(--muted);
    margin-bottom: -6px;
  }

  @media (max-width: 560px) {
    .cmd-footer__extra {
      display: none;
    }
  }

  .cmd-input-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 12px 0 14px;
    min-height: 52px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
  }

  .cmd-input-row:focus-within {
    border-color: var(--sky);
  }

  .cmd-input-row :global(.cmd-input-icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .cmd-input {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 46px;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 1rem;
    font-weight: 500;
  }

  .cmd-input:focus {
    outline: none;
  }

  .cmd-input::placeholder {
    color: var(--muted);
  }

  :global(.cmd-esc) {
    flex-shrink: 0;
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-pill);
    background-color: var(--card);
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }

  :global(.cmd-esc:hover) {
    color: var(--text);
  }

  .cmd-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    overflow-y: auto;
    max-height: min(54dvh, 420px);
  }

  .cmd-empty {
    padding: 18px 12px;
    text-align: center;
    font-size: 0.875rem;
    color: var(--muted);
  }

  .cmd-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 52px;
    padding: 10px 14px;
    border: 0;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    color: var(--text);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .cmd-row:hover {
    background-color: var(--raised-hover);
  }

  .cmd-row--active,
  .cmd-row--active:hover {
    background-color: var(--lime);
    color: var(--ink);
  }

  .cmd-row__main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .cmd-row__title {
    font-size: 0.9375rem;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cmd-row__sub {
    font-size: 0.8125rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .cmd-row--active .cmd-row__sub {
    color: var(--ink);
    opacity: 0.82;
  }

  .cmd-row__badge {
    flex-shrink: 0;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .cmd-row--active .cmd-row__badge {
    background-color: var(--ink);
    color: var(--lime);
  }

  .cmd-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-top: 4px;
    font-size: 0.75rem;
    color: var(--muted);
  }
</style>
