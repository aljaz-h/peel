<script lang="ts">
  import { enhance } from '$app/forms';
  import { startAuthentication } from '@simplewebauthn/browser';
  import { onMount } from 'svelte';
  import { APP_NAME } from '#lib/config';
  import { BrandLogo, Button, Field, Switch } from '#lib/components/ui';
  import { clearFinancialPageCaches, countOfflineTransactions } from '#lib/offline/queue';
  import type { ActionData, PageData } from './$types';

  interface Props {
    data: PageData;
    form: ActionData;
  }

  let { data, form }: Props = $props();

  let username = $state('');
  let password = $state('');
  let remember = $state(false);
  let otpCode = $state('');
  let useRecoveryCode = $state(false);
  let submitting = $state(false);
  let passkeyBusy = $state(false);
  let passkeyError = $state<string | null>(null);
  let pendingOfflineCount = $state(0);

  const showTwoFactor = $derived(
    typeof form?.requiresTwoFactor === 'boolean'
      ? form.requiresTwoFactor
      : data.requiresTwoFactor
  );

  $effect(() => {
    if (form?.username) username = form.username;
    if (typeof form?.remember === 'boolean') remember = form.remember;
    if (form && 'useRecoveryCode' in form && typeof form.useRecoveryCode === 'boolean') {
      useRecoveryCode = form.useRecoveryCode;
    }
  });

  onMount(() => {
    void clearFinancialPageCaches();
    void countOfflineTransactions().then((n) => {
      pendingOfflineCount = n;
    });
  });

  async function loginWithPasskey() {
    if (passkeyBusy) return;
    passkeyError = null;
    passkeyBusy = true;
    try {
      const optRes = await fetch('/api/auth/passkey/login-options', { method: 'POST' });
      const optData = (await optRes.json().catch(() => null)) as {
        ok?: boolean;
        challengeId?: string;
        options?: Parameters<typeof startAuthentication>[0]['optionsJSON'];
        error?: string;
      } | null;
      if (!optRes.ok || !optData?.ok || !optData.challengeId || !optData.options) {
        passkeyError = optData?.error ?? 'Could not start passkey sign-in.';
        return;
      }

      const authResponse = await startAuthentication({ optionsJSON: optData.options });
      const verRes = await fetch('/api/auth/passkey/login-verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          challengeId: optData.challengeId,
          remember,
          response: authResponse
        })
      });
      const verData = (await verRes.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!verRes.ok || !verData?.ok) {
        passkeyError = verData?.error ?? 'Passkey sign-in failed.';
        return;
      }
      window.location.replace('/');
    } catch (err) {
      passkeyError =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Passkey prompt was cancelled.'
          : 'Passkey sign-in failed (passkeys require HTTPS and a stable ORIGIN).';
    } finally {
      passkeyBusy = false;
    }
  }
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

      {#if showTwoFactor}
        <h1>Two-factor check</h1>
        <p class="muted">
          {useRecoveryCode
            ? 'Enter one of your saved one-time recovery codes.'
            : 'Enter the 6-digit code from your authenticator app.'}
        </p>

        {#if form?.formError}
          <p class="banner-error" role="alert">{form.formError}</p>
        {/if}

        <form
          method="POST"
          action="?/verify2fa"
          class="auth-form"
          use:enhance={() => {
            submitting = true;
            return async ({ update }) => {
              submitting = false;
              await update();
            };
          }}
        >
          <input type="hidden" name="useRecoveryCode" value={useRecoveryCode ? 'true' : 'false'} />
          <Field
            id="login-otp"
            name="code"
            label={useRecoveryCode ? 'Recovery code' : '6-digit code'}
            bind:value={otpCode}
            placeholder={useRecoveryCode ? 'XXXX-XXXX' : '000000'}
            inputmode={useRecoveryCode ? 'text' : 'numeric'}
            autocomplete="one-time-code"
            required
          />

          <div class="twofa-actions">
            <Button type="submit" variant="primary" fullWidth disabled={submitting}>
              {submitting ? 'Verifying…' : 'Verify'}
            </Button>

            <Button
              type="button"
              variant="text"
              onclick={() => {
                useRecoveryCode = !useRecoveryCode;
                otpCode = '';
              }}
            >
              {useRecoveryCode ? 'Use authenticator code' : 'Use recovery code'}
            </Button>
          </div>
        </form>

        <form method="POST" action="?/cancel2fa" use:enhance>
          <Button type="submit" variant="secondary" size="sm">Back to password</Button>
        </form>
      {:else}
        <h1>Hey, welcome back</h1>

        {#if pendingOfflineCount > 0}
          <p class="banner-info" role="status">
            {`${pendingOfflineCount} unsynced offline ${pendingOfflineCount === 1 ? 'entry is' : 'entries are'} saved on this device and will sync as soon as you log in.`}
          </p>
        {/if}

        {#if form?.formError || passkeyError}
          <p class="banner-error" role="alert">{form?.formError ?? passkeyError}</p>
        {/if}

        <form
          method="POST"
          action="?/login"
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

          {#if data.hasPasskeys}
            <Button
              type="button"
              variant="secondary"
              fullWidth
              disabled={passkeyBusy}
              onclick={() => void loginWithPasskey()}
            >
              {passkeyBusy ? 'Waiting for passkey…' : 'Sign in with a passkey'}
            </Button>
          {/if}
        </form>
      {/if}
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

  .muted {
    font-size: 0.9375rem;
    color: var(--muted);
  }

  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .twofa-actions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: flex-start;
  }

  .remember-row {
    margin-top: 4px;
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
