<script lang="ts">
  import type { Snippet } from 'svelte';

  type Tone = 'neutral' | 'lime' | 'sky' | 'coral';

  interface Props {
    tone?: Tone;
    interactive?: boolean;
    selected?: boolean;
    onclick?: () => void;
    children: Snippet;
  }

  let {
    tone = 'neutral',
    interactive = false,
    selected = false,
    onclick,
    children
  }: Props = $props();

  const effectiveTone = $derived(selected ? 'lime' : tone);
</script>

{#if interactive}
  <button
    type="button"
    class="chip chip--interactive chip--{effectiveTone}"
    aria-pressed={selected}
    {onclick}
  >
    {@render children()}
  </button>
{:else}
  <span class="chip chip--{effectiveTone}">
    {@render children()}
  </span>
{/if}

<style>
  .chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 5px 12px;
    border-radius: var(--radius-pill);
    border: 0;
    font-size: 0.8125rem;
    font-weight: 600;
    line-height: 1.2;
    white-space: nowrap;
  }

  .chip--interactive {
    min-height: var(--tap-min);
    padding: 0 16px;
    font-size: 0.875rem;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }

  .chip--neutral {
    background-color: var(--card);
    color: var(--text);
    border: 1px solid var(--border);
  }
  .chip--interactive.chip--neutral {
    background-color: var(--raised);
    border-color: transparent;
  }
  .chip--interactive.chip--neutral:hover {
    background-color: var(--raised-hover);
  }

  .chip--lime {
    background-color: var(--lime);
    color: var(--ink);
  }

  .chip--sky {
    background-color: var(--sky);
    color: var(--ink);
  }

  .chip--coral {
    background-color: var(--coral);
    color: var(--ink);
  }
</style>
