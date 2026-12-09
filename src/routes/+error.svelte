<script lang="ts">
  import { page } from '$app/state';
  import { APP_NAME } from '#lib/config';
  import { Button } from '#lib/components/ui';

  const status = $derived(page.status);
  const headline = $derived(
    status === 404
      ? 'Page not found'
      : status === 403
        ? 'Access denied'
        : 'Something went wrong'
  );
  const description = $derived(
    status === 404
      ? 'That screen does not exist or may have moved.'
      : 'Peel hit an unexpected error. Your saved data is safe — try heading back home.'
  );
</script>

<svelte:head>
  <title>{status} — {headline} | {APP_NAME}</title>
</svelte:head>

<main class="err-shell">
  <section class="peel-card err-card" role="alert">
    <p class="err-code tabular-nums">{status}</p>
    <h1 class="font-display">{headline}</h1>
    <p class="err-desc">{description}</p>
    <div class="err-actions">
      <Button href="/" variant="primary">Back to Home</Button>
      <Button type="button" variant="outline" onclick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  </section>
</main>

<style>
  .err-shell {
    min-height: 70dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .err-card {
    max-width: 440px;
    width: 100%;
    padding: 28px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .err-code {
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--coral-text);
  }

  .err-card h1 {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text);
  }

  .err-desc {
    font-size: 0.9375rem;
    color: var(--muted);
  }

  .err-actions {
    display: flex;
    gap: 10px;
    margin-top: 6px;
  }
</style>
