<script lang="ts">
  import { enhance } from '$app/forms';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import Confetti from 'phosphor-svelte/lib/Confetti';
  import DotsSixVertical from 'phosphor-svelte/lib/DotsSixVertical';
  import Plus from 'phosphor-svelte/lib/Plus';
  import { dndzone, type DndEvent } from 'svelte-dnd-action';
  import { flip } from 'svelte/animate';
  import { APP_NAME } from '#lib/config';
  import {
    Button,
    EmptyState,
    Field,
    Modal,
    MoneyAmount,
    Progress,
    SegmentedControl,
    Select,
    showToast
  } from '#lib/components/ui';
  import type { GoalWithDetails } from '#lib/server/queries/goals';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { ActionData, PageData } from './$types';

  interface Props {
    data: PageData;
    form: ActionData;
  }

  let { data, form }: Props = $props();

  let goalList = $derived<GoalWithDetails[]>(data.goals.map((g) => ({ ...g })));

  // Goal create/edit modal
  let editModalOpen = $state(false);
  let editing = $state<GoalWithDetails | null>(null);
  let goalName = $state('');
  let goalAccountId = $state('');
  let goalTarget = $state('');
  let goalMonthly = $state('0');
  let goalTargetDate = $state('');
  let goalInitialSaved = $state('0');

  // Contribute / withdraw modal
  let contribGoal = $state<GoalWithDetails | null>(null);
  let contribDir = $state<'deposit' | 'withdraw'>('deposit');
  let contribAmount = $state('');
  let contribSourceAccount = $state('');
  let celebratedGoalName = $state<string | null>(null);
  let phoneSheetGoal = $state<GoalWithDetails | null>(null);

  const accountOptions = $derived(
    data.accounts.map((a) => ({
      value: a.id,
      label: a.isSpendable ? `${a.name} (spendable — reserved)` : `${a.name} (non-spendable — transfer)`
    }))
  );

  const spendableOptions = $derived(
    data.accounts.filter((a) => a.isSpendable).map((a) => ({ value: a.id, label: a.name }))
  );

  const dirSegments = [
    { value: 'deposit', label: 'Add money' },
    { value: 'withdraw', label: 'Withdraw' }
  ] as const;

  const goalPresets = [
    { label: 'Emergency fund', name: 'Emergency fund', target: '3000', monthly: '200' },
    { label: 'Holiday', name: 'Holiday', target: '1500', monthly: '150' },
    { label: 'New phone', name: 'New phone', target: '800', monthly: '100' },
    { label: 'Custom', name: '', target: '', monthly: '50' }
  ] as const;

  function openNewGoal(preset?: { name: string; target: string; monthly: string }) {
    editing = null;
    goalName = preset?.name ?? '';
    goalAccountId = data.accounts[0]?.id ?? '';
    goalTarget = preset?.target ?? '';
    goalMonthly = preset?.monthly ?? '50';
    goalTargetDate = '';
    goalInitialSaved = '0';
    editModalOpen = true;
  }

  function openEditGoal(g: GoalWithDetails) {
    editing = g;
    goalName = g.name;
    goalAccountId = g.accountId;
    goalTarget = (g.targetCents / 100).toFixed(2);
    goalMonthly = (g.monthlyContributionCents / 100).toFixed(2);
    goalTargetDate = g.targetDate ?? '';
    editModalOpen = true;
  }

  function openContribute(g: GoalWithDetails) {
    contribGoal = g;
    contribDir = 'deposit';
    contribAmount = g.monthlyContributionCents > 0 ? (g.monthlyContributionCents / 100).toFixed(2) : '';
    contribSourceAccount = spendableOptions[0]?.value ?? '';
  }

  function formatDeadline(iso: string | null): string {
    if (!iso) return 'No deadline';
    const [y, m] = iso.split('-').map((n) => Number.parseInt(n, 10)) as [number, number];
    const mon = new Intl.DateTimeFormat(preferences.locale, {
      month: 'long',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(y, m - 1, 15)));
    return `Target ${mon}`;
  }

  function handleDndConsider(e: CustomEvent<DndEvent<GoalWithDetails>>) {
    goalList = [...e.detail.items];
  }

  async function handleDndFinalize(e: CustomEvent<DndEvent<GoalWithDetails>>) {
    goalList = [...e.detail.items];
    const res = await fetch('/api/goals/reorder', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderedIds: goalList.map((g) => g.id) })
    });
    if (res.ok) {
      showToast('Goal order saved');
    }
  }
</script>

<svelte:head>
  <title>Goals | {APP_NAME}</title>
</svelte:head>

<div class="goals-page">
  <div class="page-head">
    <h1>Things you’re saving for</h1>
    <Button variant="primary" onclick={() => openNewGoal()}>
      <Plus size={18} weight="bold" aria-hidden="true" />
      <span>New goal</span>
    </Button>
  </div>

  {#if celebratedGoalName}
    <div class="celebrate-banner" role="status" aria-live="polite">
      <div class="celebrate-banner__left">
        <Confetti size={24} weight="fill" aria-hidden="true" />
        <span><strong>{celebratedGoalName}</strong> reached 100%! Nice work.</span>
      </div>
      <Button variant="ink" size="sm" onclick={() => (celebratedGoalName = null)}>Dismiss</Button>
    </div>
  {/if}

  {#if goalList.length === 0}
    <EmptyState
      title="No goals yet"
      description="Pick something to save for, or start from a common goal below."
    >
      {#snippet action()}
        <div class="goal-preset-chips">
          {#each goalPresets as preset (preset.label)}
            <Button
              variant={preset.label === 'Custom' ? 'primary' : 'outline'}
              size="sm"
              onclick={() => openNewGoal(preset)}
            >
              {preset.label}
            </Button>
          {/each}
        </div>
      {/snippet}
    </EmptyState>
  {:else}
    <!-- Phone compact goal rows (< 768px) -->
    <div class="peel-card goals-phone-card goals-phone-only" aria-label="Savings goals">
      {#each goalList as goal (goal.id)}
        <button
          type="button"
          class="goal-compact-row"
          onclick={() => (phoneSheetGoal = goal)}
        >
          <span class="goal-compact-row__pct tabular-nums">{goal.percent}%</span>
          <span class="goal-compact-row__mid">
            <span class="goal-compact-row__top">
              <span class="goal-compact-row__name">{goal.name}</span>
              <span class="goal-compact-row__saved tabular-nums">
                <MoneyAmount
                  cents={goal.savedCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  hideWholeDecimals
                  blurred={preferences.blurAmounts}
                />
              </span>
            </span>
            <span class="goal-compact-row__sub">
              of
              <MoneyAmount
                cents={goal.targetCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
              · {formatDeadline(goal.targetDate)}
            </span>
            <Progress value={goal.savedCents} max={goal.targetCents} label="{goal.name} progress" />
          </span>
          <CaretRight size={16} weight="bold" class="goal-compact-row__chev" aria-hidden="true" />
        </button>
      {/each}
    </div>

    <!-- Desktop grid (>= 768px unchanged) -->
    <p class="reorder-hint goals-desktop-only">Drag cards or press Space + Arrow keys to reorder goals.</p>

    <div
      class="goals-grid goals-desktop-only"
      class:goals-grid--even={goalList.length === 2 || goalList.length === 4}
      aria-label="Savings goals"
      use:dndzone={{
        items: goalList,
        flipDurationMs: preferences.effectiveReducedMotion ? 0 : 200,
        dropTargetStyle: {}
      }}
      onconsider={handleDndConsider}
      onfinalize={(e) => void handleDndFinalize(e)}
    >
      {#each goalList as goal (goal.id)}
        <article
          class="peel-card goal-card"
          animate:flip={{ duration: preferences.effectiveReducedMotion ? 0 : 200 }}
        >
          <div class="goal-card__top">
            <div class="goal-card__title-wrap">
              <DotsSixVertical size={18} weight="bold" class="drag-icon" aria-hidden="true" />
              <h2>{goal.name}</h2>
            </div>
            <span class="muted tabular-nums">{goal.percent}%</span>
          </div>

          <div class="goal-card__amounts">
            <p class="goal-card__saved font-display">
              <MoneyAmount
                cents={goal.savedCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
            </p>
            <p class="muted">
              of
              <MoneyAmount
                cents={goal.targetCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
              · {goal.accountName}
            </p>
          </div>

          <div class="goal-card__meta">
            <span class="meta-strong">{formatDeadline(goal.targetDate)}</span>
            <span class="muted tabular-nums">
              <MoneyAmount
                cents={goal.monthlyContributionCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
              a month
            </span>
          </div>

          <Progress value={goal.savedCents} max={goal.targetCents} label="{goal.name} progress" />

          <div class="goal-card__actions">
            <Button variant="primary" size="sm" onclick={() => openContribute(goal)}>
              + Add money
            </Button>
            <Button variant="secondary" size="sm" onclick={() => openEditGoal(goal)}>Edit</Button>
          </div>
        </article>
      {/each}
    </div>
  {/if}
  <!-- Floating + button on phone above bottom bar -->
  <button
    type="button"
    class="goals-phone-fab goals-phone-only"
    aria-label="New goal"
    onclick={() => openNewGoal()}
  >
    <Plus size={24} weight="bold" aria-hidden="true" />
  </button>
</div>

<!-- Phone Goal Detail Bottom Sheet -->
<Modal
  open={phoneSheetGoal !== null}
  onOpenChange={(open) => {
    if (!open) phoneSheetGoal = null;
  }}
  title={phoneSheetGoal?.name ?? 'Goal'}
  variant="sheet"
  maxWidth="480px"
>
  {#if phoneSheetGoal}
    {@const g = phoneSheetGoal}
    <div class="goal-sheet">
      <p class="goal-sheet__amt font-display tabular-nums">
        <MoneyAmount
          cents={g.savedCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          hideWholeDecimals
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="muted">
        of
        <MoneyAmount
          cents={g.targetCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          hideWholeDecimals
          blurred={preferences.blurAmounts}
        />
        ({g.percent}%) · {g.accountName} · {formatDeadline(g.targetDate)}
      </p>
      <Progress value={g.savedCents} max={g.targetCents} label="{g.name} progress" />
      <div class="goal-sheet__actions">
        <Button
          variant="primary"
          fullWidth
          onclick={() => {
            const target = g;
            phoneSheetGoal = null;
            openContribute(target);
          }}
        >
          + Add money / Withdraw
        </Button>
        <Button
          variant="secondary"
          fullWidth
          onclick={() => {
            const target = g;
            phoneSheetGoal = null;
            openEditGoal(target);
          }}
        >
          Edit goal
        </Button>
      </div>
    </div>
  {/if}
</Modal>
<Modal
  bind:open={editModalOpen}
  title={editing ? `Edit ${editing.name}` : 'New goal'}
  maxWidth="480px"
>
  <form
    method="POST"
    action={editing ? '?/updateGoal' : '?/createGoal'}
    class="modal-form"
    use:enhance={() => {
      return async ({ result, update }) => {
        await update();
        if (result.type === 'success') {
          editModalOpen = false;
          showToast(editing ? 'Goal updated' : 'Goal created');
        }
      };
    }}
  >
    {#if editing}
      <input type="hidden" name="id" value={editing.id} />
    {/if}

    <Field
      id="goal-name"
      name="name"
      label="Goal name"
      bind:value={goalName}
      placeholder="e.g. Summer trip"
      required
    />

    <Select
      id="goal-account"
      name="accountId"
      label="Linked account"
      options={accountOptions}
      bind:value={goalAccountId}
    />

    <div class="two-col">
      <Field
        id="goal-target"
        name="target"
        label="Target amount"
        bind:value={goalTarget}
        placeholder="1200"
        inputmode="decimal"
        required
      />
      <Field
        id="goal-monthly"
        name="monthly"
        label="Monthly plan"
        bind:value={goalMonthly}
        placeholder="94"
        inputmode="decimal"
      />
    </div>

    <div class="two-col">
      <Field
        id="goal-deadline"
        name="targetDate"
        type="date"
        label="Target date (optional)"
        bind:value={goalTargetDate}
      />

      {#if !editing}
        <Field
          id="goal-initial"
          name="initialSaved"
          label="Already saved"
          bind:value={goalInitialSaved}
          placeholder="0"
          inputmode="decimal"
        />
      {/if}
    </div>

    {#if form?.goalError}
      <p class="form-error" role="alert">{form.goalError}</p>
    {/if}

    <div class="modal-actions">
      <Button type="submit" variant="primary">{editing ? 'Save goal' : 'Create goal'}</Button>
    </div>
  </form>

  {#if editing}
    <form
      method="POST"
      action="?/deleteGoal"
      use:enhance={() => {
        return async ({ result, update }) => {
          await update();
          if (result.type === 'success') {
            editModalOpen = false;
            showToast('Goal deleted');
          }
        };
      }}
    >
      <input type="hidden" name="id" value={editing.id} />
      <Button type="submit" variant="danger" size="sm">Delete goal</Button>
    </form>
  {/if}
</Modal>

<!-- Add / Withdraw Money Modal -->
<Modal
  open={contribGoal !== null}
  onOpenChange={(open) => {
    if (!open) contribGoal = null;
  }}
  title={contribGoal ? contribGoal.name : 'Goal money'}
  description={contribGoal
    ? contribGoal.accountIsSpendable
      ? `Linked to spendable account (${contribGoal.accountName}): reserves money out of Safe to spend.`
      : `Linked to non-spendable account (${contribGoal.accountName}): records a transfer automatically.`
    : undefined}
  maxWidth="440px"
>
  {#if contribGoal}
    <form
      method="POST"
      action="?/contribute"
      class="modal-form"
      use:enhance={() => {
        const activeName = contribGoal?.name ?? 'Goal';
        const activeDir = contribDir;
        return async ({ result, update }) => {
          await update();
          if (result.type === 'success') {
            const payload = result.data as { justCompleted?: boolean } | undefined;
            contribGoal = null;
            if (payload?.justCompleted) {
              celebratedGoalName = activeName;
            }
            showToast(activeDir === 'withdraw' ? 'Withdrew from goal' : 'Added to goal');
          }
        };
      }}
    >
      <input type="hidden" name="goalId" value={contribGoal.id} />

      <SegmentedControl
        name="direction"
        ariaLabel="Deposit or withdraw"
        options={dirSegments}
        bind:value={contribDir}
        fullWidth
      />

      <Field
        id="contrib-amount"
        name="amount"
        label="Amount"
        bind:value={contribAmount}
        placeholder="50.00"
        inputmode="decimal"
        required
      />

      {#if !contribGoal.accountIsSpendable && spendableOptions.length > 0}
        <Select
          id="contrib-source"
          name="sourceAccountId"
          label={contribDir === 'deposit' ? 'Transfer from account' : 'Transfer back to account'}
          options={spendableOptions}
          bind:value={contribSourceAccount}
        />
      {/if}

      {#if form?.contribError}
        <p class="form-error" role="alert">{form.contribError}</p>
      {/if}

      <Button type="submit" variant="primary">
        {contribDir === 'withdraw' ? 'Withdraw money' : 'Add money'}
      </Button>
    </form>
  {/if}
</Modal>

<style>
  .goals-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .reorder-hint {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .celebrate-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 20px;
    border-radius: var(--radius-card);
    background-color: var(--lime);
    color: var(--ink);
    animation: pop-in var(--dur-base) var(--ease-out) both;
  }

  .celebrate-banner__left {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 1rem;
  }

  @keyframes pop-in {
    from {
      opacity: 0;
      transform: translateY(-6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .goal-preset-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .goals-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
    align-items: stretch;
  }

  .goals-grid--even {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @media (min-width: 961px) {
    :global(:root[data-width='wide']) .goals-grid,
    :global(:root[data-width='full']) .goals-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }

    :global(:root[data-width='wide']) .goals-grid--even,
    :global(:root[data-width='full']) .goals-grid--even {
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    }
  }

  .goal-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
    height: 100%;
    cursor: grab;
  }

  .goal-card__top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .goal-card__title-wrap {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .goal-card__title-wrap :global(.drag-icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .goal-card__amounts {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .goal-card__saved {
    font-size: clamp(2rem, 3vw, 2.5rem);
    line-height: 1.05;
  }

  .goal-card__meta {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    font-size: 0.875rem;
  }

  .meta-strong {
    font-weight: 600;
  }

  .muted {
    color: var(--muted);
    font-size: 0.875rem;
  }

  .goal-card__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: auto;
    padding-top: 4px;
  }

  .modal-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .modal-actions {
    display: flex;
    gap: 10px;
  }

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .goals-phone-only {
    display: none;
  }

  .goal-sheet {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .goal-sheet__amt {
    font-size: 2rem;
    line-height: 1.1;
  }

  .goal-sheet__actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 6px;
  }

  @media (max-width: 767px) {
    .goals-desktop-only {
      display: none !important;
    }

    .goals-phone-only {
      display: flex;
    }

    .goals-phone-card {
      flex-direction: column;
      gap: 8px;
      padding: 14px;
      border-radius: 22px;
    }

    .goal-compact-row {
      width: 100%;
      min-height: 70px;
      padding: 12px 14px;
      border: 0;
      border-radius: var(--radius-row);
      background-color: var(--raised);
      color: var(--text);
      text-align: start;
      display: flex;
      align-items: center;
      gap: 12px;
      cursor: pointer;
    }

    .goal-compact-row:active {
      background-color: var(--raised-hover);
    }

    .goal-compact-row__pct {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 42px;
      height: 42px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border-subtle);
      font-size: 0.75rem;
      font-weight: 700;
      flex-shrink: 0;
    }

    .goal-compact-row__mid {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
      flex: 1;
    }

    .goal-compact-row__top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }

    .goal-compact-row__name {
      font-size: 0.9375rem;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }

    .goal-compact-row__saved {
      font-size: 0.9375rem;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .goal-compact-row__sub {
      font-size: 0.75rem;
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .goal-compact-row :global(.goal-compact-row__chev) {
      color: var(--muted);
      flex-shrink: 0;
    }

    .goals-phone-fab {
      position: fixed;
      right: calc(16px + env(safe-area-inset-right, 0px));
      bottom: calc(82px + env(safe-area-inset-bottom, 0px));
      z-index: 55;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 56px;
      border: 0;
      border-radius: var(--radius-pill);
      background-color: var(--lime);
      color: var(--ink);
      cursor: pointer;
    }
  }

  @media (max-width: 960px) {
    .goals-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 620px) {
    .goals-grid,
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
