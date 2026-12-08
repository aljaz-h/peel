<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { APP_NAME, getCurrencyOption } from '#lib/config';
  import {
    Button,
    Field,
    MoneyAmount,
    SegmentedControl,
    Select,
    Switch,
    showToast
  } from '#lib/components/ui';
  import { formatCents, parseMoneyToCents } from '#lib/domain/money';
  import { simulateWhatIf } from '#lib/domain/what-if';
  import { affordabilityModal } from '#lib/stores/affordability.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { ActionData, PageData } from './$types';

  interface Props {
    data: PageData;
    form: ActionData;
  }

  let { data, form }: Props = $props();

  let mode = $state<'buy' | 'cancel_sub' | 'earn_more'>('buy');

  // Buy state
  let buyName = $state('');
  let buyPrice = $state('');
  let spreadMonths = $state<'1' | '3' | '6' | '12'>('1');
  let useGoal = $state(false);
  let selectedGoalId = $state('');

  // Cancel sub state
  let selectedSubId = $state('');

  // Earn more state
  let earnName = $state('');
  let earnAmount = $state('');
  let earnRecurring = $state(false);

  $effect(() => {
    if (!selectedGoalId && data.goals[0]) selectedGoalId = data.goals[0].id;
    if (!selectedSubId && data.activeSubs[0]) selectedSubId = data.activeSubs[0].id;
    const urlPrice = page.url.searchParams.get('price');
    if (urlPrice && !buyPrice) {
      buyPrice = urlPrice;
      mode = 'buy';
    }
  });

  const currency = $derived(getCurrencyOption(preferences.currencyCode));
  const defaultAccountId = $derived(
    data.accounts.find((a) => a.isSpendable)?.id ?? data.accounts[0]?.id ?? ''
  );

  const modeSegments = [
    { value: 'buy', label: 'Buy something' },
    { value: 'cancel_sub', label: 'Cancel a sub' },
    { value: 'earn_more', label: 'Earn more' }
  ] as const;

  const payOptions = [
    { value: '1', label: 'All at once' },
    { value: '3', label: 'Spread over 3 months' },
    { value: '6', label: 'Spread over 6 months' },
    { value: '12', label: 'Spread over 12 months' }
  ] as const;

  const goalOptions = $derived(
    data.goals.map((g) => ({
      value: g.id,
      label: `${g.name} (${preferences.blurAmounts ? '••••' : formatCents(g.savedCents, { currencyCode: preferences.currencyCode, hideWholeDecimals: true })} saved)`
    }))
  );

  const subOptions = $derived(
    data.activeSubs.map((s) => ({
      value: s.id,
      label: `${s.name} (${preferences.blurAmounts ? '••••' : formatCents(s.monthlyCents, { currencyCode: preferences.currencyCode })}/mo)`
    }))
  );

  const activeGoal = $derived(data.goals.find((g) => g.id === selectedGoalId) ?? null);
  const activeSub = $derived(data.activeSubs.find((s) => s.id === selectedSubId) ?? null);

  const simulation = $derived.by(() => {
    if (mode === 'buy') {
      const priceCents = parseMoneyToCents(buyPrice) ?? 0;
      const spread = Number.parseInt(spreadMonths, 10) as 1 | 3 | 6 | 12;
      return simulateWhatIf({
        mode: 'buy',
        currentSafeToSpendCents: data.safeToSpendCents,
        name: buyName.trim() || 'Purchase',
        priceCents: Math.max(0, priceCents),
        spreadMonths: spread,
        goalWithdrawalCents: useGoal && activeGoal ? activeGoal.savedCents : 0
      });
    }

    if (mode === 'cancel_sub' && activeSub) {
      return simulateWhatIf({
        mode: 'cancel_sub',
        currentSafeToSpendCents: data.safeToSpendCents,
        ruleName: activeSub.name,
        monthlyCents: activeSub.monthlyCents,
        yearlyCents: activeSub.yearlyCents,
        unpaidBeforePaydayCents: activeSub.unpaidBeforePaydayCents
      });
    }

    const earnCents = parseMoneyToCents(earnAmount) ?? 0;
    return simulateWhatIf({
      mode: 'earn_more',
      currentSafeToSpendCents: data.safeToSpendCents,
      name: earnName.trim() || 'Extra income',
      amountCents: Math.max(0, earnCents),
      recurringMonthly: earnRecurring
    });
  });

  function resetAll() {
    buyName = '';
    buyPrice = '';
    spreadMonths = '1';
    useGoal = false;
    earnName = '';
    earnAmount = '';
    earnRecurring = false;
  }
</script>

<svelte:head>
  <title>What if | {APP_NAME}</title>
</svelte:head>

<div class="whatif-page">
  <div class="page-head">
    <h1>What if…</h1>
    <div style="display:flex; gap:10px; flex-wrap:wrap;">
      <Button variant="primary" onclick={() => affordabilityModal.openModal()}>
        Can I afford it?
      </Button>
      <Button variant="secondary" onclick={resetAll}>Reset</Button>
    </div>
  </div>

  <div class="whatif-grid">
    <!-- Left Card: Try something -->
    <section class="peel-card try-card" aria-labelledby="try-heading">
      <h2 id="try-heading">Try something</h2>
      <p class="muted">Nothing changes in your real numbers until you explicitly apply a plan.</p>

      <SegmentedControl
        ariaLabel="Scenario type"
        options={modeSegments}
        bind:value={mode}
        fullWidth
      />

      {#if mode === 'buy'}
        <div class="two-col">
          <Field
            id="wi-buy-name"
            name="buyName"
            label="What is it?"
            bind:value={buyName}
            placeholder="New phone"
          />
          <Field
            id="wi-buy-price"
            name="buyPrice"
            label="Price ({currency.symbol})"
            bind:value={buyPrice}
            placeholder="600"
            inputmode="decimal"
          />
        </div>

        <Select
          id="wi-spread"
          label="How to pay"
          options={payOptions}
          bind:value={spreadMonths}
        />

        {#if data.goals.length > 0}
          <Switch
            id="wi-use-goal"
            label={activeGoal ? `Take it from ${activeGoal.name}` : 'Take it from a goal'}
            bind:checked={useGoal}
          />
          {#if useGoal && data.goals.length > 1}
            <Select
              id="wi-goal-pick"
              label="Goal"
              options={goalOptions}
              bind:value={selectedGoalId}
            />
          {/if}
        {/if}
      {:else if mode === 'cancel_sub'}
        {#if data.activeSubs.length === 0}
          <p class="muted">No active subscriptions or bills to simulate cancelling yet.</p>
        {:else}
          <Select
            id="wi-sub-pick"
            label="Subscription or bill"
            options={subOptions}
            bind:value={selectedSubId}
          />
        {/if}
      {:else}
        <div class="two-col">
          <Field
            id="wi-earn-name"
            name="earnName"
            label="Source"
            bind:value={earnName}
            placeholder="Freelance gig"
          />
          <Field
            id="wi-earn-amount"
            name="earnAmount"
            label="Amount ({currency.symbol})"
            bind:value={earnAmount}
            placeholder="250"
            inputmode="decimal"
          />
        </div>
        <Switch
          id="wi-earn-recurring"
          label="Repeats every month"
          bind:checked={earnRecurring}
        />
      {/if}
    </section>

    <!-- Right Card: What happens -->
    <section class="peel-card result-card" aria-labelledby="result-heading">
      <div class="card-head">
        <h2 id="result-heading">What happens</h2>
        <span class="muted">{simulation.subtitle}</span>
      </div>

      <div class="compare-grid">
        <div class="compare-before">
          <p class="muted">Safe to spend now</p>
          <p class="big-num font-display">
            <MoneyAmount
              cents={simulation.beforeSafeToSpendCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
          </p>
          <p class="muted">before change</p>
        </div>

        <div
          class="compare-after"
          class:compare-after--coral={simulation.isShort}
          class:compare-after--lime={!simulation.isShort}
        >
          <p class="after-label">
            {mode === 'buy'
              ? 'After buying'
              : mode === 'cancel_sub'
                ? 'After cancelling'
                : 'After earning'}
          </p>
          <p class="big-num font-display">
            <MoneyAmount
              cents={simulation.afterSafeToSpendCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
          </p>
          <p class="after-label">{simulation.statusNote}</p>
        </div>
      </div>

      {#if simulation.yearlyImpactCents !== null && simulation.yearlyImpactCents > 0}
        <div class="suggestion-box">
          <p class="suggestion-title">
            Saves / adds
            <MoneyAmount
              cents={simulation.yearlyImpactCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
            over 12 months
          </p>
        </div>
      {/if}

      {#if mode === 'buy' && simulation.suggestion}
        {@const sug = simulation.suggestion}
        <div class="suggestion-box">
          <p class="suggestion-title">Try {sug.months} months instead</p>
          <p class="muted">
            <MoneyAmount
              cents={sug.monthlyPaymentCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
            a month leaves
            <MoneyAmount
              cents={sug.resultingSafeToSpendCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
            safe to spend this month.
          </p>

          <form
            method="POST"
            action="?/applyBuy"
            use:enhance={() => {
              return async ({ result, update }) => {
                await update();
                if (result.type === 'success') {
                  showToast(`Applied ${sug.months}-month plan`);
                }
              };
            }}
          >
            <input type="hidden" name="name" value={buyName.trim() || 'Purchase'} />
            <input type="hidden" name="price" value={buyPrice} />
            <input type="hidden" name="spreadMonths" value={String(sug.months)} />
            <input type="hidden" name="goalId" value={useGoal ? selectedGoalId : ''} />
            <input type="hidden" name="accountId" value={defaultAccountId} />
            <Button type="submit" variant="outline" size="sm">Use this plan</Button>
          </form>
        </div>
      {/if}

      <!-- Explicit Apply button for the chosen scenario -->
      <div class="apply-foot">
        {#if mode === 'buy' && (parseMoneyToCents(buyPrice) ?? 0) > 0}
          <form
            method="POST"
            action="?/applyBuy"
            use:enhance={() => {
              return async ({ result, update }) => {
                await update();
                if (result.type === 'success') {
                  resetAll();
                  showToast('Purchase applied to real data');
                }
              };
            }}
          >
            <input type="hidden" name="name" value={buyName.trim() || 'Purchase'} />
            <input type="hidden" name="price" value={buyPrice} />
            <input type="hidden" name="spreadMonths" value={spreadMonths} />
            <input type="hidden" name="goalId" value={useGoal ? selectedGoalId : ''} />
            <input type="hidden" name="accountId" value={defaultAccountId} />
            <Button type="submit" variant="primary">Apply this scenario</Button>
          </form>
        {:else if mode === 'cancel_sub' && activeSub}
          <form
            method="POST"
            action="?/applyCancelSub"
            use:enhance={() => {
              return async ({ result, update }) => {
                await update();
                if (result.type === 'success') showToast(`${activeSub.name} cancelled`);
              };
            }}
          >
            <input type="hidden" name="ruleId" value={activeSub.id} />
            <Button type="submit" variant="danger">Mark {activeSub.name} cancelled</Button>
          </form>
        {:else if mode === 'earn_more' && (parseMoneyToCents(earnAmount) ?? 0) > 0}
          <form
            method="POST"
            action="?/applyEarnMore"
            use:enhance={() => {
              return async ({ result, update }) => {
                await update();
                if (result.type === 'success') {
                  resetAll();
                  showToast('Income applied');
                }
              };
            }}
          >
            <input type="hidden" name="name" value={earnName.trim() || 'Extra income'} />
            <input type="hidden" name="amount" value={earnAmount} />
            <input type="hidden" name="recurringMonthly" value={earnRecurring ? 'true' : 'false'} />
            <input type="hidden" name="accountId" value={defaultAccountId} />
            <Button type="submit" variant="primary">Add this income</Button>
          </form>
        {/if}

        {#if form?.applyError}
          <p class="form-error" role="alert">{form.applyError}</p>
        {/if}
      </div>
    </section>
  </div>
</div>

<style>
  .whatif-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .whatif-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    gap: 20px;
    align-items: start;
  }

  .try-card,
  .result-card {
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

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .compare-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    gap: 16px;
    align-items: center;
  }

  .compare-before {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 4px;
  }

  .compare-after {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 20px 22px;
    border-radius: 22px;
    color: var(--ink);
  }

  .compare-after--coral {
    background-color: var(--coral);
  }

  .compare-after--lime {
    background-color: var(--lime);
  }

  .after-label {
    font-size: 0.875rem;
    font-weight: 500;
    opacity: 0.9;
  }

  .big-num {
    font-size: clamp(1.85rem, 3vw, 2.5rem);
    line-height: 1.05;
  }

  .suggestion-box {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 18px 20px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .suggestion-title {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 600;
  }

  .apply-foot {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .muted {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 600;
  }

  @media (max-width: 860px) {
    .whatif-grid,
    .compare-grid,
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
