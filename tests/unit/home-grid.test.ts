import { describe, expect, it } from 'vitest';
import {
  HOME_GRID_COLS,
  HOME_GRID_SCHEMA_VERSION,
  WIDGET_GRID_BOUNDS,
  getPresetDesktopGrid,
  itemsOverlap,
  migrateLegacyListToGrid,
  moveGridItem,
  normalizeDesktopGrid,
  parseStoredDesktopGrid,
  resizeGridItem,
  type HomeGridItem
} from '#lib/domain/home-grid';
import type { HomeWidgetConfig } from '#lib/domain/home-widgets';

describe('Home 12-column desktop grid engine', () => {
  it('enforces min/max widget bounds and prevents overlaps on move and resize', () => {
    const preset = getPresetDesktopGrid('balanced');
    // Move upcoming-bills on top of safe-to-spend (0,0) -> pushes others down, no overlaps
    const moved = moveGridItem(preset.items, 'upcoming-bills', 0, 0);
    const vis = moved.filter((i) => i.visible);
    for (let i = 0; i < vis.length; i++) {
      for (let j = i + 1; j < vis.length; j++) {
        expect(itemsOverlap(vis[i]!, vis[j]!)).toBe(false);
      }
    }

    // Resize safe-to-spend below min (1x1) and above max (20x20) -> clamped strictly
    const minClamped = resizeGridItem(moved, 'safe-to-spend', 1, 1);
    const sMin = minClamped.find((i) => i.id === 'safe-to-spend')!;
    expect(sMin.w).toBe(WIDGET_GRID_BOUNDS['safe-to-spend'].minW);
    expect(sMin.h).toBe(WIDGET_GRID_BOUNDS['safe-to-spend'].minH);

    const maxClamped = resizeGridItem(moved, 'safe-to-spend', 20, 20);
    const sMax = maxClamped.find((i) => i.id === 'safe-to-spend')!;
    expect(sMax.w).toBe(WIDGET_GRID_BOUNDS['safe-to-spend'].maxW);
    expect(sMax.h).toBe(WIDGET_GRID_BOUNDS['safe-to-spend'].maxH);
  });

  it('compacts widgets vertically upwards without leaving floating gaps', () => {
    const items: HomeGridItem[] = [
      { id: 'safe-to-spend', x: 0, y: 0, w: 6, h: 3, visible: true },
      { id: 'upcoming-bills', x: 6, y: 5, w: 6, h: 3, visible: true }
    ];
    const resolved = moveGridItem(items, 'safe-to-spend', 0, 0);
    const bills = resolved.find((i) => i.id === 'upcoming-bills')!;
    expect(bills.y).toBe(0);
  });

  it('migrates legacy v1 S/M/L arrays to valid v2 grid coordinates with zero overlaps', () => {
    const legacy: HomeWidgetConfig[] = [
      { id: 'safe-to-spend', visible: true, size: 'lg' },
      { id: 'upcoming-bills', visible: true, size: 'sm' },
      { id: 'month-forecast', visible: true, size: 'lg' },
      { id: 'goals', visible: true, size: 'md' },
      { id: 'net-worth', visible: false, size: 'sm' }
    ];
    const migrated = migrateLegacyListToGrid(legacy);
    expect(migrated.version).toBe(HOME_GRID_SCHEMA_VERSION);
    expect(migrated.cols).toBe(HOME_GRID_COLS);

    const parsed = parseStoredDesktopGrid(JSON.stringify(legacy));
    expect(parsed).not.toBeNull();
    expect(parsed!.version).toBe(2);
    const vis = parsed!.items.filter((i) => i.visible);
    for (let i = 0; i < vis.length; i++) {
      expect(vis[i]!.x + vis[i]!.w).toBeLessThanOrEqual(12);
      for (let j = i + 1; j < vis.length; j++) {
        expect(itemsOverlap(vis[i]!, vis[j]!)).toBe(false);
      }
    }
  });

  it('appends new catalog widgets at the bottom and remembers positions of disabled optional features', () => {
    const saved = getPresetDesktopGrid('minimal');
    // Put no-spend-streak at a custom coordinate and mark visible
    const withStreak = {
      ...saved,
      items: saved.items.map((it) =>
        it.id === 'no-spend-streak' ? { ...it, x: 8, y: 7, w: 4, h: 2, visible: true } : it
      )
    };

    // Disable streaks feature -> normalized grid still remembers its exact item
    const normalizedOff = normalizeDesktopGrid(withStreak, {
      weeklyCheckin: false,
      noSpendStreaks: false
    });
    const remembered = normalizedOff.items.find((i) => i.id === 'no-spend-streak')!;
    expect(remembered).toBeDefined();
    expect(remembered.x).toBe(8);
    expect(remembered.w).toBe(4);
  });

  it('supports all three presets (minimal, balanced, detailed) with zero overlaps', () => {
    for (const presetId of ['minimal', 'balanced', 'detailed'] as const) {
      const p = getPresetDesktopGrid(presetId);
      const vis = p.items.filter((i) => i.visible);
      expect(vis.some((i) => i.id === 'safe-to-spend')).toBe(true);
      for (let i = 0; i < vis.length; i++) {
        for (let j = i + 1; j < vis.length; j++) {
          expect(itemsOverlap(vis[i]!, vis[j]!)).toBe(false);
        }
      }
    }
  });
});
