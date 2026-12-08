import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsAnchored,
  addYearsAnchored,
  compareIsoDates,
  daysInMonth,
  diffDays,
  isLeapYear,
  isValidIsoDate,
  todayInTimezone
} from '#lib/domain/dates';

describe('calendar dates (YYYY-MM-DD)', () => {
  it('validates leap years and days in month', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
  });

  it('anchors monthly items on the 31st across short months and returns to the 31st', () => {
    const anchor = '2026-01-31';
    expect(addMonthsAnchored(anchor, 0)).toBe('2026-01-31');
    expect(addMonthsAnchored(anchor, 1)).toBe('2026-02-28');
    expect(addMonthsAnchored(anchor, 2)).toBe('2026-03-31');
    expect(addMonthsAnchored(anchor, 3)).toBe('2026-04-30');
    expect(addMonthsAnchored(anchor, 4)).toBe('2026-05-31');
  });

  it('handles leap-year February 29 anchoring for monthly and yearly schedules', () => {
    const leapMonthly = '2024-01-31';
    expect(addMonthsAnchored(leapMonthly, 1)).toBe('2024-02-29');
    expect(addMonthsAnchored(leapMonthly, 2)).toBe('2024-03-31');

    const leapYearly = '2024-02-29';
    expect(addYearsAnchored(leapYearly, 1)).toBe('2025-02-28');
    expect(addYearsAnchored(leapYearly, 2)).toBe('2026-02-28');
    expect(addYearsAnchored(leapYearly, 4)).toBe('2028-02-29');
  });

  it('handles day addition and subtraction across month/year boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(diffDays('2026-12-20', '2026-12-08')).toBe(12);
    expect(compareIsoDates('2026-12-08', '2026-12-20')).toBe(-1);
  });

  it('computes today in the user timezone', () => {
    // 2026-12-08T23:30:00Z is Dec 8 in UTC, Dec 9 in Asia/Tokyo (+9)
    const instant = new Date('2026-12-08T23:30:00.000Z');
    expect(todayInTimezone('UTC', instant)).toBe('2026-12-08');
    expect(todayInTimezone('Asia/Tokyo', instant)).toBe('2026-12-09');
    expect(todayInTimezone('Invalid/Zone', instant)).toBe('2026-12-08');
  });
});
