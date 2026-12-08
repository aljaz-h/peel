<script lang="ts">
  import { scaleBand } from 'd3-scale';
  import { Axis, Bar, Chart, Svg } from 'layerchart';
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
      value: b.spentCents / 100
    }))
  );

  const maxVal = $derived(Math.max(100, ...chartData.map((d) => d.value)) * 1.18);
</script>

<figure class="spend-figure">
  <div class="bar-values" style:grid-template-columns="repeat({bars.length}, minmax(0, 1fr))">
    {#each bars as b (b.month)}
      <span class="bar-val tabular-nums">
        {preferences.blurAmounts
          ? '•••'
          : formatCents(b.spentCents, {
              currencyCode: preferences.currencyCode,
              locale: preferences.locale,
              hideWholeDecimals: true
            })}
      </span>
    {/each}
  </div>

  <div class="chart-box">
    <Chart
      data={chartData}
      x="label"
      xScale={scaleBand().padding(0.18)}
      y="value"
      yDomain={[0, maxVal]}
      padding={{ top: 6, bottom: 28, left: 4, right: 4 }}
    >
      <Svg>
        {#each chartData as b (b.month)}
          <Bar
            data={b}
            radius={12}
            rounded="all"
            fill={b.isCurrent ? 'var(--lime)' : 'var(--raised)'}
            onpointerenter={() => (hovered = b)}
            onpointerleave={() => (hovered = null)}
          />
        {/each}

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
      {preferences.blurAmounts
        ? '••••'
        : formatCents(hovered.spentCents, {
            currencyCode: preferences.currencyCode,
            locale: preferences.locale
          })}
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

  .bar-values {
    display: grid;
    gap: 6px;
    text-align: center;
  }

  .bar-val {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chart-box {
    width: 100%;
    height: 210px;
  }

  .hover-readout {
    font-size: 0.875rem;
    color: var(--text);
  }
</style>
