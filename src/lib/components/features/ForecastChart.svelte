<script lang="ts">
  import { scaleBand } from 'd3-scale';
  import { Axis, Bar, Chart, Svg } from 'layerchart';
  import type { ForecastPoint } from '#lib/domain/forecast';
  import { formatCents } from '#lib/domain/money';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    points: readonly ForecastPoint[];
  }

  let { points }: Props = $props();

  const patternId = 'peel-forecast-stripes';
  const negPatternId = 'peel-forecast-neg';
  let hovered = $state<ForecastPoint | null>(null);

  const chartData = $derived(
    points.map((p) => ({
      ...p,
      value: Math.max(0, p.balanceCents / 100)
    }))
  );

  const maxVal = $derived(Math.max(100, ...chartData.map((d) => d.value)) * 1.12);
</script>

<figure class="forecast-figure">
  <div class="chart-box">
    <Chart
      data={chartData}
      x="label"
      xScale={scaleBand().padding(0.18)}
      y="value"
      yDomain={[0, maxVal]}
      padding={{ top: 10, bottom: 28, left: 4, right: 4 }}
    >
      <Svg>
        <defs>
          <pattern
            id={patternId}
            width="10"
            height="10"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="10" height="10" fill="var(--card)" />
            <rect width="4.5" height="10" fill="var(--sky)" />
          </pattern>
          <pattern
            id={negPatternId}
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-45)"
          >
            <rect width="8" height="8" fill="var(--coral)" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="var(--ink)" stroke-width="2" />
          </pattern>
        </defs>

        {#each chartData as pt (pt.date)}
          <Bar
            data={pt}
            radius={10}
            rounded="all"
            fill={pt.balanceCents < 0
              ? `url(#${negPatternId})`
              : pt.isForecast
                ? `url(#${patternId})`
                : 'var(--lime)'}
            stroke={pt.balanceCents < 0
              ? 'var(--coral-text)'
              : pt.isForecast
                ? 'var(--sky)'
                : 'none'}
            strokeWidth={pt.isForecast || pt.balanceCents < 0 ? 1.5 : 0}
            onpointerenter={() => (hovered = pt)}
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
        : formatCents(hovered.balanceCents, {
            currencyCode: preferences.currencyCode,
            locale: preferences.locale
          })}
      {#if hovered.isForecast}
        <span class="muted">(forecast)</span>
      {/if}
    </p>
  {/if}

  <!-- Accessible data summary for screen readers -->
  <table class="visually-hidden">
    <caption>Projected balance forecast</caption>
    <thead>
      <tr>
        <th scope="col">Date</th>
        <th scope="col">Projected balance</th>
      </tr>
    </thead>
    <tbody>
      {#each points as p (p.date)}
        <tr>
          <td>{p.label}</td>
          <td>
            {preferences.blurAmounts
              ? 'Amount hidden'
              : formatCents(p.balanceCents, {
                  currencyCode: preferences.currencyCode,
                  locale: preferences.locale
                })}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
</figure>

<style>
  .forecast-figure {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  @keyframes peel-chart-in {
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
    height: 196px;
    animation: peel-chart-in var(--dur-base) var(--ease-out) both;
  }

  .chart-box :global(rect) {
    transition:
      opacity var(--dur-fast) var(--ease-out),
      transform var(--dur-base) var(--ease-out);
  }

  .hover-readout {
    font-size: 0.875rem;
    color: var(--text);
    animation: peel-chart-in var(--dur-fast) var(--ease-out) both;
  }

  .muted {
    color: var(--muted);
    margin-inline-start: 4px;
  }
</style>
