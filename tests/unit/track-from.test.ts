import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { describe, expect, it } from 'vitest';
import { buildForecastSeries } from '#lib/domain/forecast';
import { generateRuleOccurrences, type RecurringRuleSpec } from '#lib/domain/recurrence';
import { computeSafeToSpend } from '#lib/domain/safe-to-spend';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { createDatabase, ensureFtsSetup } from '#lib/server/db';
import * as schema from '#lib/server/db/schema';
import { listAccountsWithBalances, updateAccount } from '#lib/server/queries/accounts';
import { listCategories } from '#lib/server/queries/categories';
import { getOwnerFinancialOverview } from '#lib/server/queries/forecast';
import {
  createRecurringRule,
  listDueBillReminders,
  listEnrichedRecurringRules,
  listOccurrencesInRange,
  listRecurringRuleSpecs,
  markOccurrencePaid,
  runAutoPostForOwner,
  setOccurrenceOverride,
  updateRecurringRule
} from '#lib/server/queries/recurring';
import { createInitialOwner } from '#lib/server/setup';

describe('recurring rule track_from_date across Safe to spend, forecast, calendar, reminders, migration & backups', () => {
  it('excludes past unpaid occurrences for a subscription started 1 year ago while preserving 31st billing-day anchor', () => {
    const today = '2026-12-08';
    const payday: RecurringRuleSpec = {
      id: 'pay',
      name: 'Paycheck',
      kind: 'income',
      isMainPayday: true,
      amountCents: 200_000,
      frequency: 'monthly',
      anchorDate: '2025-12-20',
      trackFromDate: today,
      endDate: null,
      status: 'active',
      trialEndsOn: null,
      cancelByDate: null,
      remindDaysBefore: null,
      autoPost: false,
      accountId: 'bank',
      categoryId: null
    };

    // Started 1 year ago on the 15th; tracked from today (Dec 8, 2026)
    const streaming: RecurringRuleSpec = {
      ...payday,
      id: 'sub-stream',
      name: 'Streaming',
      kind: 'subscription',
      isMainPayday: false,
      amountCents: 1_500,
      anchorDate: '2025-12-15',
      trackFromDate: today
    };

    // Started nearly 2 years ago on the 31st; tracked from today (Dec 8, 2026)
    const gym31: RecurringRuleSpec = {
      ...payday,
      id: 'sub-31',
      name: 'Gym 31st',
      kind: 'subscription',
      isMainPayday: false,
      amountCents: 3_000,
      anchorDate: '2025-01-31',
      trackFromDate: today
    };

    // 1. Original start date still drives the 31st-of-month clamping (Dec 31, Jan 31, Feb 28, Mar 31)
    const future31 = generateRuleOccurrences(gym31, '2025-01-01', '2027-03-31', today);
    expect(future31.map((o) => o.effectiveDueDate)).toEqual([
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31'
    ]);

    // 2. Calendar in past months shows ZERO phantom unpaid occurrences
    const pastCalendar = generateRuleOccurrences(streaming, '2025-12-01', '2026-12-07', today);
    expect(pastCalendar).toHaveLength(0);

    // 3. Safe to spend only deducts Dec 15 Streaming (€15), NOT the 12 prior months!
    // (Gym 31st is due Dec 31 which is after Dec 20 payday, and past months before Dec 8 are excluded)
    const sts = computeSafeToSpend({
      today,
      accounts: [{ id: 'bank', name: 'Bank', balanceCents: 100_000, isSpendable: true }],
      rules: [payday, streaming, gym31],
      overrides: [],
      paidMap: new Map(),
      goals: []
    });
    expect(sts.unpaidBills.map((b) => `${b.ruleId}:${b.effectiveDueDate}`)).toEqual([
      'sub-stream:2026-12-15'
    ]);
    expect(sts.unpaidBillsCents).toBe(1_500);
    expect(sts.safeToSpendCents).toBe(98_500);

    // 4. Forecast only counts occurrences >= trackFromDate (zero historical leakage)
    const fc = buildForecastSeries({
      today,
      startingAvailableCents: 100_000,
      horizonMonths: 1,
      rules: [payday, streaming, gym31],
      overrides: [],
      paidMap: new Map(),
      goals: []
    });
    // In 1 month (Dec 8 -> Jan 8): +2000 pay (Dec 20), -15 streaming (Dec 15), -30 gym (Dec 31) = +1955
    expect(fc[fc.length - 1]?.balanceCents).toBe(295_500);
  });

  it('allows setting an earlier track_from_date for a bill you really owe across Safe to spend, forecast, calendar, and reminders', async () => {
    const today = '2026-12-08';
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'owner',
      password: 'very-strong-password-123',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    updateAccount(handle, userId, bank.id, {
      name: 'Bank',
      type: 'checking',
      startingBalanceCents: 100_000,
      isSpendable: true
    });
    const billsCat = listCategories(handle, userId).find((c) => c.name === 'Bills')!;
    const incomeCat = listCategories(handle, userId).find((c) => c.name === 'Income')!;

    createRecurringRule(handle, userId, {
      name: 'Paycheck',
      kind: 'income',
      isMainPayday: true,
      amountCents: 200_000,
      frequency: 'monthly',
      anchorDate: '2025-12-20',
      trackFromDate: today,
      accountId: bank.id,
      categoryId: incomeCat.id
    });

    // Subscription started 1 year ago, tracked from today (default) with autoPost ON -> must NOT backfill past months!
    const musicId = createRecurringRule(handle, userId, {
      name: 'Music',
      kind: 'subscription',
      amountCents: 1_000,
      frequency: 'monthly',
      anchorDate: '2025-12-05', // Dec 5 was 3 days BEFORE today (Dec 8)
      trackFromDate: today,
      accountId: bank.id,
      categoryId: billsCat.id,
      autoPost: true
    });

    // Bill started 1 year ago, user explicitly sets trackFromDate = 2026-10-01 because Oct 10 & Nov 10 are really owed!
    const powerId = createRecurringRule(handle, userId, {
      name: 'Power bill',
      kind: 'bill',
      amountCents: 5_000,
      frequency: 'monthly',
      anchorDate: '2025-12-10',
      trackFromDate: '2026-10-01',
      accountId: bank.id,
      categoryId: billsCat.id
    });

    // Auto-post must NOT backfill Music's Dec 5 (or earlier) occurrence since Dec 5 < trackFromDate (Dec 8)
    expect(runAutoPostForOwner(handle, userId, today)).toBe(0);

    // Calendar for Sept 2026: ZERO unpaid occurrences for either rule
    expect(
      listOccurrencesInRange(handle, userId, '2026-09-01', '2026-09-30', today)
    ).toHaveLength(0);

    // Calendar for Oct–Nov 2026: ONLY Power bill (Oct 10, Nov 10) appears, NOT Music!
    const octNov = listOccurrencesInRange(handle, userId, '2026-10-01', '2026-11-30', today);
    expect(octNov.map((o) => `${o.ruleName}:${o.effectiveDueDate}`)).toEqual([
      'Power bill:2026-10-10',
      'Power bill:2026-11-10'
    ]);

    // Safe to spend includes Power bill Oct 10 (overdue), Nov 10 (overdue), Dec 10 (upcoming) = €150, and excludes Music Dec 5!
    const ov1 = getOwnerFinancialOverview(handle, userId, today, { horizonMonths: 1 });
    expect(ov1.safeToSpend.unpaidBills.map((b) => `${b.ruleName}:${b.effectiveDueDate}`)).toEqual([
      'Power bill:2026-10-10',
      'Power bill:2026-11-10',
      'Power bill:2026-12-10'
    ]);
    expect(ov1.safeToSpend.unpaidBillsCents).toBe(15_000);
    expect(ov1.safeToSpend.safeToSpendCents).toBe(85_000);

    // Forecast (Dec 8 -> Jan 8): starts at €1000, includes owed Oct 10 (-50) + Nov 10 (-50) + Dec 10 (-50) + Dec 20 pay (+2000) + Jan 5 Music (-10) = €2840
    expect(ov1.forecast[ov1.forecast.length - 1]?.balanceCents).toBe(284_000);

    // Reminders (2 days ahead -> through Dec 10): Power bill Oct 10, Nov 10, Dec 10 qualify; Music Dec 5 & earlier do NOT!
    const reminders = listDueBillReminders(handle, userId, today, 2);
    expect(reminders.map((r) => `${r.ruleName}:${r.effectiveDueDate}`)).toEqual([
      'Power bill:2026-10-10',
      'Power bill:2026-11-10',
      'Power bill:2026-12-10'
    ]);

    // Subs nextOccurrence: Music shows Jan 5, 2027 (NOT overdue); Power bill shows Oct 10 (Overdue)
    const enriched = listEnrichedRecurringRules(handle, userId, today);
    const musicEnriched = enriched.find((r) => r.id === musicId)!;
    const powerEnriched = enriched.find((r) => r.id === powerId)!;
    expect(musicEnriched.nextOccurrence?.effectiveDueDate).toBe('2027-01-05');
    expect(musicEnriched.nextOccurrence?.isOverdue).toBe(false);
    expect(powerEnriched.nextOccurrence?.effectiveDueDate).toBe('2026-10-10');
    expect(powerEnriched.nextOccurrence?.isOverdue).toBe(true);

    // Mark Oct 10 paid & skip Nov 10 -> only Dec 10 (€50) remains unpaid!
    markOccurrencePaid(handle, userId, {
      ruleId: powerId,
      originalDueDate: '2026-10-10',
      paidDate: today
    });
    setOccurrenceOverride(handle, userId, {
      recurringRuleId: powerId,
      originalDueDate: '2026-11-10',
      action: 'skip'
    });
    const ov2 = getOwnerFinancialOverview(handle, userId, today, { horizonMonths: 1 });
    expect(ov2.safeToSpend.unpaidBills.map((b) => `${b.ruleName}:${b.effectiveDueDate}`)).toEqual([
      'Power bill:2026-12-10'
    ]);

    // User can also update trackFromDate directly on an existing rule
    updateRecurringRule(
      handle,
      userId,
      musicId,
      {
        name: 'Music',
        kind: 'subscription',
        amountCents: 1_000,
        frequency: 'monthly',
        anchorDate: '2025-12-05',
        trackFromDate: '2026-12-01',
        accountId: bank.id,
        categoryId: billsCat.id,
        autoPost: false
      },
      today
    );
    const ov3 = getOwnerFinancialOverview(handle, userId, today, { horizonMonths: 1 });
    expect(ov3.safeToSpend.unpaidBills.map((b) => `${b.ruleName}:${b.effectiveDueDate}`)).toEqual([
      'Music:2026-12-05',
      'Power bill:2026-12-10'
    ]);

    handle.sqlite.close();
  });

  it('migrates pre-0002 databases by backfilling track_from_date from created_at and restores legacy backups cleanly', async () => {
    // 1. Build a real pre-0002 SQLite DB (only migrations 0000 and 0001)
    const sqlite = new Database(':memory:');
    sqlite.pragma('foreign_keys = ON');
    const drizzleDir = path.resolve(process.cwd(), 'drizzle');
    const sql0 = fs.readFileSync(path.join(drizzleDir, '0000_sour_invaders.sql'), 'utf8');
    const sql1 = fs.readFileSync(path.join(drizzleDir, '0001_great_blue_marvel.sql'), 'utf8');
    const sql2 = fs.readFileSync(path.join(drizzleDir, '0002_supreme_doorman.sql'), 'utf8');

    for (const stmt of [...sql0.split('--> statement-breakpoint'), ...sql1.split('--> statement-breakpoint')]) {
      if (stmt.trim()) sqlite.exec(stmt);
    }

    // Seed an existing pre-0002 owner, account, and recurring rule started 1 year ago (created on 2026-12-08)
    const createdAt = Date.parse('2026-12-08T12:00:00Z');
    sqlite
      .prepare('INSERT INTO users (id, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('u1', 'legacy', 'hash', createdAt, createdAt);
    sqlite
      .prepare('INSERT INTO user_settings (owner_id, updated_at) VALUES (?, ?)')
      .run('u1', createdAt);
    sqlite
      .prepare(
        'INSERT INTO accounts (id, owner_id, name, type, starting_balance_cents, is_spendable, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run('a1', 'u1', 'Bank', 'checking', 100_000, 1, 0, createdAt, createdAt);
    sqlite
      .prepare(
        `INSERT INTO recurring_rules (
           id, owner_id, name, kind, is_main_payday, amount_cents, frequency,
           anchor_date, account_id, status, auto_post, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'r1',
        'u1',
        'Old Streaming Sub',
        'subscription',
        0,
        1_299,
        'monthly',
        '2025-12-15',
        'a1',
        'active',
        0,
        createdAt,
        createdAt
      );

    // 2. Apply migration 0002 (and subsequent migrations through 0008) on the populated DB
    const sql3 = fs.readFileSync(path.resolve('drizzle/0003_bored_dragon_lord.sql'), 'utf-8');
    const sql4 = fs.readFileSync(path.resolve('drizzle/0004_chunky_gauntlet.sql'), 'utf-8');
    const sql5 = fs.readFileSync(path.resolve('drizzle/0005_hesitant_malcolm_colcord.sql'), 'utf-8');
    const sql6 = fs.readFileSync(path.resolve('drizzle/0006_stale_lila_cheney.sql'), 'utf-8');
    const sql7 = fs.readFileSync(path.resolve('drizzle/0007_petite_hellcat.sql'), 'utf-8');
    const sql8 = fs.readFileSync(path.resolve('drizzle/0008_polite_payback.sql'), 'utf-8');
    const sql9 = fs.readFileSync(path.resolve('drizzle/0009_wandering_young_avengers.sql'), 'utf-8');
    sqlite.pragma('foreign_keys = OFF');
    for (const stmt of [
      ...sql2.split('--> statement-breakpoint'),
      ...sql3.split('--> statement-breakpoint'),
      ...sql4.split('--> statement-breakpoint'),
      ...sql5.split('--> statement-breakpoint'),
      ...sql6.split('--> statement-breakpoint'),
      ...sql7.split('--> statement-breakpoint'),
      ...sql8.split('--> statement-breakpoint'),
      ...sql9.split('--> statement-breakpoint')
    ]) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
    sqlite.pragma('foreign_keys = ON');
    ensureFtsSetup(sqlite);
    const db = drizzle(sqlite, { schema });
    const migratedHandle = { sqlite, db };

    const specs = listRecurringRuleSpecs(migratedHandle, 'u1');
    expect(specs).toHaveLength(1);
    expect(specs[0]?.anchorDate).toBe('2025-12-15');
    expect(specs[0]?.trackFromDate).toBe('2026-12-08');

    // Past 12 months must NOT count as overdue after migration!
    const ov = getOwnerFinancialOverview(migratedHandle, 'u1', '2026-12-08', { horizonMonths: 1 });
    expect(ov.safeToSpend.unpaidBills.map((b) => b.effectiveDueDate)).toEqual(['2026-12-15']);
    expect(ov.safeToSpend.unpaidBills.filter((b) => b.isOverdue)).toHaveLength(0);

    // 3. Verify legacy backup (without trackFromDate) AND modern backup (with custom earlier trackFromDate)
    const exported = exportOwnerBackup(migratedHandle, 'u1');
    expect(exported.recurringRules?.[0]?.trackFromDate).toBe('2026-12-08');

    // Strip trackFromDate to simulate restoring an older pre-0002 backup file
    const legacyBackup = JSON.parse(JSON.stringify(exported)) as typeof exported;
    delete legacyBackup.recurringRules![0]!.trackFromDate;

    const fresh = createDatabase(':memory:');
    const { userId: freshUser } = await createInitialOwner(fresh, {
      username: 'fresh',
      password: 'fresh-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    restoreOwnerBackup(fresh, freshUser, legacyBackup);
    const restoredLegacySpecs = listRecurringRuleSpecs(fresh, freshUser);
    expect(restoredLegacySpecs[0]?.anchorDate).toBe('2025-12-15');
    expect(restoredLegacySpecs[0]?.trackFromDate).toBe('2026-12-08');

    // Modern backup with an explicit earlier trackFromDate (owed bill) preserves it verbatim
    const modernBackup = JSON.parse(JSON.stringify(exported)) as typeof exported;
    modernBackup.recurringRules![0]!.trackFromDate = '2026-10-01';
    restoreOwnerBackup(fresh, freshUser, modernBackup);
    const restoredModernSpecs = listRecurringRuleSpecs(fresh, freshUser);
    expect(restoredModernSpecs[0]?.trackFromDate).toBe('2026-10-01');

    sqlite.close();
    fresh.sqlite.close();
  });
});
