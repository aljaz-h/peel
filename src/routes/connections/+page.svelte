<script lang="ts">
  import { APP_NAME } from '#lib/config';
  import ConnectionsSettingsCard from '#lib/components/features/ConnectionsSettingsCard.svelte';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();
</script>

<svelte:head>
  <title>Connections | {APP_NAME}</title>
</svelte:head>

<div class="connections-page">
  <div class="page-head">
    <h1>Connections</h1>
    <a href="/settings" class="back-link">Back to Settings</a>
  </div>

  <ConnectionsSettingsCard
    secretsKeyConfigured={data.secretsKeyConfigured}
    inbox={data.inbox}
    unreadCount={data.unreadCount}
    matrix={data.matrix}
    deliveries={data.deliveries}
    pushDevices={data.pushDevices}
    webhooks={data.webhooks}
    tokens={data.tokens}
    mcpLog={data.mcpLog}
    settings={data.settings}
  />
</div>

<style>
  .connections-page {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .back-link {
    font-size: 0.875rem;
    color: var(--muted);
    text-decoration: underline;
  }
</style>
