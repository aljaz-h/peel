<script lang="ts">
  import { MoneyAmount } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    totalCents: number;
    spendableCents: number;
    savingsCents: number;
    accountCount: number;
  }

  let { totalCents, spendableCents, savingsCents, accountCount }: Props = $props();
</script>

<section class="peel-card widget-card" aria-labelledby="widget-networth-heading">
  <div class="widget-head">
    <h2 id="widget-networth-heading">Net worth &amp; balances</h2>
    <a href="/settings/money?highlight=accounts" class="widget-link">{accountCount} {accountCount === 1 ? 'account' : 'accounts'}</a>
  </div>

  {#if accountCount === 0}
    <p class="widget-empty">No accounts yet. Add one in Settings to track balances.</p>
  {:else}
    <p class="nw-total font-display tabular-nums">
      <MoneyAmount
        cents={totalCents}
        currencyCode={preferences.currencyCode}
        locale={preferences.locale}
        blurred={preferences.blurAmounts}
      />
    </p>
    <div class="nw-split">
      <div class="nw-pill">
        <span class="nw-pill__label">Spendable</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={spendableCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            hideWholeDecimals
            blurred={preferences.blurAmounts}
          />
        </strong>
      </div>
      <div class="nw-pill">
        <span class="nw-pill__label">Savings</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={savingsCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            hideWholeDecimals
            blurred={preferences.blurAmounts}
          />
        </strong>
      </div>
    </div>
  {/if}
</section>

<style>
  .widget-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .widget-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .widget-link {
    font-size: 0.875rem;
    color: var(--muted);
  }
  .widget-empty {
    font-size: 0.9375rem;
    color: var(--muted);
  }
  .nw-total {
    font-size: 2rem;
    line-height: 1.1;
  }
  .nw-split {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .nw-pill {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }
  .nw-pill__label {
    font-size: 0.75rem;
    color: var(--muted);
  }
</style>
