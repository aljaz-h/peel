import { describe, expect, it } from 'vitest';
import {
  parseQuickEntry,
  rankSuggestions,
  type HistorySuggestion
} from '#lib/domain/quick-entry';

describe('quick-entry parser and suggestion ranker', () => {
  it('parses leading and trailing amounts with descriptions', () => {
    expect(parseQuickEntry('12.50 lunch')).toEqual({
      amountCents: 1250,
      description: 'Lunch',
      inferredType: null
    });

    expect(parseQuickEntry('coffee 3,80')).toEqual({
      amountCents: 380,
      description: 'Coffee',
      inferredType: null
    });

    expect(parseQuickEntry('+1450 paycheck')).toEqual({
      amountCents: 145000,
      description: 'Paycheck',
      inferredType: 'income'
    });

    expect(parseQuickEntry('-46.20 groceries')).toEqual({
      amountCents: 4620,
      description: 'Groceries',
      inferredType: 'expense'
    });

    expect(parseQuickEntry('€9.00 cinema ticket')).toEqual({
      amountCents: 900,
      description: 'Cinema ticket',
      inferredType: null
    });
  });

  it('handles description-only or empty inputs gracefully', () => {
    expect(parseQuickEntry('')).toEqual({
      amountCents: null,
      description: '',
      inferredType: null
    });
    expect(parseQuickEntry('bus pass')).toEqual({
      amountCents: null,
      description: 'Bus pass',
      inferredType: null
    });
  });

  it('ranks prefix matches above substring matches and by frequency', () => {
    const history: HistorySuggestion[] = [
      { description: 'Office lunch', categoryId: 'food', accountId: 'card', lastAmountCents: 1200, type: 'expense', count: 10 },
      { description: 'Lunch', categoryId: 'food', accountId: 'card', lastAmountCents: 1250, type: 'expense', count: 4 },
      { description: 'Lunchbox', categoryId: 'shop', accountId: 'card', lastAmountCents: 1500, type: 'expense', count: 1 },
      { description: 'Groceries', categoryId: 'food', accountId: 'card', lastAmountCents: 4620, type: 'expense', count: 8 }
    ];

    const matches = rankSuggestions(history, 'lunch');
    expect(matches.map((m) => m.description)).toEqual(['Lunch', 'Lunchbox', 'Office lunch']);
  });
});
