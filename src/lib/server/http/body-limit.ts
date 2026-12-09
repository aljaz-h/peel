/**
 * Per-route request body size caps enforced early in hooks.server.ts.
 *
 * Production Docker sets adapter-node's global BODY_SIZE_LIMIT to 120 MB so
 * authenticated backup restores and receipt uploads work, while this module
 * keeps all unauthenticated and standard JSON/form routes tightly capped at 64 KB.
 */

export const DEFAULT_MAX_BODY_BYTES = 64 * 1024; // 64 KB
export const RECEIPT_UPLOAD_MAX_BYTES = 12 * 1024 * 1024; // 12 MB
export const CSV_IMPORT_MAX_BYTES = 15 * 1024 * 1024; // 15 MB
export const BACKUP_UPLOAD_MAX_BYTES = 110 * 1024 * 1024; // 110 MB

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function resolveMaxBodyBytes(pathname: string, isAuthenticated: boolean): number {
  if (!isAuthenticated) {
    return DEFAULT_MAX_BODY_BYTES;
  }
  if (pathname === '/api/backup/restore' || pathname === '/api/backup/encrypted') {
    return BACKUP_UPLOAD_MAX_BYTES;
  }
  if (pathname === '/api/import/csv') {
    return CSV_IMPORT_MAX_BYTES;
  }
  if (pathname === '/api/receipts') {
    return RECEIPT_UPLOAD_MAX_BYTES;
  }
  return DEFAULT_MAX_BODY_BYTES;
}

export function checkBodySizeLimit(
  request: Request,
  pathname: string,
  isAuthenticated: boolean
): { ok: true; maxBytes: number } | { ok: false; contentLength: number; maxBytes: number } {
  const maxBytes = resolveMaxBodyBytes(pathname, isAuthenticated);
  if (!BODY_METHODS.has(request.method.toUpperCase())) {
    return { ok: true, maxBytes };
  }

  const rawHeader = request.headers.get('content-length');
  if (rawHeader !== null && rawHeader.trim() !== '') {
    const parsed = Number.parseInt(rawHeader.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxBytes) {
      return {
        ok: false,
        contentLength: Number.isFinite(parsed) ? parsed : -1,
        maxBytes
      };
    }
  }

  return { ok: true, maxBytes };
}
