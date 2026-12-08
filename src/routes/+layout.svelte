<script lang="ts">
  import '#lib/styles/fonts';
  import '#lib/styles/tokens.css';
  import '#lib/styles/base.css';

  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import AddExpenseModal from '#lib/components/features/AddExpenseModal.svelte';
  import AppShell from '#lib/components/layout/AppShell.svelte';
  import { ToastHost } from '#lib/components/ui';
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

    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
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
