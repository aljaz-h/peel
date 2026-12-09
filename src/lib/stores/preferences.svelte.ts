import {
  isLayoutWidth,
  resolveColorSchemeMeta,
  resolveThemeColorHex,
  type AccentColor,
  type LayoutWidth,
  type ThemeMode,
  type ThemePreset
} from '#lib/domain/appearance';

export type ThemeChoice = ThemeMode;

class PreferencesStore {
  theme = $state<ThemeMode>('dark');
  themePreset = $state<ThemePreset>('peel');
  accentColor = $state<AccentColor>('lime');
  layoutWidth = $state<LayoutWidth>('narrow');
  deviceWidthOverride = $state<LayoutWidth | null>(null);
  blurAmounts = $state<boolean>(false);
  reduceMotion = $state<boolean>(false);
  systemPrefersReducedMotion = $state<boolean>(false);
  currencyCode = $state<string>('EUR');
  locale = $state<string>('en-IE');
  timezone = $state<string>('UTC');

  private themeTransitionTimer: ReturnType<typeof setTimeout> | null = null;
  private motionMediaBound = false;

  hydrate(initial: {
    theme: ThemeMode;
    themePreset?: ThemePreset;
    accentColor?: AccentColor;
    layoutWidth?: LayoutWidth;
    blurAmounts: boolean;
    currencyCode: string;
    locale: string;
    timezone: string;
  }) {
    this.theme = initial.theme;
    this.themePreset = initial.themePreset ?? 'peel';
    this.accentColor = initial.accentColor ?? 'lime';
    this.layoutWidth = initial.layoutWidth ?? 'narrow';
    this.blurAmounts = initial.blurAmounts;
    this.currencyCode = initial.currencyCode;
    this.locale = initial.locale;
    this.timezone = initial.timezone;

    if (typeof window !== 'undefined') {
      try {
        const devWidth = localStorage.getItem('peel_width_device');
        this.deviceWidthOverride = isLayoutWidth(devWidth) ? devWidth : null;
      } catch {
        this.deviceWidthOverride = null;
      }
    }

    this.applyAppearanceToDocument(false);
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
    return this.reduceMotion;
  }

  get effectiveWidth(): LayoutWidth {
    return this.deviceWidthOverride ?? this.layoutWidth;
  }

  get effectiveTheme(): 'dark' | 'light' {
    if (this.themePreset === 'amoled') return 'dark';
    if (this.theme === 'dark' || this.theme === 'light') return this.theme;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'dark';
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

  applyAppearanceToDocument(animate = false) {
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

    root.setAttribute('data-theme', this.theme);
    root.setAttribute('data-preset', this.themePreset);
    root.setAttribute('data-accent', this.accentColor);
    root.setAttribute('data-width', this.effectiveWidth);

    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) {
      metaScheme.setAttribute('content', resolveColorSchemeMeta(this.themePreset, this.theme));
    }

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      const resolvedMode: ThemeMode =
        this.theme === 'system'
          ? typeof window !== 'undefined' &&
            window.matchMedia('(prefers-color-scheme: light)').matches
            ? 'light'
            : 'dark'
          : this.theme;
      metaTheme.setAttribute('content', resolveThemeColorHex(this.themePreset, resolvedMode));
    }
  }

  applyThemeToDocument(next: ThemeMode, animate = false) {
    this.theme = next;
    this.applyAppearanceToDocument(animate);
  }

  async setTheme(next: ThemeMode, persist = true) {
    this.theme = next;
    this.applyAppearanceToDocument(true);
    try {
      localStorage.setItem('peel_theme', next);
    } catch {
      // ignore
    }
    if (persist) {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ theme: next })
      }).catch(() => {});
    }
  }

  async setThemePreset(next: ThemePreset, persist = true) {
    this.themePreset = next;
    this.applyAppearanceToDocument(true);
    if (persist) {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ themePreset: next })
      }).catch(() => {});
    }
  }

  async setAccentColor(next: AccentColor, persist = true) {
    this.accentColor = next;
    this.applyAppearanceToDocument(true);
    if (persist) {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accentColor: next })
      }).catch(() => {});
    }
  }

  async setLayoutWidth(next: LayoutWidth, persist = true) {
    this.layoutWidth = next;
    this.applyAppearanceToDocument(false);
    if (persist) {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ layoutWidth: next })
      }).catch(() => {});
    }
  }

  setDeviceWidthOverride(next: LayoutWidth | null) {
    this.deviceWidthOverride = next;
    if (typeof document !== 'undefined') {
      if (next) {
        document.cookie = `peel_width=${next}; path=/; max-age=${60 * 60 * 24 * 365}; SameSite=Lax`;
      } else {
        document.cookie = 'peel_width=; path=/; max-age=0; SameSite=Lax';
      }
    }
    try {
      if (next) {
        localStorage.setItem('peel_width_device', next);
      } else {
        localStorage.removeItem('peel_width_device');
      }
    } catch {
      // ignore
    }
    this.applyAppearanceToDocument(false);
  }

  async toggleLightDark() {
    if (this.themePreset === 'amoled') {
      // AMOLED is dark-only; switching to light returns to Peel Light
      this.themePreset = 'peel';
      this.theme = 'light';
      this.applyAppearanceToDocument(true);
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ themePreset: 'peel', theme: 'light' })
      }).catch(() => {});
      return;
    }
    const target: ThemeMode = this.effectiveTheme === 'dark' ? 'light' : 'dark';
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
