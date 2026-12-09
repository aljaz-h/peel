import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull()
});

export const sessions = sqliteTable(
  'sessions',
  {
    id: text('id').primaryKey(), // SHA-256 hash of opaque session token
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    persistent: integer('persistent', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_sessions_user_id').on(table.userId)]
);

export const loginAttempts = sqliteTable(
  'login_attempts',
  {
    id: text('id').primaryKey(),
    key: text('key').notNull(),
    attemptedAt: integer('attempted_at').notNull(),
    succeeded: integer('succeeded', { mode: 'boolean' }).notNull().default(false)
  },
  (table) => [index('idx_login_attempts_key_time').on(table.key, table.attemptedAt)]
);

export const userSettings = sqliteTable('user_settings', {
  ownerId: text('owner_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  currencyCode: text('currency_code').notNull().default('EUR'),
  locale: text('locale').notNull().default('en-IE'),
  timezone: text('timezone').notNull().default('UTC'),
  theme: text('theme', { enum: ['dark', 'light', 'system'] })
    .notNull()
    .default('dark'),
  blurAmounts: integer('blur_amounts', { mode: 'boolean' }).notNull().default(false),
  // Phase 2 notifications & SMTP
  remindBeforeDays: integer('remind_before_days').notNull().default(2),
  notifyBillReminders: integer('notify_bill_reminders', { mode: 'boolean' })
    .notNull()
    .default(true),
  notifyPriceChanges: integer('notify_price_changes', { mode: 'boolean' })
    .notNull()
    .default(true),
  notifyEmailEnabled: integer('notify_email_enabled', { mode: 'boolean' })
    .notNull()
    .default(false),
  notifyEmailBackup: integer('notify_email_backup', { mode: 'boolean' })
    .notNull()
    .default(false),
  notifyWeeklySummary: integer('notify_weekly_summary', { mode: 'boolean' })
    .notNull()
    .default(false),
  smtpHost: text('smtp_host'),
  smtpPort: integer('smtp_port'),
  smtpUser: text('smtp_user'),
  smtpPassEnc: text('smtp_pass_enc'),
  smtpFrom: text('smtp_from'),
  smtpTo: text('smtp_to'),
  smtpSecure: integer('smtp_secure', { mode: 'boolean' }).notNull().default(true),
  vapidPublicKey: text('vapid_public_key'),
  vapidPrivateKeyEnc: text('vapid_private_key_enc'),
  // Phase 5 automatic encrypted backups
  autoBackupEnabled: integer('auto_backup_enabled', { mode: 'boolean' })
    .notNull()
    .default(false),
  autoBackupRetention: integer('auto_backup_retention').notNull().default(14),
  // Batch 2 planning
  comfortCents: integer('comfort_cents').notNull().default(5000),
  lowPointDismissedKey: text('low_point_dismissed_key'),
  // Batch 5 check-ins & fun (all optional features default OFF)
  weeklyCheckinEnabled: integer('weekly_checkin_enabled', { mode: 'boolean' })
    .notNull()
    .default(false),
  weeklyCheckinDay: integer('weekly_checkin_day').notNull().default(0),
  lastCheckinWeekKey: text('last_checkin_week_key'),
  showNoSpendStreaks: integer('show_no_spend_streaks', { mode: 'boolean' })
    .notNull()
    .default(false),
  // Batch 7 connections (all outbound/external features default OFF; privacy defaults ON)
  pushHideDetails: integer('push_hide_details', { mode: 'boolean' }).notNull().default(true),
  quietHoursEnabled: integer('quiet_hours_enabled', { mode: 'boolean' }).notNull().default(false),
  quietHoursStart: text('quiet_hours_start').notNull().default('22:00'),
  quietHoursEnd: text('quiet_hours_end').notNull().default('08:00'),
  dailyDigestEnabled: integer('daily_digest_enabled', { mode: 'boolean' }).notNull().default(false),
  dailyDigestHour: integer('daily_digest_hour').notNull().default(8),
  mcpEnabled: integer('mcp_enabled', { mode: 'boolean' }).notNull().default(false),
  calendarFeedTokenHash: text('calendar_feed_token_hash'),
  calendarFeedHideAmounts: integer('calendar_feed_hide_amounts', { mode: 'boolean' })
    .notNull()
    .default(true),
  lastBackupError: text('last_backup_error'),
  lastBackupFailedAt: integer('last_backup_failed_at'),
  // Batch 9 customization (defaults keep Peel theme, narrow layout, and current Home)
  themePreset: text('theme_preset', { enum: ['peel', 'mono', 'amoled'] })
    .notNull()
    .default('peel'),
  accentColor: text('accent_color', { enum: ['lime', 'sky', 'amber', 'mint', 'coral'] })
    .notNull()
    .default('lime'),
  layoutWidth: text('layout_width', { enum: ['narrow', 'comfortable', 'wide', 'full'] })
    .notNull()
    .default('narrow'),
  homeLayoutDesktop: text('home_layout_desktop'),
  homeLayoutMobile: text('home_layout_mobile'),
  updatedAt: integer('updated_at').notNull()
});

export const accounts = sqliteTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type', { enum: ['checking', 'card', 'cash', 'savings'] })
      .notNull()
      .default('checking'),
    startingBalanceCents: integer('starting_balance_cents').notNull().default(0),
    isSpendable: integer('is_spendable', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: integer('archived_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [index('idx_accounts_owner_sort').on(table.ownerId, table.sortOrder)]
);

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['expense', 'income'] })
      .notNull()
      .default('expense'),
    icon: text('icon'),
    monthlyLimitCents: integer('monthly_limit_cents'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: integer('archived_at'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_categories_owner_kind_sort').on(table.ownerId, table.kind, table.sortOrder)]
);

export const recurringRules = sqliteTable(
  'recurring_rules',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['subscription', 'bill', 'income'] }).notNull(),
    isMainPayday: integer('is_main_payday', { mode: 'boolean' }).notNull().default(false),
    amountCents: integer('amount_cents').notNull(),
    frequency: text('frequency', {
      enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']
    })
      .notNull()
      .default('monthly'),
    anchorDate: text('anchor_date').notNull(), // YYYY-MM-DD (preserves original start / billing day, e.g. 31st & leap years)
    trackFromDate: text('track_from_date').notNull(), // YYYY-MM-DD (only unpaid occurrences >= trackFromDate count)
    endDate: text('end_date'), // optional YYYY-MM-DD for installments
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    status: text('status', { enum: ['active', 'trial', 'paused', 'cancelled'] })
      .notNull()
      .default('active'),
    trialEndsOn: text('trial_ends_on'),
    cancelByDate: text('cancel_by_date'),
    remindDaysBefore: integer('remind_days_before'),
    autoPost: integer('auto_post', { mode: 'boolean' }).notNull().default(false),
    cushionEnabled: integer('cushion_enabled', { mode: 'boolean' }).notNull().default(false),
    cushionStartedOn: text('cushion_started_on'),
    notes: text('notes'),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    check('chk_recurring_amount_positive', sql`amount_cents > 0`),
    index('idx_recurring_owner_status').on(table.ownerId, table.deletedAt, table.status)
  ]
);

export const recurringPriceHistory = sqliteTable(
  'recurring_price_history',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recurringRuleId: text('recurring_rule_id')
      .notNull()
      .references(() => recurringRules.id, { onDelete: 'cascade' }),
    oldAmountCents: integer('old_amount_cents').notNull(),
    newAmountCents: integer('new_amount_cents').notNull(),
    effectiveDate: text('effective_date').notNull(),
    acknowledgedAt: integer('acknowledged_at'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    index('idx_price_history_owner_rule').on(
      table.ownerId,
      table.recurringRuleId,
      table.effectiveDate
    )
  ]
);

export const recurringOccurrenceOverrides = sqliteTable(
  'recurring_occurrence_overrides',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recurringRuleId: text('recurring_rule_id')
      .notNull()
      .references(() => recurringRules.id, { onDelete: 'cascade' }),
    originalDueDate: text('original_due_date').notNull(),
    action: text('action', { enum: ['skip', 'reschedule'] }).notNull(),
    rescheduledDate: text('rescheduled_date'),
    note: text('note'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    uniqueIndex('idx_recurring_override_unique').on(
      table.ownerId,
      table.recurringRuleId,
      table.originalDueDate
    )
  ]
);

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clientId: text('client_id'),
    type: text('type', { enum: ['expense', 'income', 'transfer', 'adjustment'] }).notNull(),
    signedAmountCents: integer('signed_amount_cents').notNull(),
    transferGroupId: text('transfer_group_id'),
    date: text('date').notNull(), // YYYY-MM-DD in user timezone
    description: text('description').notNull(),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    recurringRuleId: text('recurring_rule_id').references(() => recurringRules.id, {
      onDelete: 'set null'
    }),
    recurringDueDate: text('recurring_due_date'),
    importHash: text('import_hash'),
    notes: text('notes'),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    check(
      'chk_transactions_amount_sign',
      sql`(type = 'expense' AND signed_amount_cents < 0) OR (type = 'income' AND signed_amount_cents > 0) OR (type = 'transfer' AND signed_amount_cents != 0) OR (type = 'adjustment' AND signed_amount_cents != 0)`
    ),
    index('idx_tx_owner_date_id').on(table.ownerId, table.deletedAt, table.date, table.id),
    index('idx_tx_owner_account_balance').on(
      table.ownerId,
      table.deletedAt,
      table.accountId,
      table.signedAmountCents
    ),
    index('idx_tx_owner_category_date').on(
      table.ownerId,
      table.deletedAt,
      table.categoryId,
      table.date
    ),
    index('idx_tx_owner_desc_cat').on(
      table.ownerId,
      table.deletedAt,
      sql`lower(${table.description})`,
      table.date
    ),
    uniqueIndex('idx_tx_owner_client_id')
      .on(table.ownerId, table.clientId)
      .where(sql`${table.clientId} IS NOT NULL`),
    uniqueIndex('idx_tx_owner_recurring_occ')
      .on(table.ownerId, table.recurringRuleId, table.recurringDueDate)
      .where(sql`${table.deletedAt} IS NULL AND ${table.recurringRuleId} IS NOT NULL`),
    index('idx_tx_owner_import_hash')
      .on(table.ownerId, table.importHash)
      .where(sql`${table.importHash} IS NOT NULL`)
  ]
);

export const favorites = sqliteTable(
  'favorites',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    type: text('type', { enum: ['expense', 'income'] })
      .notNull()
      .default('expense'),
    amountCents: integer('amount_cents').notNull(),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    notes: text('notes'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    check('chk_favorites_amount_positive', sql`amount_cents > 0`),
    index('idx_favorites_owner_sort').on(table.ownerId, table.sortOrder)
  ]
);

export const goals = sqliteTable(
  'goals',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'restrict' }),
    targetCents: integer('target_cents').notNull(),
    savedCents: integer('saved_cents').notNull().default(0),
    monthlyContributionCents: integer('monthly_contribution_cents').notNull().default(0),
    contributionDay: integer('contribution_day'),
    targetDate: text('target_date'),
    sortOrder: integer('sort_order').notNull().default(0),
    completedAt: integer('completed_at'),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    check('chk_goals_target_positive', sql`target_cents > 0`),
    check('chk_goals_saved_nonnegative', sql`saved_cents >= 0`),
    index('idx_goals_owner_sort').on(table.ownerId, table.deletedAt, table.sortOrder)
  ]
);

export const goalContributions = sqliteTable(
  'goal_contributions',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    goalId: text('goal_id')
      .notNull()
      .references(() => goals.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(), // signed: >0 deposit, <0 withdrawal
    linkedTransactionId: text('linked_transaction_id').references(() => transactions.id, {
      onDelete: 'set null'
    }),
    date: text('date').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    check('chk_goal_contrib_nonzero', sql`amount_cents != 0`),
    index('idx_goal_contrib_owner_goal_date').on(table.ownerId, table.goalId, table.date)
  ]
);

export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  deviceName: text('device_name').notNull().default('This browser'),
  userAgent: text('user_agent'),
  lastUsedAt: integer('last_used_at'),
  createdAt: integer('created_at').notNull()
});

export const dismissedSubscriptionSuggestions = sqliteTable(
  'dismissed_subscription_suggestions',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    normalizedName: text('normalized_name').notNull(),
    dismissedAt: integer('dismissed_at').notNull()
  },
  (table) => [
    uniqueIndex('idx_dismissed_sub_owner_name').on(table.ownerId, table.normalizedName)
  ]
);

export const userTwoFactor = sqliteTable('user_two_factor', {
  ownerId: text('owner_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  totpSecretEnc: text('totp_secret_enc').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  lastUsedStep: integer('last_used_step'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull()
});

export const recoveryCodes = sqliteTable(
  'recovery_codes',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    usedAt: integer('used_at'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_recovery_codes_owner').on(table.ownerId, table.usedAt)]
);

export const passkeys = sqliteTable(
  'passkeys',
  {
    id: text('id').primaryKey(), // base64url credential ID
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    publicKey: text('public_key').notNull(), // base64url COSE public key
    counter: integer('counter').notNull().default(0),
    transports: text('transports'),
    backedUp: integer('backed_up', { mode: 'boolean' }).notNull().default(false),
    deviceType: text('device_type').notNull().default('singleDevice'),
    createdAt: integer('created_at').notNull(),
    lastUsedAt: integer('last_used_at')
  },
  (table) => [index('idx_passkeys_owner').on(table.ownerId)]
);

export const authChallenges = sqliteTable(
  'auth_challenges',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id').references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['2fa_login', 'webauthn_reg', 'webauthn_auth'] }).notNull(),
    challenge: text('challenge').notNull(),
    persistent: integer('persistent', { mode: 'boolean' }).notNull().default(false),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_auth_challenges_expires').on(table.expiresAt)]
);

export const notificationLog = sqliteTable(
  'notification_log',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dedupeKey: text('dedupe_key').notNull(),
    channel: text('channel', { enum: ['web_push', 'email'] }).notNull(),
    sentAt: integer('sent_at').notNull()
  },
  (table) => [
    uniqueIndex('idx_notif_log_unique').on(table.ownerId, table.dedupeKey, table.channel)
  ]
);

export const transactionSplits = sqliteTable(
  'transaction_splits',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    amountCents: integer('amount_cents').notNull(),
    note: text('note'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    index('idx_tx_splits_owner_tx').on(table.ownerId, table.transactionId),
    index('idx_tx_splits_owner_cat').on(table.ownerId, table.categoryId),
    check('chk_tx_splits_pos', sql`${table.amountCents} > 0`)
  ]
);

export const transactionReceipts = sqliteTable(
  'transaction_receipts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    transactionId: text('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    index('idx_tx_receipts_owner_tx').on(table.ownerId, table.transactionId),
    check('chk_tx_receipts_size', sql`${table.sizeBytes} > 0`)
  ]
);

export const debts = sqliteTable(
  'debts',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    direction: text('direction', { enum: ['owed_to_me', 'i_owe'] }).notNull(),
    personName: text('person_name').notNull(),
    amountCents: integer('amount_cents').notNull(),
    paidCents: integer('paid_cents').notNull().default(0),
    dueDate: text('due_date'), // YYYY-MM-DD nullable
    linkedRecurringRuleId: text('linked_recurring_rule_id').references(() => recurringRules.id, {
      onDelete: 'set null'
    }),
    note: text('note'),
    settledAt: integer('settled_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [
    index('idx_debts_owner_dir').on(table.ownerId, table.direction, table.settledAt),
    index('idx_debts_owner_due').on(table.ownerId, table.dueDate),
    check('chk_debts_amount_pos', sql`${table.amountCents} > 0`),
    check('chk_debts_paid_bounds', sql`${table.paidCents} >= 0 AND ${table.paidCents} <= ${table.amountCents}`)
  ]
);

export const debtPayments = sqliteTable(
  'debt_payments',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    debtId: text('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    amountCents: integer('amount_cents').notNull(),
    date: text('date').notNull(), // YYYY-MM-DD
    linkedTransactionId: text('linked_transaction_id').references(() => transactions.id, {
      onDelete: 'set null'
    }),
    note: text('note'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    index('idx_debt_payments_owner_debt').on(table.ownerId, table.debtId),
    check('chk_debt_payments_pos', sql`${table.amountCents} > 0`)
  ]
);

export const notificationPreferences = sqliteTable(
  'notification_preferences',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type', {
      enum: [
        'bill_due',
        'bill_overdue',
        'price_change',
        'low_point',
        'category_limit',
        'goal_reached',
        'payday',
        'weekly_checkin',
        'backup_failed',
        'new_login'
      ]
    }).notNull(),
    inApp: integer('in_app', { mode: 'boolean' }).notNull().default(true),
    push: integer('push', { mode: 'boolean' }).notNull().default(false),
    email: integer('email', { mode: 'boolean' }).notNull().default(false),
    webhook: integer('webhook', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [uniqueIndex('idx_notif_prefs_owner_event').on(table.ownerId, table.eventType)]
);

export const inboxNotifications = sqliteTable(
  'inbox_notifications',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    url: text('url').notNull().default('/'),
    dedupeKey: text('dedupe_key'),
    readAt: integer('read_at'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    index('idx_inbox_owner_read_created').on(table.ownerId, table.readAt, table.createdAt),
    uniqueIndex('idx_inbox_owner_dedupe')
      .on(table.ownerId, table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL`)
  ]
);

export const notificationDeliveries = sqliteTable(
  'notification_deliveries',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    channel: text('channel', { enum: ['web_push', 'email', 'webhook'] }).notNull(),
    target: text('target'),
    dedupeKey: text('dedupe_key'),
    status: text('status', {
      enum: ['sent', 'failed', 'queued_digest', 'skipped_quiet']
    }).notNull(),
    attempts: integer('attempts').notNull().default(1),
    httpStatus: integer('http_status'),
    errorMessage: text('error_message'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [
    index('idx_notif_deliv_owner_created').on(table.ownerId, table.createdAt),
    index('idx_notif_deliv_owner_dedupe').on(table.ownerId, table.dedupeKey, table.channel)
  ]
);

export const webhooks = sqliteTable(
  'webhooks',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    preset: text('preset', { enum: ['generic', 'ntfy', 'discord'] }).notNull().default('generic'),
    url: text('url').notNull(),
    secretEnc: text('secret_enc'),
    allowPrivateNetwork: integer('allow_private_network', { mode: 'boolean' })
      .notNull()
      .default(false),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [index('idx_webhooks_owner').on(table.ownerId)]
);

export const apiTokens = sqliteTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    tokenPrefix: text('token_prefix').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    scopeRead: integer('scope_read', { mode: 'boolean' }).notNull().default(true),
    scopeWrite: integer('scope_write', { mode: 'boolean' }).notNull().default(false),
    expiresAt: integer('expires_at'),
    revokedAt: integer('revoked_at'),
    lastUsedAt: integer('last_used_at'),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_api_tokens_owner').on(table.ownerId, table.revokedAt)]
);

export const mcpAccessLog = sqliteTable(
  'mcp_access_log',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenId: text('token_id').references(() => apiTokens.id, { onDelete: 'set null' }),
    tokenName: text('token_name').notNull(),
    toolName: text('tool_name').notNull(),
    status: text('status', { enum: ['ok', 'denied', 'error'] }).notNull(),
    origin: text('origin'),
    durationMs: integer('duration_ms').notNull().default(0),
    createdAt: integer('created_at').notNull()
  },
  (table) => [index('idx_mcp_log_owner_created').on(table.ownerId, table.createdAt)]
);
