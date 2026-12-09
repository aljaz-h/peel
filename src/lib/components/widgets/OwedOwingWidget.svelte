<script lang="ts">
  import { MoneyAmount } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    owedToMeCents: number;
    iOweCents: number;
    openCount: number;
  }

  let { owedToMeCents, iOweCents, openCount }: Props = $props();
</script>

<section class="peel-card widget-card" aria-labelledby="widget-owed-heading">
  <div class="widget-head">
    <h2 id="widget-owed-heading">Owed &amp; owing</h2>
    <a href="/money" class="widget-link">{openCount} open</a>
  </div>

  {#if openCount === 0}
    <p class="widget-empty">All settled. No open IOUs right now.</p>
  {:else}
    <div class="owed-grid">
      <div class="owed-box">
        <span class="owed-label">Owed to me</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={owedToMeCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
        </strong>
      </div>
      <div class="owed-box">
        <span class="owed-label">I owe</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={iOweCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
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
  .owed-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .owed-box {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }
  .owed-label {
    font-size: 0.75rem;
    color: var(--muted);
  }
</style>
