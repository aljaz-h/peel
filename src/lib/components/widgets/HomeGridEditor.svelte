<script lang="ts">
  import ArrowClockwise from 'phosphor-svelte/lib/ArrowClockwise';
  import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
  import DotsSixVertical from 'phosphor-svelte/lib/DotsSixVertical';
  import EyeSlash from 'phosphor-svelte/lib/EyeSlash';
  import ListBullets from 'phosphor-svelte/lib/ListBullets';
  import Plus from 'phosphor-svelte/lib/Plus';
  import type { Snippet } from 'svelte';
  import { Button, SegmentedControl } from '#lib/components/ui';
  import {
    HOME_GRID_COLS,
    HOME_GRID_GAP,
    HOME_GRID_ROW_HEIGHT,
    HOME_GRID_SCHEMA_VERSION,
    WIDGET_GRID_BOUNDS,
    findNextOpenSpot,
    getPresetDesktopGrid,
    moveGridItem,
    resizeGridItem,
    resolveGridLayout,
    type HomeGridItem,
    type HomeGridLayoutV2,
    type HomeGridMode,
    type HomeGridPresetId
  } from '#lib/domain/home-grid';
  import { WIDGET_META_MAP, type WidgetId } from '#lib/domain/home-widgets';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    layout: HomeGridLayoutV2;
    editing: boolean;
    saving?: boolean;
    enabledFeatures: { weeklyCheckin: boolean; noSpendStreaks: boolean };
    hiddenWhenEmpty?: ReadonlySet<WidgetId>;
    collapsedEmptyLinks?: readonly { label: string; href: string }[];
    renderWidget: Snippet<[HomeGridItem]>;
    onSave: (next: HomeGridLayoutV2) => void;
    onCancel: () => void;
    onReset: () => void;
    onOpenWidgetList: () => void;
  }

  let {
    layout,
    editing,
    saving = false,
    enabledFeatures,
    hiddenWhenEmpty = new Set<WidgetId>(),
    collapsedEmptyLinks = [],
    renderWidget,
    onSave,
    onCancel,
    onReset,
    onOpenWidgetList
  }: Props = $props();

  let draft = $state<HomeGridItem[]>([]);
  let draftMode = $state<HomeGridMode>('custom');
  let undoStack = $state<HomeGridItem[][]>([]);
  let redoStack = $state<HomeGridItem[][]>([]);
  let confirmReset = $state(false);
  let announcement = $state('');

  const modeOptions = [
    { value: 'auto', label: 'Automatic' },
    { value: 'custom', label: 'Custom grid' }
  ] as const;

  const activeMode = $derived<HomeGridMode>(editing ? draftMode : (layout.mode ?? 'custom'));

  // Active pointer interaction
  let gridEl = $state<HTMLDivElement | null>(null);
  let activeId = $state<WidgetId | null>(null);
  let interactionMode = $state<'none' | 'drag' | 'resize-e' | 'resize-s' | 'resize-se'>('none');
  let dragStartClientX = 0;
  let dragStartClientY = 0;
  let dragOrig = $state<HomeGridItem | null>(null);
  let dragBeforeSnapshot: HomeGridItem[] | null = null;
  let dragPixelOffsetX = $state(0);
  let dragPixelOffsetY = $state(0);

  // Keyboard grab state
  let grabbedId = $state<WidgetId | null>(null);

  // Sync draft when entering edit mode or when saved layout updates outside edit mode
  $effect(() => {
    if (!editing) {
      draft = layout.items.map((it) => ({ ...it }));
      draftMode = layout.mode ?? 'custom';
      undoStack = [];
      redoStack = [];
      confirmReset = false;
      grabbedId = null;
      activeId = null;
      interactionMode = 'none';
    } else if (draft.length === 0) {
      draft = layout.items.map((it) => ({ ...it }));
      draftMode = layout.mode ?? 'custom';
    }
  });

  function isFeatureEnabled(id: WidgetId): boolean {
    const meta = WIDGET_META_MAP[id];
    return !meta.optionalFeature || enabledFeatures[meta.optionalFeature];
  }

  const CONDITIONAL_ALERT_IDS = new Set<WidgetId>([
    'low-point-warning',
    'category-limits',
    'weekly-checkin'
  ]);

  const displayedItems = $derived.by(() => {
    const src = editing ? draft : layout.items;
    return src.filter((it) => {
      if (!it.visible) return false;
      if (!isFeatureEnabled(it.id)) return false;
      if (!editing && hiddenWhenEmpty.has(it.id)) {
        // In Custom grid mode, keep user-placed widgets visible (with calm empty state)
        // so the saved grid matches edit mode with no Swiss-cheese holes.
        if (activeMode === 'custom' && !CONDITIONAL_ALERT_IDS.has(it.id)) {
          return true;
        }
        return false;
      }
      return true;
    });
  });

  // Auto-packed 12-column rows (every row fills all 12 columns cleanly with natural card height)
  const autoPackedItems = $derived.by(() => {
    const ordered = [...displayedItems].sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: Array<Array<{ item: HomeGridItem; span: number }>> = [];
    let currentRow: Array<{ item: HomeGridItem; span: number }> = [];
    let currentSum = 0;

    for (const item of ordered) {
      const span = Math.max(4, Math.min(12, item.w));
      if (currentRow.length > 0 && currentSum + span > 12) {
        rows.push(currentRow);
        currentRow = [];
        currentSum = 0;
      }
      currentRow.push({ item, span });
      currentSum += span;
    }
    if (currentRow.length > 0) rows.push(currentRow);

    const out: Array<{ item: HomeGridItem; span: number }> = [];
    for (const row of rows) {
      const sum = row.reduce((acc, r) => acc + r.span, 0);
      if (sum < 12) {
        let extra = 12 - sum;
        let idx = 0;
        while (extra > 0) {
          row[idx % row.length]!.span += 1;
          extra -= 1;
          idx += 1;
        }
      }
      out.push(...row);
    }
    return out;
  });

  const hiddenWidgets = $derived(
    draft.filter((it) => !it.visible && isFeatureEnabled(it.id))
  );

  const totalRows = $derived.by(() => {
    const maxY = displayedItems.reduce((m, it) => Math.max(m, it.y + it.h), 0);
    return editing ? Math.max(8, maxY + 2) : Math.max(1, maxY);
  });

  const activeItem = $derived(activeId ? (draft.find((it) => it.id === activeId) ?? null) : null);

  function pushHistory(prev: HomeGridItem[]) {
    undoStack = [...undoStack.slice(-29), prev.map((it) => ({ ...it }))];
    redoStack = [];
  }

  function applyMutation(next: HomeGridItem[], message?: string, recordHistory = true) {
    if (recordHistory) pushHistory(draft);
    draft = next;
    if (message) announcement = message;
  }

  function handleUndo() {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1]!;
    redoStack = [...redoStack, draft.map((it) => ({ ...it }))];
    undoStack = undoStack.slice(0, -1);
    draft = prev;
    announcement = 'Undid last layout change.';
  }

  function handleRedo() {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1]!;
    undoStack = [...undoStack, draft.map((it) => ({ ...it }))];
    redoStack = redoStack.slice(0, -1);
    draft = next;
    announcement = 'Redid layout change.';
  }

  function applyPreset(preset: HomeGridPresetId) {
    const next = getPresetDesktopGrid(preset).items;
    applyMutation(next, `Applied ${preset} layout preset.`);
  }

  function hideWidget(id: WidgetId) {
    const meta = WIDGET_META_MAP[id];
    if (!meta.removable) return;
    const next = resolveGridLayout(
      draft.map((it) => (it.id === id ? { ...it, visible: false } : { ...it }))
    );
    applyMutation(next, `Hid ${meta.label}.`);
  }

  function addWidget(id: WidgetId) {
    const meta = WIDGET_META_MAP[id];
    const target = draft.find((it) => it.id === id);
    if (!target) return;
    const vis = draft.filter((it) => it.visible && isFeatureEnabled(it.id));
    const spot = findNextOpenSpot(vis, target.w, target.h);
    const next = resolveGridLayout(
      draft.map((it) =>
        it.id === id ? { ...it, x: spot.x, y: spot.y, visible: true } : { ...it }
      ),
      id
    );
    applyMutation(next, `Added ${meta.label} at column ${spot.x + 1}, row ${spot.y + 1}.`);
  }

  function getCellMetrics(): { colStep: number; rowStep: number } {
    const width = gridEl?.clientWidth ?? 1080;
    const colWidth = (width - HOME_GRID_GAP * (HOME_GRID_COLS - 1)) / HOME_GRID_COLS;
    return {
      colStep: Math.max(24, colWidth + HOME_GRID_GAP),
      rowStep: HOME_GRID_ROW_HEIGHT + HOME_GRID_GAP
    };
  }

  function startPointerInteraction(
    e: PointerEvent,
    item: HomeGridItem,
    mode: 'drag' | 'resize-e' | 'resize-s' | 'resize-se'
  ) {
    if (!editing || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    activeId = item.id;
    interactionMode = mode;
    dragStartClientX = e.clientX;
    dragStartClientY = e.clientY;
    dragOrig = { ...item };
    dragBeforeSnapshot = draft.map((it) => ({ ...it }));
    dragPixelOffsetX = 0;
    dragPixelOffsetY = 0;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }

  function onPointerMove(e: PointerEvent) {
    if (!activeId || !dragOrig || interactionMode === 'none') return;
    const dx = e.clientX - dragStartClientX;
    const dy = e.clientY - dragStartClientY;
    const { colStep, rowStep } = getCellMetrics();
    const dCols = Math.round(dx / colStep);
    const dRows = Math.round(dy / rowStep);

    if (interactionMode === 'drag') {
      dragPixelOffsetX = dx - dCols * colStep;
      dragPixelOffsetY = dy - dRows * rowStep;
      const targetX = Math.max(0, Math.min(HOME_GRID_COLS - dragOrig.w, dragOrig.x + dCols));
      const targetY = Math.max(0, dragOrig.y + dRows);
      const cur = draft.find((it) => it.id === activeId);
      if (cur && (cur.x !== targetX || cur.y !== targetY)) {
        draft = moveGridItem(draft, activeId, targetX, targetY);
      }
    } else {
      const b = WIDGET_GRID_BOUNDS[activeId];
      const nextW =
        interactionMode === 'resize-e' || interactionMode === 'resize-se'
          ? Math.max(b.minW, Math.min(b.maxW, Math.min(HOME_GRID_COLS - dragOrig.x, dragOrig.w + dCols)))
          : dragOrig.w;
      const nextH =
        interactionMode === 'resize-s' || interactionMode === 'resize-se'
          ? Math.max(b.minH, Math.min(b.maxH, dragOrig.h + dRows))
          : dragOrig.h;
      const cur = draft.find((it) => it.id === activeId);
      if (cur && (cur.w !== nextW || cur.h !== nextH)) {
        draft = resizeGridItem(draft, activeId, nextW, nextH);
      }
    }
  }

  function endPointerInteraction() {
    if (!activeId || !dragOrig) return;
    const finished = draft.find((it) => it.id === activeId);
    const changed =
      finished &&
      (finished.x !== dragOrig.x ||
        finished.y !== dragOrig.y ||
        finished.w !== dragOrig.w ||
        finished.h !== dragOrig.h);

    if (changed && dragBeforeSnapshot) {
      pushHistory(dragBeforeSnapshot);
      const label = WIDGET_META_MAP[activeId].label;
      announcement = `${label} placed at column ${finished.x + 1}, row ${finished.y + 1}, size ${finished.w} by ${finished.h}.`;
    }

    activeId = null;
    interactionMode = 'none';
    dragOrig = null;
    dragBeforeSnapshot = null;
    dragPixelOffsetX = 0;
    dragPixelOffsetY = 0;
  }

  function handleWidgetKeydown(e: KeyboardEvent, item: HomeGridItem) {
    if (!editing) return;
    const meta = WIDGET_META_MAP[item.id];

    if (e.key === ' ') {
      e.preventDefault();
      if (grabbedId === item.id) {
        grabbedId = null;
        announcement = `Dropped ${meta.label} at column ${item.x + 1}, row ${item.y + 1}, size ${item.w} by ${item.h}.`;
      } else {
        grabbedId = item.id;
        announcement = `Grabbed ${meta.label}. Use Arrow keys to move, Shift plus Arrow keys to resize, Space to drop, Escape to cancel.`;
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      if (grabbedId) {
        grabbedId = null;
        announcement = `Cancelled moving ${meta.label}.`;
      } else {
        onCancel();
      }
      return;
    }

    if (grabbedId !== item.id) return;

    const arrowDelta: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1]
    };
    const delta = arrowDelta[e.key];
    if (!delta) return;

    e.preventDefault();
    const [dx, dy] = delta;

    if (e.shiftKey) {
      const next = resizeGridItem(draft, item.id, item.w + dx, item.h + dy);
      const updated = next.find((it) => it.id === item.id)!;
      applyMutation(
        next,
        `Resized ${meta.label} to ${updated.w} by ${updated.h} at column ${updated.x + 1}, row ${updated.y + 1}.`
      );
    } else {
      const next = moveGridItem(draft, item.id, item.x + dx, item.y + dy);
      const updated = next.find((it) => it.id === item.id)!;
      applyMutation(
        next,
        `Moved ${meta.label} to column ${updated.x + 1}, row ${updated.y + 1}.`
      );
    }
  }

  function handleSaveClick() {
    onSave({
      version: HOME_GRID_SCHEMA_VERSION,
      cols: HOME_GRID_COLS,
      mode: draftMode,
      items: resolveGridLayout(draft)
    });
  }
</script>

<div class="grid-editor-root" class:grid-editor-root--editing={editing}>
  <!-- Live screen-reader announcer for keyboard & pointer edits -->
  <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
    {announcement}
  </div>

  {#if editing}
    <div class="edit-toolbar peel-card" role="toolbar" aria-label="Home layout editor controls">
      <div class="edit-toolbar__group">
        <SegmentedControl
          ariaLabel="Layout mode"
          options={modeOptions}
          value={draftMode}
          onchange={(next) => {
            draftMode = next;
            announcement = next === 'auto' ? 'Switched to automatic packing.' : 'Switched to custom drag and resize grid.';
          }}
        />
        <span class="edit-toolbar__label">Presets:</span>
        <Button variant="outline" size="sm" onclick={() => applyPreset('minimal')}>Minimal</Button>
        <Button variant="outline" size="sm" onclick={() => applyPreset('balanced')}>Balanced</Button>
        <Button variant="outline" size="sm" onclick={() => applyPreset('detailed')}>Detailed</Button>
      </div>

      <div class="edit-toolbar__group">
        <Button
          variant="outline"
          size="sm"
          disabled={undoStack.length === 0}
          onclick={handleUndo}
          ariaLabel="Undo layout change"
        >
          <ArrowCounterClockwise size={15} weight="bold" aria-hidden="true" />
          <span>Undo</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={redoStack.length === 0}
          onclick={handleRedo}
          ariaLabel="Redo layout change"
        >
          <ArrowClockwise size={15} weight="bold" aria-hidden="true" />
          <span>Redo</span>
        </Button>
        <Button variant="outline" size="sm" onclick={onOpenWidgetList}>
          <ListBullets size={15} weight="bold" aria-hidden="true" />
          <span>Widget list</span>
        </Button>

        {#if confirmReset}
          <Button
            variant="danger"
            size="sm"
            disabled={saving}
            onclick={() => {
              confirmReset = false;
              onReset();
            }}
          >
            Confirm reset
          </Button>
          <Button variant="outline" size="sm" onclick={() => (confirmReset = false)}>
            Keep editing
          </Button>
        {:else}
          <Button variant="outline" size="sm" onclick={() => (confirmReset = true)}>
            Reset to default
          </Button>
        {/if}

        <Button variant="secondary" size="sm" onclick={onCancel}>Cancel</Button>
        <Button variant="primary" size="sm" disabled={saving} onclick={handleSaveClick}>
          {saving ? 'Saving…' : 'Save layout'}
        </Button>
      </div>
    </div>
  {/if}

  <div class="grid-workspace" class:grid-workspace--with-panel={editing}>
    {#if activeMode === 'auto'}
      <div class="auto-grid" class:auto-grid--editing={editing}>
        {#each autoPackedItems as { item, span } (item.id)}
          {@const meta = WIDGET_META_MAP[item.id]}
          <div
            class="auto-grid-item"
            class:grid-item--editing={editing}
            data-widget-id={item.id}
            style:grid-column="span {span}"
          >
            {#if editing}
              <div class="edit-chrome">
                <span class="drag-handle__name">{meta.label}</span>
                <div class="edit-chrome__right">
                  {#if meta.removable}
                    <button
                      type="button"
                      class="hide-btn"
                      aria-label="Hide {meta.label}"
                      title="Hide widget"
                      onclick={() => hideWidget(item.id)}
                    >
                      <EyeSlash size={15} weight="bold" aria-hidden="true" />
                    </button>
                  {/if}
                </div>
              </div>
            {/if}
            <div class="widget-shell widget-shell--auto">
              {@render renderWidget(item)}
            </div>
          </div>
        {/each}
      </div>
    {:else}
    <div
      bind:this={gridEl}
      class="desktop-grid"
      class:desktop-grid--editing={editing}
      class:desktop-grid--reduced={preferences.effectiveReducedMotion}
      style:--grid-rows={totalRows}
      style:--row-h="{HOME_GRID_ROW_HEIGHT}px"
      style:--grid-gap="{HOME_GRID_GAP}px"
    >
      {#if editing}
        <!-- Dashed 12-column grid underlay -->
        <div class="grid-underlay" aria-hidden="true">
          {#each Array(totalRows * HOME_GRID_COLS) as _, idx (idx)}
            <div class="grid-underlay__cell"></div>
          {/each}
        </div>

        <!-- Landing placeholder for active dragged/resized widget -->
        {#if activeItem}
          <div
            class="grid-placeholder"
            style:grid-column="{activeItem.x + 1} / span {activeItem.w}"
            style:grid-row="{activeItem.y + 1} / span {activeItem.h}"
            aria-hidden="true"
          ></div>
        {/if}
      {/if}

      {#each displayedItems as item (item.id)}
        {@const meta = WIDGET_META_MAP[item.id]}
        {@const isActive = activeId === item.id}
        {@const isGrabbed = grabbedId === item.id}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div
          class="grid-item"
          class:grid-item--editing={editing}
          class:grid-item--dragging={isActive && interactionMode === 'drag'}
          class:grid-item--resizing={isActive && interactionMode !== 'drag' && interactionMode !== 'none'}
          class:grid-item--grabbed={isGrabbed}
          data-widget-id={item.id}
          data-grid-x={item.x}
          data-grid-y={item.y}
          data-grid-w={item.w}
          data-grid-h={item.h}
          style:grid-column="{item.x + 1} / span {item.w}"
          style:grid-row="{item.y + 1} / span {item.h}"
          style:transform={isActive && interactionMode === 'drag'
            ? `translate3d(${dragPixelOffsetX}px, ${dragPixelOffsetY}px, 0)`
            : undefined}
          tabindex={editing ? 0 : undefined}
          role={editing ? 'group' : undefined}
          aria-label={editing
            ? `${meta.label}, column ${item.x + 1}, row ${item.y + 1}, size ${item.w} by ${item.h}. Press Space to grab.`
            : undefined}
          onkeydown={(e) => handleWidgetKeydown(e, item)}
        >
          {#if editing}
            <div class="edit-chrome">
              <button
                type="button"
                class="drag-handle"
                aria-label="Drag {meta.label}"
                onpointerdown={(e) => startPointerInteraction(e, item, 'drag')}
                onpointermove={onPointerMove}
                onpointerup={endPointerInteraction}
                onpointercancel={endPointerInteraction}
              >
                <DotsSixVertical size={16} weight="bold" aria-hidden="true" />
                <span class="drag-handle__name">{meta.label}</span>
              </button>

              <div class="edit-chrome__right">
                <span class="size-pill tabular-nums" class:size-pill--live={isActive || isGrabbed}>
                  {item.w} × {item.h}
                </span>
                {#if meta.removable}
                  <button
                    type="button"
                    class="hide-btn"
                    aria-label="Hide {meta.label}"
                    title="Hide widget"
                    onclick={() => hideWidget(item.id)}
                  >
                    <EyeSlash size={15} weight="bold" aria-hidden="true" />
                  </button>
                {/if}
              </div>
            </div>
          {/if}

          <div class="widget-shell">
            {@render renderWidget(item)}
          </div>

          {#if editing}
            <!-- Resize handles: right edge, bottom edge, bottom-right corner -->
            <div
              class="resize-handle resize-handle--e"
              role="presentation"
              aria-label="Resize {meta.label} width"
              onpointerdown={(e) => startPointerInteraction(e, item, 'resize-e')}
              onpointermove={onPointerMove}
              onpointerup={endPointerInteraction}
              onpointercancel={endPointerInteraction}
            ></div>
            <div
              class="resize-handle resize-handle--s"
              role="presentation"
              aria-label="Resize {meta.label} height"
              onpointerdown={(e) => startPointerInteraction(e, item, 'resize-s')}
              onpointermove={onPointerMove}
              onpointerup={endPointerInteraction}
              onpointercancel={endPointerInteraction}
            ></div>
            <div
              class="resize-handle resize-handle--se"
              role="presentation"
              aria-label="Resize {meta.label}"
              onpointerdown={(e) => startPointerInteraction(e, item, 'resize-se')}
              onpointermove={onPointerMove}
              onpointerup={endPointerInteraction}
              onpointercancel={endPointerInteraction}
            ></div>
          {/if}
        </div>
      {/each}
    </div>
    {/if}

    {#if editing}
      <aside class="peel-card hidden-panel" aria-label="Hidden widgets">
        <div class="hidden-panel__head">
          <h2>Hidden widgets</h2>
          <span class="muted">{hiddenWidgets.length}</span>
        </div>
        <p class="hidden-panel__hint">
          Space grabs a widget, Arrow keys move, Shift+Arrows resize.
        </p>

        {#if hiddenWidgets.length === 0}
          <p class="muted">All widgets are on your Home screen.</p>
        {:else}
          <div class="hidden-list">
            {#each hiddenWidgets as item (item.id)}
              {@const meta = WIDGET_META_MAP[item.id]}
              <div class="hidden-row">
                <div class="hidden-row__text">
                  <span class="hidden-row__name">{meta.label}</span>
                  <span class="hidden-row__desc">{meta.description}</span>
                </div>
                <Button variant="outline" size="sm" onclick={() => addWidget(item.id)}>
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>
            {/each}
          </div>
        {/if}
      </aside>
    {/if}
  </div>

  {#if !editing && activeMode === 'auto' && collapsedEmptyLinks.length > 0}
    <div class="peel-card nothing-yet-row" aria-label="Empty sections">
      <span class="nothing-yet-row__label">Nothing yet</span>
      <div class="nothing-yet-row__links">
        {#each collapsedEmptyLinks as item (item.label)}
          <a href={item.href} class="nothing-yet-chip">{item.label} →</a>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .grid-editor-root {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .edit-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 18px;
    border: 1.5px solid var(--border);
  }

  .edit-toolbar__group {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .edit-toolbar__label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--muted);
  }

  .grid-workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    align-items: start;
  }

  .grid-workspace--with-panel {
    grid-template-columns: minmax(0, 1fr) 280px;
  }

  .desktop-grid {
    position: relative;
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-auto-rows: var(--row-h, 76px);
    gap: var(--grid-gap, 16px);
    align-items: stretch;
  }

  .grid-underlay {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-template-rows: repeat(var(--grid-rows, 8), var(--row-h, 76px));
    gap: var(--grid-gap, 16px);
    pointer-events: none;
    z-index: 0;
  }

  .grid-underlay__cell {
    border-radius: 14px;
    border: 1px dashed var(--border);
    opacity: 0.55;
  }

  .grid-placeholder {
    position: relative;
    z-index: 1;
    border-radius: var(--radius-card);
    border: 2px dashed var(--lime);
    background-color: var(--raised);
    opacity: 0.55;
    pointer-events: none;
  }

  .grid-item {
    position: relative;
    z-index: 2;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    container-name: widget;
    transition:
      transform var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }

  .desktop-grid--reduced .grid-item {
    transition: none;
  }

  .grid-item--editing {
    border-radius: var(--radius-card);
    outline: 1.5px solid var(--border);
    outline-offset: -1px;
  }

  .grid-item--grabbed {
    outline: 2.5px solid var(--lime);
    outline-offset: 2px;
    z-index: 20;
  }

  .grid-item--dragging,
  .grid-item--resizing {
    z-index: 30;
    transition: none;
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.36);
  }

  .auto-grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    gap: 20px;
    align-items: stretch;
  }

  .auto-grid-item {
    min-width: 0;
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    container-name: widget;
  }

  .widget-shell--auto {
    flex: 1;
    overflow: visible;
  }

  .widget-shell--auto > :global(*) {
    height: 100%;
    overflow: visible;
  }

  .widget-shell {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: var(--radius-card);
  }

  .widget-shell > :global(*) {
    flex: 1;
    min-height: 0;
    height: 100%;
    overflow: hidden;
  }

  .widget-shell :global(.hero-card) {
    padding: 18px 24px;
    gap: 12px;
    justify-content: space-between;
  }

  .widget-shell :global(.hero-card__amount) {
    font-size: clamp(2rem, 11cqi, 3.4rem);
  }

  .grid-item--editing .widget-shell {
    border-radius: 0 0 var(--radius-card) var(--radius-card);
  }

  .grid-item--editing .widget-shell > :global(.peel-card) {
    border-top-left-radius: 0;
    border-top-right-radius: 0;
  }

  .edit-chrome {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 10px;
    border-radius: var(--radius-card) var(--radius-card) 0 0;
    background-color: var(--raised);
    border-bottom: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .drag-handle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex: 1;
    padding: 3px 6px;
    border-radius: var(--radius-pill);
    border: 0;
    background: transparent;
    color: var(--text);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: grab;
    touch-action: none;
  }

  .drag-handle:active {
    cursor: grabbing;
  }

  .drag-handle__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .edit-chrome__right {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .size-pill {
    padding: 2px 8px;
    border-radius: var(--radius-pill);
    background-color: var(--card);
    border: 1px solid var(--border);
    color: var(--muted);
    font-size: 0.75rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .size-pill--live {
    background-color: var(--lime);
    border-color: transparent;
    color: var(--ink);
  }

  .hide-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-pill);
    border: 1px solid var(--border);
    background-color: var(--card);
    color: var(--muted);
    cursor: pointer;
  }

  .hide-btn:hover {
    color: var(--coral-text);
    border-color: var(--coral-text);
  }

  .resize-handle {
    position: absolute;
    z-index: 12;
    touch-action: none;
  }

  .resize-handle--e {
    top: 24px;
    bottom: 24px;
    right: -4px;
    width: 10px;
    cursor: ew-resize;
  }

  .resize-handle--s {
    left: 24px;
    right: 24px;
    bottom: -4px;
    height: 10px;
    cursor: ns-resize;
  }

  .resize-handle--se {
    right: 4px;
    bottom: 4px;
    width: 18px;
    height: 18px;
    cursor: nwse-resize;
    border-right: 3px solid var(--border-strong);
    border-bottom: 3px solid var(--border-strong);
    border-bottom-right-radius: 6px;
  }

  .resize-handle--se:hover {
    border-color: var(--lime);
  }

  .hidden-panel {
    position: sticky;
    top: 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
  }

  .hidden-panel__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }

  .hidden-panel__head h2 {
    font-size: 1rem;
  }

  .hidden-panel__hint {
    font-size: 0.75rem;
    color: var(--muted);
  }

  .hidden-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .hidden-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .hidden-row__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .hidden-row__name {
    font-size: 0.875rem;
    font-weight: 600;
  }

  .hidden-row__desc {
    font-size: 0.75rem;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .muted {
    color: var(--muted);
    font-size: 0.875rem;
  }

  .nothing-yet-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    padding: 14px 20px;
  }

  .nothing-yet-row__label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .nothing-yet-row__links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .nothing-yet-chip {
    display: inline-flex;
    align-items: center;
    padding: 5px 12px;
    border-radius: var(--radius-pill);
    background-color: var(--raised);
    border: 1px solid var(--border-subtle);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text);
  }

  /* Container-query adaptive widget rules (compact / regular / expanded) */
  @container widget (max-width: 340px) {
    .widget-shell :global(.peel-card) {
      padding: 14px 16px;
      gap: 8px;
    }

    .widget-shell :global(.hero-card__actions),
    .widget-shell :global(.hero-whatif) {
      display: none;
    }

    .widget-shell :global(.nw-breakdown),
    .widget-shell :global(.widget-sub) {
      display: none;
    }
  }
</style>
