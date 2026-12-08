<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { Button, Modal, MoneyAmount, Select, showToast } from '#lib/components/ui';
  import { mapCsvRows, parseCsvText, type ParsedCsvTable } from '#lib/domain/csv-import';
  import { preferences } from '#lib/stores/preferences.svelte';

  interface SimpleAccount {
    id: string;
    name: string;
  }

  interface Props {
    open?: boolean;
    accounts: readonly SimpleAccount[];
  }

  let { open = $bindable(false), accounts }: Props = $props();

  let parsed = $state<ParsedCsvTable | null>(null);
  let accountId = $state('');
  let dateCol = $state('0');
  let descCol = $state('1');
  let amountCol = $state('2');
  let catCol = $state('-1');
  let errorMsg = $state<string | null>(null);
  let importing = $state(false);

  $effect(() => {
    if (open && !accountId && accounts[0]) {
      accountId = accounts[0].id;
    }
    if (!open) {
      parsed = null;
      errorMsg = null;
    }
  });

  const accountOptions = $derived(accounts.map((a) => ({ value: a.id, label: a.name })));

  const headerOptions = $derived(
    parsed
      ? parsed.headers.map((h, i) => ({ value: String(i), label: h || `Column ${i + 1}` }))
      : []
  );

  const optionalHeaderOptions = $derived([
    { value: '-1', label: 'None' },
    ...headerOptions
  ]);

  const preview = $derived.by(() => {
    if (!parsed) return null;
    return mapCsvRows(parsed.rows, {
      dateCol: Number.parseInt(dateCol, 10),
      descriptionCol: Number.parseInt(descCol, 10),
      amountCol: Number.parseInt(amountCol, 10),
      categoryCol: Number.parseInt(catCol, 10) >= 0 ? Number.parseInt(catCol, 10) : null,
      notesCol: null
    });
  });

  async function handleFileChange(event: Event & { currentTarget: HTMLInputElement }) {
    errorMsg = null;
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const text = await file.text();
    const table = parseCsvText(text);
    if (table.headers.length < 2 || table.rows.length === 0) {
      errorMsg = 'CSV file needs a header row and at least one transaction row.';
      parsed = null;
      return;
    }
    parsed = table;

    // Auto-guess column mapping by header name
    const lower = table.headers.map((h) => h.toLowerCase());
    const findIdx = (keys: string[], fallback: number) => {
      const idx = lower.findIndex((h) => keys.some((k) => h.includes(k)));
      return idx >= 0 ? idx : Math.min(fallback, table.headers.length - 1);
    };
    dateCol = String(findIdx(['date', 'day', 'time'], 0));
    descCol = String(findIdx(['desc', 'what', 'name', 'merchant', 'payee', 'memo'], 1));
    amountCol = String(findIdx(['amount', 'sum', 'value', 'price', 'total'], 2));
    const catIdx = lower.findIndex((h) => h.includes('cat'));
    catCol = catIdx >= 0 ? String(catIdx) : '-1';
  }

  async function runImport() {
    if (!preview || preview.valid.length === 0 || !accountId) {
      errorMsg = 'No valid rows to import. Check your column mapping.';
      return;
    }
    importing = true;
    errorMsg = null;
    try {
      const res = await fetch('/api/import/csv', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          accountId,
          rows: preview.valid.map((r) => ({
            date: r.date,
            description: r.description,
            signedAmountCents: r.signedAmountCents,
            categoryName: r.categoryName,
            notes: r.notes
          }))
        })
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        imported?: number;
        skippedDuplicates?: number;
        error?: string;
      } | null;

      if (!res.ok || !body?.ok) {
        errorMsg = body?.error ?? 'Import failed.';
        return;
      }

      open = false;
      await invalidateAll();
      showToast(
        `Imported ${body.imported ?? 0} entries` +
          (body.skippedDuplicates ? ` (${body.skippedDuplicates} duplicates skipped)` : '')
      );
    } finally {
      importing = false;
    }
  }
</script>

<Modal
  bind:open
  title="Import CSV"
  description="Map columns from your bank export. Duplicates are detected and skipped automatically."
  maxWidth="580px"
>
  <div class="import-flow">
    <div class="file-block">
      <label for="csv-import-file" class="field-label">CSV file</label>
      <input
        id="csv-import-file"
        type="file"
        accept=".csv,text/csv"
        class="file-input"
        onchange={(e) => void handleFileChange(e)}
      />
    </div>

    {#if parsed}
      <Select
        id="csv-account"
        label="Import into account"
        options={accountOptions}
        bind:value={accountId}
      />

      <div class="map-grid">
        <Select id="csv-col-date" label="Date column" options={headerOptions} bind:value={dateCol} />
        <Select
          id="csv-col-desc"
          label="Description column"
          options={headerOptions}
          bind:value={descCol}
        />
        <Select
          id="csv-col-amount"
          label="Amount column"
          options={headerOptions}
          bind:value={amountCol}
        />
        <Select
          id="csv-col-cat"
          label="Category column"
          options={optionalHeaderOptions}
          bind:value={catCol}
        />
      </div>

      {#if preview}
        <div class="preview-box">
          <p class="preview-summary">
            <strong>{preview.valid.length}</strong> ready to import
            {#if preview.invalidCount > 0}
              · <span class="muted">{preview.invalidCount} skipped (invalid/zero)</span>
            {/if}
          </p>

          {#each preview.valid.slice(0, 4) as row, i (i)}
            <div class="preview-row">
              <span class="muted">{row.date}</span>
              <span class="preview-desc">{row.description}</span>
              <strong class="tabular-nums">
                <MoneyAmount
                  cents={row.signedAmountCents}
                  currencyCode={preferences.currencyCode}
                  locale={preferences.locale}
                  showSign
                  blurred={preferences.blurAmounts}
                />
              </strong>
            </div>
          {/each}
        </div>
      {/if}
    {/if}

    {#if errorMsg}
      <p class="form-error" role="alert">{errorMsg}</p>
    {/if}

    {#if parsed && preview && preview.valid.length > 0}
      <Button variant="primary" disabled={importing} onclick={() => void runImport()}>
        {importing ? 'Importing…' : `Import ${preview.valid.length} entries`}
      </Button>
    {/if}
  </div>
</Modal>

<style>
  .import-flow {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .file-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-label {
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--muted);
  }

  .file-input {
    width: 100%;
    padding: 12px;
    border-radius: var(--radius-input);
    border: 1.5px solid var(--border);
    background-color: var(--raised);
    color: var(--text);
  }

  .map-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .preview-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px;
    border-radius: var(--radius-row);
    background-color: var(--raised);
  }

  .preview-summary {
    font-size: 0.875rem;
  }

  .preview-row {
    display: grid;
    grid-template-columns: 92px 1fr auto;
    gap: 10px;
    font-size: 0.8125rem;
    padding-top: 6px;
    border-top: 1px solid var(--border-subtle);
  }

  .preview-desc {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .muted {
    color: var(--muted);
  }

  .form-error {
    color: var(--coral-text);
    font-size: 0.875rem;
    font-weight: 600;
  }

  @media (max-width: 520px) {
    .map-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
