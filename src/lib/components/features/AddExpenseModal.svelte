<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { getCurrencyOption } from '#lib/config';
  import {
    Button,
    Chip,
    Field,
    Modal,
    SegmentedControl,
    Select,
    Switch,
    showToast,
    showUndoToast
  } from '#lib/components/ui';
  import FavoritesBar from '#lib/components/features/FavoritesBar.svelte';
  import { formatShortDate } from '#lib/domain/dates';
  import { formatCents, parseMoneyToCents } from '#lib/domain/money';
  import {
    parseQuickEntry,
    rankSuggestions,
    type HistorySuggestion
  } from '#lib/domain/quick-entry';
  import type { UnpaidBillMatch } from '#lib/domain/recurrence';
  import { enqueueOfflineTransaction } from '#lib/offline/queue';
  import type { FavoriteRecord } from '#lib/server/queries/favorites';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';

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
    accounts: readonly SimpleAccount[];
    categories: readonly SimpleCategory[];
    favorites?: readonly FavoriteRecord[];
    today: string;
  }

  let { accounts, categories, favorites = [], today }: Props = $props();

  let txType = $state<'expense' | 'income' | 'transfer'>('expense');
  let quickEntry = $state('');
  let amountStr = $state('');
  let description = $state('');
  let categoryId = $state<string | null>(null);
  let date = $state('');
  let accountId = $state('');
  let toAccountId = $state('');
  let notes = $state('');
  let repeatMonthly = $state(false);
  let billMatchPrompt = $state<{ match: UnpaidBillMatch; keepOpen: boolean } | null>(null);
  let errorMsg = $state<string | null>(null);
  let saving = $state(false);
  let history = $state<HistorySuggestion[]>([]);
  let manualCategoryPicked = $state(false);
  let autoPickedCategory = $state(false);
  let autoCatTimer: ReturnType<typeof setTimeout> | null = null;
  let autoCatRequestSeq = 0;

  const currency = $derived(getCurrencyOption(preferences.currencyCode));
  const isEditing = $derived(quickAddModal.editing !== null);

  const visibleCategories = $derived(
    categories.filter((c) => c.kind === (txType === 'income' ? 'income' : 'expense'))
  );

  const accountOptions = $derived(accounts.map((a) => ({ value: a.id, label: a.name })));

  const typeOptions = $derived(
    isEditing
      ? ([
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' }
        ] as const)
      : ([
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
          { value: 'transfer', label: 'Transfer' }
        ] as const)
  );

  const suggestions = $derived.by(() => {
    if (isEditing || txType === 'transfer') return [];
    const parsed = parseQuickEntry(quickEntry);
    const query = parsed.description || (parsed.amountCents === null ? quickEntry : '');
    const filtered = history.filter((h) => h.type === txType);
    return rankSuggestions(filtered, query, 5);
  });

  function resetForm() {
    const editing = quickAddModal.editing;
    const prefill = quickAddModal.prefill;
    errorMsg = null;
    manualCategoryPicked = false;
    autoPickedCategory = false;
    if (autoCatTimer) {
      clearTimeout(autoCatTimer);
      autoCatTimer = null;
    }
    if (editing) {
      txType = editing.type;
      quickEntry = '';
      amountStr = (Math.abs(editing.signedAmountCents) / 100).toFixed(2);
      description = editing.description;
      categoryId = editing.categoryId;
      date = editing.date;
      accountId = editing.accountId;
      toAccountId = '';
      notes = editing.notes ?? '';
      return;
    }

    const nextType = prefill?.type ?? 'expense';
    txType = nextType;
    quickEntry = '';
    amountStr =
      prefill?.amountCents && prefill.amountCents > 0
        ? (prefill.amountCents / 100).toFixed(2)
        : '';
    description = prefill?.description ?? '';
    const defaultCat = categories.find((c) => c.kind === nextType);
    if (prefill?.categoryId && categories.some((c) => c.id === prefill.categoryId)) {
      categoryId = prefill.categoryId;
      manualCategoryPicked = true;
    } else {
      categoryId = defaultCat?.id ?? null;
    }
    date = today;
    accountId =
      prefill?.accountId && accounts.some((a) => a.id === prefill.accountId)
        ? prefill.accountId
        : (accounts[0]?.id ?? '');
    toAccountId = accounts[1]?.id ?? accounts[0]?.id ?? '';
    notes = '';
    repeatMonthly = false;
    billMatchPrompt = null;
  }

  function applyAutoCategoryFromName(rawName: string, currentType: 'expense' | 'income' | 'transfer') {
    if (isEditing || currentType === 'transfer' || manualCategoryPicked) return;
    const trimmed = rawName.trim();
    if (!trimmed) {
      autoPickedCategory = false;
      return;
    }

    const normalized = trimmed.toLowerCase();
    const eligibleIds = new Set(
      categories.filter((c) => c.kind === currentType).map((c) => c.id)
    );

    // 1. Instant in-memory lookup (works offline too)
    const localMatch = history.find(
      (h) =>
        h.type === currentType &&
        h.description.trim().toLowerCase() === normalized &&
        h.categoryId &&
        eligibleIds.has(h.categoryId)
    );
    if (localMatch?.categoryId) {
      categoryId = localMatch.categoryId;
      autoPickedCategory = true;
    }

    // 2. Authoritative server lookup (most recent across full DB history via idx_tx_owner_desc_cat)
    if (autoCatTimer) clearTimeout(autoCatTimer);
    const seq = ++autoCatRequestSeq;
    autoCatTimer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          mode: 'autocat',
          name: trimmed,
          type: currentType
        });
        const res = await fetch(`/api/transactions?${params.toString()}`);
        if (!res.ok || seq !== autoCatRequestSeq || manualCategoryPicked) return;
        const body = (await res.json()) as { match: { categoryId: string | null } | null };
        const serverCatId = body.match?.categoryId ?? null;
        if (serverCatId && eligibleIds.has(serverCatId)) {
          categoryId = serverCatId;
          autoPickedCategory = true;
        } else if (!localMatch) {
          autoPickedCategory = false;
        }
      } catch {
        // Offline: keep localMatch if any
      }
    }, 160);
  }

  $effect(() => {
    if (quickAddModal.open) {
      resetForm();
      void fetch('/api/transactions?mode=suggestions')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { suggestions?: HistorySuggestion[] } | null) => {
          if (data?.suggestions) history = data.suggestions;
        })
        .catch(() => {});
    }
  });

  function handleTypeChange(next: 'expense' | 'income' | 'transfer') {
    txType = next;
    manualCategoryPicked = false;
    autoPickedCategory = false;
    if (next !== 'transfer') {
      const matching = categories.filter((c) => c.kind === next);
      if (!matching.some((c) => c.id === categoryId)) {
        categoryId = matching[0]?.id ?? null;
      }
      if (description.trim()) {
        applyAutoCategoryFromName(description, next);
      }
    }
  }

  function handleQuickInput() {
    const parsed = parseQuickEntry(quickEntry);
    if (parsed.inferredType && !isEditing && txType !== 'transfer') {
      handleTypeChange(parsed.inferredType);
    }
    if (parsed.amountCents !== null) {
      amountStr = (parsed.amountCents / 100).toFixed(2);
    }
    if (parsed.description) {
      description = parsed.description;
      applyAutoCategoryFromName(parsed.description, txType);
    }
  }

  function applySuggestion(item: HistorySuggestion) {
    description = item.description;
    if (!amountStr.trim()) {
      amountStr = (item.lastAmountCents / 100).toFixed(2);
    }
    if (item.categoryId) {
      categoryId = item.categoryId;
      autoPickedCategory = true;
      manualCategoryPicked = false;
    }
    if (accounts.some((a) => a.id === item.accountId)) {
      accountId = item.accountId;
    }
    quickEntry = `${amountStr} ${item.description}`.trim();
  }

  async function submit(
    keepOpen: boolean,
    linkChoice?: { skipMatchCheck?: boolean; recurringRuleId?: string; recurringDueDate?: string }
  ) {
    errorMsg = null;
    const cents = parseMoneyToCents(amountStr);
    if (cents === null || cents <= 0) {
      errorMsg = 'Enter a valid amount greater than zero.';
      return;
    }
    const cleanDesc = description.trim() || (txType === 'transfer' ? 'Transfer' : '');
    if (!cleanDesc) {
      errorMsg = 'Enter a name for this entry.';
      return;
    }
    if (!accountId) {
      errorMsg = 'Select an account.';
      return;
    }
    if (txType === 'transfer' && (!toAccountId || toAccountId === accountId)) {
      errorMsg = 'Pick a different destination account for the transfer.';
      return;
    }

    // If manually adding an expense, ask whether to link if it looks like an unpaid bill
    if (!isEditing && txType === 'expense' && !repeatMonthly && !linkChoice?.skipMatchCheck) {
      try {
        const matchRes = await fetch('/api/recurring/match', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ description: cleanDesc, amountCents: cents, date })
        });
        if (matchRes.ok) {
          const { match } = (await matchRes.json()) as { match: UnpaidBillMatch | null };
          if (match) {
            billMatchPrompt = { match, keepOpen };
            return;
          }
        }
      } catch {
        // Proceed without match check if offline
      }
    }

    billMatchPrompt = null;
    saving = true;
    try {
      if (isEditing && quickAddModal.editing) {
        const res = await fetch(`/api/transactions/${quickAddModal.editing.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            type: txType === 'income' ? 'income' : 'expense',
            amountCents: cents,
            date,
            description: cleanDesc,
            categoryId,
            accountId,
            notes: notes.trim() || null
          })
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          errorMsg = data?.error ?? 'Could not update entry.';
          return;
        }
        await invalidateAll();
        quickAddModal.close();
        showToast('Entry updated');
        return;
      }

      const clientId =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`;

      const payload = {
        type: txType,
        amountCents: cents,
        date,
        description: cleanDesc,
        categoryId: txType === 'transfer' ? null : categoryId,
        accountId,
        toAccountId: txType === 'transfer' ? toAccountId : null,
        notes: notes.trim() || null,
        clientId,
        recurringRuleId: linkChoice?.recurringRuleId ?? null,
        recurringDueDate: linkChoice?.recurringDueDate ?? null,
        repeatMonthly: txType !== 'transfer' ? repeatMonthly : false
      };

      let res: Response | null = null;
      let shouldQueueReason: 'offline' | 'expired' | 'server' | null = null;
      try {
        res = await fetch('/api/transactions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.status === 401 || res.status === 403 || (res.redirected && res.url.includes('/login'))) {
          shouldQueueReason = 'expired';
        } else if (res.status >= 500 || res.status === 429) {
          shouldQueueReason = 'server';
        }
      } catch {
        shouldQueueReason = 'offline';
      }

      if (shouldQueueReason) {
        // Offline / expired session / transient server error: queue in IndexedDB with clientId so retry never loses or duplicates
        await enqueueOfflineTransaction({
          clientId,
          type: payload.type,
          amountCents: payload.amountCents,
          date: payload.date,
          description: payload.description,
          categoryId: payload.categoryId,
          accountId: payload.accountId,
          toAccountId: payload.toAccountId,
          notes: payload.notes,
          repeatMonthly: payload.repeatMonthly,
          queuedAt: Date.now()
        });
        if (keepOpen) {
          quickEntry = '';
          amountStr = '';
          description = '';
          notes = '';
          manualCategoryPicked = false;
          autoPickedCategory = false;
        } else {
          quickAddModal.close();
        }
        showToast(
          shouldQueueReason === 'expired'
            ? 'Session expired — saved locally. Log in to sync.'
            : shouldQueueReason === 'server'
              ? 'Server busy — saved locally and will retry automatically.'
              : 'Saved offline — will sync automatically'
        );
        return;
      }

      const data = (await res!.json().catch(() => null)) as {
        id?: string;
        error?: string;
      } | null;

      if (!res!.ok || !data?.id) {
        errorMsg = data?.error ?? 'Could not save entry.';
        return;
      }

      const savedId = data.id;
      const savedLabel =
        txType === 'income'
          ? 'Income saved'
          : txType === 'transfer'
            ? 'Transfer saved'
            : 'Expense saved';

      await invalidateAll();

      if (keepOpen) {
        quickEntry = '';
        amountStr = '';
        description = '';
        notes = '';
        manualCategoryPicked = false;
        autoPickedCategory = false;
      } else {
        quickAddModal.close();
      }

      showUndoToast(savedLabel, async () => {
        await fetch(`/api/transactions/${savedId}`, { method: 'DELETE' });
        await invalidateAll();
        showToast('Entry undone');
      });
    } finally {
      saving = false;
    }
  }
</script>

<Modal
  bind:open={quickAddModal.open}
  title={isEditing ? 'Edit entry' : 'Add expense'}
  maxWidth="540px"
>
  <form
    class="tx-form"
    onsubmit={(e) => {
      e.preventDefault();
      void submit(false);
    }}
  >
    {#if !isEditing && favorites.length > 0}
      <div class="fav-section">
        <span class="block-label">Favorites (one tap)</span>
        <FavoritesBar
          {favorites}
          {accounts}
          {categories}
          {today}
          compact
          onlogged={() => quickAddModal.close()}
        />
      </div>
    {/if}

    <SegmentedControl
      ariaLabel="Entry type"
      options={typeOptions}
      value={txType}
      fullWidth
      onchange={(v) => handleTypeChange(v)}
    />

    {#if !isEditing && txType !== 'transfer'}
      <div class="quick-block">
        <Field
          id="tx-quick-entry"
          name="quickEntry"
          label="Quick entry"
          bind:value={quickEntry}
          placeholder="12.50 lunch"
          enterkeyhint="next"
          oninput={handleQuickInput}
        />

        {#if suggestions.length > 0}
          <div class="suggestions" aria-label="Suggestions from history">
            {#each suggestions as item (item.description + item.accountId)}
              <button
                type="button"
                class="suggestion-pill"
                onclick={() => applySuggestion(item)}
              >
                <span>{item.description}</span>
                <span class="suggestion-pill__amt tabular-nums">
                  {preferences.blurAmounts
                    ? '••••'
                    : formatCents(item.lastAmountCents, {
                        currencyCode: preferences.currencyCode,
                        locale: preferences.locale
                      })}
                </span>
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <div class="two-col">
      <Field
        id="tx-amount"
        name="amount"
        label="Amount ({currency.symbol})"
        bind:value={amountStr}
        placeholder="12.50"
        inputmode="decimal"
        required
      />

      <Field
        id="tx-name"
        name="description"
        label="Name"
        bind:value={description}
        placeholder={txType === 'income' ? 'Paycheck' : txType === 'transfer' ? 'Transfer' : 'Lunch'}
        required={txType !== 'transfer'}
        oninput={() => applyAutoCategoryFromName(description, txType)}
      />
    </div>

    {#if txType !== 'transfer' && visibleCategories.length > 0}
      <div class="cat-block">
        <span class="block-label">Category</span>
        <div class="cat-chips" role="group" aria-label="Category">
          {#each visibleCategories as cat (cat.id)}
            <Chip
              interactive
              selected={categoryId === cat.id}
              onclick={() => {
                categoryId = cat.id;
                manualCategoryPicked = true;
                autoPickedCategory = false;
              }}
            >
              {cat.name}
            </Chip>
          {/each}
        </div>
        {#if autoPickedCategory}
          <p class="autocat-hint">Picked from last time. Tap to change.</p>
        {/if}
      </div>
    {/if}

    <div class="two-col">
      <Field id="tx-date" name="date" type="date" label="Date" bind:value={date} required />

      <Select
        id="tx-account"
        name="accountId"
        label={txType === 'transfer' ? 'From account' : 'Account'}
        options={accountOptions}
        bind:value={accountId}
      />
    </div>

    {#if txType === 'transfer'}
      <Select
        id="tx-to-account"
        name="toAccountId"
        label="To account"
        options={accountOptions}
        bind:value={toAccountId}
      />
    {/if}

    {#if !isEditing && txType !== 'transfer'}
      <Switch
        id="tx-repeat-monthly"
        name="repeatMonthly"
        label="Repeats every month"
        bind:checked={repeatMonthly}
      />
    {/if}

    {#if billMatchPrompt}
      {@const m = billMatchPrompt.match}
      <div class="bill-match" role="alert">
        <p class="bill-match__title">Link to upcoming bill?</p>
        <p class="bill-match__desc">
          This looks like <strong>{m.ruleName}</strong> due
          {formatShortDate(m.effectiveDueDate, preferences.locale)}. Linking marks it paid so it is
          never counted twice.
        </p>
        <div class="bill-match__actions">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onclick={() =>
              void submit(billMatchPrompt!.keepOpen, {
                skipMatchCheck: true,
                recurringRuleId: m.ruleId,
                recurringDueDate: m.originalDueDate
              })}
          >
            Link & save
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onclick={() => void submit(billMatchPrompt!.keepOpen, { skipMatchCheck: true })}
          >
            Save separately
          </Button>
        </div>
      </div>
    {/if}

    {#if errorMsg}
      <p class="form-error" role="alert">{errorMsg}</p>
    {/if}

    <div class="form-actions">
      <Button type="submit" variant="primary" disabled={saving}>
        {saving ? 'Saving…' : 'Save'}
      </Button>

      {#if !isEditing}
        <Button
          type="button"
          variant="secondary"
          disabled={saving}
          onclick={() => void submit(true)}
        >
          Save and add another
        </Button>
      {/if}
    </div>
  </form>
</Modal>

<style>
  .tx-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .fav-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .autocat-hint {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .quick-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .suggestion-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
    padding: 4px 12px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
  }

  .suggestion-pill:hover {
    background-color: var(--raised-hover);
    border-color: var(--border-strong);
  }

  .suggestion-pill__amt {
    color: var(--muted);
  }

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .cat-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .block-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .cat-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .form-error {
    padding: 10px 14px;
    border-radius: var(--radius-row);
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .bill-match {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    border: 1.5px solid var(--sky);
  }

  .bill-match__title {
    font-weight: 600;
    color: var(--sky-text);
  }

  .bill-match__desc {
    font-size: 0.875rem;
    color: var(--text);
  }

  .bill-match__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 4px;
  }

  @media (max-width: 520px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
