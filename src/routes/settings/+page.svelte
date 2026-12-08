<script lang="ts">
  import { enhance } from '$app/forms';
  import { APP_NAME, MIN_PASSWORD_LENGTH, SUPPORTED_CURRENCIES } from '#lib/config';
  import {
    Button,
    Field,
    SegmentedControl,
    Select,
    Switch,
    showToast
  } from '#lib/components/ui';
  import { preferences, type ThemeChoice } from '#lib/stores/preferences.svelte';
  import type { ActionData, PageData } from './$types';

  interface Props {
    data: PageData;
    form: ActionData;
  }

  let { data, form }: Props = $props();

  let theme = $state<ThemeChoice>('dark');
  let currencyCode = $state('EUR');
  let blurAmounts = $state(false);
  let currentPassword = $state('');
  let newPassword = $state('');

  $effect(() => {
    theme = data.settings.theme;
    currencyCode = data.settings.currencyCode;
    blurAmounts = data.settings.blurAmounts;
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
</script>

<svelte:head>
  <title>Settings | {APP_NAME}</title>
</svelte:head>

<div class="settings">
  <div class="page-head">
    <h1>Settings</h1>
  </div>

  <div class="settings-grid">
    <!-- Looks card (No payday field in Phase 1 until recurring income rule exists in Phase 2) -->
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
        <div class="control-block">
          <span class="control-label">Theme</span>
          <SegmentedControl
            name="theme"
            ariaLabel="Theme"
            options={themeOptions}
            bind:value={theme}
            onchange={(next) => preferences.applyThemeToDocument(next)}
          />
        </div>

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

        {#if form?.looksError}
          <p class="inline-error" role="alert">{form.looksError}</p>
        {/if}

        <div class="card-actions">
          <Button type="submit" variant="primary">Save changes</Button>
        </div>
      </form>
    </section>

    <!-- Account card -->
    <section class="peel-card settings-card" aria-labelledby="account-heading">
      <div class="card-head-row">
        <h2 id="account-heading">Account</h2>
        <span class="muted">Signed in as {data.user?.username}</span>
      </div>

      <form
        method="POST"
        action="?/changePassword"
        class="card-form"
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

        <div class="card-actions">
          <Button type="submit" variant="secondary">Change password</Button>
        </div>
      </form>

      <div class="divider"></div>

      <form method="POST" action="?/logout" use:enhance>
        <Button type="submit" variant="outline">Log out</Button>
      </form>
    </section>
  </div>
</div>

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
    gap: 20px;
  }

  .card-head-row {
    display: flex;
    align-items: baseline;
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
    gap: 18px;
  }

  .control-block {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .control-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 4px;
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

  @media (max-width: 860px) {
    .settings-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
