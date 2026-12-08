import { describe, expect, it } from 'vitest';
import {
  buildTransactionsCsv,
  formatCentsForCsv,
  sanitizeCsvCell
} from '#lib/domain/csv';

describe('CSV export and formula injection protection', () => {
  it('neutralizes dangerous spreadsheet formula prefixes even after whitespace', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell('  =HYPERLINK("http://evil")')).toBe(`"'  =HYPERLINK(""http://evil"")"`);
    expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
  });

  it('escapes quotes, commas, and newlines per RFC 4180', () => {
    expect(sanitizeCsvCell('Coffee, "large"')).toBe('"Coffee, ""large"""');
    expect(sanitizeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(sanitizeCsvCell('Lunch')).toBe('Lunch');
  });

  it('formats signed integer cents cleanly without floating point', () => {
    expect(formatCentsForCsv(-1250)).toBe('-12.50');
    expect(formatCentsForCsv(145000)).toBe('1450.00');
    expect(formatCentsForCsv(-5)).toBe('-0.05');
  });

  it('builds a full CSV document with headers and sanitized rows', () => {
    const csv = buildTransactionsCsv([
      {
        date: '2026-12-08',
        description: '=1+1',
        type: 'expense',
        category: 'Food',
        account: 'Card',
        signedAmountCents: -1250,
        currency: 'EUR',
        notes: 'With, comma'
      }
    ]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Date,Description,Type,Category,Account,Amount,Currency,Notes');
    expect(lines[1]).toBe(`2026-12-08,'=1+1,expense,Food,Card,-12.50,EUR,"With, comma"`);
  });
});
