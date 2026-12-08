import { eq } from 'drizzle-orm';
import { buildForecastSeries, type ForecastPoint } from '#lib/domain/forecast';
import { computeLowPointAnalysis, type LowPointResult } from '#lib/domain/planning';
import {
  computeSafeToSpend,
  type SafeToSpendBreakdown
} from '#lib/domain/safe-to-spend';
import type { DatabaseHandle } from '../db';
import { userSettings } from '../db/schema';
import type { AccountWithBalance } from './accounts';
import { listAccountsWithBalances } from './accounts';
import { listDebtSnapshots } from './debts';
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
  lowPoint: LowPointResult;
  comfortCents: number;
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

  // Load all non-deleted paid recurring occurrences (uses partial index idx_tx_owner_recurring_occ)
  // so historical overdue checks never treat an older paid bill as unpaid.
  const paidMap = getPaidOccurrenceMap(handle, ownerId);

  const goals = listGoalsWithDetails(handle, ownerId, payday.lastPaydayDate);
  const openDebts = listDebtSnapshots(handle, ownerId);

  const safeToSpend = computeSafeToSpend({
    today,
    accounts,
    rules,
    overrides,
    paidMap,
    goals,
    debts: openDebts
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

  const settingsRow = handle.db
    .select({
      comfortCents: userSettings.comfortCents,
      lowPointDismissedKey: userSettings.lowPointDismissedKey
    })
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();
  const comfortCents = settingsRow?.comfortCents ?? 5000;
  const lowPointDismissedKey = settingsRow?.lowPointDismissedKey ?? null;

  const lowPoint = computeLowPointAnalysis({
    today,
    startingAvailableCents,
    horizonDays: Math.max(90, horizonMonths * 31),
    payday: safeToSpend.payday,
    rules,
    overrides,
    paidMap,
    goals,
    comfortCents,
    dismissedKey: lowPointDismissedKey
  });

  return {
    safeToSpend,
    forecast,
    goals,
    lowPoint,
    comfortCents
  };
}
