<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import Plus from 'phosphor-svelte/lib/Plus';
  import SlidersHorizontal from 'phosphor-svelte/lib/SlidersHorizontal';
  import { onMount } from 'svelte';
  import { APP_NAME } from '#lib/config';
  import ForecastChart from '#lib/components/features/ForecastChart.svelte';
  import RollingSafeToSpend from '#lib/components/features/RollingSafeToSpend.svelte';
  import SafeToSpendModal from '#lib/components/features/SafeToSpendModal.svelte';
  import WeeklyCheckinModal from '#lib/components/features/WeeklyCheckinModal.svelte';
  import FavoritesWidget from '#lib/components/widgets/FavoritesWidget.svelte';
  import HomeCustomizePanel from '#lib/components/widgets/HomeCustomizePanel.svelte';
  import HomeGridEditor from '#lib/components/widgets/HomeGridEditor.svelte';
  import NetWorthWidget from '#lib/components/widgets/NetWorthWidget.svelte';
  import NoSpendStreakWidget from '#lib/components/widgets/NoSpendStreakWidget.svelte';
  import OwedOwingWidget from '#lib/components/widgets/OwedOwingWidget.svelte';
  import QuickAddWidget from '#lib/components/widgets/QuickAddWidget.svelte';
  import RecentTransactionsWidget from '#lib/components/widgets/RecentTransactionsWidget.svelte';
  import SubscriptionsTotalWidget from '#lib/components/widgets/SubscriptionsTotalWidget.svelte';
  import { Button, MoneyAmount, Progress, Switch, TickBar, showToast } from '#lib/components/ui';
  import { formatShortDate, parseIsoDate } from '#lib/domain/dates';
  import {
    migrateLegacyListToGrid,
    type HomeGridItem,
    type HomeGridLayoutV2
  } from '#lib/domain/home-grid';
  import type { HomeWidgetConfig, WidgetId } from '#lib/domain/home-widgets';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let breakdownOpen = $state(false);
  let checkinOpen = $state(false);
  let customizeOpen = $state(false);
  let gridEditMode = $state(false);
  let savingLayout = $state(false);
  let isPhoneViewport = $state(false);
  let isDesktopGridViewport = $state(true);
  let remindBeforeBills = $derived(data.remindBeforeBills);
  let dismissingLowPoint = $state(false);
  let forecastSectionEl = $state<HTMLElement | null>(null);

  onMount(() => {
    const mqPhone = window.matchMedia('(max-width: 960px)');
    const mqDesktopGrid = window.matchMedia('(min-width: 1024px)');
    isPhoneViewport = mqPhone.matches;
    isDesktopGridViewport = mqDesktopGrid.matches;
    const onPhoneChange = (e: MediaQueryListEvent) => {
      isPhoneViewport = e.matches;
    };
    const onGridChange = (e: MediaQueryListEvent) => {
      isDesktopGridViewport = e.matches;
      if (!e.matches) gridEditMode = false;
    };
    mqPhone.addEventListener('change', onPhoneChange);
    mqDesktopGrid.addEventListener('change', onGridChange);
    return () => {
      mqPhone.removeEventListener('change', onPhoneChange);
      mqDesktopGrid.removeEventListener('change', onGridChange);
    };
  });

  const activeLayout = $derived(isPhoneViewport ? data.homeLayoutMobile : data.homeLayoutDesktop);
  const isCustomActive = $derived(isPhoneViewport ? data.isCustomMobile : data.isCustomDesktop);
  const visibleCustomWidgets = $derived(activeLayout.filter((w) => w.visible));

  const hiddenWhenEmptyDesktop = $derived.by(() => {
    const s = new Set<WidgetId>();
    if (!showLowPoint) s.add('low-point-warning');
    if (data.activeLimitAlerts.length === 0) s.add('category-limits');
    if (!data.weeklyCheckin.due) s.add('weekly-checkin');
    if (data.comingUp.length === 0) s.add('upcoming-bills');
    if (data.topGoals.length === 0) s.add('goals');
    if (data.subscriptionsSummary.activeCount === 0 && data.subscriptionsSummary.monthlyCents === 0)
      s.add('subscriptions-total');
    if (data.owedSummary.owedToMeCents === 0 && data.owedSummary.iOweCents === 0)
      s.add('owed-owing');
    if (data.favorites.length === 0) s.add('favorites');
    return s;
  });

  const collapsedDesktopGridEmpty = $derived(
    data.homeGridDesktop.items
      .filter((it) => it.visible && isCollapsibleEmpty(it.id))
      .map((it) => EMPTY_WIDGET_LINKS[it.id])
      .filter((x): x is { label: string; href: string } => Boolean(x))
  );

  async function saveDesktopGrid(next: HomeGridLayoutV2) {
    savingLayout = true;
    try {
      const res = await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ homeLayoutDesktop: next })
      });
      if (res.ok) {
        gridEditMode = false;
        await invalidateAll();
        showToast('Home layout saved');
      }
    } finally {
      savingLayout = false;
    }
  }

  function isCollapsibleEmpty(id: string): boolean {
    if (id === 'upcoming-bills') return data.comingUp.length === 0;
    if (id === 'goals') return data.topGoals.length === 0;
    if (id === 'subscriptions-total')
      return data.subscriptionsSummary.activeCount === 0 && data.subscriptionsSummary.monthlyCents === 0;
    if (id === 'owed-owing')
      return data.owedSummary.owedToMeCents === 0 && data.owedSummary.iOweCents === 0;
    if (id === 'favorites') return data.favorites.length === 0;
    return false;
  }

  const EMPTY_WIDGET_LINKS: Record<string, { label: string; href: string }> = {
    'upcoming-bills': { label: 'Coming up', href: '/subs' },
    goals: { label: 'Goals', href: '/goals' },
    'subscriptions-total': { label: 'Subscriptions', href: '/subs' },
    'owed-owing': { label: 'Owed & owing', href: '/money' },
    favorites: { label: 'Favorites', href: '/money' }
  };

  const collapsedCustomEmpty = $derived(
    visibleCustomWidgets
      .filter((w) => isCollapsibleEmpty(w.id))
      .map((w) => EMPTY_WIDGET_LINKS[w.id])
      .filter((x): x is { label: string; href: string } => Boolean(x))
  );

  function isWidgetRendered(w: HomeWidgetConfig): boolean {
    if (w.id === 'low-point-warning') return showLowPoint;
    if (w.id === 'category-limits') return data.activeLimitAlerts.length > 0;
    if (w.id === 'weekly-checkin') return data.weeklyCheckin.due;
    if (isCollapsibleEmpty(w.id)) return false;
    return true;
  }

  const packedCustomWidgets = $derived.by(() => {
    const isWide =
      preferences.effectiveWidth === 'wide' || preferences.effectiveWidth === 'full';
    const baseSpan = (size: HomeWidgetConfig['size']): number => {
      if (size === 'lg') return isWide ? 8 : 12;
      if (size === 'md') return 6;
      return 4;
    };

    const rendered = visibleCustomWidgets.filter(isWidgetRendered);
    const rows: Array<Array<{ widget: HomeWidgetConfig; span: number }>> = [];
    let currentRow: Array<{ widget: HomeWidgetConfig; span: number }> = [];
    let currentSum = 0;

    for (const widget of rendered) {
      const span = baseSpan(widget.size);
      if (currentRow.length > 0 && currentSum + span > 12) {
        rows.push(currentRow);
        currentRow = [];
        currentSum = 0;
      }
      currentRow.push({ widget, span });
      currentSum += span;
    }
    if (currentRow.length > 0) rows.push(currentRow);

    // Expand every row cleanly to exact 12 columns so no row leaves dead right-side space
    const result: Array<{ widget: HomeWidgetConfig; span: number }> = [];
    for (const row of rows) {
      const sum = row.reduce((acc, item) => acc + item.span, 0);
      if (sum < 12) {
        let extra = 12 - sum;
        let idx = 0;
        while (extra > 0) {
          row[idx % row.length]!.span += 1;
          extra -= 1;
          idx += 1;
        }
      }
      result.push(...row);
    }
    return result;
  });

  const collapsedDefaultEmpty = $derived.by(() => {
    const out: Array<{ label: string; href: string }> = [];
    if (data.comingUp.length === 0) out.push({ label: 'Coming up', href: '/subs' });
    if (data.topGoals.length === 0) out.push({ label: 'Goals', href: '/goals' });
    return out;
  });

  async function saveHomeLayout(next: HomeWidgetConfig[]) {
    savingLayout = true;
    try {
      const payload = isPhoneViewport
        ? { homeLayoutMobile: next }
        : { homeLayoutDesktop: migrateLegacyListToGrid(next) };
      const res = await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        customizeOpen = false;
        gridEditMode = false;
        await invalidateAll();
        showToast('Home layout saved');
      }
    } finally {
      savingLayout = false;
    }
  }

  async function resetHomeLayout() {
    savingLayout = true;
    try {
      const payload = isPhoneViewport
        ? { homeLayoutMobile: null }
        : { homeLayoutDesktop: null };
      const res = await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        customizeOpen = false;
        gridEditMode = false;
        await invalidateAll();
        showToast('Home layout reset to default');
      }
    } finally {
      savingLayout = false;
    }
  }

  function handleCustomizeClick() {
    if (isDesktopGridViewport) {
      gridEditMode = !gridEditMode;
    } else {
      customizeOpen = true;
    }
  }

  const showLowPoint = $derived(data.lowPoint.isBelowComfort && !data.lowPoint.isDismissed);

  async function dismissLowPoint() {
    if (dismissingLowPoint) return;
    dismissingLowPoint = true;
    try {
      const res = await fetch('/api/planning/low-point-dismiss', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ dismissKey: data.lowPoint.dismissKey })
      });
      if (res.ok) {
        await invalidateAll();
        showToast('Low point warning dismissed until it changes');
      }
    } finally {
      dismissingLowPoint = false;
    }
  }

  function scrollToForecast() {
    forecastSectionEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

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
  <div class="home-header">
    <div>
      <h1 class="home__title home__title--desktop">{headlineDesktop}</h1>
      <h1 class="home__title home__title--mobile">{headlineMobile}</h1>
    </div>
    <Button
      variant={gridEditMode ? 'primary' : 'outline'}
      size="sm"
      onclick={handleCustomizeClick}
      ariaLabel="Customize Home"
    >
      <SlidersHorizontal size={16} weight="bold" aria-hidden="true" />
      <span>{gridEditMode ? 'Editing' : 'Customize'}</span>
    </Button>
  </div>

  {#snippet renderDesktopGridWidget(item: HomeGridItem)}
    {#if item.id === 'safe-to-spend'}
      <section
        class="peel-card hero-card"
        class:peel-card--lime={!isNegative}
        class:peel-card--coral={isNegative}
        aria-labelledby="hero-label-grid"
      >
        <button
          type="button"
          class="hero-tap"
          aria-label="Inspect Safe to spend breakdown"
          onclick={() => (breakdownOpen = true)}
        >
          <span id="hero-label-grid" class="hero-card__label">Safe to spend</span>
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
    {:else if item.id === 'low-point-warning'}
      <section class="peel-card low-point-card" aria-labelledby="low-point-heading-grid">
        <div class="low-point-banner">
          <p id="low-point-heading-grid" class="low-point-banner__amount font-display tabular-nums">
            <MoneyAmount
              cents={data.lowPoint.lowestBalanceCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
          </p>
          <p class="low-point-banner__sub">
            your lowest point, on {formatShortDate(data.lowPoint.lowestDate, preferences.locale)}
          </p>
        </div>
        <div class="low-point-actions">
          <Button variant="secondary" size="sm" onclick={scrollToForecast}>Show forecast</Button>
          <Button variant="text" size="sm" disabled={dismissingLowPoint} onclick={() => void dismissLowPoint()}>
            Dismiss
          </Button>
        </div>
      </section>
    {:else if item.id === 'month-forecast'}
      <section bind:this={forecastSectionEl} class="peel-card forecast-card" aria-labelledby="forecast-heading-grid">
        <div class="card-head">
          <h2 id="forecast-heading-grid">What’s next</h2>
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
        <ForecastChart points={data.forecast} />
      </section>
    {:else if item.id === 'upcoming-bills'}
      <section class="peel-card coming-card" aria-labelledby="coming-heading-grid">
        <div class="card-head">
          <h2 id="coming-heading-grid">Coming up</h2>
          <a href="/subs" class="muted-link">next 7 days</a>
        </div>
        {#if data.comingUp.length === 0}
          <p class="muted">Nothing due in the next 7 days.</p>
        {:else}
          <div class="coming-list">
            {#each data.comingUp.slice(0, Math.max(2, item.h)) as row (row.ruleId + row.originalDueDate)}
              {@const badge = dateBadgeParts(row.dueDate)}
              <a href="/subs" class="coming-row">
                <div class="coming-row__left">
                  <div class="date-badge">
                    <span class="date-badge__day tabular-nums">{badge.day}</span>
                    <span class="date-badge__mon">{badge.mon}</span>
                  </div>
                  <div>
                    <p class="coming-row__name">{row.name}</p>
                    <p class="coming-row__sub">{row.subtitle}</p>
                  </div>
                </div>
                <strong class="tabular-nums">
                  <MoneyAmount
                    cents={row.amountCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    blurred={preferences.blurAmounts}
                  />
                </strong>
              </a>
            {/each}
          </div>
        {/if}
      </section>
    {:else if item.id === 'spending-this-month'}
      <section class="peel-card month-card" aria-labelledby="month-heading-grid">
        <div class="card-head">
          <h2 id="month-heading-grid">{monthLabel}</h2>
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
      </section>
    {:else if item.id === 'goals'}
      <section class="peel-card goals-card" aria-labelledby="home-goals-heading-grid">
        <div class="card-head">
          <h2 id="home-goals-heading-grid">Goals</h2>
          <a href="/goals" class="muted-link">View all</a>
        </div>
        {#if data.topGoals.length === 0}
          <p class="muted">No goals yet.</p>
        {:else}
          <div class="goals-list">
            {#each data.topGoals.slice(0, Math.max(2, item.h)) as goal (goal.id)}
              <a href="/goals" class="goal-item">
                <div class="goal-item__head">
                  <span class="goal-item__name">{goal.name}</span>
                  <span class="muted tabular-nums">
                    <MoneyAmount cents={goal.savedCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                    of
                    <MoneyAmount cents={goal.targetCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                  </span>
                </div>
                <Progress value={goal.savedCents} max={goal.targetCents} label="{goal.name} progress" />
              </a>
            {/each}
          </div>
        {/if}
      </section>
    {:else if item.id === 'category-limits'}
      <section class="peel-card limits-home-card" aria-labelledby="home-limits-heading-grid">
        <div class="card-head">
          <h2 id="home-limits-heading-grid">Category limits</h2>
          <a href="/stats" class="muted-link">View in Stats</a>
        </div>
        {#if data.activeLimitAlerts.length === 0}
          <p class="muted">All category limits are under 80%.</p>
        {:else}
          <div class="limits-home-list">
            {#each data.activeLimitAlerts as lim (lim.categoryId)}
              <div class="limit-home-row">
                <div class="limit-home-row__head">
                  <strong>{lim.categoryName}</strong>
                  <span class="muted tabular-nums">
                    <MoneyAmount cents={lim.spentCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                    of
                    <MoneyAmount cents={lim.monthlyLimitCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                  </span>
                </div>
                <Progress value={Math.min(lim.spentCents, lim.monthlyLimitCents)} max={lim.monthlyLimitCents} tone={lim.status === 'over' ? 'coral' : 'lime'} label="{lim.categoryName} monthly limit" />
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {:else if item.id === 'weekly-checkin'}
      <section class="peel-card checkin-home-card" aria-labelledby="home-checkin-heading-grid">
        <div class="card-head">
          <div>
            <h2 id="home-checkin-heading-grid">Weekly check-in</h2>
            <p class="muted" style="font-size: 0.875rem; margin-top: 2px;">Review unpaid bills, balances, and the week ahead.</p>
          </div>
          <Button type="button" variant="primary" size="sm" onclick={() => (checkinOpen = true)}>Start</Button>
        </div>
      </section>
    {:else if item.id === 'no-spend-streak'}
      <NoSpendStreakWidget streak={data.noSpendStreak} />
    {:else if item.id === 'recent-transactions'}
      <RecentTransactionsWidget transactions={data.recentTransactions.slice(0, Math.max(3, item.h + 1))} />
    {:else if item.id === 'net-worth'}
      <NetWorthWidget {...data.netWorthSummary} />
    {:else if item.id === 'subscriptions-total'}
      <SubscriptionsTotalWidget {...data.subscriptionsSummary} />
    {:else if item.id === 'owed-owing'}
      <OwedOwingWidget {...data.owedSummary} />
    {:else if item.id === 'quick-add'}
      <QuickAddWidget />
    {:else if item.id === 'favorites'}
      <FavoritesWidget
        favorites={data.favorites}
        accounts={data.accounts}
        categories={data.categories}
        today={data.today}
      />
    {/if}
  {/snippet}

  {#if isDesktopGridViewport && (data.isCustomDesktop || gridEditMode)}
    <HomeGridEditor
      layout={data.homeGridDesktop}
      editing={gridEditMode}
      saving={savingLayout}
      enabledFeatures={data.enabledFeatures}
      hiddenWhenEmpty={hiddenWhenEmptyDesktop}
      collapsedEmptyLinks={collapsedDesktopGridEmpty}
      renderWidget={renderDesktopGridWidget}
      onSave={(next) => void saveDesktopGrid(next)}
      onCancel={() => (gridEditMode = false)}
      onReset={() => void resetHomeLayout()}
      onOpenWidgetList={() => (customizeOpen = true)}
    />
  {:else if isCustomActive}
    <div class="home-custom-grid">
      {#each packedCustomWidgets as { widget, span } (widget.id)}
        <div class="home-slot" style:--slot-span={span}>
        {#if widget.id === 'safe-to-spend'}
            <section
              class="peel-card hero-card"
              class:peel-card--lime={!isNegative}
              class:peel-card--coral={isNegative}
              aria-labelledby="hero-label-custom"
            >
              <button
                type="button"
                class="hero-tap"
                aria-label="Inspect Safe to spend breakdown"
                onclick={() => (breakdownOpen = true)}
              >
                <span id="hero-label-custom" class="hero-card__label">Safe to spend</span>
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
        {:else if widget.id === 'low-point-warning'}
            <section class="peel-card low-point-card" aria-labelledby="low-point-heading-custom">
              <div class="low-point-banner">
                <p id="low-point-heading-custom" class="low-point-banner__amount font-display tabular-nums">
                  <MoneyAmount
                    cents={data.lowPoint.lowestBalanceCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    blurred={preferences.blurAmounts}
                  />
                </p>
                <p class="low-point-banner__sub">
                  your lowest point, on {formatShortDate(data.lowPoint.lowestDate, preferences.locale)}
                </p>
              </div>
              <div class="low-point-actions">
                <Button variant="secondary" size="sm" onclick={scrollToForecast}>Show forecast</Button>
                <Button variant="text" size="sm" disabled={dismissingLowPoint} onclick={() => void dismissLowPoint()}>
                  Dismiss
                </Button>
              </div>
            </section>
        {:else if widget.id === 'month-forecast'}
            <section bind:this={forecastSectionEl} class="peel-card forecast-card" aria-labelledby="forecast-heading-custom">
              <div class="card-head">
                <h2 id="forecast-heading-custom">What’s next</h2>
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
              <ForecastChart points={data.forecast} />
            </section>
        {:else if widget.id === 'upcoming-bills'}
            <section class="peel-card coming-card" aria-labelledby="coming-heading-custom">
              <div class="card-head">
                <h2 id="coming-heading-custom">Coming up</h2>
                <a href="/subs" class="muted-link">next 7 days</a>
              </div>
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
                        <p class="coming-row__sub">{item.subtitle}</p>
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
            </section>
        {:else if widget.id === 'spending-this-month'}
            <section class="peel-card month-card" aria-labelledby="month-heading-custom">
              <div class="card-head">
                <h2 id="month-heading-custom">{monthLabel}</h2>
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
            </section>
        {:else if widget.id === 'goals'}
            <section class="peel-card goals-card" aria-labelledby="home-goals-heading-custom">
              <div class="card-head">
                <h2 id="home-goals-heading-custom">Goals</h2>
                <a href="/goals" class="muted-link">View all</a>
              </div>
              <div class="goals-list">
                {#each data.topGoals as goal (goal.id)}
                  <a href="/goals" class="goal-item">
                    <div class="goal-item__head">
                      <span class="goal-item__name">{goal.name}</span>
                      <span class="muted tabular-nums">
                        <MoneyAmount cents={goal.savedCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                        of
                        <MoneyAmount cents={goal.targetCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                      </span>
                    </div>
                    <Progress value={goal.savedCents} max={goal.targetCents} label="{goal.name} progress" />
                  </a>
                {/each}
              </div>
            </section>
        {:else if widget.id === 'category-limits'}
            <section class="peel-card limits-home-card" aria-labelledby="home-limits-heading-custom">
              <div class="card-head">
                <h2 id="home-limits-heading-custom">Category limits</h2>
                <a href="/stats" class="muted-link">View in Stats</a>
              </div>
              <div class="limits-home-list">
                {#each data.activeLimitAlerts as lim (lim.categoryId)}
                  <div class="limit-home-row">
                    <div class="limit-home-row__head">
                      <strong>{lim.categoryName}</strong>
                      <span class="muted tabular-nums">
                        <MoneyAmount cents={lim.spentCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                        of
                        <MoneyAmount cents={lim.monthlyLimitCents} currencyCode={preferences.currencyCode} locale={preferences.locale} hideWholeDecimals blurred={preferences.blurAmounts} />
                      </span>
                    </div>
                    <Progress value={Math.min(lim.spentCents, lim.monthlyLimitCents)} max={lim.monthlyLimitCents} tone={lim.status === 'over' ? 'coral' : 'lime'} label="{lim.categoryName} monthly limit" />
                  </div>
                {/each}
              </div>
            </section>
        {:else if widget.id === 'weekly-checkin'}
            <section class="peel-card checkin-home-card" aria-labelledby="home-checkin-heading-custom">
              <div class="card-head">
                <div>
                  <h2 id="home-checkin-heading-custom">Weekly check-in</h2>
                  <p class="muted" style="font-size: 0.875rem; margin-top: 2px;">Review unpaid bills, balances, and the week ahead.</p>
                </div>
                <Button type="button" variant="primary" size="sm" onclick={() => (checkinOpen = true)}>Start</Button>
              </div>
            </section>
        {:else if widget.id === 'no-spend-streak'}
            <NoSpendStreakWidget streak={data.noSpendStreak} />
        {:else if widget.id === 'recent-transactions'}
            <RecentTransactionsWidget transactions={data.recentTransactions} />
        {:else if widget.id === 'net-worth'}
            <NetWorthWidget {...data.netWorthSummary} />
        {:else if widget.id === 'subscriptions-total'}
            <SubscriptionsTotalWidget {...data.subscriptionsSummary} />
        {:else if widget.id === 'owed-owing'}
            <OwedOwingWidget {...data.owedSummary} />
        {:else if widget.id === 'quick-add'}
            <QuickAddWidget />
        {:else if widget.id === 'favorites'}
            <FavoritesWidget
              favorites={data.favorites}
              accounts={data.accounts}
              categories={data.categories}
              today={data.today}
            />
        {/if}
        </div>
      {/each}

      {#if collapsedCustomEmpty.length > 0}
        <div class="home-slot home-slot--full">
          <div class="peel-card nothing-yet-row" aria-label="Empty sections">
            <span class="nothing-yet-row__label">Nothing yet</span>
            <div class="nothing-yet-row__links">
              {#each collapsedCustomEmpty as item (item.label)}
                <a href={item.href} class="nothing-yet-chip">{item.label} →</a>
              {/each}
            </div>
          </div>
        </div>
      {/if}
    </div>
  {:else}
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

      {#if showLowPoint}
        <section class="peel-card low-point-card" aria-labelledby="low-point-heading">
          <div class="low-point-banner">
            <p id="low-point-heading" class="low-point-banner__amount font-display tabular-nums">
              <MoneyAmount
                cents={data.lowPoint.lowestBalanceCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                blurred={preferences.blurAmounts}
              />
            </p>
            <p class="low-point-banner__sub">
              your lowest point, on {formatShortDate(data.lowPoint.lowestDate, preferences.locale)}
            </p>
          </div>
          <p class="low-point-reason">
            {#if data.lowPoint.contributingBills.length > 0}
              {data.lowPoint.contributingBills.join(' and ')}
              {data.lowPoint.contributingBills.length === 1 ? 'lands' : 'land'} before your
              {formatShortDate(data.safeToSpend.payday.nextPaydayDate, preferences.locale)} pay.
            {:else}
              Projected balance falls below your
              <MoneyAmount
                cents={data.lowPoint.comfortCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
              comfort cushion.
            {/if}
          </p>
          <div class="low-point-actions">
            <Button variant="secondary" size="sm" onclick={scrollToForecast}>Show forecast</Button>
            <Button
              variant="text"
              size="sm"
              disabled={dismissingLowPoint}
              onclick={() => void dismissLowPoint()}
            >
              Dismiss
            </Button>
          </div>
        </section>
      {/if}

      <section
        bind:this={forecastSectionEl}
        class="peel-card forecast-card"
        aria-labelledby="forecast-heading"
      >
        <div class="card-head">
          <div>
            <h2 id="forecast-heading">What’s next</h2>
          </div>
          <div class="forecast-controls">
            <span class="muted">dashed = projected</span>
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
      {#if data.comingUp.length > 0}
        <section class="peel-card coming-card" aria-labelledby="coming-heading">
          <div class="card-head">
            <h2 id="coming-heading">Coming up</h2>
            <a href="/subs" class="muted-link">next 7 days</a>
          </div>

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

          <div class="coming-foot">
            <Switch
              id="home-remind-bills"
              label="Remind me before bills"
              checked={remindBeforeBills}
              onchange={(v) => void toggleBillReminders(v)}
            />
          </div>
        </section>
      {/if}

      {#if data.weeklyCheckin.due}
        <section class="peel-card checkin-home-card" aria-labelledby="home-checkin-heading">
          <div class="card-head">
            <div>
              <h2 id="home-checkin-heading">Weekly check-in</h2>
              <p class="muted" style="font-size: 0.875rem; margin-top: 2px;">
                Review unpaid bills, balances, and the week ahead.
              </p>
            </div>
            <Button type="button" variant="primary" size="sm" onclick={() => (checkinOpen = true)}>
              Start
            </Button>
          </div>
        </section>
      {/if}

      {#if data.activeLimitAlerts.length > 0}
        <section class="peel-card limits-home-card" aria-labelledby="home-limits-heading">
          <div class="card-head">
            <h2 id="home-limits-heading">Category limits</h2>
            <a href="/stats" class="muted-link">View in Stats</a>
          </div>
          <div class="limits-home-list">
            {#each data.activeLimitAlerts as lim (lim.categoryId)}
              <div class="limit-home-row">
                <div class="limit-home-row__head">
                  <strong>{lim.categoryName}</strong>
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
                  <p class="limit-home-over">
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
            {#if preferences.themePreset === 'mono'}
              <span class="muted">(solid)</span>
            {:else if preferences.accentColor === 'lime'}
              <span class="muted">(lime)</span>
            {/if}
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
            {#if preferences.themePreset === 'mono'}
              <span class="muted">(grey)</span>
            {:else}
              <span class="muted">(sky)</span>
            {/if}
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

      {#if data.topGoals.length > 0}
        <section class="peel-card goals-card" aria-labelledby="home-goals-heading">
          <div class="card-head">
            <h2 id="home-goals-heading">Goals</h2>
            <a href="/goals" class="muted-link">View all</a>
          </div>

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
        </section>
      {/if}

      {#if collapsedDefaultEmpty.length > 0}
        <div class="peel-card nothing-yet-row" aria-label="Empty sections">
          <span class="nothing-yet-row__label">Nothing yet</span>
          <div class="nothing-yet-row__links">
            {#each collapsedDefaultEmpty as item (item.label)}
              <a href={item.href} class="nothing-yet-chip">{item.label} →</a>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  </div>
  {/if}
</div>

<SafeToSpendModal bind:open={breakdownOpen} breakdown={data.safeToSpend} />
<WeeklyCheckinModal bind:open={checkinOpen} checkin={data.weeklyCheckin} today={data.today} />
<HomeCustomizePanel
  bind:open={customizeOpen}
  targetLabel={isPhoneViewport ? 'Phone' : 'Desktop'}
  items={activeLayout}
  saving={savingLayout}
  onSave={(next) => void saveHomeLayout(next)}
  onReset={() => void resetHomeLayout()}
  onClose={() => (customizeOpen = false)}
/>

<style>
  .home {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .home-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .home__title--mobile {
    display: none;
  }

  .home-custom-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 20px;
    align-items: stretch;
  }

  .home-slot {
    grid-column: span var(--slot-span, 12);
  }

  .home-slot > :global(.peel-card) {
    height: 100%;
  }

  .home-slot--full {
    grid-column: 1 / -1;
  }

  .nothing-yet-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    padding: 14px 20px;
  }

  .nothing-yet-row__label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .nothing-yet-row__links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .nothing-yet-chip {
    display: inline-flex;
    align-items: center;
    padding: 5px 12px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    border: 1px solid var(--border-subtle);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text);
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  .nothing-yet-chip:hover {
    background-color: var(--raised-hover);
  }

  @media (max-width: 960px) {
    .home-custom-grid {
      grid-template-columns: 1fr;
    }
    .home-slot,
    .home-slot--full {
      grid-column: span 1 !important;
    }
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
  .goals-card,
  .low-point-card,
  .limits-home-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .low-point-banner {
    background-color: var(--coral);
    color: var(--ink);
    border-radius: 22px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .low-point-banner__amount {
    font-size: 2.35rem;
    line-height: 1.1;
  }

  .low-point-banner__sub {
    font-size: 0.9375rem;
  }

  .low-point-reason {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .low-point-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
  }

  .limits-home-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .limit-home-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .limit-home-row__head {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    font-size: 0.9375rem;
  }

  .limit-home-over {
    font-size: 0.875rem;
    color: var(--coral-text);
    font-weight: 500;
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
