<script lang="ts">
  import Check from 'phosphor-svelte/lib/Check';
  import {
    ACCENT_COLORS,
    ACCENT_PALETTE,
    type AccentColor,
    type LayoutWidth,
    type ThemeMode,
    type ThemePreset
  } from '#lib/domain/appearance';
  import { SegmentedControl, Switch, showToast } from '#lib/components/ui';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    theme: ThemeMode;
    themePreset: ThemePreset;
    accentColor: AccentColor;
    layoutWidth: LayoutWidth;
  }

  let {
    theme = $bindable<ThemeMode>('dark'),
    themePreset = $bindable<ThemePreset>('peel'),
    accentColor = $bindable<AccentColor>('lime'),
    layoutWidth = $bindable<LayoutWidth>('narrow')
  }: Props = $props();

  const presetCards: Array<{
    id: ThemePreset;
    name: string;
    note: string;
    bg: string;
    card: string;
    border: string;
    accent: string;
    text: string;
  }> = [
    {
      id: 'peel',
      name: 'Peel',
      note: 'Dark & light',
      bg: '#0f100e',
      card: '#1a1c18',
      border: 'rgba(244,246,239,0.14)',
      accent: '#bef25a',
      text: '#f4f6ef'
    },
    {
      id: 'mono',
      name: 'Mono',
      note: 'Black & white',
      bg: '#000000',
      card: '#141414',
      border: 'rgba(255,255,255,0.28)',
      accent: '#ffffff',
      text: '#ffffff'
    },
    {
      id: 'amoled',
      name: 'AMOLED',
      note: 'True black, dark only',
      bg: '#000000',
      card: '#0a0a0a',
      border: 'rgba(244,246,239,0.22)',
      accent: '#bef25a',
      text: '#f4f6ef'
    }
  ];

  const modeOptions = [
    { value: 'dark' as const, label: 'Dark' },
    { value: 'light' as const, label: 'Light' },
    { value: 'system' as const, label: 'System' }
  ];

  const widthOptions = [
    { value: 'narrow' as const, label: 'Narrow' },
    { value: 'comfortable' as const, label: 'Comfortable' },
    { value: 'wide' as const, label: 'Wide' },
    { value: 'full' as const, label: 'Full' }
  ];

  const hasDeviceOverride = $derived(preferences.deviceWidthOverride !== null);

  function selectPreset(next: ThemePreset) {
    themePreset = next;
    void preferences.setThemePreset(next, true);
  }

  function selectAccent(next: AccentColor) {
    accentColor = next;
    void preferences.setAccentColor(next, true);
  }

  function selectWidth(next: LayoutWidth) {
    if (hasDeviceOverride) {
      preferences.setDeviceWidthOverride(next);
      showToast(`Width set to ${next} on this device`);
    } else {
      layoutWidth = next;
      void preferences.setLayoutWidth(next, true);
    }
  }

  function toggleDeviceOverride(enabled: boolean) {
    if (enabled) {
      preferences.setDeviceWidthOverride(layoutWidth);
    } else {
      preferences.setDeviceWidthOverride(null);
      preferences.applyAppearanceToDocument(false);
    }
  }
</script>

<input type="hidden" name="themePreset" value={themePreset} />
<input type="hidden" name="accentColor" value={accentColor} />
<input type="hidden" name="layoutWidth" value={layoutWidth} />

<div class="appearance-block">
  <div class="control-block">
    <span class="control-label">Theme</span>
    <div class="preset-grid" role="radiogroup" aria-label="Theme preset">
      {#each presetCards as card (card.id)}
        {@const active = themePreset === card.id}
        {@const previewAccent =
          card.id === 'mono'
            ? card.accent
            : ACCENT_PALETTE[accentColor]?.hex ?? card.accent}
        <button
          type="button"
          role="radio"
          aria-checked={active}
          class="preset-card"
          class:preset-card--active={active}
          onclick={() => selectPreset(card.id)}
        >
          <span
            class="preset-preview"
            style:background-color={card.bg}
            style:border-color={card.border}
            aria-hidden="true"
          >
            <span
              class="preset-preview__card"
              style:background-color={card.card}
              style:border-color={card.border}
            >
              <span class="preset-preview__pill" style:background-color={previewAccent}></span>
              <span class="preset-preview__line" style:background-color={card.text}></span>
              <span class="preset-preview__line preset-preview__line--short" style:background-color={card.text}></span>
            </span>
          </span>
          <span class="preset-meta">
            <span class="preset-name">
              {card.name}
              {#if active}
                <Check size={14} weight="bold" aria-hidden="true" />
              {/if}
            </span>
            <span class="preset-note">{card.note}</span>
          </span>
        </button>
      {/each}
    </div>
  </div>

  {#if themePreset !== 'amoled'}
    <div class="control-block">
      <span class="control-label">Mode</span>
      <SegmentedControl
        name="theme"
        ariaLabel="Color mode"
        options={modeOptions}
        bind:value={theme}
        onchange={(next) => void preferences.setTheme(next, true)}
      />
    </div>
  {:else}
    <input type="hidden" name="theme" value={theme} />
    <p class="appearance-hint">AMOLED is dark only to keep true #000 backgrounds.</p>
  {/if}

  {#if themePreset !== 'mono'}
    <div class="control-block">
      <span class="control-label">Accent colour</span>
      <div class="accent-row" role="radiogroup" aria-label="Accent colour">
        {#each ACCENT_COLORS as id (id)}
          {@const def = ACCENT_PALETTE[id]}
          {@const active = accentColor === id}
          <button
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={def.label}
            title={def.label}
            class="accent-swatch"
            class:accent-swatch--active={active}
            style:background-color={def.hex}
            style:color={def.darkTextHex}
            onclick={() => selectAccent(id)}
          >
            {#if active}
              <Check size={16} weight="bold" aria-hidden="true" />
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {:else}
    <p class="appearance-hint">Accent colour is skipped in Mono (pure black, white, and greys).</p>
  {/if}

  <div class="control-block desktop-only-width">
    <span class="control-label">Layout width (desktop)</span>
    <SegmentedControl
      ariaLabel="Layout width"
      options={widthOptions}
      value={hasDeviceOverride ? (preferences.deviceWidthOverride ?? layoutWidth) : layoutWidth}
      onchange={(next) => selectWidth(next)}
    />
    <Switch
      id="settings-device-width"
      label="Use separate width on this device"
      description="Override your account width locally in this browser only."
      checked={hasDeviceOverride}
      onchange={toggleDeviceOverride}
    />
  </div>
</div>

<style>
  .appearance-block {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .control-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .control-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .appearance-hint {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .preset-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .preset-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: var(--radius-row);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
    text-align: start;
    cursor: pointer;
    transition:
      border-color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }

  .preset-card:hover {
    border-color: var(--border-strong);
  }

  .preset-card:active {
    transform: scale(0.98);
  }

  .preset-card--active {
    border-color: var(--lime);
    box-shadow: inset 0 0 0 1px var(--lime);
  }

  .preset-preview {
    display: flex;
    padding: 8px;
    border-radius: 10px;
    border: 1px solid transparent;
  }

  .preset-preview__card {
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 100%;
    padding: 8px;
    border-radius: 8px;
    border: 1px solid transparent;
  }

  .preset-preview__pill {
    width: 44%;
    height: 8px;
    border-radius: 999px;
  }

  .preset-preview__line {
    width: 82%;
    height: 4px;
    border-radius: 999px;
    opacity: 0.72;
  }

  .preset-preview__line--short {
    width: 54%;
    opacity: 0.4;
  }

  .preset-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .preset-name {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.9375rem;
    font-weight: 600;
  }

  .preset-note {
    font-size: 0.75rem;
    color: var(--muted);
  }

  .accent-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .accent-swatch {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius-pill);
    border: 2px solid transparent;
    cursor: pointer;
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .accent-swatch:active {
    transform: scale(0.92);
  }

  .accent-swatch--active {
    border-color: var(--text);
  }

  @media (max-width: 600px) {
    .preset-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 960px) {
    .desktop-only-width {
      display: none;
    }
  }
</style>
