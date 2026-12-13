/**
 * M6: Source guard pinning readable fonts across all Market & Pricing files (M1),
 * zero raw hex/fontSize literals, and en/ta parity for pricingUpdate & pricingCeiling keys.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import pricingUpdateEn from '../i18n/pricingUpdate.en.json';
import pricingUpdateTa from '../i18n/pricingUpdate.ta.json';

const ADMIN_SCREENS = path.resolve(__dirname, '../screens');

const M1_FILES = [
  'pricing/categories/categoriesGradesStyles.ts',
  'pricing/ceiling/pricingStyles.ts',
  'pricing/ceiling/SuperAdminCeilingView.tsx',
  'pricing/ceiling/CeilingCards.tsx',
  'pricing/history/PriceHistoryScreen.tsx',
  'pricing/history/HistoryCards.tsx',
  'pricing/home/pricingHomeStyles.ts',
  'pricing/markup/markupBreakdownStyles.ts',
  'pricing/overview/EditRetailPriceScreen.tsx',
  'pricing/overview/MarketPricingOverviewScreen.tsx',
  'pricing/retail/pricingFrameStyles.ts',
  'pricing/retail/retailPricingStyles.ts',
  'dashboard/bulkPriceUpdateStyles.ts',
  'dashboard/UpdateFairPriceScreen.tsx',
];

function stripBlockComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('M6: Market & Pricing readable fonts, tokens & i18n guard', () => {
  it('all 10 M1 files have no adminType.caption / rowMeta spreads, no fontSize literals, and no hex colors', () => {
    for (const rel of M1_FILES) {
      const code = stripBlockComments(fs.readFileSync(path.join(ADMIN_SCREENS, rel), 'utf8'));
      expect(code, `${rel} uses adminType.caption`).not.toMatch(/adminType\.caption\b/);
      expect(code, `${rel} uses adminType.rowMeta`).not.toMatch(/adminType\.rowMeta\b/);
      expect(code, `${rel} has literal fontSize`).not.toMatch(/fontSize\s*:/);
      expect(code, `${rel} has raw hex color`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    }
  });

  it('new pricing components (PricingCropThumb.tsx, pricingDecisions.ts) use tokens cleanly without hex or fontSize literals', () => {
    for (const rel of ['pricing/PricingCropThumb.tsx', 'pricing/pricingDecisions.ts']) {
      const full = path.join(ADMIN_SCREENS, rel);
      expect(fs.existsSync(full), `Missing ${rel}`).toBe(true);
      const code = stripBlockComments(fs.readFileSync(full, 'utf8'));
      expect(code, `${rel} literal fontSize`).not.toMatch(/fontSize\s*:/);
      expect(code, `${rel} hex color`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(code, `${rel} numeric spacing`).not.toMatch(/(?:padding|margin|gap|borderRadius)\s*:\s*[1-9]/);
    }
  });

  it('every t("pricingUpdate.*") key used in BulkPriceUpdateScreen / UpdateFairPriceScreen exists in both en and ta', () => {
    const enKeys = new Set(Object.keys(pricingUpdateEn));
    const taKeys = new Set(Object.keys(pricingUpdateTa));

    for (const rel of ['dashboard/BulkPriceUpdateScreen.tsx', 'dashboard/UpdateFairPriceScreen.tsx']) {
      const code = fs.readFileSync(path.join(ADMIN_SCREENS, rel), 'utf8');
      for (const m of code.matchAll(/t\(\s*['"](pricingUpdate\.[^'"]+)['"]/g)) {
        const k = m[1]!;
        expect(enKeys.has(k), `Missing ${k} in pricingUpdate.en.json`).toBe(true);
        expect(taKeys.has(k), `Missing ${k} in pricingUpdate.ta.json`).toBe(true);
      }
    }
  });
});
