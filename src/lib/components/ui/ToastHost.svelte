<script lang="ts">
  import { Toaster } from 'svelte-sonner';
</script>

<Toaster
  position="bottom-center"
  expand={true}
  visibleToasts={4}
  toastOptions={{
    class: 'peel-toast'
  }}
/>
