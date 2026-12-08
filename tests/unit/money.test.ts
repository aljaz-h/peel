import { describe, expect, it } from 'vitest';
import {
  addCents,
  assertIntegerCents,
  formatCents,
  formatCentsParts,
  parseMoneyToCents,
  splitCentsEvenly,
  subtractCents
} from '#lib/domain/money';

describe('money math (integer cents)', () => {
  it('parses decimal amounts without floating point drift', () => {
    expect(parseMoneyToCents('12.50')).toBe(1250);
    expect(parseMoneyToCents('0.10')).toBe(10);
    expect(parseMoneyToCents('0.20')).toBe(20);
    expect(parseMoneyToCents('19.99')).toBe(1999);
    expect(parseMoneyToCents('1,450')).toBe(145000);
    expect(parseMoneyToCents('1,450.50')).toBe(145050);
    expect(parseMoneyToCents('1.450,50')).toBe(145050);
    expect(parseMoneyToCents('12,5')).toBe(1250);
    expect(parseMoneyToCents('€412.50')).toBe(41250);
    expect(parseMoneyToCents('-187.50')).toBe(-18750);
    expect(parseMoneyToCents('0')).toBe(0);
    expect(parseMoneyToCents('-0.00')).toBe(0);
  });

  it('rejects malformed or overly precise inputs', () => {
    expect(parseMoneyToCents('')).toBeNull();
    expect(parseMoneyToCents('abc')).toBeNull();
    expect(parseMoneyToCents('12.345')).toBeNull();
    expect(parseMoneyToCents('12..34')).toBeNull();
    expect(parseMoneyToCents('1,2,3')).toBeNull();
  });

  it('adds and subtracts cents accurately (no 0.1 + 0.2 bug)', () => {
    expect(addCents(10, 20)).toBe(30);
    expect(subtractCents(41250, 60000)).toBe(-18750);
    expect(() => assertIntegerCents(12.5)).toThrow();
    expect(() => assertIntegerCents(Number.NaN)).toThrow();
  });

  it('splits cents evenly while preserving the exact total', () => {
    expect(splitCentsEvenly(1000, 3)).toEqual([334, 333, 333]);
    expect(splitCentsEvenly(-1000, 3)).toEqual([-334, -333, -333]);
    expect(splitCentsEvenly(60000, 3)).toEqual([20000, 20000, 20000]);
  });

  it('formats cents with currency, sign, and whole-number options', () => {
    expect(formatCents(41250, { currencyCode: 'EUR' })).toBe('€412.50');
    expect(formatCents(-18750, { currencyCode: 'EUR' })).toBe('−€187.50');
    expect(formatCents(145000, { currencyCode: 'EUR', showSign: true })).toBe('+€1,450.00');
    expect(formatCents(145000, { currencyCode: 'EUR', hideWholeDecimals: true })).toBe('€1,450');
    expect(formatCents(2599, { currencyCode: 'USD' })).toBe('$25.99');
  });

  it('decomposes cents for split hero number display', () => {
    expect(formatCentsParts(41250, 'EUR')).toEqual({
      isNegative: false,
      symbol: '€',
      major: '412',
      minor: '50',
      decimalSeparator: '.'
    });
  });
});
