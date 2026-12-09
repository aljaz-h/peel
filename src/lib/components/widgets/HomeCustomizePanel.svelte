<script lang="ts">
  import DotsSixVertical from 'phosphor-svelte/lib/DotsSixVertical';
  import Lock from 'phosphor-svelte/lib/Lock';
  import { dndzone, type DndEvent } from 'svelte-dnd-action';
  import { flip } from 'svelte/animate';
  import { Button, Modal } from '#lib/components/ui';
  import {
    WIDGET_META_MAP,
    type HomeWidgetConfig,
    type WidgetSize
  } from '#lib/domain/home-widgets';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    open: boolean;
    targetLabel: 'Desktop' | 'Phone';
    items: HomeWidgetConfig[];
    saving?: boolean;
    onSave: (next: HomeWidgetConfig[]) => void;
    onReset: () => void;
    onClose: () => void;
  }

  let {
    open = $bindable(false),
    targetLabel,
    items,
    saving = false,
    onSave,
    onReset,
    onClose
  }: Props = $props();

  let draft = $state<HomeWidgetConfig[]>([]);
  let confirmReset = $state(false);

  $effect(() => {
    if (open) {
      draft = items.map((w) => ({ ...w }));
      confirmReset = false;
    }
  });

  function handleConsider(e: CustomEvent<DndEvent<HomeWidgetConfig>>) {
    draft = [...e.detail.items];
  }

  function handleFinalize(e: CustomEvent<DndEvent<HomeWidgetConfig>>) {
    draft = [...e.detail.items];
  }

  function toggleVisible(idx: number) {
    const item = draft[idx];
    if (!item) return;
    const meta = WIDGET_META_MAP[item.id];
    if (!meta.removable) return;
    draft = draft.map((w, i) => (i === idx ? { ...w, visible: !w.visible } : w));
  }

  function setSize(idx: number, size: WidgetSize) {
    draft = draft.map((w, i) => (i === idx ? { ...w, size } : w));
  }

  const sizes: readonly { id: WidgetSize; label: string }[] = [
    { id: 'sm', label: 'S' },
    { id: 'md', label: 'M' },
    { id: 'lg', label: 'L' }
  ];
</script>

<Modal
  bind:open
  title="Customize Home ({targetLabel})"
  description="Drag or use Space + Arrow keys to reorder. Choose which widgets appear and their size."
  maxWidth="620px"
  onOpenChange={(next) => {
    if (!next) onClose();
  }}
>
  <div class="cust-body">
    <div
      class="cust-list"
      aria-label="Home widgets"
      use:dndzone={{
        items: draft,
        flipDurationMs: preferences.effectiveReducedMotion ? 0 : 180,
        dropTargetStyle: {}
      }}
      onconsider={handleConsider}
      onfinalize={handleFinalize}
    >
      {#each draft as item, idx (item.id)}
        {@const meta = WIDGET_META_MAP[item.id]}
        <div
          class="cust-row"
          class:cust-row--hidden={!item.visible}
          animate:flip={{ duration: preferences.effectiveReducedMotion ? 0 : 180 }}
        >
          <div class="cust-row__left">
            <DotsSixVertical size={18} weight="bold" class="drag-icon" aria-hidden="true" />
            <div class="cust-row__text">
              <span class="cust-row__title">{meta.label}</span>
              <span class="cust-row__desc">{meta.description}</span>
            </div>
          </div>

          <div class="cust-row__controls">
            <div class="size-pills" role="group" aria-label="Size for {meta.label}">
              {#each sizes as s (s.id)}
                <button
                  type="button"
                  class="size-pill"
                  class:size-pill--active={item.size === s.id}
                  aria-pressed={item.size === s.id}
                  onclick={() => setSize(idx, s.id)}
                >
                  {s.label}
                </button>
              {/each}
            </div>

            {#if meta.removable}
              <button
                type="button"
                class="vis-btn"
                class:vis-btn--on={item.visible}
                aria-pressed={item.visible}
                onclick={() => toggleVisible(idx)}
              >
                {item.visible ? 'Shown' : 'Hidden'}
              </button>
            {:else}
              <span class="locked-pill" title="Safe to spend is always visible">
                <Lock size={13} weight="bold" aria-hidden="true" />
                <span>Always on</span>
              </span>
            {/if}
          </div>
        </div>
      {/each}
    </div>

    <div class="cust-footer">
      {#if confirmReset}
        <div class="reset-confirm">
          <span>Reset {targetLabel.toLowerCase()} layout to default?</span>
          <Button
            variant="danger"
            size="sm"
            disabled={saving}
            onclick={() => {
              confirmReset = false;
              onReset();
            }}
          >
            Yes, reset
          </Button>
          <Button variant="outline" size="sm" onclick={() => (confirmReset = false)}>Cancel</Button>
        </div>
      {:else}
        <Button variant="outline" size="sm" disabled={saving} onclick={() => (confirmReset = true)}>
          Reset to default
        </Button>
      {/if}

      <div class="cust-footer__right">
        <Button variant="secondary" size="sm" onclick={onClose}>Cancel</Button>
        <Button variant="primary" size="sm" disabled={saving} onclick={() => onSave(draft)}>
          {saving ? 'Saving…' : 'Save layout'}
        </Button>
      </div>
    </div>
  </div>
</Modal>

<style>
  .cust-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .cust-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 55dvh;
    overflow-y: auto;
    padding-right: 4px;
  }

  .cust-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    border: 1px solid var(--border-subtle);
    cursor: grab;
  }

  .cust-row--hidden {
    opacity: 0.62;
  }

  .cust-row__left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .cust-row__left :global(.drag-icon) {
    color: var(--muted);
    flex-shrink: 0;
  }

  .cust-row__text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .cust-row__title {
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .cust-row__desc {
    font-size: 0.75rem;
    color: var(--muted);
  }

  .cust-row__controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .size-pills {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
  }

  .size-pill {
    min-width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }

  .size-pill--active {
    background-color: var(--lime);
    color: var(--ink);
  }

  .vis-btn {
    min-height: 32px;
    padding: 0 12px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border);
    background-color: var(--card);
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }

  .vis-btn--on {
    background-color: var(--lime);
    color: var(--ink);
    border-color: transparent;
  }

  .locked-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 600;
  }

  .cust-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-top: 8px;
    border-top: 1px solid var(--border-subtle);
  }

  .cust-footer__right {
    display: flex;
    gap: 8px;
  }

  .reset-confirm {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 0.875rem;
  }

  @media (max-width: 560px) {
    .cust-row {
      flex-direction: column;
      align-items: stretch;
    }
    .cust-row__controls {
      justify-content: space-between;
    }
  }
</style>
