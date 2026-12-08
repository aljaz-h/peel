class AffordabilityModalStore {
  open = $state(false);
  initialPriceCents = $state<number | null>(null);

  openModal(priceCents?: number | null) {
    this.initialPriceCents = priceCents && priceCents > 0 ? priceCents : null;
    this.open = true;
  }

  close() {
    this.open = false;
    this.initialPriceCents = null;
  }
}

export const affordabilityModal = new AffordabilityModalStore();
