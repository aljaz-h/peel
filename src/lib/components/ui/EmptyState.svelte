<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    description: string;
    action?: Snippet;
  }

  let { title, description, action }: Props = $props();
</script>

<div class="empty-state">
  <h2 class="empty-state__title">{title}</h2>
  <p class="empty-state__desc">{description}</p>
  {#if action}
    <div class="empty-state__action">
      {@render action()}
    </div>
  {/if}
</div>

<style>
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 10px;
    padding: 36px 24px;
    border-radius: var(--radius-card);
    background-color: var(--card);
  }

  .empty-state__title {
    font-size: 1.25rem;
    color: var(--text);
  }

  .empty-state__desc {
    max-width: 36ch;
    font-size: 0.9375rem;
    color: var(--muted);
  }

  .empty-state__action {
    margin-top: 8px;
  }
</style>
