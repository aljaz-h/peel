<script lang="ts">
  import Eye from 'phosphor-svelte/lib/Eye';
  import EyeSlash from 'phosphor-svelte/lib/EyeSlash';
  import WarningCircle from 'phosphor-svelte/lib/WarningCircle';
  import type { FullAutoFill } from 'svelte/elements';

  interface Props {
    id: string;
    name: string;
    label: string;
    type?: 'text' | 'password' | 'search' | 'email' | 'date';
    value?: string;
    placeholder?: string;
    hint?: string;
    error?: string | null;
    required?: boolean;
    disabled?: boolean;
    minlength?: number;
    maxlength?: number;
    inputmode?: 'text' | 'decimal' | 'numeric' | 'search' | 'email';
    autocomplete?: FullAutoFill;
    autocorrect?: 'on' | 'off';
    autocapitalize?: 'none' | 'sentences' | 'words' | 'characters';
    spellcheck?: boolean;
    enterkeyhint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
    allowPasswordToggle?: boolean;
    oninput?: (event: Event & { currentTarget: HTMLInputElement }) => void;
  }

  let {
    id,
    name,
    label,
    type = 'text',
    value = $bindable(''),
    placeholder,
    hint,
    error = null,
    required = false,
    disabled = false,
    minlength,
    maxlength,
    inputmode,
    autocomplete,
    autocorrect,
    autocapitalize,
    spellcheck,
    enterkeyhint,
    allowPasswordToggle = type === 'password',
    oninput
  }: Props = $props();

  let showPassword = $state(false);

  const effectiveType = $derived(
    type === 'password' && allowPasswordToggle && showPassword ? 'text' : type
  );

  const hintId = $derived(hint ? `${id}-hint` : undefined);
  const errorId = $derived(error ? `${id}-error` : undefined);
  const describedBy = $derived([errorId, hintId].filter(Boolean).join(' ') || undefined);
</script>

<div class="field" class:field--error={Boolean(error)}>
  <label for={id} class="field__label">
    <span>{label}</span>
    {#if required}
      <span class="field__req" aria-hidden="true">*</span>
    {/if}
  </label>

  <div class="field__control">
    <input
      {id}
      {name}
      type={effectiveType}
      bind:value
      {placeholder}
      {required}
      {disabled}
      {minlength}
      {maxlength}
      {inputmode}
      {autocomplete}
      {autocorrect}
      {autocapitalize}
      {spellcheck}
      {enterkeyhint}
      aria-invalid={error ? 'true' : undefined}
      aria-describedby={describedBy}
      class="field__input"
      class:field__input--with-toggle={type === 'password' && allowPasswordToggle}
      {oninput}
    />

    {#if type === 'password' && allowPasswordToggle}
      <button
        type="button"
        class="field__toggle"
        aria-pressed={showPassword}
        aria-label={showPassword ? 'Hide password' : 'Show password'}
        onclick={() => (showPassword = !showPassword)}
      >
        {#if showPassword}
          <EyeSlash size={20} weight="bold" aria-hidden="true" />
        {:else}
          <Eye size={20} weight="bold" aria-hidden="true" />
        {/if}
      </button>
    {/if}
  </div>

  {#if hint}
    <p id={hintId} class="field__hint">{hint}</p>
  {/if}

  {#if error}
    <p id={errorId} class="field__error" role="alert">
      <WarningCircle size={16} weight="fill" aria-hidden="true" />
      <span>{error}</span>
    </p>
  {/if}
</div>

<style>
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }

  .field__label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .field__req {
    color: var(--coral-text);
  }

  .field__hint {
    font-size: 0.8125rem;
    color: var(--muted);
  }

  .field__control {
    position: relative;
    display: flex;
    align-items: center;
  }

  .field__input {
    width: 100%;
    min-height: 48px;
    padding: 0 16px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
    font-size: max(1rem, 1em);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      background-color var(--dur-fast) var(--ease-out);
  }

  .field__input::placeholder {
    color: var(--muted);
    opacity: 0.85;
  }

  .field__input:hover:not(:disabled) {
    border-color: var(--border-strong);
  }

  .field__input--with-toggle {
    padding-inline-end: 52px;
  }

  .field--error .field__input {
    border-color: var(--coral-text);
  }

  .field__toggle {
    position: absolute;
    inset-inline-end: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }

  .field__toggle:hover {
    color: var(--text);
    background-color: var(--raised-hover);
  }

  @keyframes peel-error-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .field__error {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--coral-text);
    animation: peel-error-in var(--dur-fast) var(--ease-out) both;
  }
</style>
