import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getCurrencyOption, SUPPORTED_CURRENCIES } from '#lib/config';
import { isValidIsoDate } from '#lib/domain/dates';
import type { DatabaseHandle } from '../db';
import {
  accounts,
  categories,
  debtPayments,
  debts,
  dismissedSubscriptionSuggestions,
  favorites,
  goalContributions,
  goals,
  notificationPreferences,
  recurringOccurrenceOverrides,
  recurringPriceHistory,
  recurringRules,
  transactionReceipts,
  transactions,
  transactionSplits,
  userSettings
} from '../db/schema';

const allowedCurrencies = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));

const BackupSettingsSchema = z.object({
  currencyCode: z.string().refine((c) => allowedCurrencies.has(c)),
  locale: z.string().min(2).max(20),
  timezone: z.string().min(1).max(100),
  theme: z.enum(['dark', 'light', 'system']),
  blurAmounts: z.boolean(),
  remindBeforeDays: z.number().int().min(0).max(30).optional(),
  notifyBillReminders: z.boolean().optional(),
  notifyPriceChanges: z.boolean().optional(),
  notifyEmailEnabled: z.boolean().optional(),
  notifyEmailBackup: z.boolean().optional(),
  notifyWeeklySummary: z.boolean().optional(),
  autoBackupEnabled: z.boolean().optional(),
  autoBackupRetention: z.number().int().min(1).max(365).optional(),
  comfortCents: z.number().int().min(0).optional(),
  lowPointDismissedKey: z.string().nullable().optional(),
  weeklyCheckinEnabled: z.boolean().optional(),
  weeklyCheckinDay: z.number().int().min(0).max(6).optional(),
  lastCheckinWeekKey: z.string().nullable().optional(),
  showNoSpendStreaks: z.boolean().optional(),
  pushHideDetails: z.boolean().optional(),
  quietHoursEnabled: z.boolean().optional(),
  quietHoursStart: z.string().optional(),
  quietHoursEnd: z.string().optional(),
  dailyDigestEnabled: z.boolean().optional(),
  dailyDigestHour: z.number().int().min(0).max(23).optional(),
  calendarFeedHideAmounts: z.boolean().optional(),
  themePreset: z.enum(['peel', 'mono', 'amoled']).optional(),
  accentColor: z.enum(['lime', 'sky', 'amber', 'mint', 'coral']).optional(),
  layoutWidth: z.enum(['narrow', 'comfortable', 'wide', 'full']).optional(),
  homeLayoutDesktop: z.string().nullable().optional(),
  homeLayoutMobile: z.string().nullable().optional()
});

const BackupAccountSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(100),
  type: z.enum(['checking', 'card', 'cash', 'savings']),
  startingBalanceCents: z.number().int(),
  isSpendable: z.boolean(),
  sortOrder: z.number().int(),
  archivedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int()
});

const BackupCategorySchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(100),
  kind: z.enum(['expense', 'income']),
  icon: z.string().nullable(),
  monthlyLimitCents: z.number().int().positive().nullable().optional(),
  sortOrder: z.number().int(),
  archivedAt: z.number().int().nullable(),
  createdAt: z.number().int()
});

const BackupRecurringRuleSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(160),
  kind: z.enum(['subscription', 'bill', 'income']),
  isMainPayday: z.boolean(),
  amountCents: z.number().int().positive(),
  frequency: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
  anchorDate: z.string().refine(isValidIsoDate, 'Invalid YYYY-MM-DD anchorDate'),
  trackFromDate: z.string().refine(isValidIsoDate, 'Invalid YYYY-MM-DD trackFromDate').optional(),
  endDate: z.string().refine(isValidIsoDate, 'Invalid YYYY-MM-DD endDate').nullable(),
  categoryId: z.string().nullable(),
  accountId: z.string().min(1),
  status: z.enum(['active', 'trial', 'paused', 'cancelled']),
  trialEndsOn: z.string().refine(isValidIsoDate).nullable(),
  cancelByDate: z.string().refine(isValidIsoDate).nullable(),
  remindDaysBefore: z.number().int().nullable(),
  autoPost: z.boolean(),
  cushionEnabled: z.boolean().optional(),
  cushionStartedOn: z.string().refine(isValidIsoDate).nullable().optional(),
  notes: z.string().nullable(),
  deletedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int()
});

const BackupPriceHistorySchema = z.object({
  id: z.string().min(1).max(128),
  recurringRuleId: z.string().min(1),
  oldAmountCents: z.number().int().positive(),
  newAmountCents: z.number().int().positive(),
  effectiveDate: z.string().refine(isValidIsoDate),
  acknowledgedAt: z.number().int().nullable(),
  createdAt: z.number().int()
});

const BackupOverrideSchema = z.object({
  id: z.string().min(1).max(128),
  recurringRuleId: z.string().min(1),
  originalDueDate: z.string().refine(isValidIsoDate),
  action: z.enum(['skip', 'reschedule']),
  rescheduledDate: z.string().refine(isValidIsoDate).nullable(),
  note: z.string().nullable(),
  createdAt: z.number().int()
});

const BackupTransactionSchema = z
  .object({
    id: z.string().min(1).max(128),
    clientId: z.string().nullable(),
    type: z.enum(['expense', 'income', 'transfer', 'adjustment']),
    signedAmountCents: z.number().int(),
    transferGroupId: z.string().nullable(),
    date: z.string().refine(isValidIsoDate, 'Invalid YYYY-MM-DD date'),
    description: z.string().min(1).max(500),
    categoryId: z.string().nullable(),
    accountId: z.string().min(1),
    recurringRuleId: z.string().nullable().optional(),
    recurringDueDate: z.string().refine(isValidIsoDate).nullable().optional(),
    importHash: z.string().nullable(),
    notes: z.string().nullable(),
    deletedAt: z.number().int().nullable(),
    createdAt: z.number().int(),
    updatedAt: z.number().int()
  })
  .refine(
    (t) =>
      (t.type === 'expense' && t.signedAmountCents < 0) ||
      (t.type === 'income' && t.signedAmountCents > 0) ||
      (t.type === 'transfer' && t.signedAmountCents !== 0) ||
      (t.type === 'adjustment' && t.signedAmountCents !== 0),
    'Transaction sign does not match type'
  );

const BackupFavoriteSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  type: z.enum(['expense', 'income']),
  amountCents: z.number().int().positive(),
  categoryId: z.string().nullable(),
  accountId: z.string().min(1),
  notes: z.string().nullable(),
  sortOrder: z.number().int(),
  createdAt: z.number().int(),
  updatedAt: z.number().int()
});

const BackupGoalSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  accountId: z.string().min(1),
  targetCents: z.number().int().positive(),
  savedCents: z.number().int().min(0),
  monthlyContributionCents: z.number().int().min(0),
  contributionDay: z.number().int().min(1).max(31).nullable(),
  targetDate: z.string().refine(isValidIsoDate).nullable(),
  sortOrder: z.number().int(),
  completedAt: z.number().int().nullable(),
  deletedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int()
});

const BackupGoalContributionSchema = z.object({
  id: z.string().min(1).max(128),
  goalId: z.string().min(1),
  amountCents: z.number().int().refine((n) => n !== 0),
  linkedTransactionId: z.string().nullable(),
  date: z.string().refine(isValidIsoDate),
  note: z.string().nullable(),
  createdAt: z.number().int()
});

const BackupDismissedSubSchema = z.object({
  id: z.string().min(1).max(128),
  normalizedName: z.string().min(1).max(200),
  dismissedAt: z.number().int()
});

const BackupTransactionSplitSchema = z.object({
  id: z.string().min(1).max(128),
  transactionId: z.string().min(1),
  categoryId: z.string().nullable(),
  amountCents: z.number().int().positive(),
  note: z.string().nullable(),
  sortOrder: z.number().int(),
  createdAt: z.number().int()
});

const BackupTransactionReceiptSchema = z.object({
  id: z.string().min(1).max(128),
  transactionId: z.string().min(1),
  fileName: z.string().regex(/^[a-f0-9-]{8,64}\.(jpg|png|webp)$/),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sizeBytes: z.number().int().positive(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  createdAt: z.number().int()
});

const BackupDebtSchema = z.object({
  id: z.string().min(1).max(128),
  direction: z.enum(['owed_to_me', 'i_owe']),
  personName: z.string().min(1).max(160),
  amountCents: z.number().int().positive(),
  paidCents: z.number().int().min(0),
  dueDate: z.string().refine(isValidIsoDate).nullable(),
  linkedRecurringRuleId: z.string().nullable().optional(),
  note: z.string().nullable(),
  settledAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int()
});

const BackupDebtPaymentSchema = z.object({
  id: z.string().min(1).max(128),
  debtId: z.string().min(1),
  amountCents: z.number().int().positive(),
  date: z.string().refine(isValidIsoDate),
  linkedTransactionId: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.number().int()
});

const BackupNotificationPrefSchema = z.object({
  eventType: z.enum([
    'bill_due',
    'bill_overdue',
    'price_change',
    'low_point',
    'category_limit',
    'goal_reached',
    'payday',
    'weekly_checkin',
    'backup_failed',
    'new_login'
  ]),
  inApp: z.boolean(),
  push: z.boolean(),
  email: z.boolean(),
  webhook: z.boolean()
});

export const PeelBackupSchema = z.object({
  format: z.enum(['peel-backup-v1', 'peel-backup-v2']),
  exportedAt: z.string(),
  settings: BackupSettingsSchema,
  accounts: z.array(BackupAccountSchema).min(1),
  categories: z.array(BackupCategorySchema),
  transactions: z.array(BackupTransactionSchema),
  recurringRules: z.array(BackupRecurringRuleSchema).optional(),
  recurringPriceHistory: z.array(BackupPriceHistorySchema).optional(),
  recurringOccurrenceOverrides: z.array(BackupOverrideSchema).optional(),
  goals: z.array(BackupGoalSchema).optional(),
  goalContributions: z.array(BackupGoalContributionSchema).optional(),
  favorites: z.array(BackupFavoriteSchema).optional(),
  dismissedSubscriptionSuggestions: z.array(BackupDismissedSubSchema).optional(),
  transactionSplits: z.array(BackupTransactionSplitSchema).optional(),
  transactionReceipts: z.array(BackupTransactionReceiptSchema).optional(),
  debts: z.array(BackupDebtSchema).optional(),
  debtPayments: z.array(BackupDebtPaymentSchema).optional(),
  notificationPreferences: z.array(BackupNotificationPrefSchema).optional()
});

export type PeelBackupPayload = z.infer<typeof PeelBackupSchema>;

export function exportOwnerBackup(handle: DatabaseHandle, ownerId: string): PeelBackupPayload {
  const settingsRow = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const currency = getCurrencyOption(settingsRow?.currencyCode ?? 'EUR');

  const ownerAccounts = handle.db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      startingBalanceCents: accounts.startingBalanceCents,
      isSpendable: accounts.isSpendable,
      sortOrder: accounts.sortOrder,
      archivedAt: accounts.archivedAt,
      createdAt: accounts.createdAt,
      updatedAt: accounts.updatedAt
    })
    .from(accounts)
    .where(eq(accounts.ownerId, ownerId))
    .all();

  const ownerCategories = handle.db
    .select({
      id: categories.id,
      name: categories.name,
      kind: categories.kind,
      icon: categories.icon,
      monthlyLimitCents: categories.monthlyLimitCents,
      sortOrder: categories.sortOrder,
      archivedAt: categories.archivedAt,
      createdAt: categories.createdAt
    })
    .from(categories)
    .where(eq(categories.ownerId, ownerId))
    .all();

  const ownerRecurringRules = handle.db
    .select({
      id: recurringRules.id,
      name: recurringRules.name,
      kind: recurringRules.kind,
      isMainPayday: recurringRules.isMainPayday,
      amountCents: recurringRules.amountCents,
      frequency: recurringRules.frequency,
      anchorDate: recurringRules.anchorDate,
      trackFromDate: recurringRules.trackFromDate,
      endDate: recurringRules.endDate,
      categoryId: recurringRules.categoryId,
      accountId: recurringRules.accountId,
      status: recurringRules.status,
      trialEndsOn: recurringRules.trialEndsOn,
      cancelByDate: recurringRules.cancelByDate,
      remindDaysBefore: recurringRules.remindDaysBefore,
      autoPost: recurringRules.autoPost,
      cushionEnabled: recurringRules.cushionEnabled,
      cushionStartedOn: recurringRules.cushionStartedOn,
      notes: recurringRules.notes,
      deletedAt: recurringRules.deletedAt,
      createdAt: recurringRules.createdAt,
      updatedAt: recurringRules.updatedAt
    })
    .from(recurringRules)
    .where(eq(recurringRules.ownerId, ownerId))
    .all();

  const ownerPriceHistory = handle.db
    .select({
      id: recurringPriceHistory.id,
      recurringRuleId: recurringPriceHistory.recurringRuleId,
      oldAmountCents: recurringPriceHistory.oldAmountCents,
      newAmountCents: recurringPriceHistory.newAmountCents,
      effectiveDate: recurringPriceHistory.effectiveDate,
      acknowledgedAt: recurringPriceHistory.acknowledgedAt,
      createdAt: recurringPriceHistory.createdAt
    })
    .from(recurringPriceHistory)
    .where(eq(recurringPriceHistory.ownerId, ownerId))
    .all();

  const ownerOverrides = handle.db
    .select({
      id: recurringOccurrenceOverrides.id,
      recurringRuleId: recurringOccurrenceOverrides.recurringRuleId,
      originalDueDate: recurringOccurrenceOverrides.originalDueDate,
      action: recurringOccurrenceOverrides.action,
      rescheduledDate: recurringOccurrenceOverrides.rescheduledDate,
      note: recurringOccurrenceOverrides.note,
      createdAt: recurringOccurrenceOverrides.createdAt
    })
    .from(recurringOccurrenceOverrides)
    .where(eq(recurringOccurrenceOverrides.ownerId, ownerId))
    .all();

  const ownerTransactions = handle.db
    .select({
      id: transactions.id,
      clientId: transactions.clientId,
      type: transactions.type,
      signedAmountCents: transactions.signedAmountCents,
      transferGroupId: transactions.transferGroupId,
      date: transactions.date,
      description: transactions.description,
      categoryId: transactions.categoryId,
      accountId: transactions.accountId,
      recurringRuleId: transactions.recurringRuleId,
      recurringDueDate: transactions.recurringDueDate,
      importHash: transactions.importHash,
      notes: transactions.notes,
      deletedAt: transactions.deletedAt,
      createdAt: transactions.createdAt,
      updatedAt: transactions.updatedAt
    })
    .from(transactions)
    .where(eq(transactions.ownerId, ownerId))
    .all();

  const ownerGoals = handle.db
    .select({
      id: goals.id,
      name: goals.name,
      accountId: goals.accountId,
      targetCents: goals.targetCents,
      savedCents: goals.savedCents,
      monthlyContributionCents: goals.monthlyContributionCents,
      contributionDay: goals.contributionDay,
      targetDate: goals.targetDate,
      sortOrder: goals.sortOrder,
      completedAt: goals.completedAt,
      deletedAt: goals.deletedAt,
      createdAt: goals.createdAt,
      updatedAt: goals.updatedAt
    })
    .from(goals)
    .where(eq(goals.ownerId, ownerId))
    .all();

  const ownerGoalContribs = handle.db
    .select({
      id: goalContributions.id,
      goalId: goalContributions.goalId,
      amountCents: goalContributions.amountCents,
      linkedTransactionId: goalContributions.linkedTransactionId,
      date: goalContributions.date,
      note: goalContributions.note,
      createdAt: goalContributions.createdAt
    })
    .from(goalContributions)
    .where(eq(goalContributions.ownerId, ownerId))
    .all();

  const ownerFavorites = handle.db
    .select({
      id: favorites.id,
      name: favorites.name,
      type: favorites.type,
      amountCents: favorites.amountCents,
      categoryId: favorites.categoryId,
      accountId: favorites.accountId,
      notes: favorites.notes,
      sortOrder: favorites.sortOrder,
      createdAt: favorites.createdAt,
      updatedAt: favorites.updatedAt
    })
    .from(favorites)
    .where(eq(favorites.ownerId, ownerId))
    .all();

  const ownerDismissedSubs = handle.db
    .select({
      id: dismissedSubscriptionSuggestions.id,
      normalizedName: dismissedSubscriptionSuggestions.normalizedName,
      dismissedAt: dismissedSubscriptionSuggestions.dismissedAt
    })
    .from(dismissedSubscriptionSuggestions)
    .where(eq(dismissedSubscriptionSuggestions.ownerId, ownerId))
    .all();

  const ownerSplits = handle.db
    .select({
      id: transactionSplits.id,
      transactionId: transactionSplits.transactionId,
      categoryId: transactionSplits.categoryId,
      amountCents: transactionSplits.amountCents,
      note: transactionSplits.note,
      sortOrder: transactionSplits.sortOrder,
      createdAt: transactionSplits.createdAt
    })
    .from(transactionSplits)
    .where(eq(transactionSplits.ownerId, ownerId))
    .all();

  const ownerReceipts = handle.db
    .select({
      id: transactionReceipts.id,
      transactionId: transactionReceipts.transactionId,
      fileName: transactionReceipts.fileName,
      mimeType: transactionReceipts.mimeType,
      sizeBytes: transactionReceipts.sizeBytes,
      width: transactionReceipts.width,
      height: transactionReceipts.height,
      createdAt: transactionReceipts.createdAt
    })
    .from(transactionReceipts)
    .where(eq(transactionReceipts.ownerId, ownerId))
    .all() as Array<z.infer<typeof BackupTransactionReceiptSchema>>;

  const ownerDebts = handle.db
    .select({
      id: debts.id,
      direction: debts.direction,
      personName: debts.personName,
      amountCents: debts.amountCents,
      paidCents: debts.paidCents,
      dueDate: debts.dueDate,
      linkedRecurringRuleId: debts.linkedRecurringRuleId,
      note: debts.note,
      settledAt: debts.settledAt,
      createdAt: debts.createdAt,
      updatedAt: debts.updatedAt
    })
    .from(debts)
    .where(eq(debts.ownerId, ownerId))
    .all();

  const ownerDebtPayments = handle.db
    .select({
      id: debtPayments.id,
      debtId: debtPayments.debtId,
      amountCents: debtPayments.amountCents,
      date: debtPayments.date,
      linkedTransactionId: debtPayments.linkedTransactionId,
      note: debtPayments.note,
      createdAt: debtPayments.createdAt
    })
    .from(debtPayments)
    .where(eq(debtPayments.ownerId, ownerId))
    .all();

  const ownerNotifPrefs = handle.db
    .select({
      eventType: notificationPreferences.eventType,
      inApp: notificationPreferences.inApp,
      push: notificationPreferences.push,
      email: notificationPreferences.email,
      webhook: notificationPreferences.webhook
    })
    .from(notificationPreferences)
    .where(eq(notificationPreferences.ownerId, ownerId))
    .all();

  return {
    format: 'peel-backup-v2',
    exportedAt: new Date().toISOString(),
    settings: {
      currencyCode: currency.code,
      locale: settingsRow?.locale ?? currency.locale,
      timezone: settingsRow?.timezone ?? 'UTC',
      theme: settingsRow?.theme ?? 'dark',
      blurAmounts: settingsRow?.blurAmounts ?? false,
      remindBeforeDays: settingsRow?.remindBeforeDays ?? 2,
      notifyBillReminders: settingsRow?.notifyBillReminders ?? true,
      notifyPriceChanges: settingsRow?.notifyPriceChanges ?? true,
      notifyEmailEnabled: settingsRow?.notifyEmailEnabled ?? false,
      notifyEmailBackup: settingsRow?.notifyEmailBackup ?? false,
      notifyWeeklySummary: settingsRow?.notifyWeeklySummary ?? false,
      autoBackupEnabled: settingsRow?.autoBackupEnabled ?? false,
      autoBackupRetention: settingsRow?.autoBackupRetention ?? 14,
      comfortCents: settingsRow?.comfortCents ?? 5000,
      lowPointDismissedKey: settingsRow?.lowPointDismissedKey ?? null,
      weeklyCheckinEnabled: settingsRow?.weeklyCheckinEnabled ?? false,
      weeklyCheckinDay: settingsRow?.weeklyCheckinDay ?? 0,
      lastCheckinWeekKey: settingsRow?.lastCheckinWeekKey ?? null,
      showNoSpendStreaks: settingsRow?.showNoSpendStreaks ?? false,
      pushHideDetails: settingsRow?.pushHideDetails ?? true,
      quietHoursEnabled: settingsRow?.quietHoursEnabled ?? false,
      quietHoursStart: settingsRow?.quietHoursStart ?? '22:00',
      quietHoursEnd: settingsRow?.quietHoursEnd ?? '08:00',
      dailyDigestEnabled: settingsRow?.dailyDigestEnabled ?? false,
      dailyDigestHour: settingsRow?.dailyDigestHour ?? 8,
      calendarFeedHideAmounts: settingsRow?.calendarFeedHideAmounts ?? true,
      themePreset: settingsRow?.themePreset ?? 'peel',
      accentColor: settingsRow?.accentColor ?? 'lime',
      layoutWidth: settingsRow?.layoutWidth ?? 'narrow',
      homeLayoutDesktop: settingsRow?.homeLayoutDesktop ?? null,
      homeLayoutMobile: settingsRow?.homeLayoutMobile ?? null
    },
    accounts: ownerAccounts,
    categories: ownerCategories,
    recurringRules: ownerRecurringRules,
    recurringPriceHistory: ownerPriceHistory,
    recurringOccurrenceOverrides: ownerOverrides,
    transactions: ownerTransactions,
    goals: ownerGoals,
    goalContributions: ownerGoalContribs,
    favorites: ownerFavorites,
    dismissedSubscriptionSuggestions: ownerDismissedSubs,
    transactionSplits: ownerSplits,
    transactionReceipts: ownerReceipts,
    debts: ownerDebts,
    debtPayments: ownerDebtPayments,
    notificationPreferences: ownerNotifPrefs
  };
}

export function restoreOwnerBackup(
  handle: DatabaseHandle,
  ownerId: string,
  rawPayload: unknown
): {
  accounts: number;
  categories: number;
  transactions: number;
  recurringRules: number;
  goals: number;
} {
  const parsed = PeelBackupSchema.parse(rawPayload);
  const rulesList = parsed.recurringRules ?? [];
  const priceHistoryList = parsed.recurringPriceHistory ?? [];
  const overridesList = parsed.recurringOccurrenceOverrides ?? [];
  const goalsList = parsed.goals ?? [];
  const contribsList = parsed.goalContributions ?? [];
  const splitsList = parsed.transactionSplits ?? [];
  const receiptsList = parsed.transactionReceipts ?? [];
  const debtsList = parsed.debts ?? [];
  const debtPaymentsList = parsed.debtPayments ?? [];
  const notifPrefsList = parsed.notificationPreferences ?? [];
  const favoritesList = parsed.favorites ?? [];
  const dismissedSubsList = parsed.dismissedSubscriptionSuggestions ?? [];

  // Verify foreign key references inside the backup payload before mutating anything
  const accountIds = new Set(parsed.accounts.map((a) => a.id));
  const categoryIds = new Set(parsed.categories.map((c) => c.id));
  const ruleIds = new Set(rulesList.map((r) => r.id));
  const goalIds = new Set(goalsList.map((g) => g.id));
  const txIds = new Set(parsed.transactions.map((t) => t.id));

  for (const r of rulesList) {
    if (!accountIds.has(r.accountId)) {
      throw new Error(`Backup recurring rule references missing account ID: ${r.accountId}`);
    }
    if (r.categoryId !== null && !categoryIds.has(r.categoryId)) {
      throw new Error(`Backup recurring rule references missing category ID: ${r.categoryId}`);
    }
  }
  for (const ph of priceHistoryList) {
    if (!ruleIds.has(ph.recurringRuleId)) {
      throw new Error(`Backup price history references missing recurring rule ID: ${ph.recurringRuleId}`);
    }
  }
  for (const ov of overridesList) {
    if (!ruleIds.has(ov.recurringRuleId)) {
      throw new Error(`Backup override references missing recurring rule ID: ${ov.recurringRuleId}`);
    }
  }
  for (const tx of parsed.transactions) {
    if (!accountIds.has(tx.accountId)) {
      throw new Error(`Backup references missing account ID: ${tx.accountId}`);
    }
    if (tx.categoryId !== null && !categoryIds.has(tx.categoryId)) {
      throw new Error(`Backup references missing category ID: ${tx.categoryId}`);
    }
    if (tx.recurringRuleId && !ruleIds.has(tx.recurringRuleId)) {
      throw new Error(`Backup transaction references missing recurring rule ID: ${tx.recurringRuleId}`);
    }
  }
  for (const g of goalsList) {
    if (!accountIds.has(g.accountId)) {
      throw new Error(`Backup goal references missing account ID: ${g.accountId}`);
    }
  }
  for (const gc of contribsList) {
    if (!goalIds.has(gc.goalId)) {
      throw new Error(`Backup goal contribution references missing goal ID: ${gc.goalId}`);
    }
    if (gc.linkedTransactionId && !txIds.has(gc.linkedTransactionId)) {
      throw new Error(
        `Backup goal contribution references missing transaction ID: ${gc.linkedTransactionId}`
      );
    }
  }
  for (const fav of favoritesList) {
    if (!accountIds.has(fav.accountId)) {
      throw new Error(`Backup favorite references missing account ID: ${fav.accountId}`);
    }
    if (fav.categoryId !== null && !categoryIds.has(fav.categoryId)) {
      throw new Error(`Backup favorite references missing category ID: ${fav.categoryId}`);
    }
  }

  // Remap IDs to fresh UUIDs so restoring cannot collide with another owner's PKs
  const acctMap = new Map<string, string>();
  const catMap = new Map<string, string>();
  const ruleMap = new Map<string, string>();
  const txIdMap = new Map<string, string>();
  const txGroupMap = new Map<string, string>();
  const goalMap = new Map<string, string>();
  const debtMap = new Map<string, string>();

  for (const a of parsed.accounts) acctMap.set(a.id, randomUUID());
  for (const c of parsed.categories) catMap.set(c.id, randomUUID());
  for (const r of rulesList) ruleMap.set(r.id, randomUUID());
  for (const t of parsed.transactions) txIdMap.set(t.id, randomUUID());
  for (const g of goalsList) goalMap.set(g.id, randomUUID());
  for (const d of debtsList) debtMap.set(d.id, randomUUID());

  const runRestore = handle.sqlite.transaction(() => {
    // Clear current owner's ledger data (triggers keep transactions_fts in sync)
    handle.db.delete(debtPayments).where(eq(debtPayments.ownerId, ownerId)).run();
    handle.db.delete(debts).where(eq(debts.ownerId, ownerId)).run();
    handle.db.delete(transactionReceipts).where(eq(transactionReceipts.ownerId, ownerId)).run();
    handle.db.delete(transactionSplits).where(eq(transactionSplits.ownerId, ownerId)).run();
    handle.db.delete(goalContributions).where(eq(goalContributions.ownerId, ownerId)).run();
    handle.db.delete(goals).where(eq(goals.ownerId, ownerId)).run();
    handle.db.delete(favorites).where(eq(favorites.ownerId, ownerId)).run();
    handle.db
      .delete(dismissedSubscriptionSuggestions)
      .where(eq(dismissedSubscriptionSuggestions.ownerId, ownerId))
      .run();
    handle.db
      .delete(recurringOccurrenceOverrides)
      .where(eq(recurringOccurrenceOverrides.ownerId, ownerId))
      .run();
    handle.db.delete(recurringPriceHistory).where(eq(recurringPriceHistory.ownerId, ownerId)).run();
    handle.db.delete(transactions).where(eq(transactions.ownerId, ownerId)).run();
    handle.db.delete(recurringRules).where(eq(recurringRules.ownerId, ownerId)).run();
    handle.db.delete(categories).where(eq(categories.ownerId, ownerId)).run();
    handle.db.delete(accounts).where(eq(accounts.ownerId, ownerId)).run();

    // Update settings
    handle.db
      .update(userSettings)
      .set({
        currencyCode: parsed.settings.currencyCode,
        locale: parsed.settings.locale,
        timezone: parsed.settings.timezone,
        theme: parsed.settings.theme,
        blurAmounts: parsed.settings.blurAmounts,
        ...(parsed.settings.remindBeforeDays !== undefined
          ? { remindBeforeDays: parsed.settings.remindBeforeDays }
          : {}),
        ...(parsed.settings.notifyBillReminders !== undefined
          ? { notifyBillReminders: parsed.settings.notifyBillReminders }
          : {}),
        ...(parsed.settings.notifyPriceChanges !== undefined
          ? { notifyPriceChanges: parsed.settings.notifyPriceChanges }
          : {}),
        ...(parsed.settings.notifyEmailEnabled !== undefined
          ? { notifyEmailEnabled: parsed.settings.notifyEmailEnabled }
          : {}),
        ...(parsed.settings.notifyEmailBackup !== undefined
          ? { notifyEmailBackup: parsed.settings.notifyEmailBackup }
          : {}),
        ...(parsed.settings.notifyWeeklySummary !== undefined
          ? { notifyWeeklySummary: parsed.settings.notifyWeeklySummary }
          : {}),
        ...(parsed.settings.autoBackupEnabled !== undefined
          ? { autoBackupEnabled: parsed.settings.autoBackupEnabled }
          : {}),
        ...(parsed.settings.autoBackupRetention !== undefined
          ? { autoBackupRetention: parsed.settings.autoBackupRetention }
          : {}),
        ...(parsed.settings.comfortCents !== undefined
          ? { comfortCents: parsed.settings.comfortCents }
          : {}),
        ...(parsed.settings.lowPointDismissedKey !== undefined
          ? { lowPointDismissedKey: parsed.settings.lowPointDismissedKey }
          : {}),
        ...(parsed.settings.weeklyCheckinEnabled !== undefined
          ? { weeklyCheckinEnabled: parsed.settings.weeklyCheckinEnabled }
          : {}),
        ...(parsed.settings.weeklyCheckinDay !== undefined
          ? { weeklyCheckinDay: parsed.settings.weeklyCheckinDay }
          : {}),
        ...(parsed.settings.lastCheckinWeekKey !== undefined
          ? { lastCheckinWeekKey: parsed.settings.lastCheckinWeekKey }
          : {}),
        ...(parsed.settings.showNoSpendStreaks !== undefined
          ? { showNoSpendStreaks: parsed.settings.showNoSpendStreaks }
          : {}),
        ...(parsed.settings.pushHideDetails !== undefined
          ? { pushHideDetails: parsed.settings.pushHideDetails }
          : {}),
        ...(parsed.settings.quietHoursEnabled !== undefined
          ? { quietHoursEnabled: parsed.settings.quietHoursEnabled }
          : {}),
        ...(parsed.settings.quietHoursStart !== undefined
          ? { quietHoursStart: parsed.settings.quietHoursStart }
          : {}),
        ...(parsed.settings.quietHoursEnd !== undefined
          ? { quietHoursEnd: parsed.settings.quietHoursEnd }
          : {}),
        ...(parsed.settings.dailyDigestEnabled !== undefined
          ? { dailyDigestEnabled: parsed.settings.dailyDigestEnabled }
          : {}),
        ...(parsed.settings.dailyDigestHour !== undefined
          ? { dailyDigestHour: parsed.settings.dailyDigestHour }
          : {}),
        ...(parsed.settings.calendarFeedHideAmounts !== undefined
          ? { calendarFeedHideAmounts: parsed.settings.calendarFeedHideAmounts }
          : {}),
        ...(parsed.settings.themePreset !== undefined
          ? { themePreset: parsed.settings.themePreset }
          : { themePreset: 'peel' }),
        ...(parsed.settings.accentColor !== undefined
          ? { accentColor: parsed.settings.accentColor }
          : { accentColor: 'lime' }),
        ...(parsed.settings.layoutWidth !== undefined
          ? { layoutWidth: parsed.settings.layoutWidth }
          : { layoutWidth: 'narrow' }),
        ...(parsed.settings.homeLayoutDesktop !== undefined
          ? { homeLayoutDesktop: parsed.settings.homeLayoutDesktop }
          : { homeLayoutDesktop: null }),
        ...(parsed.settings.homeLayoutMobile !== undefined
          ? { homeLayoutMobile: parsed.settings.homeLayoutMobile }
          : { homeLayoutMobile: null }),
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, ownerId))
      .run();

    // Insert accounts
    for (const a of parsed.accounts) {
      handle.db
        .insert(accounts)
        .values({
          id: acctMap.get(a.id)!,
          ownerId,
          name: a.name,
          type: a.type,
          startingBalanceCents: a.startingBalanceCents,
          isSpendable: a.isSpendable,
          sortOrder: a.sortOrder,
          archivedAt: a.archivedAt,
          createdAt: a.createdAt,
          updatedAt: a.updatedAt
        })
        .run();
    }

    // Insert categories
    for (const c of parsed.categories) {
      handle.db
        .insert(categories)
        .values({
          id: catMap.get(c.id)!,
          ownerId,
          name: c.name,
          kind: c.kind,
          icon: c.icon,
          monthlyLimitCents: c.monthlyLimitCents ?? null,
          sortOrder: c.sortOrder,
          archivedAt: c.archivedAt,
          createdAt: c.createdAt
        })
        .run();
    }

    // Insert recurring rules, price history, and overrides
    for (const r of rulesList) {
      const migratedTrackFrom =
        r.trackFromDate ?? new Date(r.createdAt).toISOString().slice(0, 10);
      handle.db
        .insert(recurringRules)
        .values({
          id: ruleMap.get(r.id)!,
          ownerId,
          name: r.name,
          kind: r.kind,
          isMainPayday: r.isMainPayday,
          amountCents: r.amountCents,
          frequency: r.frequency,
          anchorDate: r.anchorDate,
          trackFromDate: migratedTrackFrom,
          endDate: r.endDate,
          categoryId: r.categoryId ? catMap.get(r.categoryId)! : null,
          accountId: acctMap.get(r.accountId)!,
          status: r.status,
          trialEndsOn: r.trialEndsOn,
          cancelByDate: r.cancelByDate,
          remindDaysBefore: r.remindDaysBefore,
          autoPost: r.autoPost,
          cushionEnabled: r.cushionEnabled ?? false,
          cushionStartedOn: r.cushionStartedOn ?? null,
          notes: r.notes,
          deletedAt: r.deletedAt,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt
        })
        .run();
    }

    for (const ph of priceHistoryList) {
      handle.db
        .insert(recurringPriceHistory)
        .values({
          id: randomUUID(),
          ownerId,
          recurringRuleId: ruleMap.get(ph.recurringRuleId)!,
          oldAmountCents: ph.oldAmountCents,
          newAmountCents: ph.newAmountCents,
          effectiveDate: ph.effectiveDate,
          acknowledgedAt: ph.acknowledgedAt,
          createdAt: ph.createdAt
        })
        .run();
    }

    for (const ov of overridesList) {
      handle.db
        .insert(recurringOccurrenceOverrides)
        .values({
          id: randomUUID(),
          ownerId,
          recurringRuleId: ruleMap.get(ov.recurringRuleId)!,
          originalDueDate: ov.originalDueDate,
          action: ov.action,
          rescheduledDate: ov.rescheduledDate,
          note: ov.note,
          createdAt: ov.createdAt
        })
        .run();
    }

    // Insert transactions in prepared statement for speed on large backups
    const insertTx = handle.sqlite.prepare(
      `INSERT INTO transactions (
         id, owner_id, client_id, type, signed_amount_cents, transfer_group_id,
         date, description, category_id, account_id, recurring_rule_id, recurring_due_date,
         import_hash, notes, deleted_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const t of parsed.transactions) {
      let mappedGroup: string | null = null;
      if (t.transferGroupId) {
        mappedGroup = txGroupMap.get(t.transferGroupId) ?? randomUUID();
        txGroupMap.set(t.transferGroupId, mappedGroup);
      }
      insertTx.run(
        txIdMap.get(t.id)!,
        ownerId,
        t.clientId,
        t.type,
        t.signedAmountCents,
        mappedGroup,
        t.date,
        t.description,
        t.categoryId ? catMap.get(t.categoryId)! : null,
        acctMap.get(t.accountId)!,
        t.recurringRuleId ? ruleMap.get(t.recurringRuleId)! : null,
        t.recurringDueDate ?? null,
        t.importHash,
        t.notes,
        t.deletedAt,
        t.createdAt,
        t.updatedAt
      );
    }

    // Insert goals & goal contributions
    for (const g of goalsList) {
      handle.db
        .insert(goals)
        .values({
          id: goalMap.get(g.id)!,
          ownerId,
          name: g.name,
          accountId: acctMap.get(g.accountId)!,
          targetCents: g.targetCents,
          savedCents: g.savedCents,
          monthlyContributionCents: g.monthlyContributionCents,
          contributionDay: g.contributionDay,
          targetDate: g.targetDate,
          sortOrder: g.sortOrder,
          completedAt: g.completedAt,
          deletedAt: g.deletedAt,
          createdAt: g.createdAt,
          updatedAt: g.updatedAt
        })
        .run();
    }

    for (const gc of contribsList) {
      handle.db
        .insert(goalContributions)
        .values({
          id: randomUUID(),
          ownerId,
          goalId: goalMap.get(gc.goalId)!,
          amountCents: gc.amountCents,
          linkedTransactionId: gc.linkedTransactionId
            ? txIdMap.get(gc.linkedTransactionId)!
            : null,
          date: gc.date,
          note: gc.note,
          createdAt: gc.createdAt
        })
        .run();
    }

    for (const fav of favoritesList) {
      handle.db
        .insert(favorites)
        .values({
          id: randomUUID(),
          ownerId,
          name: fav.name,
          type: fav.type,
          amountCents: fav.amountCents,
          categoryId: fav.categoryId ? catMap.get(fav.categoryId)! : null,
          accountId: acctMap.get(fav.accountId)!,
          notes: fav.notes,
          sortOrder: fav.sortOrder,
          createdAt: fav.createdAt,
          updatedAt: fav.updatedAt
        })
        .run();
    }

    for (const ds of dismissedSubsList) {
      handle.db
        .insert(dismissedSubscriptionSuggestions)
        .values({
          id: randomUUID(),
          ownerId,
          normalizedName: ds.normalizedName.trim().toLowerCase(),
          dismissedAt: ds.dismissedAt
        })
        .run();
    }

    for (const sp of splitsList) {
      const mappedTxId = txIdMap.get(sp.transactionId);
      if (!mappedTxId) continue;
      handle.db
        .insert(transactionSplits)
        .values({
          id: randomUUID(),
          ownerId,
          transactionId: mappedTxId,
          categoryId: sp.categoryId ? (catMap.get(sp.categoryId) ?? null) : null,
          amountCents: sp.amountCents,
          note: sp.note,
          sortOrder: sp.sortOrder,
          createdAt: sp.createdAt
        })
        .run();
    }

    for (const rc of receiptsList) {
      const mappedTxId = txIdMap.get(rc.transactionId);
      if (!mappedTxId) continue;
      handle.db
        .insert(transactionReceipts)
        .values({
          id: randomUUID(),
          ownerId,
          transactionId: mappedTxId,
          fileName: rc.fileName,
          mimeType: rc.mimeType,
          sizeBytes: rc.sizeBytes,
          width: rc.width,
          height: rc.height,
          createdAt: rc.createdAt
        })
        .run();
    }

    for (const d of debtsList) {
      const mappedDebtId = debtMap.get(d.id)!;
      const boundedPaid = Math.min(d.amountCents, Math.max(0, d.paidCents));
      handle.db
        .insert(debts)
        .values({
          id: mappedDebtId,
          ownerId,
          direction: d.direction,
          personName: d.personName,
          amountCents: d.amountCents,
          paidCents: boundedPaid,
          dueDate: d.dueDate,
          linkedRecurringRuleId: d.linkedRecurringRuleId
            ? (ruleMap.get(d.linkedRecurringRuleId) ?? null)
            : null,
          note: d.note,
          settledAt: d.settledAt,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt
        })
        .run();
    }

    for (const dp of debtPaymentsList) {
      const mappedDebtId = debtMap.get(dp.debtId);
      if (!mappedDebtId) continue;
      handle.db
        .insert(debtPayments)
        .values({
          id: randomUUID(),
          ownerId,
          debtId: mappedDebtId,
          amountCents: dp.amountCents,
          date: dp.date,
          linkedTransactionId: dp.linkedTransactionId
            ? (txIdMap.get(dp.linkedTransactionId) ?? null)
            : null,
          note: dp.note,
          createdAt: dp.createdAt
        })
        .run();
    }

    if (notifPrefsList.length > 0) {
      handle.db
        .delete(notificationPreferences)
        .where(eq(notificationPreferences.ownerId, ownerId))
        .run();
      const nowTs = Date.now();
      for (const np of notifPrefsList) {
        handle.db
          .insert(notificationPreferences)
          .values({
            id: randomUUID(),
            ownerId,
            eventType: np.eventType,
            inApp: np.inApp,
            push: np.push,
            email: np.email,
            webhook: np.webhook,
            updatedAt: nowTs
          })
          .run();
      }
    }
  });

  runRestore();

  return {
    accounts: parsed.accounts.length,
    categories: parsed.categories.length,
    transactions: parsed.transactions.length,
    recurringRules: rulesList.length,
    goals: goalsList.length
  };
}

export function deleteAllOwnerData(handle: DatabaseHandle, ownerId: string): void {
  const now = Date.now();
  const tx = handle.sqlite.transaction(() => {
    handle.db.delete(debtPayments).where(eq(debtPayments.ownerId, ownerId)).run();
    handle.db.delete(debts).where(eq(debts.ownerId, ownerId)).run();
    handle.db.delete(transactionReceipts).where(eq(transactionReceipts.ownerId, ownerId)).run();
    handle.db.delete(transactionSplits).where(eq(transactionSplits.ownerId, ownerId)).run();
    handle.db.delete(goalContributions).where(eq(goalContributions.ownerId, ownerId)).run();
    handle.db.delete(goals).where(eq(goals.ownerId, ownerId)).run();
    handle.db.delete(favorites).where(eq(favorites.ownerId, ownerId)).run();
    handle.db
      .delete(dismissedSubscriptionSuggestions)
      .where(eq(dismissedSubscriptionSuggestions.ownerId, ownerId))
      .run();
    handle.db
      .delete(recurringOccurrenceOverrides)
      .where(eq(recurringOccurrenceOverrides.ownerId, ownerId))
      .run();
    handle.db.delete(recurringPriceHistory).where(eq(recurringPriceHistory.ownerId, ownerId)).run();
    handle.db.delete(transactions).where(eq(transactions.ownerId, ownerId)).run();
    handle.db.delete(recurringRules).where(eq(recurringRules.ownerId, ownerId)).run();
    handle.db.delete(categories).where(eq(categories.ownerId, ownerId)).run();
    handle.db.delete(accounts).where(eq(accounts.ownerId, ownerId)).run();

    // Re-seed clean default accounts and categories so the app stays immediately usable
    handle.db
      .insert(accounts)
      .values([
        {
          id: randomUUID(),
          ownerId,
          name: 'Bank',
          type: 'checking',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId,
          name: 'Card',
          type: 'card',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 1,
          createdAt: now,
          updatedAt: now
        },
        {
          id: randomUUID(),
          ownerId,
          name: 'Cash',
          type: 'cash',
          startingBalanceCents: 0,
          isSpendable: true,
          sortOrder: 2,
          createdAt: now,
          updatedAt: now
        }
      ])
      .run();

    handle.db
      .insert(categories)
      .values([
        { id: randomUUID(), ownerId, name: 'Food', kind: 'expense', sortOrder: 0, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Transport', kind: 'expense', sortOrder: 1, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Fun', kind: 'expense', sortOrder: 2, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Shopping', kind: 'expense', sortOrder: 3, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Bills', kind: 'expense', sortOrder: 4, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Other', kind: 'expense', sortOrder: 5, createdAt: now },
        { id: randomUUID(), ownerId, name: 'Income', kind: 'income', sortOrder: 0, createdAt: now }
      ])
      .run();
  });
  tx();
}
