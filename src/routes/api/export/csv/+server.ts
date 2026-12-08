import { CSV_HEADERS, serializeTransactionCsvRow } from '#lib/domain/csv';
import { todayInTimezone } from '#lib/domain/dates';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
  const ownerId = locals.user!.id;
  const currency = locals.settings.currencyCode;
  const today = todayInTimezone(locals.settings.timezone);
  const { sqlite } = getDbHandle();

  const stmt = sqlite.prepare(
    `SELECT
       t.date,
       t.description,
       t.type,
       COALESCE(c.name, '') AS category,
       a.name AS account,
       t.signed_amount_cents AS signedAmountCents,
       t.notes
     FROM transactions t
     JOIN accounts a ON a.id = t.account_id
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.owner_id = ? AND t.deleted_at IS NULL
     ORDER BY t.date DESC, t.id DESC`
  );

  // Stream rows in chunks so even 500,000 rows export smoothly with low memory
  const encoder = new TextEncoder();
  const iterator = stmt.iterate(ownerId) as IterableIterator<{
    date: string;
    description: string;
    type: string;
    category: string;
    account: string;
    signedAmountCents: number;
    notes: string | null;
  }>;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`${CSV_HEADERS.join(',')}\r\n`));
    },
    pull(controller) {
      const lines: string[] = [];
      for (let i = 0; i < 1000; i++) {
        const next = iterator.next();
        if (next.done) {
          if (lines.length > 0) {
            controller.enqueue(encoder.encode(`${lines.join('\r\n')}\r\n`));
          }
          controller.close();
          return;
        }
        lines.push(serializeTransactionCsvRow({ ...next.value, currency }));
      }
      controller.enqueue(encoder.encode(`${lines.join('\r\n')}\r\n`));
    }
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="peel-transactions-${today}.csv"`,
      'cache-control': 'no-store'
    }
  });
};
