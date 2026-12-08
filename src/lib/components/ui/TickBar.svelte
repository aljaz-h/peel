<script lang="ts">
  interface Props {
    totalTicks?: number;
    limeRatio: number; // 0..1
    skyRatio: number; // 0..1
    ariaLabel: string;
  }

  let { totalTicks = 30, limeRatio, skyRatio, ariaLabel }: Props = $props();

  const ticks = $derived.by(() => {
    const clampedLime = Math.max(0, Math.min(1, limeRatio));
    const clampedSky = Math.max(0, Math.min(1 - clampedLime, skyRatio));
    const limeCount = Math.round(clampedLime * totalTicks);
    const skyCount = Math.min(totalTicks - limeCount, Math.round(clampedSky * totalTicks));

    return Array.from({ length: totalTicks }, (_, i) => {
      if (i < limeCount) return 'lime' as const;
      if (i < limeCount + skyCount) return 'sky' as const;
      return 'empty' as const;
    });
  });
</script>

<div class="tick-bar" role="img" aria-label={ariaLabel}>
  {#each ticks as tone, i (i)}
    <span
      class="tick tick--{tone}"
      style:--delay="{Math.min(i * 8, 220)}ms"
      aria-hidden="true"
    ></span>
  {/each}
</div>

<style>
  .tick-bar {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: 1fr;
    gap: 4px;
    width: 100%;
    height: 30px;
    align-items: stretch;
  }

  .tick {
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    transform-origin: bottom;
    animation: tick-in var(--dur-base) var(--ease-out) var(--delay, 0ms) both;
  }

  .tick--lime {
    background-color: var(--lime);
  }

  .tick--sky {
    background-color: var(--sky);
  }

  @keyframes tick-in {
    from {
      opacity: 0.3;
      transform: scaleY(0.55);
    }
    to {
      opacity: 1;
      transform: scaleY(1);
    }
  }
</style>
