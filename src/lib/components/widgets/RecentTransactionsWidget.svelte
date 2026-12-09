<script lang="ts">
  import { MoneyAmount } from '#lib/components/ui';
  import { formatShortDate } from '#lib/domain/dates';
  import type { TransactionRow } from '#lib/server/queries/transactions';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    transactions: readonly TransactionRow[];
  }

  let { transactions }: Props = $props();
</script>

<section class="peel-card widget-card" aria-labelledby="widget-recent-heading">
  <div class="widget-head">
    <h2 id="widget-recent-heading">Recent transactions</h2>
    <a href="/money" class="widget-link">View all</a>
  </div>

  {#if transactions.length === 0}
    <p class="widget-empty">No entries yet. Add an expense or income to see it here.</p>
  {:else}
    <div class="widget-list">
      {#each transactions as tx (tx.id)}
        <div class="widget-row">
          <div class="widget-row__info">
            <span class="widget-row__title">{tx.description}</span>
            <span class="widget-row__sub">
              {formatShortDate(tx.date, preferences.locale)} · {tx.accountName}
            </span>
          </div>
          <span class="widget-row__val tabular-nums">
            <MoneyAmount
              cents={tx.signedAmountCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </span>
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .widget-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .widget-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .widget-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-size: 0.875rem;
    color: var(--muted);
  }
  .widget-link:hover {
    color: var(--text);
  }
  .widget-empty {
    font-size: 0.9375rem;
    color: var(--muted);
  }
  .widget-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .widget-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 58px;
    padding: 10px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }
  .widget-row__info {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .widget-row__title {
    font-size: 0.9375rem;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .widget-row__sub {
    font-size: 0.8125rem;
    color: var(--muted);
  }
  .widget-row__val {
    font-size: 0.9375rem;
    font-weight: 600;
    white-space: nowrap;
  }
</style>
