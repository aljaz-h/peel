<script lang="ts">
  import { formatCents } from '#lib/domain/money';

  interface Props {
    cents: number;
    currencyCode?: string;
    locale?: string;
    showSign?: boolean;
    hideWholeDecimals?: boolean;
    blurred?: boolean;
    class?: string;
  }

  let {
    cents,
    currencyCode = 'EUR',
    locale,
    showSign = false,
    hideWholeDecimals = false,
    blurred = false,
    class: className = ''
  }: Props = $props();

  const formatted = $derived(
    formatCents(cents, { currencyCode, locale, showSign, hideWholeDecimals })
  );
</script>

{#if blurred}
  <span class="money money--blurred {className}" aria-label="Amount hidden">••••</span>
{:else}
  <span class="money tabular-nums {className}">{formatted}</span>
{/if}

<style>
  .money {
    display: inline-block;
  }

  .money--blurred {
    letter-spacing: 0.14em;
    user-select: none;
  }
</style>
