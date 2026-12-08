import { isValidIsoDate } from './dates';
import { parseMoneyToCents } from './money';

export interface ParsedCsvTable {
  headers: string[];
  rows: string[][];
  delimiter: ',' | ';';
}

export function detectDelimiter(sample: string): ',' | ';' {
  const firstLine = sample.split(/\r?\n/)[0] ?? '';
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  return semis > commas ? ';' : ',';
}

/**
 * Pure RFC-4180 CSV parser supporting quoted fields, escaped quotes (""),
 * embedded newlines, and comma or semicolon delimiters.
 */
export function parseCsvText(raw: string): ParsedCsvTable {
  const text = raw.replace(/^\uFEFF/, ''); // strip UTF-8 BOM
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell.length > 0)) rows.push(row);
  }

  const headers = rows[0] ?? [];
  const dataRows = rows.slice(1);
  return { headers, rows: dataRows, delimiter };
}

/**
 * Parses common bank CSV date formats into YYYY-MM-DD.
 */
export function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (iso) {
    const candidate = `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  // DD/MM/YYYY or DD.MM.YYYY or DD-MM-YYYY (with fallback to MM/DD/YYYY if middle > 12)
  const dmy = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (dmy) {
    const p1 = Number.parseInt(dmy[1]!, 10);
    const p2 = Number.parseInt(dmy[2]!, 10);
    const year = dmy[3]!;
    if (p2 > 12 && p1 <= 12) {
      const candidate = `${year}-${String(p1).padStart(2, '0')}-${String(p2).padStart(2, '0')}`;
      return isValidIsoDate(candidate) ? candidate : null;
    }
    const candidate = `${year}-${String(p2).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
    return isValidIsoDate(candidate) ? candidate : null;
  }

  return null;
}

export interface CsvColumnMapping {
  dateCol: number;
  descriptionCol: number;
  amountCol: number;
  categoryCol: number | null;
  notesCol: number | null;
}

export interface MappedCsvTransaction {
  date: string;
  description: string;
  type: 'expense' | 'income';
  signedAmountCents: number;
  categoryName: string | null;
  notes: string | null;
}

export function mapCsvRows(
  rows: readonly string[][],
  mapping: CsvColumnMapping
): { valid: MappedCsvTransaction[]; invalidCount: number } {
  const valid: MappedCsvTransaction[] = [];
  let invalidCount = 0;

  for (const r of rows) {
    const date = parseFlexibleDate(r[mapping.dateCol] ?? '');
    const description = (r[mapping.descriptionCol] ?? '').replace(/^'/, '').trim();
    const signedCents = parseMoneyToCents(r[mapping.amountCol] ?? '');

    if (!date || !description || signedCents === null || signedCents === 0) {
      invalidCount += 1;
      continue;
    }

    const categoryName =
      mapping.categoryCol !== null && mapping.categoryCol >= 0
        ? (r[mapping.categoryCol] ?? '').replace(/^'/, '').trim() || null
        : null;
    const notes =
      mapping.notesCol !== null && mapping.notesCol >= 0
        ? (r[mapping.notesCol] ?? '').replace(/^'/, '').trim() || null
        : null;

    valid.push({
      date,
      description,
      type: signedCents > 0 ? 'income' : 'expense',
      signedAmountCents: signedCents,
      categoryName,
      notes
    });
  }

  return { valid, invalidCount };
}
