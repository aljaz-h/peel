import { describe, expect, it } from 'vitest';
import {
  deleteAllOwnerData,
  exportOwnerBackup,
  restoreOwnerBackup
} from '#lib/server/backup';
import { createDatabase } from '#lib/server/db';
import {
  createAccount,
  getSpendableBalanceCents,
  listAccountsWithBalances,
  updateAccount
} from '#lib/server/queries/accounts';
import {
  createCategory,
  listCategories,
  reorderCategories
} from '#lib/server/queries/categories';
import {
  createTransaction,
  emptyTrash,
  getMonthSummary,
  getQuickEntrySuggestions,
  listTransactionsPage,
  listTrash,
  restoreTransaction,
  softDeleteTransaction
} from '#lib/server/queries/transactions';
import {
  createGoal,
  listGoalsWithDetails,
  recordGoalContribution
} from '#lib/server/queries/goals';
import { createRecurringRule, listRecurringRuleSpecs } from '#lib/server/queries/recurring';
import { createInitialOwner } from '#lib/server/setup';

describe('accounts, categories, ledger, cursor pagination, FTS5, and backup/restore', () => {
  it('computes account balances via covering index and handles transfers cleanly', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const savingsId = createAccount(handle, userId, {
      name: 'Savings',
      type: 'savings',
      startingBalanceCents: 100_000,
      isSpendable: false
    });

    const accts = listAccountsWithBalances(handle, userId);
    const bank = accts.find((a) => a.name === 'Bank')!;
    const card = accts.find((a) => a.name === 'Card')!;
    const cats = listCategories(handle, userId);
    const food = cats.find((c) => c.name === 'Food')!;
    const incomeCat = cats.find((c) => c.name === 'Income')!;

    updateAccount(handle, userId, bank.id, {
      name: 'Bank',
      type: 'checking',
      startingBalanceCents: 50_000,
      isSpendable: true
    });

    // Income +1450.00 into Bank
    createTransaction(handle, userId, {
      type: 'income',
      amountCents: 145_000,
      date: '2026-12-01',
      description: 'Paycheck',
      categoryId: incomeCat.id,
      accountId: bank.id
    });

    // Expense -12.50 on Card
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 1250,
      date: '2026-12-08',
      description: 'Lunch',
      categoryId: food.id,
      accountId: card.id
    });

    // Transfer 200.00 from Bank -> Savings (non-spendable)
    const transfer = createTransaction(handle, userId, {
      type: 'transfer',
      amountCents: 20_000,
      date: '2026-12-05',
      description: 'Move to savings',
      accountId: bank.id,
      toAccountId: savingsId
    });

    const updated = listAccountsWithBalances(handle, userId);
    expect(updated.find((a) => a.id === bank.id)?.balanceCents).toBe(175_000); // 500 + 1450 - 200
    expect(updated.find((a) => a.id === card.id)?.balanceCents).toBe(-1250);
    expect(updated.find((a) => a.id === savingsId)?.balanceCents).toBe(120_000); // 1000 + 200

    // Spendable balance excludes Savings: 1750.00 - 12.50 = 1737.50
    expect(getSpendableBalanceCents(handle, userId)).toBe(173_750);

    // Month summary ignores transfers in Income & Spent
    const summary = getMonthSummary(handle, userId, '2026-12');
    expect(summary.inThisMonthCents).toBe(145_000);
    expect(summary.incomeCount).toBe(1);
    expect(summary.spentCents).toBe(1250);
    expect(summary.spentCategoryCount).toBe(1);

    // Soft-deleting a transfer hides both legs atomically
    softDeleteTransaction(handle, userId, transfer.id);
    expect(getSpendableBalanceCents(handle, userId)).toBe(193_750);
    expect(listTrash(handle, userId)).toHaveLength(2);

    // Restoring brings both legs back
    restoreTransaction(handle, userId, transfer.id);
    expect(getSpendableBalanceCents(handle, userId)).toBe(173_750);

    // Verify SQLite uses our covering index for balance aggregation
    const plan = handle.sqlite
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT account_id, SUM(signed_amount_cents)
         FROM transactions
         WHERE owner_id = ? AND deleted_at IS NULL
         GROUP BY account_id`
      )
      .all(userId) as Array<{ detail: string }>;
    expect(plan.some((p) => p.detail.includes('COVERING INDEX idx_tx_owner_account_balance'))).toBe(
      true
    );

    handle.sqlite.close();
  });

  it('supports idempotent clientId, cursor pagination, FTS5 search, Trash, and category reorder', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const card = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Card')!;
    const food = listCategories(handle, userId).find((c) => c.name === 'Food')!;

    // Idempotent client_id retry must not duplicate
    const first = createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 1250,
      date: '2026-12-08',
      description: 'Lunch',
      categoryId: food.id,
      accountId: card.id,
      clientId: 'client-uuid-1'
    });
    const retry = createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 1250,
      date: '2026-12-08',
      description: 'Lunch',
      categoryId: food.id,
      accountId: card.id,
      clientId: 'client-uuid-1'
    });
    expect(retry.deduplicated).toBe(true);
    expect(retry.id).toBe(first.id);

    // Add more entries across dates for cursor pagination
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 3000,
      date: '2026-12-07',
      description: 'Bus pass',
      accountId: card.id
    });
    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 900,
      date: '2026-12-06',
      description: 'Cinema night',
      accountId: card.id
    });

    const page1 = listTransactionsPage(handle, userId, { limit: 2 });
    expect(page1.items).toHaveLength(2);
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = listTransactionsPage(handle, userId, { limit: 2, cursor: page1.nextCursor });
    expect(page2.items).toHaveLength(1);
    expect(page2.hasMore).toBe(false);
    expect(page2.items[0]?.description).toBe('Cinema night');

    // FTS5 search handles punctuation safely without crashing
    const searchHits = listTransactionsPage(handle, userId, { q: 'cinem* --' });
    expect(searchHits.items).toHaveLength(1);
    expect(searchHits.items[0]?.description).toBe('Cinema night');
    expect(() => listTransactionsPage(handle, userId, { q: 'cinem* "OR" ()' })).not.toThrow();

    // Quick-entry suggestions
    const suggestions = getQuickEntrySuggestions(handle, userId);
    expect(suggestions.some((s) => s.description === 'Lunch')).toBe(true);

    // Soft-delete + emptyTrash
    softDeleteTransaction(handle, userId, first.id);
    expect(listTrash(handle, userId)).toHaveLength(1);
    expect(emptyTrash(handle, userId)).toBe(1);
    expect(listTrash(handle, userId)).toHaveLength(0);

    // Category reorder
    const newCatId = createCategory(handle, userId, { name: 'Health', kind: 'expense' });
    const expenseCats = listCategories(handle, userId).filter((c) => c.kind === 'expense');
    const reversed = [newCatId, ...expenseCats.filter((c) => c.id !== newCatId).map((c) => c.id)];
    reorderCategories(handle, userId, reversed);
    const afterReorder = listCategories(handle, userId).filter((c) => c.kind === 'expense');
    expect(afterReorder[0]?.id).toBe(newCatId);

    handle.sqlite.close();
  });

  it('exports full owner backup and atomically restores after deleteAllOwnerData', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const card = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Card')!;
    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    const food = listCategories(handle, userId).find((c) => c.name === 'Food')!;

    createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 4620,
      date: '2026-12-05',
      description: 'Groceries',
      categoryId: food.id,
      accountId: card.id
    });

    createRecurringRule(handle, userId, {
      name: 'Music',
      kind: 'subscription',
      amountCents: 1099,
      frequency: 'monthly',
      anchorDate: '2026-12-09',
      accountId: card.id,
      categoryId: food.id,
      status: 'active'
    });

    const goalId = createGoal(handle, userId, {
      name: 'Summer trip',
      accountId: bank.id,
      targetCents: 120_000,
      monthlyContributionCents: 9_400
    });
    recordGoalContribution(handle, userId, {
      goalId,
      signedAmountCents: 10_000,
      date: '2026-12-06'
    });

    const backup = exportOwnerBackup(handle, userId);
    expect(backup.format).toBe('peel-backup-v2');
    expect(backup.transactions).toHaveLength(1);
    expect(backup.recurringRules).toHaveLength(1);
    expect(backup.goals).toHaveLength(1);
    expect(backup.goalContributions).toHaveLength(1);
    expect(JSON.stringify(backup)).not.toContain('passwordHash');

    // Wipe all owner data
    deleteAllOwnerData(handle, userId);
    expect(listTransactionsPage(handle, userId).items).toHaveLength(0);
    expect(listRecurringRuleSpecs(handle, userId)).toHaveLength(0);
    expect(listGoalsWithDetails(handle, userId, '2026-12-01')).toHaveLength(0);

    // Restore from backup and verify FTS5 search, recurring rules, and goals all come back!
    const restored = restoreOwnerBackup(handle, userId, backup);
    expect(restored.transactions).toBe(1);
    expect(restored.recurringRules).toBe(1);
    expect(restored.goals).toBe(1);
    const hits = listTransactionsPage(handle, userId, { q: 'grocer' });
    expect(hits.items).toHaveLength(1);
    expect(hits.items[0]?.signedAmountCents).toBe(-4620);
    expect(listRecurringRuleSpecs(handle, userId)[0]?.name).toBe('Music');
    expect(listGoalsWithDetails(handle, userId, '2026-12-01')[0]?.savedCents).toBe(10_000);

    handle.sqlite.close();
  });
});
