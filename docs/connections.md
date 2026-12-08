# Peel Connections: REST API, MCP Server, Webhooks & Calendar Feed

All outbound connections and external interfaces in Peel start **off by default** and only communicate with services you explicitly configure. All saved secrets (SMTP password, VAPID private key, webhook signing secrets) are encrypted at rest with `SECRETS_KEY`.

---

## 1. Documented REST API (`/api/v1/*`)

Create a scoped API token in **Settings → Connections & Notification Center → API tokens & MCP server**. The raw token (`peel_live_...`) is shown **once** and stored as a SHA-256 hash. Pass it via:

```http
Authorization: Bearer peel_live_<your-token>
```

| Method & Path | Scope | Description |
| --- | --- | --- |
| `GET /api/v1/balances` | `read` | Active accounts, integer-cent balances, and currency code |
| `GET /api/v1/safe-to-spend` | `read` | Full Safe to spend breakdown and payday window |
| `GET /api/v1/transactions?limit=30&month=YYYY-MM&q=...&cursorDate=...&cursorId=...` | `read` | Keyset-paginated transactions (max 100/page) |
| `GET /api/v1/bills` | `read` | Active recurring bills, subscriptions, and paydays |
| `GET /api/v1/goals` | `read` | Savings goals and progress |
| `POST /api/v1/transactions` | `add entries` | Add an `expense` or `income` (`{ type, amountCents, description, accountId, date?, categoryId?, notes? }`) |

---

## 2. MCP Server (`/api/mcp` — Stateless Streamable HTTP)

Peel implements a **stateless Streamable HTTP** MCP server using the official `@modelcontextprotocol/sdk` (2026-07-28 spec):

- **Off by default**: Enable in **Settings → Connections → Enable MCP server**.
- **Auth & Origin**: Requires `Authorization: Bearer <token>` and validates any browser-supplied `Origin` header against your configured `ORIGIN`.
- **Least privilege**:
  - Read-only tokens expose only: `get_balances`, `get_safe_to_spend`, `list_transactions` (paginated, max 50), `list_bills`, `list_goals`.
  - Tokens with the optional **Add entries** scope also expose `add_transaction` and `undo_transaction` (which only undoes MCP-created entries from the last 10 minutes).
  - There are **no** general delete, settings, backup, or security tools.
- **Prompt-injection safety**: All tool outputs wrap user-entered descriptions, notes, and names with a data-only framing notice. Every tool call is recorded in `mcp_access_log`.

### Connecting from Claude Code

```sh
claude mcp add --transport http peel https://<your-peel-origin>/api/mcp \
  --header "Authorization: Bearer peel_live_<your-token>"
```

### Connecting from Claude Desktop

In Claude Desktop's MCP configuration (`claude_desktop_config.json`, or **Settings → Connectors → Add custom connector** for remote Streamable HTTP servers):

```json
{
  "mcpServers": {
    "peel": {
      "type": "http",
      "url": "https://<your-peel-origin>/api/mcp",
      "headers": {
        "Authorization": "Bearer peel_live_<your-token>"
      }
    }
  }
}
```

---

## 3. Webhook Signatures (HMAC-SHA256)

When a signing secret is configured on a webhook, Peel sends:

- `X-Peel-Timestamp`: Unix timestamp in seconds
- `X-Peel-Signature`: `sha256=<hex(HMAC-SHA256(secret, "<timestamp>.<raw-body>"))>`
- `X-Peel-Event`: Event type (e.g. `bill_due`, `backup_failed`, `test`)

Cloud metadata (`169.254.169.254`, `fd00:ec2::254`, `metadata.google.internal`) and link-local ranges (`169.254.0.0/16`, `fe80::/10`) are **always blocked**, including redirect targets. Private LAN / Tailscale URLs require explicitly ticking **"Allow private network URL"**.

---

## 4. Private Calendar Feed (`.ics`)

Generate a revocable `.ics` URL in **Settings → Connections → Private calendar feed**. Subscribe to it in Apple Calendar, Google Calendar, or Thunderbird. Amounts are hidden by default (`Hide amounts in calendar events`). Rotating or revoking the link immediately invalidates the previous URL.
