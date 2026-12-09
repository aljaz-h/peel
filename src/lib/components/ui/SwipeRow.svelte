<script lang="ts">
  import Trash from 'phosphor-svelte/lib/Trash';
  import type { Snippet } from 'svelte';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    ariaLabel: string;
    disabled?: boolean;
    ontap: () => void;
    ondelete?: () => void;
    children: Snippet;
  }

  let { ariaLabel, disabled = false, ontap, ondelete, children }: Props = $props();

  let offsetX = $state(0);
  let swiping = $state(false);
  let pointerId = -1;
  let startX = 0;
  let startY = 0;
  let decided: 'none' | 'horizontal' | 'vertical' = 'none';
  let didSwipe = false;

  const DELETE_THRESHOLD = 92;
  const MAX_SWIPE = 128;

  function onPointerDown(e: PointerEvent) {
    if (disabled || !ondelete || e.button !== 0) return;
    // Ignore drags starting near screen edges reserved for iOS/Android back gesture
    if (e.clientX < 20 || e.clientX > window.innerWidth - 20) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    decided = 'none';
    didSwipe = false;
  }

  function onPointerMove(e: PointerEvent) {
    if (pointerId !== e.pointerId || !ondelete) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (decided === 'none') {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        decided = 'vertical';
        return;
      }
      if (dx < -16 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        decided = 'horizontal';
        swiping = true;
        didSwipe = true;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unavailable
        }
      } else {
        return;
      }
    }

    if (decided === 'horizontal') {
      offsetX = Math.max(-MAX_SWIPE, Math.min(0, dx));
    }
  }

  function finishSwipe() {
    if (pointerId === -1) return;
    const triggered = decided === 'horizontal' && offsetX <= -DELETE_THRESHOLD;
    pointerId = -1;
    decided = 'none';
    swiping = false;
    offsetX = 0;
    if (triggered && ondelete) {
      ondelete();
    }
  }

  function handleClick() {
    if (didSwipe) {
      didSwipe = false;
      return;
    }
    ontap();
  }
</script>

<div class="swipe-wrap">
  {#if ondelete && offsetX < -4}
    <div class="swipe-bg" class:swipe-bg--ready={offsetX <= -DELETE_THRESHOLD} aria-hidden="true">
      <Trash size={18} weight="bold" />
      <span>Delete</span>
    </div>
  {/if}

  <button
    type="button"
    class="swipe-fg"
    class:swipe-fg--swiping={swiping}
    class:swipe-fg--reduced={preferences.effectiveReducedMotion}
    style:transform="translate3d({offsetX}px, 0, 0)"
    aria-label={ariaLabel}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={finishSwipe}
    onpointercancel={finishSwipe}
    onclick={handleClick}
  >
    {@render children()}
  </button>
</div>

<style>
  .swipe-wrap {
    position: relative;
    overflow: hidden;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .swipe-bg {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    padding-inline-end: 18px;
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.875rem;
    font-weight: 700;
    opacity: 0.85;
    transition: opacity var(--dur-fast) var(--ease-out);
  }

  .swipe-bg--ready {
    opacity: 1;
  }

  .swipe-fg {
    position: relative;
    z-index: 1;
    width: 100%;
    min-height: 64px;
    padding: 10px 14px;
    border: 0;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    color: var(--text);
    text-align: start;
    display: flex;
    align-items: center;
    gap: 12px;
    cursor: pointer;
    touch-action: pan-y;
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .swipe-fg--swiping,
  .swipe-fg--reduced {
    transition: none;
  }

  .swipe-fg:active {
    background-color: var(--raised-hover);
  }
</style>
