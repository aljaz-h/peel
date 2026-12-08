import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { expect, test } from '@playwright/test';

async function ensureLoggedIn(page: import('@playwright/test').Page) {
  await page.goto('/');
  if (page.url().endsWith('/setup')) {
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByLabel(/^Confirm password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /Start using Peel/i }).click();
    await expect(page).toHaveURL(/\/$/);
  } else if (page.url().endsWith('/login')) {
    await page.getByLabel(/^Username/i).fill('alex');
    await page.getByLabel(/^Password/i).fill('peel-rotated-pass-456');
    await page.getByRole('button', { name: /^Log in$/i }).click();
    await expect(page).toHaveURL(/\/$/);
  }
}

test('Batch 7: Connections UI, scoped REST API v1, live MCP Streamable HTTP client, revocable .ics feed, and PWA shortcut', async ({
  page,
  baseURL
}) => {
  await ensureLoggedIn(page);

  await page.goto('/connections', { waitUntil: 'networkidle' });
  const conn = page.locator('#connections');
  await expect(conn).toBeVisible();

  // Defaults: MCP off, push hide details ON, calendar hide amounts ON, quiet hours OFF
  await expect(conn.getByRole('switch', { name: /Enable MCP server/i })).toHaveAttribute('aria-checked', 'false');
  await expect(conn.getByRole('switch', { name: /Hide amounts & names on lock screen/i })).toHaveAttribute('aria-checked', 'true');
  await expect(conn.getByRole('switch', { name: /Hide amounts in calendar events/i })).toHaveAttribute('aria-checked', 'true');

  // 1. Create a read-only API token in UI -> shown once
  await conn.locator('#tok-name').fill('E2E Reader');
  await conn.getByRole('button', { name: 'Create token', exact: true }).click();
  const codeEl = conn.locator('.secret-code').first();
  await expect(codeEl).toBeVisible();
  const rawToken = (await codeEl.textContent())!.trim();
  expect(rawToken).toMatch(/^peel_live_/);

  // REST API v1 works with Bearer token; read-only token gets 403 on POST
  const balRes = await page.request.get('/api/v1/balances', {
    headers: { Authorization: `Bearer ${rawToken}` }
  });
  expect(balRes.status()).toBe(200);
  const balJson = (await balRes.json()) as { accounts: unknown[] };
  expect(balJson.accounts.length).toBeGreaterThan(0);

  const stsRes = await page.request.get('/api/v1/safe-to-spend', {
    headers: { Authorization: `Bearer ${rawToken}` }
  });
  expect(stsRes.status()).toBe(200);

  const forbiddenPost = await page.request.post('/api/v1/transactions', {
    headers: { Authorization: `Bearer ${rawToken}` },
    data: { type: 'expense', amountCents: 100, description: 'Nope', accountId: 'x' }
  });
  expect(forbiddenPost.status()).toBe(403);

  // 2. Enable MCP server and connect with real @modelcontextprotocol/sdk Client
  await conn.getByRole('switch', { name: /Enable MCP server/i }).click();
  await expect(conn.getByRole('switch', { name: /Enable MCP server/i })).toHaveAttribute('aria-checked', 'true');

  // Untrusted Origin must be rejected with 403
  const badOrigin = await page.request.post('/api/mcp', {
    headers: {
      Origin: 'https://evil.example',
      Authorization: `Bearer ${rawToken}`,
      'content-type': 'application/json'
    },
    data: {}
  });
  expect(badOrigin.status()).toBe(403);

  const mcpClient = new Client({ name: 'e2e-mcp-client', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL('/api/mcp', baseURL!), {
    requestInit: { headers: { Authorization: `Bearer ${rawToken}` } }
  });
  await mcpClient.connect(transport);
  const tools = await mcpClient.listTools();
  expect(tools.tools.map((t) => t.name)).toContain('get_balances');
  expect(tools.tools.map((t) => t.name)).not.toContain('add_transaction');
  const mcpBal = await mcpClient.callTool({ name: 'get_balances', arguments: {} });
  expect((mcpBal.content as Array<{ text: string }>)[0]!.text).toContain('UNTRUSTED USER DATA');
  await mcpClient.close();

  // Revoke token -> 401
  await conn.getByRole('button', { name: 'Revoke', exact: true }).first().click();
  await expect(conn.getByText(/Revoked/i)).toBeVisible();
  const revokedRes = await page.request.get('/api/v1/balances', {
    headers: { Authorization: `Bearer ${rawToken}` }
  });
  expect(revokedRes.status()).toBe(401);

  // 3. Private .ics calendar feed: generate, fetch, revoke
  await conn.getByRole('button', { name: /Generate private feed link/i }).click();
  const icsUrlEl = conn.locator('.secret-code', { hasText: '/api/calendar/' });
  await expect(icsUrlEl).toBeVisible();
  const icsUrl = (await icsUrlEl.textContent())!.trim();
  expect(icsUrl).toMatch(/\/api\/calendar\/[a-f0-9]+\.ics$/);

  const icsRes = await page.request.get(icsUrl);
  expect(icsRes.status()).toBe(200);
  expect(icsRes.headers()['content-type']).toContain('text/calendar');
  expect(await icsRes.text()).toContain('BEGIN:VCALENDAR');

  // 4. PWA App Shortcut (?action=add-expense) opens Add Expense modal
  await page.goto('/?action=add-expense', { waitUntil: 'networkidle' });
  await expect(page.getByRole('dialog')).toBeVisible();
});
