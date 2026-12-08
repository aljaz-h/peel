<script lang="ts">
  import { enhance } from '$app/forms';
  import { onMount } from 'svelte';
  import { APP_NAME, MIN_PASSWORD_LENGTH, SUPPORTED_CURRENCIES } from '#lib/config';
  import { BrandLogo, Button, Field, Select } from '#lib/components/ui';
  import type { ActionData } from './$types';

  interface Props {
    form: ActionData;
  }

  let { form }: Props = $props();

  let username = $state('');
  let password = $state('');
  let confirmPassword = $state('');
  let currencyCode = $state('EUR');
  let timezone = $state('UTC');
  let submitting = $state(false);

  $effect(() => {
    if (form?.values?.username) username = form.values.username;
    if (form?.values?.currencyCode) currencyCode = form.values.currencyCode;
  });

  onMount(() => {
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      timezone = 'UTC';
    }
  });

  const currencyOptions = SUPPORTED_CURRENCIES.map((c) => ({
    value: c.code,
    label: c.label
  }));
</script>

<svelte:head>
  <title>First-run setup | {APP_NAME}</title>
</svelte:head>

<div class="auth-page">
  <section class="brand-panel" aria-label="{APP_NAME} introduction">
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

      <h1>Set up {APP_NAME}</h1>
      <p class="subtitle">Create your private account on this server. No cloud, no telemetry.</p>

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
        <input type="hidden" name="timezone" value={timezone} />

        <Field
          id="setup-username"
          name="username"
          label="Username"
          bind:value={username}
          placeholder="your username"
          required
          minlength={3}
          maxlength={32}
          autocomplete="username"
          autocorrect="off"
          autocapitalize="none"
          spellcheck={false}
          enterkeyhint="next"
          error={form?.errors?.username ?? null}
        />

        <Field
          id="setup-password"
          name="password"
          type="password"
          label="Password"
          hint="At least {MIN_PASSWORD_LENGTH} characters."
          bind:value={password}
          placeholder="choose a strong password"
          required
          minlength={MIN_PASSWORD_LENGTH}
          autocomplete="new-password"
          enterkeyhint="next"
          error={form?.errors?.password ?? null}
        />

        <Field
          id="setup-confirm"
          name="confirmPassword"
          type="password"
          label="Confirm password"
          bind:value={confirmPassword}
          placeholder="repeat your password"
          required
          minlength={MIN_PASSWORD_LENGTH}
          autocomplete="new-password"
          enterkeyhint="next"
          error={form?.errors?.confirmPassword ?? null}
        />

        <Select
          id="setup-currency"
          name="currencyCode"
          label="Currency"
          options={currencyOptions}
          bind:value={currencyCode}
        />

        <div class="form-submit">
          <Button type="submit" variant="primary" fullWidth disabled={submitting}>
            {submitting ? 'Creating account…' : `Start using ${APP_NAME}`}
          </Button>
        </div>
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
    max-width: 400px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .form-wrap__mobile-logo {
    display: none;
    margin-bottom: 8px;
  }

  .subtitle {
    color: var(--muted);
    font-size: 0.9375rem;
    margin-bottom: 8px;
  }

  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .form-submit {
    margin-top: 8px;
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
