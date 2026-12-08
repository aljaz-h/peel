import { json } from '@sveltejs/kit';
import { restoreOwnerBackup } from '#lib/server/backup';
import {
  decryptBackupBytes,
  listEncryptedBackupsOnDisk,
  runEncryptedBackupToDisk
} from '#lib/server/backup/encrypted';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
  return json({
    passphraseConfigured: (process.env.BACKUP_PASSPHRASE ?? '').trim().length >= 8,
    backups: listEncryptedBackupsOnDisk()
  });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.user!.id;
  const contentType = request.headers.get('content-type') ?? '';
  const handle = getDbHandle();

  // Restore an uploaded .peelenc encrypted backup
  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    const file = formData.get('file');
    const passphrase = String(formData.get('passphrase') ?? '').trim();

    if (!(file instanceof File) || passphrase.length < 8) {
      return json(
        { error: 'Provide both an encrypted .peelenc file and its passphrase.' },
        { status: 400 }
      );
    }

    try {
      const buf = Buffer.from(await file.arrayBuffer());
      const decryptedJson = decryptBackupBytes(buf, passphrase);
      const parsed = JSON.parse(decryptedJson) as unknown;
      const restored = restoreOwnerBackup(handle, ownerId, parsed);
      return json({ ok: true, restored });
    } catch {
      return json(
        { error: 'Could not decrypt backup. Check your passphrase and file.' },
        { status: 400 }
      );
    }
  }

  // Run encrypted backup now to /data/backups
  try {
    const result = runEncryptedBackupToDisk(handle, ownerId);
    return json({ ok: true, fileName: result.fileName, bytes: result.bytes });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Encrypted backup failed.' },
      { status: 400 }
    );
  }
};
