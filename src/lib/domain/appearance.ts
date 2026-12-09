export type ThemeMode = 'dark' | 'light' | 'system';
export type ThemePreset = 'peel' | 'mono' | 'amoled';
export type AccentColor = 'lime' | 'sky' | 'amber' | 'mint' | 'coral';
export type LayoutWidth = 'narrow' | 'comfortable' | 'wide' | 'full';

export const THEME_PRESETS: readonly ThemePreset[] = ['peel', 'mono', 'amoled'] as const;
export const THEME_MODES: readonly ThemeMode[] = ['dark', 'light', 'system'] as const;
export const ACCENT_COLORS: readonly AccentColor[] = ['lime', 'sky', 'amber', 'mint', 'coral'] as const;
export const LAYOUT_WIDTHS: readonly LayoutWidth[] = ['narrow', 'comfortable', 'wide', 'full'] as const;

export interface AccentDefinition {
  id: AccentColor;
  label: string;
  hex: string;
  hoverHex: string;
  darkTextHex: string;
}

export const ACCENT_PALETTE: Record<AccentColor, AccentDefinition> = {
  lime: { id: 'lime', label: 'Lime', hex: '#bef25a', hoverHex: '#c9f674', darkTextHex: '#14170c' },
  sky: { id: 'sky', label: 'Sky', hex: '#6cc4ff', hoverHex: '#85cfff', darkTextHex: '#14170c' },
  amber: { id: 'amber', label: 'Amber', hex: '#f5c451', hoverHex: '#f8d06f', darkTextHex: '#14170c' },
  mint: { id: 'mint', label: 'Mint', hex: '#5ce1b8', hoverHex: '#76e8c5', darkTextHex: '#14170c' },
  coral: { id: 'coral', label: 'Coral', hex: '#ff8261', hoverHex: '#ff977a', darkTextHex: '#14170c' }
};

export interface ThemePaletteSnapshot {
  bg: string;
  card: string;
  raised: string;
  text: string;
  muted: string;
  accent: string;
  ink: string;
  dangerText: string;
  skyText: string;
}

export function resolveThemeColorHex(preset: ThemePreset, mode: ThemeMode): string {
  if (preset === 'amoled') return '#000000';
  if (preset === 'mono') return mode === 'light' ? '#FFFFFF' : '#000000';
  return mode === 'light' ? '#F3F3EA' : '#0F100E';
}

export function resolveColorSchemeMeta(preset: ThemePreset, mode: ThemeMode): string {
  if (preset === 'amoled') return 'dark';
  return mode === 'system' ? 'light dark' : mode;
}

export function getThemePaletteSnapshot(
  preset: ThemePreset,
  resolvedMode: 'dark' | 'light',
  accent: AccentColor = 'lime'
): ThemePaletteSnapshot {
  const accentHex = ACCENT_PALETTE[accent].hex;
  if (preset === 'amoled') {
    return {
      bg: '#000000',
      card: '#0a0a0a',
      raised: '#171717',
      text: '#f4f6ef',
      muted: '#a6aba0',
      accent: accentHex,
      ink: '#14170c',
      dangerText: '#ff8261',
      skyText: '#6cc4ff'
    };
  }
  if (preset === 'mono') {
    if (resolvedMode === 'light') {
      return {
        bg: '#ffffff',
        card: '#f4f4f4',
        raised: '#e5e5e5',
        text: '#000000',
        muted: '#4a4a4a',
        accent: '#000000',
        ink: '#ffffff',
        dangerText: '#1f1f1f',
        skyText: '#1f1f1f'
      };
    }
    return {
      bg: '#000000',
      card: '#111111',
      raised: '#202020',
      text: '#ffffff',
      muted: '#b5b5b5',
      accent: '#ffffff',
      ink: '#000000',
      dangerText: '#e5e5e5',
      skyText: '#e5e5e5'
    };
  }
  if (resolvedMode === 'light') {
    return {
      bg: '#f3f3ea',
      card: '#ffffff',
      raised: '#e9eadf',
      text: '#171911',
      muted: '#55594a',
      accent: accentHex,
      ink: '#14170c',
      dangerText: '#b53517',
      skyText: '#0b5c93'
    };
  }
  return {
    bg: '#0f100e',
    card: '#1a1c18',
    raised: '#262923',
    text: '#f4f6ef',
    muted: '#a3a89a',
    accent: accentHex,
    ink: '#14170c',
    dangerText: '#ff8261',
    skyText: '#6cc4ff'
  };
}

/** WCAG 2.1 relative luminance & contrast ratio helper for automated AA verification */
export function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = hexToRelativeLuminance(hexA);
  const lumB = hexToRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function isThemePreset(val: unknown): val is ThemePreset {
  return val === 'peel' || val === 'mono' || val === 'amoled';
}

export function isThemeMode(val: unknown): val is ThemeMode {
  return val === 'dark' || val === 'light' || val === 'system';
}

export function isAccentColor(val: unknown): val is AccentColor {
  return val === 'lime' || val === 'sky' || val === 'amber' || val === 'mint' || val === 'coral';
}

export function isLayoutWidth(val: unknown): val is LayoutWidth {
  return val === 'narrow' || val === 'comfortable' || val === 'wide' || val === 'full';
}
