import { json } from '@sveltejs/kit';
import { handleMcpRequest, isAllowedMcpOrigin } from '#lib/server/connections/mcp';
import { authenticateBearerToken } from '#lib/server/connections/tokens';
import { getDbHandle } from '#lib/server/db';
import type { RequestHandler } from './$types';

async function dispatchMcp(request: Request, url: URL): Promise<Response> {
  // 1. Validate Origin header (mandatory Streamable HTTP security rule against DNS rebinding / CSRF)
  const originHeader = request.headers.get('origin');
  const configuredOrigin = process.env.ORIGIN ?? null;
  if (!isAllowedMcpOrigin(originHeader, url.origin, configuredOrigin)) {
    return json({ error: 'Forbidden: untrusted Origin header.' }, { status: 403 });
  }

  // 2. Bearer token authentication
  const handle = getDbHandle();
  const auth = authenticateBearerToken(handle, request.headers.get('authorization'));
  if (!auth) {
    return json({ error: 'Unauthorized: provide a valid Bearer API token.' }, { status: 401 });
  }
  if (!auth.mcpEnabled) {
    return json({ error: 'MCP server is disabled in Settings → Connections.' }, { status: 403 });
  }
  if (!auth.scopeRead) {
    return json({ error: 'Forbidden: read scope required.' }, { status: 403 });
  }

  return handleMcpRequest(handle, auth, request);
}

export const POST: RequestHandler = ({ request, url }) => dispatchMcp(request, url);
export const GET: RequestHandler = ({ request, url }) => dispatchMcp(request, url);
export const DELETE: RequestHandler = ({ request, url }) => dispatchMcp(request, url);
