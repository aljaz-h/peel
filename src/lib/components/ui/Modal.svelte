<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    open?: boolean;
    title: string;
    description?: string;
    maxWidth?: string;
    onOpenChange?: (open: boolean) => void;
    children: Snippet;
  }

  let {
    open = $bindable(false),
    title,
    description,
    maxWidth = '540px',
    onOpenChange,
    children
  }: Props = $props();
</script>

<Dialog.Root
  bind:open
  onOpenChange={(next) => {
    onOpenChange?.(next);
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay class="peel-modal-overlay" />
    <Dialog.Content class="peel-modal-content" style="max-width: {maxWidth};">
      <div class="peel-modal-header">
        <div>
          <Dialog.Title class="peel-modal-title">{title}</Dialog.Title>
          {#if description}
            <Dialog.Description class="peel-modal-desc">{description}</Dialog.Description>
          {/if}
        </div>

        <Dialog.Close class="peel-modal-close">Close</Dialog.Close>
      </div>

      <div class="peel-modal-body">
        {@render children()}
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  :global(.peel-modal-overlay) {
    position: fixed;
    inset: 0;
    z-index: 100;
    background-color: var(--scrim);
  }

  :global(.peel-modal-content) {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 101;
    width: calc(100vw - 24px);
    max-height: calc(100dvh - 32px);
    overflow-y: auto;
    transform: translate(-50%, -50%);
    background-color: var(--card);
    color: var(--text);
    border: 1.5px solid var(--border-subtle);
    border-radius: var(--radius-card);
    padding: var(--pad-card);
  }

  .peel-modal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
  }

  :global(.peel-modal-title) {
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 600;
    line-height: 1.15;
    margin: 0;
  }

  :global(.peel-modal-desc) {
    font-size: 0.875rem;
    color: var(--muted);
    margin-top: 4px;
  }

  :global(.peel-modal-close) {
    flex-shrink: 0;
    min-height: var(--tap-min);
    padding: 0 18px;
    border: 0;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    color: var(--text);
    font-size: 0.9375rem;
    font-weight: 600;
    cursor: pointer;
  }

  :global(.peel-modal-close:hover) {
    background-color: var(--raised-hover);
  }

  .peel-modal-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
