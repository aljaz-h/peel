<script lang="ts">
  import { enhance } from '$app/forms';
  import { beforeNavigate } from '$app/navigation';
  import SignOut from 'phosphor-svelte/lib/SignOut';
  import { APP_NAME, MIN_PASSWORD_LENGTH } from '#lib/config';
  import SecuritySettingsCard from '#lib/components/features/SecuritySettingsCard.svelte';
  import { Button, Field, Modal, showToast } from '#lib/components/ui';
  import {
    clearFinancialPageCaches,
    countOfflineTransactions,
    flushOfflineQueue
  } from '#lib/offline/queue';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let currentPassword = $state('');
  let newPassword = $state('');
  let passwordError = $state<string | null>(null);
  let passwordDirty = $derived(currentPassword.length > 0 || newPassword.length > 0);

  let logoutConfirmCount = $state(0);
  let loggingOut = $state(false);

  beforeNavigate(({ cancel }) => {
    if (passwordDirty && typeof window !== 'undefined') {
      if (!window.confirm('You have an unsaved password change. Leave this section?')) {
        cancel();
      }
    }
  });

  async function executeLogout() {
    loggingOut = true;
    try {
      await clearFinancialPageCaches();
      await fetch('/settings?/logout', {
        method: 'POST',
        body: new FormData()
      }).catch(() => {});
      logoutConfirmCount = 0;
      window.location.replace('/login');
    } finally {
      loggingOut = false;
    }
  }

  async function requestLogout() {
    if (loggingOut) return;
    let pending = await countOfflineTransactions();
    if (pending > 0 && navigator.onLine) {
      const res = await flushOfflineQueue();
      pending = res.remaining;
    }
    if (pending > 0) {
      logoutConfirmCount = pending;
      return;
    }
    await executeLogout();
  }
</script>

<svelte:head>
  <title>Security · Settings | {APP_NAME}</title>
</svelte:head>

<section class="peel-card sec-card" data-setting-id="change-password" aria-labelledby="pw-heading">
  <div class="sec-head">
    <h2 id="pw-heading">Change password</h2>
    <p class="sec-sub">Signed in as <strong>{data.user?.username}</strong>.</p>
  </div>

  <form
    method="POST"
    action="/settings?/changePassword"
    class="sec-form"
    use:enhance={() => {
      passwordError = null;
      return async ({ result }) => {
        if (result.type === 'success') {
          currentPassword = '';
          newPassword = '';
          showToast('Password updated');
        } else if (result.type === 'failure') {
          passwordError =
            (result.data as { passwordError?: string } | undefined)?.passwordError ??
            'Could not update password.';
        }
      };
    }}
  >
    <div class="two-col">
      <Field
        id="sec-cur-pw"
        name="currentPassword"
        label="Current password"
        type="password"
        autocomplete="current-password"
        bind:value={currentPassword}
      />
      <Field
        id="sec-new-pw"
        name="newPassword"
        label="New password"
        type="password"
        autocomplete="new-password"
        hint="At least {MIN_PASSWORD_LENGTH} characters."
        bind:value={newPassword}
      />
    </div>

    {#if passwordError}
      <p class="form-error" role="alert">{passwordError}</p>
    {/if}

    <div>
      <Button type="submit" variant="primary" size="sm" disabled={!passwordDirty}>
        Save password
      </Button>
    </div>
  </form>
</section>

<div data-setting-id="two-factor">
  <SecuritySettingsCard
    twoFactorEnabled={data.security.enabled}
    remainingRecoveryCodes={data.security.remainingRecoveryCodes}
    passkeys={data.security.passkeys}
    secretsKeyConfigured={data.autoBackup.secretsKeyConfigured}
  />
</div>

<section class="peel-card sec-card" data-setting-id="active-sessions" aria-labelledby="sessions-heading">
  <div class="sessions-row">
    <div>
      <h2 id="sessions-heading">Sessions</h2>
      <p class="sec-sub">
        {data.activeSessionCount} active {data.activeSessionCount === 1 ? 'session' : 'sessions'} on this account. Changing your password signs out other devices.
      </p>
    </div>
    <Button variant="outline" size="sm" disabled={loggingOut} onclick={() => void requestLogout()}>
      <SignOut size={16} weight="bold" aria-hidden="true" />
      <span>{loggingOut ? 'Logging out…' : 'Log out'}</span>
    </Button>
  </div>
</section>

<Modal
  open={logoutConfirmCount > 0}
  onOpenChange={(open) => {
    if (!open) logoutConfirmCount = 0;
  }}
  title="Unsynced offline entries"
  description="You have {logoutConfirmCount} unsynced {logoutConfirmCount === 1 ? 'entry' : 'entries'} on this device. Logging out clears cached pages while keeping your unsynced entries saved locally until you log back in."
  maxWidth="440px"
>
  <div class="modal-stack">
    <Button variant="secondary" fullWidth onclick={() => (logoutConfirmCount = 0)}>
      Stay logged in
    </Button>
    <Button variant="danger" fullWidth disabled={loggingOut} onclick={() => void executeLogout()}>
      {loggingOut ? 'Logging out…' : 'Log out & keep unsynced entries'}
    </Button>
  </div>
</Modal>

<style>
  .sec-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .sec-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sec-sub {
    font-size: 0.875rem;
    color: var(--muted);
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

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 500;
  }

  .sessions-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .modal-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  @media (max-width: 640px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
