export type ThemeChoice = 'dark' | 'light' | 'system';

class PreferencesStore {
  theme = $state<ThemeChoice>('dark');
  blurAmounts = $state<boolean>(false);
  reduceMotion = $state<boolean>(false);
  systemPrefersReducedMotion = $state<boolean>(false);
  currencyCode = $state<string>('EUR');
  locale = $state<string>('en-IE');
  timezone = $state<string>('UTC');

  private themeTransitionTimer: ReturnType<typeof setTimeout> | null = null;
  private motionMediaBound = false;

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
    this.applyThemeToDocument(initial.theme, false);
    this.initMotionPreference();
  }

  initMotionPreference() {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem('peel_reduce_motion');
      this.reduceMotion = saved === 'true';
    } catch {
      // ignore storage errors
    }
    this.applyReduceMotionToDocument(this.reduceMotion);

    if (!this.motionMediaBound && typeof window.matchMedia === 'function') {
      this.motionMediaBound = true;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.systemPrefersReducedMotion = mq.matches;
      const handler = (e: MediaQueryListEvent) => {
        this.systemPrefersReducedMotion = e.matches;
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', handler);
      }
    }
  }

  get effectiveReducedMotion(): boolean {
    return this.reduceMotion || this.systemPrefersReducedMotion;
  }

  applyReduceMotionToDocument(next: boolean) {
    if (typeof document === 'undefined') return;
    if (next) {
      document.documentElement.setAttribute('data-reduce-motion', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduce-motion');
    }
  }

  setReduceMotion(next: boolean) {
    this.reduceMotion = next;
    this.applyReduceMotionToDocument(next);
    try {
      localStorage.setItem('peel_reduce_motion', next ? 'true' : 'false');
    } catch {
      // ignore storage errors
    }
  }

  get effectiveTheme(): 'dark' | 'light' {
    if (this.theme === 'dark' || this.theme === 'light') return this.theme;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
  }

  applyThemeToDocument(next: ThemeChoice, animate = false) {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (animate && !this.effectiveReducedMotion) {
      root.classList.add('theme-transitioning');
      if (this.themeTransitionTimer) clearTimeout(this.themeTransitionTimer);
      this.themeTransitionTimer = setTimeout(() => {
        root.classList.remove('theme-transitioning');
        this.themeTransitionTimer = null;
      }, 240);
    }
    root.setAttribute('data-theme', next);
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
    this.applyThemeToDocument(next, true);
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
