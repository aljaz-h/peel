<script lang="ts">
  import { enhance } from '$app/forms';
  import { beforeNavigate, invalidateAll } from '$app/navigation';
  import { APP_NAME } from '#lib/config';
  import ConnectionsSettingsCard from '#lib/components/features/ConnectionsSettingsCard.svelte';
  import { Button, Field, Switch, showToast } from '#lib/components/ui';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let notifyEmailEnabled = $state(false);
  let remindBeforeDays = $state('2');
  let smtpHost = $state('');
  let smtpPort = $state('587');
  let smtpUser = $state('');
  let smtpPass = $state('');
  let smtpFrom = $state('');
  let smtpTo = $state('');
  let smtpSecure = $state(true);
  let testingEmail = $state(false);
  let emailError = $state<string | null>(null);

  $effect(() => {
    notifyEmailEnabled = data.notifications.notifyEmailEnabled;
    remindBeforeDays = String(data.notifications.remindBeforeDays);
    smtpHost = data.notifications.smtpHost;
    smtpPort = String(data.notifications.smtpPort);
    smtpUser = data.notifications.smtpUser;
    smtpFrom = data.notifications.smtpFrom;
    smtpTo = data.notifications.smtpTo;
    smtpSecure = data.notifications.smtpSecure;
  });

  const smtpDirty = $derived(
    notifyEmailEnabled !== data.notifications.notifyEmailEnabled ||
      remindBeforeDays !== String(data.notifications.remindBeforeDays) ||
      smtpHost !== data.notifications.smtpHost ||
      smtpPort !== String(data.notifications.smtpPort) ||
      smtpUser !== data.notifications.smtpUser ||
      smtpPass.length > 0 ||
      smtpFrom !== data.notifications.smtpFrom ||
      smtpTo !== data.notifications.smtpTo ||
      smtpSecure !== data.notifications.smtpSecure
  );

  beforeNavigate(({ cancel }) => {
    if (smtpDirty && typeof window !== 'undefined') {
      if (!window.confirm('You have unsaved SMTP email settings. Leave this section?')) {
        cancel();
      }
    }
  });

  async function sendTestEmail() {
    testingEmail = true;
    emailError = null;
    try {
      const res = await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'test_email' })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && body?.ok) {
        showToast('Test email sent');
      } else {
        emailError = body?.error ?? 'Could not send test email.';
      }
    } finally {
      testingEmail = false;
    }
  }
</script>

<svelte:head>
  <title>Notifications · Settings | {APP_NAME}</title>
</svelte:head>

<ConnectionsSettingsCard
  mode="notifications"
  secretsKeyConfigured={data.autoBackup.secretsKeyConfigured}
  inbox={data.connections.inbox}
  unreadCount={data.connections.unreadCount}
  matrix={data.connections.matrix}
  deliveries={data.connections.deliveries}
  pushDevices={data.connections.pushDevices}
  webhooks={data.connections.webhooks}
  tokens={data.connections.tokens}
  mcpLog={data.connections.mcpLog}
  settings={data.connections.settings}
/>

<section class="peel-card sec-card" data-setting-id="smtp-email" aria-labelledby="smtp-heading">
  <div class="sec-head">
    <h2 id="smtp-heading">Email (SMTP)</h2>
    <p class="sec-sub">Optional TLS email delivery for alerts and daily digests. Password is encrypted with SECRETS_KEY.</p>
  </div>

  <form
    method="POST"
    action="/settings?/saveNotifications"
    class="sec-form"
    use:enhance={() => {
      emailError = null;
      return async ({ result }) => {
        if (result.type === 'success') {
          smtpPass = '';
          await invalidateAll();
          showToast('Email settings saved');
        } else if (result.type === 'failure') {
          emailError =
            (result.data as { notifError?: string } | undefined)?.notifError ??
            'Could not save email settings.';
        }
      };
    }}
  >
    <input type="hidden" name="notifyBillReminders" value={data.notifications.notifyBillReminders ? 'true' : 'false'} />
    <input type="hidden" name="notifyPriceChanges" value={data.notifications.notifyPriceChanges ? 'true' : 'false'} />
    <input type="hidden" name="notifyEmailBackup" value={data.notifications.notifyEmailBackup ? 'true' : 'false'} />
    <input type="hidden" name="notifyWeeklySummary" value={data.notifications.notifyWeeklySummary ? 'true' : 'false'} />

    <Switch
      id="smtp-enabled"
      name="notifyEmailEnabled"
      label="Enable SMTP email delivery"
      bind:checked={notifyEmailEnabled}
    />

    <div class="two-col">
      <Field id="smtp-host" name="smtpHost" label="SMTP host" placeholder="smtp.example.com" bind:value={smtpHost} />
      <Field id="smtp-port" name="smtpPort" label="Port" inputmode="numeric" bind:value={smtpPort} />
      <Field id="smtp-user" name="smtpUser" label="SMTP username" bind:value={smtpUser} />
      <Field
        id="smtp-pass"
        name="smtpPass"
        label="SMTP password"
        type="password"
        placeholder={data.notifications.hasSmtpPass ? 'Saved (leave blank to keep)' : 'Optional'}
        bind:value={smtpPass}
      />
      <Field id="smtp-from" name="smtpFrom" label="From address" placeholder="peel@example.com" bind:value={smtpFrom} />
      <Field id="smtp-to" name="smtpTo" label="Send to" placeholder="you@example.com" bind:value={smtpTo} />
      <Field id="remind-days" name="remindBeforeDays" label="Remind days before due date" inputmode="numeric" bind:value={remindBeforeDays} />
      <div class="tls-wrap">
        <Switch id="smtp-tls" name="smtpSecure" label="Use TLS (port 465)" bind:checked={smtpSecure} />
      </div>
    </div>

    {#if emailError}
      <p class="form-error" role="alert">{emailError}</p>
    {/if}

    <div class="btn-row">
      <Button type="submit" variant="primary" size="sm" disabled={!smtpDirty}>
        Save email settings
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={testingEmail || !smtpHost.trim()}
        onclick={() => void sendTestEmail()}
      >
        {testingEmail ? 'Sending…' : 'Send test email'}
      </Button>
    </div>
  </form>
</section>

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

  .tls-wrap {
    display: flex;
    align-items: center;
  }

  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 500;
  }

  @media (max-width: 640px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
