<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import CalendarBlank from 'phosphor-svelte/lib/CalendarBlank';
  import Check from 'phosphor-svelte/lib/Check';
  import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { APP_NAME } from '#lib/config';
  import {
    Button,
    Chip,
    EmptyState,
    Field,
    Modal,
    MoneyAmount,
    Progress,
    SegmentedControl,
    Select,
    Switch,
    Table,
    showToast
  } from '#lib/components/ui';
  import { diffDays, formatShortDate } from '#lib/domain/dates';
  import type { RecurrenceFrequency, RecurringKind, RecurringStatus } from '#lib/domain/recurrence';
  import type { SpottedSubscription } from '#lib/domain/subscription-spotting';
  import type { EnrichedRecurringRule } from '#lib/server/queries/recurring';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { ActionData, PageData } from './$types';

  interface Props {
    data: PageData;
    form: ActionData;
  }

  let { data, form }: Props = $props();

  let kindFilter = $state<'all' | 'subscription' | 'bill' | 'income'>('all');
  let modalOpen = $state(false);
  let editing = $state<EnrichedRecurringRule | null>(null);
  let historyModalRule = $state<EnrichedRecurringRule | null>(null);
  let moveModalRule = $state<EnrichedRecurringRule | null>(null);
  let moveDate = $state('');
  let cushionConfirmRule = $state<EnrichedRecurringRule | null>(null);
  let cushionBusyId = $state<string | null>(null);
  let phoneSheetRule = $state<EnrichedRecurringRule | null>(null);

  const cushionEligibleRules = $derived(
    data.rules.filter(
      (r) =>
        r.kind !== 'income' &&
        (r.status === 'active' || r.status === 'trial') &&
        (r.frequency === 'quarterly' || r.frequency === 'yearly')
    )
  );

  // Form fields
  let name = $state('');
  let kind = $state<RecurringKind>('subscription');
  let isMainPayday = $state(false);
  let amount = $state('');
  let frequency = $state<RecurrenceFrequency>('monthly');
  let anchorDate = $state('');
  let trackFromDate = $state('');
  let endDate = $state('');
  let accountId = $state('');
  let categoryId = $state('');
  let status = $state<RecurringStatus>('active');
  let trialEndsOn = $state('');
  let cancelByDate = $state('');
  let autoPost = $state(false);

  // Reminders live in Settings -> Notifications

  const filterSegments = [
    { value: 'all', label: 'All' },
    { value: 'subscription', label: 'Subscriptions' },
    { value: 'bill', label: 'Bills' },
    { value: 'income', label: 'Income' }
  ] as const;

  const kindOptions = [
    { value: 'subscription', label: 'Subscription' },
    { value: 'bill', label: 'Bill' },
    { value: 'income', label: 'Recurring income' }
  ] as const;

  const freqOptions = [
    { value: 'weekly', label: 'Weekly' },
    { value: 'biweekly', label: 'Every 2 weeks' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'quarterly', label: 'Quarterly' },
    { value: 'yearly', label: 'Yearly' }
  ] as const;

  const statusOptions = [
    { value: 'active', label: 'Active' },
    { value: 'trial', label: 'Free trial' },
    { value: 'paused', label: 'Paused' },
    { value: 'cancelled', label: 'Cancelled' }
  ] as const;

  const accountOptions = $derived(data.accounts.map((a) => ({ value: a.id, label: a.name })));
  const categoryOptions = $derived([
    { value: '', label: 'None' },
    ...data.categories
      .filter((c) => c.kind === (kind === 'income' ? 'income' : 'expense'))
      .map((c) => ({ value: c.id, label: c.name }))
  ]);

  const filteredRules = $derived(
    kindFilter === 'all' ? data.rules : data.rules.filter((r) => r.kind === kindFilter)
  );

  // Highlight card: urgent cancel-by, trial ending, or next upcoming renewal
  const highlightRule = $derived.by(() => {
    const cancelSoon = data.rules.find(
      (r) => r.cancelByDate && diffDays(r.cancelByDate, data.today) >= 0 && r.status !== 'cancelled'
    );
    if (cancelSoon) return { mode: 'cancel' as const, rule: cancelSoon };

    const trialSoon = data.rules.find(
      (r) => r.trialEndsOn && diffDays(r.trialEndsOn, data.today) >= 0 && r.status === 'trial'
    );
    if (trialSoon) return { mode: 'trial' as const, rule: trialSoon };

    const nextExp = data.rules.find(
      (r) => r.kind !== 'income' && r.nextOccurrence && r.status === 'active'
    );
    if (nextExp) return { mode: 'next' as const, rule: nextExp };

    return null;
  });

  let showDetails = $state(false);

  const accountNameMap = $derived(new Map(data.accounts.map((a) => [a.id, a.name])));

  const tableColumns = $derived(
    showDetails
      ? ([
          { key: 'name', label: 'Name' },
          { key: 'next', label: 'Next charge' },
          { key: 'repeats', label: 'Repeats' },
          { key: 'trackFrom', label: 'Track from' },
          { key: 'account', label: 'Account' },
          { key: 'status', label: 'Status' },
          { key: 'price', label: 'Price', align: 'right' as const },
          { key: 'actions', label: '', align: 'right' as const }
        ] as const)
      : ([
          { key: 'name', label: 'Name' },
          { key: 'next', label: 'Next charge' },
          { key: 'repeats', label: 'Repeats' },
          { key: 'status', label: 'Status' },
          { key: 'price', label: 'Price', align: 'right' as const },
          { key: 'actions', label: '', align: 'right' as const }
        ] as const)
  );

  function openNew(defaultKind: RecurringKind = 'subscription') {
    editing = null;
    name = '';
    kind = defaultKind;
    isMainPayday = false;
    amount = '';
    frequency = 'monthly';
    anchorDate = data.today;
    trackFromDate = data.today;
    endDate = '';
    accountId = data.accounts[0]?.id ?? '';
    categoryId = '';
    status = 'active';
    trialEndsOn = '';
    cancelByDate = '';
    autoPost = false;
    modalOpen = true;
  }

  function openEdit(r: EnrichedRecurringRule) {
    editing = r;
    name = r.name;
    kind = r.kind;
    isMainPayday = r.isMainPayday;
    amount = (r.amountCents / 100).toFixed(2);
    frequency = r.frequency;
    anchorDate = r.anchorDate;
    trackFromDate = r.trackFromDate;
    endDate = r.endDate ?? '';
    accountId = r.accountId;
    categoryId = r.categoryId ?? '';
    status = r.status;
    trialEndsOn = r.trialEndsOn ?? '';
    cancelByDate = r.cancelByDate ?? '';
    autoPost = r.autoPost;
    modalOpen = true;
  }

  function freqLabel(f: RecurrenceFrequency): string {
    switch (f) {
      case 'weekly':
        return 'Weekly';
      case 'biweekly':
        return 'Biweekly';
      case 'monthly':
        return 'Monthly';
      case 'quarterly':
        return 'Quarterly';
      case 'yearly':
        return 'Yearly';
    }
  }

  function statusBadge(r: EnrichedRecurringRule): {
    label: string;
    tone: 'neutral' | 'lime' | 'sky' | 'coral';
  } {
    if (r.isMainPayday) return { label: 'Main payday', tone: 'lime' };
    if (r.latestPriceIncrease) return { label: 'Price went up', tone: 'coral' };
    if (r.nextOccurrence?.isOverdue) return { label: 'Overdue', tone: 'coral' };
    if (r.status === 'trial' && r.trialEndsOn) {
      const days = diffDays(r.trialEndsOn, data.today);
      return {
        label: days <= 0 ? 'Trial ends today' : `Trial · ${days}d left`,
        tone: 'sky'
      };
    }
    if (r.cancelByDate) {
      const days = diffDays(r.cancelByDate, data.today);
      if (days >= 0 && days <= 10) return { label: 'Cancel window', tone: 'sky' };
    }
    if (r.nextOccurrence) {
      const days = diffDays(r.nextOccurrence.effectiveDueDate, data.today);
      if (days === 0) return { label: 'Due today', tone: 'sky' };
      if (days === 1) return { label: 'Tomorrow', tone: 'sky' };
    }
    if (r.status === 'paused') return { label: 'Paused', tone: 'neutral' };
    if (r.status === 'cancelled') return { label: 'Cancelled', tone: 'neutral' };
    return { label: 'Active', tone: 'neutral' };
  }

  async function markPaid(r: EnrichedRecurringRule) {
    if (!r.nextOccurrence) return;
    const res = await fetch(`/api/recurring/${r.id}/mark-paid`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        originalDueDate: r.nextOccurrence.originalDueDate,
        paidDate: data.today
      })
    });
    if (res.ok) {
      await invalidateAll();
      showToast(`Marked ${r.name} paid`);
    }
  }

  function openTrackSpotted(s: SpottedSubscription) {
    editing = null;
    name = s.displayName;
    kind = 'subscription';
    isMainPayday = false;
    amount = (s.suggestedAmountCents / 100).toFixed(2);
    frequency = 'monthly';
    anchorDate = s.lastDate;
    trackFromDate = data.today;
    endDate = '';
    accountId = s.lastAccountId || (data.accounts[0]?.id ?? '');
    categoryId = s.lastCategoryId ?? '';
    status = 'active';
    trialEndsOn = '';
    cancelByDate = '';
    autoPost = false;
    modalOpen = true;
  }

  async function dismissSpotted(normalizedName: string) {
    const res = await fetch('/api/planning/spotted-dismiss', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ normalizedName })
    });
    if (res.ok) {
      await invalidateAll();
      showToast('Dismissed suggestion');
    }
  }

  async function setCushion(rule: EnrichedRecurringRule, enabled: boolean) {
    if (cushionBusyId) return;
    cushionBusyId = rule.id;
    try {
      const res = await fetch(`/api/recurring/${rule.id}/cushion`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      if (res.ok) {
        cushionConfirmRule = null;
        await invalidateAll();
        showToast(
          enabled
            ? `Reserving cushion for ${rule.name}`
            : `Bill cushion off for ${rule.name}`
        );
      } else {
        showToast('Could not update bill cushion');
      }
    } finally {
      cushionBusyId = null;
    }
  }

  function handleCushionToggle(rule: EnrichedRecurringRule, nextChecked: boolean) {
    if (nextChecked) {
      cushionConfirmRule = rule;
    } else {
      void setCushion(rule, false);
    }
  }

  async function moveSingleDate(event: SubmitEvent) {
    event.preventDefault();
    if (!moveModalRule?.nextOccurrence || !moveDate) return;
    const res = await fetch(`/api/recurring/${moveModalRule.id}/override`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        originalDueDate: moveModalRule.nextOccurrence.originalDueDate,
        action: 'reschedule',
        rescheduledDate: moveDate
      })
    });
    if (res.ok) {
      moveModalRule = null;
      await invalidateAll();
      showToast('Occurrence date moved');
    }
  }
</script>

<svelte:head>
  <title>Subs & Bills | {APP_NAME}</title>
</svelte:head>

<div class="subs-page">
  <div class="page-head">
    <h1>Your subscriptions</h1>
    <div class="page-head__actions">
      <Button href="/calendar" variant="secondary">
        <CalendarBlank size={18} weight="bold" aria-hidden="true" />
        <span>Bill calendar</span>
      </Button>
      <Button variant="primary" onclick={() => openNew('subscription')}>
        <Plus size={18} weight="bold" aria-hidden="true" />
        <span>Add subscription</span>
      </Button>
    </div>
  </div>

  <!-- 3 KPI Cards -->
  <div class="kpi-grid">
    <section class="peel-card kpi-card" aria-label="Monthly recurring total">
      <p class="kpi-label">Per month</p>
      <p class="kpi-value font-display">
        <MoneyAmount
          cents={data.stats.monthlyTotalCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="kpi-sub">{data.stats.activeCount} active</p>
    </section>

    <section class="peel-card kpi-card" aria-label="Yearly recurring total">
      <p class="kpi-label">Per year</p>
      <p class="kpi-value font-display">
        <MoneyAmount
          cents={data.stats.yearlyTotalCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="kpi-sub">if nothing changes</p>
    </section>

    <section class="peel-card peel-card--lime kpi-card" aria-label="Upcoming deadline">
      {#if highlightRule?.mode === 'cancel'}
        <p class="kpi-label kpi-label--ink">
          Cancel by {formatShortDate(highlightRule.rule.cancelByDate!, preferences.locale)}
        </p>
        <p class="kpi-value font-display">{highlightRule.rule.name}</p>
        <p class="kpi-sub kpi-sub--ink">
          renews
          {#if highlightRule.rule.nextOccurrence}
            {formatShortDate(highlightRule.rule.nextOccurrence.effectiveDueDate, preferences.locale)}
          {/if}
          at
          <MoneyAmount
            cents={highlightRule.rule.amountCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
        </p>
      {:else if highlightRule?.mode === 'trial'}
        <p class="kpi-label kpi-label--ink">
          Trial ends {formatShortDate(highlightRule.rule.trialEndsOn!, preferences.locale)}
        </p>
        <p class="kpi-value font-display">{highlightRule.rule.name}</p>
        <p class="kpi-sub kpi-sub--ink">
          {Math.max(0, diffDays(highlightRule.rule.trialEndsOn!, data.today))} days remaining
        </p>
      {:else if highlightRule?.mode === 'next'}
        <p class="kpi-label kpi-label--ink">Next charge</p>
        <p class="kpi-value font-display">{highlightRule.rule.name}</p>
        <p class="kpi-sub kpi-sub--ink">
          {formatShortDate(highlightRule.rule.nextOccurrence!.effectiveDueDate, preferences.locale)} ·
          <MoneyAmount
            cents={highlightRule.rule.amountCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
        </p>
      {:else}
        <p class="kpi-label kpi-label--ink">Payday & bills</p>
        <p class="kpi-value font-display">All clear</p>
        <p class="kpi-sub kpi-sub--ink">Add bills, subs, or your main payday</p>
      {/if}
    </section>
  </div>

  <!-- Recurring table -->
  <section class="peel-card list-card" aria-label="Recurring items">
    <div class="list-head">
      <SegmentedControl
        ariaLabel="Filter recurring type"
        options={filterSegments}
        bind:value={kindFilter}
      />
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <Button
          variant={showDetails ? 'primary' : 'outline'}
          size="sm"
          ariaPressed={showDetails}
          onclick={() => (showDetails = !showDetails)}
        >
          {showDetails ? 'Details: On' : 'Details'}
        </Button>
        <Button variant="outline" size="sm" onclick={() => openNew('income')}>
          + Add paycheck / payday
        </Button>
      </div>
    </div>

    {#if filteredRules.length === 0}
      <EmptyState
        title="Nothing repeating yet"
        description="Track subscriptions, bills, free trials, and your main payday here."
      >
        {#snippet action()}
          <Button variant="primary" onclick={() => openNew('subscription')}>+ Add subscription</Button>
        {/snippet}
      </EmptyState>
    {:else}
      <!-- Phone compact 64px rows (< 768px) -->
      <div class="subs-phone-list subs-phone-only" aria-label="Subscriptions and bills">
        {#each filteredRules as rule (rule.id)}
          {@const badge = statusBadge(rule)}
          <button
            type="button"
            class="compact-row"
            onclick={() => (phoneSheetRule = rule)}
          >
            <span
              class="compact-row__dot"
              class:compact-row__dot--lime={rule.kind === 'income' || badge.tone === 'lime'}
              class:compact-row__dot--coral={badge.tone === 'coral'}
              class:compact-row__dot--sky={badge.tone === 'sky'}
              aria-hidden="true"
            >
              {rule.name.slice(0, 1).toUpperCase()}
            </span>
            <span class="compact-row__mid">
              <span class="compact-row__name">{rule.name}</span>
              <span class="compact-row__sub">
                {#if rule.nextOccurrence}
                  {formatShortDate(rule.nextOccurrence.effectiveDueDate, preferences.locale)}
                {:else}
                  No upcoming date
                {/if}
                · {freqLabel(rule.frequency)}
                {#if badge.label !== 'Active'}
                  · {badge.label}
                {/if}
              </span>
            </span>
            <span
              class="compact-row__amt tabular-nums"
              class:compact-row__amt--income={rule.kind === 'income'}
            >
              <MoneyAmount
                cents={rule.kind === 'income' ? rule.amountCents : -rule.amountCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                showSign={rule.kind === 'income'}
                blurred={preferences.blurAmounts}
              />
            </span>
          </button>
        {/each}
      </div>

      <!-- Desktop table (>= 768px unchanged) -->
      <div class="subs-desktop-only">
      <Table caption="Subscriptions, bills, and recurring income" columns={tableColumns}>
        {#each filteredRules as rule (rule.id)}
          {@const badge = statusBadge(rule)}
          {@const history = data.historyByRule[rule.id] ?? []}
          <tr>
            <th scope="row" data-label="Name" class="cell-name">
              <span>{rule.name}</span>
              {#if rule.autoPost}
                <span class="mini-tag">Auto</span>
              {/if}
            </th>
            <td data-label="Next charge" class="cell-muted">
              {#if rule.nextOccurrence}
                {formatShortDate(rule.nextOccurrence.effectiveDueDate, preferences.locale)}
                {#if rule.nextOccurrence.isRescheduled}
                  <span class="mini-tag">moved</span>
                {/if}
              {:else}
                —
              {/if}
            </td>
            <td data-label="Repeats" class="cell-muted">{freqLabel(rule.frequency)}</td>
            {#if showDetails}
              <td data-label="Track from" class="cell-muted">
                {formatShortDate(rule.trackFromDate, preferences.locale)}
              </td>
              <td data-label="Account" class="cell-muted">
                {accountNameMap.get(rule.accountId) ?? '—'}
              </td>
            {/if}
            <td data-label="Status">
              <Chip tone={badge.tone}>{badge.label}</Chip>
            </td>
            <td
              data-label="Price"
              class="cell-price"
              class:cell-price--income={rule.kind === 'income'}
            >
              <MoneyAmount
                cents={rule.kind === 'income' ? rule.amountCents : rule.amountCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                showSign={rule.kind === 'income'}
                blurred={preferences.blurAmounts}
              />
            </td>
            <td class="cell-actions">
              <div class="row-actions">
                {#if rule.nextOccurrence && !rule.nextOccurrence.isPaid && (rule.status === 'active' || rule.status === 'trial')}
                  <Button
                    variant="secondary"
                    size="sm"
                    onclick={() => void markPaid(rule)}
                    ariaLabel="Mark {rule.name} paid"
                  >
                    <Check size={15} weight="bold" aria-hidden="true" />
                    <span>{rule.kind === 'income' ? 'Received' : 'Mark paid'}</span>
                  </Button>
                {/if}

                {#if rule.nextOccurrence}
                  <button
                    type="button"
                    class="icon-btn"
                    title="Move next date"
                    aria-label="Move next date for {rule.name}"
                    onclick={() => {
                      moveModalRule = rule;
                      moveDate = rule.nextOccurrence?.effectiveDueDate ?? data.today;
                    }}
                  >
                    <CalendarBlank size={16} weight="bold" aria-hidden="true" />
                  </button>
                {/if}

                {#if history.length > 0}
                  <button
                    type="button"
                    class="icon-btn"
                    title="Price history"
                    aria-label="Price history for {rule.name}"
                    onclick={() => (historyModalRule = rule)}
                  >
                    <ClockCounterClockwise size={16} weight="bold" aria-hidden="true" />
                  </button>
                {/if}

                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Edit {rule.name}"
                  onclick={() => openEdit(rule)}
                >
                  <PencilSimple size={16} weight="bold" aria-hidden="true" />
                </button>

                <form
                  method="POST"
                  action="?/deleteRule"
                  use:enhance={() => {
                    return async ({ result, update }) => {
                      await update();
                      if (result.type === 'success') showToast(`${rule.name} removed`);
                    };
                  }}
                >
                  <input type="hidden" name="id" value={rule.id} />
                  <button type="submit" class="icon-btn icon-btn--danger" aria-label="Delete {rule.name}">
                    <Trash size={16} weight="bold" aria-hidden="true" />
                  </button>
                </form>
              </div>
            </td>
          </tr>
        {/each}
      </Table>
      </div>
    {/if}
  </section>

  <!-- Spotted recurring subscriptions (suggest only; remembers dismissals) -->
  {#if data.spottedSubscriptions.length > 0}
    <section class="peel-card spotted-card" aria-labelledby="spotted-heading">
      <h2 id="spotted-heading">Spotted a subscription</h2>
      <div class="spotted-list">
        {#each data.spottedSubscriptions as sub (sub.normalizedName)}
          <div class="spotted-item">
            <p class="spotted-item__text">
              You paid <strong>“{sub.displayName}”</strong>
              <MoneyAmount
                cents={sub.suggestedAmountCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                blurred={preferences.blurAmounts}
              />
              {sub.occurrencesCount} months in a row.
            </p>
            <div class="spotted-item__actions">
              <Button variant="primary" size="sm" onclick={() => openTrackSpotted(sub)}>
                Track it
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onclick={() => void dismissSpotted(sub.normalizedName)}
              >
                Not a subscription
              </Button>
            </div>
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <!-- Yearly & quarterly bill cushion (optional, starts switched off) -->
  {#if cushionEligibleRules.length > 0}
    <section class="peel-card cushion-card" aria-labelledby="cushion-heading">
      <div class="card-head">
        <h2 id="cushion-heading">Yearly & quarterly bill cushion</h2>
        <span class="muted">Virtual reserve, no transfers</span>
      </div>

      <div class="cushion-list">
        {#each cushionEligibleRules as rule (rule.id)}
          {@const activeCushion = rule.cushion}
          {@const preview = rule.cushionPreviewIfEnabled}
          <div class="cushion-item">
            <div class="cushion-summary-row">
              <span class="cushion-summary-row__title">
                {rule.name},
                <MoneyAmount
                  cents={rule.amountCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  hideWholeDecimals
                  blurred={preferences.blurAmounts}
                />
                {#if rule.nextOccurrence}
                  due {formatShortDate(rule.nextOccurrence.effectiveDueDate, preferences.locale)}
                {/if}
              </span>
              <span class="muted tabular-nums">
                {#if activeCushion && !activeCushion.isDueThisCycle}
                  <MoneyAmount
                    cents={activeCushion.sharePerCycleCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    blurred={preferences.blurAmounts}
                  />
                  / cycle
                {:else if activeCushion?.isDueThisCycle}
                  Due this cycle (full bill in Safe to spend)
                {:else if preview && !preview.isDueThisCycle}
                  <MoneyAmount
                    cents={preview.sharePerCycleCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    blurred={preferences.blurAmounts}
                  />
                  / cycle
                {:else}
                  {rule.frequency}
                {/if}
              </span>
            </div>

            {#if activeCushion && !activeCushion.isDueThisCycle}
              <div class="cushion-progress">
                <div class="cushion-progress__head">
                  <span>Set aside</span>
                  <span class="muted tabular-nums">
                    <MoneyAmount
                      cents={activeCushion.reservedNowCents}
                      currencyCode={preferences.currencyCode}
                      locale={preferences.locale}
                      hideWholeDecimals
                      blurred={preferences.blurAmounts}
                    />
                    of
                    <MoneyAmount
                      cents={activeCushion.billAmountCents}
                      currencyCode={preferences.currencyCode}
                      locale={preferences.locale}
                      hideWholeDecimals
                      blurred={preferences.blurAmounts}
                    />
                  </span>
                </div>
                <Progress
                  value={activeCushion.reservedNowCents}
                  max={activeCushion.billAmountCents}
                  tone="sky"
                  label="{rule.name} cushion progress"
                />
              </div>
            {/if}

            <Switch
              id="cushion-{rule.id}"
              label="Reserve it from safe to spend"
              checked={Boolean(rule.cushionEnabled)}
              disabled={cushionBusyId === rule.id}
              onchange={(next) => handleCushionToggle(rule, next)}
            />
          </div>
        {/each}
      </div>
    </section>
  {/if}

  <!-- Reminders shortcut -->
  <section class="peel-card reminders-link-card" aria-labelledby="reminders-heading">
    <div class="reminders-link-card__text">
      <h2 id="reminders-heading">Reminders</h2>
      <p class="muted">
        {#if data.reminders.notifyBillReminders}
          Bill alerts are on ({data.reminders.remindBeforeDays} days before).
        {:else}
          Bill and price-change alerts are managed in Settings.
        {/if}
      </p>
    </div>
    <Button href="/settings/notifications" variant="secondary" size="sm">
      Settings → Notifications
    </Button>
  </section>
  <!-- Floating + button on phone above bottom bar -->
  <button
    type="button"
    class="subs-phone-fab subs-phone-only"
    aria-label="Add subscription"
    onclick={() => openNew('subscription')}
  >
    <Plus size={24} weight="bold" aria-hidden="true" />
  </button>
</div>

<!-- Phone Recurring Detail Bottom Sheet -->
<Modal
  open={phoneSheetRule !== null}
  onOpenChange={(open) => {
    if (!open) phoneSheetRule = null;
  }}
  title={phoneSheetRule?.name ?? 'Recurring'}
  variant="sheet"
  maxWidth="480px"
>
  {#if phoneSheetRule}
    {@const rule = phoneSheetRule}
    {@const badge = statusBadge(rule)}
    {@const history = data.historyByRule[rule.id] ?? []}
    <div class="subs-sheet">
      <p class="subs-sheet__amt font-display tabular-nums">
        <MoneyAmount
          cents={rule.kind === 'income' ? rule.amountCents : -rule.amountCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          showSign={rule.kind === 'income'}
          blurred={preferences.blurAmounts}
        />
      </p>
      <div class="subs-sheet__meta">
        <span>{freqLabel(rule.frequency)}</span>
        <span>·</span>
        <span>{badge.label}</span>
        {#if rule.nextOccurrence}
          <span>·</span>
          <span>Next {formatShortDate(rule.nextOccurrence.effectiveDueDate, preferences.locale)}</span>
        {/if}
      </div>

      <div class="subs-sheet__actions">
        {#if rule.nextOccurrence}
          <Button
            variant="primary"
            fullWidth
            onclick={() => {
              const target = rule;
              phoneSheetRule = null;
              void markPaid(target);
            }}
          >
            <Check size={16} weight="bold" aria-hidden="true" />
            <span>{rule.kind === 'income' ? 'Mark received' : 'Mark paid'}</span>
          </Button>
          <Button
            variant="secondary"
            fullWidth
            onclick={() => {
              const target = rule;
              phoneSheetRule = null;
              moveModalRule = target;
              moveDate = target.nextOccurrence?.effectiveDueDate ?? data.today;
            }}
          >
            <CalendarBlank size={16} weight="bold" aria-hidden="true" />
            <span>Move date</span>
          </Button>
        {/if}

        {#if history.length > 0}
          <Button
            variant="secondary"
            fullWidth
            onclick={() => {
              const target = rule;
              phoneSheetRule = null;
              historyModalRule = target;
            }}
          >
            <ClockCounterClockwise size={16} weight="bold" aria-hidden="true" />
            <span>Price history</span>
          </Button>
        {/if}

        <Button
          variant="secondary"
          fullWidth
          onclick={() => {
            const target = rule;
            phoneSheetRule = null;
            openEdit(target);
          }}
        >
          <PencilSimple size={16} weight="bold" aria-hidden="true" />
          <span>Edit</span>
        </Button>

        <form
          method="POST"
          action="?/deleteRule"
          use:enhance={() => {
            return async ({ result, update }) => {
              await update();
              if (result.type === 'success') {
                phoneSheetRule = null;
                showToast('Recurring item removed');
              }
            };
          }}
        >
          <input type="hidden" name="id" value={rule.id} />
          <Button type="submit" variant="danger" fullWidth>
            <Trash size={16} weight="bold" aria-hidden="true" />
            <span>Delete</span>
          </Button>
        </form>
      </div>
    </div>
  {/if}
</Modal>
<Modal
  open={cushionConfirmRule !== null}
  onOpenChange={(open) => {
    if (!open) cushionConfirmRule = null;
  }}
  title={cushionConfirmRule ? `Reserve for ${cushionConfirmRule.name}?` : 'Reserve bill cushion?'}
  maxWidth="440px"
>
  {#if cushionConfirmRule}
    {@const preview = cushionConfirmRule.cushionPreviewIfEnabled}
    <div class="modal-form">
      {#if preview && !preview.isDueThisCycle}
        <p class="muted">
          Enabling this virtual cushion now will reserve
          <strong>
            <MoneyAmount
              cents={preview.reservedNowCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
          </strong>
          from Safe to spend today (about
          <MoneyAmount
            cents={preview.sharePerCycleCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
          per pay cycle across {preview.totalCycles} cycles until
          {formatShortDate(preview.nextDueDate, preferences.locale)}).
        </p>
        <p class="muted">
          No bank transfer is created. In the cycle when the bill is due, only the full bill is
          deducted — never both.
        </p>
      {:else}
        <p class="muted">
          This bill is already due in the current pay cycle, so the full amount is already counted in
          Safe to spend. Enabling the cushion takes €0 extra today and begins reserving after this
          payment.
        </p>
      {/if}

      <div class="modal-actions">
        <Button
          variant="primary"
          disabled={cushionBusyId === cushionConfirmRule.id}
          onclick={() => void setCushion(cushionConfirmRule!, true)}
        >
          {cushionBusyId === cushionConfirmRule.id ? 'Saving…' : 'Confirm reserve'}
        </Button>
        <Button variant="secondary" onclick={() => (cushionConfirmRule = null)}>Cancel</Button>
      </div>
    </div>
  {/if}
</Modal>

<!-- Add/Edit Recurring Modal -->
<Modal
  bind:open={modalOpen}
  title={editing ? `Edit ${editing.name}` : 'Add recurring item'}
  maxWidth="540px"
>
  <form
    method="POST"
    action={editing ? '?/updateRule' : '?/createRule'}
    class="modal-form"
    use:enhance={() => {
      return async ({ result, update }) => {
        await update();
        if (result.type === 'success') {
          modalOpen = false;
          showToast(editing ? 'Recurring item updated' : 'Recurring item added');
        }
      };
    }}
  >
    {#if editing}
      <input type="hidden" name="id" value={editing.id} />
    {/if}

    <div class="two-col">
      <Select id="rec-kind" name="kind" label="Type" options={kindOptions} bind:value={kind} />
      <Select
        id="rec-freq"
        name="frequency"
        label="Repeats"
        options={freqOptions}
        bind:value={frequency}
      />
    </div>

    <div class="two-col">
      <Field id="rec-name" name="name" label="Name" bind:value={name} placeholder="e.g. Gym" required />
      <Field
        id="rec-amount"
        name="amount"
        label="Amount"
        bind:value={amount}
        placeholder="29.00"
        inputmode="decimal"
        required
      />
    </div>

    {#if kind === 'income'}
      <Switch
        id="rec-main-payday"
        name="isMainPayday"
        label="Use as my main payday"
        description="Safe to spend counts down to this paycheck."
        bind:checked={isMainPayday}
      />
    {/if}

    <div class="two-col">
      <Field
        id="rec-anchor"
        name="anchorDate"
        type="date"
        label="Start date (billing day)"
        hint="Sets the billing day, e.g. the 31st."
        bind:value={anchorDate}
        required
      />
      <Field
        id="rec-track-from"
        name="trackFromDate"
        type="date"
        label="Track from"
        hint="Defaults to today. Set earlier for a bill you still owe."
        bind:value={trackFromDate}
        required
      />
    </div>

    <div class="two-col">
      <Select
        id="rec-account"
        name="accountId"
        label="Account"
        options={accountOptions}
        bind:value={accountId}
      />
      <Select
        id="rec-category"
        name="categoryId"
        label="Category"
        options={categoryOptions}
        bind:value={categoryId}
      />
    </div>

    <div class="two-col">
      <Select id="rec-status" name="status" label="Status" options={statusOptions} bind:value={status} />
      <Field
        id="rec-end"
        name="endDate"
        type="date"
        label="End date (optional)"
        bind:value={endDate}
      />
    </div>

    {#if kind !== 'income'}
      <div class="two-col">
        <Field
          id="rec-cancel"
          name="cancelByDate"
          type="date"
          label="Cancel-by date (optional)"
          bind:value={cancelByDate}
        />
        <Field
          id="rec-trial"
          name="trialEndsOn"
          type="date"
          label="Free trial ends (optional)"
          bind:value={trialEndsOn}
        />
      </div>
    {/if}

    <Switch
      id="rec-autopost"
      name="autoPost"
      label="Auto-post on due date"
      description="Off by default. When on, automatically logs the transaction on its due date."
      bind:checked={autoPost}
    />

    {#if form?.ruleError}
      <p class="form-error" role="alert">{form.ruleError}</p>
    {/if}

    <Button type="submit" variant="primary">
      {editing ? 'Save changes' : 'Add recurring item'}
    </Button>
  </form>
</Modal>

<!-- Move Single Occurrence Date Modal (supports moving a single payday early!) -->
<Modal
  open={moveModalRule !== null}
  onOpenChange={(open) => {
    if (!open) moveModalRule = null;
  }}
  title="Move next date"
  description={moveModalRule?.isMainPayday
    ? 'Move just this single payday (future paydays keep their regular schedule).'
    : 'Move just this single upcoming occurrence.'}
  maxWidth="420px"
>
  {#if moveModalRule}
    <form class="modal-form" onsubmit={(e) => void moveSingleDate(e)}>
      <Field
        id="move-date-input"
        name="rescheduledDate"
        type="date"
        label="New date for {moveModalRule.name}"
        bind:value={moveDate}
        required
      />
      <Button type="submit" variant="primary">Move date</Button>
    </form>
  {/if}
</Modal>

<!-- Price History Modal -->
<Modal
  open={historyModalRule !== null}
  onOpenChange={(open) => {
    if (!open) historyModalRule = null;
  }}
  title={historyModalRule ? `${historyModalRule.name} price history` : 'Price history'}
  maxWidth="460px"
>
  {#if historyModalRule}
    {@const entries = data.historyByRule[historyModalRule.id] ?? []}
    <div class="history-list">
      {#each entries as entry (entry.id)}
        <div class="history-row">
          <div>
            <p class="history-change tabular-nums">
              <MoneyAmount cents={entry.oldAmountCents} currencyCode={preferences.currencyCode} blurred={preferences.blurAmounts} />
              →
              <strong>
                <MoneyAmount cents={entry.newAmountCents} currencyCode={preferences.currencyCode} blurred={preferences.blurAmounts} />
              </strong>
            </p>
            <p class="kpi-sub">Effective {formatShortDate(entry.effectiveDate, preferences.locale)}</p>
          </div>

          {#if !entry.acknowledgedAt && entry.newAmountCents > entry.oldAmountCents}
            <form
              method="POST"
              action="?/ackPrice"
              use:enhance={() => {
                return async ({ update }) => {
                  await update();
                  showToast('Price increase acknowledged');
                };
              }}
            >
              <input type="hidden" name="historyId" value={entry.id} />
              <Button type="submit" variant="secondary" size="sm">Got it</Button>
            </form>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</Modal>

<style>
  .subs-page {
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

  .kpi-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .kpi-value {
    font-size: clamp(1.8rem, 3vw, 2.4rem);
    line-height: 1.08;
  }

  .kpi-sub {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .kpi-label--ink,
  .kpi-sub--ink {
    color: var(--ink);
  }

  .list-card {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .reminders-link-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 18px 24px;
  }

  .reminders-link-card__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .list-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .cell-name {
    text-align: start;
    font-weight: 600;
  }

  .mini-tag {
    margin-inline-start: 6px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--sky-text);
  }

  .cell-muted {
    color: var(--muted);
  }

  .cell-price {
    text-align: end;
    font-weight: 600;
    white-space: nowrap;
  }

  .cell-price--income {
    color: var(--lime);
  }

  :global(:root[data-theme='light']) .cell-price--income {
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
    gap: 6px;
  }

  .icon-btn {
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

  .icon-btn:hover {
    background-color: var(--raised-hover);
    color: var(--text);
  }

  .icon-btn--danger:hover {
    color: var(--coral-text);
  }

  .spotted-card,
  .cushion-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .spotted-list,
  .cushion-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .spotted-item {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .spotted-item__text {
    font-size: 0.9375rem;
    color: var(--muted);
  }

  .spotted-item__text strong {
    color: var(--text);
  }

  .spotted-item__actions,
  .modal-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .cushion-item {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .cushion-summary-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    font-size: 0.9375rem;
  }

  .cushion-summary-row__title {
    font-weight: 600;
  }

  .cushion-progress {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .cushion-progress__head {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .modal-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .history-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .history-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .history-change {
    font-size: 0.9375rem;
  }

  .subs-phone-only {
    display: none;
  }

  .subs-sheet {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .subs-sheet__amt {
    font-size: 2rem;
    line-height: 1.1;
  }

  .subs-sheet__meta {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    font-size: 0.875rem;
    color: var(--muted);
  }

  .subs-sheet__actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 4px;
  }

  @media (max-width: 767px) {
    .subs-desktop-only {
      display: none !important;
    }

    .subs-phone-only {
      display: flex;
    }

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
      flex: 0 0 64%;
      min-width: 175px;
      max-height: 112px;
      padding: 14px 16px;
      gap: 4px;
      scroll-snap-align: start;
      border-radius: 20px;
    }

    .kpi-value {
      font-size: 1.45rem;
      line-height: 1.1;
    }

    .list-card {
      padding: 14px;
      gap: 12px;
      border-radius: 22px;
    }

    .subs-phone-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .compact-row {
      width: 100%;
      min-height: 64px;
      padding: 10px 14px;
      border: 0;
      border-radius: var(--radius-row);
      background-color: var(--raised);
      color: var(--text);
      text-align: start;
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
    }

    .compact-row:active {
      background-color: var(--raised-hover);
    }

    .compact-row__dot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border-subtle);
      font-size: 0.875rem;
      font-weight: 700;
      flex-shrink: 0;
    }

    .compact-row__dot--lime {
      background-color: var(--lime);
      border-color: transparent;
      color: var(--ink);
    }

    .compact-row__dot--coral {
      background-color: var(--coral);
      border-color: transparent;
      color: var(--ink);
    }

    .compact-row__dot--sky {
      background-color: var(--sky);
      border-color: transparent;
      color: var(--ink);
    }

    .compact-row__mid {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }

    .compact-row__name {
      font-size: 0.9375rem;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .compact-row__sub {
      font-size: 0.8125rem;
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .compact-row__amt {
      font-size: 0.9375rem;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .compact-row__amt--income {
      color: var(--lime);
    }

    :global(:root[data-theme='light']) .compact-row__amt--income {
      color: var(--text);
    }

    .subs-phone-fab {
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
    }
  }

  @media (max-width: 900px) {
    .kpi-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 560px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
