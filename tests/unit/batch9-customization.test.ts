import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACCENT_COLORS,
  THEME_PRESETS,
  contrastRatio,
  getThemePaletteSnapshot
} from '#lib/domain/appearance';
import {
  getDefaultHomeLayout,
  normalizeHomeLayout,
  parseStoredHomeLayout
} from '#lib/domain/home-widgets';
import { exportOwnerBackup, restoreOwnerBackup } from '#lib/server/backup';
import { createDatabase } from '#lib/server/db';
import { userSettings, users } from '#lib/server/db/schema';
import { createAccount } from '#lib/server/queries/accounts';

const tempDirs: string[] = [];

function makeTempDb(name: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `peel-b9-${name}-`));
  tempDirs.push(dir);
  const dbPath = path.join(dir, 'peel.db');
  const handle = createDatabase(dbPath);
  const now = Date.now();
  const ownerId = 'owner-b9-1';
  handle.db
    .insert(users)
    .values({
      id: ownerId,
      username: 'alex',
      passwordHash: 'scrypt-dummy-hash',
      createdAt: now,
      updatedAt: now
    })
    .run();
  handle.db
    .insert(userSettings)
    .values({
      ownerId,
      currencyCode: 'EUR',
      locale: 'en-IE',
      timezone: 'UTC',
      theme: 'dark',
      blurAmounts: false,
      updatedAt: now
    })
    .run();
  return { dir, dbPath, handle, ownerId };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors on Windows
    }
  }
});

describe('Batch 9: Customization (WCAG AA contrast, Home widgets, backup/restore)', () => {
  it('passes WCAG AA contrast (>= 4.5:1) for text, muted text, accent buttons, and danger/sky labels across every theme x mode x accent', () => {
    const modes: Array<'dark' | 'light'> = ['dark', 'light'];

    for (const preset of THEME_PRESETS) {
      const applicableModes = preset === 'amoled' ? (['dark'] as const) : modes;
      const applicableAccents = preset === 'mono' ? (['lime'] as const) : ACCENT_COLORS;

      for (const mode of applicableModes) {
        for (const accent of applicableAccents) {
          const p = getThemePaletteSnapshot(preset, mode, accent);

          // Primary text on page bg, card, and raised surfaces
          expect(
            contrastRatio(p.text, p.bg),
            `${preset}/${mode}/${accent} text vs bg`
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(p.text, p.card),
            `${preset}/${mode}/${accent} text vs card`
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(p.text, p.raised),
            `${preset}/${mode}/${accent} text vs raised`
          ).toBeGreaterThanOrEqual(4.5);

          // Muted text on page bg, card, and raised surfaces
          expect(
            contrastRatio(p.muted, p.card),
            `${preset}/${mode}/${accent} muted vs card`
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(p.muted, p.raised),
            `${preset}/${mode}/${accent} muted vs raised`
          ).toBeGreaterThanOrEqual(4.5);

          // Ink text on primary accent button/hero surface
          expect(
            contrastRatio(p.ink, p.accent),
            `${preset}/${mode}/${accent} ink vs accent`
          ).toBeGreaterThanOrEqual(4.5);

          // Danger & sky text on card surface
          expect(
            contrastRatio(p.dangerText, p.card),
            `${preset}/${mode}/${accent} dangerText vs card`
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(p.skyText, p.card),
            `${preset}/${mode}/${accent} skyText vs card`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('normalizes Home widgets: locks safe-to-spend visible, hides optional-feature widgets when off, and parses stored JSON safely', () => {
    const def = getDefaultHomeLayout();
    expect(def[0]?.id).toBe('safe-to-spend');

    // Attempt to hide safe-to-spend -> forced back to visible=true
    const normalized = normalizeHomeLayout(
      [
        { id: 'net-worth', visible: true, size: 'sm' },
        { id: 'safe-to-spend', visible: false, size: 'md' },
        { id: 'weekly-checkin', visible: true, size: 'md' },
        { id: 'no-spend-streak', visible: true, size: 'sm' }
      ],
      { weeklyCheckin: false, noSpendStreaks: false }
    );

    const sts = normalized.find((w) => w.id === 'safe-to-spend');
    expect(sts?.visible).toBe(true);
    expect(normalized[0]?.id).toBe('net-worth');
    // Optional features OFF -> excluded from catalog
    expect(normalized.some((w) => w.id === 'weekly-checkin')).toBe(false);
    expect(normalized.some((w) => w.id === 'no-spend-streak')).toBe(false);

    // Optional features ON -> included
    const withOptional = normalizeHomeLayout(null, { weeklyCheckin: true, noSpendStreaks: true });
    expect(withOptional.some((w) => w.id === 'weekly-checkin')).toBe(true);
    expect(withOptional.some((w) => w.id === 'no-spend-streak')).toBe(true);

    // Invalid JSON never crashes
    expect(parseStoredHomeLayout('not-json')).toBeNull();
    expect(parseStoredHomeLayout('[]')).toBeNull();
  });

  it('round-trips themePreset, accentColor, layoutWidth, and Home desktop/mobile layouts through backup & restore, while legacy backups still restore with defaults', () => {
    const src = makeTempDb('src');
    const dst = makeTempDb('dst');
    const legacyDst = makeTempDb('legacy');

    try {
      createAccount(src.handle, src.ownerId, {
        name: 'Checking',
        type: 'checking',
        startingBalanceCents: 100_000,
        isSpendable: true
      });

      const customDesktop = JSON.stringify([
        { id: 'net-worth', visible: true, size: 'sm' },
        { id: 'safe-to-spend', visible: true, size: 'lg' }
      ]);
      const customMobile = JSON.stringify([
        { id: 'safe-to-spend', visible: true, size: 'lg' },
        { id: 'quick-add', visible: true, size: 'sm' }
      ]);

      src.handle.db
        .update(userSettings)
        .set({
          theme: 'dark',
          themePreset: 'amoled',
          accentColor: 'mint',
          layoutWidth: 'wide',
          homeLayoutDesktop: customDesktop,
          homeLayoutMobile: customMobile,
          updatedAt: Date.now()
        })
        .where(eq(userSettings.ownerId, src.ownerId))
        .run();

      const backup = exportOwnerBackup(src.handle, src.ownerId);
      expect(backup.settings.themePreset).toBe('amoled');
      expect(backup.settings.accentColor).toBe('mint');
      expect(backup.settings.layoutWidth).toBe('wide');
      expect(backup.settings.homeLayoutDesktop).toBe(customDesktop);
      expect(backup.settings.homeLayoutMobile).toBe(customMobile);

      restoreOwnerBackup(dst.handle, dst.ownerId, backup);
      const restored = dst.handle.db
        .select()
        .from(userSettings)
        .where(eq(userSettings.ownerId, dst.ownerId))
        .get()!;
      expect(restored.themePreset).toBe('amoled');
      expect(restored.accentColor).toBe('mint');
      expect(restored.layoutWidth).toBe('wide');
      expect(restored.homeLayoutDesktop).toBe(customDesktop);
      expect(restored.homeLayoutMobile).toBe(customMobile);

      // Legacy backup (without Batch 9 fields) still restores cleanly with defaults
      const legacyPayload = structuredClone(backup);
      delete legacyPayload.settings.themePreset;
      delete legacyPayload.settings.accentColor;
      delete legacyPayload.settings.layoutWidth;
      delete legacyPayload.settings.homeLayoutDesktop;
      delete legacyPayload.settings.homeLayoutMobile;

      restoreOwnerBackup(legacyDst.handle, legacyDst.ownerId, legacyPayload);
      const restoredLegacy = legacyDst.handle.db
        .select()
        .from(userSettings)
        .where(eq(userSettings.ownerId, legacyDst.ownerId))
        .get()!;
      expect(restoredLegacy.themePreset).toBe('peel');
      expect(restoredLegacy.accentColor).toBe('lime');
      expect(restoredLegacy.layoutWidth).toBe('narrow');
      expect(restoredLegacy.homeLayoutDesktop).toBeNull();
    } finally {
      src.handle.sqlite.close();
      dst.handle.sqlite.close();
      legacyDst.handle.sqlite.close();
    }
  });
});
