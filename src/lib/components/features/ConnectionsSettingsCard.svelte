<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { Button, Field, Select, Switch, showToast } from '#lib/components/ui';
  import { notificationsStore } from '#lib/stores/notifications.svelte';
  import type { WebhookPreset, WebhookView } from '#lib/server/connections/webhooks';
  import type { ApiTokenView } from '#lib/server/connections/tokens';
  import type {
    DeliveryLogRow,
    InboxItem,
    NotificationEventType,
    NotificationPrefRow
  } from '#lib/server/notifications/center';

  interface PushDevice {
    id: string;
    deviceName: string;
    endpoint: string;
    lastUsedAt: number | null;
    createdAt: number;
  }

  interface McpLogRow {
    id: string;
    tokenName: string;
    toolName: string;
    status: string;
    durationMs: number;
    createdAt: number;
  }

  interface Props {
    mode?: 'all' | 'notifications' | 'connections';
    secretsKeyConfigured: boolean;
    inbox: InboxItem[];
    unreadCount: number;
    matrix: NotificationPrefRow[];
    deliveries: DeliveryLogRow[];
    pushDevices: PushDevice[];
    webhooks: WebhookView[];
    tokens: ApiTokenView[];
    mcpLog: McpLogRow[];
    settings: {
      pushHideDetails: boolean;
      quietHoursEnabled: boolean;
      quietHoursStart: string;
      quietHoursEnd: string;
      dailyDigestEnabled: boolean;
      mcpEnabled: boolean;
      hasCalendarFeed: boolean;
      calendarFeedHideAmounts: boolean;
      lastBackupError: string | null;
    };
  }

  let {
    mode = 'all',
    secretsKeyConfigured,
    inbox,
    unreadCount,
    matrix,
    deliveries,
    pushDevices,
    webhooks,
    tokens,
    mcpLog,
    settings
  }: Props = $props();

  // Notification preferences local copy
  let localMatrix = $state<NotificationPrefRow[]>([]);
  let pushHideDetails = $state(true);
  let quietHoursEnabled = $state(false);
  let quietHoursStart = $state('22:00');
  let quietHoursEnd = $state('08:00');
  let dailyDigestEnabled = $state(false);
  let mcpEnabled = $state(false);
  let calendarHideAmounts = $state(true);

  $effect(() => {
    localMatrix = matrix.map((m) => ({ ...m }));
    pushHideDetails = settings.pushHideDetails;
    quietHoursEnabled = settings.quietHoursEnabled;
    quietHoursStart = settings.quietHoursStart;
    quietHoursEnd = settings.quietHoursEnd;
    dailyDigestEnabled = settings.dailyDigestEnabled;
    mcpEnabled = settings.mcpEnabled;
    calendarHideAmounts = settings.calendarFeedHideAmounts;
  });

  // Push device form
  let deviceName = $state('This browser');
  let pushBusy = $state(false);
  let pushMsg = $state<string | null>(null);

  // Test email
  let emailTesting = $state(false);
  let emailTestMsg = $state<string | null>(null);

  // Webhook form
  let hookName = $state('');
  let hookPreset = $state<WebhookPreset>('generic');
  let hookUrl = $state('');
  let hookSecret = $state('');
  let hookAllowPrivate = $state(false);
  let hookError = $state<string | null>(null);
  let hookSaving = $state(false);

  // API token form
  let tokenName = $state('');
  let tokenRead = $state(true);
  let tokenWrite = $state(false);
  let tokenDays = $state('90');
  let createdRawToken = $state<string | null>(null);
  let tokenError = $state<string | null>(null);
  let tokenSaving = $state(false);

  // Calendar feed
  let generatedFeedUrl = $state<string | null>(null);
  let calBusy = $state(false);

  async function markAllRead() {
    const ok = await notificationsStore.markRead();
    if (ok) {
      await invalidateAll();
      showToast('Inbox marked read');
    }
  }

  async function markOneRead(id: string, readAt: number | null) {
    if (readAt !== null) return;
    await notificationsStore.markRead(id);
    void invalidateAll();
  }

  async function toggleMatrixCell(
    eventType: NotificationEventType,
    channel: 'inApp' | 'push' | 'email' | 'webhook',
    checked: boolean
  ) {
    const row = localMatrix.find((r) => r.eventType === eventType);
    if (!row) return;
    row[channel] = checked;
    await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'save_pref',
        eventType,
        inApp: row.inApp,
        push: row.push,
        email: row.email,
        webhook: row.webhook
      })
    });
  }

  async function saveNotifSettings(patch: Record<string, unknown>) {
    const res = await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'save_settings', ...patch })
    });
    if (res.ok) {
      await invalidateAll();
      showToast('Notification settings saved');
    }
  }

  async function runTestEmail() {
    emailTesting = true;
    emailTestMsg = null;
    try {
      const res = await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'test_email' })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (res.ok && body?.ok) {
        emailTestMsg = 'Test email sent successfully.';
        await invalidateAll();
      } else {
        emailTestMsg = body?.error ?? 'Could not send test email.';
      }
    } finally {
      emailTesting = false;
    }
  }

  function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const buf = new ArrayBuffer(rawData.length);
    const out = new Uint8Array(buf);
    for (let i = 0; i < rawData.length; i++) out[i] = rawData.charCodeAt(i);
    return out;
  }

  async function enablePushThisDevice() {
    pushBusy = true;
    pushMsg = null;
    try {
      if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        pushMsg = 'Web Push is not supported in this browser (on iPhone, add Peel to Home Screen first).';
        return;
      }
      const keyRes = await fetch('/api/push/subscribe');
      const keyData = (await keyRes.json()) as { enabled?: boolean; publicKey?: string; reason?: string };
      if (!keyData.enabled || !keyData.publicKey) {
        pushMsg = keyData.reason ?? 'Set SECRETS_KEY in .env to enable Web Push.';
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        pushMsg = 'Browser notification permission was not granted.';
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyData.publicKey)
      });
      const raw = sub.toJSON();
      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          endpoint: raw.endpoint,
          deviceName: deviceName.trim() || 'This browser',
          keys: raw.keys
        })
      });
      if (!saveRes.ok) {
        pushMsg = 'Could not save push subscription.';
        return;
      }
      await invalidateAll();
      pushMsg = 'Push enabled on this device.';
    } catch (err) {
      pushMsg = err instanceof Error ? err.message : 'Could not enable push.';
    } finally {
      pushBusy = false;
    }
  }

  async function testPushDevice(id: string) {
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'test', id })
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    await invalidateAll();
    showToast(body?.ok ? 'Test push sent' : (body?.error ?? 'Push test failed'));
  }

  async function removePushDevice(id: string) {
    const res = await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id })
    });
    if (res.ok) {
      await invalidateAll();
      showToast('Push device removed');
    }
  }

  async function addWebhook(e: SubmitEvent) {
    e.preventDefault();
    hookError = null;
    hookSaving = true;
    try {
      const res = await fetch('/api/webhooks', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: hookName.trim(),
          preset: hookPreset,
          url: hookUrl.trim(),
          secret: hookSecret.trim() || null,
          allowPrivateNetwork: hookAllowPrivate,
          enabled: true
        })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !body?.ok) {
        hookError = body?.error ?? 'Could not add webhook.';
        return;
      }
      hookName = '';
      hookUrl = '';
      hookSecret = '';
      hookAllowPrivate = false;
      await invalidateAll();
      showToast('Webhook added');
    } finally {
      hookSaving = false;
    }
  }

  async function toggleWebhook(id: string, enabled: boolean) {
    await fetch(`/api/webhooks/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled })
    });
    await invalidateAll();
  }

  async function testWebhook(id: string) {
    const res = await fetch(`/api/webhooks/${id}`, { method: 'POST' });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    await invalidateAll();
    showToast(body?.ok ? 'Test webhook delivered' : (body?.error ?? 'Webhook test failed'));
  }

  async function removeWebhook(id: string) {
    await fetch(`/api/webhooks/${id}`, { method: 'DELETE' });
    await invalidateAll();
    showToast('Webhook removed');
  }

  async function toggleMcp(next: boolean) {
    mcpEnabled = next;
    const res = await fetch('/api/tokens', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_mcp', enabled: next })
    });
    if (res.ok) {
      await invalidateAll();
      showToast(next ? 'MCP server enabled' : 'MCP server disabled');
    }
  }

  async function createToken(e: SubmitEvent) {
    e.preventDefault();
    tokenError = null;
    createdRawToken = null;
    tokenSaving = true;
    try {
      const days = Number.parseInt(tokenDays, 10);
      const res = await fetch('/api/tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          name: tokenName.trim(),
          scopeRead: tokenRead,
          scopeWrite: tokenWrite,
          expiresInDays: Number.isFinite(days) && days > 0 ? days : null
        })
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        rawToken?: string;
        error?: string;
      } | null;
      if (!res.ok || !body?.ok || !body.rawToken) {
        tokenError = body?.error ?? 'Could not create token.';
        return;
      }
      createdRawToken = body.rawToken;
      tokenName = '';
      await invalidateAll();
      showToast('API token created — copy it now');
    } finally {
      tokenSaving = false;
    }
  }

  async function revokeToken(id: string) {
    await fetch(`/api/tokens/${id}`, { method: 'DELETE' });
    await invalidateAll();
    showToast('API token revoked');
  }

  async function rotateCalendarFeed() {
    calBusy = true;
    try {
      const res = await fetch('/api/calendar/manage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'rotate' })
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; feedPath?: string } | null;
      if (res.ok && body?.feedPath) {
        generatedFeedUrl =
          typeof window !== 'undefined' ? `${window.location.origin}${body.feedPath}` : body.feedPath;
        await invalidateAll();
        showToast('Private calendar link generated');
      }
    } finally {
      calBusy = false;
    }
  }

  async function revokeCalendarFeed() {
    calBusy = true;
    try {
      await fetch('/api/calendar/manage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'revoke' })
      });
      generatedFeedUrl = null;
      await invalidateAll();
      showToast('Calendar feed revoked');
    } finally {
      calBusy = false;
    }
  }

  async function toggleCalendarHideAmounts(next: boolean) {
    calendarHideAmounts = next;
    await fetch('/api/calendar/manage', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'toggle_hide_amounts', hideAmounts: next })
    });
    await invalidateAll();
  }
</script>

<section class="peel-card settings-card settings-card--wide conn-card" id="connections" aria-labelledby="conn-heading">
  <div class="conn-head">
    <div>
      <h2 id="conn-heading">
        {mode === 'notifications'
          ? 'Notifications & Push'
          : mode === 'connections'
            ? 'Connections'
            : 'Connections & Notification Center'}
      </h2>
      <p class="muted">
        {mode === 'notifications'
          ? 'Manage your inbox, event channels, quiet hours, daily digest, and Web Push devices.'
          : 'All outbound connections start off and only talk to services you configure. Saved secrets are encrypted with SECRETS_KEY.'}
      </p>
    </div>
  </div>

  {#if settings.lastBackupError}
    <div class="conn-alert" role="alert">
      <strong>Last scheduled backup failed:</strong> {settings.lastBackupError}
    </div>
  {/if}

  {#if mode === 'all' || mode === 'notifications'}
  <!-- 1. In-app inbox -->
  <div class="conn-block" data-setting-id="notif-matrix">
    <div class="conn-subhead">
      <h3>Inbox {unreadCount > 0 ? `(${unreadCount} unread)` : ''}</h3>
      {#if unreadCount > 0}
        <Button type="button" variant="outline" size="sm" onclick={markAllRead}>Mark all read</Button>
      {/if}
    </div>
    {#if inbox.length === 0}
      <p class="muted">All quiet. No notifications yet.</p>
    {:else}
      <ul class="inbox-list">
        {#each inbox.slice(0, 10) as item (item.id)}
          <li class="inbox-row" class:inbox-row--unread={item.readAt === null}>
            <a
              href={item.url}
              class="inbox-row__link"
              onclick={() => void markOneRead(item.id, item.readAt)}
            >
              <strong>{item.title}</strong>
              <span class="muted">{item.body}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <!-- 2. Event x Channel matrix + Quiet hours & Daily digest -->
  <div class="conn-block">
    <h3>Notification channels</h3>
    <div class="matrix-wrap">
      <table class="matrix-table">
        <thead>
          <tr>
            <th>Event</th>
            <th>In-app</th>
            <th>Push</th>
            <th>Email</th>
            <th>Webhook</th>
          </tr>
        </thead>
        <tbody>
          {#each localMatrix as row (row.eventType)}
            <tr>
              <td>
                <strong>{row.label}</strong>
                <span class="matrix-desc">{row.description}</span>
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label="{row.label} in-app"
                  checked={row.inApp}
                  onchange={(e) => void toggleMatrixCell(row.eventType, 'inApp', e.currentTarget.checked)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label="{row.label} push"
                  checked={row.push}
                  onchange={(e) => void toggleMatrixCell(row.eventType, 'push', e.currentTarget.checked)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label="{row.label} email"
                  checked={row.email}
                  onchange={(e) => void toggleMatrixCell(row.eventType, 'email', e.currentTarget.checked)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label="{row.label} webhook"
                  checked={row.webhook}
                  onchange={(e) => void toggleMatrixCell(row.eventType, 'webhook', e.currentTarget.checked)}
                />
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div class="conn-toggles">
      <Switch
        id="conn-quiet-hours"
        label="Quiet hours"
        description="Pause outbound push, email, and webhook alerts during quiet hours."
        checked={quietHoursEnabled}
        onchange={(v) => {
          quietHoursEnabled = v;
          void saveNotifSettings({ quietHoursEnabled: v });
        }}
      />
      {#if quietHoursEnabled}
        <div class="two-col">
          <Field
            id="conn-quiet-start"
            name="quietHoursStart"
            type="text"
            label="Start (HH:MM)"
            bind:value={quietHoursStart}
          />
          <Field
            id="conn-quiet-end"
            name="quietHoursEnd"
            type="text"
            label="End (HH:MM)"
            bind:value={quietHoursEnd}
          />
        </div>
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onclick={() => void saveNotifSettings({ quietHoursStart, quietHoursEnd })}
          >
            Save quiet hours
          </Button>
        </div>
      {/if}
      <Switch
        id="conn-daily-digest"
        label="Daily email digest"
        description="Bundle non-urgent email alerts into a daily digest."
        checked={dailyDigestEnabled}
        onchange={(v) => {
          dailyDigestEnabled = v;
          void saveNotifSettings({ dailyDigestEnabled: v });
        }}
      />
      <div class="inline-row">
        <Button type="button" variant="secondary" size="sm" disabled={emailTesting} onclick={runTestEmail}>
          {emailTesting ? 'Sending…' : 'Send test email'}
        </Button>
        {#if emailTestMsg}
          <span class="muted">{emailTestMsg}</span>
        {/if}
      </div>
    </div>
  </div>

  <!-- 3. PWA Web Push per device -->
  <div class="conn-block">
    <h3>Web Push (PWA)</h3>
    <Switch
      id="conn-push-hide"
      label="Hide amounts & names on lock screen"
      description="On by default. Lock screen notifications show a generic Peel prompt; tapping opens the exact screen."
      checked={pushHideDetails}
      onchange={(v) => {
        pushHideDetails = v;
        void saveNotifSettings({ pushHideDetails: v });
      }}
    />
    <p class="iphone-note">
      <strong>iPhone setup:</strong> Open Peel in Safari, tap <strong>Share → Add to Home Screen</strong>, then launch the installed Peel app to enable push notifications.
    </p>
    <div class="inline-form">
      <Field id="push-device-name" name="deviceName" label="Device name" bind:value={deviceName} placeholder="My Phone" />
      <Button type="button" variant="secondary" size="sm" disabled={pushBusy} onclick={enablePushThisDevice}>
        Enable push on this device
      </Button>
    </div>
    {#if pushMsg}
      <p class="muted">{pushMsg}</p>
    {/if}
    {#if pushDevices.length > 0}
      <ul class="item-list">
        {#each pushDevices as dev (dev.id)}
          <li class="item-row">
            <div>
              <strong>{dev.deviceName}</strong>
              <span class="muted small">{dev.endpoint.slice(0, 48)}…</span>
            </div>
            <div class="item-actions">
              <Button type="button" variant="outline" size="sm" onclick={() => void testPushDevice(dev.id)}>
                Test
              </Button>
              <Button type="button" variant="outline" size="sm" onclick={() => void removePushDevice(dev.id)}>
                Remove
              </Button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
  {/if}

  {#if mode === 'all' || mode === 'connections'}
  <!-- 4. Webhooks -->
  <div class="conn-block" data-setting-id="webhooks">
    <h3>Webhooks (ntfy, Discord, Generic JSON)</h3>
    <form class="stack-form" onsubmit={addWebhook}>
      <div class="two-col">
        <Field id="hook-name" name="hookName" label="Name" bind:value={hookName} placeholder="My ntfy topic" required />
        <Select
          id="hook-preset"
          label="Preset"
          options={[
            { value: 'generic', label: 'Generic JSON (HMAC signed)' },
            { value: 'ntfy', label: 'ntfy' },
            { value: 'discord', label: 'Discord' }
          ]}
          bind:value={hookPreset}
        />
      </div>
      <div class="two-col">
        <Field id="hook-url" name="hookUrl" label="URL" bind:value={hookUrl} placeholder="https://ntfy.sh/my-topic" required />
        <Field
          id="hook-secret"
          name="hookSecret"
          type="password"
          label="Signing secret (optional)"
          bind:value={hookSecret}
          placeholder={secretsKeyConfigured ? 'Encrypted with SECRETS_KEY' : 'Requires SECRETS_KEY'}
        />
      </div>
      <label class="check-row">
        <input type="checkbox" bind:checked={hookAllowPrivate} />
        <span>Allow private network URL (LAN / Tailscale). Cloud metadata &amp; link-local addresses are always blocked.</span>
      </label>
      {#if hookError}
        <p class="form-error" role="alert">{hookError}</p>
      {/if}
      <div>
        <Button type="submit" variant="secondary" size="sm" disabled={hookSaving}>Add webhook</Button>
      </div>
    </form>

    {#if webhooks.length > 0}
      <ul class="item-list">
        {#each webhooks as hook (hook.id)}
          <li class="item-row">
            <div>
              <strong>{hook.name}</strong> <span class="badge">{hook.preset}</span>
              <span class="muted small">{hook.url}</span>
            </div>
            <div class="item-actions">
              <Switch
                id={`hook-en-${hook.id}`}
                label="Enabled"
                checked={hook.enabled}
                onchange={(v) => void toggleWebhook(hook.id, v)}
              />
              <Button type="button" variant="outline" size="sm" onclick={() => void testWebhook(hook.id)}>
                Test
              </Button>
              <Button type="button" variant="outline" size="sm" onclick={() => void removeWebhook(hook.id)}>
                Delete
              </Button>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </div>

  <!-- 5. API Tokens & MCP Server -->
  <div class="conn-block">
    <h3>API tokens &amp; MCP server</h3>
    <Switch
      id="conn-mcp-enabled"
      label="Enable MCP server (/api/mcp)"
      description="Off by default. Stateless Streamable HTTP with token auth, Origin validation, read-only tools by default, and optional add-transaction scope."
      checked={mcpEnabled}
      onchange={(v) => void toggleMcp(v)}
    />

    <form class="stack-form" onsubmit={createToken}>
      <div class="two-col">
        <Field id="tok-name" name="tokenName" label="Token name" bind:value={tokenName} placeholder="Claude Desktop" required />
        <Field id="tok-days" name="tokenDays" label="Expires in (days)" inputmode="numeric" bind:value={tokenDays} placeholder="90" />
      </div>
      <div class="inline-row">
        <label class="check-row">
          <input type="checkbox" bind:checked={tokenRead} />
          <span>Read (balances, safe to spend, transactions, bills, goals)</span>
        </label>
        <label class="check-row">
          <input type="checkbox" bind:checked={tokenWrite} />
          <span>Add entries (create transactions, with 10-min MCP undo)</span>
        </label>
      </div>
      {#if tokenError}
        <p class="form-error" role="alert">{tokenError}</p>
      {/if}
      <div>
        <Button type="submit" variant="secondary" size="sm" disabled={tokenSaving}>Create token</Button>
      </div>
    </form>

    {#if createdRawToken}
      <div class="secret-reveal" role="status">
        <p><strong>Copy this token now — it will never be shown again:</strong></p>
        <code class="secret-code">{createdRawToken}</code>
      </div>
    {/if}

    {#if tokens.length > 0}
      <ul class="item-list">
        {#each tokens as t (t.id)}
          <li class="item-row">
            <div>
              <strong>{t.name}</strong>
              <span class="muted small">
                {t.tokenPrefix}… · {t.scopeRead ? 'read' : ''}{t.scopeWrite ? ', add entries' : ''}
                {t.revokedAt ? ' · Revoked' : ''}
              </span>
            </div>
            {#if !t.revokedAt}
              <Button type="button" variant="outline" size="sm" onclick={() => void revokeToken(t.id)}>
                Revoke
              </Button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if mcpLog.length > 0}
      <details class="log-details">
        <summary>Recent MCP access log ({mcpLog.length})</summary>
        <ul class="item-list">
          {#each mcpLog.slice(0, 10) as row (row.id)}
            <li class="item-row">
              <span><strong>{row.toolName}</strong> ({row.tokenName})</span>
              <span class="muted small">{row.status} · {row.durationMs} ms</span>
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  </div>

  <!-- 6. Private Calendar Feed (.ics) -->
  <div class="conn-block">
    <h3>Private calendar feed (.ics)</h3>
    <Switch
      id="conn-cal-hide"
      label="Hide amounts in calendar events"
      description="On by default. Only bill/payday names and dates appear in your calendar app."
      checked={calendarHideAmounts}
      onchange={(v) => void toggleCalendarHideAmounts(v)}
    />
    <div class="inline-row">
      <Button type="button" variant="secondary" size="sm" disabled={calBusy} onclick={rotateCalendarFeed}>
        {settings.hasCalendarFeed ? 'Rotate feed link' : 'Generate private feed link'}
      </Button>
      {#if settings.hasCalendarFeed}
        <Button type="button" variant="outline" size="sm" disabled={calBusy} onclick={revokeCalendarFeed}>
          Revoke
        </Button>
      {/if}
    </div>
    {#if generatedFeedUrl}
      <div class="secret-reveal" role="status">
        <p><strong>Private iCalendar URL (treat like a password):</strong></p>
        <code class="secret-code">{generatedFeedUrl}</code>
      </div>
    {/if}
  </div>
  {/if}

  <!-- 7. Delivery log -->
  {#if deliveries.length > 0}
    <details class="log-details">
      <summary>Recent delivery log ({deliveries.length})</summary>
      <ul class="item-list">
        {#each deliveries.slice(0, 15) as d (d.id)}
          <li class="item-row">
            <span>
              <strong>{d.channel}</strong> · {d.eventType}
              {#if d.target}<span class="muted small">({d.target})</span>{/if}
            </span>
            <span class="muted small">
              {d.status}{d.httpStatus ? ` (${d.httpStatus})` : ''}{d.errorMessage ? ` — ${d.errorMessage}` : ''}
            </span>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</section>

<style>
  .conn-card {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .conn-head p {
    font-size: 0.875rem;
    margin-top: 4px;
  }

  .conn-alert {
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.875rem;
  }

  .conn-block {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .conn-block h3 {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 700;
  }

  .conn-subhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .inbox-list,
  .item-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .inbox-row,
  .item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    flex-wrap: wrap;
  }

  .inbox-row--unread {
    border-left: 3px solid var(--lime);
  }

  .inbox-row__link {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-decoration: none;
    color: var(--text);
  }

  .matrix-wrap {
    overflow-x: auto;
  }

  .matrix-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
  }

  .matrix-table th,
  .matrix-table td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
    text-align: center;
  }

  .matrix-table th:first-child,
  .matrix-table td:first-child {
    text-align: left;
  }

  .matrix-desc {
    display: block;
    font-size: 0.75rem;
    color: var(--muted);
  }

  .conn-toggles,
  .stack-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .inline-form {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    flex-wrap: wrap;
  }

  .inline-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .item-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .iphone-note {
    font-size: 0.8125rem;
    color: var(--muted);
    padding: 10px 12px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .check-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 0.875rem;
    color: var(--text);
    cursor: pointer;
  }

  .badge {
    display: inline-block;
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    background-color: var(--surface);
    font-size: 0.75rem;
    color: var(--muted);
  }

  .small {
    display: block;
    font-size: 0.75rem;
    word-break: break-all;
  }

  .secret-reveal {
    padding: 12px 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
    border: 1px solid var(--lime);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .secret-code {
    font-family: ui-monospace, monospace;
    font-size: 0.8125rem;
    word-break: break-all;
    user-select: all;
  }

  .form-error {
    padding: 10px 12px;
    border-radius: var(--radius-control);
    background-color: var(--coral);
    color: var(--ink);
    font-size: 0.875rem;
    font-weight: 600;
  }

  .log-details summary {
    cursor: pointer;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--muted);
    margin-bottom: 8px;
  }

  @media (max-width: 600px) {
    .two-col {
      grid-template-columns: 1fr;
    }
  }
</style>
