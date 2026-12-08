<script lang="ts">
  import { APP_NAME } from '#lib/config';

  interface Props {
    variant?: 'wordmark' | 'mark';
    surface?: 'auto' | 'dark' | 'light' | 'lime';
    height?: number;
  }

  let { variant = 'wordmark', surface = 'auto', height = 28 }: Props = $props();
</script>

{#if variant === 'mark'}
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
</style>
