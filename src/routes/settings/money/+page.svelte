<script lang="ts">
  import { enhance } from '$app/forms';
  import { beforeNavigate, invalidateAll } from '$app/navigation';
  import DotsSixVertical from 'phosphor-svelte/lib/DotsSixVertical';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Scales from 'phosphor-svelte/lib/Scales';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { dndzone, type DndEvent } from 'svelte-dnd-action';
  import { flip } from 'svelte/animate';
  import { APP_NAME, SUPPORTED_CURRENCIES } from '#lib/config';
  import { formatShortDate } from '#lib/domain/dates';
  import { parseMoneyToCents } from '#lib/domain/money';
  import {
    Button,
    Chip,
    Field,
    Modal,
    MoneyAmount,
    SegmentedControl,
    Select,
    Switch,
    showToast
  } from '#lib/components/ui';
  import type { AccountType, AccountWithBalance } from '#lib/server/queries/accounts';
  import type { CategoryRecord } from '#lib/server/queries/categories';
  import { balanceCheckModal } from '#lib/stores/balance-check.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let currencyCode = $state('EUR');
  let comfortCushion = $state('50.00');
  let cushionError = $state<string | null>(null);

  $effect(() => {
    currencyCode = data.settings.currencyCode;
    comfortCushion = (data.comfortCents / 100).toFixed(2);
  });

  const savedCushionStr = $derived((data.comfortCents / 100).toFixed(2));
  const moneyPrefsDirty = $derived(
    currencyCode !== data.settings.currencyCode || comfortCushion !== savedCushionStr
  );

  beforeNavigate(({ cancel }) => {
    if (moneyPrefsDirty && typeof window !== 'undefined') {
      if (!window.confirm('You have unsaved currency or comfort cushion changes. Leave this section?')) {
        cancel();
      }
    }
  });

  const currencyOptions = SUPPORTED_CURRENCIES.map((c) => ({
    value: c.code,
    label: c.label
  }));

  const accountTypeOptions = [
    { value: 'checking', label: 'Bank / Checking' },
    { value: 'card', label: 'Card' },
    { value: 'cash', label: 'Cash' },
    { value: 'savings', label: 'Savings' }
  ] as const;

  const categoryKindOptions = [
    { value: 'expense', label: 'Expense' },
    { value: 'income', label: 'Income' }
  ] as const;

  // Account modal state
  let accountModalOpen = $state(false);
  let editingAccount = $state<AccountWithBalance | null>(null);
  let acctName = $state('');
  let acctType = $state<AccountType>('checking');
  let acctStarting = $state('0.00');
  let acctSpendable = $state(true);

  function openNewAccount() {
    editingAccount = null;
    acctName = '';
    acctType = 'checking';
    acctStarting = '0.00';
    acctSpendable = true;
    accountModalOpen = true;
  }

  function openEditAccount(acct: AccountWithBalance) {
    editingAccount = acct;
    acctName = acct.name;
    acctType = acct.type;
    acctStarting = (acct.startingBalanceCents / 100).toFixed(2);
    acctSpendable = acct.isSpendable;
    accountModalOpen = true;
  }

  // Category state (drag + keyboard reorderable with svelte-dnd-action)
  let expenseCategories = $derived<CategoryRecord[]>(
    data.allCategories.filter((c) => c.kind === 'expense' && !c.archivedAt).map((c) => ({ ...c }))
  );
  const incomeCategories = $derived<CategoryRecord[]>(
    data.allCategories.filter((c) => c.kind === 'income' && !c.archivedAt).map((c) => ({ ...c }))
  );
  let newCategoryName = $state('');
  let newCategoryKind = $state<'expense' | 'income'>('expense');
  let renamingCat = $state<CategoryRecord | null>(null);
  let renameValue = $state('');
  let limitCat = $state<CategoryRecord | null>(null);
  let limitValue = $state('');
  let limitSaving = $state(false);
  let limitError = $state<string | null>(null);

  function handleDndConsider(e: CustomEvent<DndEvent<CategoryRecord>>) {
    expenseCategories = [...e.detail.items];
  }

  async function handleDndFinalize(e: CustomEvent<DndEvent<CategoryRecord>>) {
    expenseCategories = [...e.detail.items];
    const res = await fetch('/api/categories/reorder', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderedIds: expenseCategories.map((c) => c.id) })
    });
    if (res.ok) {
      showToast('Category order saved');
    }
  }

  async function saveCategoryLimit(event: SubmitEvent) {
    event.preventDefault();
    if (!limitCat) return;
    limitError = null;
    const raw = limitValue.trim();
    const cents = raw === '' || raw === '0' ? null : parseMoneyToCents(raw);
    if (raw !== '' && raw !== '0' && (cents === null || cents < 0)) {
      limitError = 'Enter a positive amount, or leave blank to remove the limit.';
      return;
    }
    limitSaving = true;
    try {
      const res = await fetch(`/api/categories/${limitCat.id}/limit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ monthlyLimitCents: cents })
      });
      if (res.ok) {
        limitCat = null;
        await invalidateAll();
        showToast(cents ? 'Monthly limit saved' : 'Monthly limit removed');
      } else {
        limitError = 'Could not save category limit.';
      }
    } finally {
      limitSaving = false;
    }
  }
</script>

<svelte:head>
  <title>Money · Settings | {APP_NAME}</title>
</svelte:head>

<section class="peel-card sec-card" aria-labelledby="money-prefs-heading">
  <h2 id="money-prefs-heading">Currency &amp; cushion</h2>

  <form
    method="POST"
    action="/settings?/saveLooks"
    class="sec-form"
    use:enhance={() => {
      cushionError = null;
      return async ({ result }) => {
        if (result.type === 'success') {
          await invalidateAll();
          showToast('Settings saved');
        } else if (result.type === 'failure') {
          cushionError =
            (result.data as { looksError?: string } | undefined)?.looksError ??
            'Could not save settings.';
        }
      };
    }}
  >
    <input type="hidden" name="theme" value={preferences.theme} />
    <input type="hidden" name="themePreset" value={preferences.themePreset} />
    <input type="hidden" name="accentColor" value={preferences.accentColor} />
    <input type="hidden" name="layoutWidth" value={preferences.layoutWidth} />
    <input type="hidden" name="blurAmounts" value={preferences.blurAmounts ? 'true' : 'false'} />

    <div class="two-col">
      <div data-setting-id="currency">
        <Select
          id="settings-currency"
          name="currencyCode"
          label="Currency"
          options={currencyOptions}
          bind:value={currencyCode}
        />
      </div>

      <div data-setting-id="comfort-cushion">
        <Field
          id="settings-comfort"
          name="comfortCushion"
          label="Comfort cushion"
          hint="Used for Tight affordability checks and Low point warnings."
          inputmode="decimal"
          bind:value={comfortCushion}
        />
      </div>
    </div>

    {#if data.payday.hasMainPaydayRule}
      <p class="payday-note">
        Main payday: <strong>{data.payday.mainPaydayName}</strong> · next on
        {formatShortDate(data.payday.nextPaydayDate, preferences.locale)}
      </p>
    {/if}

    {#if cushionError}
      <p class="form-error" role="alert">{cushionError}</p>
    {/if}

    <div>
      <Button type="submit" variant="primary" size="sm" disabled={!moneyPrefsDirty}>
        Save changes
      </Button>
    </div>
  </form>
</section>

<section id="accounts" class="peel-card sec-card" data-setting-id="accounts" aria-labelledby="accounts-heading">
  <div class="card-head-row">
    <h2 id="accounts-heading">Accounts</h2>
    <Button variant="secondary" size="sm" onclick={openNewAccount}>
      <Plus size={16} weight="bold" aria-hidden="true" />
      <span>Add account</span>
    </Button>
  </div>

  <div class="item-list">
    {#each data.allAccounts as acct (acct.id)}
      <div class="item-row" class:item-row--archived={Boolean(acct.archivedAt)}>
        <div class="item-row__info">
          <div class="item-row__title">
            <span>{acct.name}</span>
            {#if acct.archivedAt}
              <Chip tone="neutral">Archived</Chip>
            {:else if acct.isSpendable}
              <Chip tone="lime">Spendable</Chip>
            {:else}
              <Chip tone="sky">Savings / excluded</Chip>
            {/if}
          </div>
          <p class="muted tabular-nums">
            Balance:
            <MoneyAmount
              cents={acct.balanceCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              blurred={preferences.blurAmounts}
            />
          </p>
        </div>

        <div class="item-row__actions">
          {#if !acct.archivedAt}
            <button
              type="button"
              class="icon-btn"
              aria-label="Check balance for {acct.name}"
              title="Balance check"
              onclick={() => balanceCheckModal.openModal(acct.id)}
            >
              <Scales size={18} weight="bold" aria-hidden="true" />
            </button>
          {/if}
          <button
            type="button"
            class="icon-btn"
            aria-label="Edit {acct.name}"
            onclick={() => openEditAccount(acct)}
          >
            <PencilSimple size={18} weight="bold" aria-hidden="true" />
          </button>

          <form
            method="POST"
            action="/settings?/archiveAccount"
            use:enhance={() => {
              return async ({ result }) => {
                if (result.type === 'success') {
                  await invalidateAll();
                  showToast(acct.archivedAt ? 'Account restored' : 'Account archived');
                }
              };
            }}
          >
            <input type="hidden" name="id" value={acct.id} />
            <input type="hidden" name="archive" value={acct.archivedAt ? 'false' : 'true'} />
            <Button type="submit" variant="outline" size="sm">
              {acct.archivedAt ? 'Restore' : 'Archive'}
            </Button>
          </form>
        </div>
      </div>
    {/each}
  </div>
</section>

<section id="categories" class="peel-card sec-card" data-setting-id="categories" aria-labelledby="categories-heading">
  <div class="card-head-row">
    <h2 id="categories-heading">Categories</h2>
    <span class="muted">Drag or Space + Arrows to reorder</span>
  </div>

  <div
    class="dnd-list"
    aria-label="Expense categories"
    use:dndzone={{
      items: expenseCategories,
      flipDurationMs: preferences.effectiveReducedMotion ? 0 : 180,
      dropTargetStyle: {}
    }}
    onconsider={handleDndConsider}
    onfinalize={(e) => void handleDndFinalize(e)}
  >
    {#each expenseCategories as cat (cat.id)}
      <div
        class="item-row dnd-row"
        animate:flip={{ duration: preferences.effectiveReducedMotion ? 0 : 180 }}
      >
        <div class="dnd-row__left">
          <DotsSixVertical size={18} weight="bold" class="drag-icon" aria-hidden="true" />
          <span class="row-title">{cat.name}</span>
          {#if cat.monthlyLimitCents}
            <Chip tone="neutral">
              Limit
              <MoneyAmount
                cents={cat.monthlyLimitCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
            </Chip>
          {/if}
        </div>

        <div class="item-row__actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onclick={() => {
              limitCat = cat;
              limitValue = cat.monthlyLimitCents ? (cat.monthlyLimitCents / 100).toFixed(2) : '';
              limitError = null;
            }}
          >
            {cat.monthlyLimitCents ? 'Edit limit' : 'Set limit'}
          </Button>
          <button
            type="button"
            class="icon-btn"
            aria-label="Rename {cat.name}"
            onclick={() => {
              renamingCat = cat;
              renameValue = cat.name;
            }}
          >
            <PencilSimple size={17} weight="bold" aria-hidden="true" />
          </button>
          <form
            method="POST"
            action="/settings?/archiveCategory"
            use:enhance={() => {
              return async ({ result }) => {
                if (result.type === 'success') {
                  await invalidateAll();
                  showToast(`Archived ${cat.name}`);
                }
              };
            }}
          >
            <input type="hidden" name="id" value={cat.id} />
            <input type="hidden" name="archive" value="true" />
            <button type="submit" class="icon-btn" aria-label="Archive {cat.name}">
              <Trash size={17} weight="bold" aria-hidden="true" />
            </button>
          </form>
        </div>
      </div>
    {/each}
  </div>

  {#if incomeCategories.length > 0}
    <div class="income-cats">
      <span class="muted">Income categories:</span>
      <div class="chip-wrap">
        {#each incomeCategories as ic (ic.id)}
          <Chip tone="lime">{ic.name}</Chip>
        {/each}
      </div>
    </div>
  {/if}

  <form
    method="POST"
    action="/settings?/createCategory"
    class="add-cat-row"
    use:enhance={() => {
      return async ({ result }) => {
        if (result.type === 'success') {
          newCategoryName = '';
          await invalidateAll();
          showToast('Category added');
        }
      };
    }}
  >
    <div class="add-cat-row__field">
      <Field id="new-cat-name" name="name" label="New category" placeholder="e.g. Health" bind:value={newCategoryName} />
    </div>
    <div class="add-cat-row__kind">
      <Select id="new-cat-kind" name="kind" label="Kind" options={categoryKindOptions} bind:value={newCategoryKind} />
    </div>
    <div class="add-cat-row__btn">
      <Button type="submit" variant="secondary" disabled={!newCategoryName.trim()}>+ Add</Button>
    </div>
  </form>
</section>

<Modal
  bind:open={accountModalOpen}
  title={editingAccount ? `Edit ${editingAccount.name}` : 'Add account'}
  maxWidth="460px"
>
  <form
    method="POST"
    action={editingAccount ? '/settings?/updateAccount' : '/settings?/createAccount'}
    class="sec-form"
    use:enhance={() => {
      return async ({ result }) => {
        if (result.type === 'success') {
          accountModalOpen = false;
          await invalidateAll();
          showToast(editingAccount ? 'Account updated' : 'Account added');
        }
      };
    }}
  >
    {#if editingAccount}
      <input type="hidden" name="id" value={editingAccount.id} />
    {/if}
    <Field id="acct-name" name="name" label="Account name" required bind:value={acctName} />
    <Select id="acct-type" name="type" label="Account type" options={accountTypeOptions} bind:value={acctType} />
    <Field id="acct-starting" name="startingBalance" label="Starting balance" inputmode="decimal" bind:value={acctStarting} />
    <Switch id="acct-spendable" name="isSpendable" label="Include in spendable balance" bind:checked={acctSpendable} />
    <Button type="submit" variant="primary">Save account</Button>
  </form>
</Modal>

<Modal
  open={Boolean(renamingCat)}
  onOpenChange={(open) => {
    if (!open) renamingCat = null;
  }}
  title="Rename category"
  maxWidth="420px"
>
  {#if renamingCat}
    <form
      method="POST"
      action="/settings?/renameCategory"
      class="sec-form"
      use:enhance={() => {
        return async ({ result }) => {
          if (result.type === 'success') {
            renamingCat = null;
            await invalidateAll();
            showToast('Category renamed');
          }
        };
      }}
    >
      <input type="hidden" name="id" value={renamingCat.id} />
      <Field id="rename-cat" name="name" label="New name" required bind:value={renameValue} />
      <Button type="submit" variant="primary">Save name</Button>
    </form>
  {/if}
</Modal>

<Modal
  open={Boolean(limitCat)}
  onOpenChange={(open) => {
    if (!open) limitCat = null;
  }}
  title={limitCat ? `Monthly limit · ${limitCat.name}` : 'Monthly limit'}
  description="Stays quiet until you reach 80% of the limit. Leave blank to remove."
  maxWidth="420px"
>
  {#if limitCat}
    <form class="sec-form" onsubmit={(e) => void saveCategoryLimit(e)}>
      <Field
        id="cat-limit-val"
        name="limit"
        label="Monthly limit"
        inputmode="decimal"
        placeholder="e.g. 400"
        error={limitError}
        bind:value={limitValue}
      />
      <Button type="submit" variant="primary" disabled={limitSaving}>
        {limitSaving ? 'Saving…' : 'Save limit'}
      </Button>
    </form>
  {/if}
</Modal>

<style>
  .sec-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .sec-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .payday-note {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .card-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .muted {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .item-list,
  .dnd-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .item-row--archived {
    opacity: 0.6;
  }

  .item-row__info {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .item-row__title,
  .dnd-row__left {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-weight: 600;
  }

  .dnd-row {
    cursor: grab;
  }

  .dnd-row :global(.drag-icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .item-row__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .icon-btn:hover {
    background-color: var(--card);
    color: var(--text);
  }

  .income-cats {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .chip-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .add-cat-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 150px auto;
    gap: 10px;
    align-items: end;
  }

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 500;
  }

  @media (max-width: 640px) {
    .two-col,
    .add-cat-row {
      grid-template-columns: 1fr;
    }
  }
</style>
