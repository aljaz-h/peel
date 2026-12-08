<script lang="ts">
  import NumberFlow from '@number-flow/svelte';
  import { getCurrencyOption } from '#lib/config';

  interface Props {
    cents: number;
    currencyCode: string;
    blurred?: boolean;
  }

  let { cents, currencyCode, blurred = false }: Props = $props();

  const currency = $derived(getCurrencyOption(currencyCode));
  // Display value only; all math remains strictly integer cents
  const displayValue = $derived(cents / 100);
</script>

{#if blurred}
  <span class="hero-blurred font-display" aria-label="Amount hidden">••••</span>
{:else}
  <span class="hero-flow font-display tabular-nums">
    <NumberFlow
      value={displayValue}
      locales={currency.locale}
      format={{
        style: 'currency',
        currency: currency.code,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }}
      respectMotionPreference={true}
    />
  </span>
{/if}

<style>
  .hero-flow,
  .hero-blurred {
    font-size: clamp(2.85rem, 6vw, 4.75rem);
    line-height: 1.02;
    letter-spacing: -0.03em;
    display: inline-block;
  }

  .hero-blurred {
    letter-spacing: 0.14em;
    user-select: none;
  }
</style>
