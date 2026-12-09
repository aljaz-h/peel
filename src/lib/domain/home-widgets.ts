export type WidgetId =
  | 'safe-to-spend'
  | 'upcoming-bills'
  | 'month-forecast'
  | 'spending-this-month'
  | 'goals'
  | 'low-point-warning'
  | 'category-limits'
  | 'weekly-checkin'
  | 'no-spend-streak'
  | 'recent-transactions'
  | 'net-worth'
  | 'subscriptions-total'
  | 'owed-owing'
  | 'quick-add'
  | 'favorites';

export type WidgetSize = 'sm' | 'md' | 'lg';

export interface HomeWidgetConfig {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
}

export interface WidgetMeta {
  id: WidgetId;
  label: string;
  description: string;
  removable: boolean;
  defaultVisible: boolean;
  defaultSize: WidgetSize;
  optionalFeature?: 'weeklyCheckin' | 'noSpendStreaks';
}

export const WIDGET_CATALOG: readonly WidgetMeta[] = [
  {
    id: 'safe-to-spend',
    label: 'Safe to spend',
    description: 'Your free cash before next payday',
    removable: false,
    defaultVisible: true,
    defaultSize: 'lg'
  },
  {
    id: 'low-point-warning',
    label: 'Low point warning',
    description: 'Alerts when forecast drops below your comfort cushion',
    removable: true,
    defaultVisible: true,
    defaultSize: 'md'
  },
  {
    id: 'month-forecast',
    label: 'Month forecast',
    description: '1 to 12 month projected balance chart',
    removable: true,
    defaultVisible: true,
    defaultSize: 'lg'
  },
  {
    id: 'upcoming-bills',
    label: 'Upcoming bills',
    description: 'Bills and subscriptions due in the next 7 days',
    removable: true,
    defaultVisible: true,
    defaultSize: 'md'
  },
  {
    id: 'weekly-checkin',
    label: 'Weekly check-in',
    description: 'Optional 3-step weekly review',
    removable: true,
    defaultVisible: true,
    defaultSize: 'md',
    optionalFeature: 'weeklyCheckin'
  },
  {
    id: 'category-limits',
    label: 'Category limits',
    description: 'Monthly spending limits at 80% or above',
    removable: true,
    defaultVisible: true,
    defaultSize: 'md'
  },
  {
    id: 'spending-this-month',
    label: 'Spending this month',
    description: 'Spent, bills due, and free cash tick bar',
    removable: true,
    defaultVisible: true,
    defaultSize: 'md'
  },
  {
    id: 'goals',
    label: 'Goals',
    description: 'Top savings goals and progress',
    removable: true,
    defaultVisible: true,
    defaultSize: 'md'
  },
  {
    id: 'no-spend-streak',
    label: 'No-spend streak',
    description: 'Optional guilt-free no-spend day streak',
    removable: true,
    defaultVisible: true,
    defaultSize: 'sm',
    optionalFeature: 'noSpendStreaks'
  },
  {
    id: 'recent-transactions',
    label: 'Recent transactions',
    description: 'Your latest 5 entries',
    removable: true,
    defaultVisible: false,
    defaultSize: 'md'
  },
  {
    id: 'net-worth',
    label: 'Net worth & balances',
    description: 'Total across spendable and savings accounts',
    removable: true,
    defaultVisible: false,
    defaultSize: 'sm'
  },
  {
    id: 'subscriptions-total',
    label: 'Subscriptions total',
    description: 'Monthly and yearly recurring spend',
    removable: true,
    defaultVisible: false,
    defaultSize: 'sm'
  },
  {
    id: 'owed-owing',
    label: 'Owed & owing',
    description: 'Money owed to you and money you owe',
    removable: true,
    defaultVisible: false,
    defaultSize: 'sm'
  },
  {
    id: 'quick-add',
    label: 'Quick add',
    description: 'Fast buttons to add an expense, income, or check affordability',
    removable: true,
    defaultVisible: false,
    defaultSize: 'sm'
  },
  {
    id: 'favorites',
    label: 'Favorites',
    description: 'One-tap saved entries with Undo',
    removable: true,
    defaultVisible: false,
    defaultSize: 'md'
  }
] as const;

export const WIDGET_META_MAP: Record<WidgetId, WidgetMeta> = Object.fromEntries(
  WIDGET_CATALOG.map((w) => [w.id, w])
) as Record<WidgetId, WidgetMeta>;

const VALID_IDS = new Set<string>(WIDGET_CATALOG.map((w) => w.id));

export function getDefaultHomeLayout(): HomeWidgetConfig[] {
  return WIDGET_CATALOG.map((w) => ({
    id: w.id,
    visible: w.defaultVisible,
    size: w.defaultSize
  }));
}

export function isValidWidgetId(id: string): id is WidgetId {
  return VALID_IDS.has(id);
}

export function normalizeHomeLayout(
  saved: readonly HomeWidgetConfig[] | null | undefined,
  enabledFeatures: { weeklyCheckin: boolean; noSpendStreaks: boolean }
): HomeWidgetConfig[] {
  const seen = new Set<WidgetId>();
  const result: HomeWidgetConfig[] = [];

  if (Array.isArray(saved)) {
    for (const item of saved) {
      if (!item || !isValidWidgetId(item.id)) continue;
      const widgetId: WidgetId = item.id;
      if (seen.has(widgetId)) continue;
      const meta = WIDGET_META_MAP[widgetId];
      if (meta.optionalFeature && !enabledFeatures[meta.optionalFeature]) continue;
      seen.add(widgetId);
      result.push({
        id: widgetId,
        visible: meta.removable ? Boolean(item.visible) : true,
        size: item.size === 'sm' || item.size === 'md' || item.size === 'lg' ? item.size : meta.defaultSize
      });
    }
  }

  // Append any catalog widgets missing from saved layout
  for (const meta of WIDGET_CATALOG) {
    if (seen.has(meta.id)) continue;
    if (meta.optionalFeature && !enabledFeatures[meta.optionalFeature]) continue;
    result.push({
      id: meta.id,
      visible: meta.defaultVisible,
      size: meta.defaultSize
    });
  }

  return result;
}

export function parseStoredHomeLayout(raw: string | null | undefined): HomeWidgetConfig[] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return null;
    const out: HomeWidgetConfig[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        'id' in item &&
        typeof item.id === 'string' &&
        isValidWidgetId(item.id)
      ) {
        const rec = item as { id: WidgetId; visible?: unknown; size?: unknown };
        out.push({
          id: rec.id,
          visible: Boolean(rec.visible),
          size: rec.size === 'sm' || rec.size === 'md' || rec.size === 'lg' ? rec.size : WIDGET_META_MAP[rec.id].defaultSize
        });
      }
    }
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}
