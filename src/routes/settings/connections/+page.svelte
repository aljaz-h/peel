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
  <title>Connections · Settings | {APP_NAME}</title>
</svelte:head>

<ConnectionsSettingsCard
  mode="connections"
  secretsKeyConfigured={data.autoBackup.secretsKeyConfigured}
  inbox={data.connections.inbox}
  unreadCount={data.connections.unreadCount}
  matrix={data.connections.matrix}
  deliveries={data.connections.deliveries}
  pushDevices={data.connections.pushDevices}
  webhooks={data.connections.webhooks}
  tokens={data.connections.tokens}
  mcpLog={data.connections.mcpLog}
  settings={data.connections.settings}
/>
