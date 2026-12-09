<script lang="ts">
  import { tick } from 'svelte';

  interface Props {
    container: HTMLElement | null;
    activeSelector: string;
    activeKey?: string | number | boolean | null;
    radius?: string;
    color?: string;
  }

  let {
    container,
    activeSelector,
    activeKey = null,
    radius = 'var(--radius-pill)',
    color = 'var(--lime)'
  }: Props = $props();

  let left = $state(0);
  let top = $state(0);
  let width = $state(0);
  let height = $state(0);
  let visible = $state(false);
  let animate = $state(false);

  function measure(enableTransitionAfter: boolean) {
    if (!container) {
      visible = false;
      return;
    }
    const active = container.querySelector<HTMLElement>(activeSelector);
    if (!active || active.offsetWidth === 0 || active.offsetHeight === 0) {
      visible = false;
      return;
    }

    left = active.offsetLeft;
    top = active.offsetTop;
    width = active.offsetWidth;
    height = active.offsetHeight;
    visible = true;
    container.dataset.slidingReady = 'true';

    if (enableTransitionAfter && !animate) {
      requestAnimationFrame(() => {
        animate = true;
      });
    }
  }

  $effect(() => {
    // Track reactive dependencies
    const _key = activeKey;
    const el = container;
    void _key;
    if (!el) return;

    let rafId = 0;
    void tick().then(() => {
      rafId = requestAnimationFrame(() => measure(true));
    });

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            measure(false);
          })
        : null;
    ro?.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  });
</script>

<span
  class="sliding-pill"
  class:sliding-pill--visible={visible}
  class:sliding-pill--animate={animate}
  data-testid="sliding-pill"
  aria-hidden="true"
  style:width="{width}px"
  style:height="{height}px"
  style:transform="translate3d({left}px, {top}px, 0)"
  style:border-radius={radius}
  style:background-color={color}
></span>

<style>
  .sliding-pill {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 0;
    pointer-events: none;
    opacity: 0;
    will-change: transform, width;
    contain: layout style;
  }

  .sliding-pill--visible {
    opacity: 1;
  }

  .sliding-pill--animate {
    transition:
      transform var(--dur-base) var(--ease-spring),
      width var(--dur-base) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
</style>
