<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import {
    Button,
    Field,
    Modal,
    SegmentedControl,
    Select,
    Switch,
    showToast
  } from '#lib/components/ui';
  import { formatShortDate } from '#lib/domain/dates';
  import { formatCents, parseMoneyToCents } from '#lib/domain/money';
  import type { DebtWithPayments } from '#lib/server/queries/debts';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    debts: DebtWithPayments[];
    accounts: Array<{ id: string; name: string }>;
    today: string;
  }

  let { debts, accounts, today }: Props = $props();

  let addOpen = $state(false);
  let direction = $state<'owed_to_me' | 'i_owe'>('owed_to_me');
  let personName = $state('');
  let amountStr = $state('');
  let dueDate = $state('');
  let note = $state('');
  let addError = $state<string | null>(null);
  let saving = $state(false);

  let payDebt = $state<DebtWithPayments | null>(null);
  let payOpen = $state(false);
  let payAmountStr = $state('');
  let payDate = $state('');
  let payCreateTx = $state(false);
  let payAccountId = $state('');
  let payError = $state<string | null>(null);
  let paying = $state(false);

  let showSettled = $state(false);

  const openDebts = $derived(debts.filter((d) => d.settledAt === null));
  const settledDebts = $derived(debts.filter((d) => d.settledAt !== null));
  const accountOptions = $derived(accounts.map((a) => ({ value: a.id, label: a.name })));

  function openAddModal() {
    direction = 'owed_to_me';
    personName = '';
    amountStr = '';
    dueDate = '';
    note = '';
    addError = null;
    addOpen = true;
  }

  function openPayModal(debt: DebtWithPayments) {
    payDebt = debt;
    payAmountStr = (debt.remainingCents / 100).toFixed(2);
    payDate = today;
    payCreateTx = false;
    payAccountId = accounts[0]?.id ?? '';
    payError = null;
    payOpen = true;
  }

  async function submitAdd(e: SubmitEvent) {
    e.preventDefault();
    addError = null;
    const cents = parseMoneyToCents(amountStr);
    if (!cents || cents <= 0) {
      addError = 'Enter a valid amount greater than zero.';
      return;
    }
    if (!personName.trim()) {
      addError = 'Enter a name.';
      return;
    }
    saving = true;
    try {
      const res = await fetch('/api/debts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          direction,
          personName: personName.trim(),
          amountCents: cents,
          dueDate: dueDate.trim() || null,
          note: note.trim() || null
        })
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        addError = body?.error ?? 'Could not save entry.';
        return;
      }
      addOpen = false;
      await invalidateAll();
      showToast('Added to Owed & owing');
    } finally {
      saving = false;
    }
  }

  async function submitPayment(e: SubmitEvent) {
    e.preventDefault();
    if (!payDebt) return;
    payError = null;
    const cents = parseMoneyToCents(payAmountStr);
    if (!cents || cents <= 0) {
      payError = 'Enter a valid payment amount.';
      return;
    }
    if (cents > payDebt.remainingCents) {
      payError = 'Payment cannot exceed the remaining balance.';
      return;
    }
    paying = true;
    try {
      const res = await fetch(`/api/debts/${payDebt.id}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          amountCents: cents,
          date: payDate || today,
          createTransaction: payCreateTx,
          accountId: payCreateTx ? payAccountId : null
        })
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        payError = body?.error ?? 'Could not record payment.';
        return;
      }
      const data = (await res.json()) as { settled?: boolean };
      payOpen = false;
      payDebt = null;
      await invalidateAll();
      showToast(data.settled ? 'Marked settled' : 'Partial payment recorded');
    } finally {
      paying = false;
    }
  }

  async function removeDebt(id: string) {
    const res = await fetch(`/api/debts/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await invalidateAll();
      showToast('Entry removed');
    }
  }
</script>

<section class="peel-card owed-card" id="owed-and-owing" aria-label="Owed and owing">
  <div class="owed-head">
    <div>
      <h2 class="owed-title">Owed &amp; owing</h2>
      <p class="owed-sub">
        Money owed to you never raises Safe to spend. Money you owe before payday lowers it.
      </p>
    </div>
    <Button type="button" variant="secondary" size="sm" onclick={openAddModal}>+ Add</Button>
  </div>

  {#if openDebts.length === 0}
    <p class="owed-empty">Nothing open right now.</p>
  {:else}
    <ul class="owed-list">
      {#each openDebts as d (d.id)}
        <li class="owed-row">
          <div class="owed-row__main">
            <span class="owed-row__label">
              {#if d.direction === 'owed_to_me'}
                <strong>{d.personName}</strong> owes you
              {:else}
                You owe <strong>{d.personName}</strong>
              {/if}
              {#if d.dueDate}
                <span class="owed-row__due">· due {formatShortDate(d.dueDate, preferences.locale)}</span>
              {/if}
            </span>
            {#if d.paidCents > 0 || d.note}
              <span class="owed-row__meta">
                {#if d.paidCents > 0}
                  Paid <span class="peel-amount" data-blur={preferences.blurAmounts}>{formatCents(d.paidCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}</span>
                  of <span class="peel-amount" data-blur={preferences.blurAmounts}>{formatCents(d.amountCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}</span>
                {/if}
                {#if d.paidCents > 0 && d.note} · {/if}
                {#if d.note}{d.note}{/if}
              </span>
            {/if}
          </div>

          <div class="owed-row__right">
            <span
              class="owed-row__amount peel-amount"
              class:owed-row__amount--in={d.direction === 'owed_to_me'}
              class:owed-row__amount--out={d.direction === 'i_owe'}
              data-blur={preferences.blurAmounts}
            >
              {formatCents(d.remainingCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}
            </span>
            <Button type="button" variant="outline" size="sm" onclick={() => openPayModal(d)}>
              Record payment
            </Button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  {#if settledDebts.length > 0}
    <div class="settled-toggle">
      <button type="button" class="link-btn" onclick={() => (showSettled = !showSettled)}>
        {showSettled ? 'Hide settled' : `Show settled (${settledDebts.length})`}
      </button>
    </div>

    {#if showSettled}
      <ul class="owed-list owed-list--settled">
        {#each settledDebts as d (d.id)}
          <li class="owed-row owed-row--settled">
            <div class="owed-row__main">
              <span class="owed-row__label">
                {d.direction === 'owed_to_me' ? `${d.personName} owed you` : `You owed ${d.personName}`}
              </span>
              <span class="owed-row__meta">Settled</span>
            </div>
            <div class="owed-row__right">
              <span class="owed-row__amount peel-amount" data-blur={preferences.blurAmounts}>
                {formatCents(d.amountCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}
              </span>
              <Button type="button" variant="outline" size="sm" onclick={() => removeDebt(d.id)}>
                Delete
              </Button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</section>

<Modal bind:open={addOpen} title="Add owed or owing" maxWidth="460px">
  <form class="modal-form" onsubmit={submitAdd}>
    <SegmentedControl
      options={[
        { value: 'owed_to_me', label: 'Owed to me' },
        { value: 'i_owe', label: 'I owe' }
      ]}
      bind:value={direction}
      ariaLabel="Direction"
    />

    <Field
      id="debt-person"
      name="personName"
      label="Person"
      placeholder="e.g. Alex or Sam"
      bind:value={personName}
      required
    />

    <div class="two-col">
      <Field
        id="debt-amount"
        name="amount"
        label="Amount"
        inputmode="decimal"
        placeholder="0.00"
        bind:value={amountStr}
        required
      />
      <Field
        id="debt-due"
        name="dueDate"
        type="date"
        label="Due date (optional)"
        bind:value={dueDate}
      />
    </div>

    <Field
      id="debt-note"
      name="note"
      label="Note (optional)"
      placeholder="e.g. Dinner split"
      bind:value={note}
    />

    {#if addError}
      <p class="form-error" role="alert">{addError}</p>
    {/if}

    <div class="modal-actions">
      <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
      <Button type="button" variant="outline" onclick={() => (addOpen = false)}>Cancel</Button>
    </div>
  </form>
</Modal>

<Modal
  bind:open={payOpen}
  title={payDebt ? `Payment — ${payDebt.personName}` : 'Record payment'}
  maxWidth="460px"
>
  {#if payDebt}
    <form class="modal-form" onsubmit={submitPayment}>
      <p class="pay-hint">
        Remaining: <strong class="peel-amount" data-blur={preferences.blurAmounts}>{formatCents(payDebt.remainingCents, { currencyCode: preferences.currencyCode, locale: preferences.locale })}</strong>.
        Enter a smaller amount for a partial payment, or the full amount to settle.
      </p>

      <div class="two-col">
        <Field
          id="debt-pay-amt"
          name="payAmount"
          label="Payment amount"
          inputmode="decimal"
          bind:value={payAmountStr}
          required
        />
        <Field
          id="debt-pay-date"
          name="payDate"
          type="date"
          label="Date"
          bind:value={payDate}
          required
        />
      </div>

      {#if accounts.length > 0}
        <Switch
          id="debt-pay-tx"
          name="createTx"
          label={payDebt.direction === 'owed_to_me'
            ? 'Also record as income in an account'
            : 'Also record as expense in an account'}
          bind:checked={payCreateTx}
        />
        {#if payCreateTx}
          <Select
            id="debt-pay-account"
            name="payAccountId"
            label="Account"
            options={accountOptions}
            bind:value={payAccountId}
          />
        {/if}
      {/if}

      {#if payError}
        <p class="form-error" role="alert">{payError}</p>
      {/if}

      <div class="modal-actions">
        <Button type="submit" variant="primary" disabled={paying}>{paying ? 'Saving…' : 'Save payment'}</Button>
        <Button type="button" variant="outline" onclick={() => (payOpen = false)}>Cancel</Button>
      </div>
    </form>
  {/if}
</Modal>

<style>
  .owed-card {
    padding: 20px;
  }

  .owed-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 14px;
  }

  .owed-title {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text);
  }

  .owed-sub {
    font-size: 0.8125rem;
    color: var(--muted);
    margin-top: 2px;
  }

  .owed-empty {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .owed-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .owed-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    flex-wrap: wrap;
  }

  .owed-row--settled {
    opacity: 0.72;
  }

  .owed-row__main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .owed-row__label {
    font-size: 0.9375rem;
    color: var(--text);
  }

  .owed-row__due {
    color: var(--muted);
  }

  .owed-row__meta {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .owed-row__right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .owed-row__amount {
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .owed-row__amount--in {
    color: var(--lime-text);
  }

  .owed-row__amount--out {
    color: var(--coral-text);
  }

  .settled-toggle {
    margin-top: 12px;
  }

  .owed-list--settled {
    margin-top: 10px;
  }

  .link-btn {
    background: none;
    border: none;
    padding: 0;
    color: var(--muted);
    font-size: 0.8125rem;
    text-decoration: underline;
    cursor: pointer;
  }

  .modal-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .pay-hint {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .form-error {
    padding: 10px 12px;
    border-radius: var(--radius-control);
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .modal-actions {
    display: flex;
    gap: 10px;
  }

  @media (max-width: 520px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
