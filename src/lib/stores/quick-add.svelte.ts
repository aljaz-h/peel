export interface EditableTransaction {
  id: string;
  type: 'expense' | 'income';
  signedAmountCents: number;
  date: string;
  description: string;
  categoryId: string | null;
  accountId: string;
  notes: string | null;
}

class QuickAddStore {
  open = $state(false);
  editing = $state<EditableTransaction | null>(null);

  openNew() {
    this.editing = null;
    this.open = true;
  }

  openEdit(tx: EditableTransaction) {
    this.editing = tx;
    this.open = true;
  }

  close() {
    this.open = false;
    this.editing = null;
  }
}

export const quickAddModal = new QuickAddStore();
