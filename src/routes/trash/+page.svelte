<script lang="ts">
  import { enhance } from '$app/forms';
  import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { APP_NAME } from '#lib/config';
  import { Button, EmptyState, MoneyAmount, Table, showToast } from '#lib/components/ui';
  import { formatShortDate } from '#lib/domain/dates';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const columns = [
    { key: 'date', label: 'Date' },
    { key: 'what', label: 'What' },
    { key: 'account', label: 'Account' },
    { key: 'amount', label: 'Amount', align: 'right' as const },
    { key: 'actions', label: 'Actions', align: 'right' as const }
  ] as const;
</script>

<svelte:head>
  <title>Trash | {APP_NAME}</title>
</svelte:head>

<div class="trash-page">
  <div class="page-head">
    <div>
      <h1>Trash</h1>
      <p class="subtitle">Restore deleted entries or remove them permanently.</p>
    </div>

    {#if data.items.length > 0}
      <form
        method="POST"
        action="?/empty"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update();
            if (result.type === 'success') showToast('Trash emptied');
          };
        }}
      >
        <Button type="submit" variant="danger">Empty trash</Button>
      </form>
    {/if}
  </div>

  {#if data.items.length === 0}
    <EmptyState
      title="Trash is empty"
      description="Deleted transactions appear here so you can restore them anytime."
    >
      {#snippet action()}
        <Button href="/money" variant="secondary">Back to Money</Button>
      {/snippet}
    </EmptyState>
  {:else}
    <section class="peel-card" aria-label="Deleted transactions">
      <Table caption="Deleted transactions" {columns}>
        {#each data.items as row (row.id)}
          <tr>
            <td data-label="Date" class="muted">
              {formatShortDate(row.date, preferences.locale)}
            </td>
            <th scope="row" data-label="What" class="what">{row.description}</th>
            <td data-label="Account" class="muted">{row.accountName}</td>
            <td data-label="Amount" class="amount">
              <MoneyAmount
                cents={row.signedAmountCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                showSign
                blurred={preferences.blurAmounts}
              />
            </td>
            <td data-label="Actions" class="actions">
              <div class="action-group">
                <form
                  method="POST"
                  action="?/restore"
                  use:enhance={() => {
                    return async ({ result, update }) => {
                      await update();
                      if (result.type === 'success') showToast('Entry restored');
                    };
                  }}
                >
                  <input type="hidden" name="id" value={row.id} />
                  <Button type="submit" variant="secondary" size="sm">
                    <ArrowCounterClockwise size={16} weight="bold" aria-hidden="true" />
                    <span>Restore</span>
                  </Button>
                </form>

                <form
                  method="POST"
                  action="?/deletePermanent"
                  use:enhance={() => {
                    return async ({ result, update }) => {
                      await update();
                      if (result.type === 'success') showToast('Deleted permanently');
                    };
                  }}
                >
                  <input type="hidden" name="id" value={row.id} />
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    ariaLabel="Delete {row.description} permanently"
                  >
                    <Trash size={16} weight="bold" aria-hidden="true" />
                  </Button>
                </form>
              </div>
            </td>
          </tr>
        {/each}
      </Table>
    </section>
  {/if}
</div>

<style>
  .trash-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .subtitle {
    margin-top: 4px;
    color: var(--muted);
    font-size: 0.9375rem;
  }

  .muted {
    color: var(--muted);
  }

  .what {
    text-align: start;
    font-weight: 600;
  }

  .amount {
    text-align: end;
    font-weight: 600;
    white-space: nowrap;
  }

  .actions {
    text-align: end;
  }

  .action-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
</style>
