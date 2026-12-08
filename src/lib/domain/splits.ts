export interface SplitPartInput {
  categoryId: string | null;
  amountCents: number;
  note?: string | null;
}

export interface SplitValidationResult {
  ok: boolean;
  error?: string;
  sumCents: number;
  remainderCents: number;
}

/**
 * Validates that a split transaction has at least 2 positive integer-cent parts
 * whose sum equals `totalCents` exactly.
 */
export function validateSplitParts(
  totalCents: number,
  parts: readonly SplitPartInput[]
): SplitValidationResult {
  if (!Number.isInteger(totalCents) || totalCents <= 0) {
    return {
      ok: false,
      error: 'Total amount must be a positive integer in cents.',
      sumCents: 0,
      remainderCents: 0
    };
  }
  if (parts.length < 2) {
    return {
      ok: false,
      error: 'A split purchase needs at least 2 parts.',
      sumCents: parts.reduce((s, p) => s + (Number.isInteger(p.amountCents) ? p.amountCents : 0), 0),
      remainderCents: totalCents
    };
  }

  let sumCents = 0;
  for (const part of parts) {
    if (!Number.isInteger(part.amountCents) || part.amountCents <= 0) {
      return {
        ok: false,
        error: 'Each split part must be greater than zero.',
        sumCents,
        remainderCents: totalCents - sumCents
      };
    }
    sumCents += part.amountCents;
  }

  const remainderCents = totalCents - sumCents;
  if (remainderCents !== 0) {
    return {
      ok: false,
      error: 'Split parts must add up to the exact total.',
      sumCents,
      remainderCents
    };
  }

  return { ok: true, sumCents, remainderCents: 0 };
}
