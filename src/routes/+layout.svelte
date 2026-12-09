<script lang="ts">
  import '#lib/styles/fonts';
  import '#lib/styles/tokens.css';
  import '#lib/styles/base.css';

  import { invalidateAll, onNavigate } from '$app/navigation';
  import { onMount, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import AddExpenseModal from '#lib/components/features/AddExpenseModal.svelte';
  import AffordabilityModal from '#lib/components/features/AffordabilityModal.svelte';
  import BalanceCheckModal from '#lib/components/features/BalanceCheckModal.svelte';
  import CommandBar from '#lib/components/features/CommandBar.svelte';
  import AppShell from '#lib/components/layout/AppShell.svelte';
  import { ToastHost, showToast } from '#lib/components/ui';
  import { clearFinancialPageCaches, flushOfflineQueue } from '#lib/offline/queue';
  import { commandBar } from '#lib/stores/command-bar.svelte';
  import { preferences, type ThemeChoice } from '#lib/stores/preferences.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';
  import type { LayoutData } from './$types';

  interface Props {
    data: LayoutData;
    children: Snippet;
  }

  let { data, children }: Props = $props();

  $effect(() => {
    const settings = data.settings;
    untrack(() => {
      preferences.hydrate(settings);
    });
  });

  // Smooth route transitions using View Transitions API (navbar stays still, skipped with reduced motion)
  onNavigate((navigation) => {
    if (typeof document === 'undefined' || !('startViewTransition' in document)) return;
    if (preferences.effectiveReducedMotion) return;
    if (navigation.from?.url.pathname === navigation.to?.url.pathname) return;

    return new Promise((resolve) => {
      const vt = document.startViewTransition(async () => {
        resolve();
        await navigation.complete;
      });
      vt.finished.catch(() => {});
    });
  });

  async function syncOffline() {
    if (!data.user) return;
    const res = await flushOfflineQueue();
    if (res.synced > 0) {
      await invalidateAll();
      showToast(`Synced ${res.synced} offline ${res.synced === 1 ? 'entry' : 'entries'}`);
    }
    if (res.authExpired && res.remaining > 0) {
      await clearFinancialPageCaches();
      window.location.replace('/login');
      return;
    }
    if (res.retryableError && res.remaining > 0) {
      showToast(
        `${res.remaining} offline ${res.remaining === 1 ? 'entry' : 'entries'} waiting to sync — will retry automatically.`
      );
    }
  }

  // Trigger queue sync automatically right after logging in (handles expired-session re-login)
  $effect(() => {
    const userId = data.user?.id;
    if (userId && typeof window !== 'undefined') {
      void syncOffline();
    }
  });

  function onGlobalKeyDown(event: KeyboardEvent) {
    if (!data.user) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      commandBar.toggle();
    }
  }

  onMount(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === 'peel_theme') {
        const val = event.newValue;
        if (val === 'dark' || val === 'light' || val === 'system') {
          void preferences.setTheme(val as ThemeChoice, false);
        }
      }
    }

    function onOnline() {
      void syncOffline();
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible') {
        void syncOffline();
      }
    }

    window.addEventListener('storage', onStorage);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);

    // PWA app shortcuts (?action=add-expense or ?action=add-income)
    if (data.user) {
      const action = new URLSearchParams(window.location.search).get('action');
      if (action === 'add-expense' || action === 'add-income') {
        quickAddModal.openPrefilled({ type: action === 'add-income' ? 'income' : 'expense' });
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('action');
        window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
      }

      // Sync App Badge where supported
      const nav = navigator as Navigator & {
        setAppBadge?: (count?: number) => Promise<void>;
        clearAppBadge?: () => Promise<void>;
      };
      if (typeof nav.setAppBadge === 'function') {
        if (data.unreadNotifications > 0) {
          void nav.setAppBadge(data.unreadNotifications).catch(() => {});
        } else {
          void nav.clearAppBadge?.().catch(() => {});
        }
      }
    }

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  });
</script>

<svelte:window onkeydown={onGlobalKeyDown} />

{#if data.user}
  <AppShell>
    {@render children()}
  </AppShell>
  <AddExpenseModal
    accounts={data.accounts}
    categories={data.categories}
    favorites={data.favorites}
    today={data.today}
  />
  <BalanceCheckModal accounts={data.accounts} today={data.today} />
  <AffordabilityModal />
  <CommandBar
    accounts={data.accounts}
    categories={data.categories}
    favorites={data.favorites}
    today={data.today}
  />
{:else}
  {@render children()}
{/if}

<ToastHost />
