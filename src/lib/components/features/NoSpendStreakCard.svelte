<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { Switch, showToast } from '#lib/components/ui';
  import type { NoSpendStreakResult } from '#lib/domain/streaks';

  interface Props {
    enabled: boolean;
    streak: NoSpendStreakResult;
  }

  let { enabled, streak }: Props = $props();
  let localEnabled = $state(false);
  let saving = $state(false);

  $effect(() => {
    localEnabled = enabled;
  });

  async function toggle(next: boolean) {
    localEnabled = next;
    saving = true;
    try {
      const res = await fetch('/api/check-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'settings', showNoSpendStreaks: next })
      });
      if (res.ok) {
        await invalidateAll();
        showToast(next ? 'No-spend streaks shown' : 'No-spend streaks hidden');
      }
    } finally {
      saving = false;
    }
  }
</script>

<section class="peel-card streak-card" aria-labelledby="streak-heading">
  <div class="streak-card__head">
    <div>
      <h2 id="streak-heading">No-spend streak</h2>
      <p class="streak-card__sub">Bills and transfers never interrupt a streak.</p>
    </div>
    <Switch
      id="stats-show-streaks"
      name="showNoSpendStreaks"
      label="Show streaks"
      checked={localEnabled}
      disabled={saving}
      onchange={(v) => void toggle(v)}
    />
  </div>

  {#if localEnabled}
    <div class="streak-tile">
      <p class="streak-tile__big font-display">
        {streak.currentStreakDays}
        <span>{streak.currentStreakDays === 1 ? 'day' : 'days'}</span>
      </p>
      <p class="streak-tile__meta">
        {#if streak.bestStreakDays > 0}
          Best so far: {streak.bestStreakDays} {streak.bestStreakDays === 1 ? 'day' : 'days'}
        {:else}
          A calm start — every no-spend day adds up.
        {/if}
      </p>
    </div>
  {:else}
    <p class="streak-card__off">Off by default. Turn on anytime if you enjoy tracking quiet days.</p>
  {/if}
</section>

<style>
  .streak-card {
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .streak-card__head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .streak-card__head h2 {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
  }

  .streak-card__sub {
    font-size: 0.8125rem;
    color: var(--muted);
    margin-top: 2px;
  }

  .streak-tile {
    padding: 18px 20px;
    border-radius: var(--radius-row);
    background-color: var(--sky);
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .streak-tile__big {
    font-size: 1.875rem;
    font-weight: 800;
    line-height: 1.15;
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .streak-tile__big span {
    font-size: 1rem;
    font-weight: 600;
  }

  .streak-tile__meta {
    font-size: 0.875rem;
    opacity: 0.85;
  }

  .streak-card__off {
    font-size: 0.875rem;
    color: var(--muted);
  }
</style>
