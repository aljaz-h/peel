<script module lang="ts">
  export interface SegmentOption<V extends string> {
    value: V;
    label: string;
  }
</script>

<script lang="ts" generics="T extends string">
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

  function select(val: T) {
    value = val;
    onchange?.(val);
  }
</script>

<div
  class="segmented"
  class:segmented--full={fullWidth}
  role="radiogroup"
  aria-label={ariaLabel}
>
  {#if name && value !== undefined}
    <input type="hidden" {name} {value} />
  {/if}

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
    flex: 1 1 auto;
    min-width: 0;
    min-height: 40px;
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
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  @media (max-width: 520px) {
    .segmented__btn {
      padding: 0 11px;
      font-size: 0.8125rem;
    }
  }

  .segmented__btn:hover:not(.segmented__btn--active) {
    color: var(--text);
  }

  .segmented__btn--active {
    background-color: var(--lime);
    color: var(--ink);
  }
</style>
