<script lang="ts">
  import type { Snippet } from 'svelte';

  export interface TableColumn {
    key: string;
    label: string;
    align?: 'left' | 'right';
  }

  interface Props {
    caption: string;
    columns: readonly TableColumn[];
    children: Snippet;
  }

  let { caption, columns, children }: Props = $props();
</script>

<div class="table-wrap" role="region" aria-label={caption}>
  <table class="peel-table">
    <caption class="visually-hidden">{caption}</caption>
    <thead>
      <tr>
        {#each columns as col (col.key)}
          <th scope="col" class:align-right={col.align === 'right'}>
            {col.label}
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {@render children()}
    </tbody>
  </table>
</div>

<style>
  .table-wrap {
    width: 100%;
    overflow-x: auto;
    container-type: inline-size;
  }

  .peel-table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0 8px;
  }

  thead th {
    padding: 4px 16px 6px;
    text-align: start;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--muted);
    white-space: nowrap;
  }

  thead th.align-right {
    text-align: end;
  }

  .peel-table :global(tbody tr) {
    background-color: var(--raised);
    border-radius: var(--radius-row);
  }

  .peel-table :global(tbody td),
  .peel-table :global(tbody th) {
    padding: 14px 16px;
    font-size: 0.9375rem;
    font-weight: 400;
    vertical-align: middle;
  }

  .peel-table :global(tbody tr > :first-child) {
    border-start-start-radius: var(--radius-row);
    border-end-start-radius: var(--radius-row);
  }

  .peel-table :global(tbody tr > :last-child) {
    border-start-end-radius: var(--radius-row);
    border-end-end-radius: var(--radius-row);
  }

  /* Responsive stacked cards on narrow screens / phones */
  @container (width < 600px) {
    .peel-table,
    .peel-table thead,
    .peel-table tbody,
    .peel-table :global(tbody tr),
    .peel-table :global(tbody td),
    .peel-table :global(tbody th) {
      display: block;
    }

    .peel-table thead {
      display: none;
    }

    .peel-table :global(tbody tr) {
      padding: 14px 16px;
      margin-bottom: 10px;
      border-radius: var(--radius-row);
    }

    .peel-table :global(tbody td),
    .peel-table :global(tbody th) {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding: 4px 0;
      border-radius: 0 !important;
    }

    .peel-table :global(tbody td[data-label]::before) {
      content: attr(data-label);
      font-size: 0.8125rem;
      color: var(--muted);
      font-weight: 500;
    }
  }
</style>
