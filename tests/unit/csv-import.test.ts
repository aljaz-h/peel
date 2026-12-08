import { describe, expect, it } from 'vitest';
import { mapCsvRows, parseCsvText, parseFlexibleDate } from '#lib/domain/csv-import';

describe('CSV import parser, flexible dates, and column mapping', () => {
  it('parses RFC-4180 CSV with quotes, commas, and semicolons', () => {
    const csv = `Date,Description,Amount,Category\r\n2026-12-08,"Coffee, ""oat""",-4.50,Food\r\n01/12/2026,Paycheck,1450.00,Income\r\n`;
    const parsed = parseCsvText(csv);
    expect(parsed.delimiter).toBe(',');
    expect(parsed.headers).toEqual(['Date', 'Description', 'Amount', 'Category']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]?.[1]).toBe('Coffee, "oat"');

    const mapped = mapCsvRows(parsed.rows, {
      dateCol: 0,
      descriptionCol: 1,
      amountCol: 2,
      categoryCol: 3,
      notesCol: null
    });
    expect(mapped.invalidCount).toBe(0);
    expect(mapped.valid).toEqual([
      {
        date: '2026-12-08',
        description: 'Coffee, "oat"',
        type: 'expense',
        signedAmountCents: -450,
        categoryName: 'Food',
        notes: null
      },
      {
        date: '2026-12-01',
        description: 'Paycheck',
        type: 'income',
        signedAmountCents: 145000,
        categoryName: 'Income',
        notes: null
      }
    ]);
  });

  it('parses European semicolon CSVs and common date formats', () => {
    expect(parseFlexibleDate('08.12.2026')).toBe('2026-12-08');
    expect(parseFlexibleDate('12/25/2026')).toBe('2026-12-25');
    expect(parseFlexibleDate('2026-02-29')).toBeNull();

    const semi = parseCsvText('Date;What;Amount\n08.12.2026;Lunch;-12,50');
    expect(semi.delimiter).toBe(';');
    const mapped = mapCsvRows(semi.rows, {
      dateCol: 0,
      descriptionCol: 1,
      amountCol: 2,
      categoryCol: null,
      notesCol: null
    });
    expect(mapped.valid[0]?.signedAmountCents).toBe(-1250);
  });
});
