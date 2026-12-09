import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createDatabase } from '../src/lib/server/db';
import { categories, transactionReceipts } from '../src/lib/server/db/schema';
import { listAccountsWithBalances, createAccount } from '../src/lib/server/queries/accounts';
import { listCategories } from '../src/lib/server/queries/categories';
import { createDebt, recordDebtPayment } from '../src/lib/server/queries/debts';
import { createFavorite } from '../src/lib/server/queries/favorites';
import { createGoal, recordGoalContribution } from '../src/lib/server/queries/goals';
import { createRecurringRule } from '../src/lib/server/queries/recurring';
import { createTransaction } from '../src/lib/server/queries/transactions';
import { sanitizeReceiptImage, writeReceiptFile } from '../src/lib/server/receipts';
import { createInitialOwner } from '../src/lib/server/setup';
import { eq } from 'drizzle-orm';

const DB_PATH = path.resolve(process.env.DATABASE_PATH ?? './data/demo.db');
const DEMO_USER = process.env.DEMO_USER ?? 'alex';
const DEMO_PASS = process.env.DEMO_PASS ?? 'peel-demo-password-2026';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isoDateOffset(daysOffset: number): string {
  const now = new Date();
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const d = new Date(base + daysOffset * 86_400_000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function isoDateInMonth(monthsOffset: number, day: number): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + monthsOffset;
  const firstOfMonth = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(Date.UTC(firstOfMonth.getUTCFullYear(), firstOfMonth.getUTCMonth() + 1, 0)).getUTCDate();
  const clamped = Math.min(day, lastDay);
  return `${firstOfMonth.getUTCFullYear()}-${pad2(firstOfMonth.getUTCMonth() + 1)}-${pad2(clamped)}`;
}

async function generateDemoReceiptPng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="560" viewBox="0 0 420 560">
    <rect width="420" height="560" fill="#f7f7f4"/>
    <rect x="24" y="24" width="372" height="512" rx="10" fill="#ffffff" stroke="#d8d8d0" stroke-width="2"/>
    <text x="210" y="72" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="#181818">GREEN MARKET</text>
    <text x="210" y="98" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#666666">Demo receipt (sample data)</text>
    <line x1="48" y1="124" x2="372" y2="124" stroke="#e4e4dc" stroke-width="1.5" stroke-dasharray="6 4"/>
    <text x="48" y="164" font-family="monospace" font-size="15" fill="#222222">Fresh vegetables</text>
    <text x="372" y="164" text-anchor="end" font-family="monospace" font-size="15" fill="#222222">24.80</text>
    <text x="48" y="198" font-family="monospace" font-size="15" fill="#222222">Sourdough &amp; oats</text>
    <text x="372" y="198" text-anchor="end" font-family="monospace" font-size="15" fill="#222222">17.70</text>
    <text x="48" y="232" font-family="monospace" font-size="15" fill="#222222">Dish soap &amp; sponges</text>
    <text x="372" y="232" text-anchor="end" font-family="monospace" font-size="15" fill="#222222">14.50</text>
    <text x="48" y="266" font-family="monospace" font-size="15" fill="#222222">LED bulbs (2-pack)</text>
    <text x="372" y="266" text-anchor="end" font-family="monospace" font-size="15" fill="#222222">11.00</text>
    <line x1="48" y1="304" x2="372" y2="304" stroke="#e4e4dc" stroke-width="1.5" stroke-dasharray="6 4"/>
    <text x="48" y="344" font-family="monospace" font-size="18" font-weight="700" fill="#111111">TOTAL EUR</text>
    <text x="372" y="344" text-anchor="end" font-family="monospace" font-size="18" font-weight="700" fill="#111111">68.00</text>
    <text x="210" y="480" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#888888">Thank you for shopping</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function seedDemoDatabase(dbPath: string = DB_PATH): Promise<void> {
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  for (const suffix of ['', '-wal', '-shm']) {
    const target = `${dbPath}${suffix}`;
    if (fs.existsSync(target)) fs.rmSync(target, { force: true });
  }

  const handle = createDatabase(dbPath);
  try {
    const { userId } = await createInitialOwner(handle, {
      username: DEMO_USER,
      password: DEMO_PASS,
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    // Ensure a dedicated Savings (non-spendable) account exists alongside defaults
    const existingAccounts = listAccountsWithBalances(handle, userId);
    const bank = existingAccounts.find((a) => a.type === 'checking') ?? existingAccounts[0]!;
    const card = existingAccounts.find((a) => a.type === 'card') ?? existingAccounts[1] ?? bank;
    const cash = existingAccounts.find((a) => a.type === 'cash') ?? existingAccounts[2] ?? bank;

    const savingsId = createAccount(handle, userId, {
      name: 'Savings',
      type: 'savings',
      startingBalanceCents: 420_000,
      isSpendable: false
    });

    // Give Bank a realistic starting balance
    handle.sqlite
      .prepare(`UPDATE accounts SET starting_balance_cents = ? WHERE id = ? AND owner_id = ?`)
      .run(185_000, bank.id, userId);

    const cats = listCategories(handle, userId);
    const catByName = (name: string) =>
      cats.find((c) => c.name.toLowerCase() === name.toLowerCase()) ??
      cats.find((c) => c.kind === 'expense')!;
    const foodCat = catByName('Food');
    const transportCat = catByName('Transport');
    const funCat = catByName('Fun');
    const shoppingCat = catByName('Shopping');
    const billsCat = catByName('Bills');
    const otherCat = catByName('Other');
    const incomeCat = cats.find((c) => c.kind === 'income')!;

    // Set realistic monthly limits on a couple of categories
    handle.db
      .update(categories)
      .set({ monthlyLimitCents: 45_000 })
      .where(eq(categories.id, foodCat.id))
      .run();
    handle.db
      .update(categories)
      .set({ monthlyLimitCents: 18_000 })
      .where(eq(categories.id, funCat.id))
      .run();

    // 1. Recurring rules: 1 main payday + 9 subscriptions & bills = 10 total
    const todayIso = isoDateOffset(0);
    const paydayDate = isoDateOffset(11);
    createRecurringRule(handle, userId, {
      name: 'Salary',
      kind: 'income',
      isMainPayday: true,
      amountCents: 265_000,
      frequency: 'monthly',
      anchorDate: paydayDate,
      trackFromDate: todayIso,
      accountId: bank.id,
      categoryId: incomeCat.id,
      status: 'active'
    });

    const billRules = [
      { name: 'Apartment rent', kind: 'bill' as const, amountCents: 89_000, freq: 'monthly' as const, offset: 3, acct: bank.id, cat: billsCat.id, cushion: false },
      { name: 'Electricity & gas', kind: 'bill' as const, amountCents: 9_400, freq: 'monthly' as const, offset: 5, acct: bank.id, cat: billsCat.id, cushion: false },
      { name: 'Home fiber internet', kind: 'bill' as const, amountCents: 3_990, freq: 'monthly' as const, offset: 7, acct: bank.id, cat: billsCat.id, cushion: false },
      { name: 'Mobile plan', kind: 'subscription' as const, amountCents: 1_900, freq: 'monthly' as const, offset: 9, acct: card.id, cat: billsCat.id, cushion: false },
      { name: 'Music streaming', kind: 'subscription' as const, amountCents: 1_099, freq: 'monthly' as const, offset: 2, acct: card.id, cat: funCat.id, cushion: false },
      { name: 'Cloud backup', kind: 'subscription' as const, amountCents: 499, freq: 'monthly' as const, offset: 6, acct: card.id, cat: otherCat.id, cushion: false },
      { name: 'Gym membership', kind: 'subscription' as const, amountCents: 3_800, freq: 'monthly' as const, offset: 14, acct: card.id, cat: funCat.id, cushion: false },
      { name: 'Streaming video', kind: 'subscription' as const, amountCents: 1_299, freq: 'monthly' as const, offset: 18, acct: card.id, cat: funCat.id, cushion: false },
      { name: 'Car insurance', kind: 'bill' as const, amountCents: 48_000, freq: 'yearly' as const, offset: 75, acct: bank.id, cat: transportCat.id, cushion: true }
    ];

    for (const r of billRules) {
      const ruleId = createRecurringRule(handle, userId, {
        name: r.name,
        kind: r.kind,
        amountCents: r.amountCents,
        frequency: r.freq,
        anchorDate: isoDateOffset(r.offset),
        trackFromDate: todayIso,
        accountId: r.acct,
        categoryId: r.cat,
        status: 'active'
      });
      if (r.cushion) {
        handle.sqlite
          .prepare(`UPDATE recurring_rules SET cushion_enabled = 1, cushion_started_on = ? WHERE id = ?`)
          .run(todayIso, ruleId);
      }
    }

    // 2. Three months of realistic transactions (current month, -1 month, -2 months)
    const monthlyEntries: Array<{
      day: number;
      type: 'income' | 'expense';
      amountCents: number;
      description: string;
      catId: string;
      acctId: string;
      notes?: string;
    }> = [
      { day: 1, type: 'income', amountCents: 265_000, description: 'Salary', catId: incomeCat.id, acctId: bank.id, notes: 'Monthly net pay' },
      { day: 2, type: 'expense', amountCents: 89_000, description: 'Apartment rent', catId: billsCat.id, acctId: bank.id },
      { day: 3, type: 'expense', amountCents: 6_450, description: 'Supermarket groceries', catId: foodCat.id, acctId: card.id },
      { day: 4, type: 'expense', amountCents: 420, description: 'Morning coffee', catId: foodCat.id, acctId: card.id },
      { day: 5, type: 'expense', amountCents: 9_400, description: 'Electricity & gas', catId: billsCat.id, acctId: bank.id },
      { day: 6, type: 'expense', amountCents: 3_500, description: 'Transit pass', catId: transportCat.id, acctId: card.id },
      { day: 7, type: 'expense', amountCents: 3_990, description: 'Home fiber internet', catId: billsCat.id, acctId: bank.id },
      { day: 8, type: 'expense', amountCents: 2_850, description: 'Lunch with colleagues', catId: foodCat.id, acctId: card.id },
      { day: 10, type: 'expense', amountCents: 7_200, description: 'Weekly groceries', catId: foodCat.id, acctId: card.id },
      { day: 12, type: 'expense', amountCents: 1_900, description: 'Mobile plan', catId: billsCat.id, acctId: card.id },
      { day: 14, type: 'expense', amountCents: 3_800, description: 'Gym membership', catId: funCat.id, acctId: card.id },
      { day: 15, type: 'expense', amountCents: 4_600, description: 'Dinner out', catId: funCat.id, acctId: card.id },
      { day: 17, type: 'expense', amountCents: 5_900, description: 'Fresh market', catId: foodCat.id, acctId: cash.id },
      { day: 19, type: 'expense', amountCents: 3_400, description: 'Bookstore', catId: shoppingCat.id, acctId: card.id },
      { day: 21, type: 'expense', amountCents: 1_099, description: 'Music streaming', catId: funCat.id, acctId: card.id },
      { day: 22, type: 'expense', amountCents: 2_150, description: 'Pharmacy', catId: otherCat.id, acctId: card.id },
      { day: 24, type: 'expense', amountCents: 6_850, description: 'Supermarket run', catId: foodCat.id, acctId: card.id },
      { day: 26, type: 'expense', amountCents: 2_400, description: 'Cinema tickets', catId: funCat.id, acctId: card.id },
      { day: 28, type: 'expense', amountCents: 1_850, description: 'Bakery & coffee', catId: foodCat.id, acctId: cash.id }
    ];

    const todayDay = new Date().getUTCDate();
    for (const monthOffset of [-2, -1, 0]) {
      for (const entry of monthlyEntries) {
        if (monthOffset === 0 && entry.day > todayDay) continue;
        // Small natural variance across months so charts have realistic variation
        const variance =
          entry.type === 'income' || entry.catId === billsCat.id
            ? 0
            : (monthOffset + 2) * 210;
        createTransaction(handle, userId, {
          type: entry.type,
          amountCents: entry.amountCents + variance,
          date: isoDateInMonth(monthOffset, entry.day),
          description: entry.description,
          categoryId: entry.catId,
          accountId: entry.acctId,
          notes: entry.notes
        });
      }
    }

    // 3. One split purchase with a sanitized PNG receipt attached
    const splitResult = createTransaction(handle, userId, {
      type: 'expense',
      amountCents: 6_800,
      date: isoDateOffset(-2),
      description: 'Green Market run',
      categoryId: foodCat.id,
      accountId: card.id,
      notes: 'Groceries + household supplies',
      splits: [
        { categoryId: foodCat.id, amountCents: 4_250, note: 'Produce & bakery' },
        { categoryId: shoppingCat.id, amountCents: 2_550, note: 'Soap & LED bulbs' }
      ]
    });

    const rawPng = await generateDemoReceiptPng();
    const sanitized = await sanitizeReceiptImage(rawPng, 'image/png');
    writeReceiptFile(userId, sanitized.fileName, sanitized.buffer, dbPath);
    handle.db
      .insert(transactionReceipts)
      .values({
        id: randomUUID(),
        ownerId: userId,
        transactionId: splitResult.id,
        fileName: sanitized.fileName,
        mimeType: sanitized.mimeType,
        sizeBytes: sanitized.sizeBytes,
        width: sanitized.width,
        height: sanitized.height,
        createdAt: Date.now()
      })
      .run();

    // 4. Four savings goals with realistic progress
    const g1 = createGoal(handle, userId, {
      name: 'Emergency fund',
      targetCents: 600_000,
      monthlyContributionCents: 30_000,
      targetDate: isoDateOffset(240),
      accountId: savingsId
    });
    recordGoalContribution(handle, userId, { goalId: g1, signedAmountCents: 380_000, date: isoDateOffset(-40), note: 'Initial reserve' });

    const g2 = createGoal(handle, userId, {
      name: 'Summer holiday',
      targetCents: 180_000,
      monthlyContributionCents: 20_000,
      targetDate: isoDateOffset(150),
      accountId: savingsId
    });
    recordGoalContribution(handle, userId, { goalId: g2, signedAmountCents: 95_000, date: isoDateOffset(-18), note: 'Monthly set-aside' });

    const g3 = createGoal(handle, userId, {
      name: 'New laptop',
      targetCents: 140_000,
      monthlyContributionCents: 15_000,
      targetDate: isoDateOffset(190),
      accountId: savingsId
    });
    recordGoalContribution(handle, userId, { goalId: g3, signedAmountCents: 42_000, date: isoDateOffset(-10) });

    const g4 = createGoal(handle, userId, {
      name: 'Bike upgrade',
      targetCents: 75_000,
      monthlyContributionCents: 10_000,
      targetDate: isoDateOffset(110),
      accountId: bank.id
    });
    recordGoalContribution(handle, userId, { goalId: g4, signedAmountCents: 52_500, date: isoDateOffset(-5) });

    // 5. Four one-tap favorites
    createFavorite(handle, userId, { name: 'Morning coffee', type: 'expense', amountCents: 380, categoryId: foodCat.id, accountId: card.id });
    createFavorite(handle, userId, { name: 'Quick lunch', type: 'expense', amountCents: 1_250, categoryId: foodCat.id, accountId: card.id });
    createFavorite(handle, userId, { name: 'Metro ticket', type: 'expense', amountCents: 240, categoryId: transportCat.id, accountId: card.id });
    createFavorite(handle, userId, { name: 'Weekly groceries', type: 'expense', amountCents: 6_500, categoryId: foodCat.id, accountId: card.id });

    // 6. Owed & owing entries (one each way, with partial payment)
    createDebt(handle, userId, {
      direction: 'owed_to_me',
      personName: 'Sam',
      amountCents: 4_500,
      dueDate: isoDateOffset(14),
      note: 'Concert tickets'
    });
    const owingId = createDebt(handle, userId, {
      direction: 'i_owe',
      personName: 'Maya',
      amountCents: 6_000,
      dueDate: isoDateOffset(6),
      note: 'Shared cabin deposit'
    });
    recordDebtPayment(handle, userId, owingId, {
      amountCents: 2_000,
      date: isoDateOffset(-3),
      note: 'First part'
    });

    console.log(`Seeded Peel demo database at ${dbPath} (user: ${DEMO_USER} / ${DEMO_PASS})`);
  } finally {
    handle.sqlite.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]).endsWith('seed-demo.ts');
if (isDirectRun) {
  seedDemoDatabase().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
