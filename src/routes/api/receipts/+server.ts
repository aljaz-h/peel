import { json } from '@sveltejs/kit';
import { getDbHandle } from '#lib/server/db';
import { attachTransactionReceipt } from '#lib/server/queries/transactions';
import { sanitizeReceiptImage, writeReceiptFile } from '#lib/server/receipts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  const contentLen = Number.parseInt(request.headers.get('content-length') ?? '0', 10);
  if (Number.isFinite(contentLen) && contentLen > 12 * 1024 * 1024) {
    return json({ error: 'Receipt upload exceeds 10 MB limit.' }, { status: 413 });
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return json({ error: 'Expected multipart form upload.' }, { status: 400 });
  }

  const transactionId = String(formData.get('transactionId') ?? '').trim();
  const file = formData.get('file');
  if (!transactionId || !(file instanceof File)) {
    return json({ error: 'Provide both transactionId and an image file.' }, { status: 400 });
  }

  try {
    const rawBuf = Buffer.from(await file.arrayBuffer());
    const sanitized = await sanitizeReceiptImage(rawBuf, file.type);
    const handle = getDbHandle();
    writeReceiptFile(ownerId, sanitized.fileName, sanitized.buffer);
    const receipt = attachTransactionReceipt(handle, ownerId, transactionId, {
      fileName: sanitized.fileName,
      mimeType: sanitized.mimeType,
      sizeBytes: sanitized.sizeBytes,
      width: sanitized.width,
      height: sanitized.height
    });
    return json({ ok: true, receipt }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not save receipt.';
    return json({ error: message }, { status: 400 });
  }
};
