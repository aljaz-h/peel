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
  import { validateSplitParts } from '#lib/domain/splits';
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
  let splitEnabled = $state(false);
  let splitParts = $state<Array<{ id: number; categoryId: string; amountStr: string }>>([]);
  let nextSplitSeq = 1;
  let receiptFile = $state<File | null>(null);
  let receiptInputEl = $state<HTMLInputElement | null>(null);

  const currency = $derived(getCurrencyOption(preferences.currencyCode));
  const isEditing = $derived(quickAddModal.editing !== null);

  const visibleCategories = $derived(
    categories.filter((c) => c.kind === (txType === 'income' ? 'income' : 'expense'))
  );

  const categoryOptions = $derived(
    visibleCategories.map((c) => ({ value: c.id, label: c.name }))
  );

  const splitTotalCents = $derived.by(() => {
    let sum = 0;
    for (const p of splitParts) {
      const c = parseMoneyToCents(p.amountStr);
      if (c && c > 0) sum += c;
    }
    return sum;
  });

  const parsedTotalCents = $derived(parseMoneyToCents(amountStr) ?? 0);
  const splitRemainingCents = $derived(parsedTotalCents - splitTotalCents);

  function toggleSplitMode(enabled: boolean) {
    splitEnabled = enabled;
    if (enabled && splitParts.length < 2) {
      const expenseCats = categories.filter((c) => c.kind === 'expense');
      const firstCat = categoryId ?? expenseCats[0]?.id ?? '';
      const secondCat = expenseCats.find((c) => c.id !== firstCat)?.id ?? firstCat;
      const half = parsedTotalCents > 0 ? Math.floor(parsedTotalCents / 2) : 0;
      const other = parsedTotalCents > 0 ? parsedTotalCents - half : 0;
      splitParts = [
        {
          id: nextSplitSeq++,
          categoryId: firstCat,
          amountStr: half > 0 ? (half / 100).toFixed(2) : ''
        },
        {
          id: nextSplitSeq++,
          categoryId: secondCat,
          amountStr: other > 0 ? (other / 100).toFixed(2) : ''
        }
      ];
    }
  }

  function addSplitPart() {
    const expenseCats = categories.filter((c) => c.kind === 'expense');
    const defaultCat = expenseCats[splitParts.length % Math.max(1, expenseCats.length)]?.id ?? '';
    splitParts = [
      ...splitParts,
      {
        id: nextSplitSeq++,
        categoryId: defaultCat,
        amountStr: splitRemainingCents > 0 ? (splitRemainingCents / 100).toFixed(2) : ''
      }
    ];
  }

  function removeSplitPart(id: number) {
    if (splitParts.length <= 2) return;
    splitParts = splitParts.filter((p) => p.id !== id);
  }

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
      if (editing.type === 'expense' && editing.splits && editing.splits.length >= 2) {
        splitEnabled = true;
        splitParts = editing.splits.map((s) => ({
          id: nextSplitSeq++,
          categoryId: s.categoryId ?? '',
          amountStr: (s.amountCents / 100).toFixed(2)
        }));
      } else {
        splitEnabled = false;
        splitParts = [];
      }
      receiptFile = null;
      if (receiptInputEl) receiptInputEl.value = '';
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
    splitEnabled = false;
    splitParts = [];
    receiptFile = null;
    if (receiptInputEl) receiptInputEl.value = '';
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

    let validatedSplits: Array<{ categoryId: string | null; amountCents: number }> | null = null;
    if (txType === 'expense' && splitEnabled) {
      const parts = splitParts.map((p) => ({
        categoryId: p.categoryId || null,
        amountCents: parseMoneyToCents(p.amountStr) ?? 0
      }));
      const check = validateSplitParts(cents, parts);
      if (!check.ok) {
        errorMsg = check.error ?? 'Split parts must add up to the exact total.';
        return;
      }
      validatedSplits = parts;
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
            categoryId: validatedSplits ? null : categoryId,
            accountId,
            notes: notes.trim() || null,
            splits: validatedSplits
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
        repeatMonthly: txType !== 'transfer' ? repeatMonthly : false,
        splits: validatedSplits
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

      // Upload optional receipt photo if attached
      if (receiptFile) {
        const fd = new FormData();
        fd.append('transactionId', savedId);
        fd.append('file', receiptFile);
        const rcRes = await fetch('/api/receipts', { method: 'POST', body: fd });
        if (!rcRes.ok) {
          const rcErr = (await rcRes.json().catch(() => null)) as { error?: string } | null;
          showToast(rcErr?.error ?? 'Entry saved, but receipt upload failed.');
        }
      }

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
        splitEnabled = false;
        splitParts = [];
        receiptFile = null;
        if (receiptInputEl) receiptInputEl.value = '';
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
        <div class="cat-block__head">
          <span class="block-label">{splitEnabled && txType === 'expense' ? 'Split across categories' : 'Category'}</span>
          {#if txType === 'expense' && visibleCategories.length >= 2}
            <button
              type="button"
              class="split-toggle"
              aria-pressed={splitEnabled}
              onclick={() => toggleSplitMode(!splitEnabled)}
            >
              {splitEnabled ? 'Use single category' : 'Split purchase'}
            </button>
          {/if}
        </div>

        {#if txType === 'expense' && splitEnabled}
          <div class="split-list">
            {#each splitParts as part, idx (part.id)}
              <div class="split-row">
                <Select
                  id={`split-cat-${part.id}`}
                  name={`splitCat-${idx}`}
                  label={`Part ${idx + 1} category`}
                  options={categoryOptions}
                  bind:value={part.categoryId}
                />
                <Field
                  id={`split-amt-${part.id}`}
                  name={`splitAmt-${idx}`}
                  label="Amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  bind:value={part.amountStr}
                />
                {#if splitParts.length > 2}
                  <button
                    type="button"
                    class="split-remove"
                    aria-label="Remove split part"
                    onclick={() => removeSplitPart(part.id)}
                  >
                    ×
                  </button>
                {/if}
              </div>
            {/each}
            <div class="split-footer">
              <Button type="button" variant="outline" size="sm" onclick={addSplitPart}>
                + Add part
              </Button>
              <span
                class="split-status"
                class:split-status--ok={parsedTotalCents > 0 && splitRemainingCents === 0}
                class:split-status--warn={parsedTotalCents > 0 && splitRemainingCents !== 0}
              >
                {#if parsedTotalCents <= 0}
                  Enter total amount above
                {:else if splitRemainingCents === 0}
                  Balanced
                {:else if splitRemainingCents > 0}
                  Left: {formatCents(splitRemainingCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}
                {:else}
                  Over by {formatCents(Math.abs(splitRemainingCents), { currencyCode: preferences.currencyCode, locale: preferences.locale })}
                {/if}
              </span>
            </div>
          </div>
        {:else}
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

      <div class="receipt-upload">
        <label class="receipt-upload__label" for="tx-receipt-file">
          Receipt photo <span class="muted">(optional, location stripped)</span>
        </label>
        <div class="receipt-upload__row">
          <input
            bind:this={receiptInputEl}
            id="tx-receipt-file"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            class="receipt-upload__input"
            onchange={(e) => {
              const input = e.currentTarget;
              receiptFile = input.files?.[0] ?? null;
            }}
          />
          {#if receiptFile}
            <button
              type="button"
              class="split-toggle"
              onclick={() => {
                receiptFile = null;
                if (receiptInputEl) receiptInputEl.value = '';
              }}
            >
              Remove
            </button>
          {/if}
        </div>
      </div>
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

  .cat-block__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .split-toggle {
    background: none;
    border: none;
    padding: 0;
    color: var(--sky-text);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .split-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .split-row {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) auto;
    gap: 8px;
    align-items: end;
  }

  .split-remove {
    height: 44px;
    width: 34px;
    border-radius: var(--radius-control);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-size: 1.125rem;
    cursor: pointer;
  }

  .split-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .split-status {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--muted);
  }

  .split-status--ok {
    color: var(--lime-text);
  }

  .split-status--warn {
    color: var(--coral-text);
  }

  .receipt-upload {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .receipt-upload__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text);
  }

  .receipt-upload__label .muted {
    font-weight: 400;
    color: var(--muted);
  }

  .receipt-upload__row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .receipt-upload__input {
    font-size: 0.8125rem;
    color: var(--muted);
    max-width: 100%;
  }

  @media (max-width: 520px) {
    .two-col,
    .split-row {
      grid-template-columns: 1fr;
    }
  }
</style>
