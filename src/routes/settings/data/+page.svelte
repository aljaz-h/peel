<script lang="ts">
  import { enhance } from '$app/forms';
  import { beforeNavigate, invalidateAll } from '$app/navigation';
  import Trash from 'phosphor-svelte/lib/Trash';
  import WarningCircle from 'phosphor-svelte/lib/WarningCircle';
  import { APP_NAME } from '#lib/config';
  import { Button, Field, Modal, Switch, showToast } from '#lib/components/ui';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let autoBackupEnabled = $state(false);
  let autoBackupRetention = $state('14');
  let runningBackup = $state(false);

  $effect(() => {
    autoBackupEnabled = data.autoBackup.enabled;
    autoBackupRetention = String(data.autoBackup.retention);
  });

  const backupDirty = $derived(
    autoBackupEnabled !== data.autoBackup.enabled ||
      autoBackupRetention !== String(data.autoBackup.retention)
  );

  beforeNavigate(({ cancel }) => {
    if (backupDirty && typeof window !== 'undefined') {
      if (!window.confirm('You have unsaved backup schedule changes. Leave this section?')) {
        cancel();
      }
    }
  });

  // Restore modal state
  let restoreModalOpen = $state(false);
  let restoreError = $state<string | null>(null);
  let restoring = $state(false);
  let restoreIsEncrypted = $state(false);
  let restorePassphrase = $state('');
  let backupFileInput = $state<HTMLInputElement | null>(null);

  // Danger zone state
  let deleteModalOpen = $state(false);
  let deleteConfirm = $state('');

  async function runEncryptedBackupNow() {
    runningBackup = true;
    try {
      const res = await fetch('/api/backup/encrypted', { method: 'POST' });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        fileName?: string;
        error?: string;
      } | null;
      if (res.ok && body?.ok) {
        await invalidateAll();
        showToast(`Saved ${body.fileName}`);
      } else {
        showToast(body?.error ?? 'Could not run encrypted backup');
      }
    } finally {
      runningBackup = false;
    }
  }

  async function handleRestoreSubmit(event: SubmitEvent) {
    event.preventDefault();
    restoreError = null;
    const file = backupFileInput?.files?.[0];
    if (!file) {
      restoreError = 'Choose a .json, .zip, or .peelenc backup file first.';
      return;
    }

    restoring = true;
    try {
      const lower = file.name.toLowerCase();
      const isEnc = lower.endsWith('.peelenc');
      const isZip = lower.endsWith('.zip');
      let res: Response;

      if (isEnc) {
        if (!restorePassphrase.trim()) {
          restoreError = 'Enter the passphrase used to encrypt this backup.';
          return;
        }
        const fd = new FormData();
        fd.append('file', file);
        fd.append('passphrase', restorePassphrase.trim());
        res = await fetch('/api/backup/encrypted', { method: 'PUT', body: fd });
      } else if (isZip) {
        const fd = new FormData();
        fd.append('file', file);
        res = await fetch('/api/backup/restore', { method: 'POST', body: fd });
      } else {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text) as unknown;
        } catch {
          restoreError = 'Selected file is not valid JSON.';
          return;
        }
        res = await fetch('/api/backup/restore', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(parsed)
        });
      }

      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        restored?: { transactions: number };
        error?: string;
      } | null;

      if (!res.ok || !body?.ok) {
        restoreError = body?.error ?? 'Could not restore backup.';
        return;
      }
      restoreModalOpen = false;
      restorePassphrase = '';
      restoreIsEncrypted = false;
      await invalidateAll();
      showToast(`Restored ${body.restored?.transactions ?? 0} transactions`);
    } catch {
      restoreError = 'Could not restore backup file.';
    } finally {
      restoring = false;
    }
  }
</script>

<svelte:head>
  <title>Data · Settings | {APP_NAME}</title>
</svelte:head>

<section class="peel-card sec-card" data-setting-id="backup-export" aria-labelledby="data-export-heading">
  <div class="sec-head">
    <h2 id="data-export-heading">Export &amp; restore</h2>
    <p class="sec-sub">Your data stays in <code>/data</code> on your server. Download a copy anytime.</p>
  </div>

  <div class="btn-row">
    <Button href="/api/export/csv" variant="secondary" size="sm">Export CSV</Button>
    <Button href="/api/backup" variant="secondary" size="sm">Full backup</Button>
    <Button variant="secondary" size="sm" onclick={() => (restoreModalOpen = true)}>
      Import or restore
    </Button>
  </div>
</section>

<section class="peel-card sec-card" data-setting-id="auto-backup" aria-labelledby="autobackup-heading">
  <div class="sec-head">
    <h2 id="autobackup-heading">Automatic encrypted backups</h2>
    <p class="sec-sub">
      Encrypted with <code>BACKUP_PASSPHRASE</code> from <code>.env</code> and saved to <code>/data/backups</code>.
    </p>
  </div>

  <form
    method="POST"
    action="/settings?/saveAutoBackup"
    class="sec-form"
    use:enhance={() => {
      return async ({ result }) => {
        if (result.type === 'success') {
          await invalidateAll();
          showToast('Backup schedule saved');
        }
      };
    }}
  >
    <Switch
      id="settings-autobackup"
      name="autoBackupEnabled"
      label="Enable automatic encrypted backups"
      description="Runs daily while Peel is up."
      bind:checked={autoBackupEnabled}
    />

    <div class="two-col">
      <Field
        id="settings-retention"
        name="autoBackupRetention"
        label="Keep last N backups"
        inputmode="numeric"
        bind:value={autoBackupRetention}
      />
      <div class="passphrase-box">
        <span class="meta-label">Passphrase status</span>
        <span class="meta-val">
          {data.autoBackup.passphraseConfigured
            ? 'Configured in .env'
            : 'Not set (add BACKUP_PASSPHRASE to .env)'}
        </span>
      </div>
    </div>

    <div class="btn-row">
      <Button type="submit" variant="primary" size="sm" disabled={!backupDirty}>
        Save backup schedule
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={runningBackup || !data.autoBackup.passphraseConfigured}
        onclick={() => void runEncryptedBackupNow()}
      >
        {runningBackup ? 'Backing up…' : 'Run encrypted backup now'}
      </Button>
    </div>
  </form>
</section>

<section class="peel-card sec-card" data-setting-id="trash" aria-labelledby="trash-heading">
  <div class="inline-row">
    <div>
      <h2 id="trash-heading">Trash</h2>
      <p class="sec-sub">
        {data.trashCount === 0
          ? 'No deleted entries.'
          : `${data.trashCount} deleted ${data.trashCount === 1 ? 'entry' : 'entries'} waiting in Trash.`}
      </p>
    </div>
    <Button href="/trash" variant="outline" size="sm">
      <Trash size={16} weight="bold" aria-hidden="true" />
      <span>Open Trash</span>
    </Button>
  </div>
</section>

<section class="peel-card sec-card danger-card" data-setting-id="danger-zone" aria-labelledby="danger-heading">
  <div class="inline-row">
    <div>
      <h2 id="danger-heading" class="danger-title">Danger zone</h2>
      <p class="sec-sub">Permanently delete all accounts, entries, bills, goals, and receipts.</p>
    </div>
    <Button
      variant="danger"
      size="sm"
      onclick={() => {
        deleteConfirm = '';
        deleteModalOpen = true;
      }}
    >
      Delete all data
    </Button>
  </div>
</section>

<Modal
  bind:open={restoreModalOpen}
  title="Import or restore backup"
  description="Replaces your current Peel data with a .json, .zip, or encrypted .peelenc backup."
  maxWidth="460px"
>
  <form class="sec-form" onsubmit={(e) => void handleRestoreSubmit(e)}>
    <label class="file-label">
      <span>Backup file</span>
      <input
        bind:this={backupFileInput}
        type="file"
        accept=".json,.zip,.peelenc,application/json,application/zip"
        onchange={(e) => {
          const f = e.currentTarget.files?.[0];
          restoreIsEncrypted = Boolean(f?.name.toLowerCase().endsWith('.peelenc'));
        }}
      />
    </label>

    {#if restoreIsEncrypted}
      <Field
        id="restore-passphrase"
        name="restorePassphrase"
        label="Backup passphrase"
        type="password"
        bind:value={restorePassphrase}
      />
    {/if}

    {#if restoreError}
      <p class="form-error" role="alert">{restoreError}</p>
    {/if}

    <Button type="submit" variant="primary" disabled={restoring}>
      {restoring ? 'Restoring…' : 'Restore backup'}
    </Button>
  </form>
</Modal>

<Modal
  bind:open={deleteModalOpen}
  title="Delete all data"
  description="This cannot be undone. Download a backup first if you want a copy."
  maxWidth="480px"
>
  <div class="sec-form">
    <div class="delete-summary">
      <div class="delete-summary__head">
        <WarningCircle size={18} weight="fill" aria-hidden="true" />
        <strong>What will be removed</strong>
      </div>
      <ul>
        <li>{data.allAccounts.length} accounts</li>
        <li>{data.allCategories.length} categories</li>
        <li>{data.dataSummary.transactions} transactions &amp; receipts</li>
        <li>{data.dataSummary.recurringRules} recurring bills &amp; subscriptions</li>
        <li>{data.dataSummary.goals} savings goals</li>
      </ul>
      <Button href="/api/backup" variant="secondary" size="sm">Download backup first</Button>
    </div>

    <form
      method="POST"
      action="/settings?/deleteAllData"
      class="sec-form"
      use:enhance={() => {
        return async ({ result }) => {
          if (result.type === 'success') {
            deleteModalOpen = false;
            deleteConfirm = '';
            await invalidateAll();
            showToast('All data deleted');
          }
        };
      }}
    >
      <Field
        id="delete-confirm"
        name="confirmText"
        label="Type DELETE to confirm"
        placeholder="DELETE"
        bind:value={deleteConfirm}
      />
      <Button type="submit" variant="danger" disabled={deleteConfirm.trim() !== 'DELETE'}>
        Permanently delete everything
      </Button>
    </form>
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

  .btn-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .passphrase-box {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .meta-label {
    font-size: 0.75rem;
    color: var(--muted);
    font-weight: 600;
  }

  .meta-val {
    font-size: 0.875rem;
  }

  .inline-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .danger-card {
    border: 1.5px solid var(--coral-text);
  }

  .danger-title {
    color: var(--coral-text);
  }

  .delete-summary {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .delete-summary__head {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--coral-text);
  }

  .delete-summary ul {
    margin: 0;
    padding-left: 20px;
    font-size: 0.875rem;
    color: var(--muted);
  }

  .file-label {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: 0.875rem;
    color: var(--muted);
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
