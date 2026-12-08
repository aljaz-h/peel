import { diffDays } from './dates';
import type { RecurringRuleSpec } from './recurrence';

export interface SpottingTransaction {
  description: string;
  signedAmountCents: number;
  date: string;
  accountId: string;
  categoryId: string | null;
  recurringRuleId: string | null;
}

export interface SpottedSubscription {
  normalizedName: string;
  displayName: string;
  suggestedAmountCents: number;
  occurrencesCount: number;
  lastDate: string;
  lastAccountId: string;
  lastCategoryId: string | null;
}

/**
 * Detects recurring monthly expenses that are NOT yet tracked as recurring rules:
 * - same normalized name (trimmed, case-insensitive)
 * - similar amount (within max(±200 cents, ±10% of latest amount))
 * - about monthly (consecutive intervals between 25 and 35 days)
 * - at least 3 matching occurrences
 * - excludes names already tracked by an active/trial/paused recurring rule or dismissed
 */
export function spotSubscriptions(input: {
  transactions: readonly SpottingTransaction[];
  existingRules: readonly Pick<RecurringRuleSpec, 'name' | 'status'>[];
  dismissedNormalizedNames: ReadonlySet<string>;
}): SpottedSubscription[] {
  const trackedNames = new Set(
    input.existingRules
      .filter((r) => r.status === 'active' || r.status === 'trial' || r.status === 'paused')
      .map((r) => r.name.trim().toLowerCase())
  );

  // Group non-linked expense transactions by normalized name
  const groups = new Map<string, SpottingTransaction[]>();
  for (const tx of input.transactions) {
    if (tx.signedAmountCents >= 0) continue;
    if (tx.recurringRuleId) continue;
    const norm = tx.description.trim().toLowerCase();
    if (!norm) continue;
    if (trackedNames.has(norm) || input.dismissedNormalizedNames.has(norm)) continue;
    const arr = groups.get(norm) ?? [];
    arr.push(tx);
    groups.set(norm, arr);
  }

  const results: SpottedSubscription[] = [];

  for (const [norm, txs] of groups.entries()) {
    if (txs.length < 3) continue;

    // Sort ascending by date and deduplicate same-day entries
    const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
    const latest = sorted[sorted.length - 1]!;
    const refAmount = Math.abs(latest.signedAmountCents);
    const tolerance = Math.max(200, Math.round(refAmount * 0.1));

    // Keep entries with similar amount to the latest charge
    const similar = sorted.filter((t) => Math.abs(Math.abs(t.signedAmountCents) - refAmount) <= tolerance);
    if (similar.length < 3) continue;

    // Walk backwards from the latest occurrence to find a chain of about-monthly intervals (25..35 days)
    const chain: SpottingTransaction[] = [similar[similar.length - 1]!];
    for (let i = similar.length - 2; i >= 0; i--) {
      const candidate = similar[i]!;
      const head = chain[chain.length - 1]!;
      const gap = diffDays(head.date, candidate.date);
      if (gap >= 25 && gap <= 35) {
        chain.push(candidate);
      } else if (gap > 35) {
        break;
      }
    }

    if (chain.length >= 3) {
      results.push({
        normalizedName: norm,
        displayName: latest.description.trim(),
        suggestedAmountCents: refAmount,
        occurrencesCount: chain.length,
        lastDate: latest.date,
        lastAccountId: latest.accountId,
        lastCategoryId: latest.categoryId
      });
    }
  }

  return results.sort((a, b) => b.lastDate.localeCompare(a.lastDate) || a.displayName.localeCompare(b.displayName));
}
