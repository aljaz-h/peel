<script lang="ts">
  import { Switch } from 'bits-ui';

  interface Props {
    id: string;
    name?: string;
    label: string;
    description?: string;
    checked?: boolean;
    disabled?: boolean;
    onchange?: (checked: boolean) => void;
  }

  let {
    id,
    name,
    label,
    description,
    checked = $bindable(false),
    disabled = false,
    onchange
  }: Props = $props();
</script>

<div class="switch-row">
  <div class="switch-row__text">
    <label for={id} class="switch-row__label">{label}</label>
    {#if description}
      <p class="switch-row__desc">{description}</p>
    {/if}
  </div>

  {#if name}
    <input type="hidden" {name} value={checked ? 'true' : 'false'} />
  {/if}

  <Switch.Root
    {id}
    bind:checked
    {disabled}
    class="peel-switch"
    onCheckedChange={(val) => {
      if (onchange) onchange(val);
    }}
  >
    <Switch.Thumb class="peel-switch__thumb" />
  </Switch.Root>
</div>

<style>
  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    min-height: var(--tap-min);
    width: 100%;
  }

  .switch-row__text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .switch-row__label {
    font-size: 0.9375rem;
    font-weight: 500;
    color: var(--text);
    cursor: pointer;
  }

  .switch-row__desc {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  :global(.peel-switch) {
    position: relative;
    flex-shrink: 0;
    width: 52px;
    height: 44px;
    padding: 7px 3px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }

  /* Visual 52x30 track centered inside the 52x44 touch target */
  :global(.peel-switch::before) {
    content: '';
    position: absolute;
    inset: 7px 0;
    border-radius: var(--radius-pill);
    background-color: var(--switch-off-bg);
    transition: background-color var(--dur-fast) var(--ease-out);
  }

  :global(.peel-switch[data-state='checked']::before) {
    background-color: var(--switch-on-bg);
  }

  :global(.peel-switch:disabled) {
    opacity: 0.45;
    cursor: not-allowed;
  }

  :global(.peel-switch__thumb) {
    position: relative;
    z-index: 1;
    display: block;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-pill);
    background-color: var(--switch-off-knob);
    transform: translateX(0);
    transition:
      transform var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }

  :global(.peel-switch[data-state='checked'] .peel-switch__thumb) {
    transform: translateX(22px);
    background-color: var(--switch-on-knob);
  }
</style>
