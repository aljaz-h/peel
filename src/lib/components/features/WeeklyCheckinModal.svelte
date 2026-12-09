<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { Button, Modal, showToast } from '#lib/components/ui';
  import { formatShortDate } from '#lib/domain/dates';
  import { formatCents } from '#lib/domain/money';
  import type { WeeklyCheckinPayload } from '#lib/server/queries/checkins';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    open: boolean;
    checkin: WeeklyCheckinPayload;
    today: string;
    onOpenBalanceCheck?: () => void;
  }

  let { open = $bindable(false), checkin, today, onOpenBalanceCheck }: Props = $props();

  let step = $state<1 | 2 | 3>(1);
  let busy = $state(false);
  let payingKey = $state<string | null>(null);

  $effect(() => {
    if (open) step = 1;
  });

  async function markBillPaid(ruleId: string, originalDueDate: string, name: string) {
    payingKey = `${ruleId}:${originalDueDate}`;
    try {
      const res = await fetch(`/api/recurring/${ruleId}/mark-paid`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ originalDueDate, paidDate: today })
      });
      if (res.ok) {
        await invalidateAll();
        showToast(`${name} marked paid`);
      }
    } finally {
      payingKey = null;
    }
  }

  async function finish(action: 'complete' | 'skip') {
    busy = true;
    try {
      const res = await fetch('/api/check-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action })
      });
      if (res.ok) {
        open = false;
        await invalidateAll();
        showToast(action === 'complete' ? 'Weekly check-in complete' : 'Skipped for this week');
      }
    } finally {
      busy = false;
    }
  }
</script>

<Modal bind:open title="Weekly check-in" maxWidth="520px">
  <div class="checkin">
    <p class="checkin__step">Step {step} of 3</p>

    {#if step === 1}
      <h3 class="checkin__heading">Unpaid bills due</h3>
      {#if checkin.unpaidBills.length === 0}
        <p class="checkin__calm">All bills up to today are settled. Nothing overdue.</p>
      {:else}
        <ul class="checkin__list">
          {#each checkin.unpaidBills as b (`${b.ruleId}:${b.originalDueDate}`)}
            {@const key = `${b.ruleId}:${b.originalDueDate}`}
            <li class="checkin__row">
              <div>
                <strong>{b.ruleName}</strong>
                <span class="checkin__meta">
                  Due {formatShortDate(b.effectiveDueDate, preferences.locale)}
                </span>
              </div>
              <div class="checkin__right">
                <span class="peel-amount tabular-nums" data-blur={preferences.blurAmounts}>
                  {formatCents(b.amountCents, {
                    currencyCode: preferences.currencyCode,
                    locale: preferences.locale
                  })}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={payingKey === key}
                  onclick={() => void markBillPaid(b.ruleId, b.originalDueDate, b.ruleName)}
                >
                  Mark paid
                </Button>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    {:else if step === 2}
      <h3 class="checkin__heading">Quick balance check</h3>
      <p class="checkin__calm">
        Make sure your account balances still match your bank.
      </p>
      <ul class="checkin__list">
        {#each checkin.accounts as a (a.id)}
          <li class="checkin__row">
            <strong>{a.name}</strong>
            <span class="peel-amount tabular-nums" data-blur={preferences.blurAmounts}>
              {formatCents(a.balanceCents, {
                currencyCode: preferences.currencyCode,
                locale: preferences.locale
              })}
            </span>
          </li>
        {/each}
      </ul>
      {#if onOpenBalanceCheck}
        <div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onclick={() => {
              open = false;
              onOpenBalanceCheck?.();
            }}
          >
            Open balance check
          </Button>
        </div>
      {/if}
    {:else}
      <h3 class="checkin__heading">Week ahead (next 7 days)</h3>
      {#if checkin.weekAheadBills.length === 0}
        <p class="checkin__calm">No bills scheduled in the next 7 days.</p>
      {:else}
        <ul class="checkin__list">
          {#each checkin.weekAheadBills as b (`${b.ruleId}:${b.originalDueDate}`)}
            <li class="checkin__row">
              <div>
                <strong>{b.ruleName}</strong>
                <span class="checkin__meta">
                  {formatShortDate(b.effectiveDueDate, preferences.locale)}
                </span>
              </div>
              <span class="peel-amount tabular-nums" data-blur={preferences.blurAmounts}>
                {formatCents(b.amountCents, {
                  currencyCode: preferences.currencyCode,
                  locale: preferences.locale
                })}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if checkin.weekAheadIncomeCents > 0}
        <p class="checkin__calm">
          Expected income in the next 7 days:
          <strong class="peel-amount" data-blur={preferences.blurAmounts}>
            {formatCents(checkin.weekAheadIncomeCents, {
              currencyCode: preferences.currencyCode,
              locale: preferences.locale
            })}
          </strong>
        </p>
      {/if}
    {/if}

    <div class="checkin__actions">
      <Button type="button" variant="outline" disabled={busy} onclick={() => void finish('skip')}>
        Later
      </Button>
      <div class="checkin__nav">
        {#if step > 1}
          <Button type="button" variant="outline" onclick={() => (step = (step - 1) as 1 | 2)}>
            Back
          </Button>
        {/if}
        {#if step < 3}
          <Button type="button" variant="primary" onclick={() => (step = (step + 1) as 2 | 3)}>
            Next
          </Button>
        {:else}
          <Button type="button" variant="primary" disabled={busy} onclick={() => void finish('complete')}>
            Done
          </Button>
        {/if}
      </div>
    </div>
  </div>
</Modal>

<style>
  .checkin {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .checkin__step {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  .checkin__heading {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text);
  }

  .checkin__calm {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .checkin__list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .checkin__row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .checkin__meta {
    display: block;
    font-size: 0.75rem;
    color: var(--muted);
  }

  .checkin__right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .checkin__actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 6px;
  }

  .checkin__nav {
    display: flex;
    gap: 8px;
  }
</style>
