import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { isValidIsoDate, todayInTimezone } from '#lib/domain/dates';
import { authenticateBearerToken } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import { createTransaction, listTransactionsPage } from '#lib/server/queries/transactions';
import type { RequestHandler } from './$types';

const AddTxSchema = z.object({
  type: z.enum(['expense', 'income']),
  amountCents: z.number().int().positive(),
  description: z.string().trim().min(1).max(200),
  accountId: z.string().min(1),
  date: z.string().refine(isValidIsoDate, 'Invalid YYYY-MM-DD date').optional(),
  categoryId: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional()
});

export const GET: RequestHandler = ({ request, url }) => {
  const handle = getDbHandle();
  const auth = authenticateBearerToken(handle, request.headers.get('authorization'));
  if (!auth) return json({ error: 'Unauthorized' }, { status: 401 });
  if (!auth.scopeRead) return json({ error: 'Forbidden: read scope required' }, { status: 403 });

  const limitRaw = Number.parseInt(url.searchParams.get('limit') ?? '30', 10);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(100, limitRaw)) : 30;
  const cursorDate = url.searchParams.get('cursorDate');
  const cursorId = url.searchParams.get('cursorId');
  const cursor = cursorDate && cursorId ? { date: cursorDate, id: cursorId } : null;

  const page = listTransactionsPage(handle, auth.ownerId, {
    limit,
    month: url.searchParams.get('month') || null,
    q: url.searchParams.get('q') || null,
    cursor
  });

  return json({
    currencyCode: auth.currencyCode,
    ...page
  });
};

export const POST: RequestHandler = async ({ request }) => {
  const handle = getDbHandle();
  const auth = authenticateBearerToken(handle, request.headers.get('authorization'));
  if (!auth) return json({ error: 'Unauthorized' }, { status: 401 });
  if (!auth.scopeWrite) {
    return json({ error: 'Forbidden: add-entries scope required' }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const parsed = AddTxSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid transaction payload.' },
      { status: 400 }
    );
  }

  try {
    const today = todayInTimezone(auth.timezone);
    const res = createTransaction(handle, auth.ownerId, {
      ...parsed.data,
      date: parsed.data.date ?? today
    });
    return json({ ok: true, id: res.id }, { status: 201 });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Could not create transaction.' },
      { status: 400 }
    );
  }
};
