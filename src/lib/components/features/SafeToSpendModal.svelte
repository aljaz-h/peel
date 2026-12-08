<script lang="ts">
  import { Button, Modal, MoneyAmount } from '#lib/components/ui';
  import { formatShortDate } from '#lib/domain/dates';
  import type { SafeToSpendBreakdown } from '#lib/domain/safe-to-spend';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    open?: boolean;
    breakdown: SafeToSpendBreakdown;
  }

  let { open = $bindable(false), breakdown }: Props = $props();
</script>

<Modal
  bind:open
  title="Safe to spend breakdown"
  description={breakdown.payday.hasMainPaydayRule
    ? `Until ${breakdown.payday.mainPaydayName ?? 'payday'} on ${formatShortDate(breakdown.payday.nextPaydayDate, preferences.locale)}`
    : `Until ${formatShortDate(breakdown.payday.nextPaydayDate, preferences.locale)} (add a main payday rule in Subs for your exact pay cycle)`}
  maxWidth="520px"
>
  <div class="bd-list">
    <div class="bd-section">
      <div class="bd-row bd-row--head">
        <span>Spendable balances</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={breakdown.spendableBalanceCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
        </strong>
      </div>
      {#each breakdown.spendableAccounts as acc (acc.id)}
        <div class="bd-subrow">
          <span>{acc.name}</span>
          <MoneyAmount
            cents={acc.balanceCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            blurred={preferences.blurAmounts}
          />
        </div>
      {/each}
    </div>

    {#if breakdown.reservedGoalSavingsCents > 0}
      <div class="bd-section">
        <div class="bd-row bd-row--head">
          <span>Reserved in spendable goals</span>
          <strong class="tabular-nums">
            <MoneyAmount
              cents={-breakdown.reservedGoalSavingsCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </strong>
        </div>
        {#each breakdown.reservedGoals as g (g.id)}
          <div class="bd-subrow">
            <span>{g.name}</span>
            <MoneyAmount
              cents={-g.reservedCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </div>
        {/each}
      </div>
    {/if}

    <div class="bd-section">
      <div class="bd-row bd-row--head">
        <span>Unpaid bills before payday</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={-breakdown.unpaidBillsCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            showSign
            blurred={preferences.blurAmounts}
          />
        </strong>
      </div>
      {#if breakdown.unpaidBills.length === 0}
        <p class="bd-empty">No unpaid bills before next payday.</p>
      {:else}
        {#each breakdown.unpaidBills as bill (bill.ruleId + bill.originalDueDate)}
          <div class="bd-subrow">
            <span>
              {bill.ruleName}
              <span class="muted">
                · {formatShortDate(bill.effectiveDueDate, preferences.locale)}
                {bill.isOverdue ? ' (overdue)' : ''}
              </span>
            </span>
            <MoneyAmount
              cents={-bill.amountCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </div>
        {/each}
      {/if}
    </div>

    {#if breakdown.billCushionsCents > 0}
      <div class="bd-section">
        <div class="bd-row bd-row--head">
          <span>Yearly & quarterly bill cushions</span>
          <strong class="tabular-nums">
            <MoneyAmount
              cents={-breakdown.billCushionsCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </strong>
        </div>
        {#each breakdown.billCushions as c (c.ruleId)}
          <div class="bd-subrow">
            <span>
              {c.ruleName}
              <span class="muted">
                · due {formatShortDate(c.nextDueDate, preferences.locale)}
              </span>
            </span>
            <MoneyAmount
              cents={-c.reservedNowCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </div>
        {/each}
      </div>
    {/if}

    <div class="bd-section">
      <div class="bd-row bd-row--head">
        <span>Planned goal contributions</span>
        <strong class="tabular-nums">
          <MoneyAmount
            cents={-breakdown.plannedGoalsCents}
            currencyCode={preferences.currencyCode}
            locale={preferences.locale}
            showSign
            blurred={preferences.blurAmounts}
          />
        </strong>
      </div>
      {#if breakdown.plannedGoals.length === 0}
        <p class="bd-empty">No remaining planned goal contributions this cycle.</p>
      {:else}
        {#each breakdown.plannedGoals as g (g.id)}
          <div class="bd-subrow">
            <span>{g.name}</span>
            <MoneyAmount
              cents={-g.remainingPlannedCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              showSign
              blurred={preferences.blurAmounts}
            />
          </div>
        {/each}
      {/if}
    </div>

    <div class="bd-total" class:bd-total--short={breakdown.safeToSpendCents < 0}>
      <span>Safe to spend</span>
      <strong class="font-display tabular-nums">
        <MoneyAmount
          cents={breakdown.safeToSpendCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </strong>
    </div>

    {#if !breakdown.payday.hasMainPaydayRule}
      <Button href="/subs" variant="secondary" size="sm" onclick={() => (open = false)}>
        Set your main payday in Subs
      </Button>
    {/if}
  </div>
</Modal>

<style>
  .bd-list {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .bd-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .bd-row--head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-weight: 600;
    font-size: 0.9375rem;
  }

  .bd-subrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.875rem;
    color: var(--muted);
    padding-top: 2px;
  }

  .bd-empty,
  .muted {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .bd-total {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 18px;
    border-radius: var(--radius-row);
    background-color: var(--lime);
    color: var(--ink);
    font-size: 1.125rem;
    font-weight: 600;
  }

  .bd-total--short {
    background-color: var(--coral);
    color: var(--ink);
  }
</style>
