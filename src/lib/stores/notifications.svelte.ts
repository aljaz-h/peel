export interface InboxItem {
  id: string;
  eventType: string;
  title: string;
  body: string;
  url: string;
  readAt: number | null;
  createdAt: number;
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export function syncAppBadge(count: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as BadgeNavigator;
  if (count > 0) {
    if (typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(count).catch(() => {});
    }
  } else {
    if (typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {});
    } else if (typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(0).catch(() => {});
    }
  }
}

class NotificationsStore {
  open = $state(false);
  unreadCount = $state(0);
  items = $state<InboxItem[]>([]);
  loading = $state(false);
  loadedOnce = $state(false);
  error = $state<string | null>(null);

  hydrateCount(count: number): void {
    const safe = Math.max(0, Math.floor(count));
    this.unreadCount = safe;
    syncAppBadge(safe);
  }

  clearOnLogout(): void {
    this.open = false;
    this.unreadCount = 0;
    this.items = [];
    this.loadedOnce = false;
    this.error = null;
    syncAppBadge(0);
  }

  openDrawer(): void {
    this.open = true;
    void this.refresh();
  }

  closeDrawer(): void {
    this.open = false;
  }

  toggleDrawer(): void {
    if (this.open) {
      this.closeDrawer();
    } else {
      this.openDrawer();
    }
  }

  async refresh(): Promise<void> {
    this.loading = true;
    this.error = null;
    try {
      const res = await fetch('/api/notifications');
      if (!res.ok) {
        this.error = 'Could not load notifications.';
        return;
      }
      const data = (await res.json()) as {
        unreadCount?: number;
        inbox?: InboxItem[];
      };
      if (Array.isArray(data.inbox)) {
        this.items = data.inbox;
      }
      if (typeof data.unreadCount === 'number') {
        this.hydrateCount(data.unreadCount);
      }
      this.loadedOnce = true;
    } catch {
      this.error = 'Could not load notifications right now.';
    } finally {
      this.loading = false;
    }
  }

  async markRead(id?: string): Promise<boolean> {
    try {
      const res = await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(id ? { action: 'mark_read', id } : { action: 'mark_read' })
      });
      if (!res.ok) return false;
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        unreadCount?: number;
      } | null;

      const now = Date.now();
      if (id) {
        this.items = this.items.map((item) =>
          item.id === id && item.readAt === null ? { ...item, readAt: now } : item
        );
      } else {
        this.items = this.items.map((item) =>
          item.readAt === null ? { ...item, readAt: now } : item
        );
      }

      if (typeof body?.unreadCount === 'number') {
        this.hydrateCount(body.unreadCount);
      } else {
        const remaining = this.items.filter((i) => i.readAt === null).length;
        this.hydrateCount(remaining);
      }
      return true;
    } catch {
      return false;
    }
  }
}

export const notificationsStore = new NotificationsStore();
