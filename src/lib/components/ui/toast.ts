import { toast } from 'svelte-sonner';

export function showToast(message: string) {
  toast(message);
}

export function showUndoToast(message: string, onUndo: () => void | Promise<void>) {
  toast(message, {
    duration: 6000,
    action: {
      label: 'Undo',
      onClick: () => {
        void onUndo();
      }
    }
  });
}
