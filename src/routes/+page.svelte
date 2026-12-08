<script lang="ts">
  import { goto } from '$app/navigation';
  import Plus from 'phosphor-svelte/lib/Plus';
  import { APP_NAME } from '#lib/config';
  import ForecastChart from '#lib/components/features/ForecastChart.svelte';
  import RollingSafeToSpend from '#lib/components/features/RollingSafeToSpend.svelte';
  import SafeToSpendModal from '#lib/components/features/SafeToSpendModal.svelte';
  import { Button, MoneyAmount, Progress, Switch, TickBar, showToast } from '#lib/components/ui';
  import { formatShortDate, parseIsoDate } from '#lib/domain/dates';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let breakdownOpen = $state(false);
  let remindBeforeBills = $derived(data.remindBeforeBills);

  const isNegative = $derived(data.safeToSpend.safeToSpendCents < 0);

  const headlineDesktop = $derived(
    isNegative
      ? 'Short before payday.'
      : data.safeToSpend.safeToSpendCents === 0 && data.summary.inThisMonthCents === 0
        ? "Know what's coming."
        : "You're good till payday."
  );

  const headlineMobile = $derived(isNegative ? 'Watch out.' : "You're good.");

  const monthLabel = $derived.by(() => {
    const [y, m] = data.currentMonth.split('-').map((n) => Number.parseInt(n, 10)) as [
      number,
      number
    ];
    return new Intl.DateTimeFormat(preferences.locale, {
      month: 'long',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(y, m - 1, 15)));
  });

  // Month tick bar ratios: Spent (lime), Bills due (sky), Free (empty)
  const tickStats = $derived.by(() => {
    const spent = Math.max(0, data.summary.spentCents);
    const bills = Math.max(0, data.safeToSpend.unpaidBillsCents);
    const free = Math.max(0, data.safeToSpend.safeToSpendCents);
    const denom = Math.max(data.summary.inThisMonthCents, spent + bills + free, 1);
    return {
      spent,
      bills,
      free,
      limeRatio: spent / denom,
      skyRatio: bills / denom
    };
  });

  const horizons = [1, 3, 6, 12] as const;

  function dateBadgeParts(iso: string) {
    const { year, month, day } = parseIsoDate(iso);
    const mon = new Intl.DateTimeFormat(preferences.locale, {
      month: 'short',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
    return { day, mon };
  }

  async function toggleBillReminders(checked: boolean) {
    remindBeforeBills = checked;
    const fd = new FormData();
    fd.set('enabled', checked ? 'true' : 'false');
    await fetch('?/toggleReminders', { method: 'POST', body: fd });
    showToast(checked ? 'Bill reminders on' : 'Bill reminders off');
  }
</script>

<svelte:head>
  <title>Home | {APP_NAME}</title>
</svelte:head>

<div class="home">
  <h1 class="home__title home__title--desktop">{headlineDesktop}</h1>
  <h1 class="home__title home__title--mobile">{headlineMobile}</h1>

  <div class="home-grid">
    <!-- Left Column: Hero Safe to Spend + What's Next Forecast -->
    <div class="home-col">
      <section
        class="peel-card hero-card"
        class:peel-card--lime={!isNegative}
        class:peel-card--coral={isNegative}
        aria-labelledby="hero-label"
      >
        <button
          type="button"
          class="hero-tap"
          aria-label="Inspect Safe to spend breakdown"
          onclick={() => (breakdownOpen = true)}
        >
          <span id="hero-label" class="hero-card__label">Safe to spend</span>
          <span class="hero-card__amount">
            <RollingSafeToSpend
              cents={data.safeToSpend.safeToSpendCents}
              currencyCode={preferences.currencyCode}
              blurred={preferences.blurAmounts}
            />
          </span>
          <span class="hero-card__sub">
            {data.safeToSpend.payday.daysUntilPayday}
            {data.safeToSpend.payday.daysUntilPayday === 1 ? 'day' : 'days'} until payday, about
            <MoneyAmount
              cents={data.safeToSpend.dailyAllowanceCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
            a day
          </span>
        </button>

        <div class="hero-card__actions">
          <Button variant="ink" onclick={() => quickAddModal.openNew()}>
            <Plus size={18} weight="bold" aria-hidden="true" />
            <span>Add expense</span>
          </Button>
          <span class="hero-whatif">
            <Button href="/what-if" variant="ink-outline">What if I buy…</Button>
          </span>
        </div>
      </section>

      <section class="peel-card forecast-card" aria-labelledby="forecast-heading">
        <div class="card-head">
          <div>
            <h2 id="forecast-heading">What’s next</h2>
          </div>
          <div class="forecast-controls">
            <span class="muted">striped = forecast</span>
            <div class="horizon-pills" role="group" aria-label="Forecast range">
              {#each horizons as m (m)}
                <button
                  type="button"
                  class="horizon-btn"
                  class:horizon-btn--active={data.horizonMonths === m}
                  aria-pressed={data.horizonMonths === m}
                  onclick={() => void goto(`/?months=${m}`, { reset: false, replace: true })}
                >
                  {m}m
                </button>
              {/each}
            </div>
          </div>
        </div>

        <ForecastChart points={data.forecast} />
      </section>
    </div>

    <!-- Right Column: Coming up + Month TickBar + Goals -->
    <div class="home-col">
      <section class="peel-card coming-card" aria-labelledby="coming-heading">
        <div class="card-head">
          <h2 id="coming-heading">Coming up</h2>
          <a href="/subs" class="muted-link">next 7 days</a>
        </div>

        {#if data.comingUp.length === 0}
          <p class="empty-copy">Nothing due in the next 7 days.</p>
        {:else}
          <div class="coming-list">
            {#each data.comingUp as item (item.ruleId + item.originalDueDate)}
              {@const badge = dateBadgeParts(item.dueDate)}
              <a href="/subs" class="coming-row">
                <div class="coming-row__left">
                  <div class="date-badge">
                    <span class="date-badge__day tabular-nums">{badge.day}</span>
                    <span class="date-badge__mon">{badge.mon}</span>
                  </div>
                  <div>
                    <p class="coming-row__name">{item.name}</p>
                    <p class="coming-row__sub">
                      {item.cancelByDate
                        ? `Cancel by ${formatShortDate(item.cancelByDate, preferences.locale)}`
                        : item.subtitle}
                    </p>
                  </div>
                </div>
                <strong class="tabular-nums">
                  <MoneyAmount
                    cents={item.amountCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    blurred={preferences.blurAmounts}
                  />
                </strong>
              </a>
            {/each}
          </div>
        {/if}

        <div class="coming-foot">
          <Switch
            id="home-remind-bills"
            label="Remind me before bills"
            checked={remindBeforeBills}
            onchange={(v) => void toggleBillReminders(v)}
          />
        </div>
      </section>

      <section class="peel-card month-card" aria-labelledby="month-heading">
        <div class="card-head">
          <h2 id="month-heading">{monthLabel}</h2>
          <span class="muted tabular-nums">
            <MoneyAmount
              cents={data.summary.inThisMonthCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
            in
          </span>
        </div>

        <TickBar
          limeRatio={tickStats.limeRatio}
          skyRatio={tickStats.skyRatio}
          ariaLabel="{monthLabel}: spent, bills due, and free money"
        />

        <div class="tick-legend">
          <span>
            <strong>Spent</strong>
            <MoneyAmount
              cents={tickStats.spent}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
            <span class="muted">(lime)</span>
          </span>
          <span>
            <strong class="sky-label">Bills due</strong>
            <MoneyAmount
              cents={tickStats.bills}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
            <span class="muted">(sky)</span>
          </span>
          <span>
            <strong>Free</strong>
            <MoneyAmount
              cents={tickStats.free}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
          </span>
        </div>
      </section>

      <section class="peel-card goals-card" aria-labelledby="home-goals-heading">
        <div class="card-head">
          <h2 id="home-goals-heading">Goals</h2>
          <a href="/goals" class="muted-link">View all</a>
        </div>

        {#if data.topGoals.length === 0}
          <p class="empty-copy">
            No goals yet. <a href="/goals" class="inline-link">Pick something to save for</a>.
          </p>
        {:else}
          <div class="goals-list">
            {#each data.topGoals as goal (goal.id)}
              <a href="/goals" class="goal-item">
                <div class="goal-item__head">
                  <span class="goal-item__name">{goal.name}</span>
                  <span class="muted tabular-nums">
                    <MoneyAmount
                      cents={goal.savedCents}
                      currencyCode={preferences.currencyCode}
                      locale={preferences.locale}
                      hideWholeDecimals
                      blurred={preferences.blurAmounts}
                    />
                    of
                    <MoneyAmount
                      cents={goal.targetCents}
                      currencyCode={preferences.currencyCode}
                      locale={preferences.locale}
                      hideWholeDecimals
                      blurred={preferences.blurAmounts}
                    />
                  </span>
                </div>
                <Progress value={goal.savedCents} max={goal.targetCents} label="{goal.name} progress" />
              </a>
            {/each}
          </div>
        {/if}
      </section>
    </div>
  </div>
</div>

<SafeToSpendModal bind:open={breakdownOpen} breakdown={data.safeToSpend} />

<style>
  .home {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .home__title--mobile {
    display: none;
  }

  .home-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 20px;
    align-items: start;
  }

  .home-col {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .hero-card {
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 32px;
  }

  .hero-tap {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: start;
    cursor: pointer;
    border-radius: 16px;
  }

  .hero-card__label {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .hero-card__sub {
    font-size: 0.9375rem;
    opacity: 0.9;
  }

  .hero-card__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .forecast-card,
  .coming-card,
  .month-card,
  .goals-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .forecast-controls {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .horizon-pills {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
  }

  .horizon-btn {
    min-width: 34px;
    min-height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
  }

  .horizon-btn--active {
    background-color: var(--lime);
    color: var(--ink);
  }

  .muted,
  .muted-link {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .muted-link:hover {
    color: var(--text);
  }

  .inline-link {
    color: var(--sky-text);
    font-weight: 600;
  }

  .empty-copy {
    font-size: 0.9375rem;
    color: var(--muted);
  }

  .coming-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .coming-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .coming-row:hover {
    background-color: var(--raised-hover);
  }

  .coming-row__left {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .date-badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 32px;
    line-height: 1.1;
  }

  .date-badge__day {
    font-size: 1rem;
    font-weight: 600;
  }

  .date-badge__mon {
    font-size: 0.75rem;
    color: var(--muted);
  }

  .coming-row__name {
    font-weight: 600;
    font-size: 0.9375rem;
  }

  .coming-row__sub {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .coming-foot {
    padding-top: 2px;
  }

  .tick-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    font-size: 0.8125rem;
    color: var(--text);
  }

  .sky-label {
    color: var(--sky-text);
  }

  .goals-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .goal-item {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .goal-item__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .goal-item__name {
    font-weight: 600;
    font-size: 0.9375rem;
  }

  @media (max-width: 860px) {
    .home-grid {
      grid-template-columns: 1fr;
    }

    .home-col {
      display: contents;
    }

    .hero-card {
      order: 1;
      padding: 24px;
    }

    .coming-card {
      order: 2;
    }

    .month-card {
      order: 3;
    }

    .forecast-card {
      order: 4;
    }

    .goals-card {
      order: 5;
    }
  }

  @media (max-width: 767px) {
    .home__title--desktop,
    .hero-whatif {
      display: none;
    }

    .home__title--mobile {
      display: block;
    }
  }
</style>
