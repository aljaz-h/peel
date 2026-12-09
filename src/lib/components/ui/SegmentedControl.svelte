<script module lang="ts">
  export interface SegmentOption<V extends string> {
    value: V;
    label: string;
  }
</script>

<script lang="ts" generics="T extends string">
  import SlidingPill from './SlidingPill.svelte';

  interface Props {
    name?: string;
    ariaLabel: string;
    options: readonly SegmentOption<T>[];
    value?: T;
    fullWidth?: boolean;
    onchange?: (value: T) => void;
  }

  let {
    name,
    ariaLabel,
    options,
    value = $bindable(),
    fullWidth = false,
    onchange
  }: Props = $props();

  let groupEl = $state<HTMLDivElement | null>(null);

  function select(val: T) {
    value = val;
    onchange?.(val);
  }
</script>

<div
  bind:this={groupEl}
  class="segmented"
  class:segmented--full={fullWidth}
  role="radiogroup"
  aria-label={ariaLabel}
>
  {#if name && value !== undefined}
    <input type="hidden" {name} {value} />
  {/if}

  <SlidingPill
    container={groupEl}
    activeSelector=".segmented__btn--active"
    activeKey={value ?? ''}
  />

  {#each options as option (option.value)}
    {@const active = value === option.value}
    <button
      type="button"
      role="radio"
      aria-checked={active}
      class="segmented__btn"
      class:segmented__btn--active={active}
      onclick={() => select(option.value)}
    >
      {option.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    position: relative;
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    padding: 4px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    gap: 2px;
  }

  .segmented--full {
    display: flex;
    width: 100%;
  }

  .segmented__btn {
    position: relative;
    z-index: 1;
    flex: 1 1 auto;
    min-width: 44px;
    min-height: 44px;
    padding: 0 18px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition:
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  .segmented__btn:active {
    transform: scale(0.97);
  }

  @media (max-width: 520px) {
    .segmented__btn {
      padding: 0 11px;
      font-size: 0.8125rem;
    }
  }

  @media (max-width: 400px) {
    .segmented__btn {
      padding: 0 8px;
      font-size: 0.78125rem;
    }
  }

  .segmented__btn:hover:not(.segmented__btn--active) {
    color: var(--text);
  }

  .segmented__btn--active {
    background-color: var(--lime);
    color: var(--ink);
  }

  .segmented:global([data-sliding-ready='true']) .segmented__btn--active {
    background-color: transparent;
  }
</style>
