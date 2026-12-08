import { json } from '@sveltejs/kit';
import { getDbHandle } from '#lib/server/db';
import {
  deleteTransactionReceipt,
  getTransactionReceiptById
} from '#lib/server/queries/transactions';
import { deleteReceiptFile, readReceiptFile } from '#lib/server/receipts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const receipt = getTransactionReceiptById(handle, ownerId, params.id);
  if (!receipt) {
    return new Response('Not found', { status: 404 });
  }
  const fileBuf = readReceiptFile(ownerId, receipt.fileName);
  if (!fileBuf) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(new Uint8Array(fileBuf), {
    status: 200,
    headers: {
      'content-type': receipt.mimeType,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
      'content-disposition': `inline; filename="${receipt.fileName}"`
    }
  });
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  const ownerId = locals.user!.id;
  const handle = getDbHandle();
  const deleted = deleteTransactionReceipt(handle, ownerId, params.id);
  if (!deleted) {
    return json({ error: 'Receipt not found.' }, { status: 404 });
  }
  deleteReceiptFile(ownerId, deleted.fileName);
  return json({ ok: true });
};
