<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import ArrowDownLeft from 'phosphor-svelte/lib/ArrowDownLeft';
  import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Scales from 'phosphor-svelte/lib/Scales';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { APP_NAME } from '#lib/config';
  import CsvImportModal from '#lib/components/features/CsvImportModal.svelte';
  import FavoritesBar from '#lib/components/features/FavoritesBar.svelte';
  import OwedAndOwingCard from '#lib/components/features/OwedAndOwingCard.svelte';
  import {
    Button,
    Chip,
    EmptyState,
    Modal,
    MoneyAmount,
    SegmentedControl,
    Select,
    Table,
    showToast,
    showUndoToast
  } from '#lib/components/ui';
  import { formatCents } from '#lib/domain/money';
  import { formatShortDate } from '#lib/domain/dates';
  import type { TransactionCursor, TransactionRow } from '#lib/server/queries/transactions';
  import { balanceCheckModal } from '#lib/stores/balance-check.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let items = $state<TransactionRow[]>([]);
  let nextCursor = $state<TransactionCursor | null>(null);
  let hasMore = $state(false);
  let loadingMore = $state(false);
  let importModalOpen = $state(false);
  let showDetails = $state(false);
  let selectedTx = $state<TransactionRow | null>(null);
  let activeReceipt = $state<{ id: string; description: string } | null>(null);
  let receiptModalOpen = $state(false);
  let enteringIds = $state<Set<string>>(new Set());
  let exitingIds = $state<Set<string>>(new Set());
  let hasHydratedRows = false;
  let lastFilterKey = '';
  let knownRowIds = new Set<string>();

  function openReceipt(id: string, description: string) {
    activeReceipt = { id, description };
    receiptModalOpen = true;
  }

  async function removeReceipt(id: string) {
    const res = await fetch(`/api/receipts/${id}`, { method: 'DELETE' });
    if (res.ok) {
      receiptModalOpen = false;
      activeReceipt = null;
      await invalidateAll();
      showToast('Receipt removed');
    }
  }

  let filterType = $state<'all' | 'income' | 'expense'>('all');
  let filterCategory = $state('');
  let filterMonth = $state('all');
  let searchQuery = $state('');
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const nextFilterKey = `${data.filters.type}|${data.filters.categoryId}|${data.filters.month}|${data.filters.q}`;
    const incoming = data.initialPage.items;

    // Only animate newly inserted or restored rows on the same filter view — never on initial load or filter switch
    if (hasHydratedRows && nextFilterKey === lastFilterKey && !preferences.effectiveReducedMotion) {
      const fresh = new Set<string>();
      for (const row of incoming) {
        if (!knownRowIds.has(row.id)) fresh.add(row.id);
      }
      if (fresh.size > 0 && fresh.size <= 5) {
        enteringIds = fresh;
        setTimeout(() => {
          enteringIds = new Set();
        }, 260);
      }
    }

    hasHydratedRows = true;
    lastFilterKey = nextFilterKey;
    knownRowIds = new Set(incoming.map((r) => r.id));

    items = incoming;
    nextCursor = data.initialPage.nextCursor;
    hasMore = data.initialPage.hasMore;
    filterType =
      data.filters.type === 'income' || data.filters.type === 'expense'
        ? data.filters.type
        : 'all';
    filterCategory = data.filters.categoryId;
    filterMonth = data.filters.month;
    searchQuery = data.filters.q;
  });

  const typeSegments = [
    { value: 'all', label: 'All' },
    { value: 'income', label: 'Income' },
    { value: 'expense', label: 'Expenses' }
  ] as const;

  const categoryOptions = $derived([
    { value: '', label: 'All categories' },
    ...data.categories.map((c) => ({ value: c.id, label: c.name }))
  ]);

  function formatMonthLabel(ym: string): string {
    const [y, m] = ym.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];
    const dt = new Date(Date.UTC(y, m - 1, 15));
    return new Intl.DateTimeFormat(preferences.locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(dt);
  }

  const monthOptions = $derived([
    ...data.availableMonths.map((ym) => ({ value: ym, label: formatMonthLabel(ym) })),
    { value: 'all', label: 'All time' }
  ]);

  const tableColumns = $derived(
    showDetails
      ? ([
          { key: 'date', label: 'Date' },
          { key: 'what', label: 'What' },
          { key: 'category', label: 'Category' },
          { key: 'account', label: 'Account' },
          { key: 'notes', label: 'Notes' },
          { key: 'amount', label: 'Amount', align: 'right' as const },
          { key: 'actions', label: '', align: 'right' as const }
        ] as const)
      : ([
          { key: 'date', label: 'Date' },
          { key: 'what', label: 'What' },
          { key: 'category', label: 'Category' },
          { key: 'account', label: 'Account' },
          { key: 'amount', label: 'Amount', align: 'right' as const },
          { key: 'actions', label: '', align: 'right' as const }
        ] as const)
  );

  function applyFilters(overrides?: {
    type?: 'all' | 'income' | 'expense';
    categoryId?: string;
    month?: string;
    q?: string;
  }) {
    const params = new URLSearchParams();
    const t = overrides?.type ?? filterType;
    const c = overrides?.categoryId ?? filterCategory;
    const m = overrides?.month ?? filterMonth;
    const q = (overrides?.q ?? searchQuery).trim();

    if (t !== 'all') params.set('type', t);
    if (c) params.set('categoryId', c);
    if (m) params.set('month', m);
    if (q) params.set('q', q);

    const qs = params.toString();
    void goto(qs ? `/money?${qs}` : '/money', { reset: false, replace: true });
  }

  function handleSearchInput(val: string) {
    searchQuery = val;
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      applyFilters({ q: val });
    }, 200);
  }

  async function loadMore() {
    if (!hasMore || !nextCursor || loadingMore) return;
    loadingMore = true;
    try {
      const params = new URLSearchParams();
      if (filterType !== 'all') params.set('type', filterType);
      if (filterCategory) params.set('categoryId', filterCategory);
      if (filterMonth && filterMonth !== 'all') params.set('month', filterMonth);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      params.set('cursorDate', nextCursor.date);
      params.set('cursorId', nextCursor.id);
      params.set('limit', '30');

      const res = await fetch(`/api/transactions?${params.toString()}`);
      if (!res.ok) return;
      const nextPage = (await res.json()) as {
        items: TransactionRow[];
        nextCursor: TransactionCursor | null;
        hasMore: boolean;
      };
      items = [...items, ...nextPage.items];
      nextCursor = nextPage.nextCursor;
      hasMore = nextPage.hasMore;
    } finally {
      loadingMore = false;
    }
  }

  async function removeTransaction(row: TransactionRow) {
    const res = await fetch(`/api/transactions/${row.id}`, { method: 'DELETE' });
    if (!res.ok) return;

    const matchingIds = items
      .filter((item) =>
        row.transferGroupId
          ? item.transferGroupId === row.transferGroupId
          : item.id === row.id
      )
      .map((item) => item.id);

    if (!preferences.effectiveReducedMotion && matchingIds.length > 0) {
      exitingIds = new Set([...exitingIds, ...matchingIds]);
      await new Promise((r) => setTimeout(r, 150));
    }

    items = items.filter((item) =>
      row.transferGroupId
        ? item.transferGroupId !== row.transferGroupId
        : item.id !== row.id
    );
    const nextExiting = new Set(exitingIds);
    for (const id of matchingIds) {
      nextExiting.delete(id);
      knownRowIds.delete(id);
    }
    exitingIds = nextExiting;

    await invalidateAll();
    showUndoToast('Moved to Trash', async () => {
      await fetch(`/api/transactions/${row.id}/restore`, { method: 'POST' });
      await invalidateAll();
      showToast('Entry restored');
    });
  }
</script>

<svelte:head>
  <title>Money | {APP_NAME}</title>
</svelte:head>

<div class="money-page">
  <div class="page-head">
    <h1>Money in, money out</h1>
    <div class="page-head__actions">
      <Button variant="secondary" onclick={() => balanceCheckModal.openModal()}>
        <Scales size={17} weight="bold" aria-hidden="true" />
        <span>Balance check</span>
      </Button>
      <Button variant="secondary" onclick={() => (importModalOpen = true)}>Import CSV</Button>
      <Button variant="primary" onclick={() => quickAddModal.openNew()}>
        <Plus size={18} weight="bold" aria-hidden="true" />
        <span>Add expense</span>
      </Button>
    </div>
  </div>

  <!-- 3 KPI Cards -->
  <div class="kpi-grid">
    <section class="peel-card kpi-card" aria-label="Income">
      <p class="kpi-card__label">
        {filterMonth === 'all' ? 'Total in' : 'In this month'}
      </p>
      <p class="kpi-card__value font-display">
        <MoneyAmount
          cents={data.summary.inThisMonthCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          hideWholeDecimals
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="kpi-card__sub">
        {data.summary.incomeCount} {data.summary.incomeCount === 1 ? 'payment' : 'payments'}
      </p>
    </section>

    <section class="peel-card kpi-card" aria-label="Spent">
      <p class="kpi-card__label">Spent</p>
      <p class="kpi-card__value font-display">
        <MoneyAmount
          cents={data.summary.spentCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          hideWholeDecimals
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="kpi-card__sub">
        {data.summary.spentCategoryCount}
        {data.summary.spentCategoryCount === 1 ? 'category' : 'categories'}
      </p>
    </section>

    <section
      class="peel-card kpi-card"
      class:peel-card--lime={data.safeToSpendCents >= 0}
      class:peel-card--coral={data.safeToSpendCents < 0}
      aria-label="Free after bills"
    >
      <p class="kpi-card__label">Free after bills</p>
      <p class="kpi-card__value font-display">
        <MoneyAmount
          cents={data.safeToSpendCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="kpi-card__sub kpi-card__sub--ink">safe to spend</p>
    </section>
  </div>

  <!-- Favorites quick-tap row -->
  <section class="peel-card favorites-card" aria-label="Favorites">
    <div class="favorites-card__head">
      <span class="favorites-card__title">Favorites</span>
      <span class="favorites-card__hint">One tap to log, with Undo</span>
    </div>
    <FavoritesBar
      favorites={data.favorites}
      accounts={data.accounts}
      categories={data.categories}
      today={data.today}
    />
  </section>

  <!-- Transactions Card -->
  <section class="peel-card ledger-card" aria-label="Transactions">
    <search class="filters">
      <div class="filters__segment">
        <SegmentedControl
          ariaLabel="Filter by entry type"
          options={typeSegments}
          value={filterType}
          onchange={(next) => {
            filterType = next;
            applyFilters({ type: next });
          }}
        />
      </div>

      <div class="filters__field">
        <label for="money-search" class="filters__label">Search</label>
        <input
          id="money-search"
          type="search"
          class="filters__input"
          placeholder="lunch, rent..."
          value={searchQuery}
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          oninput={(e) => handleSearchInput(e.currentTarget.value)}
        />
      </div>

      <div class="filters__select">
        <Select
          id="money-category"
          label="Category"
          options={categoryOptions}
          value={filterCategory}
          onchange={(next) => {
            filterCategory = next;
            applyFilters({ categoryId: next });
          }}
        />
      </div>

      <div class="filters__select">
        <Select
          id="money-month"
          label="Month"
          options={monthOptions}
          value={filterMonth}
          onchange={(next) => {
            filterMonth = next;
            applyFilters({ month: next });
          }}
        />
      </div>

      <div class="filters__details">
        <Button
          variant={showDetails ? 'primary' : 'outline'}
          size="sm"
          ariaPressed={showDetails}
          onclick={() => (showDetails = !showDetails)}
        >
          {showDetails ? 'Details: On' : 'Details'}
        </Button>
      </div>
    </search>

    <div class="ledger-split" class:ledger-split--with-side={Boolean(selectedTx)}>
      <div class="ledger-split__main">
    {#if items.length === 0}
      <EmptyState
        title="No entries match"
        description={searchQuery || filterCategory || filterType !== 'all'
          ? 'Try clearing a filter or switching to another month.'
          : 'Add your first expense or income to start tracking your balance.'}
      >
        {#snippet action()}
          <Button variant="primary" onclick={() => quickAddModal.openNew()}>+ Add expense</Button>
        {/snippet}
      </EmptyState>
    {:else}
      <Table caption="Transactions list" columns={tableColumns}>
        {#each items as row (row.id)}
          <tr
            class:tx-row--enter={enteringIds.has(row.id)}
            class:tx-row--exit={exitingIds.has(row.id)}
            class:tx-row--selected={selectedTx?.id === row.id}
            onclick={() => (selectedTx = selectedTx?.id === row.id ? null : row)}
          >
            <td data-label="Date" class="cell-muted">
              {formatShortDate(row.date, preferences.locale)}
            </td>
            <th scope="row" data-label="What" class="cell-what">
              <span>{row.description}</span>
              {#if row.receipts && row.receipts.length > 0}
                {#each row.receipts as rc (rc.id)}
                  <button
                    type="button"
                    class="receipt-pill"
                    onclick={() => openReceipt(rc.id, row.description)}
                  >
                    Receipt
                  </button>
                {/each}
              {/if}
              {#if row.splits && row.splits.length > 0}
                <div class="split-summary">
                  {#each row.splits as sp (sp.id)}
                    <span class="split-summary__part">
                      {sp.categoryName}
                      <span class="peel-amount" data-blur={preferences.blurAmounts}>
                        {formatCents(sp.amountCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}
                      </span>
                    </span>
                  {/each}
                </div>
              {/if}
            </th>
            <td data-label="Category">
              {#if row.type === 'transfer'}
                <Chip tone="sky">Transfer</Chip>
              {:else if row.type === 'adjustment'}
                <Chip tone="neutral">Adjustment</Chip>
              {:else if row.splits && row.splits.length > 0}
                <Chip tone="sky">Split ({row.splits.length})</Chip>
              {:else if row.categoryName}
                <Chip tone={row.type === 'income' ? 'lime' : 'neutral'}>{row.categoryName}</Chip>
              {:else}
                <span class="cell-muted">—</span>
              {/if}
            </td>
            <td data-label="Account" class="cell-muted">{row.accountName}</td>
            {#if showDetails}
              <td data-label="Notes" class="cell-muted cell-notes">
                {row.notes?.trim() || '—'}
              </td>
            {/if}
            <td
              data-label="Amount"
              class="cell-amount"
              class:cell-amount--income={row.type === 'income'}
            >
              <span class="amount-with-dir">
                {#if row.type === 'income'}
                  <ArrowDownLeft size={14} weight="bold" class="dir-icon" aria-hidden="true" />
                {:else if row.type === 'expense'}
                  <ArrowUpRight size={14} weight="bold" class="dir-icon" aria-hidden="true" />
                {/if}
                <MoneyAmount
                  cents={row.signedAmountCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  showSign
                  blurred={preferences.blurAmounts}
                />
              </span>
            </td>
            <td class="cell-actions">
              <div class="row-actions">
                {#if row.type !== 'transfer' && row.type !== 'adjustment'}
                  <button
                    type="button"
                    class="row-icon-btn"
                    aria-label="Edit {row.description}"
                    onclick={() =>
                      quickAddModal.openEdit({
                        id: row.id,
                        type: row.type === 'income' ? 'income' : 'expense',
                        signedAmountCents: row.signedAmountCents,
                        date: row.date,
                        description: row.description,
                        categoryId: row.categoryId,
                        accountId: row.accountId,
                        notes: row.notes,
                        splits: row.splits?.map((s) => ({
                          categoryId: s.categoryId,
                          amountCents: s.amountCents
                        }))
                      })}
                  >
                    <PencilSimple size={16} weight="bold" aria-hidden="true" />
                  </button>
                {/if}
                <button
                  type="button"
                  class="row-icon-btn row-icon-btn--danger"
                  aria-label="Delete {row.description}"
                  onclick={() => void removeTransaction(row)}
                >
                  <Trash size={16} weight="bold" aria-hidden="true" />
                </button>
              </div>
            </td>
          </tr>
        {/each}
      </Table>

      <div class="ledger-foot">
        <p class="ledger-foot__count">
          Showing {items.length} {items.length === 1 ? 'entry' : 'entries'}
        </p>

        {#if hasMore}
          <Button variant="outline" disabled={loadingMore} onclick={() => void loadMore()}>
            {loadingMore ? 'Loading…' : 'Load more'}
          </Button>
        {/if}
      </div>
    {/if}
      </div>

      {#if selectedTx}
        <aside class="ledger-side-panel" aria-label="Selected entry details">
          <div class="ledger-side-panel__head">
            <h3>{selectedTx.description}</h3>
            <Button variant="outline" size="sm" onclick={() => (selectedTx = null)}>Close</Button>
          </div>
          <p class="ledger-side-panel__amount font-display">
            <MoneyAmount
              cents={selectedTx.signedAmountCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </p>
          <dl class="ledger-side-panel__meta">
            <div><dt>Date</dt><dd>{formatShortDate(selectedTx.date, preferences.locale)}</dd></div>
            <div><dt>Account</dt><dd>{selectedTx.accountName}</dd></div>
            <div><dt>Type</dt><dd>{selectedTx.type}</dd></div>
            {#if selectedTx.categoryName}
              <div><dt>Category</dt><dd>{selectedTx.categoryName}</dd></div>
            {/if}
            {#if selectedTx.notes}
              <div><dt>Notes</dt><dd>{selectedTx.notes}</dd></div>
            {/if}
          </dl>
        </aside>
      {/if}
    </div>
  </section>

  <!-- Owed & owing -->
  <OwedAndOwingCard debts={data.debts} accounts={data.accounts} today={data.today} />
</div>

<CsvImportModal bind:open={importModalOpen} accounts={data.accounts} />

<Modal
  bind:open={receiptModalOpen}
  title={activeReceipt ? `Receipt — ${activeReceipt.description}` : 'Receipt'}
  maxWidth="580px"
>
  {#if activeReceipt}
    <div class="receipt-viewer">
      <img
        src={`/api/receipts/${activeReceipt.id}`}
        alt={`Receipt for ${activeReceipt.description}`}
        class="receipt-viewer__img"
      />
      <div class="receipt-viewer__actions">
        <Button
          type="button"
          variant="danger"
          size="sm"
          onclick={() => activeReceipt && void removeReceipt(activeReceipt.id)}
        >
          Delete receipt
        </Button>
        <Button type="button" variant="outline" size="sm" onclick={() => (receiptModalOpen = false)}>
          Close
        </Button>
      </div>
    </div>
  {/if}
</Modal>

<style>
  .money-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .page-head__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .favorites-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px 24px;
  }

  .favorites-card__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .favorites-card__title {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .favorites-card__hint {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
    align-items: stretch;
  }

  .kpi-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    height: 100%;
  }

  .kpi-card__label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .peel-card--lime .kpi-card__label,
  .peel-card--coral .kpi-card__label {
    color: var(--ink);
  }

  .kpi-card__value {
    font-size: clamp(1.9rem, 3vw, 2.5rem);
    line-height: 1.08;
  }

  .kpi-card__sub {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .kpi-card__sub--ink {
    color: var(--ink);
    opacity: 0.85;
  }

  .ledger-card {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .filters {
    display: grid;
    grid-template-columns: auto minmax(160px, 1.3fr) minmax(135px, 1fr) minmax(155px, 1fr) auto;
    gap: 12px;
    align-items: end;
  }

  .filters__field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .filters__label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .filters__input {
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
    font-size: max(1rem, 1em);
  }

  .filters__input::placeholder {
    color: var(--muted);
  }

  .cell-what {
    font-weight: 600;
    text-align: start;
  }

  .cell-muted {
    color: var(--muted);
  }

  .cell-amount {
    text-align: end;
    font-weight: 600;
    white-space: nowrap;
  }

  .cell-amount--income {
    color: var(--lime);
  }

  :global(:root[data-theme='light']) .cell-amount--income {
    color: var(--text);
  }

  .cell-actions {
    text-align: end;
    width: 1%;
    white-space: nowrap;
  }

  .row-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .row-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .row-icon-btn:hover {
    background-color: var(--raised-hover);
    color: var(--text);
  }

  .row-icon-btn--danger:hover {
    color: var(--coral-text);
  }

  .ledger-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 4px;
  }

  .ledger-foot__count {
    font-size: 0.875rem;
    color: var(--muted);
  }

  @media (max-width: 900px) {
    .kpi-grid {
      grid-template-columns: 1fr;
    }

    .filters {
      grid-template-columns: 1fr 1fr;
    }

    .filters__segment {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 560px) {
    .page-head__actions {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr 1fr;
    }

    .page-head__actions > :global(.peel-btn--primary) {
      order: -1;
      grid-column: 1 / -1;
    }

    .filters {
      grid-template-columns: 1fr;
    }
  }
  .receipt-pill {
    display: inline-flex;
    align-items: center;
    margin-left: 8px;
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border);
    background-color: var(--raised);
    color: var(--sky-text);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }

  .split-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 4px;
    font-size: 0.75rem;
    font-weight: 400;
    color: var(--muted);
  }

  .split-summary__part {
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
  }

  .receipt-viewer {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .receipt-viewer__img {
    width: 100%;
    max-height: 70dvh;
    object-fit: contain;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .receipt-viewer__actions {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }

  @keyframes tx-row-in {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  :global(tr.tx-row--enter) {
    animation: tx-row-in var(--dur-base) var(--ease-out) both;
  }

  :global(tr.tx-row--exit) {
    opacity: 0;
    transform: translateX(-10px);
    transition:
      opacity var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  .filters__details {
    display: flex;
    align-items: flex-end;
  }

  .filters__details :global(.peel-btn) {
    min-height: 48px;
    white-space: nowrap;
  }

  .cell-notes {
    max-width: 200px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .amount-with-dir {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    width: 100%;
  }

  .amount-with-dir :global(.dir-icon) {
    opacity: 0.72;
    flex-shrink: 0;
  }

  .ledger-split {
    display: block;
  }

  .ledger-side-panel {
    display: none;
  }

  @media (min-width: 961px) {
    :global(:root[data-width='wide']) .ledger-split--with-side,
    :global(:root[data-width='full']) .ledger-split--with-side {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      gap: 20px;
      align-items: start;
    }

    :global(:root[data-width='wide']) .ledger-side-panel,
    :global(:root[data-width='full']) .ledger-side-panel {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding: 18px;
      border-radius: var(--radius-row);
      background-color: var(--raised);
      border: 1px solid var(--border-subtle);
    }
  }

  .ledger-side-panel__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .ledger-side-panel__head h3 {
    font-size: 1rem;
  }

  .ledger-side-panel__amount {
    font-size: 1.75rem;
    line-height: 1.1;
  }

  .ledger-side-panel__meta {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
  }

  .ledger-side-panel__meta > div {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 0.875rem;
  }

  .ledger-side-panel__meta dt {
    color: var(--muted);
  }

  .ledger-side-panel__meta dd {
    margin: 0;
    text-align: end;
    font-weight: 500;
  }
</style>
