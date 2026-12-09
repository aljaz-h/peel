<script lang="ts">
  import { Select } from 'bits-ui';
  import CaretDown from 'phosphor-svelte/lib/CaretDown';
  import Check from 'phosphor-svelte/lib/Check';

  export interface SelectOption {
    value: string;
    label: string;
    disabled?: boolean;
  }

  interface Props {
    id: string;
    name?: string;
    label: string;
    options: readonly SelectOption[];
    value?: string;
    placeholder?: string;
    disabled?: boolean;
    onchange?: (value: string) => void;
  }

  let {
    id,
    name,
    label,
    options,
    value = $bindable(''),
    placeholder = 'Select an option',
    disabled = false,
    onchange
  }: Props = $props();

  const selectedLabel = $derived(
    options.find((opt) => opt.value === value)?.label ?? placeholder
  );
</script>

<div class="select-field">
  <label for={id} class="select-field__label">{label}</label>

  {#if name}
    <input type="hidden" {name} {value} />
  {/if}

  <Select.Root
    type="single"
    bind:value
    {disabled}
    onValueChange={(next) => {
      if (onchange) onchange(next);
    }}
  >
    <Select.Trigger {id} class="peel-select-trigger" aria-label={label}>
      <span class="peel-select-trigger__text">{selectedLabel}</span>
      <CaretDown size={18} weight="bold" aria-hidden="true" />
    </Select.Trigger>

    <Select.Portal>
      <Select.Content class="peel-select-content" sideOffset={6} align="start">
        <Select.Viewport class="peel-select-viewport">
          {#each options as option (option.value)}
            <Select.Item
              value={option.value}
              label={option.label}
              disabled={option.disabled}
              class="peel-select-item"
            >
              {#snippet children({ selected })}
                <span>{option.label}</span>
                {#if selected}
                  <Check size={16} weight="bold" aria-hidden="true" />
                {/if}
              {/snippet}
            </Select.Item>
          {/each}
        </Select.Viewport>
      </Select.Content>
    </Select.Portal>
  </Select.Root>
</div>

<style>
  .select-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }

  .select-field__label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  :global(.peel-select-trigger) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
    font-size: max(1rem, 1em);
    text-align: start;
    cursor: pointer;
    transition: border-color var(--dur-fast) var(--ease-out);
  }

  :global(.peel-select-trigger:hover:not(:disabled)) {
    border-color: var(--border-strong);
  }

  :global(.peel-select-trigger:disabled) {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .peel-select-trigger__text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @keyframes peel-select-in {
    from {
      opacity: 0;
      transform: translateY(-4px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  :global(.peel-select-content) {
    z-index: 150;
    min-width: var(--bits-select-anchor-width);
    max-height: 300px;
    overflow-y: auto;
    padding: 6px;
    border-radius: var(--radius-menu);
    border: 1.5px solid var(--border);
    background-color: var(--card);
    color: var(--text);
    transform-origin: top center;
    animation: peel-select-in var(--dur-fast) var(--ease-out) both;
  }

  :global(.peel-select-viewport) {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  :global(.peel-select-item) {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 44px;
    padding: 0 14px;
    border-radius: 12px;
    font-size: 0.9375rem;
    font-weight: 500;
    cursor: pointer;
    outline: none;
    user-select: none;
  }

  :global(.peel-select-item[data-highlighted]) {
    background-color: var(--raised);
  }

  :global(.peel-select-item[data-selected]) {
    background-color: var(--lime);
    color: var(--ink);
    font-weight: 600;
  }

  :global(.peel-select-item[data-disabled]) {
    opacity: 0.4;
    cursor: not-allowed;
  }
</style>
