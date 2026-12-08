# Batch 6 Design: Multiple Currencies (Proposal — Not Yet Implemented)

This document designs optional multi-currency support for Peel so it can be reviewed and approved before any schema or UI changes are made.

---

## 1. Goals & Non-Goals

- **Calm by default**: Users with a single currency see **zero** extra controls or currency selectors. Multi-currency UI activates only when the user enables it or adds an exchange rate / foreign-currency account.
- **No external requests**: Exchange rates are entered and edited manually by the user (no live FX API calls).
- **Historical immutability**: Every transaction stores its original minor-unit amount, original currency code, and the exchange rate snapshot used at entry time. Editing a rate later **never** rewrites past transactions or historical stats.
- **Integer-cent precision**: All money math remains exact integer arithmetic (minor units + fixed-point scaled FX rates, e.g. `rate_micros` where `1.000000 = 1_000_000`, so `1 USD = 0.92 EUR` is stored as `920_000`).

---

## 2. Data Model & Migration (`0008`)

### New table: `exchange_rates` (owner-scoped)
```sql
CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  currency_code TEXT NOT NULL,           -- ISO-4217 e.g. 'USD', 'GBP', 'JPY'
  rate_to_base_micros INTEGER NOT NULL CHECK (rate_to_base_micros > 0),
  -- Meaning: 1 unit of `currency_code` = (rate_to_base_micros / 1_000_000) units of user's base currency
  updated_at INTEGER NOT NULL,
  UNIQUE(owner_id, currency_code)
);
```

### Columns added to existing tables
1. **`accounts`**:
   - `currency_code TEXT NOT NULL DEFAULT ''` (backfilled from `user_settings.currency_code` during migration `0008`).
   - An account's native balance is always the exact sum of its own transactions in `account.currency_code`.
2. **`transactions`**:
   - `original_amount_cents INTEGER` (nullable for base-currency rows, or always populated on new foreign-currency rows).
   - `original_currency_code TEXT` (nullable -> means account/base currency).
   - `fx_rate_micros INTEGER` (nullable -> `1_000_000` when same as base currency).
   - `base_signed_amount_cents INTEGER` (computed at write time in user's base currency using `Math.round(originalSigned * fxRateMicros / 1_000_000)` so historical Stats, Category limits, and Monthly recaps stay fast and immutable!).
   - *Note on `signed_amount_cents`*: remains in the **account's native currency** so `listAccountsWithBalances` covering index stays 100% intact and balance checks match the user's real bank statement in that account's currency!
3. **`recurring_rules`**, **`goals`**, **`debts`**:
   - `currency_code TEXT` (nullable -> defaults to the linked account's currency or user's base currency).
   - Converted at read time using the current `exchange_rates` table for forward-looking projections (Safe to spend, Forecast, Can I afford it?).

---

## 3. How Every Area Behaves

| Area | Behavior |
| --- | --- |
| **Account balances & Balance check** | Shown and reconciled in each account's **native currency** (so a USD card shows `$420.00`, matching your statement). |
| **Safe to spend & Forecast** | Aggregated in the user's **base currency** (`user_settings.currency_code`). Foreign spendable account balances, future recurring bills, goals, and upcoming `i_owe` debts convert using the user's current manual `exchange_rates`. Breakdown modal shows the converted value alongside a subtle note (`$420.00 @ 0.92`). |
| **Transactions & Splits** | If an expense is entered in a foreign currency on a base-currency account (e.g. paying `$25.00` on a EUR card), Peel stores `original_amount_cents = 2500`, `original_currency_code = 'USD'`, `fx_rate_micros = 920_000`, and `signed_amount_cents = -2300` (EUR). Users can override the exact charged amount if their bank charged a different rate/fee. Splits sum to the transaction's `signed_amount_cents` (and `base_signed_amount_cents` uses the same snapshot rate). |
| **Stats, Category limits & Recap** | Aggregate `base_signed_amount_cents` (immutable snapshot from when each transaction was recorded), so editing an exchange rate later never shifts last month's spending chart. |
| **Transfers across currencies** | Two-leg transfer (`transfer_group_id`): outflow leg is in `fromAccount.currency_code`, inflow leg is in `toAccount.currency_code` (prefilled from the manual rate, editable by the user to match exact bank receipt). |
| **CSV Import** | Adds an optional `Currency` column mapping (defaults to target account's currency). If a row's currency differs from the account's currency, converts using the configured manual rate (or flags missing rate before import). |
| **Backup & Restore** | `exchange_rates` and all new optional columns are exported in `peel-backup-v2`. Older backups without `exchange_rates` or `base_signed_amount_cents` restore cleanly by defaulting `currency_code = settings.currency_code`, `fx_rate_micros = 1_000_000`, and `base_signed_amount_cents = signed_amount_cents`. |

---

## 4. Changing Base Currency Later

If a user ever changes their main/base currency in Settings:
- Existing transactions keep their `original_amount_cents`, `original_currency_code`, and `signed_amount_cents` untouched.
- Peel prompts to confirm/enter new manual rates relative to the new base currency and recomputes `base_signed_amount_cents` only if the user explicitly confirms, or keeps historical base figures with a clear notice.

---

## 5. UI Placement (Calm & Opt-in)

- **Settings → Currencies** (matches `NewExtras.dc.html`):
  - Shows `Main currency: EUR` and a simple list of user-added rates (`1 USD = 0.92 EUR`, `1 GBP = 1.17 EUR`) with `+ Add rate` and inline edit/delete.
  - Only when at least 1 extra currency is configured do currency selectors appear on Accounts, Add Expense, and Transfers.
- **No external lookups**: Includes a short note *"Rates are entered by you — Peel never connects to external services."*

---

## 6. Open Questions for Review Before Building

1. **Zero-decimal currencies (e.g. JPY, KRW)**: Should we support `minorUnitDigits` (`0` vs `2`) per currency from day one, or keep 2-decimal currencies first? (Supporting `minorUnitDigits` in `SUPPORTED_CURRENCIES` is clean and avoids a later migration.)
2. **Changing main currency**: Should changing `user_settings.currency_code` require updating rates first and recalculate `base_signed_amount_cents`, or simply lock historical base totals?
