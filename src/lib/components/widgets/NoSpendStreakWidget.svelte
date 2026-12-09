<script lang="ts">
  import NoSpendStreakCard from '#lib/components/features/NoSpendStreakCard.svelte';
  import type { NoSpendStreakResult } from '#lib/domain/streaks';

  interface Props {
    streak: NoSpendStreakResult | null;
  }

  let { streak }: Props = $props();
</script>

{#if streak}
  <NoSpendStreakCard enabled={true} {streak} />
{:else}
  <section class="peel-card widget-card" aria-labelledby="widget-streak-heading">
    <h2 id="widget-streak-heading">No-spend streak</h2>
    <p class="widget-empty">No streak data yet.</p>
  </section>
{/if}

<style>
  .widget-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .widget-empty {
    font-size: 0.9375rem;
    color: var(--muted);
  }
</style>
