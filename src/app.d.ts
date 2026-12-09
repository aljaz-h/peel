// See https://svelte.dev/docs/kit/types#app.d.ts
declare global {
  namespace App {
    interface Locals {
      user: {
        id: string;
        username: string;
      } | null;
      sessionId: string | null;
      settings: {
        currencyCode: string;
        locale: string;
        timezone: string;
        theme: 'dark' | 'light' | 'system';
        themePreset: 'peel' | 'mono' | 'amoled';
        accentColor: 'lime' | 'sky' | 'amber' | 'mint' | 'coral';
        layoutWidth: 'narrow' | 'comfortable' | 'wide' | 'full';
        blurAmounts: boolean;
      };
      themeResolved: 'dark' | 'light' | 'system';
    }
  }
}

export {};
