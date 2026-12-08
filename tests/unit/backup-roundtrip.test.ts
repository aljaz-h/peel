import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { decryptBackupBytes, encryptBackupBytes } from '#lib/server/backup/encrypted';
import { createDatabase, type DatabaseHandle } from '#lib/server/db';
import {
  goalContributions,
  recurringOccurrenceOverrides,
  recurringPriceHistory,
  userSettings
} from '#lib/server/db/schema';
import {
  createAccount,
  getSpendableBalanceCents,
  listAccountsWithBalances,
  setAccountArchived,
  updateAccount
} from '#lib/server/queries/accounts';
import {
  createCategory,
  listCategories,
  setCategoryArchived
} from '#lib/server/queries/categories';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import {
  createGoal,
  listGoalsWithDetails,
  recordGoalContribution
} from '#lib/server/queries/goals';
import {
  createRecurringRule,
  listRecurringRuleSpecs,
  markOccurrencePaid,
  setOccurrenceOverride,
  updateRecurringRule
} from '#lib/server/queries/recurring';
import { createInitialOwner } from '#lib/server/setup';
import {
  createTransaction,
  listTransactionsPage,
  listTrash,
  restoreTransaction,
  softDeleteTransaction
} from '#lib/server/queries/transactions';

function snapshotState(handle: DatabaseHandle, ownerId: string, today: string) {
  const settings = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get()!;
  const allAccounts = listAccountsWithBalances(handle, ownerId, true).map((a) => ({
    name: a.name,
    type: a.type,
    startingBalanceCents: a.startingBalanceCents,
    balanceCents: a.balanceCents,
    isSpendable: a.isSpendable,
    archived: a.archivedAt !== null
  }));
  const allCategories = listCategories(handle, ownerId, true).map((c) => ({
    name: c.name,
    kind: c.kind,
    archived: c.archivedAt !== null
  }));
  const activeTxs = listTransactionsPage(handle, ownerId, { limit: 100 }).items;
  const trashTxs = listTrash(handle, ownerId, 100);
  const rules = listRecurringRuleSpecs(handle, ownerId);
  const priceHistoryCount = handle.db
    .select()
    .from(recurringPriceHistory)
    .where(eq(recurringPriceHistory.ownerId, ownerId))
    .all().length;
  const overrideCount = handle.db
    .select()
    .from(recurringOccurrenceOverrides)
    .where(eq(recurringOccurrenceOverrides.ownerId, ownerId))
    .all().length;
  const goalsList = listGoalsWithDetails(handle, ownerId, '2026-11-20').map((g) => ({
    name: g.name,
    accountName: g.accountName,
    targetCents: g.targetCents,
    savedCents: g.savedCents,
    monthlyContributionCents: g.monthlyContributionCents
  }));
  const goalContribCount = handle.db
    .select()
    .from(goalContributions)
    .where(eq(goalContributions.ownerId, ownerId))
    .all().length;
  const overview = getOwnerFinancialOverview(handle, ownerId, today);

  return {
    settings: {
      currencyCode: settings.currencyCode,
      locale: settings.locale,
      timezone: settings.timezone,
      theme: settings.theme,
      blurAmounts: settings.blurAmounts,
      remindBeforeDays: settings.remindBeforeDays,
      notifyBillReminders: settings.notifyBillReminders,
      notifyPriceChanges: settings.notifyPriceChanges,
      notifyEmailEnabled: settings.notifyEmailEnabled,
      notifyEmailBackup: settings.notifyEmailBackup,
      notifyWeeklySummary: settings.notifyWeeklySummary,
      autoBackupEnabled: settings.autoBackupEnabled,
      autoBackupRetention: settings.autoBackupRetention
    },
    spendableBalanceCents: getSpendableBalanceCents(handle, ownerId),
    allAccounts,
    allCategories,
    activeTxCount: activeTxs.length,
    trashTxCount: trashTxs.length,
    trashDescriptions: trashTxs.map((t) => t.description),
    ruleCount: rules.length,
    priceHistoryCount,
    overrideCount,
    goals: goalsList,
    goalContribCount,
    safeToSpendCents: overview.safeToSpend.safeToSpendCents,
    unpaidBillsCents: overview.safeToSpend.unpaidBillsCents,
    reservedGoalSavingsCents: overview.safeToSpend.reservedGoalSavingsCents,
    plannedGoalsCents: overview.safeToSpend.plannedGoalsCents
  };
}

describe('full backup round trip (plain JSON and encrypted .peelenc) into empty installs', () => {
  it('restores identical balances, counts, settings, and trashed items into clean empty installs', async () => {
    const today = '2026-12-08';

    // 1. Build a rich source install
    const src = createDatabase(':memory:');
    const { userId: srcUser } = await createInitialOwner(src, {
      username: 'source-owner',
      password: 'source-secret-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    // Customize settings (including SMTP metadata that should NOT be exported)
    src.db
      .update(userSettings)
      .set({
        currencyCode: 'USD',
        locale: 'en-US',
        timezone: 'America/New_York',
        theme: 'light',
        blurAmounts: true,
        remindBeforeDays: 4,
        notifyBillReminders: false,
        notifyPriceChanges: true,
        notifyEmailEnabled: true,
        notifyEmailBackup: true,
        notifyWeeklySummary: true,
        smtpHost: 'smtp.private.local',
        smtpPort: 587,
        smtpUser: 'peel-bot',
        smtpPassEnc: 'encrypted-secret-blob',
        autoBackupEnabled: true,
        autoBackupRetention: 21,
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, srcUser))
      .run();

    const initialAccounts = listAccountsWithBalances(src, srcUser);
    const bank = initialAccounts.find((a) => a.name === 'Bank')!;
    const card = initialAccounts.find((a) => a.name === 'Card')!;
    updateAccount(src, srcUser, bank.id, {
      name: 'Bank',
      type: 'checking',
      startingBalanceCents: 150_000,
      isSpendable: true
    });

    const savingsId = createAccount(src, srcUser, {
      name: 'Savings Vault',
      type: 'savings',
      startingBalanceCents: 50_000,
      isSpendable: false
    });
    const archivedAcctId = createAccount(src, srcUser, {
      name: 'Old Card',
      type: 'card',
      startingBalanceCents: 1_000,
      isSpendable: true
    });
    setAccountArchived(src, srcUser, archivedAcctId, true);

    const cats = listCategories(src, srcUser);
    const food = cats.find((c) => c.name === 'Food')!;
    const incomeCat = cats.find((c) => c.name === 'Income')!;
    const archivedCatId = createCategory(src, srcUser, { name: 'Legacy Cat', kind: 'expense' });
    setCategoryArchived(src, srcUser, archivedCatId, true);

    // Active transactions: income, expense, transfer, plus a trashed expense
    createTransaction(src, srcUser, {
      type: 'income',
      amountCents: 200_000,
      date: '2026-12-01',
      description: 'Bonus payout',
      categoryId: incomeCat.id,
      accountId: bank.id
    });
    createTransaction(src, srcUser, {
      type: 'expense',
      amountCents: 3_450,
      date: '2026-12-03',
      description: 'Groceries run',
      categoryId: food.id,
      accountId: card.id
    });
    createTransaction(src, srcUser, {
      type: 'transfer',
      amountCents: 25_000,
      date: '2026-12-04',
      description: 'Top up vault',
      accountId: bank.id,
      toAccountId: savingsId
    });
    const trashed = createTransaction(src, srcUser, {
      type: 'expense',
      amountCents: 1_999,
      date: '2026-12-05',
      description: 'Trashed coffee machine',
      categoryId: food.id,
      accountId: card.id
    });
    softDeleteTransaction(src, srcUser, trashed.id);

    // Recurring rules: main payday, subscription with price increase + paid occurrence, bill with skip override
    createRecurringRule(src, srcUser, {
      name: 'Main Paycheck',
      kind: 'income',
      isMainPayday: true,
      amountCents: 300_000,
      frequency: 'monthly',
      anchorDate: '2026-11-20',
      accountId: bank.id,
      categoryId: incomeCat.id,
      status: 'active'
    });
    const gymId = createRecurringRule(src, srcUser, {
      name: 'Gym',
      kind: 'subscription',
      amountCents: 2_900,
      frequency: 'monthly',
      anchorDate: '2026-11-15',
      accountId: card.id,
      categoryId: food.id,
      status: 'active'
    });
    updateRecurringRule(
      src,
      srcUser,
      gymId,
      {
        name: 'Gym',
        kind: 'subscription',
        amountCents: 3_200,
        frequency: 'monthly',
        anchorDate: '2026-11-15',
        accountId: card.id,
        categoryId: food.id,
        status: 'active'
      },
      today
    );
    markOccurrencePaid(src, srcUser, {
      ruleId: gymId,
      originalDueDate: '2026-11-15',
      paidDate: '2026-11-15'
    });

    const internetId = createRecurringRule(src, srcUser, {
      name: 'Internet',
      kind: 'bill',
      amountCents: 4_500,
      frequency: 'monthly',
      anchorDate: '2026-11-10',
      accountId: bank.id,
      categoryId: food.id,
      status: 'active'
    });
    setOccurrenceOverride(src, srcUser, {
      recurringRuleId: internetId,
      originalDueDate: '2026-11-10',
      action: 'skip'
    });

    // Goals: one spendable-linked, one non-spendable-linked (transfer) with contribution + withdrawal
    const tripGoalId = createGoal(src, srcUser, {
      name: 'Trip',
      accountId: bank.id,
      targetCents: 100_000,
      monthlyContributionCents: 10_000
    });
    recordGoalContribution(src, srcUser, {
      goalId: tripGoalId,
      signedAmountCents: 15_000,
      date: '2026-12-02'
    });

    const emergencyGoalId = createGoal(src, srcUser, {
      name: 'Emergency',
      accountId: savingsId,
      targetCents: 200_000,
      monthlyContributionCents: 5_000
    });
    recordGoalContribution(src, srcUser, {
      goalId: emergencyGoalId,
      signedAmountCents: 20_000,
      date: '2026-12-06',
      sourceAccountId: bank.id
    });
    recordGoalContribution(src, srcUser, {
      goalId: emergencyGoalId,
      signedAmountCents: -5_000,
      date: '2026-12-07',
      sourceAccountId: bank.id
    });

    const sourceSnap = snapshotState(src, srcUser, today);
    expect(sourceSnap.trashTxCount).toBe(1);
    expect(sourceSnap.priceHistoryCount).toBe(1);
    expect(sourceSnap.overrideCount).toBe(1);

    // 2. Export plain JSON and encrypted .peelenc
    const plainPayload = exportOwnerBackup(src, srcUser);
    const plainText = JSON.stringify(plainPayload);
    expect(plainText).not.toContain('passwordHash');
    expect(plainText).not.toContain('smtpPassEnc');
    expect(plainText).not.toContain('smtp.private.local');

    const passphrase = 'correct-horse-battery-staple';
    const encryptedBytes = encryptBackupBytes(plainText, passphrase);

    // 3. Restore plain backup into a completely empty fresh install
    const emptyPlain = createDatabase(':memory:');
    const { userId: plainUser } = await createInitialOwner(emptyPlain, {
      username: 'fresh-plain',
      password: 'fresh-password-12345',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    restoreOwnerBackup(emptyPlain, plainUser, JSON.parse(plainText));
    const plainSnap = snapshotState(emptyPlain, plainUser, today);

    // 4. Restore encrypted backup into a second completely empty fresh install
    const emptyEnc = createDatabase(':memory:');
    const { userId: encUser } = await createInitialOwner(emptyEnc, {
      username: 'fresh-encrypted',
      password: 'fresh-password-67890',
      currencyCode: 'GBP',
      timezone: 'Europe/London'
    });
    const decryptedText = decryptBackupBytes(encryptedBytes, passphrase);
    restoreOwnerBackup(emptyEnc, encUser, JSON.parse(decryptedText));
    const encSnap = snapshotState(emptyEnc, encUser, today);

    // 5. Verify exact parity of balances, counts, settings, trashed items, and Safe to spend
    expect(plainSnap).toEqual(sourceSnap);
    expect(encSnap).toEqual(sourceSnap);

    // Confirm trashed item stays excluded from FTS5 until restored, then updates balances & FTS5 cleanly
    expect(listTransactionsPage(emptyEnc, encUser, { q: 'coffee' }).items).toHaveLength(0);
    const trashedRow = listTrash(emptyEnc, encUser)[0]!;
    expect(trashedRow.description).toBe('Trashed coffee machine');
    restoreTransaction(emptyEnc, encUser, trashedRow.id);
    expect(listTrash(emptyEnc, encUser)).toHaveLength(0);
    expect(listTransactionsPage(emptyEnc, encUser, { q: 'coffee' }).items).toHaveLength(1);
    expect(getSpendableBalanceCents(emptyEnc, encUser)).toBe(
      sourceSnap.spendableBalanceCents - 1_999
    );

    src.sqlite.close();
    emptyPlain.sqlite.close();
    emptyEnc.sqlite.close();
  });
});
