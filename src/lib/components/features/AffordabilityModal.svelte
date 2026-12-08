<script lang="ts">
  import { goto } from '$app/navigation';
  import { Button, Field, Modal, MoneyAmount } from '#lib/components/ui';
  import { formatShortDate } from '#lib/domain/dates';
  import { formatCents, parseMoneyToCents } from '#lib/domain/money';
  import { evaluateAffordability } from '#lib/domain/planning';
  import { affordabilityModal } from '#lib/stores/affordability.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface AffordContext {
    safeToSpendCents: number;
    minBeforePaydayCents: number;
    minBeforePaydayDate: string;
    comfortCents: number;
    nextPaydayDate: string;
  }

  let priceInput = $state('');
  let ctx = $state<AffordContext | null>(null);
  let loading = $state(false);
  let loadError = $state<string | null>(null);

  let wasOpen = false;
  $effect(() => {
    const isOpen = affordabilityModal.open;
    if (isOpen && !wasOpen) {
      priceInput =
        affordabilityModal.initialPriceCents && affordabilityModal.initialPriceCents > 0
          ? (affordabilityModal.initialPriceCents / 100).toFixed(2)
          : '';
      loadError = null;
      loading = true;
      void fetch('/api/planning/afford')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: AffordContext | null) => {
          if (data) {
            ctx = data;
          } else {
            loadError = 'Could not load current Safe to spend.';
          }
        })
        .catch(() => {
          loadError = 'You appear to be offline. Reconnect to check affordability.';
        })
        .finally(() => {
          loading = false;
        });
    }
    wasOpen = isOpen;
  });

  const parsedPriceCents = $derived.by(() => {
    const c = parseMoneyToCents(priceInput);
    return c !== null && c > 0 ? c : null;
  });

  const evaluation = $derived.by(() => {
    if (!ctx || parsedPriceCents === null) return null;
    return evaluateAffordability({
      priceCents: parsedPriceCents,
      safeToSpendCents: ctx.safeToSpendCents,
      minBeforePaydayCents: ctx.minBeforePaydayCents,
      minBeforePaydayDate: ctx.minBeforePaydayDate,
      comfortCents: ctx.comfortCents,
      nextPaydayDate: ctx.nextPaydayDate
    });
  });

  function fmt(cents: number): string {
    if (preferences.blurAmounts) return '••••';
    return formatCents(cents, {
      currencyCode: preferences.currencyCode,
      locale: preferences.locale
    });
  }

  const verdictTitle = $derived.by(() => {
    if (!evaluation) return '';
    if (evaluation.verdict === 'yes') return 'Yes.';
    if (evaluation.verdict === 'tight') return 'Tight.';
    return 'Not yet.';
  });

  const verdictReason = $derived.by(() => {
    if (!evaluation) return '';
    const paydayLabel = formatShortDate(evaluation.nextPaydayDate, preferences.locale);
    if (evaluation.verdict === 'not_yet') {
      if (evaluation.dipsInForecastBeforePayday) {
        const dipDate = formatShortDate(evaluation.lowestBeforePaydayDate, preferences.locale);
        return `Your forecast balance would drop to ${fmt(evaluation.lowestBeforePaydayAfterCents)} on ${dipDate} before payday.`;
      }
      return `Safe to spend would drop to ${fmt(evaluation.remainingSafeCents)} until ${paydayLabel}.`;
    }
    if (evaluation.verdict === 'tight') {
      const left = Math.min(evaluation.remainingSafeCents, evaluation.lowestBeforePaydayAfterCents);
      return `You would have ${fmt(left)} left until ${paydayLabel} (under your ${fmt(evaluation.comfortCents)} cushion).`;
    }
    const left = Math.min(evaluation.remainingSafeCents, evaluation.lowestBeforePaydayAfterCents);
    return `You would still have ${fmt(left)} left until ${paydayLabel}.`;
  });

  async function openInWhatIf() {
    const p = parsedPriceCents ? (parsedPriceCents / 100).toFixed(2) : '';
    affordabilityModal.close();
    await goto(p ? `/what-if?price=${encodeURIComponent(p)}` : '/what-if');
  }
</script>

<Modal bind:open={affordabilityModal.open} title="Can I afford it?" maxWidth="480px">
  <div class="aff-form">
    <Field
      id="afford-price"
      name="affordPrice"
      label="Price"
      bind:value={priceInput}
      placeholder="300"
      inputmode="decimal"
    />

    {#if loading && !ctx}
      <p class="aff-muted">Checking Safe to spend…</p>
    {:else if loadError}
      <p class="aff-error" role="alert">{loadError}</p>
    {:else if evaluation && ctx}
      <div
        class="aff-verdict"
        class:aff-verdict--yes={evaluation.verdict === 'yes'}
        class:aff-verdict--tight={evaluation.verdict === 'tight'}
        class:aff-verdict--not-yet={evaluation.verdict === 'not_yet'}
        role="status"
      >
        <p class="aff-verdict__title font-display">{verdictTitle}</p>
        <p class="aff-verdict__reason">{verdictReason}</p>
      </div>

      <div class="aff-row">
        <span class="aff-row__label">Wait until payday</span>
        <span class="aff-row__val tabular-nums">
          <MoneyAmount
            cents={ctx.safeToSpendCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
          stays free now
        </span>
      </div>

      <p class="aff-muted">Read-only check — changes no data.</p>

      <div class="aff-actions">
        <Button variant="secondary" onclick={() => void openInWhatIf()}>Open in What if</Button>
      </div>
    {:else if ctx}
      <p class="aff-muted">
        Enter a price to check against your Safe to spend ({fmt(ctx.safeToSpendCents)}) and forecast
        before {formatShortDate(ctx.nextPaydayDate, preferences.locale)}.
      </p>
    {/if}
  </div>
</Modal>

<style>
  .aff-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .aff-verdict {
    border-radius: 22px;
    padding: 20px;
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .aff-verdict--yes {
    background-color: var(--lime);
  }

  .aff-verdict--tight {
    background-color: var(--sky);
  }

  .aff-verdict--not-yet {
    background-color: var(--coral);
  }

  .aff-verdict__title {
    font-size: 2.35rem;
    line-height: 1.1;
  }

  .aff-verdict__reason {
    font-size: 0.9375rem;
    line-height: 1.4;
  }

  .aff-row {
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

  .aff-row__label {
    font-weight: 600;
  }

  .aff-row__val {
    color: var(--muted);
  }

  .aff-muted {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .aff-error {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--coral-text);
  }

  .aff-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
</style>
