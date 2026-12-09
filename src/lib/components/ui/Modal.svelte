<script lang="ts">
  import { Dialog } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    open?: boolean;
    title: string;
    description?: string;
    maxWidth?: string;
    variant?: 'dialog' | 'sheet';
    dragY?: number;
    dragging?: boolean;
    onOpenChange?: (open: boolean) => void;
    children: Snippet;
  }

  let {
    open = $bindable(false),
    title,
    description,
    maxWidth = '540px',
    variant = 'dialog',
    dragY = 0,
    dragging = false,
    onOpenChange,
    children
  }: Props = $props();

  let internalDragY = $state(0);
  let internalDragging = $state(false);
  let dragStartY = 0;

  const effectiveDragY = $derived(dragging ? dragY : internalDragY);
  const effectiveDragging = $derived(dragging || internalDragging);

  function onHandlePointerDown(e: PointerEvent) {
    if (variant !== 'sheet') return;
    internalDragging = true;
    dragStartY = e.clientY;
    internalDragY = 0;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onHandlePointerMove(e: PointerEvent) {
    if (!internalDragging) return;
    internalDragY = Math.max(0, e.clientY - dragStartY);
  }

  function onHandlePointerUp() {
    if (!internalDragging) return;
    const shouldClose = internalDragY > 90;
    internalDragging = false;
    internalDragY = 0;
    if (shouldClose) {
      open = false;
      onOpenChange?.(false);
    }
  }
</script>

<Dialog.Root
  bind:open
  onOpenChange={(next) => {
    if (!next) {
      internalDragging = false;
      internalDragY = 0;
    }
    onOpenChange?.(next);
  }}
>
  <Dialog.Portal>
    <Dialog.Overlay class="peel-modal-overlay" />
    <Dialog.Content
      class="peel-modal-content {variant === 'sheet' ? 'peel-modal-content--sheet' : ''} {effectiveDragging
        ? 'peel-modal-content--dragging'
        : ''}"
      style="max-width: {maxWidth}; --sheet-drag-y: {effectiveDragY}px;"
    >
      {#if variant === 'sheet'}
        <div
          class="peel-sheet-handle"
          role="presentation"
          onpointerdown={onHandlePointerDown}
          onpointermove={onHandlePointerMove}
          onpointerup={onHandlePointerUp}
          onpointercancel={onHandlePointerUp}
        >
          <span class="peel-sheet-handle__bar" aria-hidden="true"></span>
        </div>
      {/if}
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
  @keyframes peel-overlay-in {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  @keyframes peel-dialog-in {
    from {
      opacity: 0;
      transform: translate(-50%, -48%) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
  }

  @keyframes peel-sheet-in {
    from {
      opacity: 0.4;
      transform: translate3d(0, 100%, 0);
    }
    to {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }

  :global(.peel-modal-overlay) {
    position: fixed;
    inset: 0;
    z-index: 100;
    background-color: var(--scrim);
    animation: peel-overlay-in var(--dur-fast) var(--ease-out) both;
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
    animation: peel-dialog-in var(--dur-base) var(--ease-out) both;
  }

  .peel-sheet-handle {
    display: none;
  }

  @media (max-width: 767px) {
    .peel-sheet-handle {
      display: flex;
      justify-content: center;
      padding: 2px 0 12px;
      margin-top: -10px;
      cursor: grab;
      touch-action: none;
    }

    .peel-sheet-handle__bar {
      width: 40px;
      height: 5px;
      border-radius: var(--radius-pill);
      background-color: var(--border-strong);
    }

    :global(.peel-modal-content--sheet) {
      top: auto;
      left: 0;
      right: 0;
      bottom: 0;
      width: 100%;
      max-width: 100% !important;
      max-height: 85dvh;
      border-radius: 28px 28px 0 0;
      border-bottom: 0;
      padding-bottom: calc(var(--pad-card) + env(safe-area-inset-bottom, 0px));
      transform: translate3d(0, var(--sheet-drag-y, 0px), 0);
      transition: transform var(--dur-sheet) var(--ease-spring);
      animation: peel-sheet-in var(--dur-sheet) var(--ease-spring) both;
    }

    :global(.peel-modal-content--sheet.peel-modal-content--dragging) {
      transition: none;
      animation: none;
    }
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
    transition:
      background-color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  :global(.peel-modal-close:hover) {
    background-color: var(--raised-hover);
  }

  :global(.peel-modal-close:active) {
    transform: scale(0.97);
  }

  .peel-modal-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
