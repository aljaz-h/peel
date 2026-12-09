<script lang="ts">
  import { goto } from '$app/navigation';
  import Bell from 'phosphor-svelte/lib/Bell';
  import CaretRight from 'phosphor-svelte/lib/CaretRight';
  import Database from 'phosphor-svelte/lib/Database';
  import Info from 'phosphor-svelte/lib/Info';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import Palette from 'phosphor-svelte/lib/Palette';
  import PlugsConnected from 'phosphor-svelte/lib/PlugsConnected';
  import ShieldCheck from 'phosphor-svelte/lib/ShieldCheck';
  import Sparkle from 'phosphor-svelte/lib/Sparkle';
  import Wallet from 'phosphor-svelte/lib/Wallet';
  import { onMount } from 'svelte';
  import { APP_NAME, APP_VERSION } from '#lib/config';
  import { searchSettings } from '#lib/domain/settings-index';
  import { preferences } from '#lib/stores/preferences.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();
  let query = $state('');

  const matches = $derived(searchSettings(query));

  // On desktop (>= 961px), /settings redirects smoothly to /settings/appearance
  onMount(() => {
    if (window.matchMedia('(min-width: 961px)').matches) {
      void goto('/settings/appearance', { replaceState: true });
    }
  });

  const appearanceSummary = $derived.by(() => {
    const p =
      preferences.themePreset === 'amoled'
        ? 'AMOLED'
        : preferences.themePreset === 'mono'
          ? 'Mono'
          : 'Peel';
    const m =
      preferences.themePreset === 'amoled'
        ? 'Dark'
        : preferences.theme[0]!.toUpperCase() + preferences.theme.slice(1);
    return `${p}, ${m}`;
  });

  const moneySummary = $derived(
    `${data.settings.currencyCode} · ${data.allAccounts.filter((a) => !a.archivedAt).length} accounts`
  );

  const notifSummary = $derived(
    `${data.connections.pushDevices.length} push · ${data.notifications.notifyEmailEnabled ? 'Email on' : 'Email off'}`
  );

  const connSummary = $derived(
    `${data.connections.webhooks.length} webhooks · ${data.connections.tokens.length} tokens${data.connections.settings.mcpEnabled ? ' · MCP on' : ''}`
  );

  const securitySummary = $derived(
    `${data.security.enabled ? '2FA on' : '2FA off'} · ${data.security.passkeys.length} ${data.security.passkeys.length === 1 ? 'passkey' : 'passkeys'}`
  );

  const dataSummaryText = $derived(
    `${data.autoBackup.enabled ? 'Auto-backup on' : 'Manual backups'} · ${data.trashCount} in Trash`
  );

  const extrasSummary = $derived.by(() => {
    const active: string[] = [];
    if (data.extras.weeklyCheckinEnabled) active.push('Weekly check-in');
    if (data.extras.showNoSpendStreaks) active.push('No-spend streaks');
    return active.length > 0 ? active.join(', ') : 'All off';
  });
</script>

<svelte:head>
  <title>Settings | {APP_NAME}</title>
</svelte:head>

<div class="mobile-settings-index">
  <div class="index-head">
    <h1>Settings</h1>
    <span class="muted">v{APP_VERSION}</span>
  </div>

  <div class="index-search">
    <MagnifyingGlass size={18} weight="bold" class="index-search__icon" aria-hidden="true" />
    <input
      type="search"
      class="index-search__input"
      placeholder="Search settings…"
      aria-label="Search settings"
      bind:value={query}
    />
  </div>

  {#if query.trim().length > 0}
    <div class="peel-card index-list">
      {#if matches.length === 0}
        <p class="index-empty">No matching settings.</p>
      {:else}
        {#each matches as m (m.id)}
          <a href={m.href} class="index-row">
            <div class="index-row__text">
              <span class="index-row__title">{m.label}</span>
              <span class="index-row__sub">{m.sectionLabel}</span>
            </div>
            <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
          </a>
        {/each}
      {/if}
    </div>
  {:else}
    <nav class="peel-card index-list" aria-label="Settings sections">
      <a href="/settings/appearance" class="index-row">
        <span class="index-row__icon"><Palette size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Appearance</span>
          <span class="index-row__sub">{appearanceSummary}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/money" class="index-row">
        <span class="index-row__icon"><Wallet size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Money</span>
          <span class="index-row__sub">{moneySummary}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/notifications" class="index-row">
        <span class="index-row__icon"><Bell size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Notifications</span>
          <span class="index-row__sub">{notifSummary}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/connections" class="index-row">
        <span class="index-row__icon"><PlugsConnected size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Connections</span>
          <span class="index-row__sub">{connSummary}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/security" class="index-row">
        <span class="index-row__icon"><ShieldCheck size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Security</span>
          <span class="index-row__sub">{securitySummary}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/data" class="index-row">
        <span class="index-row__icon"><Database size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Data</span>
          <span class="index-row__sub">{dataSummaryText}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/extras" class="index-row">
        <span class="index-row__icon"><Sparkle size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">Extras</span>
          <span class="index-row__sub">{extrasSummary}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>

      <a href="/settings/about" class="index-row">
        <span class="index-row__icon"><Info size={20} weight="bold" aria-hidden="true" /></span>
        <span class="index-row__text">
          <span class="index-row__title">About</span>
          <span class="index-row__sub">{APP_NAME} v{APP_VERSION}</span>
        </span>
        <CaretRight size={18} weight="bold" class="index-row__caret" aria-hidden="true" />
      </a>
    </nav>
  {/if}
</div>

<style>
  .mobile-settings-index {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .index-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }

  .muted {
    color: var(--muted);
    font-size: 0.875rem;
  }

  .index-search {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px;
    min-height: 46px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--card);
  }

  .index-search :global(.index-search__icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .index-search__input {
    width: 100%;
    min-height: 44px;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 1rem;
  }

  .index-search__input:focus {
    outline: none;
  }

  .index-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 12px;
  }

  .index-row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    color: var(--text);
  }

  .index-row:hover {
    background-color: var(--raised-hover);
  }

  .index-row__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
    color: var(--text);
    flex-shrink: 0;
  }

  .index-row__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1 1 auto;
    min-width: 0;
  }

  .index-row__title {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .index-row__sub {
    font-size: 0.8125rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .index-row :global(.index-row__caret) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .index-empty {
    padding: 16px;
    text-align: center;
    color: var(--muted);
  }
</style>
