<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import Check from 'phosphor-svelte/lib/Check';
  import { APP_NAME } from '#lib/config';
  import { Button, Chip, MoneyAmount, showToast } from '#lib/components/ui';
  import { formatIsoDate, formatShortDate } from '#lib/domain/dates';
  import type { RecurringOccurrence } from '#lib/domain/recurrence';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const monthTitle = $derived(
    new Intl.DateTimeFormat(preferences.locale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(data.year, data.month - 1, 15)))
  );

  const byDate = $derived.by(() => {
    const map = new Map<string, RecurringOccurrence[]>();
    for (const occ of data.occurrences) {
      const list = map.get(occ.effectiveDueDate) ?? [];
      list.push(occ);
      map.set(occ.effectiveDueDate, list);
    }
    return map;
  });

  const days = $derived(
    Array.from({ length: data.daysInMonth }, (_, i) => {
      const day = i + 1;
      const iso = formatIsoDate(data.year, data.month, day);
      return { day, iso, items: byDate.get(iso) ?? [] };
    })
  );

  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

  async function markPaid(occ: RecurringOccurrence) {
    const res = await fetch(`/api/recurring/${occ.ruleId}/mark-paid`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        originalDueDate: occ.originalDueDate,
        paidDate: data.today
      })
    });
    if (res.ok) {
      await invalidateAll();
      showToast(`Marked ${occ.ruleName} paid`);
    }
  }
</script>

<svelte:head>
  <title>Bill calendar | {APP_NAME}</title>
</svelte:head>

<div class="cal-page">
  <div class="page-head">
    <div>
      <h1>Bill calendar</h1>
      <p class="muted">{monthTitle}</p>
    </div>

    <div class="cal-controls">
      <Button href="/calendar?month={data.prevMonth}" variant="secondary" ariaLabel="Previous month">
        <CaretLeft size={18} weight="bold" aria-hidden="true" />
      </Button>
      <Button href="/calendar" variant="outline" size="sm">Today</Button>
      <Button href="/calendar?month={data.nextMonth}" variant="secondary" ariaLabel="Next month">
        <CaretRight size={18} weight="bold" aria-hidden="true" />
      </Button>
      <Button href="/subs" variant="primary" size="sm">Manage subs</Button>
    </div>
  </div>

  <!-- Desktop Calendar Grid -->
  <section class="peel-card cal-grid-card" aria-label="Monthly bill calendar">
    <div class="cal-weekdays" aria-hidden="true">
      {#each weekdays as wd (wd)}
        <span>{wd}</span>
      {/each}
    </div>

    <div class="cal-grid">
      {#each Array.from({ length: data.leadingEmpty }) as _, i (i)}
        <div class="cal-cell cal-cell--empty" aria-hidden="true"></div>
      {/each}

      {#each days as cell (cell.iso)}
        {@const isToday = cell.iso === data.today}
        <div class="cal-cell" class:cal-cell--today={isToday}>
          <span class="cal-day">{cell.day}</span>
          <div class="cal-events">
            {#each cell.items as occ (occ.ruleId + occ.originalDueDate)}
              <div
                class="cal-pill"
                class:cal-pill--income={occ.kind === 'income'}
                class:cal-pill--paid={occ.isPaid}
                class:cal-pill--overdue={occ.isOverdue}
              >
                <span class="cal-pill__name">{occ.ruleName}</span>
                <span class="cal-pill__amt">
                  <MoneyAmount
                    cents={occ.amountCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    hideWholeDecimals
                    blurred={preferences.blurAmounts}
                  />
                </span>
              </div>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  </section>

  <!-- Chronological list (also primary view on phones) -->
  <section class="peel-card agenda-card" aria-label="Bills and paydays this month">
    <h2>Scheduled in {monthTitle}</h2>

    {#if data.occurrences.length === 0}
      <p class="muted">No scheduled bills, subscriptions, or paydays this month.</p>
    {:else}
      <div class="agenda-list">
        {#each data.occurrences as occ (occ.ruleId + occ.originalDueDate)}
          <div class="agenda-row">
            <div class="agenda-left">
              <span class="agenda-date">
                {formatShortDate(occ.effectiveDueDate, preferences.locale)}
              </span>
              <div>
                <p class="agenda-name">{occ.ruleName}</p>
                <div class="agenda-chips">
                  {#if occ.isPaid}
                    <Chip tone="neutral">Paid</Chip>
                  {:else if occ.isOverdue}
                    <Chip tone="coral">Overdue</Chip>
                  {:else if occ.kind === 'income'}
                    <Chip tone="lime">{occ.isMainPayday ? 'Payday' : 'Income'}</Chip>
                  {:else}
                    <Chip tone="sky">Upcoming</Chip>
                  {/if}
                </div>
              </div>
            </div>

            <div class="agenda-right">
              <strong class="tabular-nums">
                <MoneyAmount
                  cents={occ.kind === 'income' ? occ.amountCents : -occ.amountCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  showSign
                  blurred={preferences.blurAmounts}
                />
              </strong>

              {#if !occ.isPaid}
                <Button variant="secondary" size="sm" onclick={() => void markPaid(occ)}>
                  <Check size={15} weight="bold" aria-hidden="true" />
                  <span>{occ.kind === 'income' ? 'Received' : 'Mark paid'}</span>
                </Button>
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </section>
</div>

<style>
  .cal-page {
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

  .cal-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .muted {
    color: var(--muted);
    font-size: 0.9375rem;
  }

  .cal-weekdays {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 10px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--muted);
    text-align: center;
  }

  .cal-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 8px;
  }

  .cal-cell {
    min-height: 92px;
    padding: 8px;
    border-radius: 14px;
    background-color: var(--raised);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cal-cell--empty {
    background-color: transparent;
  }

  .cal-cell--today {
    outline: 2px solid var(--lime);
  }

  .cal-day {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--muted);
  }

  .cal-events {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .cal-pill {
    display: flex;
    justify-content: space-between;
    gap: 4px;
    padding: 3px 7px;
    border-radius: 8px;
    background-color: var(--sky);
    color: var(--ink);
    font-size: 0.75rem;
    font-weight: 600;
  }

  .cal-pill--income {
    background-color: var(--lime);
  }

  .cal-pill--overdue {
    background-color: var(--coral);
  }

  .cal-pill--paid {
    opacity: 0.5;
    text-decoration: line-through;
  }

  .cal-pill__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .agenda-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .agenda-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .agenda-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    flex-wrap: wrap;
  }

  .agenda-left {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .agenda-date {
    min-width: 56px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--muted);
  }

  .agenda-name {
    font-weight: 600;
  }

  .agenda-chips {
    margin-top: 4px;
  }

  .agenda-right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  @media (max-width: 767px) {
    .cal-grid-card {
      display: none;
    }
  }
</style>
