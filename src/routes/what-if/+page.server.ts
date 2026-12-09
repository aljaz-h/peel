import { fail } from '@sveltejs/kit';
import { addMonthsAnchored, todayInTimezone } from '#lib/domain/dates';
import { parseMoneyToCents, splitCentsEvenly } from '#lib/domain/money';
import { normalizeToMonthlyAndYearlyCents } from '#lib/domain/recurrence';
import { getDbHandle } from '#lib/server/db';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import { recordGoalContribution } from '#lib/server/queries/goals';
import {
  cancelRecurringRule,
  createRecurringRule,
  listEnrichedRecurringRules
} from '#lib/server/queries/recurring';
import { createTransaction } from '#lib/server/queries/transactions';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, parent }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const { accounts } = await parent();

  const overview = getOwnerFinancialOverview(handle, ownerId, today, {
    horizonMonths: 1,
    preloadedAccounts: accounts
  });

  const activeSubs = listEnrichedRecurringRules(handle, ownerId, today)
    .filter((r) => r.kind !== 'income' && (r.status === 'active' || r.status === 'trial'))
    .map((r) => {
      const norm = normalizeToMonthlyAndYearlyCents(r.amountCents, r.frequency);
      const unpaidBeforePaydayCents = overview.safeToSpend.unpaidBills
        .filter((b) => b.ruleId === r.id)
        .reduce((sum, b) => sum + b.amountCents, 0);
      return {
        id: r.id,
        name: r.name,
        monthlyCents: norm.monthlyCents,
        yearlyCents: norm.yearlyCents,
        unpaidBeforePaydayCents
      };
    });

  // Build a compact before-payday balance series (today -> bill dates -> payday)
  const billsByDate = new Map<string, number>();
  for (const b of overview.safeToSpend.unpaidBills) {
    billsByDate.set(b.effectiveDueDate, (billsByDate.get(b.effectiveDueDate) ?? 0) + b.amountCents);
  }
  const nextPayday = overview.safeToSpend.payday.nextPaydayDate;
  const sortedBillDates = [...billsByDate.keys()]
    .filter((d) => d >= today && d <= nextPayday)
    .sort();

  let runningCents = overview.safeToSpend.spendableBalanceCents;
  const paydaySeries: Array<{ date: string; balanceCents: number }> = [
    { date: today, balanceCents: runningCents }
  ];
  for (const d of sortedBillDates) {
    runningCents -= billsByDate.get(d) ?? 0;
    if (d === today) {
      paydaySeries[0] = { date: today, balanceCents: runningCents };
    } else {
      paydaySeries.push({ date: d, balanceCents: runningCents });
    }
  }
  if (paydaySeries[paydaySeries.length - 1]?.date !== nextPayday) {
    paydaySeries.push({ date: nextPayday, balanceCents: runningCents });
  }

  return {
    today,
    nextPaydayDate: nextPayday,
    safeToSpendCents: overview.safeToSpend.safeToSpendCents,
    paydaySeries,
    goals: overview.goals.filter((g) => g.savedCents > 0),
    activeSubs
  };
};

export const actions: Actions = {
  applyBuy: async ({ request, locals }) => {
    const formData = await request.formData();
    const name = String(formData.get('name') ?? '').trim();
    const priceCents = parseMoneyToCents(String(formData.get('price') ?? ''));
    const spreadMonths = Number.parseInt(String(formData.get('spreadMonths') ?? '1'), 10);
    const goalId = String(formData.get('goalId') ?? '').trim() || null;
    const accountId = String(formData.get('accountId') ?? '').trim();

    if (!name || priceCents === null || priceCents <= 0 || !accountId) {
      return fail(400, { applyError: 'Enter a valid item name, price, and account.' });
    }

    const handle = getDbHandle();
    const ownerId = locals.user!.id;
    const today = todayInTimezone(locals.settings.timezone);

    let netOutOfPocket = priceCents;
    if (goalId) {
      const overview = getOwnerFinancialOverview(handle, ownerId, today, { horizonMonths: 1 });
      const goal = overview.goals.find((g) => g.id === goalId);
      if (goal && goal.savedCents > 0) {
        const withdraw = Math.min(goal.savedCents, priceCents);
        recordGoalContribution(handle, ownerId, {
          goalId: goal.id,
          signedAmountCents: -withdraw,
          date: today,
          sourceAccountId: accountId,
          note: `Used for ${name}`
        });
        netOutOfPocket = Math.max(0, priceCents - withdraw);
      }
    }

    if (spreadMonths > 1 && netOutOfPocket > 0) {
      const monthly = splitCentsEvenly(netOutOfPocket, spreadMonths)[0]!;
      const endDate = addMonthsAnchored(today, spreadMonths - 1);
      const ruleId = createRecurringRule(handle, ownerId, {
        name: `${name} (${spreadMonths} mo plan)`,
        kind: 'bill',
        amountCents: monthly,
        frequency: 'monthly',
        anchorDate: today,
        trackFromDate: today,
        endDate,
        accountId
      });
      // Log first month's payment linked to the rule so it is not double-counted
      createTransaction(handle, ownerId, {
        type: 'expense',
        amountCents: monthly,
        date: today,
        description: `${name} (1/${spreadMonths})`,
        accountId,
        recurringRuleId: ruleId,
        recurringDueDate: today
      });
    } else if (priceCents > 0) {
      createTransaction(handle, ownerId, {
        type: 'expense',
        amountCents: priceCents,
        date: today,
        description: name,
        accountId
      });
    }

    return { applied: `Applied plan for ${name}` };
  },

  applyCancelSub: async ({ request, locals }) => {
    const formData = await request.formData();
    const ruleId = String(formData.get('ruleId') ?? '').trim();
    if (!ruleId) return fail(400, { applyError: 'Select a subscription.' });
    cancelRecurringRule(getDbHandle(), locals.user!.id, ruleId);
    return { applied: 'Subscription marked cancelled' };
  },

  applyEarnMore: async ({ request, locals }) => {
    const formData = await request.formData();
    const name = String(formData.get('name') ?? '').trim();
    const amountCents = parseMoneyToCents(String(formData.get('amount') ?? ''));
    const recurringMonthly = formData.get('recurringMonthly') === 'true';
    const accountId = String(formData.get('accountId') ?? '').trim();

    if (!name || amountCents === null || amountCents <= 0 || !accountId) {
      return fail(400, { applyError: 'Enter valid income details.' });
    }

    const handle = getDbHandle();
    const ownerId = locals.user!.id;
    const today = todayInTimezone(locals.settings.timezone);

    if (recurringMonthly) {
      createRecurringRule(handle, ownerId, {
        name,
        kind: 'income',
        amountCents,
        frequency: 'monthly',
        anchorDate: today,
        trackFromDate: today,
        accountId
      });
    } else {
      createTransaction(handle, ownerId, {
        type: 'income',
        amountCents,
        date: today,
        description: name,
        accountId
      });
    }

    return { applied: `Added ${name}` };
  }
};
