<script lang="ts">
  import FavoritesBar from '#lib/components/features/FavoritesBar.svelte';
  import type { AccountWithBalance } from '#lib/server/queries/accounts';
  import type { FavoriteRecord } from '#lib/server/queries/favorites';

  interface Props {
    favorites: readonly FavoriteRecord[];
    accounts: readonly AccountWithBalance[];
    categories: ReadonlyArray<{ id: string; name: string; kind: 'expense' | 'income' }>;
    today: string;
  }

  let { favorites, accounts, categories, today }: Props = $props();
</script>

<section class="peel-card widget-card" aria-labelledby="widget-favs-heading">
  <div class="widget-head">
    <h2 id="widget-favs-heading">Favorites</h2>
    <span class="widget-sub">One tap to log</span>
  </div>
  {#if favorites.length === 0}
    <p class="widget-empty">Save a recurring coffee or lunch as a favorite in Money to tap it here.</p>
  {:else}
    <FavoritesBar {favorites} {accounts} {categories} {today} />
  {/if}
</section>

<style>
  .widget-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .widget-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .widget-sub {
    font-size: 0.8125rem;
    color: var(--muted);
  }
  .widget-empty {
    font-size: 0.9375rem;
    color: var(--muted);
  }
</style>
