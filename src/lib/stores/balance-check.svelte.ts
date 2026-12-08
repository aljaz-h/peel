class BalanceCheckStore {
  open = $state(false);
  initialAccountId = $state<string | null>(null);

  openModal(accountId?: string | null) {
    this.initialAccountId = accountId ?? null;
    this.open = true;
  }

  close() {
    this.open = false;
  }
}

export const balanceCheckModal = new BalanceCheckStore();
