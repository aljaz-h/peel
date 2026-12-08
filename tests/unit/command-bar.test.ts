import { describe, expect, it } from 'vitest';
import { buildCommandSuggestions } from '#lib/domain/command-bar';

const baseCtx = {
  today: '2026-12-08',
  currencyCode: 'EUR',
  locale: 'en-IE',
  blurAmounts: false,
  defaultAccount: { id: 'acc-card', name: 'Card' },
  categories: [
    { id: 'cat-food', name: 'Food', kind: 'expense' as const },
    { id: 'cat-bills', name: 'Bills', kind: 'expense' as const },
    { id: 'cat-income', name: 'Income', kind: 'income' as const }
  ],
  autoCategoryId: 'cat-food',
  unpaidBills: [
    {
      ruleId: 'r-gym',
      ruleName: 'Gym',
      amountCents: 2_900,
      originalDueDate: '2026-12-15',
      effectiveDueDate: '2026-12-15',
      accountId: 'acc-card',
      accountName: 'Card',
      categoryName: 'Bills',
      isOverdue: false
    },
    {
      ruleId: 'r-phone',
      ruleName: 'Phone',
      amountCents: 1_800,
      originalDueDate: '2026-12-12',
      effectiveDueDate: '2026-12-12',
      accountId: 'acc-card',
      accountName: 'Card',
      categoryName: 'Bills',
      isOverdue: false
    }
  ],
  favorites: [
    {
      id: 'fav-coffee',
      name: 'Coffee',
      type: 'expense' as const,
      amountCents: 250,
      categoryId: 'cat-food',
      categoryName: 'Food',
      accountId: 'acc-card',
      accountName: 'Card',
      notes: null
    }
  ]
};

describe('command bar suggestions & safe preselection', () => {
  it('preselects unambiguous quick-entry add with full preview (amount, category, account, date)', () => {
    const res = buildCommandSuggestions({ ...baseCtx, rawQuery: '12 lunch' });
    expect(res.defaultSelectedIndex).toBe(0);
    const selected = res.items[0]!;
    expect(selected.kind).toBe('add_tx');
    expect(selected.title).toContain('12.00');
    expect(selected.title).toContain('Lunch');
    expect(selected.subtitle).toContain('Food');
    expect(selected.subtitle).toContain('Card');
    expect(selected.subtitle).toContain('8 Dec');
  });

  it('preselects explicit unambiguous "pay gym" bill payment with full preview', () => {
    const res = buildCommandSuggestions({ ...baseCtx, rawQuery: 'pay gym' });
    expect(res.defaultSelectedIndex).toBe(0);
    const selected = res.items[0]!;
    expect(selected.kind).toBe('pay_bill');
    expect(selected.title).toContain('Gym');
    expect(selected.title).toContain('29.00');
    expect(selected.subtitle).toContain('Card');
    expect(selected.subtitle).toContain('15 Dec');
  });

  it('never preselects a money-changing action when input is ambiguous or empty', () => {
    // Ambiguous "gym" (could be search or pay) -> preselects safe non-money item
    const ambigGym = buildCommandSuggestions({ ...baseCtx, rawQuery: 'gym' });
    expect(ambigGym.items[ambigGym.defaultSelectedIndex]?.mutatesMoney).toBe(false);
    expect(ambigGym.items.some((i) => i.kind === 'pay_bill')).toBe(true);

    // Ambiguous "coffee" (matches favorite AND search) -> preselects safe non-money item
    const ambigFav = buildCommandSuggestions({ ...baseCtx, rawQuery: 'coffee' });
    expect(ambigFav.items[ambigFav.defaultSelectedIndex]?.mutatesMoney).toBe(false);
    expect(ambigFav.items.some((i) => i.kind === 'run_favorite')).toBe(true);

    // Ambiguous "pay" (matches 2 bills) -> does NOT preselect a money-changing action
    const ambigPay = buildCommandSuggestions({ ...baseCtx, rawQuery: 'pay' });
    expect(ambigPay.items[ambigPay.defaultSelectedIndex]?.mutatesMoney).toBe(false);

    // Empty query -> preselects safe non-money action
    const empty = buildCommandSuggestions({ ...baseCtx, rawQuery: '' });
    expect(empty.items[empty.defaultSelectedIndex]?.mutatesMoney).toBe(false);
  });

  it('masks monetary amounts when blurAmounts is enabled', () => {
    const res = buildCommandSuggestions({ ...baseCtx, rawQuery: '12 lunch', blurAmounts: true });
    expect(res.items[0]?.title).toContain('••••');
    expect(res.items[0]?.title).not.toContain('12.00');
  });
});
