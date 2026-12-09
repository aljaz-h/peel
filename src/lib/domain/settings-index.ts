export type SettingsSectionId =
  | 'appearance'
  | 'money'
  | 'notifications'
  | 'connections'
  | 'security'
  | 'data'
  | 'extras'
  | 'about';

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  label: string;
  href: string;
}

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  { id: 'appearance', label: 'Appearance', href: '/settings/appearance' },
  { id: 'money', label: 'Money', href: '/settings/money' },
  { id: 'notifications', label: 'Notifications', href: '/settings/notifications' },
  { id: 'connections', label: 'Connections', href: '/settings/connections' },
  { id: 'security', label: 'Security', href: '/settings/security' },
  { id: 'data', label: 'Data', href: '/settings/data' },
  { id: 'extras', label: 'Extras', href: '/settings/extras' },
  { id: 'about', label: 'About', href: '/settings/about' }
] as const;

export interface SettingsSearchItem {
  id: string;
  label: string;
  section: SettingsSectionId;
  sectionLabel: string;
  href: string;
  keywords: string;
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchItem[] = [
  { id: 'theme-preset', label: 'Theme (Peel, Mono, AMOLED)', section: 'appearance', sectionLabel: 'Appearance', href: '/settings/appearance?highlight=theme-preset', keywords: 'theme mono amoled peel dark light color' },
  { id: 'accent-color', label: 'Accent colour', section: 'appearance', sectionLabel: 'Appearance', href: '/settings/appearance?highlight=accent-color', keywords: 'accent lime sky amber mint coral colour' },
  { id: 'layout-width', label: 'Layout width & device override', section: 'appearance', sectionLabel: 'Appearance', href: '/settings/appearance?highlight=layout-width', keywords: 'width narrow comfortable wide full desktop' },
  { id: 'blur-amounts', label: 'Blur amounts by default', section: 'appearance', sectionLabel: 'Appearance', href: '/settings/appearance?highlight=blur-amounts', keywords: 'blur privacy hide amounts money' },
  { id: 'reduce-motion', label: 'Reduce motion', section: 'appearance', sectionLabel: 'Appearance', href: '/settings/appearance?highlight=reduce-motion', keywords: 'motion animations reduce accessibility' },

  { id: 'currency', label: 'Currency', section: 'money', sectionLabel: 'Money', href: '/settings/money?highlight=currency', keywords: 'currency eur usd gbp symbol' },
  { id: 'comfort-cushion', label: 'Comfort cushion', section: 'money', sectionLabel: 'Money', href: '/settings/money?highlight=comfort-cushion', keywords: 'comfort cushion tight afford low point warning' },
  { id: 'accounts', label: 'Accounts', section: 'money', sectionLabel: 'Money', href: '/settings/money?highlight=accounts', keywords: 'accounts bank checking savings cash archive balance' },
  { id: 'categories', label: 'Categories & monthly limits', section: 'money', sectionLabel: 'Money', href: '/settings/money?highlight=categories', keywords: 'categories limits reorder rename archive' },

  { id: 'notif-matrix', label: 'Events & channels', section: 'notifications', sectionLabel: 'Notifications', href: '/settings/notifications?highlight=notif-matrix', keywords: 'notifications alerts reminders bills overdue price change' },
  { id: 'quiet-hours', label: 'Quiet hours & daily digest', section: 'notifications', sectionLabel: 'Notifications', href: '/settings/notifications?highlight=quiet-hours', keywords: 'quiet hours digest summary schedule' },
  { id: 'push-devices', label: 'Web Push devices', section: 'notifications', sectionLabel: 'Notifications', href: '/settings/notifications?highlight=push-devices', keywords: 'push pwa iphone phone notifications' },
  { id: 'smtp-email', label: 'Email (SMTP)', section: 'notifications', sectionLabel: 'Notifications', href: '/settings/notifications?highlight=smtp-email', keywords: 'email smtp tls test server' },

  { id: 'webhooks', label: 'Webhooks (ntfy, Discord, JSON)', section: 'connections', sectionLabel: 'Connections', href: '/settings/connections?highlight=webhooks', keywords: 'webhook ntfy discord hmac json' },
  { id: 'api-tokens', label: 'API tokens', section: 'connections', sectionLabel: 'Connections', href: '/settings/connections?highlight=api-tokens', keywords: 'api token bearer rest scope' },
  { id: 'mcp-server', label: 'MCP server', section: 'connections', sectionLabel: 'Connections', href: '/settings/connections?highlight=mcp-server', keywords: 'mcp claude ai server' },
  { id: 'calendar-feed', label: 'Private calendar feed (.ics)', section: 'connections', sectionLabel: 'Connections', href: '/settings/connections?highlight=calendar-feed', keywords: 'calendar ics feed bills paydays' },

  { id: 'change-password', label: 'Change password', section: 'security', sectionLabel: 'Security', href: '/settings/security?highlight=change-password', keywords: 'password login credentials' },
  { id: 'two-factor', label: 'Two-factor (TOTP) & Passkeys', section: 'security', sectionLabel: 'Security', href: '/settings/security?highlight=two-factor', keywords: '2fa totp authenticator recovery passkey webauthn faceid' },
  { id: 'active-sessions', label: 'Active sessions & log out', section: 'security', sectionLabel: 'Security', href: '/settings/security?highlight=active-sessions', keywords: 'sessions logout sign out devices' },

  { id: 'backup-export', label: 'Export CSV, backup & restore', section: 'data', sectionLabel: 'Data', href: '/settings/data?highlight=backup-export', keywords: 'export csv backup restore zip json peelenc' },
  { id: 'auto-backup', label: 'Automatic encrypted backups', section: 'data', sectionLabel: 'Data', href: '/settings/data?highlight=auto-backup', keywords: 'automatic backup schedule passphrase retention' },
  { id: 'trash', label: 'Trash', section: 'data', sectionLabel: 'Data', href: '/settings/data?highlight=trash', keywords: 'trash deleted restore' },
  { id: 'danger-zone', label: 'Delete all data', section: 'data', sectionLabel: 'Data', href: '/settings/data?highlight=danger-zone', keywords: 'delete wipe reset danger zone' },

  { id: 'weekly-checkin', label: 'Weekly check-in', section: 'extras', sectionLabel: 'Extras', href: '/settings/extras?highlight=weekly-checkin', keywords: 'weekly check-in review optional' },
  { id: 'no-spend-streaks', label: 'No-spend streaks', section: 'extras', sectionLabel: 'Extras', href: '/settings/extras?highlight=no-spend-streaks', keywords: 'no-spend streak fun optional' },

  { id: 'about-version', label: 'Version, changelog & docs', section: 'about', sectionLabel: 'About', href: '/settings/about?highlight=about-version', keywords: 'version about changelog docs license' }
];

export function searchSettings(query: string): SettingsSearchItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SETTINGS_SEARCH_INDEX.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.sectionLabel.toLowerCase().includes(q) ||
      item.keywords.includes(q)
  ).slice(0, 8);
}
