<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import ArrowLeft from 'phosphor-svelte/lib/ArrowLeft';
  import Bell from 'phosphor-svelte/lib/Bell';
  import Database from 'phosphor-svelte/lib/Database';
  import Info from 'phosphor-svelte/lib/Info';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import Palette from 'phosphor-svelte/lib/Palette';
  import PlugsConnected from 'phosphor-svelte/lib/PlugsConnected';
  import ShieldCheck from 'phosphor-svelte/lib/ShieldCheck';
  import Sparkle from 'phosphor-svelte/lib/Sparkle';
  import Wallet from 'phosphor-svelte/lib/Wallet';
  import type { Snippet } from 'svelte';
  import { SlidingPill } from '#lib/components/ui';
  import {
    SETTINGS_SECTIONS,
    searchSettings,
    type SettingsSectionId
  } from '#lib/domain/settings-index';

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();

  let sidebarNavEl = $state<HTMLElement | null>(null);
  let searchQuery = $state('');
  let searchFocused = $state(false);

  const currentPath = $derived(page.url.pathname);
  const isIndex = $derived(currentPath === '/settings');
  const activeSection = $derived(
    SETTINGS_SECTIONS.find((s) => currentPath.startsWith(s.href)) ?? null
  );
  const searchMatches = $derived(searchSettings(searchQuery));

  // Highlight deep-linked setting item briefly when ?highlight=<id> is present
  $effect(() => {
    const targetId = page.url.searchParams.get('highlight');
    if (!targetId || typeof document === 'undefined') return;
    const timer = setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-setting-id="${targetId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('setting-highlight');
        setTimeout(() => el.classList.remove('setting-highlight'), 1800);
      }
    }, 120);
    return () => clearTimeout(timer);
  });

  async function jumpToResult(href: string) {
    searchQuery = '';
    searchFocused = false;
    await goto(href);
  }
</script>

{#snippet sectionIcon(id: SettingsSectionId)}
  {#if id === 'appearance'}
    <Palette size={18} weight="bold" aria-hidden="true" />
  {:else if id === 'money'}
    <Wallet size={18} weight="bold" aria-hidden="true" />
  {:else if id === 'notifications'}
    <Bell size={18} weight="bold" aria-hidden="true" />
  {:else if id === 'connections'}
    <PlugsConnected size={18} weight="bold" aria-hidden="true" />
  {:else if id === 'security'}
    <ShieldCheck size={18} weight="bold" aria-hidden="true" />
  {:else if id === 'data'}
    <Database size={18} weight="bold" aria-hidden="true" />
  {:else if id === 'extras'}
    <Sparkle size={18} weight="bold" aria-hidden="true" />
  {:else}
    <Info size={18} weight="bold" aria-hidden="true" />
  {/if}
{/snippet}

<div class="settings-shell" class:settings-shell--index={isIndex}>
  <!-- Desktop sticky sidebar -->
  <aside class="settings-sidebar" aria-label="Settings sections">
    <h1 class="settings-sidebar__title">Settings</h1>

    <div class="settings-search">
      <div class="settings-search__box">
        <MagnifyingGlass size={16} weight="bold" class="settings-search__icon" aria-hidden="true" />
        <input
          type="search"
          class="settings-search__input"
          placeholder="Search settings…"
          aria-label="Search settings"
          bind:value={searchQuery}
          onfocus={() => (searchFocused = true)}
          onblur={() => setTimeout(() => (searchFocused = false), 150)}
          onkeydown={(e) => {
            if (e.key === 'Enter' && searchMatches[0]) {
              e.preventDefault();
              void jumpToResult(searchMatches[0].href);
            }
          }}
        />
      </div>

      {#if searchFocused && searchQuery.trim().length > 0}
        <div class="settings-search__results" role="listbox" aria-label="Matching settings">
          {#if searchMatches.length === 0}
            <p class="settings-search__empty">No matching settings</p>
          {:else}
            {#each searchMatches as item (item.id)}
              <button
                type="button"
                role="option"
                aria-selected="false"
                class="settings-search__item"
                onmousedown={(e) => {
                  e.preventDefault();
                  void jumpToResult(item.href);
                }}
              >
                <span class="settings-search__label">{item.label}</span>
                <span class="settings-search__sec">{item.sectionLabel}</span>
              </button>
            {/each}
          {/if}
        </div>
      {/if}
    </div>

    <nav bind:this={sidebarNavEl} class="settings-nav" aria-label="Settings navigation">
      <SlidingPill
        container={sidebarNavEl}
        activeSelector=".settings-nav__link--active"
        activeKey={currentPath}
        radius="var(--radius-row)"
      />
      {#each SETTINGS_SECTIONS as sec (sec.id)}
        {@const active = currentPath.startsWith(sec.href)}
        <a
          href={sec.href}
          class="settings-nav__link"
          class:settings-nav__link--active={active}
          aria-current={active ? 'page' : undefined}
        >
          {@render sectionIcon(sec.id)}
          <span>{sec.label}</span>
        </a>
      {/each}
    </nav>
  </aside>

  <!-- Main section content -->
  <div class="settings-content">
    {#if !isIndex && activeSection}
      <div class="mobile-back-bar">
        <a href="/settings" class="mobile-back-link">
          <ArrowLeft size={18} weight="bold" aria-hidden="true" />
          <span>Settings</span>
        </a>
        <span class="mobile-back-title">{activeSection.label}</span>
      </div>
    {/if}

    {#key currentPath}
      <div class="settings-section-pane">
        {@render children()}
      </div>
    {/key}
  </div>
</div>

<style>
  .settings-shell {
    display: grid;
    grid-template-columns: 248px minmax(0, 1fr);
    gap: 28px;
    align-items: start;
  }

  .settings-sidebar {
    position: sticky;
    top: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .settings-sidebar__title {
    font-size: 1.75rem;
    padding-inline: 6px;
  }

  .settings-search {
    position: relative;
  }

  .settings-search__box {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 12px;
    min-height: 42px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--card);
  }

  .settings-search__box:focus-within {
    border-color: var(--focus-ring);
  }

  .settings-search__box :global(.settings-search__icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .settings-search__input {
    width: 100%;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 0.9rem;
  }

  .settings-search__input:focus {
    outline: none;
  }

  .settings-search__results {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    z-index: 40;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px;
    border-radius: var(--radius-menu);
    border: 1.5px solid var(--border);
    background-color: var(--card);
  }

  .settings-search__item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: 8px 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    text-align: start;
    cursor: pointer;
  }

  .settings-search__item:hover {
    background-color: var(--raised);
  }

  .settings-search__label {
    font-size: 0.875rem;
    font-weight: 600;
  }

  .settings-search__sec {
    font-size: 0.75rem;
    color: var(--muted);
  }

  .settings-search__empty {
    padding: 10px;
    font-size: 0.8125rem;
    color: var(--muted);
    text-align: center;
  }

  .settings-nav {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border-radius: var(--radius-card);
    background-color: var(--card);
    border: 1px solid var(--card-border, var(--border-subtle));
  }

  .settings-nav__link {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--radius-row);
    color: var(--muted);
    font-size: 0.9375rem;
    font-weight: 500;
    transition:
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  .settings-nav__link:hover:not(.settings-nav__link--active) {
    color: var(--text);
  }

  .settings-nav__link:active {
    transform: scale(0.98);
  }

  .settings-nav__link--active {
    background-color: var(--lime);
    color: var(--ink);
    font-weight: 600;
  }

  .settings-nav:global([data-sliding-ready='true']) .settings-nav__link--active {
    background-color: transparent;
  }

  .settings-content {
    max-width: 820px;
    width: 100%;
    min-width: 0;
  }

  :global(:root[data-width='wide']) .settings-content,
  :global(:root[data-width='full']) .settings-content {
    max-width: 980px;
  }

  @keyframes settings-pane-in {
    from {
      opacity: 0;
      transform: translateY(5px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .settings-section-pane {
    display: flex;
    flex-direction: column;
    gap: 20px;
    animation: settings-pane-in var(--dur-fast) var(--ease-out) both;
  }

  :global(.setting-highlight) {
    outline: 2px solid var(--lime) !important;
    outline-offset: 4px;
    border-radius: var(--radius-row);
  }

  .mobile-back-bar {
    display: none;
  }

  @media (max-width: 960px) {
    .settings-shell {
      grid-template-columns: 1fr;
      gap: 16px;
    }

    .settings-sidebar {
      display: none;
    }

    .settings-content {
      max-width: 100%;
    }

    .mobile-back-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }

    .mobile-back-link {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: var(--tap-min);
      padding: 0 14px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border-subtle);
      font-size: 0.9375rem;
      font-weight: 600;
      color: var(--text);
    }

    .mobile-back-title {
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--muted);
    }
  }
</style>
