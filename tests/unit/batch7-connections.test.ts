import { createHmac } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  buildOwnerIcsFeed,
  findOwnerByCalendarToken,
  revokeCalendarFeedToken,
  rotateCalendarFeedToken
} from '#lib/server/connections/calendar-feed';
import {
  handleMcpRequest,
  isAllowedMcpOrigin,
  listMcpAccessLog
} from '#lib/server/connections/mcp';
import { classifyIpAddress, safeOutboundFetch, validateOutboundUrl } from '#lib/server/connections/ssrf';
import {
  authenticateBearerToken,
  createApiToken,
  revokeApiToken
} from '#lib/server/connections/tokens';
import { createWebhook, deliverSingleWebhook, signWebhookPayload } from '#lib/server/connections/webhooks';
import { createDatabase } from '#lib/server/db';
import { userSettings, webhooks } from '#lib/server/db/schema';
import { listPushDevices, savePushSubscription } from '#lib/server/notifications';
import {
  emitNotificationEvent,
  formatReadableSmtpError,
  isInQuietHours,
  listDeliveryLogs,
  listInboxNotifications,
  saveNotificationPref,
  sendTestEmail,
  sendTestPushToDevice
} from '#lib/server/notifications/center';
import { listAccountsWithBalances } from '#lib/server/queries/accounts';
import { createRecurringRule } from '#lib/server/queries/recurring';
import { listTransactionsPage } from '#lib/server/queries/transactions';
import { createInitialOwner } from '#lib/server/setup';

function listenServer(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve(addr.port);
    });
  });
}

describe('Batch 7: Connections (Notification Center, SSRF, Webhooks, SMTP, Push, Tokens, MCP, ICS)', () => {
  it('blocks cloud metadata & link-local URLs (including redirects) and gates private networks behind checkbox', async () => {
    expect(classifyIpAddress('169.254.169.254')).toBe('metadata_or_link_local');
    expect(classifyIpAddress('::ffff:169.254.169.254')).toBe('metadata_or_link_local');
    expect(classifyIpAddress('fe80::1')).toBe('metadata_or_link_local');
    expect(classifyIpAddress('fd00:ec2::254')).toBe('metadata_or_link_local');
    expect(classifyIpAddress('127.0.0.1')).toBe('private');
    expect(classifyIpAddress('10.0.0.5')).toBe('private');
    expect(classifyIpAddress('100.64.0.1')).toBe('private');
    expect(classifyIpAddress('8.8.8.8')).toBe('public');

    // Always blocked even with allowPrivateNetwork = true
    await expect(
      validateOutboundUrl('http://169.254.169.254/latest/meta-data', { allowPrivateNetwork: true })
    ).rejects.toThrow(/Blocked URL/i);
    await expect(
      validateOutboundUrl('http://metadata.google.internal/', { allowPrivateNetwork: true })
    ).rejects.toThrow(/Blocked URL/i);

    // Private network requires explicit checkbox
    await expect(
      validateOutboundUrl('http://127.0.0.1:8080/hook', { allowPrivateNetwork: false })
    ).rejects.toThrow(/Private network URL blocked/i);
    await expect(
      validateOutboundUrl('http://127.0.0.1:8080/hook', { allowPrivateNetwork: true })
    ).resolves.toBeInstanceOf(URL);

    // Redirect to cloud metadata is blocked even when private network is allowed
    const redirector = http.createServer((_req, res) => {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data' });
      res.end();
    });
    const port = await listenServer(redirector);
    try {
      await expect(
        safeOutboundFetch(`http://127.0.0.1:${port}/redir`, { method: 'POST' }, { allowPrivateNetwork: true })
      ).rejects.toThrow(/Blocked URL/i);
    } finally {
      redirector.close();
    }
  });

  it('delivers HMAC-signed webhooks with retries, quiet hours, restart-safe dedupe, fake SMTP, and fake Push cleanup', async () => {
    process.env.SECRETS_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'connuser',
      password: 'conn-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });

    // Quiet hours pure check (overnight 22:00 -> 08:00)
    expect(isInQuietHours(new Date('2026-12-08T23:30:00Z'), 'UTC', '22:00', '08:00')).toBe(true);
    expect(isInQuietHours(new Date('2026-12-08T07:59:00Z'), 'UTC', '22:00', '08:00')).toBe(true);
    expect(isInQuietHours(new Date('2026-12-08T12:00:00Z'), 'UTC', '22:00', '08:00')).toBe(false);

    // 1. Fake local webhook receiver (returns 503 on first attempt, 200 on retry)
    let webhookHits = 0;
    let receivedSig = '';
    let receivedTs = '';
    let receivedBody = '';
    const hookServer = http.createServer((req, res) => {
      webhookHits += 1;
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        receivedSig = String(req.headers['x-peel-signature'] ?? '');
        receivedTs = String(req.headers['x-peel-timestamp'] ?? '');
        receivedBody = raw;
        if (webhookHits === 1) {
          res.writeHead(503);
          res.end('temporary');
          return;
        }
        res.writeHead(200);
        res.end('ok');
      });
    });
    const hookPort = await listenServer(hookServer);

    // 2. Fake local SMTP server (accepts RCPT & DATA cleanly)
    let smtpReceived = '';
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      socket.write('220 localhost ESMTP FakeSMTP\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (inData) {
          smtpReceived += text;
          if (smtpReceived.includes('\r\n.\r\n')) {
            inData = false;
            socket.write('250 OK\r\n');
          }
          return;
        }
        for (const line of text.split(/\r?\n/).filter(Boolean)) {
          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
            socket.write('250-localhost\r\n250 OK\r\n');
          } else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
            socket.write('250 OK\r\n');
          } else if (upper.startsWith('DATA')) {
            inData = true;
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          } else if (upper.startsWith('QUIT')) {
            socket.write('221 Bye\r\n');
            socket.end();
          }
        }
      });
    });
    const smtpPort = await new Promise<number>((resolve) => {
      smtpServer.listen(0, '127.0.0.1', () => resolve((smtpServer.address() as net.AddressInfo).port));
    });

    let lastPushBody = '';

    try {
      // Configure webhook with signing secret
      const hookId = await createWebhook(handle, userId, {
        name: 'Local Hook',
        preset: 'generic',
        url: `http://127.0.0.1:${hookPort}/hook`,
        secret: 'whsec_test_12345',
        allowPrivateNetwork: true,
        enabled: true
      });
      const hookRow = handle.db.select().from(webhooks).where(eq(webhooks.id, hookId)).get()!;
      const deliverRes = await deliverSingleWebhook(
        hookRow,
        { eventType: 'bill_due', title: 'Rent due', body: '€1,000', url: '/subs' },
        { maxAttempts: 3, retryDelayMs: 10 }
      );
      expect(deliverRes.ok).toBe(true);
      expect(deliverRes.attempts).toBe(2); // retried once after 503!
      const expectedSig = signWebhookPayload('whsec_test_12345', Number(receivedTs), receivedBody);
      expect(receivedSig).toBe(expectedSig);
      expect(
        `sha256=${createHmac('sha256', 'whsec_test_12345').update(`${receivedTs}.${receivedBody}`).digest('hex')}`
      ).toBe(receivedSig);

      // Configure fake SMTP & send test email
      handle.db
        .update(userSettings)
        .set({
          notifyEmailEnabled: true,
          smtpHost: '127.0.0.1',
          smtpPort,
          smtpSecure: false,
          smtpFrom: 'peel@localhost',
          smtpTo: 'user@localhost'
        })
        .where(eq(userSettings.ownerId, userId))
        .run();
      const mailRes = await sendTestEmail(handle, userId);
      expect(mailRes.ok).toBe(true);
      expect(smtpReceived).toContain('Test email');
      expect(formatReadableSmtpError(new Error('connect ECONNREFUSED 127.0.0.1:25'))).toMatch(
        /Connection refused/i
      );

      // Notification center dedupe + matrix + quiet hours
      saveNotificationPref(handle, userId, {
        eventType: 'bill_due',
        inApp: true,
        push: false,
        email: false,
        webhook: true
      });
      const first = await emitNotificationEvent(handle, userId, {
        eventType: 'bill_due',
        title: 'Power due',
        body: '€50',
        url: '/subs',
        dedupeKey: 'bill:power:2026-12-10'
      });
      expect(first.inboxAdded).toBe(true);
      expect(first.webhooksSent).toBe(1);

      // Second emit with same dedupeKey must NOT duplicate inbox or webhook!
      const second = await emitNotificationEvent(handle, userId, {
        eventType: 'bill_due',
        title: 'Power due',
        body: '€50',
        url: '/subs',
        dedupeKey: 'bill:power:2026-12-10'
      });
      expect(second.inboxAdded).toBe(false);
      expect(second.webhooksSent).toBe(0);
      expect(listInboxNotifications(handle, userId)).toHaveLength(1);
      expect(listDeliveryLogs(handle, userId).length).toBeGreaterThanOrEqual(2);

      // Web Push: lock screen hides amounts & names by default; 410 Gone cleans up dead subscription
      const fakeKeyPair = (await import('node:crypto')).createECDH('prime256v1');
      fakeKeyPair.generateKeys();
      const subId = savePushSubscription(handle, userId, {
        endpoint: 'https://push.example.invalid/sub1',
        p256dh: fakeKeyPair.getPublicKey('base64url'),
        auth: Buffer.from('0123456789abcdef').toString('base64url'),
        deviceName: 'Test Phone'
      });
      expect(listPushDevices(handle, userId)).toHaveLength(1);

      // Verify lock-screen privacy (pushHideDetails=true hides "Secret Rent €1,200")
      saveNotificationPref(handle, userId, {
        eventType: 'bill_overdue',
        inApp: true,
        push: true,
        email: false,
        webhook: false
      });
      await emitNotificationEvent(handle, userId, {
        eventType: 'bill_overdue',
        title: 'Secret Rent overdue',
        body: '€1,200.00 due yesterday',
        url: '/subs',
        dedupeKey: 'bill:secret-rent:2026-12-07',
        pushSender: async (_sub, payload) => {
          lastPushBody = payload;
          return { statusCode: 201 };
        }
      });
      expect(lastPushBody).not.toContain('Secret Rent');
      expect(lastPushBody).not.toContain('1,200');
      expect(lastPushBody).toContain('/subs');

      // 410 Gone cleans up dead subscription automatically
      const pushRes = await sendTestPushToDevice(handle, userId, subId, async () => {
        throw Object.assign(new Error('Gone'), { statusCode: 410 });
      });
      expect(pushRes.ok).toBe(false);
      expect(pushRes.removedDead).toBe(true);
      expect(listPushDevices(handle, userId)).toHaveLength(0);
    } finally {
      hookServer.close();
      smtpServer.close();
      handle.sqlite.close();
    }
  });

  it('connects with a real @modelcontextprotocol/sdk Client over Streamable HTTP, enforces Origin/scopes/undo/log, and serves revocable .ics feed', async () => {
    const handle = createDatabase(':memory:');
    const { userId } = await createInitialOwner(handle, {
      username: 'mcpuser',
      password: 'mcp-password-1234',
      currencyCode: 'EUR',
      timezone: 'UTC'
    });
    const bank = listAccountsWithBalances(handle, userId).find((a) => a.name === 'Bank')!;
    createRecurringRule(handle, userId, {
      name: 'Rent',
      kind: 'bill',
      amountCents: 110000,
      frequency: 'monthly',
      anchorDate: '2026-12-18',
      trackFromDate: '2026-12-08',
      accountId: bank.id
    });

    // Enable MCP
    handle.db
      .update(userSettings)
      .set({ mcpEnabled: true })
      .where(eq(userSettings.ownerId, userId))
      .run();

    // Origin validation checks
    expect(isAllowedMcpOrigin('https://evil.example', 'http://127.0.0.1:3000', 'http://127.0.0.1:3000')).toBe(false);
    expect(isAllowedMcpOrigin('http://127.0.0.1:3000', 'http://127.0.0.1:3000', null)).toBe(true);
    expect(isAllowedMcpOrigin(null, 'http://127.0.0.1:3000', null)).toBe(true);

    // Create read-only token and read+write token
    const readTok = createApiToken(handle, userId, { name: 'ReadOnly', scopeRead: true, scopeWrite: false });
    const writeTok = createApiToken(handle, userId, { name: 'ReadWrite', scopeRead: true, scopeWrite: true });

    // Spin up real HTTP server hosting handleMcpRequest
    const mcpHttp = http.createServer(async (req, res) => {
      const origin = req.headers.origin ?? null;
      const reqUrl = `http://127.0.0.1:${(mcpHttp.address() as net.AddressInfo).port}${req.url}`;
      if (!isAllowedMcpOrigin(origin, new URL(reqUrl).origin, null)) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden origin' }));
        return;
      }
      const auth = authenticateBearerToken(handle, req.headers.authorization ?? null);
      if (!auth) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(Buffer.from(c));
      const bodyBuf = Buffer.concat(chunks);
      const webReq = new Request(reqUrl, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : bodyBuf
      });
      const webRes = await handleMcpRequest(handle, auth, webReq);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    });
    const mcpPort = await listenServer(mcpHttp);
    const mcpEndpoint = new URL(`http://127.0.0.1:${mcpPort}/api/mcp`);

    try {
      // 1. Untrusted Origin is rejected with 403
      const badOriginRes = await fetch(mcpEndpoint, {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Authorization: `Bearer ${readTok.rawToken}`,
          'content-type': 'application/json'
        },
        body: '{}'
      });
      expect(badOriginRes.status).toBe(403);

      // 2. Real MCP Client with read-only token
      const readClient = new Client({ name: 'vitest-read-client', version: '1.0.0' });
      const readTransport = new StreamableHTTPClientTransport(mcpEndpoint, {
        requestInit: { headers: { Authorization: `Bearer ${readTok.rawToken}` } }
      });
      await readClient.connect(readTransport);
      const readTools = await readClient.listTools();
      const readToolNames = readTools.tools.map((t) => t.name).sort();
      expect(readToolNames).toEqual([
        'get_balances',
        'get_safe_to_spend',
        'list_bills',
        'list_goals',
        'list_transactions'
      ]);
      // Confirm NO delete, settings, backup, or security tools exist
      expect(readToolNames.some((n) => /delete|setting|backup|security/i.test(n))).toBe(false);

      const balResult = await readClient.callTool({ name: 'get_balances', arguments: {} });
      const balText = (balResult.content as Array<{ text: string }>)[0]!.text;
      expect(balText).toContain('UNTRUSTED USER DATA');
      expect(balText).toContain('Bank');
      await readClient.close();

      // 3. Real MCP Client with write token: add_transaction + undo_transaction
      const writeClient = new Client({ name: 'vitest-write-client', version: '1.0.0' });
      const writeTransport = new StreamableHTTPClientTransport(mcpEndpoint, {
        requestInit: { headers: { Authorization: `Bearer ${writeTok.rawToken}` } }
      });
      await writeClient.connect(writeTransport);
      const addRes = await writeClient.callTool({
        name: 'add_transaction',
        arguments: {
          type: 'expense',
          amountCents: 450,
          description: 'MCP Coffee',
          accountId: bank.id
        }
      });
      const addedJson = JSON.parse((addRes.content as Array<{ text: string }>)[0]!.text) as {
        data: { id: string };
      };
      expect(addedJson.data.id).toBeTruthy();
      expect(listTransactionsPage(handle, userId, { q: 'MCP Coffee' }).items).toHaveLength(1);

      // Undo the MCP-created entry
      const undoRes = await writeClient.callTool({
        name: 'undo_transaction',
        arguments: { transactionId: addedJson.data.id }
      });
      const undoJson = JSON.parse((undoRes.content as Array<{ text: string }>)[0]!.text) as {
        data: { undone: boolean };
      };
      expect(undoJson.data.undone).toBe(true);
      expect(listTransactionsPage(handle, userId, { q: 'MCP Coffee' }).items).toHaveLength(0);
      await writeClient.close();

      // Access log recorded all tool calls
      const logs = listMcpAccessLog(handle, userId);
      expect(logs.map((l) => l.toolName)).toContain('get_balances');
      expect(logs.map((l) => l.toolName)).toContain('add_transaction');
      expect(logs.map((l) => l.toolName)).toContain('undo_transaction');

      // Revoking token immediately blocks auth
      revokeApiToken(handle, userId, readTok.id);
      expect(authenticateBearerToken(handle, `Bearer ${readTok.rawToken}`)).toBeNull();

      // Private .ics calendar feed (amounts hidden by default, revocable)
      const feedToken = rotateCalendarFeedToken(handle, userId);
      const ownerFeed = findOwnerByCalendarToken(handle, feedToken)!;
      expect(ownerFeed.hideAmounts).toBe(true);
      const icsHidden = buildOwnerIcsFeed(handle, ownerFeed);
      expect(icsHidden).toContain('BEGIN:VCALENDAR');
      expect(icsHidden).toContain('SUMMARY:Rent');
      expect(icsHidden).not.toContain('1,100');

      const icsShown = buildOwnerIcsFeed(handle, { ...ownerFeed, hideAmounts: false });
      expect(icsShown).toContain('1\\,100.00');

      revokeCalendarFeedToken(handle, userId);
      expect(findOwnerByCalendarToken(handle, feedToken)).toBeNull();
    } finally {
      mcpHttp.close();
      handle.sqlite.close();
    }
  });
});
