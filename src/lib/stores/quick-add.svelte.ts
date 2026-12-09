export interface EditableTransaction {
  id: string;
  type: 'expense' | 'income';
  signedAmountCents: number;
  date: string;
  description: string;
  categoryId: string | null;
  accountId: string;
  notes: string | null;
  splits?: Array<{ categoryId: string | null; amountCents: number }>;
}

export interface PrefillTransaction {
  type?: 'expense' | 'income';
  amountCents?: number;
  accountId?: string;
  description?: string;
  categoryId?: string | null;
}

class QuickAddStore {
  open = $state(false);
  editing = $state<EditableTransaction | null>(null);
  prefill = $state<PrefillTransaction | null>(null);

  openNew() {
    this.editing = null;
    this.prefill = null;
    this.open = true;
  }

  openPrefilled(prefill: PrefillTransaction) {
    this.editing = null;
    this.prefill = prefill;
    this.open = true;
  }

  openEdit(tx: EditableTransaction) {
    this.editing = tx;
    this.prefill = null;
    this.open = true;
  }

  close() {
    this.open = false;
    this.editing = null;
    this.prefill = null;
  }
}

export const quickAddModal = new QuickAddStore();
