<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { APP_NAME } from '#lib/config';
  import { Switch, showUndoToast } from '#lib/components/ui';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let weeklyCheckinEnabled = $derived(data.extras.weeklyCheckinEnabled);
  let showNoSpendStreaks = $derived(data.extras.showNoSpendStreaks);
  let saving = $state(false);

  async function saveExtrasToggle(
    patch: { weeklyCheckinEnabled?: boolean; showNoSpendStreaks?: boolean },
    undoPatch: { weeklyCheckinEnabled?: boolean; showNoSpendStreaks?: boolean },
    message: string
  ) {
    saving = true;
    try {
      const res = await fetch('/api/check-in', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'settings', ...patch })
      });
      if (res.ok) {
        await invalidateAll();
        showUndoToast(message, async () => {
          await fetch('/api/check-in', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: 'settings', ...undoPatch })
          });
          await invalidateAll();
        });
      }
    } finally {
      saving = false;
    }
  }
</script>

<svelte:head>
  <title>Extras · Settings | {APP_NAME}</title>
</svelte:head>

<section class="peel-card sec-card" aria-labelledby="extras-heading">
  <div class="sec-head">
    <h2 id="extras-heading">Extras</h2>
    <p class="sec-sub">Optional check-ins and streaks. All start off so Home stays calm.</p>
  </div>

  <div class="sec-toggles">
    <div data-setting-id="weekly-checkin">
      <Switch
        id="settings-weekly-checkin"
        label="Weekly check-in"
        description="Shows a skippable 3-step review once a week (unpaid bills, balances, week ahead)."
        checked={weeklyCheckinEnabled}
        disabled={saving}
        onchange={(v) =>
          void saveExtrasToggle(
            { weeklyCheckinEnabled: v },
            { weeklyCheckinEnabled: !v },
            v ? 'Weekly check-in turned on' : 'Weekly check-in turned off'
          )}
      />
    </div>

    <div data-setting-id="no-spend-streaks">
      <Switch
        id="settings-nospend-streaks"
        label="Show no-spend streaks"
        description="Track quiet no-spend days in Stats. Bills and transfers never break a streak."
        checked={showNoSpendStreaks}
        disabled={saving}
        onchange={(v) =>
          void saveExtrasToggle(
            { showNoSpendStreaks: v },
            { showNoSpendStreaks: !v },
            v ? 'No-spend streaks turned on' : 'No-spend streaks turned off'
          )}
      />
    </div>
  </div>
</section>

<style>
  .sec-card {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .sec-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sec-sub {
    font-size: 0.875rem;
    color: var(--muted);
  }

  .sec-toggles {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
