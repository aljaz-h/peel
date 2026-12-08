import { parseMoneyToCents } from './money';

export interface ParsedQuickEntry {
  amountCents: number | null;
  description: string;
  inferredType: 'expense' | 'income' | null;
}

export interface HistorySuggestion {
  description: string;
  categoryId: string | null;
  accountId: string;
  lastAmountCents: number; // positive cents
  type: 'expense' | 'income';
  count: number;
}

const LEADING_AMOUNT_RE = /^([+-]?[€$£¥]?\s*\d[\d.,]*\s*[€$£¥]?)(?:\s+(.*))?$/;
const TRAILING_AMOUNT_RE = /^(.*?)\s+([+-]?[€$£¥]?\s*\d[\d.,]*\s*[€$£¥]?)$/;

function titleCaseFirst(str: string): string {
  const trimmed = str.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  return trimmed[0]!.toUpperCase() + trimmed.slice(1);
}

/**
 * Parses quick entry strings like:
 *   "12.50 lunch"     -> { amountCents: 1250, description: "Lunch", inferredType: null }
 *   "lunch 12.50"     -> { amountCents: 1250, description: "Lunch", inferredType: null }
 *   "+1450 paycheck"  -> { amountCents: 145000, description: "Paycheck", inferredType: "income" }
 *   "-9.00 cinema"    -> { amountCents: 900, description: "Cinema", inferredType: "expense" }
 */
export function parseQuickEntry(raw: string): ParsedQuickEntry {
  const input = raw.trim();
  if (!input) {
    return { amountCents: null, description: '', inferredType: null };
  }

  const leading = LEADING_AMOUNT_RE.exec(input);
  if (leading) {
    const token = leading[1]!.trim();
    const rest = (leading[2] ?? '').trim();
    const parsed = parseMoneyToCents(token);
    if (parsed !== null && parsed !== 0) {
      const inferredType = token.startsWith('+')
        ? 'income'
        : token.startsWith('-')
          ? 'expense'
          : null;
      return {
        amountCents: Math.abs(parsed),
        description: titleCaseFirst(rest),
        inferredType
      };
    }
  }

  const trailing = TRAILING_AMOUNT_RE.exec(input);
  if (trailing) {
    const rest = (trailing[1] ?? '').trim();
    const token = trailing[2]!.trim();
    const parsed = parseMoneyToCents(token);
    if (parsed !== null && parsed !== 0) {
      const inferredType = token.startsWith('+')
        ? 'income'
        : token.startsWith('-')
          ? 'expense'
          : null;
      return {
        amountCents: Math.abs(parsed),
        description: titleCaseFirst(rest),
        inferredType
      };
    }
  }

  return {
    amountCents: null,
    description: titleCaseFirst(input),
    inferredType: null
  };
}

/**
 * Filters and ranks historical suggestions against the description portion of quick entry.
 */
export function rankSuggestions(
  history: readonly HistorySuggestion[],
  query: string,
  limit = 5
): HistorySuggestion[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...history].sort((a, b) => b.count - a.count).slice(0, limit);
  }

  const scored: Array<{ item: HistorySuggestion; score: number }> = [];
  for (const item of history) {
    const hay = item.description.toLowerCase();
    if (hay === needle) {
      scored.push({ item, score: 1000 + item.count });
    } else if (hay.startsWith(needle)) {
      scored.push({ item, score: 500 + item.count });
    } else if (hay.includes(needle)) {
      scored.push({ item, score: 100 + item.count });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.description.localeCompare(b.item.description));
  return scored.slice(0, limit).map((s) => s.item);
}
