/**
 * RFC-4180 CSV serialization with spreadsheet formula-injection protection.
 * Neutralizes any cell whose trimmed or raw start is =, +, -, @, tab, or CR
 * by prefixing a single quote (') so Excel / LibreOffice / Sheets never execute formulas.
 */

const FORMULA_PREFIX_RE = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;

export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);

  if (text.length > 0 && FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function formatCentsForCsv(signedCents: number): string {
  const isNeg = signedCents < 0;
  const abs = Math.abs(signedCents);
  const major = Math.floor(abs / 100);
  const minor = String(abs % 100).padStart(2, '0');
  return `${isNeg ? '-' : ''}${major}.${minor}`;
}

export interface CsvTransactionRow {
  date: string;
  description: string;
  type: string;
  category: string;
  account: string;
  signedAmountCents: number;
  currency: string;
  notes: string | null;
}

export const CSV_HEADERS = [
  'Date',
  'Description',
  'Type',
  'Category',
  'Account',
  'Amount',
  'Currency',
  'Notes'
] as const;

export function serializeTransactionCsvRow(row: CsvTransactionRow): string {
  // Numeric amount column is formatted cleanly (strictly digits + optional leading minus)
  // so spreadsheet totals work while text columns are strictly formula-sanitized.
  const amountText = formatCentsForCsv(row.signedAmountCents);
  return [
    sanitizeCsvCell(row.date),
    sanitizeCsvCell(row.description),
    sanitizeCsvCell(row.type),
    sanitizeCsvCell(row.category),
    sanitizeCsvCell(row.account),
    amountText,
    sanitizeCsvCell(row.currency),
    sanitizeCsvCell(row.notes ?? '')
  ].join(',');
}

export function buildTransactionsCsv(rows: readonly CsvTransactionRow[]): string {
  const lines = [CSV_HEADERS.join(',')];
  for (const row of rows) {
    lines.push(serializeTransactionCsvRow(row));
  }
  return lines.join('\r\n') + '\r\n';
}
