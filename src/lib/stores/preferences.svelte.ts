export type ThemeChoice = 'dark' | 'light' | 'system';

class PreferencesStore {
  theme = $state<ThemeChoice>('dark');
  blurAmounts = $state<boolean>(false);
  currencyCode = $state<string>('EUR');
  locale = $state<string>('en-IE');
  timezone = $state<string>('UTC');

  hydrate(initial: {
    theme: ThemeChoice;
    blurAmounts: boolean;
    currencyCode: string;
    locale: string;
    timezone: string;
  }) {
    this.theme = initial.theme;
    this.blurAmounts = initial.blurAmounts;
    this.currencyCode = initial.currencyCode;
    this.locale = initial.locale;
    this.timezone = initial.timezone;
    this.applyThemeToDocument(initial.theme);
  }

  get effectiveTheme(): 'dark' | 'light' {
    if (this.theme === 'dark' || this.theme === 'light') return this.theme;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  }

  applyThemeToDocument(next: ThemeChoice) {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', next);
    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) {
      metaScheme.setAttribute('content', next === 'system' ? 'light dark' : next);
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      const resolved =
        next === 'light' ||
        (next === 'system' &&
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-color-scheme: light)').matches)
          ? '#F3F3EA'
          : '#0F100E';
      metaTheme.setAttribute('content', resolved);
    }
  }

  async setTheme(next: ThemeChoice, persist = true) {
    this.theme = next;
    this.applyThemeToDocument(next);
    try {
      localStorage.setItem('peel_theme', next);
    } catch {
      // ignore storage errors
    }
    if (persist) {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme: next })
      }).catch(() => {});
    }
  }

  async toggleLightDark() {
    const target: ThemeChoice = this.effectiveTheme === 'dark' ? 'light' : 'dark';
    await this.setTheme(target, true);
  }

  async setBlurAmounts(next: boolean, persist = true) {
    this.blurAmounts = next;
    if (persist) {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ blurAmounts: next })
      }).catch(() => {});
    }
  }

  async toggleBlur() {
    await this.setBlurAmounts(!this.blurAmounts, true);
  }
}

export const preferences = new PreferencesStore();
