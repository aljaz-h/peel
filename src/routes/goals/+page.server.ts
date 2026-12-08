import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { parseMoneyToCents } from '#lib/domain/money';
import { getDbHandle } from '#lib/server/db';
import {
  createGoal,
  deleteGoal,
  listGoalsWithDetails,
  recordGoalContribution,
  updateGoal
} from '#lib/server/queries/goals';
import { getOwnerPaydayWindow } from '#lib/server/queries/recurring';
import type { Actions, PageServerLoad } from './$types';

const GoalSchema = z.object({
  name: z.string().trim().min(1, 'Enter a goal name.').max(100),
  accountId: z.string().min(1, 'Select an account.'),
  target: z.string().min(1, 'Enter a target amount.'),
  monthly: z.string().default('0'),
  targetDate: z.string().optional(),
  initialSaved: z.string().optional()
});

export const load: PageServerLoad = ({ locals }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const today = todayInTimezone(locals.settings.timezone);
  const payday = getOwnerPaydayWindow(handle, ownerId, today);
  const goals = listGoalsWithDetails(handle, ownerId, payday.lastPaydayDate);

  return { today, goals };
};

export const actions: Actions = {
  createGoal: async ({ request, locals }) => {
    const formData = await request.formData();
    const parsed = GoalSchema.safeParse({
      name: String(formData.get('name') ?? ''),
      accountId: String(formData.get('accountId') ?? ''),
      target: String(formData.get('target') ?? ''),
      monthly: String(formData.get('monthly') ?? '0'),
      targetDate: String(formData.get('targetDate') ?? '').trim() || undefined,
      initialSaved: String(formData.get('initialSaved') ?? '0')
    });

    if (!parsed.success) {
      return fail(400, { goalError: parsed.error.issues[0]?.message ?? 'Invalid goal.' });
    }

    const targetCents = parseMoneyToCents(parsed.data.target);
    const monthlyCents = parseMoneyToCents(parsed.data.monthly || '0');
    const initialCents = parseMoneyToCents(parsed.data.initialSaved || '0');

    if (targetCents === null || targetCents <= 0) {
      return fail(400, { goalError: 'Target must be greater than zero.' });
    }
    if (monthlyCents === null || monthlyCents < 0) {
      return fail(400, { goalError: 'Monthly plan cannot be negative.' });
    }
    if (initialCents === null || initialCents < 0) {
      return fail(400, { goalError: 'Starting saved amount cannot be negative.' });
    }

    const today = todayInTimezone(locals.settings.timezone);
    createGoal(getDbHandle(), locals.user!.id, {
      name: parsed.data.name,
      accountId: parsed.data.accountId,
      targetCents,
      monthlyContributionCents: monthlyCents,
      targetDate:
        parsed.data.targetDate && isValidIsoDate(parsed.data.targetDate)
          ? parsed.data.targetDate
          : null,
      initialSavedCents: initialCents,
      initialDate: today
    });

    return { goalSaved: true };
  },

  updateGoal: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    const parsed = GoalSchema.safeParse({
      name: String(formData.get('name') ?? ''),
      accountId: String(formData.get('accountId') ?? ''),
      target: String(formData.get('target') ?? ''),
      monthly: String(formData.get('monthly') ?? '0'),
      targetDate: String(formData.get('targetDate') ?? '').trim() || undefined
    });

    if (!id || !parsed.success) {
      return fail(400, { goalError: 'Invalid goal update.' });
    }

    const targetCents = parseMoneyToCents(parsed.data.target);
    const monthlyCents = parseMoneyToCents(parsed.data.monthly || '0');
    if (targetCents === null || targetCents <= 0 || monthlyCents === null || monthlyCents < 0) {
      return fail(400, { goalError: 'Check your target and monthly amounts.' });
    }

    updateGoal(getDbHandle(), locals.user!.id, id, {
      name: parsed.data.name,
      accountId: parsed.data.accountId,
      targetCents,
      monthlyContributionCents: monthlyCents,
      targetDate:
        parsed.data.targetDate && isValidIsoDate(parsed.data.targetDate)
          ? parsed.data.targetDate
          : null
    });

    return { goalSaved: true };
  },

  contribute: async ({ request, locals }) => {
    const formData = await request.formData();
    const goalId = String(formData.get('goalId') ?? '');
    const direction = String(formData.get('direction') ?? 'deposit');
    const amountRaw = String(formData.get('amount') ?? '');
    const sourceAccountId = String(formData.get('sourceAccountId') ?? '').trim() || null;
    const note = String(formData.get('note') ?? '').trim() || null;

    const absCents = parseMoneyToCents(amountRaw);
    if (!goalId || absCents === null || absCents <= 0) {
      return fail(400, { contribError: 'Enter an amount greater than zero.' });
    }

    const signedAmountCents = direction === 'withdraw' ? -absCents : absCents;
    const today = todayInTimezone(locals.settings.timezone);

    try {
      const res = recordGoalContribution(getDbHandle(), locals.user!.id, {
        goalId,
        signedAmountCents,
        date: today,
        sourceAccountId,
        note
      });
      return { contributed: true, justCompleted: res.justCompleted };
    } catch (err) {
      if (err instanceof Error && err.message === 'INSUFFICIENT_GOAL_BALANCE') {
        return fail(400, { contribError: 'Cannot withdraw more than currently saved in this goal.' });
      }
      return fail(400, { contribError: 'Could not update goal balance.' });
    }
  },

  deleteGoal: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    if (!id) return fail(400, { goalError: 'Missing ID.' });
    deleteGoal(getDbHandle(), locals.user!.id, id);
    return { deleted: true };
  }
};
