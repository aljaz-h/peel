<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { startRegistration } from '@simplewebauthn/browser';
  import Key from 'phosphor-svelte/lib/Key';
  import ShieldCheck from 'phosphor-svelte/lib/ShieldCheck';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { Button, Chip, Field, Modal, showToast } from '#lib/components/ui';
  import type { PasskeyRecord } from '#lib/server/auth/webauthn';

  interface Props {
    twoFactorEnabled: boolean;
    remainingRecoveryCodes: number;
    passkeys: readonly PasskeyRecord[];
    secretsKeyConfigured: boolean;
  }

  let { twoFactorEnabled, remainingRecoveryCodes, passkeys, secretsKeyConfigured }: Props = $props();

  // TOTP setup state
  let setupOpen = $state(false);
  let setupBusy = $state(false);
  let setupSecret = $state('');
  let setupQrSvg = $state('');
  let setupCodes = $state<string[]>([]);
  let setupSeenCodes = $state(false);
  let setupCodeInput = $state('');
  let setupError = $state<string | null>(null);

  // Disable TOTP modal state (requires password)
  let disableOpen = $state(false);
  let disablePassword = $state('');
  let disableError = $state<string | null>(null);
  let disableBusy = $state(false);

  // Add passkey modal state (requires password)
  let addPasskeyOpen = $state(false);
  let passkeyName = $state('');
  let passkeyPassword = $state('');
  let passkeyError = $state<string | null>(null);
  let passkeyBusy = $state(false);

  // Delete passkey modal state (requires password)
  let deletePasskeyTarget = $state<PasskeyRecord | null>(null);
  let deletePasskeyPassword = $state('');
  let deletePasskeyError = $state<string | null>(null);
  let deletePasskeyBusy = $state(false);

  async function startTwoFactorSetup() {
    setupError = null;
    setupSeenCodes = false;
    setupCodeInput = '';
    setupBusy = true;
    try {
      const res = await fetch('/api/auth/2fa/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'begin' })
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        secret?: string;
        qrSvg?: string;
        recoveryCodes?: string[];
        error?: string;
      } | null;
      if (!res.ok || !body?.ok || !body.secret || !body.qrSvg || !body.recoveryCodes) {
        showToast(body?.error ?? 'Could not start two-factor setup.');
        return;
      }
      setupSecret = body.secret;
      setupQrSvg = body.qrSvg;
      setupCodes = body.recoveryCodes;
      setupOpen = true;
    } finally {
      setupBusy = false;
    }
  }

  async function confirmTwoFactor(event: SubmitEvent) {
    event.preventDefault();
    setupError = null;
    if (!setupSeenCodes) {
      setupError = 'Please confirm you have saved your recovery codes.';
      return;
    }
    setupBusy = true;
    try {
      const res = await fetch('/api/auth/2fa/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm',
          code: setupCodeInput.trim(),
          recoveryCodesSeen: setupSeenCodes
        })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) {
        setupError = body?.error ?? 'Invalid code.';
        return;
      }
      setupOpen = false;
      await invalidateAll();
      showToast('Two-factor authentication enabled');
    } finally {
      setupBusy = false;
    }
  }

  async function confirmDisableTwoFactor(event: SubmitEvent) {
    event.preventDefault();
    disableError = null;
    disableBusy = true;
    try {
      const res = await fetch('/api/auth/2fa/setup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'disable', password: disablePassword })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) {
        disableError = body?.error ?? 'Could not disable two-factor authentication.';
        return;
      }
      disableOpen = false;
      disablePassword = '';
      await invalidateAll();
      showToast('Two-factor authentication disabled');
    } finally {
      disableBusy = false;
    }
  }

  async function registerPasskey(event: SubmitEvent) {
    event.preventDefault();
    passkeyError = null;
    passkeyBusy = true;
    try {
      const optRes = await fetch('/api/auth/passkey/register-options', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: passkeyPassword })
      });
      const optData = (await optRes.json().catch(() => null)) as {
        ok?: boolean;
        challengeId?: string;
        options?: Parameters<typeof startRegistration>[0]['optionsJSON'];
        error?: string;
      } | null;
      if (!optRes.ok || !optData?.ok || !optData.challengeId || !optData.options) {
        passkeyError = optData?.error ?? 'Could not start passkey registration.';
        return;
      }

      const attResp = await startRegistration({ optionsJSON: optData.options });
      const verRes = await fetch('/api/auth/passkey/register-verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          challengeId: optData.challengeId,
          name: passkeyName.trim() || 'Passkey',
          response: attResp
        })
      });
      const verData = (await verRes.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!verRes.ok || !verData?.ok) {
        passkeyError = verData?.error ?? 'Passkey verification failed.';
        return;
      }

      addPasskeyOpen = false;
      passkeyName = '';
      passkeyPassword = '';
      await invalidateAll();
      showToast('Passkey added');
    } catch (err) {
      passkeyError =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Passkey prompt was cancelled.'
          : 'Could not register passkey (requires HTTPS or localhost and a stable ORIGIN).';
    } finally {
      passkeyBusy = false;
    }
  }

  async function confirmDeletePasskey(event: SubmitEvent) {
    event.preventDefault();
    if (!deletePasskeyTarget) return;
    deletePasskeyError = null;
    deletePasskeyBusy = true;
    try {
      const res = await fetch(`/api/auth/passkey/${encodeURIComponent(deletePasskeyTarget.id)}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: deletePasskeyPassword })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) {
        deletePasskeyError = body?.error ?? 'Could not remove passkey.';
        return;
      }
      deletePasskeyTarget = null;
      deletePasskeyPassword = '';
      await invalidateAll();
      showToast('Passkey removed');
    } finally {
      deletePasskeyBusy = false;
    }
  }
</script>

<section id="security" class="peel-card sec-card" aria-labelledby="security-heading">
  <div class="sec-head">
    <h2 id="security-heading">Two-factor & passkeys</h2>
    {#if twoFactorEnabled}
      <Chip tone="lime">2FA on</Chip>
    {:else}
      <Chip tone="neutral">Optional</Chip>
    {/if}
  </div>

  <!-- TOTP 2FA block -->
  <div class="sec-row">
    <div class="sec-row__info">
      <p class="sec-row__title">
        <ShieldCheck size={18} weight="bold" aria-hidden="true" />
        <span>Authenticator app (TOTP)</span>
      </p>
      <p class="sec-muted">
        {#if twoFactorEnabled}
          Active · {remainingRecoveryCodes} unused recovery
          {remainingRecoveryCodes === 1 ? 'code' : 'codes'} remaining.
        {:else if !secretsKeyConfigured}
          Set SECRETS_KEY in .env to enable encrypted two-factor authentication.
        {:else}
          Protect login with a 6-digit authenticator code and one-time recovery codes.
        {/if}
      </p>
    </div>

    {#if twoFactorEnabled}
      <Button
        variant="outline"
        size="sm"
        onclick={() => {
          disablePassword = '';
          disableError = null;
          disableOpen = true;
        }}
      >
        Disable 2FA
      </Button>
    {:else}
      <Button
        variant="primary"
        size="sm"
        disabled={setupBusy || !secretsKeyConfigured}
        onclick={() => void startTwoFactorSetup()}
      >
        {setupBusy ? 'Preparing…' : 'Set up two-factor'}
      </Button>
    {/if}
  </div>

  <!-- Passkeys block -->
  <div class="sec-divider"></div>

  <div class="sec-row">
    <div class="sec-row__info">
      <p class="sec-row__title">
        <Key size={18} weight="bold" aria-hidden="true" />
        <span>Passkeys</span>
      </p>
      <p class="sec-muted">
        Sign in with Touch ID, Face ID, or a hardware key. Requires HTTPS and a stable ORIGIN.
      </p>
    </div>

    <Button
      variant="secondary"
      size="sm"
      onclick={() => {
        passkeyName = '';
        passkeyPassword = '';
        passkeyError = null;
        addPasskeyOpen = true;
      }}
    >
      Add a passkey
    </Button>
  </div>

  {#if passkeys.length > 0}
    <div class="pk-list">
      {#each passkeys as pk (pk.id)}
        <div class="pk-row">
          <div>
            <p class="sec-row__title">{pk.name}</p>
            <p class="sec-muted">
              Added {new Date(pk.createdAt).toLocaleDateString()}
              {#if pk.lastUsedAt}
                · Last used {new Date(pk.lastUsedAt).toLocaleDateString()}
              {/if}
            </p>
          </div>
          <button
            type="button"
            class="pk-del-btn"
            aria-label="Remove passkey {pk.name}"
            onclick={() => {
              deletePasskeyTarget = pk;
              deletePasskeyPassword = '';
              deletePasskeyError = null;
            }}
          >
            <Trash size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      {/each}
    </div>
  {/if}
</section>

<!-- Setup TOTP Modal -->
<Modal bind:open={setupOpen} title="Set up two-factor authentication" maxWidth="520px">
  <form class="sec-form" onsubmit={(e) => void confirmTwoFactor(e)}>
    <p class="sec-muted">
      1. Scan this QR code in your authenticator app (generated locally — no external requests), or
      enter the secret manually:
    </p>

    <div class="qr-box">
      <div class="qr-svg" aria-label="Authenticator QR code">
        <img
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(setupQrSvg)}`}
          alt="Scan with your authenticator app"
          width="180"
          height="180"
        />
      </div>
      <code class="qr-secret">{setupSecret}</code>
    </div>

    <div class="rec-block">
      <p class="sec-row__title">2. Save your one-time recovery codes</p>
      <p class="sec-muted">
        Each code works once if you lose your phone. These are shown only once.
      </p>
      <div class="rec-grid" aria-label="Recovery codes">
        {#each setupCodes as code (code)}
          <code class="rec-code">{code}</code>
        {/each}
      </div>

      <label class="sec-check">
        <input type="checkbox" bind:checked={setupSeenCodes} />
        <span>I have saved these recovery codes in a safe place</span>
      </label>
    </div>

    <Field
      id="totp-confirm-code"
      name="code"
      label="3. Enter 6-digit code from your app"
      bind:value={setupCodeInput}
      placeholder="000000"
      inputmode="numeric"
      required
    />

    {#if setupError}
      <p class="sec-error" role="alert">{setupError}</p>
    {/if}

    <div class="sec-actions">
      <Button type="submit" variant="primary" disabled={setupBusy || !setupSeenCodes}>
        {setupBusy ? 'Verifying…' : 'Verify & enable 2FA'}
      </Button>
      <Button type="button" variant="secondary" onclick={() => (setupOpen = false)}>Cancel</Button>
    </div>
  </form>
</Modal>

<!-- Disable TOTP Modal -->
<Modal bind:open={disableOpen} title="Disable two-factor authentication" maxWidth="440px">
  <form class="sec-form" onsubmit={(e) => void confirmDisableTwoFactor(e)}>
    <p class="sec-muted">Enter your current password to turn off two-factor authentication.</p>
    <Field
      id="disable-2fa-pass"
      name="password"
      type="password"
      label="Current password"
      bind:value={disablePassword}
      required
    />
    {#if disableError}
      <p class="sec-error" role="alert">{disableError}</p>
    {/if}
    <div class="sec-actions">
      <Button type="submit" variant="danger" disabled={disableBusy}>
        {disableBusy ? 'Disabling…' : 'Disable 2FA'}
      </Button>
    </div>
  </form>
</Modal>

<!-- Add Passkey Modal -->
<Modal bind:open={addPasskeyOpen} title="Add a passkey" maxWidth="440px">
  <form class="sec-form" onsubmit={(e) => void registerPasskey(e)}>
    <Field
      id="pk-name"
      name="name"
      label="Device name"
      bind:value={passkeyName}
      placeholder="e.g. Laptop Touch ID"
      required
    />
    <Field
      id="pk-pass"
      name="password"
      type="password"
      label="Current password"
      bind:value={passkeyPassword}
      required
    />
    {#if passkeyError}
      <p class="sec-error" role="alert">{passkeyError}</p>
    {/if}
    <div class="sec-actions">
      <Button type="submit" variant="primary" disabled={passkeyBusy}>
        {passkeyBusy ? 'Waiting for passkey…' : 'Continue'}
      </Button>
    </div>
  </form>
</Modal>

<!-- Delete Passkey Modal -->
<Modal
  open={deletePasskeyTarget !== null}
  onOpenChange={(open) => {
    if (!open) deletePasskeyTarget = null;
  }}
  title={deletePasskeyTarget ? `Remove ${deletePasskeyTarget.name}?` : 'Remove passkey?'}
  maxWidth="440px"
>
  <form class="sec-form" onsubmit={(e) => void confirmDeletePasskey(e)}>
    <p class="sec-muted">Enter your current password to remove this passkey.</p>
    <Field
      id="del-pk-pass"
      name="password"
      type="password"
      label="Current password"
      bind:value={deletePasskeyPassword}
      required
    />
    {#if deletePasskeyError}
      <p class="sec-error" role="alert">{deletePasskeyError}</p>
    {/if}
    <div class="sec-actions">
      <Button type="submit" variant="danger" disabled={deletePasskeyBusy}>
        {deletePasskeyBusy ? 'Removing…' : 'Remove passkey'}
      </Button>
    </div>
  </form>
</Modal>

<style>
  .sec-card {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .sec-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .sec-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }

  .sec-row__info {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .sec-row__title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    font-size: 0.9375rem;
  }

  .sec-muted {
    font-size: 0.875rem;
    color: var(--muted);
    line-height: 1.45;
  }

  .sec-divider {
    height: 1px;
    background-color: var(--border-subtle);
  }

  .pk-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .pk-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .pk-del-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .pk-del-btn:hover {
    background-color: var(--raised-hover);
    color: var(--coral-text);
  }

  .sec-form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .qr-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 16px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .qr-svg {
    width: 196px;
    height: 196px;
    border-radius: 12px;
    overflow: hidden;
    background: #ffffff;
  }

  .qr-svg :global(svg) {
    width: 100%;
    height: 100%;
    display: block;
  }

  .qr-secret {
    font-size: 0.8125rem;
    letter-spacing: 0.06em;
    word-break: break-all;
    text-align: center;
  }

  .rec-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .rec-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .rec-code {
    padding: 8px 10px;
    border-radius: 10px;
    background-color: var(--card);
    font-size: 0.875rem;
    text-align: center;
    letter-spacing: 0.05em;
  }

  .sec-check {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    font-size: 0.875rem;
    font-weight: 500;
    cursor: pointer;
    min-height: 44px;
  }

  .sec-check input {
    width: 18px;
    height: 18px;
    accent-color: var(--lime);
  }

  .sec-error {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--coral-text);
  }

  .sec-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
</style>
