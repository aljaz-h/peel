import { eq } from 'drizzle-orm';
import { addDays, diffDays, todayInTimezone } from '#lib/domain/dates';
import { getDb, getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import { getWeeklyCheckinData } from '#lib/server/queries/checkins';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import { getCategoryLimitsForMonth } from '#lib/server/queries/planning';
import { listEnrichedRecurringRules, listOccurrencesInRange } from '#lib/server/queries/recurring';
import { getMonthSummary } from '#lib/server/queries/transactions';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent, url }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const today = todayInTimezone(locals.settings.timezone);
  const currentMonth = today.slice(0, 7);

  const horizonParam = Number.parseInt(url.searchParams.get('months') ?? '3', 10);
  const horizonMonths =
    horizonParam === 1 || horizonParam === 3 || horizonParam === 6 || horizonParam === 12
      ? horizonParam
      : 3;

  const { accounts } = await parent();
  const overview = getOwnerFinancialOverview(handle, ownerId, today, {
    horizonMonths,
    locale: locals.settings.locale,
    preloadedAccounts: accounts
  });

  const summary = getMonthSummary(
    handle,
    ownerId,
    currentMonth,
    overview.safeToSpend.spendableBalanceCents
  );

  // Coming up in the next 7 days (unpaid bills & subscriptions)
  const next7End = addDays(today, 7);
  const upcomingRaw = listOccurrencesInRange(handle, ownerId, today, next7End, today)
    .filter((o) => !o.isPaid && o.kind !== 'income')
    .slice(0, 4);

  const enrichedRules = listEnrichedRecurringRules(handle, ownerId, today);
  const ruleMeta = new Map(enrichedRules.map((r) => [r.id, r]));

  const comingUp = upcomingRaw.map((occ) => {
    const rule = ruleMeta.get(occ.ruleId);
    const daysLeft = diffDays(occ.effectiveDueDate, today);
    let subtitle = rule
      ? rule.frequency[0]!.toUpperCase() + rule.frequency.slice(1)
      : 'Upcoming';
    if (rule?.cancelByDate && diffDays(rule.cancelByDate, today) >= 0 && diffDays(rule.cancelByDate, today) <= 10) {
      subtitle = `Cancel by ${rule.cancelByDate}`;
    } else if (daysLeft === 0) {
      subtitle = 'Due today';
    } else if (daysLeft === 1) {
      subtitle = 'Renews tomorrow';
    }
    return {
      ruleId: occ.ruleId,
      name: occ.ruleName,
      originalDueDate: occ.originalDueDate,
      dueDate: occ.effectiveDueDate,
      amountCents: occ.amountCents,
      subtitle,
      cancelByDate: rule?.cancelByDate ?? null
    };
  });

  const settingsRow = handle.db
    .select({ notifyBillReminders: userSettings.notifyBillReminders })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  // Category limits: quiet until >= 80% so Home stays calm
  const activeLimitAlerts = getCategoryLimitsForMonth(handle, ownerId, currentMonth).filter(
    (l) => l.status !== 'quiet'
  );

  const weeklyCheckin = getWeeklyCheckinData(handle, ownerId, today, accounts);

  return {
    today,
    currentMonth,
    horizonMonths,
    summary,
    safeToSpend: overview.safeToSpend,
    forecast: overview.forecast,
    lowPoint: overview.lowPoint,
    activeLimitAlerts,
    weeklyCheckin,
    topGoals: overview.goals.slice(0, 3),
    comingUp,
    remindBeforeBills: settingsRow?.notifyBillReminders ?? true
  };
};

export const actions: Actions = {
  toggleReminders: async ({ request, locals }) => {
    const formData = await request.formData();
    const enabled = formData.get('enabled') === 'true';
    getDb()
      .update(userSettings)
      .set({ notifyBillReminders: enabled, updatedAt: Date.now() })
      .where(eq(userSettings.ownerId, locals.user!.id))
      .run();
    return { ok: true };
  }
};
