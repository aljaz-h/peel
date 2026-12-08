import { getCurrencyOption } from '#lib/config';

/**
 * Pure integer-cent money utilities.
 * Never uses floating-point arithmetic for monetary math.
 */

export const MAX_SAFE_CENTS = 9_999_999_999_99; // ~100 billion in minor units

/**
 * Parse a decimal currency string (e.g. "12.50", "-42.5", "1,234.56", "12,50")
 * strictly into integer cents without floating-point rounding errors.
 * Returns null if invalid.
 */
export function parseMoneyToCents(input: string): number | null {
  const raw = input.trim().replace(/\s+/g, '');
  if (!raw) return null;

  // Strip optional leading currency symbol or sign
  let sign = 1;
  let cleaned = raw;
  if (cleaned.startsWith('-')) {
    sign = -1;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  // Strip common currency symbols at start or end
  cleaned = cleaned.replace(/^[€$£¥]|^[A-Z]{2,3}\$?|[€$£¥]$/g, '').trim();
  if (!cleaned) return null;

  // Normalize thousands/decimal separators:
  // If both ',' and '.' exist, whichever appears last is the decimal separator.
  // If only ',' exists and has 1-2 digits after it (and appears once), treat as decimal separator.
  let normalized = cleaned;
  const lastDot = normalized.lastIndexOf('.');
  const lastComma = normalized.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      // European style: 1.234,56
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK style: 1,234.56
      normalized = normalized.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const commaCount = (normalized.match(/,/g) ?? []).length;
    const fractionalPart = normalized.slice(lastComma + 1);
    if (commaCount === 1 && fractionalPart.length <= 2) {
      normalized = normalized.replace(',', '.');
    } else if (/^\d{1,3}(,\d{3})+$/.test(normalized)) {
      // Thousands-only grouping like 1,450
      normalized = normalized.replace(/,/g, '');
    } else {
      return null;
    }
  }

  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) {
    return null;
  }

  const [wholeStr = '0', fracStr = ''] = normalized.split('.');
  const whole = Number.parseInt(wholeStr, 10);
  const paddedFrac = fracStr.padEnd(2, '0');
  const frac = Number.parseInt(paddedFrac, 10);

  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(frac)) {
    return null;
  }

  const total = whole * 100 + frac;
  if (!Number.isSafeInteger(total) || total > MAX_SAFE_CENTS) {
    return null;
  }

  return total === 0 ? 0 : sign * total;
}

export function assertIntegerCents(value: number, label = 'amount'): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer number of cents, got ${value}`);
  }
  return value;
}

export function addCents(...values: number[]): number {
  let sum = 0;
  for (const v of values) {
    sum += assertIntegerCents(v);
  }
  return assertIntegerCents(sum, 'sum');
}

export function subtractCents(a: number, b: number): number {
  return assertIntegerCents(assertIntegerCents(a) - assertIntegerCents(b), 'difference');
}

/**
 * Divide integer cents evenly across `parts` with remainder distributed
 * to the first parts so the sum of parts equals the exact total.
 */
export function splitCentsEvenly(totalCents: number, parts: number): number[] {
  assertIntegerCents(totalCents, 'totalCents');
  if (!Number.isInteger(parts) || parts <= 0) {
    throw new RangeError('parts must be a positive integer');
  }
  const sign = totalCents < 0 ? -1 : 1;
  const abs = Math.abs(totalCents);
  const base = Math.floor(abs / parts);
  const remainder = abs % parts;
  return Array.from({ length: parts }, (_, idx) => {
    const val = base + (idx < remainder ? 1 : 0);
    return val === 0 ? 0 : sign * val;
  });
}

export interface FormatMoneyOptions {
  currencyCode?: string;
  locale?: string;
  showSign?: boolean;
  hideWholeDecimals?: boolean;
}

/**
 * Format integer cents into a localized currency string using pure integer decomposition.
 */
export function formatCents(cents: number, options: FormatMoneyOptions = {}): string {
  assertIntegerCents(cents);
  const currency = getCurrencyOption(options.currencyCode ?? 'EUR');
  const locale = options.locale ?? currency.locale;

  const isNeg = cents < 0;
  const abs = Math.abs(cents);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;

  const hideDecimals = options.hideWholeDecimals && minor === 0;
  const majorFormatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0
  }).format(major);

  const decimalSeparator =
    new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === 'decimal')?.value ?? '.';

  const numberPart = hideDecimals
    ? majorFormatted
    : `${majorFormatted}${decimalSeparator}${String(minor).padStart(2, '0')}`;

  const signPrefix = isNeg ? '−' : options.showSign && cents > 0 ? '+' : '';

  // Match symbol placement (prefix for €, $, £; suffix for kr, zł, CHF)
  const suffixCurrencies = new Set(['SEK', 'NOK', 'DKK', 'PLN']);
  if (suffixCurrencies.has(currency.code)) {
    return `${signPrefix}${numberPart} ${currency.symbol}`;
  }
  if (currency.code === 'CHF') {
    return `${signPrefix}CHF ${numberPart}`;
  }
  return `${signPrefix}${currency.symbol}${numberPart}`;
}

/**
 * Split integer cents into sign, symbol, major, and minor parts for hero typography
 * (e.g. big €412 + smaller .50).
 */
export function formatCentsParts(cents: number, currencyCode = 'EUR') {
  assertIntegerCents(cents);
  const currency = getCurrencyOption(currencyCode);
  const isNegative = cents < 0;
  const abs = Math.abs(cents);
  const major = Math.floor(abs / 100);
  const minor = abs % 100;

  return {
    isNegative,
    symbol: currency.symbol,
    major: new Intl.NumberFormat(currency.locale, { maximumFractionDigits: 0 }).format(major),
    minor: String(minor).padStart(2, '0'),
    decimalSeparator:
      new Intl.NumberFormat(currency.locale)
        .formatToParts(1.1)
        .find((p) => p.type === 'decimal')?.value ?? '.'
  };
}
