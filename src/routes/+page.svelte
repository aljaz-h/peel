<script lang="ts">
  import { APP_NAME } from '#lib/config';
  import { Button, MoneyAmount, TickBar } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();
</script>

<svelte:head>
  <title>Home | {APP_NAME}</title>
</svelte:head>

<div class="home">
  <h1 class="home__title">Welcome to {APP_NAME}.</h1>

  <div class="home-grid">
    <section class="peel-card peel-card--lime hero-card" aria-labelledby="hero-label">
      <p id="hero-label" class="hero-card__label">Ready on your server</p>
      <p class="hero-card__amount font-display">
        <MoneyAmount
          cents={0}
          currencyCode={preferences.currencyCode}
          locale={preferences.locale}
          blurred={preferences.blurAmounts}
        />
      </p>
      <p class="hero-card__sub">
        Signed in as <strong>{data.user?.username}</strong>. Accounts, transactions, and quick add arrive in Phase 1B.
      </p>
      <div class="hero-card__actions">
        <Button href="/settings" variant="ink">Open settings</Button>
      </div>
    </section>

    <div class="home-side">
      <section class="peel-card status-card" aria-labelledby="setup-summary-title">
        <div class="status-card__head">
          <h2 id="setup-summary-title">Workspace ready</h2>
          <span class="muted">{preferences.currencyCode}</span>
        </div>

        <div class="status-rows">
          <div class="status-row">
            <span>Default accounts seeded</span>
            <strong class="tabular-nums">{data.accountCount}</strong>
          </div>
          <div class="status-row">
            <span>Default categories seeded</span>
            <strong class="tabular-nums">{data.categoryCount}</strong>
          </div>
          <div class="status-row">
            <span>Privacy mode</span>
            <strong>{preferences.blurAmounts ? 'Amounts hidden' : 'Amounts visible'}</strong>
          </div>
        </div>
      </section>

      <section class="peel-card tick-preview" aria-labelledby="month-bar-title">
        <div class="status-card__head">
          <h2 id="month-bar-title">This month</h2>
          <span class="muted">No entries yet</span>
        </div>
        <TickBar
          limeRatio={0}
          skyRatio={0}
          ariaLabel="No spending or bills recorded yet this month"
        />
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

  .muted {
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

  @media (max-width: 860px) {
    .home-grid {
      grid-template-columns: 1fr;
    }

    .hero-card {
      padding: 24px;
    }
  }
</style>
