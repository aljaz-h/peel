<script lang="ts">
  import { scaleBand } from 'd3-scale';
  import { Axis, Bar, Chart, Labels, Svg } from 'layerchart';
  import { formatCents } from '#lib/domain/money';
  import type { MonthlyBarPoint } from '#lib/server/queries/stats';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    bars: readonly MonthlyBarPoint[];
  }

  let { bars }: Props = $props();

  let hovered = $state<MonthlyBarPoint | null>(null);

  const chartData = $derived(
    bars.map((b) => ({
      ...b,
      value: b.spentCents / 100,
      formattedValue:
        b.spentCents === 0
          ? ''
          : preferences.blurAmounts
            ? '•••'
            : formatCents(
                Math.abs(b.spentCents) >= 10000 ? Math.round(b.spentCents / 100) * 100 : b.spentCents,
                {
                  currencyCode: preferences.currencyCode,
                  locale: preferences.locale,
                  hideWholeDecimals: true
                }
              )
    }))
  );

  const maxVal = $derived(Math.max(100, ...chartData.map((d) => d.value)) * 1.15);
</script>

<figure class="spend-figure">
  <div class="chart-box">
    <Chart
      data={chartData}
      x="label"
      xScale={scaleBand().padding(0.18)}
      y="value"
      yDomain={[0, maxVal]}
      padding={{ top: 28, bottom: 28, left: 4, right: 4 }}
    >
      <Svg>
        {#each chartData as b (b.month)}
          <Bar
            data={b}
            radius={12}
            rounded="all"
            fill={b.isCurrent ? 'var(--lime)' : 'var(--raised)'}
            stroke={b.isCurrent ? 'none' : 'var(--border)'}
            strokeWidth={b.isCurrent ? 0 : 1}
            onpointerenter={() => (hovered = b)}
            onpointerleave={() => (hovered = null)}
          />
        {/each}

        <Labels
          placement="outside"
          offset={8}
          value="formattedValue"
          fill="var(--muted)"
          font-size={12}
          font-weight={500}
        />

        <Axis
          placement="bottom"
          rule={false}
          tickLength={0}
          tickLabelProps={{
            fill: 'var(--muted)',
            'font-size': 12,
            'font-family': 'var(--font-body)'
          }}
        />
      </Svg>
    </Chart>
  </div>

  {#if hovered}
    <p class="hover-readout tabular-nums" aria-live="polite">
      <strong>{hovered.label}</strong>:
      {#if hovered.spentCents === 0}
        <span class="muted">No data</span>
      {:else}
        {preferences.blurAmounts
          ? '••••'
          : formatCents(hovered.spentCents, {
              currencyCode: preferences.currencyCode,
              locale: preferences.locale
            })}
      {/if}
    </p>
  {/if}
</figure>

<style>
  .spend-figure {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  @keyframes peel-spend-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .chart-box {
    width: 100%;
    height: 235px;
    animation: peel-spend-in var(--dur-base) var(--ease-out) both;
  }

  .chart-box :global(rect) {
    transition:
      y var(--dur-base) var(--ease-out),
      height var(--dur-base) var(--ease-out),
      fill var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }

  .hover-readout {
    font-size: 0.875rem;
    color: var(--text);
    animation: peel-spend-in var(--dur-fast) var(--ease-out) both;
  }
</style>
