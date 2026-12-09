<script lang="ts">
  import { APP_NAME } from '#lib/config';
  import AppearancePicker from '#lib/components/features/AppearancePicker.svelte';
  import { Switch, showToast, showUndoToast } from '#lib/components/ui';
  import type { AccentColor, LayoutWidth, ThemePreset } from '#lib/domain/appearance';
  import { preferences, type ThemeChoice } from '#lib/stores/preferences.svelte';

  let theme = $state<ThemeChoice>('dark');
  let themePreset = $state<ThemePreset>('peel');
  let accentColor = $state<AccentColor>('lime');
  let layoutWidth = $state<LayoutWidth>('narrow');

  $effect(() => {
    theme = preferences.theme;
    themePreset = preferences.themePreset;
    accentColor = preferences.accentColor;
    layoutWidth = preferences.layoutWidth;
  });

  async function toggleBlur(next: boolean) {
    const prev = preferences.blurAmounts;
    await preferences.setBlurAmounts(next, true);
    showUndoToast(next ? 'Amounts blurred by default' : 'Amounts visible by default', async () => {
      await preferences.setBlurAmounts(prev, true);
    });
  }

  function toggleMotion(next: boolean) {
    preferences.setReduceMotion(next);
    showToast(next ? 'Reduced motion enabled' : 'Animations enabled');
  }
</script>

<svelte:head>
  <title>Appearance · Settings | {APP_NAME}</title>
</svelte:head>

<section class="peel-card sec-card" aria-labelledby="appearance-heading">
  <div class="sec-head">
    <h2 id="appearance-heading">Appearance</h2>
    <p class="sec-sub">Changes apply immediately.</p>
  </div>

  <div data-setting-id="theme-preset">
    <AppearancePicker
      bind:theme
      bind:themePreset
      bind:accentColor
      bind:layoutWidth
    />
  </div>

  <div class="sec-divider"></div>

  <div class="sec-toggles">
    <div data-setting-id="blur-amounts">
      <Switch
        id="settings-blur"
        name="blurAmounts"
        label="Blur amounts by default"
        description="Hide monetary amounts across screens until toggled off."
        checked={preferences.blurAmounts}
        onchange={(v) => void toggleBlur(v)}
      />
    </div>

    <div data-setting-id="reduce-motion">
      <Switch
        id="settings-reduce-motion"
        label="Reduce motion"
        description="Turn off sliding indicators, page transitions, and movement animations on this device."
        checked={preferences.reduceMotion}
        onchange={toggleMotion}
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

  .sec-divider {
    height: 1px;
    background-color: var(--border-subtle);
  }

  .sec-toggles {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
</style>
