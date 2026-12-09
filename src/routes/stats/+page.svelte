<script lang="ts">
  import { goto } from '$app/navigation';
  import { APP_NAME } from '#lib/config';
  import MonthlyRecapCard from '#lib/components/features/MonthlyRecapCard.svelte';
  import MonthlySpendingChart from '#lib/components/features/MonthlySpendingChart.svelte';
  import NoSpendStreakCard from '#lib/components/features/NoSpendStreakCard.svelte';
  import { Button, MoneyAmount, Progress, SegmentedControl } from '#lib/components/ui';
  import type { StatsPeriod } from '#lib/server/queries/stats';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const periodSegments = [
    { value: 'month', label: 'Month' },
    { value: '3months', label: '3 months' },
    { value: 'year', label: 'Year' }
  ] as const;

  const totalPeriodCents = $derived(Math.max(1, data.stats.totalSpentCents));

  function switchPeriod(next: StatsPeriod) {
    void goto(next === 'month' ? '/stats' : `/stats?period=${next}`, {
      reset: false,
      replace: true
    });
  }
</script>

<svelte:head>
  <title>Stats | {APP_NAME}</title>
</svelte:head>

<div class="stats-page">
  <div class="page-head">
    <h1>Where it went</h1>
    <div class="head-controls">
      <SegmentedControl
        ariaLabel="Stats time range"
        options={periodSegments}
        value={data.stats.period}
        onchange={switchPeriod}
      />
      <Button href="/api/export/csv" variant="secondary">Export</Button>
    </div>
  </div>

  <!-- Main 2-column row -->
  <div class="stats-main">
    <section class="peel-card chart-card" aria-labelledby="by-month-heading">
      <div class="card-head">
        <h2 id="by-month-heading">Spending by month</h2>
        <span class="muted">{data.stats.periodLabel} so far</span>
      </div>
      <MonthlySpendingChart bars={data.stats.monthlyBars} />
    </section>

    <section class="peel-card cats-card" aria-labelledby="cats-heading">
      <div class="card-head">
        <h2 id="cats-heading">{data.stats.periodLabel}</h2>
        <span class="muted tabular-nums">
          <MoneyAmount
            cents={data.stats.totalSpentCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            hideWholeDecimals
            blurred={preferences.blurAmounts}
          />
        </span>
      </div>

      {#if data.stats.categories.length === 0}
        <p class="muted">No expenses recorded in this period yet.</p>
      {:else}
        <div class="cat-list">
          {#each data.stats.categories as cat (cat.name)}
            <div class="cat-row">
              <div class="cat-row__head">
                <span class="cat-name">{cat.name}</span>
                <span class="muted tabular-nums">
                  <MoneyAmount
                    cents={cat.spentCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    hideWholeDecimals
                    blurred={preferences.blurAmounts}
                  />
                </span>
              </div>
              <Progress value={cat.spentCents} max={totalPeriodCents} label="{cat.name} spending" />
            </div>
          {/each}
        </div>
      {/if}
    </section>
  </div>

  <!-- Bottom 3 KPI cards -->
  <div class="kpi-grid">
    <section class="peel-card kpi-card" aria-label="Biggest category">
      <p class="muted">Biggest category</p>
      <p class="kpi-value font-display">{data.stats.biggestCategory?.name ?? '—'}</p>
      <p class="muted">
        {#if data.stats.biggestCategory}
          <MoneyAmount
            cents={data.stats.biggestCategory.spentCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            hideWholeDecimals
            blurred={preferences.blurAmounts}
          />
          this period
        {:else}
          No spending yet
        {/if}
      </p>
    </section>

    <section class="peel-card kpi-card" aria-label="Average per day">
      <p class="muted">Average per day</p>
      <p class="kpi-value font-display">
        <MoneyAmount
          cents={data.stats.averagePerDayCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          hideWholeDecimals
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="muted">over {data.stats.daysElapsed} {data.stats.daysElapsed === 1 ? 'day' : 'days'}</p>
    </section>

    <section class="peel-card kpi-card" aria-label="Subscriptions">
      <p class="muted">Subscriptions</p>
      <p class="kpi-value font-display">
        <MoneyAmount
          cents={data.stats.subscriptionsMonthlyCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="muted">per month</p>
    </section>
  </div>

  <!-- Monthly category limits card (only shows categories that have limits set) -->
  {#if data.categoryLimits.length > 0}
    <section class="peel-card limits-card" aria-labelledby="stats-limits-heading">
      <div class="card-head">
        <h2 id="stats-limits-heading">Category limits</h2>
        <Button href="/settings/money?highlight=categories" variant="secondary" size="sm">Edit limits</Button>
      </div>

      <div class="cat-list">
        {#each data.categoryLimits as lim (lim.categoryId)}
          <div class="cat-row">
            <div class="cat-row__head">
              <span class="cat-name">{lim.categoryName}</span>
              <span class="muted tabular-nums">
                <MoneyAmount
                  cents={lim.spentCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  hideWholeDecimals
                  blurred={preferences.blurAmounts}
                />
                of
                <MoneyAmount
                  cents={lim.monthlyLimitCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  hideWholeDecimals
                  blurred={preferences.blurAmounts}
                />
              </span>
            </div>
            <Progress
              value={Math.min(lim.spentCents, lim.monthlyLimitCents)}
              max={lim.monthlyLimitCents}
              tone={lim.status === 'over' ? 'coral' : 'lime'}
              label="{lim.categoryName} monthly limit"
            />
            {#if lim.status === 'over'}
              <p class="limit-over">
                {lim.categoryName} is
                <MoneyAmount
                  cents={lim.overByCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  hideWholeDecimals
                  blurred={preferences.blurAmounts}
                />
                over.
              </p>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <div class="extras-grid" class:extras-grid--single={!data.showNoSpendStreaks}>
    <MonthlyRecapCard recap={data.recap} showNoSpendStreaks={data.showNoSpendStreaks} />
    {#if data.showNoSpendStreaks}
      <NoSpendStreakCard enabled={data.showNoSpendStreaks} streak={data.streak} />
    {/if}
  </div>
</div>

<style>
  .stats-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .extras-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    align-items: stretch;
  }

  .extras-grid--single {
    grid-template-columns: 1fr;
  }

  @media (max-width: 760px) {
    .extras-grid {
      grid-template-columns: 1fr;
    }
  }

  .limits-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .limit-over {
    font-size: 0.875rem;
    color: var(--coral-text);
    font-weight: 500;
  }

  .page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .head-controls {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .stats-main {
    display: grid;
    grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
    gap: 20px;
    align-items: stretch;
  }

  @media (min-width: 961px) {
    :global(:root[data-width='wide']) .stats-main,
    :global(:root[data-width='full']) .stats-main {
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
      gap: 24px;
    }
  }

  .chart-card,
  .cats-card {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .cat-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .cat-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .cat-row__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .cat-name {
    font-weight: 600;
    font-size: 0.9375rem;
  }

  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }

  .kpi-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .kpi-value {
    font-size: clamp(1.85rem, 3vw, 2.4rem);
    line-height: 1.08;
  }

  .muted {
    font-size: 0.875rem;
    color: var(--muted);
  }

  @media (max-width: 900px) {
    .stats-main,
    .kpi-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
