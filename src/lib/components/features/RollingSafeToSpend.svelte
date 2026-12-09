<script lang="ts">
  import NumberFlow from '@number-flow/svelte';
  import { getCurrencyOption } from '#lib/config';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    cents: number;
    currencyCode: string;
    blurred?: boolean;
  }

  let { cents, currencyCode, blurred = false }: Props = $props();

  const currency = $derived(getCurrencyOption(currencyCode));
  const isNegative = $derived(cents < 0);
  const absCents = $derived(Math.abs(cents));
  const wholeUnits = $derived(Math.trunc(absCents / 100));
  const fracStr = $derived(String(absCents % 100).padStart(2, '0'));
</script>

{#if blurred}
  <span class="hero-blurred font-display" aria-label="Amount hidden">••••</span>
{:else}
  <span class="hero-flow font-display tabular-nums">
    {#if isNegative}<span aria-hidden="true">−</span>{/if}<NumberFlow
      value={wholeUnits}
      locales={currency.locale}
      format={{
        style: 'currency',
        currency: currency.code,
        minimumFractionDigits: 0,
        maximumFractionDigits: 0
      }}
      respectMotionPreference={false}
      animated={!preferences.effectiveReducedMotion}
    /><span class="hero-cents">.{fracStr}</span>
  </span>
{/if}

<style>
  .hero-flow,
  .hero-blurred {
    font-size: clamp(2.9rem, 6.2vw, 4.9rem);
    line-height: 1.02;
    letter-spacing: -0.03em;
    display: inline-flex;
    align-items: baseline;
  }

  .hero-cents {
    font-size: 0.56em;
    letter-spacing: -0.02em;
  }

  .hero-blurred {
    letter-spacing: 0.14em;
    user-select: none;
  }
</style>
