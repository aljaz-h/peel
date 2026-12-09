<script lang="ts">
  import Plus from 'phosphor-svelte/lib/Plus';
  import Scales from 'phosphor-svelte/lib/Scales';
  import { Button } from '#lib/components/ui';
  import { affordabilityModal } from '#lib/stores/affordability.svelte';
  import { balanceCheckModal } from '#lib/stores/balance-check.svelte';
  import { quickAddModal } from '#lib/stores/quick-add.svelte';
</script>

<section class="peel-card widget-card" aria-labelledby="widget-quickadd-heading">
  <h2 id="widget-quickadd-heading">Quick actions</h2>
  <div class="qa-grid">
    <Button variant="primary" size="sm" onclick={() => quickAddModal.openPrefilled({ type: 'expense' })}>
      <Plus size={16} weight="bold" aria-hidden="true" />
      <span>Expense</span>
    </Button>
    <Button variant="secondary" size="sm" onclick={() => quickAddModal.openPrefilled({ type: 'income' })}>
      <Plus size={16} weight="bold" aria-hidden="true" />
      <span>Income</span>
    </Button>
    <Button variant="outline" size="sm" onclick={() => affordabilityModal.openModal()}>
      Can I afford?
    </Button>
    <Button variant="outline" size="sm" onclick={() => balanceCheckModal.openModal()}>
      <Scales size={15} weight="bold" aria-hidden="true" />
      <span>Balance check</span>
    </Button>
  </div>
</section>

<style>
  .widget-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .qa-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
