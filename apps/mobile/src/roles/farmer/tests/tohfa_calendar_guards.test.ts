/**
 * BR-290 (brief 19, M6): source guards for the TOHFA Calendar crop files.
 * Tokens only (no hex, no numeric layout literal), no 11 px type styles, no
 * cross-role import, no inline English in JSX, and every literal t() key in
 * both the en and ta farmer catalogues. (TohfaCalendarScreen.tsx's own keys are
 * checked by tohfa_calendar_community.test.tsx.)
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import errorsEn from '../../../i18n/errors.en.json';
import errorsTa from '../../../i18n/errors.ta.json';
import farmerEn from '../../../i18n/farmer.en.json';
import farmerTa from '../../../i18n/farmer.ta.json';

const DASHBOARD = path.resolve(__dirname, '../screens/dashboard');
const FILES = [
  'tohfaCalendarLogic.ts',
  'tohfaCalendarText.ts',
  'useTohfaCalendarCrops.ts',
  'TohfaCalendarCropsSection.tsx',
  'TohfaCalendarCropDetailScreen.tsx',
  'CropSeasonStrip.tsx',
  'useTohfaCalendarCropDetail.ts',
  // BR-292 month grid (owner request 2026-12-10).
  'tohfaCalendarGrid.ts',
  'TohfaCalendarMonthGrid.tsx',
].map((f) => ({ name: f, source: fs.readFileSync(path.join(DASHBOARD, f), 'utf8') }));
const API_FILE = { name: 'api/calendar.ts', source: fs.readFileSync(path.resolve(__dirname, '../api/calendar.ts'), 'utf8') };

describe('BR-290: TOHFA Calendar crop files follow the design-token and i18n rules', () => {
  it.each(FILES.map((f) => [f.name, f.source]))('BR-290: %s has no hex colour', (_name, source) => {
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it.each(FILES.map((f) => [f.name, f.source]))('BR-290: %s has no numeric layout literal', (_name, source) => {
    // Same pattern as crop_thumb.test.tsx.
    expect(source).not.toMatch(
      /\b(width|height|padding(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|margin(?:Top|Bottom|Left|Right|Horizontal|Vertical)?|gap|borderRadius|fontSize)\s*:\s*-?\d+/,
    );
  });

  it.each(FILES.map((f) => [f.name, f.source]))('BR-290: %s uses no 11 px type style', (_name, source) => {
    expect(source).not.toMatch(/typography\.(caption|footnote)\b/);
  });

  it.each([...FILES, API_FILE].map((f) => [f.name, f.source]))('BR-290: %s imports nothing from admin or customer', (_name, source) => {
    expect(source).not.toMatch(/from\s+['"][^'"]*roles\/(admin|customer)\//);
    expect(source).not.toMatch(/from\s+['"]\.\.\/\.\.\/\.\.\/(admin|customer)\//);
  });

  it.each(FILES.filter((f) => f.name.endsWith('.tsx')).map((f) => [f.name, f.source]))(
    'BR-290: %s has no inline English JSX text or literal accessibility label',
    (_name, source) => {
      expect(source).not.toMatch(/>\s*[A-Za-z][A-Za-z ,.'!?-]*\s*</);
      expect(source).not.toMatch(/accessibilityLabel="/);
    },
  );

  it('BR-290: every literal t() key in the new files exists in both en and ta', () => {
    const en: Record<string, string> = { ...errorsEn, ...farmerEn };
    const ta: Record<string, string> = { ...errorsTa, ...farmerTa };
    const keys = new Set<string>();
    for (const { source } of FILES) {
      for (const m of source.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_.-]+)\1/g)) keys.add(m[2]!);
      // Key tables (month names, statuses, event types) are literal strings too.
      for (const m of source.matchAll(/'(farmer\.[A-Za-z0-9_.-]+)'/g)) keys.add(m[1]!);
    }
    expect(keys.size).toBeGreaterThan(40);
    for (const key of keys) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(ta[key], `ta ${key}`).toBeTruthy();
    }
  });
});
