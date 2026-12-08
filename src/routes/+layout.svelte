<script lang="ts">
  import '#lib/styles/fonts';
  import '#lib/styles/tokens.css';
  import '#lib/styles/base.css';

  import { invalidateAll } from '$app/navigation';
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import AddExpenseModal from '#lib/components/features/AddExpenseModal.svelte';
  import AppShell from '#lib/components/layout/AppShell.svelte';
  import { ToastHost, showToast } from '#lib/components/ui';
  import { flushOfflineQueue } from '#lib/offline/queue';
  import { preferences, type ThemeChoice } from '#lib/stores/preferences.svelte';
  import type { LayoutData } from './$types';

  interface Props {
    data: LayoutData;
    children: Snippet;
  }

  let { data, children }: Props = $props();

  $effect(() => {
    preferences.hydrate(data.settings);
  });

  onMount(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === 'peel_theme') {
        const val = event.newValue;
        if (val === 'dark' || val === 'light' || val === 'system') {
          void preferences.setTheme(val as ThemeChoice, false);
        }
      }
    }

    async function syncOffline() {
      if (!data.user) return;
      const res = await flushOfflineQueue();
      if (res.synced > 0) {
        await invalidateAll();
        showToast(`Synced ${res.synced} offline ${res.synced === 1 ? 'entry' : 'entries'}`);
      }
    }

    void syncOffline();
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', syncOffline);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', syncOffline);
    };
  });
</script>

{#if data.user}
  <AppShell>
    {@render children()}
  </AppShell>
  <AddExpenseModal
    accounts={data.accounts}
    categories={data.categories}
    today={data.today}
  />
{:else}
  {@render children()}
{/if}

<ToastHost />
