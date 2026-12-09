<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import ArrowDownLeft from 'phosphor-svelte/lib/ArrowDownLeft';
  import ArrowUpRight from 'phosphor-svelte/lib/ArrowUpRight';
  import ArrowsLeftRight from 'phosphor-svelte/lib/ArrowsLeftRight';
  import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import DotsThree from 'phosphor-svelte/lib/DotsThree';
  import FunnelSimple from 'phosphor-svelte/lib/FunnelSimple';
  import Paperclip from 'phosphor-svelte/lib/Paperclip';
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
    SwipeRow,
    Switch,
    Table,
    showToast,
    showUndoToast
  } from '#lib/components/ui';
  import { formatCents } from '#lib/domain/money';
  import { addDays, formatShortDate } from '#lib/domain/dates';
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
  let filterAccount = $state('');
  let filterMonth = $state('all');
  let searchQuery = $state('');
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  // Phone sheets & menus (< 768px)
  let filtersSheetOpen = $state(false);
  let moreMenuOpen = $state(false);
  let owedSheetOpen = $state(false);
  let detailSheetTx = $state<TransactionRow | null>(null);

  $effect(() => {
    const nextFilterKey = `${data.filters.type}|${data.filters.categoryId}|${data.filters.accountId}|${data.filters.month}|${data.filters.q}`;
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
    filterAccount = data.filters.accountId;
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

  const accountOptions = $derived([
    { value: '', label: 'All accounts' },
    ...data.accounts.map((a) => ({ value: a.id, label: a.name }))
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

  const currentMonthIso = $derived(data.today.slice(0, 7));

  const activeFilterCount = $derived.by(() => {
    let count = 0;
    if (filterCategory) count += 1;
    if (filterAccount) count += 1;
    if (filterMonth && filterMonth !== currentMonthIso) count += 1;
    if (showDetails) count += 1;
    return count;
  });

  function stepMonth(delta: -1 | 1) {
    const ordered = [...data.availableMonths].sort();
    if (ordered.length === 0) return;
    if (filterMonth === 'all') {
      const target = delta < 0 ? ordered[ordered.length - 1]! : ordered[0]!;
      filterMonth = target;
      applyFilters({ month: target });
      return;
    }
    const idx = ordered.indexOf(filterMonth);
    if (idx === -1) {
      filterMonth = currentMonthIso;
      applyFilters({ month: currentMonthIso });
      return;
    }
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < ordered.length) {
      const target = ordered[nextIdx]!;
      filterMonth = target;
      applyFilters({ month: target });
    }
  }

  const canStepPrevMonth = $derived.by(() => {
    const ordered = [...data.availableMonths].sort();
    if (ordered.length === 0) return false;
    if (filterMonth === 'all') return true;
    return ordered.indexOf(filterMonth) > 0;
  });

  const canStepNextMonth = $derived.by(() => {
    const ordered = [...data.availableMonths].sort();
    if (ordered.length === 0) return false;
    if (filterMonth === 'all') return true;
    const idx = ordered.indexOf(filterMonth);
    return idx >= 0 && idx < ordered.length - 1;
  });

  function formatShortMonthLabel(ym: string): string {
    const [y, m] = ym.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];
    const dt = new Date(Date.UTC(y, m - 1, 15));
    return new Intl.DateTimeFormat(preferences.locale, {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(dt);
  }

  const activeMonthTitle = $derived(
    filterMonth === 'all' ? 'All time' : formatShortMonthLabel(filterMonth)
  );

  const yesterdayIso = $derived(addDays(data.today, -1));

  function formatDateGroupHeader(iso: string): string {
    if (iso === data.today) return 'Today';
    if (iso === yesterdayIso) return 'Yesterday';
    return formatShortDate(iso, preferences.locale);
  }

  const groupedByDate = $derived.by(() => {
    const groups: Array<{ date: string; label: string; rows: TransactionRow[] }> = [];
    for (const row of items) {
      const last = groups[groups.length - 1];
      if (last && last.date === row.date) {
        last.rows.push(row);
      } else {
        groups.push({ date: row.date, label: formatDateGroupHeader(row.date), rows: [row] });
      }
    }
    return groups;
  });

  const owedTotals = $derived.by(() => {
    let iOwe = 0;
    let owedToMe = 0;
    let activeCount = 0;
    for (const d of data.debts) {
      if (d.settledAt) continue;
      activeCount += 1;
      if (d.direction === 'i_owe') iOwe += d.remainingCents;
      else owedToMe += d.remainingCents;
    }
    return { iOwe, owedToMe, activeCount };
  });

  function clearPhoneFilters() {
    filterCategory = '';
    filterAccount = '';
    filterMonth = currentMonthIso;
    showDetails = false;
    applyFilters({ categoryId: '', accountId: '', month: currentMonthIso });
  }

  function openEditFromRow(row: TransactionRow) {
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
    });
  }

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
    accountId?: string;
    month?: string;
    q?: string;
  }) {
    const params = new URLSearchParams();
    const t = overrides?.type ?? filterType;
    const c = overrides?.categoryId ?? filterCategory;
    const a = overrides?.accountId ?? filterAccount;
    const m = overrides?.month ?? filterMonth;
    const q = (overrides?.q ?? searchQuery).trim();

    if (t !== 'all') params.set('type', t);
    if (c) params.set('categoryId', c);
    if (a) params.set('accountId', a);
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
      if (filterAccount) params.set('accountId', filterAccount);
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
  <!-- Desktop Header (>= 768px unchanged) -->
  <div class="page-head money-desktop-only">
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

  <!-- Phone Header (< 768px): Title + compact ‹ Month › switcher + ⋯ menu -->
  <div class="phone-head money-phone-only">
    <div class="phone-head__left">
      <h1 class="phone-head__title">Money</h1>
      <div class="month-switcher" role="group" aria-label="Switch month">
        <button
          type="button"
          class="month-switcher__btn"
          aria-label="Previous month"
          disabled={!canStepPrevMonth}
          onclick={() => stepMonth(-1)}
        >
          <CaretLeft size={16} weight="bold" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="month-switcher__label"
          onclick={() => (filtersSheetOpen = true)}
        >
          {activeMonthTitle}
        </button>
        <button
          type="button"
          class="month-switcher__btn"
          aria-label="Next month"
          disabled={!canStepNextMonth}
          onclick={() => stepMonth(1)}
        >
          <CaretRight size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>
    </div>
    <button
      type="button"
      class="phone-more-btn"
      aria-label="More money actions"
      onclick={() => (moreMenuOpen = true)}
    >
      <DotsThree size={22} weight="bold" aria-hidden="true" />
    </button>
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
    <!-- Desktop Filters (>= 768px unchanged) -->
    <search class="filters money-desktop-only">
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

    <!-- Phone Sticky Filters (< 768px): Search + Filters sheet button + Type segmented control -->
    <search class="phone-filters money-phone-only">
      <div class="phone-filters__top">
        <input
          id="money-search-phone"
          type="search"
          class="filters__input phone-filters__search"
          placeholder="Search lunch, rent..."
          aria-label="Search transactions"
          value={searchQuery}
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          oninput={(e) => handleSearchInput(e.currentTarget.value)}
        />
        <button
          type="button"
          class="phone-filter-btn"
          class:phone-filter-btn--active={activeFilterCount > 0}
          aria-label="Open filters"
          onclick={() => (filtersSheetOpen = true)}
        >
          <FunnelSimple size={18} weight="bold" aria-hidden="true" />
          <span>Filters</span>
          {#if activeFilterCount > 0}
            <span class="filter-badge">{activeFilterCount}</span>
          {/if}
        </button>
      </div>
      <SegmentedControl
        ariaLabel="Filter by entry type"
        options={typeSegments}
        value={filterType}
        fullWidth
        onchange={(next) => {
          filterType = next;
          applyFilters({ type: next });
        }}
      />
    </search>

    <div class="ledger-split" class:ledger-split--with-side={Boolean(selectedTx)}>
      <div class="ledger-split__main">
    {#if items.length === 0}
      <EmptyState
        title="No entries match"
        description={searchQuery || filterCategory || filterAccount || filterType !== 'all'
          ? 'Try clearing a filter or switching to another month.'
          : 'Add your first expense or income to start tracking your balance.'}
      >
        {#snippet action()}
          <Button variant="primary" onclick={() => quickAddModal.openNew()}>+ Add expense</Button>
        {/snippet}
      </EmptyState>
    {:else}
      <!-- Phone compact 64px rows grouped under sticky date headers (< 768px) -->
      <div class="phone-tx-list money-phone-only" aria-label="Transactions list">
        {#each groupedByDate as group (group.date)}
          <div class="date-group">
            <div class="date-group__header">{group.label}</div>
            <div class="date-group__rows">
              {#each group.rows as row (row.id)}
                <div
                  class="phone-tx-item"
                  class:tx-row--enter={enteringIds.has(row.id)}
                  class:tx-row--exit={exitingIds.has(row.id)}
                >
                  <SwipeRow
                    ariaLabel="{row.description}, {row.categoryName ?? row.type}, {row.accountName}"
                    ontap={() => (detailSheetTx = row)}
                    ondelete={() => void removeTransaction(row)}
                  >
                    <span
                      class="tx-dot"
                      class:tx-dot--income={row.type === 'income'}
                      class:tx-dot--transfer={row.type === 'transfer'}
                      class:tx-dot--adjustment={row.type === 'adjustment'}
                      aria-hidden="true"
                    >
                      {#if row.type === 'income'}
                        <ArrowDownLeft size={16} weight="bold" />
                      {:else if row.type === 'transfer'}
                        <ArrowsLeftRight size={16} weight="bold" />
                      {:else if row.type === 'adjustment'}
                        <Scales size={16} weight="bold" />
                      {:else}
                        <span class="tx-dot__letter">
                          {(row.categoryName ?? row.description).slice(0, 1).toUpperCase()}
                        </span>
                      {/if}
                    </span>

                    <span class="tx-mid">
                      <span class="tx-title-line">
                        <span class="tx-name">{row.description}</span>
                        {#if row.receipts && row.receipts.length > 0}
                          <Paperclip size={14} weight="bold" class="tx-clip" aria-label="Has receipt" />
                        {/if}
                        {#if row.splits && row.splits.length > 0}
                          <span class="tx-split-chip">Split · {row.splits.length}</span>
                        {/if}
                      </span>
                      <span class="tx-sub">
                        {row.type === 'transfer'
                          ? 'Transfer'
                          : row.type === 'adjustment'
                            ? 'Adjustment'
                            : row.splits && row.splits.length > 0
                              ? `Split (${row.splits.length})`
                              : (row.categoryName ?? 'Uncategorised')}
                        · {row.accountName}
                      </span>
                      {#if showDetails && row.notes?.trim()}
                        <span class="tx-notes">{row.notes.trim()}</span>
                      {/if}
                    </span>

                    <span
                      class="tx-amt tabular-nums"
                      class:tx-amt--income={row.type === 'income'}
                    >
                      <MoneyAmount
                        cents={row.signedAmountCents}
                        currencyCode={preferences.currencyCode}
                        locale={preferences.locale}
                        showSign
                        blurred={preferences.blurAmounts}
                      />
                    </span>
                  </SwipeRow>
                </div>
              {/each}
            </div>
          </div>
        {/each}
      </div>

      <!-- Desktop table (>= 768px unchanged) -->
      <div class="money-desktop-only">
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
      </div>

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

  <!-- Owed & owing: inline on desktop, single tappable summary row on phone -->
  <div class="money-desktop-only">
    <OwedAndOwingCard debts={data.debts} accounts={data.accounts} today={data.today} />
  </div>

  <button
    type="button"
    class="peel-card owed-summary-row money-phone-only"
    onclick={() => (owedSheetOpen = true)}
  >
    <div class="owed-summary-row__text">
      <span class="owed-summary-row__title">Owed & owing</span>
      <span class="owed-summary-row__sub tabular-nums">
        {#if owedTotals.activeCount === 0}
          Nothing open right now
        {:else}
          You owe
          <MoneyAmount
            cents={owedTotals.iOwe}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            hideWholeDecimals
            blurred={preferences.blurAmounts}
          />
          · Owed to you
          <MoneyAmount
            cents={owedTotals.owedToMe}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            hideWholeDecimals
            blurred={preferences.blurAmounts}
          />
        {/if}
      </span>
    </div>
    <CaretRight size={18} weight="bold" class="owed-summary-row__chev" aria-hidden="true" />
  </button>

  <!-- Floating + button on phone above the bottom bar -->
  <button
    type="button"
    class="phone-fab money-phone-only"
    aria-label="Add expense"
    onclick={() => quickAddModal.openNew()}
  >
    <Plus size={24} weight="bold" aria-hidden="true" />
  </button>
</div>

<!-- Phone Filters Bottom Sheet -->
<Modal bind:open={filtersSheetOpen} title="Filters" variant="sheet" maxWidth="480px">
  <div class="sheet-stack">
    <Select
      id="money-filter-category-sheet"
      label="Category"
      options={categoryOptions}
      value={filterCategory}
      onchange={(next) => {
        filterCategory = next;
        applyFilters({ categoryId: next });
      }}
    />
    <Select
      id="money-filter-account-sheet"
      label="Account"
      options={accountOptions}
      value={filterAccount}
      onchange={(next) => {
        filterAccount = next;
        applyFilters({ accountId: next });
      }}
    />
    <Select
      id="money-filter-month-sheet"
      label="Month"
      options={monthOptions}
      value={filterMonth}
      onchange={(next) => {
        filterMonth = next;
        applyFilters({ month: next });
      }}
    />
    <Switch
      id="money-filter-details-sheet"
      label="Show notes & details"
      bind:checked={showDetails}
    />
    <div class="sheet-actions">
      <Button
        variant="secondary"
        onclick={() => {
          clearPhoneFilters();
          filtersSheetOpen = false;
        }}
      >
        Clear
      </Button>
      <Button variant="primary" onclick={() => (filtersSheetOpen = false)}>Done</Button>
    </div>
  </div>
</Modal>

<!-- Phone More Actions Sheet (Balance check + Import CSV) -->
<Modal bind:open={moreMenuOpen} title="More actions" variant="sheet" maxWidth="420px">
  <div class="sheet-stack">
    <Button
      variant="secondary"
      fullWidth
      onclick={() => {
        moreMenuOpen = false;
        balanceCheckModal.openModal();
      }}
    >
      <Scales size={18} weight="bold" aria-hidden="true" />
      <span>Balance check</span>
    </Button>
    <Button
      variant="secondary"
      fullWidth
      onclick={() => {
        moreMenuOpen = false;
        importModalOpen = true;
      }}
    >
      Import CSV
    </Button>
  </div>
</Modal>

<!-- Phone Owed & Owing Sheet -->
<Modal bind:open={owedSheetOpen} title="Owed & owing" variant="sheet" maxWidth="540px">
  <OwedAndOwingCard debts={data.debts} accounts={data.accounts} today={data.today} />
</Modal>

<!-- Phone Transaction Detail Bottom Sheet -->
<Modal
  open={detailSheetTx !== null}
  onOpenChange={(open) => {
    if (!open) detailSheetTx = null;
  }}
  title={detailSheetTx?.description ?? 'Entry'}
  variant="sheet"
  maxWidth="520px"
>
  {#if detailSheetTx}
    {@const tx = detailSheetTx}
    <div class="sheet-stack">
      <p
        class="detail-sheet__amount font-display tabular-nums"
        class:tx-amt--income={tx.type === 'income'}
      >
        <MoneyAmount
          cents={tx.signedAmountCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          showSign
          blurred={preferences.blurAmounts}
        />
      </p>

      <dl class="ledger-side-panel__meta">
        <div><dt>Date</dt><dd>{formatShortDate(tx.date, preferences.locale)}</dd></div>
        <div><dt>Account</dt><dd>{tx.accountName}</dd></div>
        <div><dt>Type</dt><dd>{tx.type}</dd></div>
        {#if tx.categoryName}
          <div><dt>Category</dt><dd>{tx.categoryName}</dd></div>
        {/if}
        {#if tx.notes}
          <div><dt>Notes</dt><dd>{tx.notes}</dd></div>
        {/if}
      </dl>

      {#if tx.splits && tx.splits.length > 0}
        <div class="detail-sheet__section">
          <p class="detail-sheet__label">Split parts</p>
          <div class="detail-sheet__splits">
            {#each tx.splits as sp (sp.id)}
              <div class="detail-sheet__split-row">
                <span>{sp.categoryName}{sp.note ? ` · ${sp.note}` : ''}</span>
                <strong class="tabular-nums">
                  <MoneyAmount
                    cents={sp.amountCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    blurred={preferences.blurAmounts}
                  />
                </strong>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      {#if tx.receipts && tx.receipts.length > 0}
        <div class="detail-sheet__section">
          <p class="detail-sheet__label">Receipt</p>
          {#each tx.receipts as rc (rc.id)}
            <img
              src={`/api/receipts/${rc.id}`}
              alt={`Receipt for ${tx.description}`}
              loading="lazy"
              class="detail-sheet__receipt"
            />
          {/each}
        </div>
      {/if}

      <div class="sheet-actions">
        {#if tx.type !== 'transfer' && tx.type !== 'adjustment'}
          <Button
            variant="secondary"
            onclick={() => {
              detailSheetTx = null;
              openEditFromRow(tx);
            }}
          >
            <PencilSimple size={16} weight="bold" aria-hidden="true" />
            <span>Edit</span>
          </Button>
        {/if}
        <Button
          variant="danger"
          onclick={() => {
            const target = tx;
            detailSheetTx = null;
            void removeTransaction(target);
          }}
        >
          <Trash size={16} weight="bold" aria-hidden="true" />
          <span>Delete</span>
        </Button>
      </div>
    </div>
  {/if}
</Modal>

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

  /* ============================================================================
   * Phone-first layout (< 768px) — desktop (>= 768px) stays unchanged
   * ============================================================================ */
  .money-phone-only {
    display: none;
  }

  .sheet-stack {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .sheet-actions {
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    padding-top: 6px;
  }

  .detail-sheet__amount {
    font-size: 2rem;
    line-height: 1.1;
  }

  .detail-sheet__section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .detail-sheet__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--muted);
  }

  .detail-sheet__splits {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .detail-sheet__split-row {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    font-size: 0.875rem;
  }

  .detail-sheet__receipt {
    width: 100%;
    max-height: 45dvh;
    object-fit: contain;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  @media (max-width: 767px) {
    .money-desktop-only {
      display: none !important;
    }

    .money-phone-only {
      display: flex;
    }

    .money-page {
      gap: 14px;
    }

    /* Compact phone header: title + ‹ Month › switcher + ⋯ menu */
    .phone-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .phone-head__left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }

    .phone-head__title {
      font-size: 1.5rem;
      line-height: 1.1;
      flex-shrink: 0;
    }

    .month-switcher {
      display: inline-flex;
      align-items: center;
      background-color: var(--card);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-pill);
      min-width: 0;
    }

    .month-switcher__btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--text);
      cursor: pointer;
      flex-shrink: 0;
    }

    .month-switcher__btn:disabled {
      opacity: 0.35;
      cursor: not-allowed;
    }

    .month-switcher__label {
      min-height: 44px;
      padding: 0 4px;
      border: 0;
      background: transparent;
      color: var(--text);
      font-size: 0.875rem;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
    }

    .phone-more-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border);
      background-color: var(--card);
      color: var(--text);
      cursor: pointer;
      flex-shrink: 0;
    }

    /* Horizontally scrollable snap strip <= 112px tall */
    .kpi-grid {
      display: flex;
      flex-wrap: nowrap;
      overflow-x: auto;
      scroll-snap-type: x mandatory;
      gap: 10px;
      padding-bottom: 2px;
      scrollbar-width: none;
    }

    .kpi-grid::-webkit-scrollbar {
      display: none;
    }

    .kpi-card {
      flex: 0 0 62%;
      min-width: 175px;
      max-height: 112px;
      padding: 14px 16px;
      gap: 4px;
      scroll-snap-align: start;
      border-radius: 20px;
    }

    .kpi-card__label {
      font-size: 0.8125rem;
    }

    .kpi-card__value {
      font-size: 1.5rem;
      line-height: 1.1;
    }

    .kpi-card__sub {
      font-size: 0.75rem;
    }

    .favorites-card {
      padding: 12px 14px;
      gap: 8px;
      border-radius: 20px;
    }

    .favorites-card__hint {
      display: none;
    }

    .ledger-card {
      padding: 14px;
      gap: 12px;
      border-radius: 22px;
    }

    /* Sticky phone filters */
    .phone-filters {
      position: sticky;
      top: 0;
      z-index: 15;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 4px 0 8px;
      background-color: var(--card);
    }

    .phone-filters__top {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .phone-filters__search {
      flex: 1;
      min-width: 0;
      min-height: 44px;
      padding: 0 14px;
      font-size: 1rem;
    }

    .phone-filter-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 44px;
      padding: 0 14px;
      border-radius: var(--radius-input);
      border: 1.5px solid var(--border);
      background-color: var(--raised);
      color: var(--text);
      font-size: 0.875rem;
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
      flex-shrink: 0;
    }

    .phone-filter-btn--active {
      border-color: var(--lime);
    }

    .filter-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: var(--radius-pill);
      background-color: var(--lime);
      color: var(--ink);
      font-size: 0.75rem;
      font-weight: 700;
    }

    /* Compact 64px rows under sticky date headers */
    .phone-tx-list {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .date-group {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .date-group__header {
      position: sticky;
      top: 106px;
      z-index: 5;
      padding: 4px 2px;
      background-color: var(--card);
      font-size: 0.8125rem;
      font-weight: 700;
      color: var(--muted);
    }

    .date-group__rows {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .tx-dot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border-subtle);
      color: var(--text);
      flex-shrink: 0;
    }

    .tx-dot--income {
      background-color: var(--lime);
      border-color: transparent;
      color: var(--ink);
    }

    .tx-dot--transfer {
      background-color: var(--sky);
      border-color: transparent;
      color: var(--ink);
    }

    .tx-dot__letter {
      font-size: 0.875rem;
      font-weight: 700;
    }

    .tx-mid {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }

    .tx-title-line {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .tx-name {
      font-size: 0.9375rem;
      font-weight: 600;
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }

    .tx-title-line :global(.tx-clip) {
      color: var(--muted);
      flex-shrink: 0;
    }

    .tx-split-chip {
      display: inline-flex;
      align-items: center;
      padding: 1px 7px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border);
      color: var(--sky-text);
      font-size: 0.75rem;
      font-weight: 600;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .tx-sub {
      font-size: 0.8125rem;
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tx-notes {
      font-size: 0.75rem;
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tx-amt {
      font-size: 0.9375rem;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
      text-align: end;
    }

    .tx-amt--income {
      color: var(--lime);
    }

    :global(:root[data-theme='light']) .tx-amt--income {
      color: var(--text);
    }

    /* Single tappable Owed & owing summary row */
    .owed-summary-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      min-height: 60px;
      padding: 14px 16px;
      border-radius: 20px;
      text-align: start;
      cursor: pointer;
    }

    .owed-summary-row__text {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }

    .owed-summary-row__title {
      font-size: 0.9375rem;
      font-weight: 600;
      color: var(--text);
    }

    .owed-summary-row__sub {
      font-size: 0.8125rem;
      color: var(--muted);
    }

    .owed-summary-row :global(.owed-summary-row__chev) {
      color: var(--muted);
      flex-shrink: 0;
    }

    /* Floating + FAB above bottom bar */
    .phone-fab {
      position: fixed;
      right: calc(16px + env(safe-area-inset-right, 0px));
      bottom: calc(82px + env(safe-area-inset-bottom, 0px));
      z-index: 55;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 56px;
      border: 0;
      border-radius: var(--radius-pill);
      background-color: var(--lime);
      color: var(--ink);
      cursor: pointer;
      transition: transform var(--dur-fast) var(--ease-out);
    }

    .phone-fab:active {
      transform: scale(0.94);
    }
  }
</style>
