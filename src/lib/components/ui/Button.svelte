<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

  type Variant =
    | 'primary'
    | 'secondary'
    | 'outline'
    | 'text'
    | 'danger'
    | 'ink'
    | 'ink-outline'
    | 'icon';

  interface Props {
    variant?: Variant;
    size?: 'md' | 'sm';
    fullWidth?: boolean;
    href?: string;
    type?: 'button' | 'submit' | 'reset';
    disabled?: boolean;
    ariaLabel?: string;
    ariaPressed?: boolean;
    ariaExpanded?: boolean;
    ariaControls?: string;
    class?: string;
    onclick?: HTMLButtonAttributes['onclick'];
    children: Snippet;
  }

  let {
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    href,
    type = 'button',
    disabled = false,
    ariaLabel,
    ariaPressed,
    ariaExpanded,
    ariaControls,
    class: className = '',
    onclick,
    children
  }: Props = $props();

  const classes = $derived(
    [
      'peel-btn',
      `peel-btn--${variant}`,
      `peel-btn--${size}`,
      fullWidth ? 'peel-btn--full' : '',
      className
    ]
      .filter(Boolean)
      .join(' ')
  );
</script>

{#if href}
  <a
    {href}
    class={classes}
    aria-label={ariaLabel}
    aria-disabled={disabled ? 'true' : undefined}
    tabindex={disabled ? -1 : undefined}
  >
    {@render children()}
  </a>
{:else}
  <button
    {type}
    class={classes}
    {disabled}
    aria-label={ariaLabel}
    aria-pressed={ariaPressed}
    aria-expanded={ariaExpanded}
    aria-controls={ariaControls}
    {onclick}
  >
    {@render children()}
  </button>
{/if}

<style>
  .peel-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: var(--tap-min);
    min-width: var(--tap-min);
    padding: 0 20px;
    border-radius: var(--radius-pill);
    border: 1.5px solid transparent;
    font-family: var(--font-body);
    font-size: 0.9375rem;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    white-space: nowrap;
    text-decoration: none;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  @media (hover: hover) {
    .peel-btn:hover:not(:disabled) {
      transform: translateY(-1px);
    }
  }

  .peel-btn:active:not(:disabled) {
    transform: scale(0.97);
  }

  .peel-btn:disabled,
  .peel-btn[aria-disabled='true'] {
    opacity: 0.45;
    cursor: not-allowed;
    pointer-events: none;
  }

  .peel-btn--sm {
    padding: 0 16px;
    font-size: 0.875rem;
  }

  .peel-btn--full {
    width: 100%;
  }

  /* Variants */
  .peel-btn--primary {
    background-color: var(--lime);
    color: var(--ink);
  }
  .peel-btn--primary:hover:not(:disabled) {
    background-color: var(--lime-hover);
  }

  .peel-btn--secondary {
    background-color: var(--raised);
    color: var(--text);
  }
  .peel-btn--secondary:hover:not(:disabled) {
    background-color: var(--raised-hover);
  }

  .peel-btn--outline {
    background-color: transparent;
    border-color: var(--border);
    color: var(--text);
  }
  .peel-btn--outline:hover:not(:disabled) {
    background-color: var(--raised);
    border-color: var(--border-strong);
  }

  .peel-btn--text {
    background-color: transparent;
    color: var(--sky-text);
    padding: 0 12px;
  }
  .peel-btn--text:hover:not(:disabled) {
    background-color: var(--raised);
  }

  .peel-btn--danger {
    background-color: var(--coral);
    color: var(--ink);
  }
  .peel-btn--danger:hover:not(:disabled) {
    filter: brightness(1.06);
  }

  /* High-contrast buttons placed on lime hero panels */
  .peel-btn--ink {
    background-color: var(--ink);
    color: var(--lime);
  }
  .peel-btn--ink:hover:not(:disabled) {
    opacity: 0.9;
  }

  .peel-btn--ink-outline {
    background-color: transparent;
    border-color: var(--ink);
    color: var(--ink);
  }
  .peel-btn--ink-outline:hover:not(:disabled) {
    background-color: rgba(20, 23, 12, 0.08);
  }

  .peel-btn--icon {
    padding: 0;
    width: var(--tap-min);
    height: var(--tap-min);
    background-color: var(--raised);
    color: var(--text);
  }
  .peel-btn--icon:hover:not(:disabled) {
    background-color: var(--raised-hover);
  }
</style>
