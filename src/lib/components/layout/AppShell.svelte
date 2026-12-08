<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import DotsThreeOutline from 'phosphor-svelte/lib/DotsThreeOutline';
  import Eye from 'phosphor-svelte/lib/Eye';
  import EyeSlash from 'phosphor-svelte/lib/EyeSlash';
  import GearSix from 'phosphor-svelte/lib/GearSix';
  import House from 'phosphor-svelte/lib/House';
  import Moon from 'phosphor-svelte/lib/Moon';
  import SignOut from 'phosphor-svelte/lib/SignOut';
  import Sun from 'phosphor-svelte/lib/Sun';
  import Trash from 'phosphor-svelte/lib/Trash';
  import Wallet from 'phosphor-svelte/lib/Wallet';
  import type { Snippet } from 'svelte';
  import { BrandLogo, Modal, Switch } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();

  let moreOpen = $state(false);

  // Show only built routes — Subs, Goals, Stats, What if unlock in Phases 2–4.
  const desktopNav = [
    { href: '/', label: 'Home' },
    { href: '/money', label: 'Money' }
  ] as const;

  const currentPath = $derived(page.url.pathname);
  const isSettings = $derived(currentPath === '/settings');
  const isMoreArea = $derived(currentPath === '/settings' || currentPath === '/trash');
  const nextThemeLabel = $derived(preferences.effectiveTheme === 'dark' ? 'Light mode' : 'Dark mode');

  function isActive(href: string): boolean {
    if (href === '/') return currentPath === '/';
    return currentPath.startsWith(href);
  }
</script>

<a href="#main-content" class="skip-link visually-hidden">Skip to main content</a>

<div class="shell">
  <!-- Desktop top header -->
  <header class="desktop-header">
    <a href="/" class="brand-link" aria-label="Peel home">
      <BrandLogo height={28} />
    </a>

    <nav class="nav-pill" aria-label="Primary">
      {#each desktopNav as item (item.href)}
        <a
          href={item.href}
          class="nav-pill__link"
          class:nav-pill__link--active={isActive(item.href)}
          aria-current={isActive(item.href) ? 'page' : undefined}
        >
          {item.label}
        </a>
      {/each}
    </nav>

    <div class="header-actions">
      <button
        type="button"
        class="header-btn header-btn--icon"
        class:header-btn--active={preferences.blurAmounts}
        aria-pressed={preferences.blurAmounts}
        aria-label={preferences.blurAmounts ? 'Show amounts' : 'Blur amounts'}
        title={preferences.blurAmounts ? 'Show amounts' : 'Blur amounts'}
        onclick={() => preferences.toggleBlur()}
      >
        {#if preferences.blurAmounts}
          <EyeSlash size={20} weight="bold" aria-hidden="true" />
        {:else}
          <Eye size={20} weight="bold" aria-hidden="true" />
        {/if}
      </button>

      <button
        type="button"
        class="header-btn"
        aria-label="Switch to {nextThemeLabel.toLowerCase()}"
        onclick={() => preferences.toggleLightDark()}
      >
        {#if preferences.effectiveTheme === 'dark'}
          <Sun size={18} weight="bold" aria-hidden="true" />
        {:else}
          <Moon size={18} weight="bold" aria-hidden="true" />
        {/if}
        <span>{nextThemeLabel}</span>
      </button>

      <a
        href="/settings"
        class="header-btn"
        class:header-btn--active={isSettings}
        aria-current={isSettings ? 'page' : undefined}
      >
        Settings
      </a>
    </div>
  </header>

  <!-- Mobile compact header -->
  <header class="mobile-header">
    <a href="/" class="brand-link" aria-label="Peel home">
      <BrandLogo height={24} />
    </a>

    <div class="mobile-header__actions">
      <button
        type="button"
        class="header-btn header-btn--icon"
        class:header-btn--active={preferences.blurAmounts}
        aria-pressed={preferences.blurAmounts}
        aria-label={preferences.blurAmounts ? 'Show amounts' : 'Blur amounts'}
        onclick={() => preferences.toggleBlur()}
      >
        {#if preferences.blurAmounts}
          <EyeSlash size={20} weight="bold" aria-hidden="true" />
        {:else}
          <Eye size={20} weight="bold" aria-hidden="true" />
        {/if}
      </button>

      <button
        type="button"
        class="header-btn"
        aria-label="Switch to {nextThemeLabel.toLowerCase()}"
        onclick={() => preferences.toggleLightDark()}
      >
        {nextThemeLabel}
      </button>
    </div>
  </header>

  <main id="main-content" class="shell-main" tabindex="-1">
    {@render children()}
  </main>

  <!-- Mobile bottom navigation (expands to 5 tabs: Home, Money, Subs, Goals, More as phases land) -->
  <nav class="mobile-nav" aria-label="Mobile">
    <a
      href="/"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isActive('/')}
      aria-current={isActive('/') ? 'page' : undefined}
    >
      <House size={20} weight={isActive('/') ? 'fill' : 'regular'} aria-hidden="true" />
      <span>Home</span>
    </a>

    <a
      href="/money"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isActive('/money')}
      aria-current={isActive('/money') ? 'page' : undefined}
    >
      <Wallet size={20} weight={isActive('/money') ? 'fill' : 'regular'} aria-hidden="true" />
      <span>Money</span>
    </a>

    <button
      type="button"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isMoreArea || moreOpen}
      aria-expanded={moreOpen}
      onclick={() => (moreOpen = true)}
    >
      <DotsThreeOutline size={20} weight={isMoreArea || moreOpen ? 'fill' : 'regular'} aria-hidden="true" />
      <span>More</span>
    </button>
  </nav>
</div>

<Modal bind:open={moreOpen} title="More" maxWidth="420px">
  <div class="more-menu">
    <a href="/settings" class="more-link" onclick={() => (moreOpen = false)}>
      <GearSix size={20} weight="bold" aria-hidden="true" />
      <span>Settings</span>
    </a>

    <a href="/trash" class="more-link" onclick={() => (moreOpen = false)}>
      <Trash size={20} weight="bold" aria-hidden="true" />
      <span>Trash</span>
    </a>

    <div class="more-divider"></div>

    <Switch
      id="more-blur-toggle"
      label="Blur amounts"
      checked={preferences.blurAmounts}
      onchange={(v) => preferences.setBlurAmounts(v, true)}
    />

    <div class="more-divider"></div>

    <form method="POST" action="/settings?/logout" use:enhance>
      <button type="submit" class="more-link more-link--danger">
        <SignOut size={20} weight="bold" aria-hidden="true" />
        <span>Log out</span>
      </button>
    </form>
  </div>
</Modal>

<style>
  .shell {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 24px;
  }

  .desktop-header {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 16px;
    padding: 20px 0 24px;
  }

  .brand-link {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    min-height: var(--tap-min);
    border-radius: 12px;
  }

  .nav-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
    border: 1px solid var(--border-subtle);
  }

  .nav-pill__link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 40px;
    padding: 0 20px;
    border-radius: var(--radius-pill);
    font-size: 0.9375rem;
    font-weight: 500;
    color: var(--muted);
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .nav-pill__link:hover:not(.nav-pill__link--active) {
    color: var(--text);
  }

  .nav-pill__link--active {
    background-color: var(--lime);
    color: var(--ink);
    font-weight: 600;
  }

  .header-actions {
    display: inline-flex;
    align-items: center;
    justify-self: end;
    gap: 8px;
  }

  .header-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: var(--tap-min);
    padding: 0 18px;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-pill);
    background-color: var(--card);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .header-btn:hover {
    background-color: var(--raised);
  }

  .header-btn--icon {
    width: var(--tap-min);
    padding: 0;
  }

  .header-btn--active {
    background-color: var(--lime);
    color: var(--ink);
    border-color: transparent;
  }
  .header-btn--active:hover {
    background-color: var(--lime-hover);
  }

  .shell-main {
    flex: 1 1 auto;
    padding-bottom: 48px;
  }

  .shell-main:focus {
    outline: none;
  }

  .mobile-header,
  .mobile-nav {
    display: none;
  }

  .more-menu {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .more-link {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
    text-align: start;
  }

  .more-link:hover {
    background-color: var(--raised-hover);
  }

  .more-link--danger {
    color: var(--coral-text);
  }

  .more-divider {
    height: 1px;
    background-color: var(--border-subtle);
  }

  @media (max-width: 767px) {
    .shell {
      padding: 0 16px;
    }

    .desktop-header {
      display: none;
    }

    .mobile-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 0 18px;
    }

    .mobile-header__actions {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .shell-main {
      padding-bottom: calc(88px + env(safe-area-inset-bottom, 0px));
    }

    .mobile-nav {
      position: fixed;
      inset-inline: 12px;
      bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      z-index: 60;
      display: flex;
      align-items: center;
      justify-content: space-around;
      gap: 4px;
      padding: 6px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border);
    }

    .mobile-nav__item {
      flex: 1 1 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-height: var(--tap-min);
      padding: 0 12px;
      border: 0;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--muted);
      font-size: 0.875rem;
      font-weight: 600;
      cursor: pointer;
    }

    .mobile-nav__item--active {
      background-color: var(--lime);
      color: var(--ink);
    }
  }
</style>
