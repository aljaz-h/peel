import { addDays, addMonthsAnchored } from '#lib/domain/dates';
import { buildForecastSeries, type ForecastPoint } from '#lib/domain/forecast';
import {
  computeSafeToSpend,
  type SafeToSpendBreakdown
} from '#lib/domain/safe-to-spend';
import type { DatabaseHandle } from '../db';
import type { AccountWithBalance } from './accounts';
import { listAccountsWithBalances } from './accounts';
import { listGoalsWithDetails, type GoalWithDetails } from './goals';
import {
  getOwnerPaydayWindow,
  getPaidOccurrenceMap,
  listOverrides,
  listRecurringRuleSpecs
} from './recurring';

export interface OwnerFinancialOverview {
  safeToSpend: SafeToSpendBreakdown;
  forecast: ForecastPoint[];
  goals: GoalWithDetails[];
}

export function getOwnerFinancialOverview(
  handle: DatabaseHandle,
  ownerId: string,
  today: string,
  options?: {
    horizonMonths?: number;
    locale?: string;
    preloadedAccounts?: AccountWithBalance[];
  }
): OwnerFinancialOverview {
  const accounts = options?.preloadedAccounts ?? listAccountsWithBalances(handle, ownerId, false);
  const rules = listRecurringRuleSpecs(handle, ownerId);
  const overrides = listOverrides(handle, ownerId);
  const payday = getOwnerPaydayWindow(handle, ownerId, today);
  const horizonMonths = options?.horizonMonths ?? 3;

  const paidMap = getPaidOccurrenceMap(
    handle,
    ownerId,
    addDays(payday.lastPaydayDate, -45),
    addMonthsAnchored(today, horizonMonths + 1)
  );

  const goals = listGoalsWithDetails(handle, ownerId, payday.lastPaydayDate);

  const safeToSpend = computeSafeToSpend({
    today,
    accounts,
    rules,
    overrides,
    paidMap,
    goals
  });

  const startingAvailableCents =
    safeToSpend.spendableBalanceCents - safeToSpend.reservedGoalSavingsCents;

  const forecast = buildForecastSeries({
    today,
    startingAvailableCents,
    horizonMonths,
    rules,
    overrides,
    paidMap,
    goals,
    locale: options?.locale
  });

  return {
    safeToSpend,
    forecast,
    goals
  };
}
