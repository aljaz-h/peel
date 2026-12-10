<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import BellSlash from 'phosphor-svelte/lib/BellSlash';
  import Check from 'phosphor-svelte/lib/Check';
  import GearSix from 'phosphor-svelte/lib/GearSix';
  import { Button, Modal, showToast } from '#lib/components/ui';
  import { notificationsStore, type InboxItem } from '#lib/stores/notifications.svelte';
  import { preferences } from '#lib/stores/preferences.svelte';

  let markingAll = $state(false);

  function formatRelativeTime(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 7) return `${diffDay}d ago`;
    try {
      return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(
        new Date(ts)
      );
    } catch {
      return '';
    }
  }

  async function handleMarkAllRead() {
    if (markingAll) return;
    markingAll = true;
    try {
      const ok = await notificationsStore.markRead();
      if (ok) {
        await invalidateAll();
        showToast('All notifications marked read');
      }
    } finally {
      markingAll = false;
    }
  }

  async function handleOpenItem(item: InboxItem) {
    if (item.readAt === null) {
      await notificationsStore.markRead(item.id);
      void invalidateAll();
    }
    notificationsStore.closeDrawer();
    const target = item.url && item.url.startsWith('/') ? item.url : '/';
    await goto(target);
  }
</script>

<Modal
  open={notificationsStore.open}
  onOpenChange={(open) => {
    if (!open) notificationsStore.closeDrawer();
  }}
  title="Notifications"
  description={notificationsStore.unreadCount > 0
    ? `${notificationsStore.unreadCount} unread`
    : 'All caught up'}
  variant="sheet"
  maxWidth="480px"
>
  <div class="notif-drawer">
    {#if notificationsStore.unreadCount > 0}
      <div class="notif-drawer__bar">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={markingAll}
          onclick={() => void handleMarkAllRead()}
        >
          <Check size={15} weight="bold" aria-hidden="true" />
          <span>{markingAll ? 'Clearing...' : 'Mark all read'}</span>
        </Button>
      </div>
    {/if}

    {#if notificationsStore.error}
      <p class="notif-drawer__status" role="alert">{notificationsStore.error}</p>
    {:else if notificationsStore.loading && !notificationsStore.loadedOnce}
      <p class="notif-drawer__status">Loading notifications...</p>
    {:else if notificationsStore.items.length === 0}
      <div class="notif-empty">
        <BellSlash size={28} weight="bold" aria-hidden="true" />
        <p class="notif-empty__title">All quiet</p>
        <p class="notif-empty__sub">No notifications yet.</p>
      </div>
    {:else}
      <ul class="notif-list" aria-label="Notification inbox">
        {#each notificationsStore.items as item (item.id)}
          <li>
            <button
              type="button"
              class="notif-row"
              class:notif-row--unread={item.readAt === null}
              onclick={() => void handleOpenItem(item)}
            >
              <span class="notif-row__dot" aria-hidden="true"></span>
              <span class="notif-row__content">
                <span class="notif-row__head">
                  <strong class="notif-row__title">{item.title}</strong>
                  <span class="notif-row__time">{formatRelativeTime(item.createdAt)}</span>
                </span>
                {#if item.body}
                  <span class="notif-row__body" class:amount-blur={preferences.blurAmounts}>
                    {item.body}
                  </span>
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="notif-drawer__footer">
      <a
        href="/settings/notifications"
        class="notif-settings-link"
        onclick={() => notificationsStore.closeDrawer()}
      >
        <GearSix size={18} weight="bold" aria-hidden="true" />
        <span>Notification settings</span>
      </a>
    </div>
  </div>
</Modal>

<style>
  .notif-drawer {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .notif-drawer__bar {
    display: flex;
    justify-content: flex-end;
  }

  .notif-drawer__status {
    margin: 12px 0;
    color: var(--muted);
    font-size: 0.9375rem;
    text-align: center;
  }

  .notif-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 28px 16px;
    color: var(--muted);
    text-align: center;
  }

  .notif-empty__title {
    margin: 4px 0 0;
    color: var(--text);
    font-size: 1rem;
    font-weight: 600;
  }

  .notif-empty__sub {
    margin: 0;
    font-size: 0.875rem;
  }

  .notif-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 55dvh;
    overflow-y: auto;
  }

  .notif-row {
    width: 100%;
    min-height: 56px;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 16px;
    border: 1px solid var(--border-subtle);
    background-color: var(--raised);
    color: var(--text);
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }

  .notif-row--unread {
    border-color: var(--lime);
  }

  @media (hover: hover) {
    .notif-row:hover {
      background-color: var(--card);
    }
  }

  .notif-row__dot {
    flex: 0 0 8px;
    width: 8px;
    height: 8px;
    margin-top: 6px;
    border-radius: 999px;
    background-color: transparent;
  }

  .notif-row--unread .notif-row__dot {
    background-color: var(--coral);
  }

  :global(:root[data-theme='mono']) .notif-row--unread .notif-row__dot {
    background-color: var(--text);
  }

  .notif-row__content {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .notif-row__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }

  .notif-row__title {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .notif-row__time {
    flex: 0 0 auto;
    font-size: 0.75rem;
    color: var(--muted);
    white-space: nowrap;
  }

  .notif-row__body {
    font-size: 0.875rem;
    color: var(--muted);
    line-height: 1.35;
    word-break: break-word;
  }

  .notif-drawer__footer {
    padding-top: 8px;
    border-top: 1px solid var(--border-subtle);
  }

  .notif-settings-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: var(--tap-min);
    padding: 0 4px;
    color: var(--muted);
    font-size: 0.9375rem;
    font-weight: 500;
    text-decoration: none;
  }

  @media (hover: hover) {
    .notif-settings-link:hover {
      color: var(--text);
    }
  }
</style>
