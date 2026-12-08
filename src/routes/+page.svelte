<script lang="ts">
  import Plus from 'phosphor-svelte/lib/Plus';
  import { APP_NAME } from '#lib/config';
  import { Button, MoneyAmount, TickBar } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  const monthLabel = $derived.by(() => {
    const [y, m] = data.currentMonth.split('-').map((n) => Number.parseInt(n, 10)) as [
      number,
      number
    ];
    return new Intl.DateTimeFormat(preferences.locale, {
      month: 'long',
      timeZone: 'UTC'
    }).format(new Date(Date.UTC(y, m - 1, 15)));
  });

  const spentRatio = $derived.by(() => {
    const base = Math.max(data.summary.inThisMonthCents, data.summary.spentCents);
    return base <= 0 ? 0 : Math.min(1, data.summary.spentCents / base);
  });
</script>

<svelte:head>
  <title>Home | {APP_NAME}</title>
</svelte:head>

<div class="home">
  <h1 class="home__title">Your money at a glance.</h1>

  <div class="home-grid">
    <section class="peel-card peel-card--lime hero-card" aria-labelledby="hero-label">
      <p id="hero-label" class="hero-card__label">Spendable balance</p>
      <p class="hero-card__amount font-display">
        <MoneyAmount
          cents={data.summary.spendableBalanceCents}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="hero-card__sub">
        Across your active spendable accounts. Safe to spend and forecast timeline arrive in Phase 3.
      </p>
      <div class="hero-card__actions">
        <Button variant="ink" onclick={() => quickAddModal.openNew()}>
          <Plus size={18} weight="bold" aria-hidden="true" />
          <span>Add expense</span>
        </Button>
        <Button href="/money" variant="ink-outline">View money</Button>
      </div>
    </section>

    <div class="home-side">
      <section class="peel-card status-card" aria-labelledby="accounts-overview-title">
        <div class="status-card__head">
          <h2 id="accounts-overview-title">Accounts</h2>
          <a href="/settings#accounts" class="text-link">Manage</a>
        </div>

        <div class="status-rows">
          {#each data.accounts as acct (acct.id)}
            <div class="status-row">
              <span>
                {acct.name}
                {#if !acct.isSpendable}
                  <span class="tag-muted"> · non-spendable</span>
                {/if}
              </span>
              <strong class="tabular-nums">
                <MoneyAmount
                  cents={acct.balanceCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  blurred={preferences.blurAmounts}
                />
              </strong>
            </div>
          {/each}
        </div>
      </section>

      <section class="peel-card tick-preview" aria-labelledby="month-bar-title">
        <div class="status-card__head">
          <h2 id="month-bar-title">{monthLabel}</h2>
          <span class="muted">
            <MoneyAmount
              cents={data.summary.inThisMonthCents}
              currencyCode={preferences.currencyCode}
              locale={preferences.locale}
              hideWholeDecimals
              blurred={preferences.blurAmounts}
            />
            in
          </span>
        </div>

        <TickBar
          limeRatio={spentRatio}
          skyRatio={0}
          ariaLabel="{monthLabel} spending progress"
        />

        <p class="tick-legend">
          <span>
            Spent
            <strong>
              <MoneyAmount
                cents={data.summary.spentCents}
                currencyCode={preferences.currencyCode}
                locale={preferences.locale}
                hideWholeDecimals
                blurred={preferences.blurAmounts}
              />
            </strong>
          </span>
        </p>
      </section>
    </div>
  </div>
</div>

<style>
  .home {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .home__title {
    margin-bottom: 4px;
  }

  .home-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 20px;
    align-items: start;
  }

  .hero-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 32px;
  }

  .hero-card__label {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .hero-card__amount {
    font-size: clamp(3rem, 6vw, 4.75rem);
    line-height: 1;
    letter-spacing: -0.03em;
  }

  .hero-card__sub {
    font-size: 0.9375rem;
    max-width: 44ch;
  }

  .hero-card__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 12px;
  }

  .home-side {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .status-card,
  .tick-preview {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .status-card__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .text-link {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--sky-text);
  }

  .muted,
  .tag-muted {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .status-rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    font-size: 0.9375rem;
  }

  .tick-legend {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .tick-legend strong {
    color: var(--text);
  }

  @media (max-width: 860px) {
    .home-grid {
      grid-template-columns: 1fr;
    }

    .hero-card {
      padding: 24px;
    }
  }
</style>
