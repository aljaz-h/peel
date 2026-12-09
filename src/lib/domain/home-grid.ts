import {
  WIDGET_CATALOG,
  WIDGET_META_MAP,
  isValidWidgetId,
  type HomeWidgetConfig,
  type WidgetId,
  type WidgetSize
} from './home-widgets';

export const HOME_GRID_COLS = 12;
export const HOME_GRID_ROW_HEIGHT = 92; // px per grid row unit (prevents clipping/scrollbars)
export const HOME_GRID_GAP = 16; // px gap between grid cells
export const HOME_GRID_SCHEMA_VERSION = 2 as const;

export interface WidgetGridBounds {
  defaultW: number;
  defaultH: number;
  minW: number;
  minH: number;
  maxW: number;
  maxH: number;
}

export interface HomeGridItem {
  id: WidgetId;
  x: number; // 0..11
  y: number; // 0..N
  w: number;
  h: number;
  visible: boolean;
}

export type HomeGridMode = 'auto' | 'custom';

export interface HomeGridLayoutV2 {
  version: typeof HOME_GRID_SCHEMA_VERSION;
  cols: typeof HOME_GRID_COLS;
  mode?: HomeGridMode;
  items: HomeGridItem[];
}

export type HomeGridPresetId = 'minimal' | 'balanced' | 'detailed';

export const WIDGET_GRID_BOUNDS: Record<WidgetId, WidgetGridBounds> = {
  'safe-to-spend': { defaultW: 7, defaultH: 3, minW: 4, minH: 2, maxW: 12, maxH: 4 },
  'month-forecast': { defaultW: 7, defaultH: 4, minW: 6, minH: 4, maxW: 12, maxH: 7 },
  'net-worth': { defaultW: 4, defaultH: 2, minW: 3, minH: 2, maxW: 6, maxH: 4 },
  'upcoming-bills': { defaultW: 5, defaultH: 3, minW: 3, minH: 3, maxW: 6, maxH: 8 },
  'recent-transactions': { defaultW: 6, defaultH: 4, minW: 3, minH: 3, maxW: 6, maxH: 8 },
  goals: { defaultW: 5, defaultH: 3, minW: 3, minH: 3, maxW: 6, maxH: 8 },
  'category-limits': { defaultW: 5, defaultH: 3, minW: 3, minH: 3, maxW: 6, maxH: 8 },
  'owed-owing': { defaultW: 4, defaultH: 3, minW: 3, minH: 3, maxW: 6, maxH: 8 },
  'spending-this-month': { defaultW: 5, defaultH: 2, minW: 4, minH: 2, maxW: 12, maxH: 4 },
  'subscriptions-total': { defaultW: 4, defaultH: 2, minW: 3, minH: 2, maxW: 6, maxH: 3 },
  'no-spend-streak': { defaultW: 4, defaultH: 2, minW: 2, minH: 1, maxW: 6, maxH: 3 },
  'low-point-warning': { defaultW: 5, defaultH: 2, minW: 3, minH: 2, maxW: 12, maxH: 3 },
  'weekly-checkin': { defaultW: 5, defaultH: 2, minW: 3, minH: 2, maxW: 12, maxH: 3 },
  'quick-add': { defaultW: 4, defaultH: 2, minW: 3, minH: 2, maxW: 6, maxH: 3 },
  favorites: { defaultW: 6, defaultH: 2, minW: 3, minH: 2, maxW: 12, maxH: 4 }
};

export function clampGridItem(item: HomeGridItem): HomeGridItem {
  const b = WIDGET_GRID_BOUNDS[item.id];
  const meta = WIDGET_META_MAP[item.id];
  const w = Math.max(b.minW, Math.min(b.maxW, Math.min(HOME_GRID_COLS, Math.round(item.w))));
  const h = Math.max(b.minH, Math.min(b.maxH, Math.round(item.h)));
  const x = Math.max(0, Math.min(HOME_GRID_COLS - w, Math.round(item.x)));
  const y = Math.max(0, Math.round(item.y));
  return {
    id: item.id,
    x,
    y,
    w,
    h,
    visible: meta.removable ? Boolean(item.visible) : true
  };
}

export function itemsOverlap(a: HomeGridItem, b: HomeGridItem): boolean {
  if (a.id === b.id) return false;
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Resolves collisions when `movedId` is moved or resized by pushing colliding
 * visible items downward, then compacting all visible items vertically upwards
 * while preserving hidden items' remembered coordinates.
 */
export function resolveGridLayout(
  items: readonly HomeGridItem[],
  movedId?: WidgetId
): HomeGridItem[] {
  const cloned = items.map((it) => clampGridItem(it));
  const hidden = cloned.filter((it) => !it.visible);
  const visible = cloned.filter((it) => it.visible);

  // 1. Push down any colliding items iteratively (moved item has priority)
  const pushOrder = [...visible].sort((a, b) => {
    if (a.id === movedId) return -1;
    if (b.id === movedId) return 1;
    return a.y - b.y || a.x - b.x;
  });

  for (let pass = 0; pass < visible.length * 4; pass++) {
    let changed = false;
    for (let i = 0; i < pushOrder.length; i++) {
      const a = pushOrder[i]!;
      for (let j = i + 1; j < pushOrder.length; j++) {
        const b = pushOrder[j]!;
        if (itemsOverlap(a, b)) {
          b.y = a.y + a.h;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  // 2. Compact vertically upwards (top-to-bottom, left-to-right), keeping moved item at its target if possible
  const sorted = [...visible].sort((a, b) => {
    if (a.y !== b.y) return a.y - b.y;
    if (a.id === movedId) return -1;
    if (b.id === movedId) return 1;
    return a.x - b.x;
  });

  const placed: HomeGridItem[] = [];
  for (const item of sorted) {
    while (item.y > 0) {
      const candidate = { ...item, y: item.y - 1 };
      const collides = placed.some((other) => itemsOverlap(candidate, other));
      if (collides) break;
      item.y -= 1;
    }
    placed.push(item);
  }

  // Re-attach hidden items unchanged so their coordinates are remembered
  const byId = new Map<WidgetId, HomeGridItem>();
  for (const it of [...placed, ...hidden]) byId.set(it.id, it);
  return items.map((orig) => byId.get(orig.id)!);
}

export function moveGridItem(
  items: readonly HomeGridItem[],
  id: WidgetId,
  x: number,
  y: number
): HomeGridItem[] {
  const next = items.map((it) => (it.id === id ? clampGridItem({ ...it, x, y }) : { ...it }));
  return resolveGridLayout(next, id);
}

export function resizeGridItem(
  items: readonly HomeGridItem[],
  id: WidgetId,
  w: number,
  h: number,
  x?: number,
  y?: number
): HomeGridItem[] {
  const next = items.map((it) =>
    it.id === id
      ? clampGridItem({
          ...it,
          w,
          h,
          x: x ?? it.x,
          y: y ?? it.y
        })
      : { ...it }
  );
  return resolveGridLayout(next, id);
}

export function findNextOpenSpot(
  visibleItems: readonly HomeGridItem[],
  w: number,
  h: number
): { x: number; y: number } {
  const maxBottom = visibleItems.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  for (let y = 0; y <= maxBottom; y++) {
    for (let x = 0; x <= HOME_GRID_COLS - w; x++) {
      const probe: HomeGridItem = { id: 'safe-to-spend', x, y, w, h, visible: true };
      const collides = visibleItems.some(
        (other) =>
          probe.x < other.x + other.w &&
          probe.x + probe.w > other.x &&
          probe.y < other.y + other.h &&
          probe.y + probe.h > other.y
      );
      if (!collides) return { x, y };
    }
  }
  return { x: 0, y: maxBottom };
}

export function getPresetDesktopGrid(preset: HomeGridPresetId): HomeGridLayoutV2 {
  const specs: Record<
    HomeGridPresetId,
    Array<{ id: WidgetId; x: number; y: number; w: number; h: number }>
  > = {
    minimal: [
      { id: 'safe-to-spend', x: 0, y: 0, w: 7, h: 3 },
      { id: 'upcoming-bills', x: 7, y: 0, w: 5, h: 3 },
      { id: 'month-forecast', x: 0, y: 3, w: 12, h: 4 }
    ],
    balanced: [
      { id: 'safe-to-spend', x: 0, y: 0, w: 7, h: 3 },
      { id: 'upcoming-bills', x: 7, y: 0, w: 5, h: 3 },
      { id: 'month-forecast', x: 0, y: 3, w: 7, h: 4 },
      { id: 'spending-this-month', x: 7, y: 3, w: 5, h: 2 },
      { id: 'goals', x: 7, y: 5, w: 5, h: 3 },
      { id: 'low-point-warning', x: 0, y: 7, w: 7, h: 2 },
      { id: 'category-limits', x: 0, y: 9, w: 6, h: 3 }
    ],
    detailed: [
      { id: 'safe-to-spend', x: 0, y: 0, w: 6, h: 3 },
      { id: 'net-worth', x: 6, y: 0, w: 3, h: 3 },
      { id: 'subscriptions-total', x: 9, y: 0, w: 3, h: 3 },
      { id: 'month-forecast', x: 0, y: 3, w: 8, h: 4 },
      { id: 'upcoming-bills', x: 8, y: 3, w: 4, h: 4 },
      { id: 'recent-transactions', x: 0, y: 7, w: 6, h: 4 },
      { id: 'goals', x: 6, y: 7, w: 6, h: 4 },
      { id: 'favorites', x: 0, y: 11, w: 6, h: 2 },
      { id: 'owed-owing', x: 6, y: 11, w: 6, h: 3 }
    ]
  };

  const chosen = specs[preset];
  const chosenMap = new Map(chosen.map((s) => [s.id, s]));
  const items: HomeGridItem[] = [];

  for (const s of chosen) {
    items.push(clampGridItem({ ...s, visible: true }));
  }

  let bottomY = items.reduce((m, it) => Math.max(m, it.y + it.h), 0);
  for (const meta of WIDGET_CATALOG) {
    if (chosenMap.has(meta.id)) continue;
    const b = WIDGET_GRID_BOUNDS[meta.id];
    items.push(
      clampGridItem({
        id: meta.id,
        x: 0,
        y: bottomY,
        w: b.defaultW,
        h: b.defaultH,
        visible: false
      })
    );
    bottomY += b.defaultH;
  }

  return {
    version: HOME_GRID_SCHEMA_VERSION,
    cols: HOME_GRID_COLS,
    items: resolveGridLayout(items)
  };
}

function sizeToWidth(id: WidgetId, size: WidgetSize): number {
  const b = WIDGET_GRID_BOUNDS[id];
  const raw = size === 'lg' ? 8 : size === 'md' ? 6 : 4;
  return Math.max(b.minW, Math.min(b.maxW, raw));
}

/**
 * Migrates a legacy v1 S/M/L list layout into a valid v2 12-column grid layout.
 */
export function migrateLegacyListToGrid(legacy: readonly HomeWidgetConfig[]): HomeGridLayoutV2 {
  const visiblePlaced: HomeGridItem[] = [];
  const items: HomeGridItem[] = [];

  for (const entry of legacy) {
    if (!isValidWidgetId(entry.id)) continue;
    const b = WIDGET_GRID_BOUNDS[entry.id];
    const meta = WIDGET_META_MAP[entry.id];
    const w = sizeToWidth(entry.id, entry.size);
    const h = b.defaultH;
    const visible = meta.removable ? Boolean(entry.visible) : true;
    const pos = visible
      ? findNextOpenSpot(visiblePlaced, w, h)
      : { x: 0, y: visiblePlaced.reduce((m, it) => Math.max(m, it.y + it.h), 0) };
    const item = clampGridItem({ id: entry.id, x: pos.x, y: pos.y, w, h, visible });
    if (visible) visiblePlaced.push(item);
    items.push(item);
  }

  return {
    version: HOME_GRID_SCHEMA_VERSION,
    cols: HOME_GRID_COLS,
    items: resolveGridLayout(items)
  };
}

/**
 * Parses either a v2 grid layout JSON or a legacy v1 S/M/L array JSON from DB/backup.
 * Returns null if no custom desktop layout is saved (meaning default Home applies).
 */
export function parseStoredDesktopGrid(raw: string | null | undefined): HomeGridLayoutV2 | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    // Legacy v1 array -> auto-migrate
    if (Array.isArray(parsed)) {
      const legacy: HomeWidgetConfig[] = [];
      for (const item of parsed) {
        if (
          item &&
          typeof item === 'object' &&
          'id' in item &&
          typeof item.id === 'string' &&
          isValidWidgetId(item.id)
        ) {
          const rec = item as { id: WidgetId; visible?: unknown; size?: unknown };
          legacy.push({
            id: rec.id,
            visible: Boolean(rec.visible),
            size:
              rec.size === 'sm' || rec.size === 'md' || rec.size === 'lg'
                ? rec.size
                : WIDGET_META_MAP[rec.id].defaultSize
          });
        }
      }
      return legacy.length > 0 ? migrateLegacyListToGrid(legacy) : null;
    }

    // Current v2 schema
    if (
      parsed &&
      typeof parsed === 'object' &&
      'version' in parsed &&
      (parsed as { version: unknown }).version === HOME_GRID_SCHEMA_VERSION &&
      'items' in parsed &&
      Array.isArray((parsed as { items: unknown }).items)
    ) {
      const rawItems = (parsed as { items: unknown[] }).items;
      const seen = new Set<WidgetId>();
      const out: HomeGridItem[] = [];
      for (const it of rawItems) {
        if (!it || typeof it !== 'object') continue;
        const rec = it as Record<string, unknown>;
        if (typeof rec.id !== 'string' || !isValidWidgetId(rec.id)) continue;
        if (seen.has(rec.id)) continue;
        seen.add(rec.id);
        const b = WIDGET_GRID_BOUNDS[rec.id];
        out.push(
          clampGridItem({
            id: rec.id,
            x: typeof rec.x === 'number' ? rec.x : 0,
            y: typeof rec.y === 'number' ? rec.y : 0,
            w: typeof rec.w === 'number' ? rec.w : b.defaultW,
            h: typeof rec.h === 'number' ? rec.h : b.defaultH,
            visible: Boolean(rec.visible)
          })
        );
      }
      const rawMode = (parsed as { mode?: unknown }).mode;
      const mode: HomeGridMode = rawMode === 'auto' ? 'auto' : 'custom';
      return out.length > 0
        ? {
            version: HOME_GRID_SCHEMA_VERSION,
            cols: HOME_GRID_COLS,
            mode,
            items: resolveGridLayout(out)
          }
        : null;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes a v2 desktop grid layout against the widget catalog and enabled optional features:
 * - Preserves coordinates of disabled optional-feature widgets (hidden at render time only)
 * - Appends any brand-new catalog widgets at the bottom automatically
 */
export function normalizeDesktopGrid(
  saved: HomeGridLayoutV2 | null | undefined,
  enabledFeatures: { weeklyCheckin: boolean; noSpendStreaks: boolean }
): HomeGridLayoutV2 {
  const base = saved ? saved.items.map((it) => clampGridItem(it)) : getPresetDesktopGrid('balanced').items;
  const seen = new Set<WidgetId>(base.map((it) => it.id));
  const merged = [...base];

  let bottomY = merged.filter((it) => it.visible).reduce((m, it) => Math.max(m, it.y + it.h), 0);

  for (const meta of WIDGET_CATALOG) {
    if (seen.has(meta.id)) continue;
    const b = WIDGET_GRID_BOUNDS[meta.id];
    const shouldShow =
      meta.defaultVisible && (!meta.optionalFeature || enabledFeatures[meta.optionalFeature]);
    merged.push(
      clampGridItem({
        id: meta.id,
        x: 0,
        y: bottomY,
        w: b.defaultW,
        h: b.defaultH,
        visible: shouldShow
      })
    );
    if (shouldShow) bottomY += b.defaultH;
  }

  return {
    version: HOME_GRID_SCHEMA_VERSION,
    cols: HOME_GRID_COLS,
    mode: saved?.mode ?? 'auto',
    items: resolveGridLayout(merged)
  };
}

/**
 * Converts a v2 grid layout back to a v1 S/M/L list (for the keyboard-friendly "Widget list" dialog).
 */
export function gridToWidgetList(
  grid: HomeGridLayoutV2,
  enabledFeatures: { weeklyCheckin: boolean; noSpendStreaks: boolean }
): HomeWidgetConfig[] {
  const sorted = [...grid.items].sort((a, b) => a.y - b.y || a.x - b.x);
  return sorted
    .filter((it) => {
      const meta = WIDGET_META_MAP[it.id];
      return !meta.optionalFeature || enabledFeatures[meta.optionalFeature];
    })
    .map((it) => ({
      id: it.id,
      visible: it.visible,
      size: it.w >= 8 ? 'lg' : it.w >= 5 ? 'md' : 'sm'
    }));
}
