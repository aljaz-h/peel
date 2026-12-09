<script lang="ts">
  import { Button, Switch, showToast } from '#lib/components/ui';
  import { formatCents } from '#lib/domain/money';
  import type { MonthlyRecapData } from '#lib/server/queries/checkins';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface Props {
    recap: MonthlyRecapData;
    showNoSpendStreaks?: boolean;
  }

  let { recap, showNoSpendStreaks = false }: Props = $props();

  // Amounts hidden by default so the image is safe to share
  let hideAmounts = $state(true);

  const formattedTotalSpent = $derived(
    formatCents(recap.totalSpentCents, {
      currencyCode: preferences.currencyCode,
      locale: preferences.locale
    })
  );

  function saveRecapImage() {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Background (Peel dark canvas + lime accent card, generated 100% locally on device)
    ctx.fillStyle = '#121316';
    ctx.fillRect(0, 0, 1080, 1080);

    // Lime rounded card
    const pad = 80;
    const w = 1080 - pad * 2;
    const h = 1080 - pad * 2;
    const r = 48;
    ctx.fillStyle = '#C9F560';
    ctx.beginPath();
    ctx.moveTo(pad + r, pad);
    ctx.arcTo(pad + w, pad, pad + w, pad + h, r);
    ctx.arcTo(pad + w, pad + h, pad, pad + h, r);
    ctx.arcTo(pad, pad + h, pad, pad, r);
    ctx.arcTo(pad, pad, pad + w, pad, r);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#121316';
    ctx.font = '700 40px system-ui, -apple-system, sans-serif';
    ctx.fillText(`PEEL · ${recap.monthLabel.toUpperCase()} RECAP`, pad + 64, pad + 110);

    if (showNoSpendStreaks) {
      ctx.font = '800 132px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${recap.noSpendDays}`, pad + 64, pad + 310);

      ctx.font = '700 48px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        recap.noSpendDays === 1 ? 'day without spending' : 'days without spending',
        pad + 64,
        pad + 380
      );

      ctx.font = '500 34px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = 'rgba(18, 19, 22, 0.78)';
      ctx.fillText(`out of ${recap.daysElapsed} days so far`, pad + 64, pad + 440);
    } else {
      ctx.fillStyle = 'rgba(18, 19, 22, 0.72)';
      ctx.font = '600 34px system-ui, -apple-system, sans-serif';
      ctx.fillText('Top category', pad + 64, pad + 240);

      ctx.fillStyle = '#121316';
      ctx.font = '800 84px system-ui, -apple-system, sans-serif';
      ctx.fillText(recap.topCategoryName ?? 'None yet', pad + 64, pad + 345);

      ctx.font = '500 34px system-ui, -apple-system, sans-serif';
      ctx.fillStyle = 'rgba(18, 19, 22, 0.78)';
      ctx.fillText(`${recap.daysElapsed} days tracked so far`, pad + 64, pad + 420);
    }

    // Divider
    ctx.fillStyle = 'rgba(18, 19, 22, 0.16)';
    ctx.fillRect(pad + 64, pad + 510, w - 128, 2);

    // Top category
    ctx.fillStyle = 'rgba(18, 19, 22, 0.72)';
    ctx.font = '600 30px system-ui, -apple-system, sans-serif';
    ctx.fillText('Top category', pad + 64, pad + 590);

    ctx.fillStyle = '#121316';
    ctx.font = '800 56px system-ui, -apple-system, sans-serif';
    ctx.fillText(recap.topCategoryName ?? 'None yet', pad + 64, pad + 660);

    if (!hideAmounts && !preferences.blurAmounts) {
      ctx.fillStyle = 'rgba(18, 19, 22, 0.72)';
      ctx.font = '600 30px system-ui, -apple-system, sans-serif';
      ctx.fillText('Total spent', pad + 64, pad + 760);

      ctx.fillStyle = '#121316';
      ctx.font = '800 52px system-ui, -apple-system, sans-serif';
      ctx.fillText(formattedTotalSpent, pad + 64, pad + 825);
    }

    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `peel-recap-${recap.yearMonth}.png`;
    link.click();
    showToast('Recap image saved');
  }
</script>

<section class="peel-card recap-card" aria-labelledby="recap-heading">
  <div class="recap-card__head">
    <h2 id="recap-heading">{recap.monthLabel} recap</h2>
    <Button type="button" variant="secondary" size="sm" onclick={saveRecapImage}>
      Save image
    </Button>
  </div>

  <div class="recap-preview">
    <p class="recap-preview__eyebrow">{recap.monthLabel} snapshot</p>
    {#if showNoSpendStreaks}
      <p class="recap-preview__big font-display">
        {recap.noSpendDays}
        <span>{recap.noSpendDays === 1 ? 'day' : 'days'} without spending</span>
      </p>
      <p class="recap-preview__meta">
        Top category: <strong>{recap.topCategoryName ?? 'None yet'}</strong>
        {#if !hideAmounts}
          · Total spent:
          <strong class="peel-amount" data-blur={preferences.blurAmounts}>
            {formattedTotalSpent}
          </strong>
        {/if}
      </p>
    {:else}
      <p class="recap-preview__big font-display">
        {recap.topCategoryName ?? 'No spending yet'}
        <span>top category</span>
      </p>
      <p class="recap-preview__meta">
        {recap.daysElapsed} {recap.daysElapsed === 1 ? 'day' : 'days'} tracked
        {#if !hideAmounts}
          · Total spent:
          <strong class="peel-amount" data-blur={preferences.blurAmounts}>
            {formattedTotalSpent}
          </strong>
        {/if}
      </p>
    {/if}
  </div>

  <div class="recap-card__foot">
    <Switch
      id="recap-hide-amounts"
      name="hideAmounts"
      label="Hide amounts"
      bind:checked={hideAmounts}
    />
    <span class="recap-card__note">Created on your device. Nothing leaves Peel.</span>
  </div>
</section>

<style>
  .recap-card {
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .recap-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .recap-card__head h2 {
    font-family: var(--font-display);
    font-size: 1.125rem;
    font-weight: 700;
  }

  .recap-preview {
    padding: 20px;
    border-radius: var(--radius-row);
    background-color: var(--lime);
    color: var(--ink);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .recap-preview__eyebrow {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    opacity: 0.75;
  }

  .recap-preview__big {
    font-size: 1.875rem;
    font-weight: 800;
    line-height: 1.15;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 8px;
  }

  .recap-preview__big span {
    font-size: 1rem;
    font-weight: 600;
  }

  .recap-preview__meta {
    font-size: 0.9375rem;
    opacity: 0.9;
  }

  .recap-card__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .recap-card__note {
    font-size: 0.8125rem;
    color: var(--muted);
  }
</style>
