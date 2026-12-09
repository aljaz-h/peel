import { createHash, randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { isValidIsoDate } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import { accounts, categories, transactions } from '#lib/server/db/schema';
import type { RequestHandler } from './$types';

const ImportRowSchema = z.object({
  date: z.string().refine(isValidIsoDate, 'Invalid date'),
  description: z.string().trim().min(1).max(300),
  signedAmountCents: z.number().int().refine((n) => n !== 0),
  categoryName: z.string().max(100).nullable().optional(),
  notes: z.string().max(500).nullable().optional()
});

const ImportPayloadSchema = z.object({
  accountId: z.string().min(1),
  rows: z.array(ImportRowSchema).min(1).max(50000)
});

function computeImportHash(
  accountId: string,
  date: string,
  signedAmountCents: number,
  description: string
): string {
  return createHash('sha256')
    .update(`${accountId}|${date}|${signedAmountCents}|${description.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 32);
}

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  const contentLen = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
  if (Number.isFinite(contentLen) && contentLen > 15 * 1024 * 1024) {
    return json({ error: 'CSV import payload exceeds 15 MB limit.' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const parsed = ImportPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid CSV import payload.' },
      { status: 400 }
    );
  }

  const handle = getDbHandle();
  const acct = handle.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, parsed.data.accountId), eq(accounts.ownerId, ownerId)))
    .get();
  if (!acct) {
    return json({ error: 'Selected account not found.' }, { status: 400 });
  }

  const ownerCats = handle.db
    .select({ id: categories.id, name: categories.name, kind: categories.kind })
    .from(categories)
    .where(and(eq(categories.ownerId, ownerId), isNull(categories.archivedAt)))
    .all();

  const catLookup = new Map<string, string>();
  for (const c of ownerCats) {
    catLookup.set(`${c.kind}:${c.name.trim().toLowerCase()}`, c.id);
  }

  // Load existing hashes for owner to skip duplicates cleanly
  const existingRows = handle.sqlite
    .prepare(
      `SELECT import_hash AS h FROM transactions
       WHERE owner_id = ? AND import_hash IS NOT NULL`
    )
    .all(ownerId) as Array<{ h: string }>;
  const existingHashes = new Set(existingRows.map((r) => r.h));

  let imported = 0;
  let skippedDuplicates = 0;
  const now = Date.now();

  const insertStmt = handle.sqlite.prepare(
    `INSERT INTO transactions (
       id, owner_id, client_id, type, signed_amount_cents, transfer_group_id,
       date, description, category_id, account_id, recurring_rule_id, recurring_due_date,
       import_hash, notes, deleted_at, created_at, updated_at
     ) VALUES (?, ?, NULL, ?, ?, NULL, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?, ?)`
  );

  const runBatch = handle.sqlite.transaction(() => {
    for (const row of parsed.data.rows) {
      const hash = computeImportHash(
        parsed.data.accountId,
        row.date,
        row.signedAmountCents,
        row.description
      );
      if (existingHashes.has(hash)) {
        skippedDuplicates += 1;
        continue;
      }

      const type = row.signedAmountCents > 0 ? 'income' : 'expense';
      const catId = row.categoryName
        ? (catLookup.get(`${type}:${row.categoryName.trim().toLowerCase()}`) ?? null)
        : null;

      insertStmt.run(
        randomUUID(),
        ownerId,
        type,
        row.signedAmountCents,
        row.date,
        row.description,
        catId,
        parsed.data.accountId,
        hash,
        row.notes ?? null,
        now,
        now
      );
      existingHashes.add(hash);
      imported += 1;
    }
  });

  runBatch();
  return json({ ok: true, imported, skippedDuplicates });
};
