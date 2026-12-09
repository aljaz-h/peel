import { fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getCurrencyOption, MIN_PASSWORD_LENGTH, SUPPORTED_CURRENCIES } from '#lib/config';
import { todayInTimezone } from '#lib/domain/dates';
import { parseMoneyToCents } from '#lib/domain/money';
import { hashPassword, verifyPassword } from '#lib/server/auth/password';
import {
  clearSessionCookie,
  createSession,
  deleteAllUserSessions,
  deleteSession,
  setSessionCookie,
  shouldUseSecureCookie
} from '#lib/server/auth/session';
import { getTwoFactorStatus } from '#lib/server/auth/totp';
import { listUserPasskeys } from '#lib/server/auth/webauthn';
import { deleteAllOwnerData } from '#lib/server/backup';
import { listEncryptedBackupsOnDisk } from '#lib/server/backup/encrypted';
import { listMcpAccessLog } from '#lib/server/connections/mcp';
import { listApiTokens } from '#lib/server/connections/tokens';
import { listWebhooks } from '#lib/server/connections/webhooks';
import { encryptSecret } from '#lib/server/crypto';
import { getDb, getDbHandle } from '#lib/server/db';
import { users, userSettings } from '#lib/server/db/schema';
import { getEnv } from '#lib/server/env';
import { dispatchNotification, listPushDevices } from '#lib/server/notifications';
import {
  getNotificationMatrix,
  getUnreadInboxCount,
  listDeliveryLogs,
  listInboxNotifications
} from '#lib/server/notifications/center';
import {
  createAccount,
  setAccountArchived,
  updateAccount
} from '#lib/server/queries/accounts';
import {
  createCategory,
  listCategories,
  setCategoryArchived,
  updateCategory
} from '#lib/server/queries/categories';
import { getOwnerPaydayWindow } from '#lib/server/queries/recurring';
import { listTrash } from '#lib/server/queries/transactions';
import type { Actions, PageServerLoad } from './$types';

const allowedCurrencies = new Set(SUPPORTED_CURRENCIES.map((c) => c.code));

const LooksSchema = z.object({
  theme: z.enum(['dark', 'light', 'system']),
  themePreset: z.enum(['peel', 'mono', 'amoled']).default('peel'),
  accentColor: z.enum(['lime', 'sky', 'amber', 'mint', 'coral']).default('lime'),
  layoutWidth: z.enum(['narrow', 'comfortable', 'wide', 'full']).default('narrow'),
  currencyCode: z.string().refine((code) => allowedCurrencies.has(code), 'Invalid currency.'),
  blurAmounts: z.boolean(),
  comfortCushion: z.string().optional()
});

const PasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Enter your current password.'),
  newPassword: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`)
    .max(256, 'Password is too long.')
});

const AccountSchema = z.object({
  name: z.string().trim().min(1, 'Enter an account name.').max(60),
  type: z.enum(['checking', 'card', 'cash', 'savings']),
  startingBalance: z.string().default('0'),
  isSpendable: z.boolean()
});

const CategorySchema = z.object({
  name: z.string().trim().min(1, 'Enter a category name.').max(60),
  kind: z.enum(['expense', 'income']).default('expense')
});

export const load: PageServerLoad = async ({ locals, parent }) => {
  const handle = getDbHandle();
  const ownerId = locals.user!.id;
  const { accounts: activeAccounts } = await parent();

  // Only hit the DB for archived accounts (usually 0) rather than re-aggregating all 500k rows
  const archivedRows = handle.sqlite
    .prepare(
      `SELECT
         a.id,
         a.name,
         a.type,
         a.starting_balance_cents AS startingBalanceCents,
         a.starting_balance_cents + COALESCE(
           (SELECT SUM(t.signed_amount_cents) FROM transactions t
            WHERE t.owner_id = a.owner_id AND t.deleted_at IS NULL AND t.account_id = a.id),
           0
         ) AS balanceCents,
         a.is_spendable AS isSpendable,
         a.sort_order AS sortOrder,
         a.archived_at AS archivedAt
       FROM accounts a
       WHERE a.owner_id = ? AND a.archived_at IS NOT NULL
       ORDER BY a.sort_order ASC, a.created_at ASC`
    )
    .all(ownerId) as Array<{
    id: string;
    name: string;
    type: 'checking' | 'card' | 'cash' | 'savings';
    startingBalanceCents: number;
    balanceCents: number;
    isSpendable: number;
    sortOrder: number;
    archivedAt: number;
  }>;

  const allAccounts = [
    ...activeAccounts,
    ...archivedRows.map((r) => ({ ...r, isSpendable: Boolean(r.isSpendable) }))
  ];

  const settingsRow = handle.db
    .select()
    .from(userSettings)
    .where(eq(userSettings.ownerId, ownerId))
    .get();

  const today = todayInTimezone(locals.settings.timezone);
  const payday = getOwnerPaydayWindow(handle, ownerId, today);

  return {
    allAccounts,
    allCategories: listCategories(handle, ownerId, true),
    trashCount: listTrash(handle, ownerId, 200).length,
    payday,
    comfortCents: settingsRow?.comfortCents ?? 5000,
    extras: {
      weeklyCheckinEnabled: settingsRow?.weeklyCheckinEnabled ?? false,
      showNoSpendStreaks: settingsRow?.showNoSpendStreaks ?? false
    },
    connections: {
      inbox: listInboxNotifications(handle, ownerId, 40),
      unreadCount: getUnreadInboxCount(handle, ownerId),
      matrix: getNotificationMatrix(handle, ownerId),
      deliveries: listDeliveryLogs(handle, ownerId, 40),
      pushDevices: listPushDevices(handle, ownerId),
      webhooks: listWebhooks(handle, ownerId),
      tokens: listApiTokens(handle, ownerId),
      mcpLog: listMcpAccessLog(handle, ownerId, 30),
      settings: {
        pushHideDetails: settingsRow?.pushHideDetails ?? true,
        quietHoursEnabled: settingsRow?.quietHoursEnabled ?? false,
        quietHoursStart: settingsRow?.quietHoursStart ?? '22:00',
        quietHoursEnd: settingsRow?.quietHoursEnd ?? '08:00',
        dailyDigestEnabled: settingsRow?.dailyDigestEnabled ?? false,
        mcpEnabled: settingsRow?.mcpEnabled ?? false,
        hasCalendarFeed: Boolean(settingsRow?.calendarFeedTokenHash),
        calendarFeedHideAmounts: settingsRow?.calendarFeedHideAmounts ?? true,
        lastBackupError: settingsRow?.lastBackupError ?? null
      }
    },
    security: {
      ...getTwoFactorStatus(handle, ownerId),
      passkeys: listUserPasskeys(handle, ownerId)
    },
    notifications: {
      remindBeforeDays: settingsRow?.remindBeforeDays ?? 2,
      notifyBillReminders: settingsRow?.notifyBillReminders ?? true,
      notifyPriceChanges: settingsRow?.notifyPriceChanges ?? true,
      notifyEmailEnabled: settingsRow?.notifyEmailEnabled ?? false,
      notifyEmailBackup: settingsRow?.notifyEmailBackup ?? false,
      notifyWeeklySummary: settingsRow?.notifyWeeklySummary ?? false,
      smtpHost: settingsRow?.smtpHost ?? '',
      smtpPort: settingsRow?.smtpPort ?? 587,
      smtpUser: settingsRow?.smtpUser ?? '',
      hasSmtpPass: Boolean(settingsRow?.smtpPassEnc),
      smtpFrom: settingsRow?.smtpFrom ?? '',
      smtpTo: settingsRow?.smtpTo ?? '',
      smtpSecure: settingsRow?.smtpSecure ?? true
    },
    autoBackup: {
      enabled: settingsRow?.autoBackupEnabled ?? false,
      retention: settingsRow?.autoBackupRetention ?? 14,
      passphraseConfigured: (process.env.BACKUP_PASSPHRASE ?? '').trim().length >= 8,
      secretsKeyConfigured: Boolean(getEnv().secretsKeyHex),
      files: listEncryptedBackupsOnDisk().slice(0, 5)
    }
  };
};

export const actions: Actions = {
  saveLooks: async ({ request, locals, cookies, url }) => {
    const ownerId = locals.user!.id;
    const formData = await request.formData();

    const parsed = LooksSchema.safeParse({
      theme: String(formData.get('theme') ?? 'dark'),
      themePreset: String(formData.get('themePreset') ?? 'peel'),
      accentColor: String(formData.get('accentColor') ?? 'lime'),
      layoutWidth: String(formData.get('layoutWidth') ?? 'narrow'),
      currencyCode: String(formData.get('currencyCode') ?? 'EUR'),
      blurAmounts: formData.get('blurAmounts') === 'true',
      comfortCushion: formData.has('comfortCushion')
        ? String(formData.get('comfortCushion') ?? '')
        : undefined
    });

    if (!parsed.success) {
      return fail(400, { looksError: 'Please check your settings.' });
    }

    let comfortCentsUpdate: { comfortCents?: number } = {};
    if (parsed.data.comfortCushion !== undefined) {
      const raw = parsed.data.comfortCushion.trim();
      const cents = raw === '' ? 0 : parseMoneyToCents(raw);
      if (cents === null || cents < 0) {
        return fail(400, { looksError: 'Enter a valid comfort cushion (0 or greater).' });
      }
      comfortCentsUpdate = { comfortCents: cents };
    }

    const currency = getCurrencyOption(parsed.data.currencyCode);
    const db = getDb();
    db.update(userSettings)
      .set({
        theme: parsed.data.theme,
        themePreset: parsed.data.themePreset,
        accentColor: parsed.data.accentColor,
        layoutWidth: parsed.data.layoutWidth,
        currencyCode: currency.code,
        locale: currency.locale,
        blurAmounts: parsed.data.blurAmounts,
        ...comfortCentsUpdate,
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, ownerId))
      .run();

    const cookieOpts = {
      path: '/',
      httpOnly: false,
      sameSite: 'lax' as const,
      secure: shouldUseSecureCookie(url, request.headers),
      maxAge: 60 * 60 * 24 * 365
    };
    cookies.set('peel_theme', parsed.data.theme, cookieOpts);
    cookies.set('peel_preset', parsed.data.themePreset, cookieOpts);
    cookies.set('peel_accent', parsed.data.accentColor, cookieOpts);

    return { looksSaved: true };
  },

  createAccount: async ({ request, locals }) => {
    const formData = await request.formData();
    const parsed = AccountSchema.safeParse({
      name: String(formData.get('name') ?? ''),
      type: String(formData.get('type') ?? 'checking'),
      startingBalance: String(formData.get('startingBalance') ?? '0'),
      isSpendable: formData.get('isSpendable') === 'true'
    });

    if (!parsed.success) {
      return fail(400, { accountError: parsed.error.issues[0]?.message ?? 'Invalid account.' });
    }

    const cents = parseMoneyToCents(parsed.data.startingBalance || '0');
    if (cents === null) {
      return fail(400, { accountError: 'Enter a valid starting balance.' });
    }

    createAccount(getDbHandle(), locals.user!.id, {
      name: parsed.data.name,
      type: parsed.data.type,
      startingBalanceCents: cents,
      isSpendable: parsed.data.isSpendable
    });
    return { accountSaved: true };
  },

  updateAccount: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    const parsed = AccountSchema.safeParse({
      name: String(formData.get('name') ?? ''),
      type: String(formData.get('type') ?? 'checking'),
      startingBalance: String(formData.get('startingBalance') ?? '0'),
      isSpendable: formData.get('isSpendable') === 'true'
    });

    if (!id || !parsed.success) {
      return fail(400, { accountError: 'Invalid account update.' });
    }

    const cents = parseMoneyToCents(parsed.data.startingBalance || '0');
    if (cents === null) {
      return fail(400, { accountError: 'Enter a valid starting balance.' });
    }

    updateAccount(getDbHandle(), locals.user!.id, id, {
      name: parsed.data.name,
      type: parsed.data.type,
      startingBalanceCents: cents,
      isSpendable: parsed.data.isSpendable
    });
    return { accountSaved: true };
  },

  toggleArchiveAccount: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    const archived = formData.get('archived') === 'true';
    if (!id) return fail(400, { accountError: 'Missing account ID.' });
    setAccountArchived(getDbHandle(), locals.user!.id, id, archived);
    return { accountSaved: true };
  },

  createCategory: async ({ request, locals }) => {
    const formData = await request.formData();
    const parsed = CategorySchema.safeParse({
      name: String(formData.get('name') ?? ''),
      kind: String(formData.get('kind') ?? 'expense')
    });
    if (!parsed.success) {
      return fail(400, { categoryError: parsed.error.issues[0]?.message ?? 'Invalid category.' });
    }
    createCategory(getDbHandle(), locals.user!.id, parsed.data);
    return { categorySaved: true };
  },

  renameCategory: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    const name = String(formData.get('name') ?? '').trim();
    if (!id || !name || name.length > 60) {
      return fail(400, { categoryError: 'Enter a valid category name.' });
    }
    updateCategory(getDbHandle(), locals.user!.id, id, { name });
    return { categorySaved: true };
  },

  toggleArchiveCategory: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = String(formData.get('id') ?? '');
    const archived = formData.get('archived') === 'true';
    if (!id) return fail(400, { categoryError: 'Missing category ID.' });
    setCategoryArchived(getDbHandle(), locals.user!.id, id, archived);
    return { categorySaved: true };
  },

  changePassword: async ({ request, locals, cookies, url }) => {
    const ownerId = locals.user!.id;
    const formData = await request.formData();

    const parsed = PasswordSchema.safeParse({
      currentPassword: String(formData.get('currentPassword') ?? ''),
      newPassword: String(formData.get('newPassword') ?? '')
    });

    if (!parsed.success) {
      const flat = parsed.error.flatten().fieldErrors;
      return fail(400, {
        passwordErrors: {
          currentPassword: flat.currentPassword?.[0] ?? null,
          newPassword: flat.newPassword?.[0] ?? null
        }
      });
    }

    const db = getDb();
    const user = db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, ownerId))
      .get();

    if (!user || !(await verifyPassword(user.passwordHash, parsed.data.currentPassword))) {
      return fail(400, {
        passwordErrors: {
          currentPassword: 'Current password is incorrect.',
          newPassword: null
        }
      });
    }

    const newHash = await hashPassword(parsed.data.newPassword);
    db.update(users)
      .set({ passwordHash: newHash, updatedAt: Date.now() })
      .where(eq(users.id, ownerId))
      .run();

    deleteAllUserSessions(db, ownerId);
    const session = createSession(db, ownerId, true);
    const secure = shouldUseSecureCookie(url, request.headers);
    setSessionCookie(cookies, session.token, session.expiresAt, true, secure);

    return { passwordChanged: true };
  },

  saveNotifications: async ({ request, locals }) => {
    const formData = await request.formData();
    const remindBeforeDays = Math.max(
      0,
      Math.min(30, Number.parseInt(String(formData.get('remindBeforeDays') ?? '2'), 10) || 2)
    );
    const smtpHost = String(formData.get('smtpHost') ?? '').trim() || null;
    const smtpPortRaw = Number.parseInt(String(formData.get('smtpPort') ?? '587'), 10);
    const smtpPort = Number.isFinite(smtpPortRaw) && smtpPortRaw > 0 ? smtpPortRaw : null;
    const smtpUser = String(formData.get('smtpUser') ?? '').trim() || null;
    const smtpPassRaw = String(formData.get('smtpPass') ?? '');
    const smtpFrom = String(formData.get('smtpFrom') ?? '').trim() || null;
    const smtpTo = String(formData.get('smtpTo') ?? '').trim() || null;
    const smtpSecure = formData.get('smtpSecure') === 'true';

    const updates: Partial<typeof userSettings.$inferInsert> = {
      remindBeforeDays,
      notifyBillReminders: formData.get('notifyBillReminders') === 'true',
      notifyPriceChanges: formData.get('notifyPriceChanges') === 'true',
      notifyEmailEnabled: formData.get('notifyEmailEnabled') === 'true',
      notifyEmailBackup: formData.get('notifyEmailBackup') === 'true',
      notifyWeeklySummary: formData.get('notifyWeeklySummary') === 'true',
      smtpHost,
      smtpPort,
      smtpUser,
      smtpFrom,
      smtpTo,
      smtpSecure,
      updatedAt: Date.now()
    };

    if (smtpPassRaw.length > 0) {
      if (!getEnv().secretsKeyHex) {
        return fail(400, {
          notifError: 'Set a 64-hex-char SECRETS_KEY in .env before saving an SMTP password.'
        });
      }
      updates.smtpPassEnc = encryptSecret(smtpPassRaw);
    }

    getDb()
      .update(userSettings)
      .set(updates)
      .where(eq(userSettings.ownerId, locals.user!.id))
      .run();

    return { notificationsSaved: true };
  },

  sendTestNotification: async ({ locals }) => {
    const res = await dispatchNotification(getDbHandle(), locals.user!.id, {
      title: 'Test notification',
      body: 'Your Peel reminders are configured and working.',
      url: '/settings'
    });
    return { testNotificationResult: res };
  },

  saveAutoBackup: async ({ request, locals }) => {
    const formData = await request.formData();
    const enabled = formData.get('autoBackupEnabled') === 'true';
    const retention = Math.max(
      1,
      Math.min(365, Number.parseInt(String(formData.get('autoBackupRetention') ?? '14'), 10) || 14)
    );
    getDb()
      .update(userSettings)
      .set({
        autoBackupEnabled: enabled,
        autoBackupRetention: retention,
        updatedAt: Date.now()
      })
      .where(eq(userSettings.ownerId, locals.user!.id))
      .run();
    return { autoBackupSaved: true };
  },

  deleteAllData: async ({ request, locals }) => {
    const formData = await request.formData();
    const confirmText = String(formData.get('confirmText') ?? '').trim();
    if (confirmText !== 'DELETE') {
      return fail(400, { deleteError: 'Type DELETE to confirm.' });
    }
    deleteAllOwnerData(getDbHandle(), locals.user!.id);
    return { dataDeleted: true };
  },

  logout: async ({ locals, cookies, url, request }) => {
    const db = getDb();
    if (locals.sessionId) {
      deleteSession(db, locals.sessionId);
    }
    const secure = shouldUseSecureCookie(url, request.headers);
    clearSessionCookie(cookies, secure);
    throw redirect(303, '/login');
  }
};
