import { eq } from 'drizzle-orm';
import { addDays, diffDays, todayInTimezone } from '#lib/domain/dates';
import {
  gridToWidgetList,
  normalizeDesktopGrid,
  parseStoredDesktopGrid
} from '#lib/domain/home-grid';
import {
  normalizeHomeLayout,
  parseStoredHomeLayout,
  type WidgetId
} from '#lib/domain/home-widgets';
import { getDb, getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import { getNoSpendStreakForOwner, getWeeklyCheckinData } from '#lib/server/queries/checkins';
import { listDebtSnapshots } from '#lib/server/queries/debts';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import { getCategoryLimitsForMonth } from '#lib/server/queries/planning';
import { listEnrichedRecurringRules, listOccurrencesInRange } from '#lib/server/queries/recurring';
import { getMonthSummary, listTransactionsPage } from '#lib/server/queries/transactions';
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
    if (
      rule?.cancelByDate &&
      diffDays(rule.cancelByDate, today) >= 0 &&
      diffDays(rule.cancelByDate, today) <= 10
    ) {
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
    .select({
      notifyBillReminders: userSettings.notifyBillReminders,
      weeklyCheckinEnabled: userSettings.weeklyCheckinEnabled,
      showNoSpendStreaks: userSettings.showNoSpendStreaks,
      homeLayoutDesktop: userSettings.homeLayoutDesktop,
      homeLayoutMobile: userSettings.homeLayoutMobile
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const enabledFeatures = {
    weeklyCheckin: settingsRow?.weeklyCheckinEnabled ?? false,
    noSpendStreaks: settingsRow?.showNoSpendStreaks ?? false
  };

  const storedDesktopGrid = parseStoredDesktopGrid(settingsRow?.homeLayoutDesktop);
  const storedMobile = parseStoredHomeLayout(settingsRow?.homeLayoutMobile);
  const isCustomDesktop = storedDesktopGrid !== null;
  const isCustomMobile = storedMobile !== null;
  const homeGridDesktop = normalizeDesktopGrid(storedDesktopGrid, enabledFeatures);
  const homeLayoutDesktop = gridToWidgetList(homeGridDesktop, enabledFeatures);
  const homeLayoutMobile = normalizeHomeLayout(storedMobile, enabledFeatures);

  const isWidgetEnabledAnywhere = (id: WidgetId) =>
    homeGridDesktop.items.some((w) => w.id === id && w.visible) ||
    homeLayoutMobile.some((w) => w.id === id && w.visible);

  // Category limits: quiet until >= 80% so Home stays calm
  const activeLimitAlerts = getCategoryLimitsForMonth(handle, ownerId, currentMonth).filter(
    (l) => l.status !== 'quiet'
  );

  const weeklyCheckin = getWeeklyCheckinData(handle, ownerId, today, accounts);

  // Zero-cost derived summaries from already-loaded accounts & rules
  const spendableCents = accounts
    .filter((a) => a.isSpendable)
    .reduce((sum, a) => sum + a.balanceCents, 0);
  const savingsCents = accounts
    .filter((a) => !a.isSpendable)
    .reduce((sum, a) => sum + a.balanceCents, 0);
  const netWorthSummary = {
    totalCents: spendableCents + savingsCents,
    spendableCents,
    savingsCents,
    accountCount: accounts.length
  };

  let monthlySubsCents = 0;
  let activeSubsCount = 0;
  for (const r of enrichedRules) {
    if (r.kind === 'income' || r.status === 'cancelled' || r.status === 'paused') continue;
    activeSubsCount++;
    if (r.frequency === 'monthly') monthlySubsCents += r.amountCents;
    else if (r.frequency === 'weekly') monthlySubsCents += Math.round((r.amountCents * 52) / 12);
    else if (r.frequency === 'biweekly') monthlySubsCents += Math.round((r.amountCents * 26) / 12);
    else if (r.frequency === 'quarterly') monthlySubsCents += Math.round(r.amountCents / 3);
    else if (r.frequency === 'yearly') monthlySubsCents += Math.round(r.amountCents / 12);
  }
  const subscriptionsSummary = {
    monthlyCents: monthlySubsCents,
    yearlyCents: monthlySubsCents * 12,
    activeCount: activeSubsCount
  };

  // Optional widget queries: only run if enabled so default 500k Home stays fast (< 250ms)
  const recentTransactions = isWidgetEnabledAnywhere('recent-transactions')
    ? listTransactionsPage(handle, ownerId, { limit: isCustomDesktop ? 8 : 5 }).items
    : [];

  const noSpendStreak =
    enabledFeatures.noSpendStreaks && isWidgetEnabledAnywhere('no-spend-streak')
      ? getNoSpendStreakForOwner(handle, ownerId, today)
      : null;

  let owedSummary = { owedToMeCents: 0, iOweCents: 0, openCount: 0 };
  if (isWidgetEnabledAnywhere('owed-owing')) {
    const debts = listDebtSnapshots(handle, ownerId).filter((d) => d.settledAt === null);
    owedSummary = {
      owedToMeCents: debts
        .filter((d) => d.direction === 'owed_to_me')
        .reduce((s, d) => s + Math.max(0, d.amountCents - d.paidCents), 0),
      iOweCents: debts
        .filter((d) => d.direction === 'i_owe')
        .reduce((s, d) => s + Math.max(0, d.amountCents - d.paidCents), 0),
      openCount: debts.length
    };
  }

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
    topGoals: overview.goals.slice(0, isCustomDesktop ? 6 : 3),
    comingUp,
    remindBeforeBills: settingsRow?.notifyBillReminders ?? true,
    enabledFeatures,
    isCustomDesktop,
    isCustomMobile,
    homeGridDesktop,
    homeLayoutDesktop,
    homeLayoutMobile,
    netWorthSummary,
    subscriptionsSummary,
    recentTransactions,
    noSpendStreak,
    owedSummary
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
