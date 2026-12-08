<script lang="ts">
  import { enhance } from '$app/forms';
  import { onMount } from 'svelte';
  import { APP_NAME } from '#lib/config';
  import { BrandLogo, Button, Field, Switch } from '#lib/components/ui';
  import { clearFinancialPageCaches, countOfflineTransactions } from '#lib/offline/queue';
  import type { ActionData } from './$types';

  interface Props {
    form: ActionData;
  }

  let { form }: Props = $props();

  let username = $state('');
  let password = $state('');
  let remember = $state(false);
  let submitting = $state(false);
  let pendingOfflineCount = $state(0);

  $effect(() => {
    if (form?.username) username = form.username;
    if (typeof form?.remember === 'boolean') remember = form.remember;
  });

  onMount(() => {
    // Defensively purge any cached financial HTML pages on the login screen (never touches IndexedDB)
    void clearFinancialPageCaches();
    void countOfflineTransactions().then((n) => {
      pendingOfflineCount = n;
    });
  });
</script>

<svelte:head>
  <title>Log in | {APP_NAME}</title>
</svelte:head>

<div class="auth-page">
  <section class="brand-panel" aria-label="{APP_NAME} brand">
    <div class="brand-panel__top">
      <BrandLogo surface="lime" height={30} />
    </div>

    <div class="brand-panel__center">
      <p class="brand-panel__headline font-display">Know what’s<br />coming.</p>
    </div>

    <p class="brand-panel__foot">Your money, on your own server.</p>
  </section>

  <main class="form-panel">
    <div class="form-wrap">
      <div class="form-wrap__mobile-logo">
        <BrandLogo height={28} />
      </div>

      <h1>Hey, welcome back</h1>

      {#if pendingOfflineCount > 0}
        <p class="banner-info" role="status">
          {`${pendingOfflineCount} unsynced offline ${pendingOfflineCount === 1 ? 'entry is' : 'entries are'} saved on this device and will sync as soon as you log in.`}
        </p>
      {/if}

      {#if form?.formError}
        <p class="banner-error" role="alert">{form.formError}</p>
      {/if}

      <form
        method="POST"
        class="auth-form"
        use:enhance={() => {
          submitting = true;
          return async ({ update }) => {
            submitting = false;
            await update();
          };
        }}
      >
        <Field
          id="login-username"
          name="username"
          label="Username"
          bind:value={username}
          placeholder="your username"
          required
          autocomplete="username"
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          enterkeyhint="next"
          error={form?.errors?.username ?? null}
        />

        <Field
          id="login-password"
          name="password"
          type="password"
          label="Password"
          bind:value={password}
          placeholder="your password"
          required
          autocomplete="current-password"
          enterkeyhint="done"
          error={form?.errors?.password ?? null}
        />

        <div class="remember-row">
          <Switch
            id="login-remember"
            name="remember"
            label="Keep me logged in"
            bind:checked={remember}
          />
        </div>

        <Button type="submit" variant="primary" fullWidth disabled={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
    </div>
  </main>
</div>

<style>
  .auth-page {
    min-height: 100dvh;
    display: grid;
    grid-template-columns: minmax(320px, 1.05fr) 1fr;
    gap: 24px;
    padding: 20px;
    background-color: var(--bg);
  }

  .brand-panel {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 40px;
    border-radius: var(--radius-card);
    background-color: var(--lime);
    color: var(--ink);
  }

  .brand-panel__headline {
    font-size: clamp(2.75rem, 5vw, 4.5rem);
    line-height: 1.02;
    letter-spacing: -0.03em;
  }

  .brand-panel__foot {
    font-size: 1rem;
    font-weight: 500;
  }

  .form-panel {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .form-wrap {
    width: 100%;
    max-width: 390px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .form-wrap__mobile-logo {
    display: none;
  }

  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .remember-row {
    margin-top: 8px;
  }

  .banner-info {
    padding: 12px 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    border: 1px solid var(--border);
    color: var(--text);
    font-size: 0.875rem;
    line-height: 1.4;
  }

  .banner-error {
    padding: 12px 16px;
    border-radius: var(--radius-row);
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.9375rem;
    font-weight: 600;
  }

  @media (max-width: 860px) {
    .auth-page {
      grid-template-columns: 1fr;
      padding: 16px;
    }

    .brand-panel {
      display: none;
    }

    .form-wrap__mobile-logo {
      display: block;
    }
  }
</style>
