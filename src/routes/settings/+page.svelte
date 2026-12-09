<script lang="ts">
  import { enhance } from '$app/forms';
  import { invalidateAll } from '$app/navigation';
  import DotsSixVertical from 'phosphor-svelte/lib/DotsSixVertical';
  import PencilSimple from 'phosphor-svelte/lib/PencilSimple';
  import Plus from 'phosphor-svelte/lib/Plus';
  import Scales from 'phosphor-svelte/lib/Scales';
  import Trash from 'phosphor-svelte/lib/Trash';
  import { dndzone, type DndEvent } from 'svelte-dnd-action';
  import { flip } from 'svelte/animate';
  import { APP_NAME, APP_VERSION, MIN_PASSWORD_LENGTH, SUPPORTED_CURRENCIES } from '#lib/config';
  import AppearancePicker from '#lib/components/features/AppearancePicker.svelte';
  import SecuritySettingsCard from '#lib/components/features/SecuritySettingsCard.svelte';
  import type { AccentColor, LayoutWidth, ThemePreset } from '#lib/domain/appearance';
  import { formatShortDate } from '#lib/domain/dates';
  import { parseMoneyToCents } from '#lib/domain/money';
  import {
    Button,
    Chip,
    Field,
    Modal,
    MoneyAmount,
    SegmentedControl,
    Select,
    Switch,
    showToast
  } from '#lib/components/ui';
  import {
    clearFinancialPageCaches,
    countOfflineTransactions,
    flushOfflineQueue
  } from '#lib/offline/queue';
  import type { AccountType, AccountWithBalance } from '#lib/server/queries/accounts';
  import type { CategoryRecord } from '#lib/server/queries/categories';
  import { balanceCheckModal } from '#lib/stores/balance-check.svelte';
  import { preferences, type ThemeChoice } from '#lib/stores/preferences.svelte';
  import type { ActionData, PageData } from './$types';

  interface Props {
    data: PageData;
    form: ActionData;
  }

  let { data, form }: Props = $props();

  // Looks state
  let theme = $state<ThemeChoice>('dark');
  let themePreset = $state<ThemePreset>('peel');
  let accentColor = $state<AccentColor>('lime');
  let layoutWidth = $state<LayoutWidth>('narrow');
  let currencyCode = $state('EUR');
  let blurAmounts = $state(false);
  let comfortCushion = $state('50.00');

  // Account password state
  let currentPassword = $state('');
  let newPassword = $state('');

  // Account modal state
  let accountModalOpen = $state(false);
  let editingAccount = $state<AccountWithBalance | null>(null);
  let acctName = $state('');
  let acctType = $state<AccountType>('checking');
  let acctStarting = $state('0.00');
  let acctSpendable = $state(true);

  // Category state (drag + keyboard reorderable with svelte-dnd-action)
  // Writable $derived keeps initial items present synchronously when use:dndzone mounts
  // and re-syncs automatically whenever data.allCategories reloads.
  let expenseCategories = $derived<CategoryRecord[]>(
    data.allCategories.filter((c) => c.kind === 'expense' && !c.archivedAt).map((c) => ({ ...c }))
  );
  const incomeCategories = $derived<CategoryRecord[]>(
    data.allCategories.filter((c) => c.kind === 'income' && !c.archivedAt).map((c) => ({ ...c }))
  );
  let newCategoryName = $state('');
  let newCategoryKind = $state<'expense' | 'income'>('expense');
  let renamingCat = $state<CategoryRecord | null>(null);
  let renameValue = $state('');
  let limitCat = $state<CategoryRecord | null>(null);
  let limitValue = $state('');
  let limitSaving = $state(false);
  let limitError = $state<string | null>(null);

  // Restore backup modal state
  let restoreModalOpen = $state(false);
  let restoreError = $state<string | null>(null);
  let restoring = $state(false);
  let restoreIsEncrypted = $state(false);
  let weeklyCheckinEnabled = $derived(data.extras.weeklyCheckinEnabled);
  let showNoSpendStreaks = $derived(data.extras.showNoSpendStreaks);
  let savingExtras = $state(false);

  async function saveExtrasToggle(patch: {
    weeklyCheckinEnabled?: boolean;
    showNoSpendStreaks?: boolean;
  }) {
    savingExtras = true;
    try {
      const res = await fetch('/api/check-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'settings', ...patch })
      });
      if (res.ok) {
        await invalidateAll();
        showToast('Preference updated');
      }
    } finally {
      savingExtras = false;
    }
  }
  let restorePassphrase = $state('');
  let backupFileInput = $state<HTMLInputElement | null>(null);

  // Delete all data modal state
  let deleteModalOpen = $state(false);
  let deleteConfirm = $state('');

  // Safe logout state (warns if unsynced offline entries exist; clears financial page caches)
  let logoutConfirmCount = $state(0);
  let loggingOut = $state(false);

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

  // Notifications & SMTP state
  let notifyBillReminders = $derived(data.notifications.notifyBillReminders);
  let notifyPriceChanges = $derived(data.notifications.notifyPriceChanges);
  let notifyEmailEnabled = $derived(data.notifications.notifyEmailEnabled);
  let notifyEmailBackup = $derived(data.notifications.notifyEmailBackup);
  let notifyWeeklySummary = $derived(data.notifications.notifyWeeklySummary);
  let remindBeforeDays = $derived(String(data.notifications.remindBeforeDays));
  let smtpHost = $derived(data.notifications.smtpHost);
  let smtpPort = $derived(String(data.notifications.smtpPort));
  let smtpUser = $derived(data.notifications.smtpUser);
  let smtpPass = $state('');
  let smtpFrom = $derived(data.notifications.smtpFrom);
  let smtpTo = $derived(data.notifications.smtpTo);
  let smtpSecure = $derived(data.notifications.smtpSecure);
  let pushBusy = $state(false);

  // Automatic encrypted backups state
  let autoBackupEnabled = $derived(data.autoBackup.enabled);
  let autoBackupRetention = $derived(String(data.autoBackup.retention));
  let runningBackup = $state(false);

  function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const out = new Uint8Array(new ArrayBuffer(rawData.length));
    for (let i = 0; i < rawData.length; ++i) out[i] = rawData.charCodeAt(i);
    return out;
  }

  async function enableWebPush() {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      showToast('Web Push requires a modern browser over HTTPS.');
      return;
    }
    pushBusy = true;
    try {
      const keyRes = await fetch('/api/push/subscribe');
      const keyData = (await keyRes.json()) as {
        enabled: boolean;
        publicKey?: string;
        reason?: string;
      };
      if (!keyData.enabled || !keyData.publicKey) {
        showToast(keyData.reason ?? 'Web Push is not configured on this server.');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showToast('Notification permission was declined.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
      });
      const jsonSub = sub.toJSON();
      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          endpoint: jsonSub.endpoint,
          keys: jsonSub.keys
        })
      });
      showToast(saveRes.ok ? 'Push notifications enabled' : 'Could not save push subscription');
    } catch {
      showToast('Could not enable Web Push (HTTPS required).');
    } finally {
      pushBusy = false;
    }
  }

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

  $effect(() => {
    theme = data.settings.theme;
    themePreset = data.settings.themePreset;
    accentColor = data.settings.accentColor;
    layoutWidth = data.settings.layoutWidth;
    currencyCode = data.settings.currencyCode;
    blurAmounts = data.settings.blurAmounts;
    comfortCushion = (data.comfortCents / 100).toFixed(2);
  });

  const themeOptions = [
    { value: 'dark', label: 'Dark' },
    { value: 'light', label: 'Light' },
    { value: 'system', label: 'System' }
  ] as const;

  const currencyOptions = SUPPORTED_CURRENCIES.map((c) => ({
    value: c.code,
    label: c.label
  }));

  const accountTypeOptions = [
    { value: 'checking', label: 'Bank / Checking' },
    { value: 'card', label: 'Card' },
    { value: 'cash', label: 'Cash' },
    { value: 'savings', label: 'Savings' }
  ] as const;

  const categoryKindOptions = [
    { value: 'expense', label: 'Expense' },
    { value: 'income', label: 'Income' }
  ] as const;

  function openNewAccount() {
    editingAccount = null;
    acctName = '';
    acctType = 'checking';
    acctStarting = '0.00';
    acctSpendable = true;
    accountModalOpen = true;
  }

  function openEditAccount(acct: AccountWithBalance) {
    editingAccount = acct;
    acctName = acct.name;
    acctType = acct.type;
    acctStarting = (acct.startingBalanceCents / 100).toFixed(2);
    acctSpendable = acct.isSpendable;
    accountModalOpen = true;
  }

  function handleDndConsider(e: CustomEvent<DndEvent<CategoryRecord>>) {
    expenseCategories = [...e.detail.items];
  }

  async function handleDndFinalize(e: CustomEvent<DndEvent<CategoryRecord>>) {
    expenseCategories = [...e.detail.items];
    const orderedIds = expenseCategories.map((c) => c.id);
    const res = await fetch('/api/categories/reorder', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ orderedIds })
    });
    if (res.ok) {
      showToast('Category order saved');
    }
  }

  async function saveCategoryLimit(event: SubmitEvent) {
    event.preventDefault();
    if (!limitCat || limitSaving) return;
    limitError = null;
    const raw = limitValue.trim();
    let cents: number | null = null;
    if (raw !== '') {
      cents = parseMoneyToCents(raw);
      if (cents === null || cents <= 0) {
        limitError = 'Enter a positive amount, or leave blank to remove the limit.';
        return;
      }
    }
    limitSaving = true;
    try {
      const res = await fetch(`/api/categories/${limitCat.id}/limit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ monthlyLimitCents: cents })
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        limitError = body?.error ?? 'Could not save category limit.';
        return;
      }
      limitCat = null;
      await invalidateAll();
      showToast(cents ? 'Monthly limit saved' : 'Monthly limit removed');
    } finally {
      limitSaving = false;
    }
  }

  function handleBackupFileChange() {
    const file = backupFileInput?.files?.[0];
    restoreIsEncrypted = Boolean(file?.name.toLowerCase().endsWith('.peelenc'));
    restoreError = null;
  }

  async function handleRestoreSubmit(event: SubmitEvent) {
    event.preventDefault();
    restoreError = null;
    const file = backupFileInput?.files?.[0];
    if (!file) {
      restoreError = 'Choose a Peel backup file (.json, .zip, or .peelenc).';
      return;
    }

    const lowerName = file.name.toLowerCase();
    const isEncrypted = lowerName.endsWith('.peelenc') || restoreIsEncrypted;
    const isZip = lowerName.endsWith('.zip');
    restoring = true;
    try {
      let res: Response;
      if (isEncrypted) {
        if (restorePassphrase.trim().length < 8) {
          restoreError = 'Enter the backup passphrase (at least 8 characters).';
          return;
        }
        const fd = new FormData();
        fd.append('file', file);
        fd.append('passphrase', restorePassphrase.trim());
        res = await fetch('/api/backup/encrypted', { method: 'POST', body: fd });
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
  <title>Settings | {APP_NAME}</title>
</svelte:head>

<div class="settings">
  <div class="page-head">
    <h1>Settings</h1>
    <span class="muted" style="font-size: 0.8125rem;">{APP_NAME} v{APP_VERSION}</span>
  </div>

  <div class="settings-grid">
    <!-- Looks (No payday field in Phase 1 until recurring income rule exists in Phase 2) -->
    <section class="peel-card settings-card" aria-labelledby="looks-heading">
      <h2 id="looks-heading">Looks</h2>

      <form
        method="POST"
        action="?/saveLooks"
        class="card-form"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update({ reset: false });
            if (result.type === 'success') {
              void preferences.setTheme(theme, false);
              void preferences.setBlurAmounts(blurAmounts, false);
              showToast('Settings saved');
            }
          };
        }}
      >
        <AppearancePicker
          bind:theme
          bind:themePreset
          bind:accentColor
          bind:layoutWidth
        />

        <Select
          id="settings-currency"
          name="currencyCode"
          label="Currency"
          options={currencyOptions}
          bind:value={currencyCode}
        />

        <Switch
          id="settings-blur"
          name="blurAmounts"
          label="Blur amounts by default"
          description="Hide monetary amounts across screens until toggled off."
          bind:checked={blurAmounts}
        />

        <Switch
          id="settings-reduce-motion"
          label="Reduce motion"
          description="Turn off sliding indicators, page transitions, and movement animations on this device."
          checked={preferences.reduceMotion}
          onchange={(v) => preferences.setReduceMotion(v)}
        />

        <Field
          id="settings-comfort"
          name="comfortCushion"
          label="Comfort cushion"
          hint="Used for 'Tight' affordability checks and Low point warnings (default €50)."
          inputmode="decimal"
          bind:value={comfortCushion}
        />

        {#if data.payday.hasMainPaydayRule}
          <div class="payday-info">
            <span class="control-label">Main payday</span>
            <p class="row-title">
              {data.payday.mainPaydayName} · next on
              {formatShortDate(data.payday.nextPaydayDate, preferences.locale)}
            </p>
            <a href="/subs" class="inline-link">Change or move next payday in Subs</a>
          </div>
        {/if}

        {#if form?.looksError}
          <p class="inline-error" role="alert">{form.looksError}</p>
        {/if}

        <div class="card-actions">
          <Button type="submit" variant="primary">Save changes</Button>
        </div>
      </form>
    </section>

    <!-- Your data -->
    <section class="peel-card settings-card" aria-labelledby="data-heading">
      <div class="card-head-row">
        <h2 id="data-heading">Your data</h2>
        <span class="muted">stays on your server</span>
      </div>

      <p class="muted">Take it with you any time.</p>

      <div class="data-actions">
        <Button href="/api/export/csv" variant="secondary">Export CSV</Button>
        <Button href="/api/backup" variant="secondary">Full backup</Button>
        <Button variant="outline" onclick={() => { restoreError = null; restoreModalOpen = true; }}>
          Import or restore
        </Button>
      </div>

      <div class="divider"></div>

      <form
        method="POST"
        action="?/saveAutoBackup"
        class="card-form"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update({ reset: false });
            if (result.type === 'success') showToast('Encrypted backup settings saved');
          };
        }}
      >
        <Switch
          id="settings-autobackup"
          name="autoBackupEnabled"
          label="Automatic encrypted backups"
          description="Encrypted with BACKUP_PASSPHRASE from .env and saved to /data/backups. Losing the passphrase means losing those backups."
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
          <div class="backup-status">
            <span class="control-label">Passphrase</span>
            <p class="muted">
              {data.autoBackup.passphraseConfigured
                ? 'Configured in .env'
                : 'Not set (add BACKUP_PASSPHRASE to .env)'}
            </p>
          </div>
        </div>
        <div class="data-actions">
          <Button type="submit" variant="secondary" size="sm">Save backup schedule</Button>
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

      <div class="divider"></div>

      <div class="trash-row">
        <div>
          <p class="row-title">Trash</p>
          <p class="muted">
            {data.trashCount === 0
              ? 'No deleted entries'
              : `${data.trashCount} deleted ${data.trashCount === 1 ? 'entry' : 'entries'}`}
          </p>
        </div>
        <Button href="/trash" variant="outline" size="sm">
          <Trash size={16} weight="bold" aria-hidden="true" />
          <span>Open Trash</span>
        </Button>
      </div>
    </section>

    <!-- Accounts -->
    <section id="accounts" class="peel-card settings-card" aria-labelledby="accounts-heading">
      <div class="card-head-row">
        <h2 id="accounts-heading">Accounts</h2>
        <Button variant="secondary" size="sm" onclick={openNewAccount}>
          <Plus size={16} weight="bold" aria-hidden="true" />
          <span>Add account</span>
        </Button>
      </div>

      <div class="item-list">
        {#each data.allAccounts as acct (acct.id)}
          <div class="item-row" class:item-row--archived={Boolean(acct.archivedAt)}>
            <div class="item-row__info">
              <div class="item-row__title">
                <span>{acct.name}</span>
                {#if acct.archivedAt}
                  <Chip tone="neutral">Archived</Chip>
                {:else if acct.isSpendable}
                  <Chip tone="lime">Spendable</Chip>
                {:else}
                  <Chip tone="sky">Savings / excluded</Chip>
                {/if}
              </div>
              <p class="muted tabular-nums">
                Balance:
                <MoneyAmount
                  cents={acct.balanceCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  blurred={preferences.blurAmounts}
                />
              </p>
            </div>

            <div class="item-row__actions">
              {#if !acct.archivedAt}
                <button
                  type="button"
                  class="icon-btn"
                  aria-label="Check balance for {acct.name}"
                  title="Balance check"
                  onclick={() => balanceCheckModal.openModal(acct.id)}
                >
                  <Scales size={18} weight="bold" aria-hidden="true" />
                </button>
              {/if}

              <button
                type="button"
                class="icon-btn"
                aria-label="Edit {acct.name}"
                onclick={() => openEditAccount(acct)}
              >
                <PencilSimple size={18} weight="bold" aria-hidden="true" />
              </button>

              <form
                method="POST"
                action="?/toggleArchiveAccount"
                use:enhance={() => {
                  return async ({ result, update }) => {
                    await update();
                    if (result.type === 'success') {
                      showToast(acct.archivedAt ? 'Account restored' : 'Account archived');
                    }
                  };
                }}
              >
                <input type="hidden" name="id" value={acct.id} />
                <input type="hidden" name="archived" value={acct.archivedAt ? 'false' : 'true'} />
                <Button type="submit" variant="outline" size="sm">
                  {acct.archivedAt ? 'Restore' : 'Archive'}
                </Button>
              </form>
            </div>
          </div>
        {/each}
      </div>
    </section>

    <!-- Categories (drag & keyboard reorderable with svelte-dnd-action) -->
    <section id="categories" class="peel-card settings-card" aria-labelledby="categories-heading">
      <div class="card-head-row">
        <h2 id="categories-heading">Categories</h2>
        <span class="muted">Drag or Space + Arrows to reorder</span>
      </div>

      <div
        class="dnd-list"
        aria-label="Expense categories"
        use:dndzone={{
          items: expenseCategories,
          flipDurationMs: preferences.effectiveReducedMotion ? 0 : 180,
          dropTargetStyle: {}
        }}
        onconsider={handleDndConsider}
        onfinalize={(e) => void handleDndFinalize(e)}
      >
        {#each expenseCategories as cat (cat.id)}
          <div
            class="item-row dnd-row"
            animate:flip={{ duration: preferences.effectiveReducedMotion ? 0 : 180 }}
          >
            <div class="dnd-row__left">
              <DotsSixVertical size={18} weight="bold" class="drag-icon" aria-hidden="true" />
              <span class="row-title">{cat.name}</span>
              {#if cat.monthlyLimitCents}
                <Chip tone="neutral">
                  Limit
                  <MoneyAmount
                    cents={cat.monthlyLimitCents}
                    currencyCode={preferences.currencyCode}
                    locale={preferences.locale}
                    hideWholeDecimals
                    blurred={preferences.blurAmounts}
                  />
                </Chip>
              {/if}
            </div>

            <div class="item-row__actions">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onclick={() => {
                  limitCat = cat;
                  limitValue = cat.monthlyLimitCents ? (cat.monthlyLimitCents / 100).toFixed(2) : '';
                  limitError = null;
                }}
              >
                {cat.monthlyLimitCents ? 'Edit limit' : 'Set limit'}
              </Button>

              <button
                type="button"
                class="icon-btn"
                aria-label="Rename {cat.name}"
                onclick={() => {
                  renamingCat = cat;
                  renameValue = cat.name;
                }}
              >
                <PencilSimple size={16} weight="bold" aria-hidden="true" />
              </button>

              <form
                method="POST"
                action="?/toggleArchiveCategory"
                use:enhance={() => {
                  return async ({ result, update }) => {
                    await update();
                    if (result.type === 'success') showToast('Category archived');
                  };
                }}
              >
                <input type="hidden" name="id" value={cat.id} />
                <input type="hidden" name="archived" value="true" />
                <button type="submit" class="icon-btn icon-btn--danger" aria-label="Archive {cat.name}">
                  <Trash size={16} weight="bold" aria-hidden="true" />
                </button>
              </form>
            </div>
          </div>
        {/each}
      </div>

      {#if incomeCategories.length > 0}
        <div class="income-cats">
          <span class="control-label">Income categories</span>
          <div class="chip-wrap">
            {#each incomeCategories as ic (ic.id)}
              <Chip tone="lime">{ic.name}</Chip>
            {/each}
          </div>
        </div>
      {/if}

      <form
        method="POST"
        action="?/createCategory"
        class="add-cat-form"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update();
            if (result.type === 'success') {
              newCategoryName = '';
              showToast('Category added');
            }
          };
        }}
      >
        <div class="add-cat-form__row">
          <Field
            id="new-category-name"
            name="name"
            label="New category"
            bind:value={newCategoryName}
            placeholder="e.g. Health"
            required
          />
          <Select
            id="new-category-kind"
            name="kind"
            label="Kind"
            options={categoryKindOptions}
            bind:value={newCategoryKind}
          />
        </div>
        <Button type="submit" variant="secondary" size="sm">
          <Plus size={16} weight="bold" aria-hidden="true" />
          <span>Add category</span>
        </Button>
      </form>
    </section>

    <!-- Notifications & SMTP -->
    <section
      id="notifications"
      class="peel-card settings-card settings-card--wide"
      aria-labelledby="notifications-heading"
    >
      <div class="card-head-row">
        <h2 id="notifications-heading">Notifications & SMTP</h2>
        <Button variant="secondary" size="sm" disabled={pushBusy} onclick={() => void enableWebPush()}>
          {pushBusy ? 'Enabling…' : 'Enable browser push'}
        </Button>
      </div>

      <form
        method="POST"
        action="?/saveNotifications"
        class="card-form"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update({ reset: false });
            if (result.type === 'success') {
              smtpPass = '';
              showToast('Notification settings saved');
            }
          };
        }}
      >
        <div class="two-col">
          <div class="card-form">
            <Switch
              id="notif-bills"
              name="notifyBillReminders"
              label="Bill reminders"
              bind:checked={notifyBillReminders}
            />
            <Switch
              id="notif-price"
              name="notifyPriceChanges"
              label="Price change warnings"
              bind:checked={notifyPriceChanges}
            />
            <Switch
              id="notif-email"
              name="notifyEmailEnabled"
              label="Also send email via SMTP"
              bind:checked={notifyEmailEnabled}
            />
            <Switch
              id="notif-backup"
              name="notifyEmailBackup"
              label="Email backup reminders"
              bind:checked={notifyEmailBackup}
            />
            <Switch
              id="notif-weekly"
              name="notifyWeeklySummary"
              label="Weekly summary"
              bind:checked={notifyWeeklySummary}
            />
            <Field
              id="notif-days"
              name="remindBeforeDays"
              label="Remind days before due date"
              inputmode="numeric"
              bind:value={remindBeforeDays}
            />
          </div>

          <div class="card-form">
            <div class="two-col">
              <Field id="smtp-host" name="smtpHost" label="SMTP host" bind:value={smtpHost} placeholder="smtp.example.com" />
              <Field id="smtp-port" name="smtpPort" label="Port" inputmode="numeric" bind:value={smtpPort} placeholder="587" />
            </div>
            <div class="two-col">
              <Field id="smtp-user" name="smtpUser" label="SMTP username" bind:value={smtpUser} />
              <Field
                id="smtp-pass"
                name="smtpPass"
                type="password"
                label="SMTP password"
                bind:value={smtpPass}
                placeholder={data.notifications.hasSmtpPass ? 'Saved (leave blank to keep)' : 'Optional'}
              />
            </div>
            <div class="two-col">
              <Field id="smtp-from" name="smtpFrom" label="From address" bind:value={smtpFrom} placeholder="peel@example.com" />
              <Field id="smtp-to" name="smtpTo" label="Send reminders to" bind:value={smtpTo} placeholder="you@example.com" />
            </div>
            <Switch id="smtp-secure" name="smtpSecure" label="Use TLS (port 465)" bind:checked={smtpSecure} />
          </div>
        </div>

        {#if form?.notifError}
          <p class="inline-error" role="alert">{form.notifError}</p>
        {/if}

        <div class="card-actions">
          <Button type="submit" variant="primary">Save notification settings</Button>
        </div>
      </form>
    </section>

    <!-- Two-factor & passkeys -->
    <SecuritySettingsCard
      twoFactorEnabled={data.security.enabled}
      remainingRecoveryCodes={data.security.remainingRecoveryCodes}
      passkeys={data.security.passkeys}
      secretsKeyConfigured={data.autoBackup.secretsKeyConfigured}
    />

    <!-- Optional check-ins & fun -->
    <section class="peel-card settings-card" aria-labelledby="extras-heading">
      <h2 id="extras-heading">Check-ins &amp; fun</h2>
      <p class="muted" style="font-size: 0.875rem;">
        Optional extras — all start off so Home stays calm.
      </p>
      <div class="card-form">
        <Switch
          id="settings-weekly-checkin"
          name="weeklyCheckinEnabled"
          label="Weekly check-in"
          description="Show a skippable 3-step review once a week (unpaid bills, balances, week ahead)."
          checked={weeklyCheckinEnabled}
          disabled={savingExtras}
          onchange={(v) => void saveExtrasToggle({ weeklyCheckinEnabled: v })}
        />
        <Switch
          id="settings-no-spend-streaks"
          name="showNoSpendStreaks"
          label="Show no-spend streaks"
          description="Track quiet no-spend days in Stats. Bills and transfers never interrupt a streak."
          checked={showNoSpendStreaks}
          disabled={savingExtras}
          onchange={(v) => void saveExtrasToggle({ showNoSpendStreaks: v })}
        />
      </div>
    </section>

    <!-- Connections & Notification Center link (Batch 7) -->
    <section class="peel-card settings-card" aria-labelledby="conn-link-heading">
      <h2 id="conn-link-heading">Connections &amp; Notification Center</h2>
      <p class="muted" style="font-size: 0.875rem;">
        Manage your notification inbox, event channels, PWA push devices, webhooks, scoped API tokens, MCP server, and private calendar feed. All outbound features start off.
      </p>
      <div class="card-actions">
        <Button href="/connections" variant="secondary">Open Connections</Button>
      </div>
    </section>

    <!-- Account -->
    <section class="peel-card settings-card settings-card--wide" aria-labelledby="account-heading">
      <div class="card-head-row">
        <h2 id="account-heading">Account</h2>
        <span class="muted">Signed in as {data.user?.username}</span>
      </div>

      <form
        method="POST"
        action="?/changePassword"
        class="card-form password-form"
        use:enhance={() => {
          return async ({ result, update }) => {
            await update();
            if (result.type === 'success') {
              currentPassword = '';
              newPassword = '';
              showToast('Password updated');
            }
          };
        }}
      >
        <div class="two-col">
          <Field
            id="settings-current-password"
            name="currentPassword"
            type="password"
            label="Current password"
            bind:value={currentPassword}
            placeholder="your current password"
            required
            autocomplete="current-password"
            error={form?.passwordErrors?.currentPassword ?? null}
          />

          <Field
            id="settings-new-password"
            name="newPassword"
            type="password"
            label="New password"
            hint="At least {MIN_PASSWORD_LENGTH} characters."
            bind:value={newPassword}
            placeholder="At least {MIN_PASSWORD_LENGTH} characters"
            required
            minlength={MIN_PASSWORD_LENGTH}
            autocomplete="new-password"
            error={form?.passwordErrors?.newPassword ?? null}
          />
        </div>

        <div class="card-actions">
          <Button type="submit" variant="secondary">Change password</Button>
          <Button
            type="button"
            variant="danger"
            onclick={() => {
              deleteConfirm = '';
              deleteModalOpen = true;
            }}
          >
            Delete all data
          </Button>
        </div>
      </form>

      <div class="divider"></div>

      <div class="card-actions">
        <Button
          type="button"
          variant="outline"
          disabled={loggingOut}
          onclick={() => void requestLogout()}
        >
          {loggingOut ? 'Logging out…' : 'Log out'}
        </Button>
      </div>
    </section>
  </div>
</div>

<!-- Monthly Category Limit Modal -->
<Modal
  open={limitCat !== null}
  onOpenChange={(open) => {
    if (!open) limitCat = null;
  }}
  title={limitCat ? `${limitCat.name} monthly limit` : 'Monthly limit'}
  description="Quiet until you reach 80% of this limit in a month. Leave blank to turn off."
  maxWidth="440px"
>
  <form class="card-form" onsubmit={(e) => void saveCategoryLimit(e)}>
    <Field
      id="cat-limit-amount"
      name="monthlyLimit"
      label="Monthly limit"
      bind:value={limitValue}
      placeholder="e.g. 300"
      inputmode="decimal"
    />

    {#if limitError}
      <p class="inline-error" role="alert">{limitError}</p>
    {/if}

    <div class="card-actions">
      <Button type="submit" variant="primary" disabled={limitSaving}>
        {limitSaving ? 'Saving…' : 'Save limit'}
      </Button>
      {#if limitCat?.monthlyLimitCents}
        <Button
          type="button"
          variant="outline"
          disabled={limitSaving}
          onclick={() => {
            limitValue = '';
            void saveCategoryLimit(new SubmitEvent('submit'));
          }}
        >
          Remove limit
        </Button>
      {/if}
    </div>
  </form>
</Modal>

<!-- Add/Edit Account Modal -->
<Modal
  bind:open={accountModalOpen}
  title={editingAccount ? `Edit ${editingAccount.name}` : 'Add account'}
  maxWidth="460px"
>
  <form
    method="POST"
    action={editingAccount ? '?/updateAccount' : '?/createAccount'}
    class="card-form"
    use:enhance={() => {
      return async ({ result, update }) => {
        await update();
        if (result.type === 'success') {
          accountModalOpen = false;
          showToast(editingAccount ? 'Account updated' : 'Account added');
        }
      };
    }}
  >
    {#if editingAccount}
      <input type="hidden" name="id" value={editingAccount.id} />
    {/if}

    <Field
      id="acct-name"
      name="name"
      label="Account name"
      bind:value={acctName}
      placeholder="e.g. Savings"
      required
    />

    <Select
      id="acct-type"
      name="type"
      label="Type"
      options={accountTypeOptions}
      bind:value={acctType}
    />

    <Field
      id="acct-starting"
      name="startingBalance"
      label="Starting balance"
      bind:value={acctStarting}
      inputmode="decimal"
      placeholder="0.00"
    />

    <Switch
      id="acct-spendable"
      name="isSpendable"
      label="Include in spendable balance"
      description="Turn off for savings or reserve accounts."
      bind:checked={acctSpendable}
    />

    <div class="card-actions">
      <Button type="submit" variant="primary">Save account</Button>
    </div>
  </form>
</Modal>

<!-- Rename Category Modal -->
<Modal
  open={renamingCat !== null}
  onOpenChange={(open) => {
    if (!open) renamingCat = null;
  }}
  title="Rename category"
  maxWidth="400px"
>
  {#if renamingCat}
    <form
      method="POST"
      action="?/renameCategory"
      class="card-form"
      use:enhance={() => {
        return async ({ result, update }) => {
          await update();
          if (result.type === 'success') {
            renamingCat = null;
            showToast('Category renamed');
          }
        };
      }}
    >
      <input type="hidden" name="id" value={renamingCat.id} />
      <Field
        id="rename-cat-input"
        name="name"
        label="Category name"
        bind:value={renameValue}
        required
      />
      <Button type="submit" variant="primary">Save name</Button>
    </form>
  {/if}
</Modal>

<!-- Restore Backup Modal -->
<Modal
  bind:open={restoreModalOpen}
  title="Restore from backup"
  description="Replaces your current accounts, categories, recurring rules, goals, and transactions with a plain (.json) or encrypted (.peelenc) Peel backup."
  maxWidth="460px"
>
  <form class="card-form" onsubmit={(e) => void handleRestoreSubmit(e)}>
    <div class="control-block">
      <label for="backup-file" class="control-label">Peel backup file (.json or .peelenc)</label>
      <input
        id="backup-file"
        bind:this={backupFileInput}
        type="file"
        accept="application/json,application/zip,.json,.zip,.peelenc"
        class="file-input"
        onchange={handleBackupFileChange}
        required
      />
    </div>

    {#if restoreIsEncrypted}
      <Field
        id="restore-passphrase"
        name="passphrase"
        type="password"
        label="Backup passphrase"
        bind:value={restorePassphrase}
        placeholder="Passphrase used to encrypt this backup"
        required
      />
    {/if}

    {#if restoreError}
      <p class="inline-error" role="alert">{restoreError}</p>
    {/if}

    <div class="card-actions">
      <Button type="submit" variant="primary" disabled={restoring}>
        {restoring ? 'Restoring…' : 'Restore backup'}
      </Button>
    </div>
  </form>
</Modal>

<!-- Delete All Data Confirmation Modal -->
<Modal
  bind:open={deleteModalOpen}
  title="Delete all financial data"
  description="This permanently erases all transactions, custom accounts, and custom categories. Download a full backup first."
  maxWidth="440px"
>
  <form
    method="POST"
    action="?/deleteAllData"
    class="card-form"
    use:enhance={() => {
      return async ({ result, update }) => {
        await update();
        if (result.type === 'success') {
          deleteModalOpen = false;
          showToast('All financial data deleted');
        }
      };
    }}
  >
    <Field
      id="delete-confirm-input"
      name="confirmText"
      label="Type DELETE to confirm"
      bind:value={deleteConfirm}
      placeholder="DELETE"
      required
      error={form?.deleteError ?? null}
    />
    <Button type="submit" variant="danger" disabled={deleteConfirm !== 'DELETE'}>
      Delete all data
    </Button>
  </form>
</Modal>

<!-- Unsynced Offline Entries Logout Warning Modal -->
<Modal
  open={logoutConfirmCount > 0}
  onOpenChange={(open) => {
    if (!open) logoutConfirmCount = 0;
  }}
  title="Unsynced offline entries"
  description="You have {logoutConfirmCount} unsynced {logoutConfirmCount === 1 ? 'entry' : 'entries'} on this device. Logging out will clear cached financial pages, and your unsynced entries will stay saved safely on this device until you log back in."
  maxWidth="440px"
>
  <div class="card-actions">
    <Button variant="secondary" onclick={() => (logoutConfirmCount = 0)}>Stay logged in</Button>
    <Button variant="danger" disabled={loggingOut} onclick={() => void executeLogout()}>
      {loggingOut ? 'Logging out…' : 'Log out & keep unsynced entries'}
    </Button>
  </div>
</Modal>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    align-items: start;
  }

  .settings-card {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-width: 0;
  }

  .settings-card--wide {
    grid-column: 1 / -1;
  }

  .card-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .muted {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .card-form {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .control-block {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    width: 100%;
  }

  .control-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .card-actions,
  .data-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .trash-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .row-title {
    font-weight: 600;
    font-size: 0.9375rem;
  }

  .item-list,
  .dnd-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px 12px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .item-row--archived {
    opacity: 0.6;
  }

  .item-row__info {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .item-row__title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    flex-wrap: wrap;
  }

  .item-row__actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .dnd-row {
    cursor: grab;
  }

  .dnd-row__left {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 10px;
    min-width: 0;
  }

  .dnd-row :global(.drag-icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .icon-btn {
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

  .icon-btn:hover {
    background-color: var(--raised-hover);
    color: var(--text);
  }

  .icon-btn--danger:hover {
    color: var(--coral-text);
  }

  .income-cats {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .chip-wrap {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .add-cat-form {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    padding-top: 8px;
    border-top: 1px solid var(--border-subtle);
  }

  .add-cat-form__row,
  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    width: 100%;
  }

  .file-input {
    width: 100%;
    padding: 12px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
  }

  .divider {
    height: 1px;
    background-color: var(--border-subtle);
  }

  .inline-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 500;
  }

  .payday-info,
  .backup-status {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .inline-link {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--sky-text);
  }

  @media (max-width: 860px) {
    .settings-grid,
    .two-col,
    .add-cat-form__row {
      grid-template-columns: 1fr;
    }
  }
</style>
