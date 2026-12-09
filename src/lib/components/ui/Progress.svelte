<script lang="ts">
  interface Props {
    value: number;
    max?: number;
    tone?: 'lime' | 'sky' | 'coral';
    label: string;
  }

  let { value, max = 100, tone = 'lime', label }: Props = $props();

  const ratio = $derived(max <= 0 ? 0 : Math.max(0, Math.min(1, value / max)));
</script>

<div
  class="progress"
  role="progressbar"
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={max}
  aria-valuenow={Math.round(Math.max(0, Math.min(max, value)))}
>
  <div class="progress__fill progress__fill--{tone}" style:transform="scaleX({ratio})"></div>
</div>

<style>
  .progress {
    width: 100%;
    height: 10px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    overflow: hidden;
  }

  .progress__fill {
    width: 100%;
    height: 100%;
    border-radius: var(--radius-pill);
    transform-origin: left center;
    transition: transform var(--dur-slow) var(--ease-out);
    will-change: transform;
  }

  .progress__fill--lime {
    background-color: var(--lime);
  }

  .progress__fill--sky {
    background-color: var(--sky);
  }

  .progress__fill--coral {
    background-color: var(--coral);
  }
</style>
