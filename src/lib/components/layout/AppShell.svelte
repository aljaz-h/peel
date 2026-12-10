<script lang="ts">
  import { page } from '$app/state';
  import Bell from 'phosphor-svelte/lib/Bell';
  import CalendarBlank from 'phosphor-svelte/lib/CalendarBlank';
  import ChartBar from 'phosphor-svelte/lib/ChartBar';
  import DotsThreeOutline from 'phosphor-svelte/lib/DotsThreeOutline';
  import Eye from 'phosphor-svelte/lib/Eye';
  import EyeSlash from 'phosphor-svelte/lib/EyeSlash';
  import GearSix from 'phosphor-svelte/lib/GearSix';
  import House from 'phosphor-svelte/lib/House';
  import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
  import Moon from 'phosphor-svelte/lib/Moon';
  import Repeat from 'phosphor-svelte/lib/Repeat';
  import SignOut from 'phosphor-svelte/lib/SignOut';
  import Sparkle from 'phosphor-svelte/lib/Sparkle';
  import Sun from 'phosphor-svelte/lib/Sun';
  import Target from 'phosphor-svelte/lib/Target';
  import Trash from 'phosphor-svelte/lib/Trash';
  import Wallet from 'phosphor-svelte/lib/Wallet';
  import type { Snippet } from 'svelte';
  import { BrandLogo, Button, Modal, SlidingPill, Switch } from '#lib/components/ui';
  import {
    clearFinancialPageCaches,
    countOfflineTransactions,
    flushOfflineQueue
  } from '#lib/offline/queue';
  import { commandBar } from '#lib/stores/command-bar.svelte';
  import { notificationsStore } from '#lib/stores/notifications.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    children: Snippet;
  }

  let { children }: Props = $props();

  let moreOpen = $state(false);
  let logoutConfirmCount = $state(0);
  let loggingOut = $state(false);

  let desktopNavEl = $state<HTMLElement | null>(null);
  let mobileNavEl = $state<HTMLElement | null>(null);

  // Mobile "More" bottom sheet drag-to-dismiss state
  let sheetDragY = $state(0);
  let sheetDragging = $state(false);
  let sheetStartY = 0;

  function onSheetPointerDown(e: PointerEvent) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    sheetDragging = true;
    sheetStartY = e.clientY;
    sheetDragY = 0;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function onSheetPointerMove(e: PointerEvent) {
    if (!sheetDragging) return;
    const dy = Math.max(0, e.clientY - sheetStartY);
    sheetDragY = dy;
  }

  function onSheetPointerEnd() {
    if (!sheetDragging) return;
    sheetDragging = false;
    if (sheetDragY > 84) {
      moreOpen = false;
    }
    sheetDragY = 0;
  }

  async function executeLogout() {
    loggingOut = true;
    try {
      await clearFinancialPageCaches();
      notificationsStore.clearOnLogout();
      await fetch('/settings?/logout', {
        method: 'POST',
        body: new FormData()
      }).catch(() => {});
      moreOpen = false;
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

  const desktopNav = [
    { href: '/', label: 'Home' },
    { href: '/money', label: 'Money' },
    { href: '/subs', label: 'Subs' },
    { href: '/goals', label: 'Goals' },
    { href: '/stats', label: 'Stats' },
    { href: '/what-if', label: 'What if' }
  ] as const;

  const currentPath = $derived(page.url.pathname);
  const isSettings = $derived(currentPath.startsWith('/settings'));
  const isMoreArea = $derived(
    currentPath.startsWith('/settings') ||
      currentPath === '/trash' ||
      currentPath === '/stats' ||
      currentPath === '/what-if' ||
      currentPath === '/calendar'
  );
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

    <nav bind:this={desktopNavEl} class="nav-pill" aria-label="Primary">
      <SlidingPill
        container={desktopNavEl}
        activeSelector=".nav-pill__link--active"
        activeKey={currentPath}
      />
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
        class="header-btn header-btn--icon header-btn--bell"
        aria-label={notificationsStore.unreadCount > 0
          ? `Notifications (${notificationsStore.unreadCount} unread)`
          : 'Notifications'}
        title={notificationsStore.unreadCount > 0
          ? `Notifications (${notificationsStore.unreadCount} unread)`
          : 'Notifications'}
        onclick={() => notificationsStore.toggleDrawer()}
      >
        <Bell size={19} weight="bold" aria-hidden="true" />
        {#if notificationsStore.unreadCount > 0}
          <span class="bell-badge" aria-hidden="true">
            {notificationsStore.unreadCount > 9 ? '9+' : notificationsStore.unreadCount}
          </span>
        {/if}
      </button>

      <button
        type="button"
        class="header-btn header-btn--icon"
        aria-label="Open command bar"
        title="Command bar (Ctrl+K)"
        onclick={() => commandBar.openModal()}
      >
        <MagnifyingGlass size={19} weight="bold" aria-hidden="true" />
      </button>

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
        class="header-btn header-btn--icon"
        aria-label="Switch to {nextThemeLabel.toLowerCase()}"
        title={nextThemeLabel}
        onclick={() => preferences.toggleLightDark()}
      >
        {#if preferences.effectiveTheme === 'dark'}
          <Sun size={19} weight="bold" aria-hidden="true" />
        {:else}
          <Moon size={19} weight="bold" aria-hidden="true" />
        {/if}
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
        class="header-btn header-btn--icon header-btn--bell"
        aria-label={notificationsStore.unreadCount > 0
          ? `Notifications (${notificationsStore.unreadCount} unread)`
          : 'Notifications'}
        onclick={() => notificationsStore.toggleDrawer()}
      >
        <Bell size={19} weight="bold" aria-hidden="true" />
        {#if notificationsStore.unreadCount > 0}
          <span class="bell-badge" aria-hidden="true">
            {notificationsStore.unreadCount > 9 ? '9+' : notificationsStore.unreadCount}
          </span>
        {/if}
      </button>

      <button
        type="button"
        class="header-btn header-btn--icon"
        aria-label="Open command bar"
        onclick={() => commandBar.openModal()}
      >
        <MagnifyingGlass size={19} weight="bold" aria-hidden="true" />
      </button>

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
        class="header-btn header-btn--icon"
        aria-label="Switch to {nextThemeLabel.toLowerCase()}"
        title={nextThemeLabel}
        onclick={() => preferences.toggleLightDark()}
      >
        {#if preferences.effectiveTheme === 'dark'}
          <Sun size={19} weight="bold" aria-hidden="true" />
        {:else}
          <Moon size={19} weight="bold" aria-hidden="true" />
        {/if}
      </button>
    </div>
  </header>

  <main id="main-content" class="shell-main" tabindex="-1">
    {@render children()}
  </main>

  <!-- Phone 5-tab bottom navigation: Home, Money, Subs, Goals, More -->
  <nav bind:this={mobileNavEl} class="mobile-nav" aria-label="Mobile">
    <SlidingPill
      container={mobileNavEl}
      activeSelector=".mobile-nav__item--active"
      activeKey={`${currentPath}|${moreOpen}`}
    />
    <a
      href="/"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isActive('/')}
      aria-current={isActive('/') ? 'page' : undefined}
    >
      <House size={19} weight={isActive('/') ? 'fill' : 'regular'} aria-hidden="true" />
      <span>Home</span>
    </a>

    <a
      href="/money"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isActive('/money')}
      aria-current={isActive('/money') ? 'page' : undefined}
    >
      <Wallet size={19} weight={isActive('/money') ? 'fill' : 'regular'} aria-hidden="true" />
      <span>Money</span>
    </a>

    <a
      href="/subs"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isActive('/subs')}
      aria-current={isActive('/subs') ? 'page' : undefined}
    >
      <Repeat size={19} weight={isActive('/subs') ? 'fill' : 'regular'} aria-hidden="true" />
      <span>Subs</span>
    </a>

    <a
      href="/goals"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isActive('/goals')}
      aria-current={isActive('/goals') ? 'page' : undefined}
    >
      <Target size={19} weight={isActive('/goals') ? 'fill' : 'regular'} aria-hidden="true" />
      <span>Goals</span>
    </a>

    <button
      type="button"
      class="mobile-nav__item"
      class:mobile-nav__item--active={isMoreArea || moreOpen}
      aria-expanded={moreOpen}
      onclick={() => (moreOpen = true)}
    >
      <DotsThreeOutline
        size={19}
        weight={isMoreArea || moreOpen ? 'fill' : 'regular'}
        aria-hidden="true"
      />
      <span>More</span>
    </button>
  </nav>
</div>

<Modal
  bind:open={moreOpen}
  title="More"
  maxWidth="420px"
  variant="sheet"
  dragY={sheetDragY}
  dragging={sheetDragging}
>
  <div
    class="sheet-handle-zone"
    onpointerdown={onSheetPointerDown}
    onpointermove={onSheetPointerMove}
    onpointerup={onSheetPointerEnd}
    onpointercancel={onSheetPointerEnd}
    aria-hidden="true"
  >
    <span class="sheet-handle-bar"></span>
  </div>
  <div class="more-menu">
    <a href="/stats" class="more-link" onclick={() => (moreOpen = false)}>
      <ChartBar size={20} weight="bold" aria-hidden="true" />
      <span>Stats</span>
    </a>

    <a href="/what-if" class="more-link" onclick={() => (moreOpen = false)}>
      <Sparkle size={20} weight="bold" aria-hidden="true" />
      <span>What if</span>
    </a>

    <a href="/calendar" class="more-link" onclick={() => (moreOpen = false)}>
      <CalendarBlank size={20} weight="bold" aria-hidden="true" />
      <span>Bill calendar</span>
    </a>

    <a href="/trash" class="more-link" onclick={() => (moreOpen = false)}>
      <Trash size={20} weight="bold" aria-hidden="true" />
      <span>Trash</span>
    </a>

    <a href="/settings" class="more-link" onclick={() => (moreOpen = false)}>
      <GearSix size={20} weight="bold" aria-hidden="true" />
      <span>Settings</span>
    </a>

    <div class="more-divider"></div>

    <Switch
      id="more-blur-toggle"
      label="Blur amounts"
      checked={preferences.blurAmounts}
      onchange={(v) => preferences.setBlurAmounts(v, true)}
    />

    <div class="more-divider"></div>

    <button
      type="button"
      class="more-link more-link--danger"
      disabled={loggingOut}
      onclick={() => void requestLogout()}
    >
      <SignOut size={20} weight="bold" aria-hidden="true" />
      <span>{loggingOut ? 'Logging out…' : 'Log out'}</span>
    </button>
  </div>
</Modal>

<Modal
  open={logoutConfirmCount > 0}
  onOpenChange={(open) => {
    if (!open) logoutConfirmCount = 0;
  }}
  title="Unsynced offline entries"
  description="You have {logoutConfirmCount} unsynced {logoutConfirmCount === 1 ? 'entry' : 'entries'} on this device. Logging out will clear cached financial pages, and your unsynced entries will stay saved safely on this device until you log back in."
  maxWidth="440px"
>
  <div class="more-menu">
    <Button variant="secondary" fullWidth onclick={() => (logoutConfirmCount = 0)}>
      Stay logged in
    </Button>
    <Button
      variant="danger"
      fullWidth
      disabled={loggingOut}
      onclick={() => void executeLogout()}
    >
      {loggingOut ? 'Logging out…' : 'Log out & keep unsynced entries'}
    </Button>
  </div>
</Modal>

<style>
  .shell {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    max-width: var(--shell-max-width, 1200px);
    width: 100%;
    margin: 0 auto;
    padding: 0 24px;
    transition: max-width var(--dur-base) var(--ease-out);
  }

  .desktop-header {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 16px;
    padding: 20px 0 24px;
    view-transition-name: peel-header;
  }

  .brand-link {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    min-height: var(--tap-min);
    border-radius: 12px;
  }

  .nav-pill {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-self: center;
    gap: 2px;
    padding: 5px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
    border: 1px solid var(--border-subtle);
  }

  .nav-pill__link {
    position: relative;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 40px;
    padding: 0 18px;
    border-radius: var(--radius-pill);
    font-size: 0.9375rem;
    font-weight: 500;
    color: var(--muted);
    white-space: nowrap;
    transition:
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  .nav-pill__link:active {
    transform: scale(0.97);
  }

  .nav-pill__link:hover:not(.nav-pill__link--active) {
    color: var(--text);
  }

  .nav-pill__link--active {
    background-color: var(--lime);
    color: var(--ink);
    font-weight: 600;
  }

  .nav-pill:global([data-sliding-ready='true']) .nav-pill__link--active {
    background-color: transparent;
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
    padding: 0 16px;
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
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  .header-btn:active {
    transform: scale(0.96);
  }

  .header-btn:hover {
    background-color: var(--raised);
  }

  .header-btn--icon {
    width: var(--tap-min);
    padding: 0;
  }

  .header-btn--bell {
    position: relative;
  }

  .bell-badge {
    position: absolute;
    top: 4px;
    right: 4px;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    border-radius: 999px;
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.6875rem;
    font-weight: 700;
    line-height: 18px;
    text-align: center;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  :global(:root[data-theme='mono']) .bell-badge {
    background-color: var(--text);
    color: var(--bg);
  }

  .header-btn--active {
    background-color: var(--lime);
    color: var(--ink);
    border-color: transparent;
  }

  .shell-main {
    flex: 1 1 auto;
    padding-bottom: 48px;
    view-transition-name: peel-main;
  }

  .sheet-handle-zone {
    display: none;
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
    gap: 10px;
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

  @media (max-width: 960px) {
    .shell {
      padding-left: calc(16px + env(safe-area-inset-left, 0px));
      padding-right: calc(16px + env(safe-area-inset-right, 0px));
    }

    .desktop-header {
      display: none;
    }

    .mobile-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: calc(14px + env(safe-area-inset-top, 0px)) 0 18px;
      view-transition-name: peel-header;
    }

    .sheet-handle-zone {
      display: flex;
      justify-content: center;
      padding: 4px 0 14px;
      margin-top: -10px;
      cursor: grab;
      touch-action: none;
    }

    .sheet-handle-bar {
      width: 40px;
      height: 5px;
      border-radius: var(--radius-pill);
      background-color: var(--border-strong);
    }

    .mobile-header__actions {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .shell-main {
      padding-bottom: calc(132px + env(safe-area-inset-bottom, 0px));
    }

    .mobile-nav {
      position: fixed;
      left: calc(10px + env(safe-area-inset-left, 0px));
      right: calc(10px + env(safe-area-inset-right, 0px));
      bottom: calc(10px + env(safe-area-inset-bottom, 0px));
      z-index: 60;
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 2px;
      padding: 6px;
      border-radius: var(--radius-pill);
      background-color: var(--card);
      border: 1px solid var(--border);
      view-transition-name: peel-bottom-nav;
    }

    .mobile-nav__item {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      min-height: 46px;
      padding: 4px 2px;
      border: 0;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--muted);
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      transition:
        color var(--dur-fast) var(--ease-out),
        transform var(--dur-fast) var(--ease-out);
    }

    .mobile-nav__item:active {
      transform: scale(0.95);
    }

    .mobile-nav__item--active {
      background-color: var(--lime);
      color: var(--ink);
    }

    .mobile-nav:global([data-sliding-ready='true']) .mobile-nav__item--active {
      background-color: transparent;
    }
  }
</style>
