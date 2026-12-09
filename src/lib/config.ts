export const APP_NAME = 'Peel' as const;
export const APP_VERSION = '0.8.0' as const;

export const SESSION_COOKIE_NAME = 'peel_session' as const;
export const SESSION_SHORT_MS = 1000 * 60 * 60 * 24; // 24 hours
export const SESSION_PERSISTENT_MS = 1000 * 60 * 60 * 24 * 30; // 30 days
export const MIN_PASSWORD_LENGTH = 12;

export interface CurrencyOption {
  code: string;
  symbol: string;
  label: string;
  locale: string;
  minorUnits: number;
}

export const SUPPORTED_CURRENCIES: readonly CurrencyOption[] = [
  { code: 'EUR', symbol: '€', label: 'Euro (€)', locale: 'en-IE', minorUnits: 2 },
  { code: 'USD', symbol: '$', label: 'US Dollar ($)', locale: 'en-US', minorUnits: 2 },
  { code: 'GBP', symbol: '£', label: 'British Pound (£)', locale: 'en-GB', minorUnits: 2 },
  { code: 'CAD', symbol: 'CA$', label: 'Canadian Dollar (CA$)', locale: 'en-CA', minorUnits: 2 },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar (A$)', locale: 'en-AU', minorUnits: 2 },
  { code: 'CHF', symbol: 'CHF', label: 'Swiss Franc (CHF)', locale: 'de-CH', minorUnits: 2 },
  { code: 'SEK', symbol: 'kr', label: 'Swedish Krona (kr)', locale: 'sv-SE', minorUnits: 2 },
  { code: 'NOK', symbol: 'kr', label: 'Norwegian Krone (kr)', locale: 'nb-NO', minorUnits: 2 },
  { code: 'DKK', symbol: 'kr', label: 'Danish Krone (kr)', locale: 'da-DK', minorUnits: 2 },
  { code: 'PLN', symbol: 'zł', label: 'Polish Złoty (zł)', locale: 'pl-PL', minorUnits: 2 }
] as const;

export function getCurrencyOption(code: string): CurrencyOption {
  return SUPPORTED_CURRENCIES.find((c) => c.code === code) ?? SUPPORTED_CURRENCIES[0]!;
}
