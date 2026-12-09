<script lang="ts">
  import { APP_NAME } from '#lib/config';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    variant?: 'wordmark' | 'mark';
    surface?: 'auto' | 'dark' | 'light' | 'lime';
    height?: number;
  }

  let { variant = 'wordmark', surface = 'auto', height = 28 }: Props = $props();

  const useDynamicMark = $derived(
    surface === 'auto' &&
      (preferences.themePreset === 'mono' || preferences.accentColor !== 'lime')
  );
</script>

{#if useDynamicMark}
  {#if variant === 'mark'}
    <span
      class="brand-mark"
      style:--brand-h="{height}px"
      role="img"
      aria-label={APP_NAME}
    ></span>
  {:else}
    <span class="brand-lockup" style:--brand-h="{height}px">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-word font-display">{APP_NAME}</span>
    </span>
  {/if}
{:else if variant === 'mark'}
  {#if surface === 'dark'}
    <img src="/mark-lime.svg" alt={APP_NAME} height={height} class="brand-img" />
  {:else if surface === 'light' || surface === 'lime'}
    <img src="/mark-ink.svg" alt={APP_NAME} height={height} class="brand-img" />
  {:else}
    <span class="logo-dark-only">
      <img src="/mark-lime.svg" alt={APP_NAME} height={height} class="brand-img" />
    </span>
    <span class="logo-light-only">
      <img src="/mark-ink.svg" alt={APP_NAME} height={height} class="brand-img" />
    </span>
  {/if}
{:else if surface === 'dark'}
  <img src="/logo-on-dark.svg" alt={APP_NAME} height={height} class="brand-img" />
{:else if surface === 'light' || surface === 'lime'}
  <img src="/logo-on-light.svg" alt={APP_NAME} height={height} class="brand-img" />
{:else}
  <span class="logo-dark-only">
    <img src="/logo-on-dark.svg" alt={APP_NAME} height={height} class="brand-img" />
  </span>
  <span class="logo-light-only">
    <img src="/logo-on-light.svg" alt={APP_NAME} height={height} class="brand-img" />
  </span>
{/if}

<style>
  .brand-img {
    display: block;
    width: auto;
    user-select: none;
  }

  .brand-lockup {
    display: inline-flex;
    align-items: center;
    gap: calc(var(--brand-h, 28px) * 0.28);
    line-height: 1;
    user-select: none;
    color: var(--text);
  }

  .brand-mark {
    display: inline-block;
    height: var(--brand-h, 28px);
    width: calc(var(--brand-h, 28px) * 0.68);
    background-color: var(--brand-mark, var(--lime));
    -webkit-mask-image: url('/mark-ink.svg');
    mask-image: url('/mark-ink.svg');
    -webkit-mask-size: contain;
    mask-size: contain;
    -webkit-mask-repeat: no-repeat;
    mask-repeat: no-repeat;
    -webkit-mask-position: center;
    mask-position: center;
    flex-shrink: 0;
  }

  .brand-word {
    font-size: calc(var(--brand-h, 28px) * 0.88);
    font-weight: 700;
    letter-spacing: -0.03em;
  }
</style>
