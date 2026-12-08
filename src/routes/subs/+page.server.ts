import { fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { parseMoneyToCents } from '#lib/domain/money';
import { normalizeToMonthlyAndYearlyCents } from '#lib/domain/recurrence';
import { getDb, getDbHandle } from '#lib/server/db';
import { userSettings } from '#lib/server/db/schema';
import { getSpottedSubscriptionsForOwner } from '#lib/server/queries/planning';
import {
  acknowledgePriceChange,
  createRecurringRule,
  deleteRecurringRule,
  listEnrichedRecurringRules,
  listPriceHistory,
  updateRecurringRule
} from '#lib/server/queries/recurring';
import type { Actions, PageServerLoad } from './$types';

const RuleSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(100),
  kind: z.enum(['subscription', 'bill', 'income']),
  isMainPayday: z.boolean().default(false),
  amount: z.string().min(1, 'Enter an amount.'),
  frequency: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
  anchorDate: z.string().refine(isValidIsoDate, 'Enter a valid start date.'),
  trackFromDate: z.string().refine(isValidIsoDate, 'Enter a valid track-from date.').optional(),
  endDate: z.string().optional(),
  accountId: z.string().min(1, 'Select an account.'),
  categoryId: z.string().optional(),
  status: z.enum(['active', 'trial', 'paused', 'cancelled']).default('active'),
  trialEndsOn: z.string().optional(),
  cancelByDate: z.string().optional(),
  autoPost: z.boolean().default(false),
  notes: z.string().max(500).optional()
});

export const load: PageServerLoad = ({ locals }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);

  const rules = listEnrichedRecurringRules(handle, ownerId, today);
  const settingsRow = handle.db
    .select({
      remindBeforeDays: userSettings.remindBeforeDays,
      notifyBillReminders: userSettings.notifyBillReminders,
      notifyPriceChanges: userSettings.notifyPriceChanges,
      notifyEmailEnabled: userSettings.notifyEmailEnabled
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const activeExpenses = rules.filter(
    (r) => r.kind !== 'income' && (r.status === 'active' || r.status === 'trial')
  );
  let monthlyTotalCents = 0;
  let yearlyTotalCents = 0;
  for (const r of activeExpenses) {
    const norm = normalizeToMonthlyAndYearlyCents(r.amountCents, r.frequency);
    monthlyTotalCents += norm.monthlyCents;
    yearlyTotalCents += norm.yearlyCents;
  }

  // Build price history lookup for each rule (small table, fast)
  const historyByRule: Record<
    string,
    Array<{ id: string; oldAmountCents: number; newAmountCents: number; effectiveDate: string; acknowledgedAt: number | null }>
  > = {};
  for (const r of rules) {
    const hist = listPriceHistory(handle, ownerId, r.id);
    if (hist.length > 0) {
      historyByRule[r.id] = hist.map((h) => ({
        id: h.id,
        oldAmountCents: h.oldAmountCents,
        newAmountCents: h.newAmountCents,
        effectiveDate: h.effectiveDate,
        acknowledgedAt: h.acknowledgedAt
      }));
    }
  }

  const spottedSubscriptions = getSpottedSubscriptionsForOwner(handle, ownerId, today);

  return {
    today,
    rules,
    spottedSubscriptions,
    historyByRule,
    stats: {
      activeCount: activeExpenses.length,
      monthlyTotalCents,
      yearlyTotalCents
    },
    reminders: settingsRow ?? {
      remindBeforeDays: 2,
      notifyBillReminders: true,
      notifyPriceChanges: true,
      notifyEmailEnabled: false
    }
  };
};

export const actions: Actions = {
  createRule: async ({ request, locals }) => {
    const formData = await request.formData();
    const parsed = RuleSchema.safeParse({
      name: String(formData.get('name') ?? ''),
      kind: String(formData.get('kind') ?? 'subscription'),
      isMainPayday: formData.get('isMainPayday') === 'true',
      amount: String(formData.get('amount') ?? ''),
      frequency: String(formData.get('frequency') ?? 'monthly'),
      anchorDate: String(formData.get('anchorDate') ?? ''),
      trackFromDate: String(formData.get('trackFromDate') ?? '').trim() || undefined,
      endDate: String(formData.get('endDate') ?? '').trim() || undefined,
      accountId: String(formData.get('accountId') ?? ''),
      categoryId: String(formData.get('categoryId') ?? '').trim() || undefined,
      status: String(formData.get('status') ?? 'active'),
      trialEndsOn: String(formData.get('trialEndsOn') ?? '').trim() || undefined,
      cancelByDate: String(formData.get('cancelByDate') ?? '').trim() || undefined,
      autoPost: formData.get('autoPost') === 'true',
      notes: String(formData.get('notes') ?? '').trim() || undefined
    });

    if (!parsed.success) {
      return fail(400, { ruleError: parsed.error.issues[0]?.message ?? 'Invalid recurring item.' });
    }

    const cents = parseMoneyToCents(parsed.data.amount);
    if (cents === null || cents <= 0) {
      return fail(400, { ruleError: 'Enter a valid amount greater than zero.' });
    }

    const today = todayInTimezone(locals.settings.timezone);
    createRecurringRule(getDbHandle(), locals.user!.id, {
      ...parsed.data,
      amountCents: cents,
      trackFromDate: parsed.data.trackFromDate ?? today,
      endDate: parsed.data.endDate ?? null,
      categoryId: parsed.data.categoryId ?? null,
      trialEndsOn: parsed.data.trialEndsOn ?? null,
      cancelByDate: parsed.data.cancelByDate ?? null,
      notes: parsed.data.notes ?? null
    });

    return { saved: true };
  },

  updateRule: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    const parsed = RuleSchema.safeParse({
      name: String(formData.get('name') ?? ''),
      kind: String(formData.get('kind') ?? 'subscription'),
      isMainPayday: formData.get('isMainPayday') === 'true',
      amount: String(formData.get('amount') ?? ''),
      frequency: String(formData.get('frequency') ?? 'monthly'),
      anchorDate: String(formData.get('anchorDate') ?? ''),
      trackFromDate: String(formData.get('trackFromDate') ?? '').trim() || undefined,
      endDate: String(formData.get('endDate') ?? '').trim() || undefined,
      accountId: String(formData.get('accountId') ?? ''),
      categoryId: String(formData.get('categoryId') ?? '').trim() || undefined,
      status: String(formData.get('status') ?? 'active'),
      trialEndsOn: String(formData.get('trialEndsOn') ?? '').trim() || undefined,
      cancelByDate: String(formData.get('cancelByDate') ?? '').trim() || undefined,
      autoPost: formData.get('autoPost') === 'true',
      notes: String(formData.get('notes') ?? '').trim() || undefined
    });

    if (!id || !parsed.success) {
      return fail(400, { ruleError: 'Invalid recurring update.' });
    }

    const cents = parseMoneyToCents(parsed.data.amount);
    if (cents === null || cents <= 0) {
      return fail(400, { ruleError: 'Enter a valid amount greater than zero.' });
    }

    const today = todayInTimezone(locals.settings.timezone);
    updateRecurringRule(
      getDbHandle(),
      locals.user!.id,
      id,
      {
        ...parsed.data,
        amountCents: cents,
        endDate: parsed.data.endDate ?? null,
        categoryId: parsed.data.categoryId ?? null,
        trialEndsOn: parsed.data.trialEndsOn ?? null,
        cancelByDate: parsed.data.cancelByDate ?? null,
        notes: parsed.data.notes ?? null
      },
      today
    );

    return { saved: true };
  },

  deleteRule: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    if (!id) return fail(400, { ruleError: 'Missing ID.' });
    deleteRecurringRule(getDbHandle(), locals.user!.id, id);
    return { deleted: true };
  },

  ackPrice: async ({ request, locals }) => {
    const formData = await request.formData();
    const historyId = String(formData.get('historyId') ?? '');
    if (historyId) {
      acknowledgePriceChange(getDbHandle(), locals.user!.id, historyId);
    }
    return { acked: true };
  },

  saveReminders: async ({ request, locals }) => {
    const formData = await request.formData();
    const notifyBillReminders = formData.get('notifyBillReminders') === 'true';
    const notifyPriceChanges = formData.get('notifyPriceChanges') === 'true';
    const notifyEmailEnabled = formData.get('notifyEmailEnabled') === 'true';

    getDb()
      .update(userSettings)
      .set({
        notifyBillReminders,
        notifyPriceChanges,
        notifyEmailEnabled,
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, locals.user!.id))
      .run();

    return { remindersSaved: true };
  }
};
