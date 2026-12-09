<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Trash from 'phosphor-svelte/lib/Trash';
  import {
    Button,
    Field,
    Modal,
    MoneyAmount,
    SegmentedControl,
    Select,
    showToast,
    showUndoToast
  } from '#lib/components/ui';
  import { parseMoneyToCents } from '#lib/domain/money';
  import { enqueueOfflineTransaction } from '#lib/offline/queue';
  import type { FavoriteRecord } from '#lib/server/queries/favorites';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface SimpleAccount {
    id: string;
    name: string;
  }

  interface SimpleCategory {
    id: string;
    name: string;
    kind: 'expense' | 'income';
  }

  interface Props {
    favorites: readonly FavoriteRecord[];
    accounts: readonly SimpleAccount[];
    categories: readonly SimpleCategory[];
    today: string;
    compact?: boolean;
    onlogged?: () => void;
  }

  let { favorites, accounts, categories, today, compact = false, onlogged }: Props = $props();

  let busyId = $state<string | null>(null);
  let manageOpen = $state(false);
  let editing = $state<FavoriteRecord | null>(null);

  let favName = $state('');
  let favType = $state<'expense' | 'income'>('expense');
  let favAmount = $state('');
  let favCategoryId = $state('');
  let favAccountId = $state('');
  let favError = $state<string | null>(null);
  let savingFav = $state(false);

  const typeOptions = [
    { value: 'expense', label: 'Expense' },
    { value: 'income', label: 'Income' }
  ] as const;

  const accountOptions = $derived(accounts.map((a) => ({ value: a.id, label: a.name })));
  const categoryOptions = $derived([
    { value: '', label: 'None' },
    ...categories
      .filter((c) => c.kind === favType)
      .map((c) => ({ value: c.id, label: c.name }))
  ]);

  function openNewFavorite() {
    editing = null;
    favName = '';
    favType = 'expense';
    favAmount = '';
    favCategoryId = categories.find((c) => c.kind === 'expense')?.id ?? '';
    favAccountId = accounts[0]?.id ?? '';
    favError = null;
    manageOpen = true;
  }

  function openEditFavorite(fav: FavoriteRecord) {
    editing = fav;
    favName = fav.name;
    favType = fav.type;
    favAmount = (fav.amountCents / 100).toFixed(2);
    favCategoryId = fav.categoryId ?? '';
    favAccountId = fav.accountId;
    favError = null;
    manageOpen = true;
  }

  async function runFavorite(fav: FavoriteRecord) {
    if (busyId) return;
    busyId = fav.id;

    const clientId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    const payload = {
      type: fav.type,
      amountCents: fav.amountCents,
      date: today,
      description: fav.name,
      categoryId: fav.categoryId,
      accountId: fav.accountId,
      toAccountId: null,
      notes: fav.notes,
      clientId,
      repeatMonthly: false
    };

    try {
      let res: Response | null = null;
      let shouldQueue = false;
      try {
        res = await fetch('/api/transactions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.status === 401 || res.status === 403 || res.status >= 500 || res.status === 429) {
          shouldQueue = true;
        }
      } catch {
        shouldQueue = true;
      }

      if (shouldQueue) {
        await enqueueOfflineTransaction({
          ...payload,
          queuedAt: Date.now()
        });
        onlogged?.();
        showToast(`Saved ${fav.name} offline — will sync automatically`);
        return;
      }

      const data = (await res!.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res!.ok || !data?.id) {
        showToast(data?.error ?? `Could not log ${fav.name}`);
        return;
      }

      const savedId = data.id;
      await invalidateAll();
      onlogged?.();

      showUndoToast(`Saved ${fav.name}`, async () => {
        await fetch(`/api/transactions/${savedId}`, { method: 'DELETE' });
        await invalidateAll();
        showToast('Entry undone');
      });
    } finally {
      busyId = null;
    }
  }

  async function saveFavorite(event: SubmitEvent) {
    event.preventDefault();
    favError = null;
    const cents = parseMoneyToCents(favAmount);
    if (cents === null || cents <= 0) {
      favError = 'Enter a valid amount greater than zero.';
      return;
    }
    if (!favName.trim()) {
      favError = 'Enter a name.';
      return;
    }
    if (!favAccountId) {
      favError = 'Select an account.';
      return;
    }

    savingFav = true;
    try {
      const url = editing ? `/api/favorites/${editing.id}` : '/api/favorites';
      const method = editing ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: favName.trim(),
          type: favType,
          amountCents: cents,
          categoryId: favCategoryId || null,
          accountId: favAccountId
        })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) {
        favError = body?.error ?? 'Could not save favorite.';
        return;
      }
      manageOpen = false;
      await invalidateAll();
      showToast(editing ? 'Favorite updated' : 'Favorite saved');
    } finally {
      savingFav = false;
    }
  }

  async function removeFavorite(id: string) {
    const res = await fetch(`/api/favorites/${id}`, { method: 'DELETE' });
    if (res.ok) {
      manageOpen = false;
      await invalidateAll();
      showToast('Favorite removed');
    }
  }
</script>

<div class="fav-bar" class:fav-bar--compact={compact} aria-label="Favorites">
  {#each favorites as fav (fav.id)}
    <div class="fav-pill-group">
      <button
        type="button"
        class="fav-pill"
        disabled={busyId === fav.id}
        onclick={() => void runFavorite(fav)}
      >
        <span class="fav-pill__name">{fav.name}</span>
        <span class="fav-pill__amt tabular-nums">
          <MoneyAmount
            cents={fav.amountCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
        </span>
      </button>
      {#if !compact}
        <button
          type="button"
          class="fav-edit-btn"
          aria-label="Edit favorite {fav.name}"
          onclick={() => openEditFavorite(fav)}
        >
          <PencilSimple size={14} weight="bold" aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/each}

  <button type="button" class="fav-new" onclick={openNewFavorite}>
    <Plus size={15} weight="bold" aria-hidden="true" />
    <span>New favorite</span>
  </button>
</div>

<Modal
  bind:open={manageOpen}
  title={editing ? `Edit ${editing.name}` : 'New favorite'}
  description="One-tap saved entry. Tap any favorite to log it immediately with Undo."
  maxWidth="440px"
>
  <form class="fav-form" onsubmit={(e) => void saveFavorite(e)}>
    <SegmentedControl
      ariaLabel="Favorite type"
      options={typeOptions}
      bind:value={favType}
      fullWidth
      onchange={(next) => {
        const matching = categories.filter((c) => c.kind === next);
        if (!matching.some((c) => c.id === favCategoryId)) {
          favCategoryId = matching[0]?.id ?? '';
        }
      }}
    />

    <div class="two-col">
      <Field id="fav-name" name="name" label="Name" bind:value={favName} placeholder="Coffee" required />
      <Field
        id="fav-amount"
        name="amount"
        label="Amount"
        bind:value={favAmount}
        placeholder="2.50"
        inputmode="decimal"
        required
      />
    </div>

    <div class="two-col">
      <Select id="fav-cat" label="Category" options={categoryOptions} bind:value={favCategoryId} />
      <Select id="fav-acct" label="Account" options={accountOptions} bind:value={favAccountId} />
    </div>

    {#if favError}
      <p class="fav-error" role="alert">{favError}</p>
    {/if}

    <div class="fav-actions">
      <Button type="submit" variant="primary" disabled={savingFav}>
        {savingFav ? 'Saving…' : editing ? 'Save changes' : 'Save favorite'}
      </Button>
      {#if editing}
        <Button type="button" variant="danger" onclick={() => void removeFavorite(editing!.id)}>
          <Trash size={16} weight="bold" aria-hidden="true" />
          <span>Delete</span>
        </Button>
      {/if}
    </div>
  </form>
</Modal>

<style>
  .fav-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .fav-pill-group {
    display: inline-flex;
    align-items: center;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
  }

  .fav-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: var(--tap-min);
    padding: 0 16px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .fav-pill:hover:not(:disabled) {
    background-color: var(--raised-hover);
  }

  .fav-pill__amt {
    color: var(--muted);
    font-weight: 500;
  }

  .fav-edit-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: var(--tap-min);
    margin-inline-end: 2px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .fav-edit-btn:hover {
    color: var(--text);
    background-color: var(--raised-hover);
  }

  .fav-new {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: var(--tap-min);
    padding: 0 16px;
    border: 1.5px solid var(--border-strong);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text);
    font-size: 0.875rem;
    font-weight: 600;
    cursor: pointer;
  }

  .fav-new:hover {
    background-color: var(--raised);
  }

  .fav-bar--compact .fav-pill,
  .fav-bar--compact .fav-new {
    min-height: 40px;
    padding: 0 14px;
    font-size: 0.875rem;
    white-space: nowrap;
  }

  @media (max-width: 767px) {
    .fav-bar,
    .fav-bar--compact {
      flex-wrap: nowrap;
      overflow-x: auto;
      scroll-snap-type: x proximity;
      padding-bottom: 4px;
      scrollbar-width: none;
    }

    .fav-bar::-webkit-scrollbar,
    .fav-bar--compact::-webkit-scrollbar {
      display: none;
    }

    .fav-bar > *,
    .fav-bar--compact > * {
      flex-shrink: 0;
      scroll-snap-align: start;
    }
  }

  .fav-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .fav-error {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--coral-text);
  }

  .fav-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  @media (max-width: 520px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
