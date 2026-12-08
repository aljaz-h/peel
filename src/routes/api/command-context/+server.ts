import { json } from '@sveltejs/kit';
import { addDays, todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { listFavorites } from '#lib/server/queries/favorites';
import { listEnrichedRecurringRules, listOccurrencesInRange } from '#lib/server/queries/recurring';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);

  const enrichedRules = listEnrichedRecurringRules(handle, ownerId, today);
  const ruleMeta = new Map(
    enrichedRules.map((r) => [
      r.id,
      { accountName: r.accountName, categoryName: r.categoryName, trackFromDate: r.trackFromDate }
    ])
  );

  // Include unpaid bills from earliest trackFromDate (overdue) through next 35 days
  const earliestTrack = enrichedRules
    .filter((r) => r.kind !== 'income')
    .reduce((min, r) => (r.trackFromDate < min ? r.trackFromDate : min), today);
  const fromDate = earliestTrack < today ? earliestTrack : today;
  const toDate = addDays(today, 35);

  const seenRules = new Set<string>();
  const unpaidBills = listOccurrencesInRange(handle, ownerId, fromDate, toDate, today)
    .filter((o) => {
      if (o.isPaid || o.kind === 'income') return false;
      if (seenRules.has(o.ruleId)) return false;
      seenRules.add(o.ruleId);
      return true;
    })
    .map((o) => {
      const meta = ruleMeta.get(o.ruleId);
      return {
        ruleId: o.ruleId,
        ruleName: o.ruleName,
        amountCents: o.amountCents,
        originalDueDate: o.originalDueDate,
        effectiveDueDate: o.effectiveDueDate,
        accountId: o.accountId,
        accountName: meta?.accountName ?? '',
        categoryName: meta?.categoryName ?? null,
        isOverdue: o.isOverdue
      };
    });

  const favorites = listFavorites(handle, ownerId);

  return json({
    today,
    unpaidBills,
    favorites
  });
};
