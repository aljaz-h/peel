<script lang="ts">
  import { MoneyAmount } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    monthlyCents: number;
    yearlyCents: number;
    activeCount: number;
  }

  let { monthlyCents, yearlyCents, activeCount }: Props = $props();
</script>

<section class="peel-card widget-card" aria-labelledby="widget-subs-heading">
  <div class="widget-head">
    <h2 id="widget-subs-heading">Subscriptions &amp; bills</h2>
    <a href="/subs" class="widget-link">{activeCount} active</a>
  </div>

  {#if activeCount === 0}
    <p class="widget-empty">No recurring bills or subscriptions tracked yet.</p>
  {:else}
    <p class="subs-total font-display tabular-nums">
      <MoneyAmount
        cents={monthlyCents}
        currencyCode={preferences.currencyCode}
        locale={preferences.locale}
        blurred={preferences.blurAmounts}
      />
      <span class="subs-per">/ mo</span>
    </p>
    <p class="subs-yearly tabular-nums">
      About
      <MoneyAmount
        cents={yearlyCents}
        currencyCode={preferences.currencyCode}
        locale={preferences.locale}
        hideWholeDecimals
        blurred={preferences.blurAmounts}
      />
      a year
    </p>
  {/if}
</section>

<style>
  .widget-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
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
  .subs-total {
    font-size: 1.9rem;
    line-height: 1.1;
  }
  .subs-per {
    font-size: 0.9375rem;
    color: var(--muted);
    font-family: var(--font-body);
    font-weight: 500;
  }
  .subs-yearly {
    font-size: 0.875rem;
    color: var(--muted);
  }
</style>
