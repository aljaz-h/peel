class CommandBarStore {
  open = $state(false);

  openModal() {
    this.open = true;
  }

  toggle() {
    this.open = !this.open;
  }

  close() {
    this.open = false;
  }
}

export const commandBar = new CommandBarStore();
