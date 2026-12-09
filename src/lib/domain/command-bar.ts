import { formatShortDate } from './dates';
import { formatCents } from './money';
import { parseQuickEntry } from './quick-entry';
import { searchSettings } from './settings-index';

export interface CommandAccount {
  id: string;
  name: string;
}

export interface CommandCategory {
  id: string;
  name: string;
  kind: 'expense' | 'income';
}

export interface CommandUnpaidBill {
  ruleId: string;
  ruleName: string;
  amountCents: number;
  originalDueDate: string;
  effectiveDueDate: string;
  accountId: string;
  accountName: string;
  categoryName: string | null;
  isOverdue: boolean;
}

export interface CommandFavorite {
  id: string;
  name: string;
  type: 'expense' | 'income';
  amountCents: number;
  categoryId: string | null;
  categoryName: string | null;
  accountId: string;
  accountName: string;
  notes: string | null;
}

export type CommandItem =
  | {
      id: string;
      kind: 'add_tx';
      mutatesMoney: true;
      title: string;
      subtitle: string;
      badge: string;
      payload: {
        type: 'expense' | 'income';
        amountCents: number;
        description: string;
        categoryId: string | null;
        categoryName: string | null;
        accountId: string;
        accountName: string;
        date: string;
      };
    }
  | {
      id: string;
      kind: 'pay_bill';
      mutatesMoney: true;
      title: string;
      subtitle: string;
      badge: string;
      payload: {
        ruleId: string;
        ruleName: string;
        amountCents: number;
        originalDueDate: string;
        effectiveDueDate: string;
        accountName: string;
      };
    }
  | {
      id: string;
      kind: 'run_favorite';
      mutatesMoney: true;
      title: string;
      subtitle: string;
      badge: string;
      payload: CommandFavorite;
    }
  | {
      id: string;
      kind: 'search';
      mutatesMoney: false;
      title: string;
      subtitle: string;
      badge: string;
      query: string;
    }
  | {
      id: string;
      kind: 'navigate';
      mutatesMoney: false;
      title: string;
      subtitle: string;
      badge: string;
      href: string;
    }
  | {
      id: string;
      kind: 'afford';
      mutatesMoney: false;
      title: string;
      subtitle: string;
      badge: string;
      priceCents: number | null;
    }
  | {
      id: string;
      kind: 'action';
      mutatesMoney: false;
      title: string;
      subtitle: string;
      badge: string;
      action: 'balance_check' | 'add_modal' | 'toggle_blur' | 'toggle_theme';
    };

export interface CommandBarResult {
  items: CommandItem[];
  /** Index of default highlighted item. Never points to a money-changing action when input is ambiguous. */
  defaultSelectedIndex: number;
}

const NAV_ITEMS: ReadonlyArray<{ href: string; label: string; keywords: string[] }> = [
  { href: '/', label: 'Home', keywords: ['home', 'overview', 'safe', 'dashboard'] },
  { href: '/money', label: 'Money', keywords: ['money', 'transactions', 'ledger', 'entries'] },
  { href: '/subs', label: 'Subs & bills', keywords: ['subs', 'subscriptions', 'bills', 'recurring', 'payday'] },
  { href: '/calendar', label: 'Bill calendar', keywords: ['calendar', 'schedule', 'due'] },
  { href: '/goals', label: 'Goals', keywords: ['goals', 'savings', 'envelopes'] },
  { href: '/stats', label: 'Stats', keywords: ['stats', 'charts', 'spending', 'where'] },
  { href: '/what-if', label: 'What if', keywords: ['what if', 'simulate', 'afford', 'plan'] },
  { href: '/trash', label: 'Trash', keywords: ['trash', 'deleted', 'restore'] },
  { href: '/settings', label: 'Settings', keywords: ['settings', 'accounts', 'categories', 'backup', 'theme'] }
];

export function buildCommandSuggestions(input: {
  rawQuery: string;
  today: string;
  currencyCode: string;
  locale: string;
  blurAmounts: boolean;
  defaultAccount: CommandAccount | null;
  categories: readonly CommandCategory[];
  autoCategoryId: string | null;
  unpaidBills: readonly CommandUnpaidBill[];
  favorites: readonly CommandFavorite[];
}): CommandBarResult {
  const q = input.rawQuery.trim();
  const qLower = q.toLowerCase();
  const fmtMoney = (cents: number) =>
    input.blurAmounts
      ? '••••'
      : formatCents(cents, { currencyCode: input.currencyCode, locale: input.locale });
  const todayLabel = formatShortDate(input.today, input.locale);

  const items: CommandItem[] = [];
  let unambiguousMoneyIndex: number | null = null;

  // 1. Explicit quick-entry add (requires BOTH amount and description -> unambiguous!)
  // Skip if the user explicitly typed "afford ..." / "can i afford ..."
  const explicitAfford = /^(?:can\s+i\s+)?afford(?:\s+(.*))?$/i.exec(q);
  const parsed = parseQuickEntry(q);
  if (
    !explicitAfford &&
    parsed.amountCents !== null &&
    parsed.amountCents > 0 &&
    parsed.description.trim().length > 0 &&
    input.defaultAccount
  ) {
    const txType: 'expense' | 'income' = parsed.inferredType ?? 'expense';
    const eligibleCats = input.categories.filter((c) => c.kind === txType);
    const chosenCat =
      (input.autoCategoryId ? eligibleCats.find((c) => c.id === input.autoCategoryId) : null) ??
      eligibleCats[0] ??
      null;
    const catName = chosenCat?.name ?? 'Uncategorized';
    const desc = parsed.description.trim();

    items.push({
      id: `add:${txType}:${parsed.amountCents}:${desc}`,
      kind: 'add_tx',
      mutatesMoney: true,
      title: `Add ${fmtMoney(parsed.amountCents)} ${desc}`,
      subtitle: `${catName} · ${input.defaultAccount.name} · ${todayLabel}`,
      badge: 'Enter',
      payload: {
        type: txType,
        amountCents: parsed.amountCents,
        description: desc,
        categoryId: chosenCat?.id ?? null,
        categoryName: chosenCat?.name ?? null,
        accountId: input.defaultAccount.id,
        accountName: input.defaultAccount.name,
        date: input.today
      }
    });
    unambiguousMoneyIndex = 0;
  }

  // 2. Explicit "pay <name>" intent OR unpaid bills matching query
  const explicitPay = /^pay(?:\s+(.*))?$/i.exec(q);
  const paySearch = explicitPay ? (explicitPay[1] ?? '').trim().toLowerCase() : qLower;
  const matchingBills = input.unpaidBills.filter((b) => {
    if (!q) return true;
    if (explicitPay) {
      return !paySearch || b.ruleName.toLowerCase().includes(paySearch);
    }
    return b.ruleName.toLowerCase().includes(qLower);
  });

  const billItems: CommandItem[] = matchingBills.slice(0, 4).map((b) => {
    const dueLabel = formatShortDate(b.effectiveDueDate, input.locale);
    const catPart = b.categoryName ? `${b.categoryName} · ` : '';
    return {
      id: `pay:${b.ruleId}:${b.originalDueDate}`,
      kind: 'pay_bill',
      mutatesMoney: true,
      title: `Pay ${b.ruleName}, ${fmtMoney(b.amountCents)}`,
      subtitle: `${catPart}${b.accountName} · ${b.isOverdue ? 'Overdue' : 'Due'} ${dueLabel}`,
      badge: b.isOverdue ? `Overdue ${dueLabel}` : `Due ${dueLabel}`,
      payload: {
        ruleId: b.ruleId,
        ruleName: b.ruleName,
        amountCents: b.amountCents,
        originalDueDate: b.originalDueDate,
        effectiveDueDate: b.effectiveDueDate,
        accountName: b.accountName
      }
    };
  });

  // If user explicitly typed "pay <specific bill>" with exactly 1 matching bill, preselect it!
  if (explicitPay && paySearch.length > 0 && billItems.length === 1 && unambiguousMoneyIndex === null) {
    unambiguousMoneyIndex = items.length;
  }
  items.push(...billItems);

  // 3. Matching favorites (never auto-preselected on ambiguous plain text; user arrows down or clicks)
  const matchingFavs = input.favorites
    .filter((f) => (!q ? true : f.name.toLowerCase().includes(qLower)))
    .slice(0, 3);
  for (const fav of matchingFavs) {
    const catPart = fav.categoryName ? `${fav.categoryName} · ` : '';
    items.push({
      id: `fav:${fav.id}`,
      kind: 'run_favorite',
      mutatesMoney: true,
      title: `${fav.name}, ${fmtMoney(fav.amountCents)}`,
      subtitle: `${catPart}${fav.accountName} · ${todayLabel}`,
      badge: 'Favorite',
      payload: fav
    });
  }

  // 4. Safe non-money actions (Can I afford it?, Balance check, Search, Navigation, Toggles)
  const safeItems: CommandItem[] = [];

  // Affordability check: explicit ("can i afford 300", "afford 45") OR alongside any quick-entry amount ("12 lunch")
  if (explicitAfford) {
    const rest = (explicitAfford[1] ?? '').trim();
    const parsedAfford = rest ? parseQuickEntry(rest) : { amountCents: null };
    const priceCents =
      parsedAfford.amountCents && parsedAfford.amountCents > 0 ? parsedAfford.amountCents : null;
    safeItems.push({
      id: `afford:${priceCents ?? 'prompt'}`,
      kind: 'afford',
      mutatesMoney: false,
      title: priceCents ? `Can I afford ${fmtMoney(priceCents)}?` : 'Can I afford it?',
      subtitle: 'Check against Safe to spend and forecast before payday',
      badge: 'Check',
      priceCents
    });
  } else if (parsed.amountCents !== null && parsed.amountCents > 0 && parsed.inferredType !== 'income') {
    safeItems.push({
      id: `afford:${parsed.amountCents}`,
      kind: 'afford',
      mutatesMoney: false,
      title: `Can I afford ${fmtMoney(parsed.amountCents)}?`,
      subtitle: 'Check without changing any data',
      badge: 'Check',
      priceCents: parsed.amountCents
    });
  } else if (!q) {
    safeItems.push({
      id: 'afford:prompt',
      kind: 'afford',
      mutatesMoney: false,
      title: 'Can I afford it?',
      subtitle: 'Quick Yes / Tight / Not yet check before payday',
      badge: 'Check',
      priceCents: null
    });
  }

  if (q && !explicitPay && !explicitAfford) {
    const searchTerm = parsed.description.trim() || q;
    safeItems.push({
      id: `search:${searchTerm}`,
      kind: 'search',
      mutatesMoney: false,
      title: `Search "${searchTerm}"`,
      subtitle: 'Filter entries in Money',
      badge: 'Money',
      query: searchTerm
    });
  }

  const actionMatches = [
    {
      id: 'act:balance-check',
      title: 'Balance check',
      subtitle: 'Compare Peel against your bank balance',
      badge: 'Action',
      action: 'balance_check' as const,
      keywords: ['balance', 'check', 'reconcile', 'bank', 'adjust', 'adjustment']
    },
    {
      id: 'act:add-modal',
      title: 'Open Add expense',
      subtitle: 'Full entry form with transfers and repeats',
      badge: 'Action',
      action: 'add_modal' as const,
      keywords: ['add', 'new', 'expense', 'income', 'transfer']
    },
    {
      id: 'act:toggle-blur',
      title: input.blurAmounts ? 'Show amounts' : 'Blur amounts',
      subtitle: 'Toggle privacy blur across all screens',
      badge: 'Privacy',
      action: 'toggle_blur' as const,
      keywords: ['blur', 'hide', 'privacy', 'mask', 'show']
    },
    {
      id: 'act:toggle-theme',
      title: 'Switch dark / light theme',
      subtitle: 'Toggle appearance immediately',
      badge: 'Theme',
      action: 'toggle_theme' as const,
      keywords: ['theme', 'dark', 'light', 'mode']
    }
  ];

  for (const a of actionMatches) {
    if (!q || a.title.toLowerCase().includes(qLower) || a.keywords.some((k) => k.includes(qLower))) {
      safeItems.push({
        id: a.id,
        kind: 'action',
        mutatesMoney: false,
        title: a.title,
        subtitle: a.subtitle,
        badge: a.badge,
        action: a.action
      });
    }
  }

  for (const nav of NAV_ITEMS) {
    if (
      !q ||
      nav.label.toLowerCase().includes(qLower) ||
      nav.keywords.some((k) => k.includes(qLower))
    ) {
      safeItems.push({
        id: `nav:${nav.href}`,
        kind: 'navigate',
        mutatesMoney: false,
        title: `Go to ${nav.label}`,
        subtitle: nav.href,
        badge: 'Page',
        href: nav.href
      });
    }
  }

  // Settings deep-link search from Ctrl+K
  if (q.length >= 2) {
    for (const s of searchSettings(q).slice(0, 4)) {
      safeItems.push({
        id: `setting:${s.id}`,
        kind: 'navigate',
        mutatesMoney: false,
        title: s.label,
        subtitle: `Settings · ${s.sectionLabel}`,
        badge: 'Setting',
        href: s.href
      });
    }
  }

  // Order cleanly:
  // - If unambiguous money action (e.g. "12 lunch" or "pay gym"), put it first and preselect it.
  // - Otherwise (empty or ambiguous text like "gym", "coffee", "pay"), put safe non-mutating
  //   actions first (or preselect the first safe item) so Enter NEVER accidentally mutates money!
  let ordered: CommandItem[];
  let defaultSelectedIndex: number;

  if (unambiguousMoneyIndex !== null) {
    ordered = [...items, ...safeItems];
    defaultSelectedIndex = unambiguousMoneyIndex;
  } else {
    ordered = [...safeItems.slice(0, 4), ...items, ...safeItems.slice(4)];
    const firstSafeIdx = ordered.findIndex((it) => !it.mutatesMoney);
    defaultSelectedIndex = firstSafeIdx >= 0 ? firstSafeIdx : -1;
  }

  return {
    items: ordered.slice(0, 10),
    defaultSelectedIndex:
      defaultSelectedIndex >= 0 && defaultSelectedIndex < Math.min(ordered.length, 10)
        ? defaultSelectedIndex
        : -1
  };
}
