<script lang="ts">
  import type { ForecastPoint } from '#lib/domain/forecast';
  import { formatCents } from '#lib/domain/money';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    points: readonly ForecastPoint[];
  }

  let { points }: Props = $props();

  let containerW = $state(560);
  let hoveredIdx = $state<number | null>(null);

  const H = 196;
  const W = $derived(Math.max(280, Math.round(containerW || 560)));
  const PAD = { top: 20, right: 16, bottom: 28, left: 64 };
  const plotW = $derived(Math.max(120, W - PAD.left - PAD.right));
  const plotH = H - PAD.top - PAD.bottom;

  const hasPoints = $derived(points.length > 0);
  const hasVariation = $derived.by(() => {
    if (points.length < 2) return false;
    const first = points[0]!.balanceCents;
    return points.some((p) => p.balanceCents !== first);
  });
  const flatBalanceCents = $derived(points[0]?.balanceCents ?? 0);

  const stats = $derived.by(() => {
    if (!hasPoints || !hasVariation) {
      return {
        min: 0,
        max: 100,
        mid: 50,
        coords: [] as Array<{ x: number; y: number; pt: ForecastPoint }>
      };
    }
    const vals = points.map((p) => p.balanceCents / 100);
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    const rawSpan = Math.max(1, max - min);
    min -= rawSpan * 0.12;
    max += rawSpan * 0.12;
    const span = Math.max(1, max - min);
    const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;

    const coords = points.map((pt, i) => {
      const x = points.length > 1 ? PAD.left + i * stepX : PAD.left + plotW / 2;
      const y = PAD.top + ((max - pt.balanceCents / 100) / span) * plotH;
      return { x, y, pt };
    });
    return { min, max, mid: (min + max) / 2, coords };
  });

  const zeroY = $derived.by(() => {
    if (stats.min >= 0 || stats.max <= 0) return null;
    const span = Math.max(1, stats.max - stats.min);
    return PAD.top + ((stats.max - 0) / span) * plotH;
  });

  const linePath = $derived.by(() => {
    const c = stats.coords;
    if (c.length === 0) return '';
    return c.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  });

  const areaPath = $derived.by(() => {
    const c = stats.coords;
    if (c.length < 2) return '';
    const bottomY = PAD.top + plotH;
    const first = c[0]!;
    const last = c[c.length - 1]!;
    return `${linePath} L ${last.x.toFixed(1)} ${bottomY.toFixed(1)} L ${first.x.toFixed(1)} ${bottomY.toFixed(1)} Z`;
  });

  const hovered = $derived(hoveredIdx !== null ? (points[hoveredIdx] ?? null) : null);

  function fmtAxis(val: number): string {
    if (preferences.blurAmounts) return '••••';
    return formatCents(Math.round(val * 100), {
      currencyCode: preferences.currencyCode,
      locale: preferences.locale,
      hideWholeDecimals: true
    });
  }
</script>

<figure class="forecast-figure">
  {#if !hasPoints || !hasVariation}
    <div class="forecast-empty">
      <p class="forecast-empty__title">
        {#if hasPoints && flatBalanceCents !== 0}
          Steady at
          <span class="tabular-nums">
            {preferences.blurAmounts
              ? '••••'
              : formatCents(flatBalanceCents, {
                  currencyCode: preferences.currencyCode,
                  locale: preferences.locale
                })}
          </span>
        {:else}
          No forecast movement yet
        {/if}
      </p>
      <p class="forecast-empty__sub">
        Add a payday or recurring bill in <a href="/subs" class="forecast-empty__link">Subs</a> to see how your balance moves over time.
      </p>
    </div>
  {:else}
    <div class="chart-box" bind:clientWidth={containerW}>
      <svg
        width={W}
        height={H}
        viewBox="0 0 {W} {H}"
        class="forecast-svg"
        role="img"
        aria-label="Projected balance over time"
      >
        <!-- Subtle horizontal gridlines -->
        <line
          x1={PAD.left}
          y1={PAD.top}
          x2={W - PAD.right}
          y2={PAD.top}
          stroke="var(--border-subtle)"
          stroke-width="1"
        />
        <line
          x1={PAD.left}
          y1={PAD.top + plotH / 2}
          x2={W - PAD.right}
          y2={PAD.top + plotH / 2}
          stroke="var(--border-subtle)"
          stroke-width="1"
          stroke-dasharray="3 3"
        />
        <line
          x1={PAD.left}
          y1={PAD.top + plotH}
          x2={W - PAD.right}
          y2={PAD.top + plotH}
          stroke="var(--border-subtle)"
          stroke-width="1"
        />

        <!-- Left Y-axis labels -->
        <text x={PAD.left - 8} y={PAD.top + 4} text-anchor="end" fill="var(--muted)" font-size="11">
          {fmtAxis(stats.max)}
        </text>
        <text
          x={PAD.left - 8}
          y={PAD.top + plotH / 2 + 4}
          text-anchor="end"
          fill="var(--muted)"
          font-size="11"
        >
          {fmtAxis(stats.mid)}
        </text>
        <text
          x={PAD.left - 8}
          y={PAD.top + plotH + 4}
          text-anchor="end"
          fill="var(--muted)"
          font-size="11"
        >
          {fmtAxis(stats.min)}
        </text>

        <!-- Zero baseline when forecast crosses zero -->
        {#if zeroY !== null}
          <line
            x1={PAD.left}
            y1={zeroY}
            x2={W - PAD.right}
            y2={zeroY}
            stroke="var(--coral-text)"
            stroke-width="1.25"
            stroke-dasharray="4 4"
            opacity="0.75"
          />
          <text
            x={W - PAD.right}
            y={zeroY - 5}
            text-anchor="end"
            fill="var(--coral-text)"
            font-size="11"
            font-weight="600"
          >
            0
          </text>
        {/if}

        <!-- Soft fill under the curve -->
        {#if areaPath}
          <path d={areaPath} fill="var(--sky)" opacity="0.1" />
        {/if}

        <!-- Forecast line -->
        {#if linePath}
          <path
            d={linePath}
            fill="none"
            stroke="var(--sky)"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-dasharray="6 4"
          />
        {/if}

        <!-- Data points + hit targets + X-axis labels -->
        {#each stats.coords as c, i (c.pt.date)}
          {@const isNeg = c.pt.balanceCents < 0}
          {@const isActive = hoveredIdx === i}
          {@const maxLabels = Math.max(3, Math.floor(plotW / 80))}
          {@const step = Math.max(1, Math.ceil(stats.coords.length / maxLabels))}
          {@const showLabel =
            stats.coords.length <= maxLabels ||
            i === 0 ||
            i === stats.coords.length - 1 ||
            (i % step === 0 && i < stats.coords.length - 1 && stats.coords.length - 1 - i >= step / 2)}

          {#if isActive}
            <line
              x1={c.x}
              y1={PAD.top}
              x2={c.x}
              y2={PAD.top + plotH}
              stroke="var(--border)"
              stroke-width="1"
            />
          {/if}

          <circle
            cx={c.x}
            cy={c.y}
            r={isActive ? 6 : 4}
            fill={isNeg ? 'var(--coral)' : c.pt.isForecast ? 'var(--sky)' : 'var(--lime)'}
            stroke="var(--card)"
            stroke-width="2"
          />

          <rect
            x={c.x - Math.max(16, plotW / Math.max(2, stats.coords.length) / 2)}
            y={PAD.top}
            width={Math.max(32, plotW / Math.max(2, stats.coords.length))}
            height={plotH}
            fill="transparent"
            role="presentation"
            class="hit-zone"
            onpointerenter={() => (hoveredIdx = i)}
            onpointerleave={() => (hoveredIdx = null)}
          />

          {#if showLabel}
            <text
              x={c.x}
              y={H - 8}
              text-anchor={i === 0 ? 'start' : i === stats.coords.length - 1 ? 'end' : 'middle'}
              fill={isActive ? 'var(--text)' : 'var(--muted)'}
              font-size="11.5"
              font-weight={isActive ? '600' : '400'}
            >
              {c.pt.label}
            </text>
          {/if}
        {/each}
      </svg>
    </div>

    <p class="hover-readout tabular-nums" aria-live="polite">
      {#if hovered}
        <strong>{hovered.label}</strong>:
        <span class:neg-val={hovered.balanceCents < 0}>
          {preferences.blurAmounts
            ? '••••'
            : formatCents(hovered.balanceCents, {
                currencyCode: preferences.currencyCode,
                locale: preferences.locale
              })}
        </span>
        {#if hovered.isForecast}
          <span class="muted">(projected)</span>
        {/if}
      {:else}
        <span class="muted">Hover or tap any point to inspect projected balance.</span>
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
    width: 100%;
  }

  .forecast-empty {
    min-height: 152px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 6px;
    padding: 20px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .forecast-empty__title {
    font-weight: 600;
    font-size: 0.9375rem;
    color: var(--text);
  }

  .forecast-empty__sub {
    font-size: 0.875rem;
    color: var(--muted);
    max-width: 40ch;
  }

  .forecast-empty__link {
    color: var(--text);
    text-decoration: underline;
    font-weight: 600;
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

  .forecast-svg {
    width: 100%;
    height: 100%;
    display: block;
    overflow: visible;
  }

  .hit-zone {
    cursor: crosshair;
  }

  .hover-readout {
    min-height: 1.35em;
    font-size: 0.875rem;
    color: var(--text);
  }

  .neg-val {
    color: var(--coral-text);
    font-weight: 600;
  }

  .muted {
    color: var(--muted);
    margin-inline-start: 4px;
  }
</style>
