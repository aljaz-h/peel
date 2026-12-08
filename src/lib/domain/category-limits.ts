export interface CategoryLimitInput {
  categoryId: string;
  categoryName: string;
  spentCents: number;
  monthlyLimitCents: number;
}

export interface CategoryLimitStatus {
  categoryId: string;
  categoryName: string;
  spentCents: number;
  monthlyLimitCents: number;
  /** Integer percentage (can exceed 100 when over limit) */
  percent: number;
  /** Quiet until >= 80% */
  status: 'quiet' | 'approaching' | 'over';
  overByCents: number;
  remainingCents: number;
}

/**
 * Evaluates monthly category spending limits using exact integer math.
 * Quiet until >= 80% (spentCents * 100 >= monthlyLimitCents * 80).
 */
export function evaluateCategoryLimits(
  items: readonly CategoryLimitInput[]
): CategoryLimitStatus[] {
  const results: CategoryLimitStatus[] = [];

  for (const item of items) {
    if (!Number.isInteger(item.monthlyLimitCents) || item.monthlyLimitCents <= 0) continue;
    const spent = Math.max(0, Math.round(item.spentCents));
    const limit = item.monthlyLimitCents;
    const percent = Math.round((spent * 100) / limit);

    let status: 'quiet' | 'approaching' | 'over';
    if (spent > limit) {
      status = 'over';
    } else if (spent * 100 >= limit * 80) {
      status = 'approaching';
    } else {
      status = 'quiet';
    }

    results.push({
      categoryId: item.categoryId,
      categoryName: item.categoryName,
      spentCents: spent,
      monthlyLimitCents: limit,
      percent,
      status,
      overByCents: Math.max(0, spent - limit),
      remainingCents: Math.max(0, limit - spent)
    });
  }

  return results.sort((a, b) => b.percent - a.percent || a.categoryName.localeCompare(b.categoryName));
}
